"""Phase workflow engine with human-in-the-loop gates. Orchestrator-agnostic runtime interface."""
from sqlalchemy.orm import Session

from . import discovery, llm
from .models import Agent, Artifact, Document, PhaseRun, Project, Skill
from .seed import PHASES

PHASE_KEYS = [p[0] for p in PHASES]


def latest_run(db: Session, pid: int, phase: str):
    return (db.query(PhaseRun).filter_by(project_id=pid, phase=phase)
            .order_by(PhaseRun.id.desc()).first())


def pipeline(db: Session, project: Project) -> list[dict]:
    out = []
    for key, name, desc in PHASES:
        r = latest_run(db, project.id, key)
        out.append({"phase": key, "name": name, "description": desc,
                    "status": r.status if r else "pending", "run_id": r.id if r else None})
    return out


def _context(db: Session, project: Project, phase: str) -> str:
    parts = [f"Project: {project.name} ({project.mode})\nDescription: {project.description}"]
    docs = db.query(Document).filter_by(project_id=project.id).order_by(Document.id).all()
    if docs:
        # early phases need the full requirements; later phases rely mostly on approved outputs
        budget = 30000 if phase in ("intake", "requirements") else 4000
        per_doc = max(budget // len(docs), 1000)
        parts.append("## Business requirement documents (uploaded by the user)\n" + "\n\n".join(
            f"### {d.filename}\n{d.text[:per_doc]}" for d in docs))
    if project.mode == "brownfield":
        for a in db.query(Artifact).filter_by(project_id=project.id):
            parts.append(f"## Legacy {a.kind}\n{a.content[:2500]}")
        parts.append("## Code graph\n" + discovery.graph_summary(db, project.id, 30))
    for key in PHASE_KEYS[: PHASE_KEYS.index(phase)]:
        r = latest_run(db, project.id, key)
        if r and r.status == "approved":
            parts.append(f"## Approved {key} output\n{r.output[:2500]}")
    return "\n\n".join(parts)


def run_phase(db: Session, project: Project, phase: str, feedback: str = "") -> PhaseRun:
    if phase not in PHASE_KEYS:
        raise ValueError("Unknown phase")
    idx = PHASE_KEYS.index(phase)
    if idx > 0:
        prev = latest_run(db, project.id, PHASE_KEYS[idx - 1])
        if not prev or prev.status != "approved":
            raise ValueError(f"Previous phase '{PHASE_KEYS[idx - 1]}' must be approved first")
    agent = db.query(Agent).filter_by(phase=phase, enabled=True).first()
    if not agent:
        raise ValueError(f"No enabled agent configured for phase '{phase}'")
    skills = [db.query(Skill).filter_by(key=k).first() for k in agent.skills]
    system = agent.system_prompt + "\n\nSkills:\n" + "\n".join(f"- {s.prompt_template}" for s in skills if s)
    user = _context(db, project, phase)
    if feedback:
        user += f"\n\n## Reviewer feedback to address\n{feedback}"
    run = PhaseRun(project_id=project.id, phase=phase, agent_key=agent.key, status="running")
    db.add(run)
    db.flush()
    try:
        run.output, run.model_used = llm.complete(db, system, user, agent.model, agent.temperature)
        run.status = "awaiting_approval" if agent.hitl_gate else "approved"
    except Exception as e:  # surface provider errors in the UI
        run.output, run.status = f"Error: {e}", "failed"
    db.commit()
    return run


def decide(db: Session, run: PhaseRun, approve: bool, feedback: str = "") -> PhaseRun:
    if run.status != "awaiting_approval":
        raise ValueError("Run is not awaiting approval")
    run.status = "approved" if approve else "rejected"
    run.feedback = feedback
    db.commit()
    return run
