"""Phase workflow engine with human-in-the-loop gates. Orchestrator-agnostic runtime interface."""
import re
import time
from datetime import datetime

from sqlalchemy.orm import Session

from . import config, discovery, llm
from .models import Agent, Artifact, Document, PhaseRun, Project, Skill
from .seed import PHASES

PHASE_KEYS = [p[0] for p in PHASES]
BUILD_TARGETS = ("hybrid", "web", "ide")
PLAN_PHASES = ("intake", "requirements", "architecture", "planning")  # planned in web under "hybrid"


def where(project: Project, phase: str) -> str:
    """Environment ('web' or 'ide') in which a phase runs for this project."""
    if project.build_target == "hybrid":
        return "web" if phase in PLAN_PHASES else "ide"
    return project.build_target if project.build_target in BUILD_TARGETS else "web"


def touch(db: Session, project: Project) -> None:
    project.updated_at = datetime.utcnow()
    db.commit()


def latest_run(db: Session, pid: int, phase: str):
    return (db.query(PhaseRun).filter_by(project_id=pid, phase=phase)
            .order_by(PhaseRun.id.desc()).first())


def pipeline(db: Session, project: Project) -> list[dict]:
    out = []
    for key, name, desc in PHASES:
        r = latest_run(db, project.id, key)
        out.append({"phase": key, "name": name, "description": desc, "where": where(project, key),
                    "status": r.status if r else "pending", "run_id": r.id if r else None})
    return out


def _context(db: Session, project: Project, phase: str, max_chars: int = 30000, include_approved: bool = True) -> str:
    parts = [f"Project: {project.name} ({project.mode})\nDescription: {project.description}"]
    docs = db.query(Document).filter_by(project_id=project.id).order_by(Document.id).all()
    if docs:
        # early phases need the full requirements; later phases rely mostly on approved outputs
        budget = max_chars if phase in ("intake", "requirements") else min(4000, max_chars)
        per_doc = max(budget // len(docs), 1000)
        parts.append("## Business requirement documents (uploaded by the user)\n" + "\n\n".join(
            f"### {d.filename}\n{d.text[:per_doc]}" for d in docs))
    if project.mode == "brownfield":
        for a in db.query(Artifact).filter_by(project_id=project.id):
            parts.append(f"## Legacy {a.kind}\n{a.content[:2500]}")
        parts.append("## Code graph\n" + discovery.graph_summary(db, project.id, 30))
    for key in (PHASE_KEYS[: PHASE_KEYS.index(phase)] if include_approved else []):
        r = latest_run(db, project.id, key)
        if r and r.status == "approved":
            parts.append(f"## Approved {key} output\n{r.output[:2500]}")
    return "\n\n".join(parts)


def run_phase(db: Session, project: Project, phase: str, feedback: str = "", client: str = "") -> PhaseRun:
    if phase not in PHASE_KEYS:
        raise ValueError("Unknown phase")
    target = where(project, phase)
    if client and client != target:
        raise ValueError(f"'{phase}' runs in the {target.upper()} for this project "
                         f"(build target: {project.build_target}); you are in the {client.upper()}.")
    idx = PHASE_KEYS.index(phase)
    if idx > 0:
        prev = latest_run(db, project.id, PHASE_KEYS[idx - 1])
        if not prev or prev.status != "approved":
            raise ValueError(f"Previous phase '{PHASE_KEYS[idx - 1]}' must be approved first")
    agent = db.query(Agent).filter_by(phase=phase, enabled=True).first()
    if not agent:
        raise ValueError(f"No enabled agent configured for phase '{phase}'")
    skills = [db.query(Skill).filter_by(key=k).first() for k in agent.skills]
    acfg = config.get(db, "agent_config")
    system = agent.system_prompt + "\n\nSkills:\n" + "\n".join(f"- {s.prompt_template}" for s in skills if s)
    if acfg["global_instructions"].strip():
        system += "\n\nGlobal instructions:\n" + acfg["global_instructions"].strip()
    standards = config.standards_for(db, phase)
    if standards:
        system += "\n\nOrganisation standards you must follow:\n" + standards
    user = config.redact(db, _context(db, project, phase, int(acfg["max_context_chars"]), acfg["include_approved_outputs"]))
    if feedback:
        user += f"\n\n## Reviewer feedback to address\n{feedback}"
    run = PhaseRun(project_id=project.id, phase=phase, agent_key=agent.key, status="running", meta={})
    db.add(run)
    db.flush()
    try:
        run.output, run.model_used = llm.complete(db, system, user, agent.model, agent.temperature)
        meta: dict = {}
        bench = config.benchmark_for(db, phase)
        if bench["enabled"]:
            run.output, meta["benchmark"] = _benchmark_loop(db, bench, system, user, agent, run.output)
        issues = config.validate_output(db, run.output)
        if issues:
            meta["validation"] = issues
        rules = config.get(db, "validation")
        qa = config.get(db, "partner_qa")
        needs_partner = qa["enabled"] and phase in qa["phases"]
        if needs_partner:
            meta["partner_qa"] = {"reviewers": qa["reviewers"], "signed_off": False}
        bm = meta.get("benchmark")
        needs_human = bool(bm and not bm["passed"] and bench["human_review_fallback"])
        if needs_human:
            meta["human_review"] = "Benchmark target not reached; human review required"
        if issues and rules["on_fail"] == "reject":
            run.status = "rejected"
            run.feedback = "Auto-rejected by agent validation: " + "; ".join(issues)
        else:
            run.status = "awaiting_approval" if (agent.hitl_gate or needs_human or needs_partner) else "approved"
        run.meta = meta
    except Exception as e:  # surface provider errors in the UI
        run.output, run.status = f"Error: {e}", "failed"
    project.updated_at = datetime.utcnow()
    db.commit()
    return run


_SCORE_RE = re.compile(r'"?score"?\s*[:=]\s*"?(\d+(?:\.\d+)?)')


def _benchmark_loop(db: Session, bench: dict, system: str, user: str, agent: Agent, output: str):
    """Score the artifact with the LLM and repair it until it reaches the target score."""
    target = bench["target_score"]
    deadline = time.monotonic() + bench["repair_minutes"] * 60
    judge = ("You are a strict reviewer of SDLC artifacts. Score the artifact from 0 to 10 for completeness, "
             "correctness, clarity and consistency with the context. Reply ONLY with JSON: "
             '{"score": <number>, "issues": ["..."]}')

    def score(text: str):
        raw, _ = llm.complete(db, judge, f"## Context\n{user[:6000]}\n\n## Artifact\n{text}", agent.model, 0.0)
        m = _SCORE_RE.search(raw)
        return (min(float(m.group(1)), 10.0) if m else None), raw

    best, best_score, history = output, None, []
    cur, cur_score = output, None
    for attempt in range(bench["repair_attempts"] + 1):
        cur_score, raw = score(cur)
        history.append(cur_score)
        if cur_score is None:  # judge not parseable (e.g. mock model); nothing to repair against
            break
        if best_score is None or cur_score >= best_score or not bench["non_regression"]:
            best, best_score = cur, cur_score
        if cur_score >= target or attempt == bench["repair_attempts"] or time.monotonic() > deadline:
            break
        cur, _ = llm.complete(
            db, system, f"{user}\n\n## Previous draft\n{cur}\n\n## Reviewer findings (score {cur_score}/10, "
            f"target {target})\n{raw[:1500]}\n\nRewrite the full artifact fixing every finding.",
            agent.model, agent.temperature, bench["extra_token_pct"])
    scored = best_score is not None
    return best, {"score": best_score, "target": target, "attempts": len(history) - 1, "history": history,
                  "passed": (not scored) or best_score >= target}


def decide(db: Session, run: PhaseRun, approve: bool, feedback: str = "") -> PhaseRun:
    if run.status != "awaiting_approval":
        raise ValueError("Run is not awaiting approval")
    qa = (run.meta or {}).get("partner_qa")
    if approve and qa and not qa["signed_off"] and config.get(db, "partner_qa")["block_until_signed_off"]:
        raise ValueError("Partner QA sign-off is required before approval")
    run.status = "approved" if approve else "rejected"
    run.feedback = feedback
    project = db.get(Project, run.project_id)
    if project:
        project.updated_at = datetime.utcnow()
    db.commit()
    return run


def partner_signoff(db: Session, run: PhaseRun, reviewer: str, note: str = "") -> PhaseRun:
    meta = dict(run.meta or {})
    if "partner_qa" not in meta:
        raise ValueError("This run does not need partner QA")
    meta["partner_qa"] = {**meta["partner_qa"], "signed_off": True, "by": reviewer, "note": note}
    run.meta = meta
    db.commit()
    return run
