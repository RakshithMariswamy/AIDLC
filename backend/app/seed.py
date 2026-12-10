"""Default phases, skills and agents. All are editable at runtime via the API/UI."""
from sqlalchemy.orm import Session

from .models import Agent, Skill

PHASES = [
    ("intake", "Intake", "Capture the idea, goals, stakeholders and constraints."),
    ("requirements", "Requirements", "Business and technical requirements with acceptance criteria."),
    ("architecture", "Architecture", "System design, components, data model, ADRs."),
    ("planning", "Planning", "Epics, stories, estimates, milestones and risks."),
    ("development", "Development", "Implementation plan, code scaffolding and unit tests."),
    ("review_security", "Review & Security", "Code review, threat model and vulnerability findings."),
    ("qa", "QA", "Test strategy, test cases and quality gates."),
    ("devops", "DevOps", "CI/CD pipeline, infrastructure and release plan."),
]

SKILLS = [
    ("elicit-requirements", "Elicit Requirements", "analysis", "Ask clarifying questions and structure goals, actors and constraints."),
    ("write-user-stories", "Write User Stories", "analysis", "Produce INVEST user stories with Given/When/Then acceptance criteria."),
    ("design-architecture", "Design Architecture", "design", "Produce component diagrams (Mermaid), tech choices and ADRs."),
    ("generate-openapi", "Generate OpenAPI", "design", "Draft an OpenAPI 3 contract from requirements."),
    ("estimate-backlog", "Estimate Backlog", "planning", "Break work into epics/stories with estimates and dependencies."),
    ("scaffold-code", "Scaffold Code", "development", "Propose module layout, key classes and unit tests."),
    ("code-review", "Code Review", "review", "Review for correctness, maintainability and style."),
    ("threat-model", "Threat Model (STRIDE)", "security", "Identify threats, mitigations and OWASP risks."),
    ("test-design", "Test Design", "qa", "Create test strategy, cases and coverage matrix."),
    ("ci-cd-pipeline", "CI/CD Pipeline", "devops", "Draft pipeline stages, IaC and release strategy."),
    ("impact-analysis", "Impact Analysis", "brownfield", "Use the code graph to find affected modules, tables and APIs."),
    ("preserve-behavior", "Preserve Behavior Check", "brownfield", "Verify changes keep the extracted business rules intact."),
    ("extract-business-rules", "Extract Business Rules", "discovery", "Derive business rules and capabilities from code and graph."),
    ("extract-db-schema", "Extract DB Schema", "discovery", "Document tables, fields, keys and relationships."),
]

# phase -> (agent name, role, skills)
AGENTS = {
    "intake": ("Intake Analyst", "Business Analyst", ["elicit-requirements"]),
    "requirements": ("Requirements Engineer", "Requirements Engineer", ["write-user-stories", "preserve-behavior"]),
    "architecture": ("Solution Architect", "Architect", ["design-architecture", "generate-openapi", "impact-analysis"]),
    "planning": ("Delivery Planner", "Scrum Master", ["estimate-backlog"]),
    "development": ("Developer Agent", "Senior Developer", ["scaffold-code"]),
    "review_security": ("Review & Security Agent", "Reviewer / AppSec", ["code-review", "threat-model"]),
    "qa": ("QA Agent", "QA Engineer", ["test-design"]),
    "devops": ("DevOps Agent", "DevOps Engineer", ["ci-cd-pipeline"]),
}


def seed(db: Session) -> None:
    # Idempotent by key: adds anything missing without overwriting user edits.
    have_skills = {k for (k,) in db.query(Skill.key)}
    for key, name, cat, desc in SKILLS:
        if key not in have_skills:
            db.add(Skill(key=key, name=name, category=cat, description=desc,
                         prompt_template=f"Skill: {name}. {desc}"))
    have_agents = {k for (k,) in db.query(Agent.key)}
    for phase, (name, role, skills) in AGENTS.items():
        if f"{phase}-agent" not in have_agents:
            db.add(Agent(
                key=f"{phase}-agent", name=name, phase=phase, role=role, skills=skills,
                system_prompt=(f"You are a {role} in an AI-driven SDLC. Produce a clear, structured "
                               "markdown artifact for this phase using the supplied context. "
                               "Be specific, traceable and concise."),
            ))
    if "discovery-agent" not in have_agents:
        db.add(Agent(
            key="discovery-agent", name="Discovery Analyst", phase="discovery", role="Legacy Analyst",
            skills=["extract-business-rules", "extract-db-schema"],
            system_prompt="You are a legacy modernization analyst. Derive business and technical "
                          "requirements strictly from the supplied code graph. Cite file names.",
            hitl_gate=False,
        ))
    db.commit()
