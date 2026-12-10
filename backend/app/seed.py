"""Default phases, skills and agents. All are editable at runtime via the API/UI."""
from sqlalchemy.orm import Session

from .models import Agent, Skill

# (key, name, description). Keys are stable identifiers used by runs and the API.
PHASES = [
    ("intake", "Intake", "Analyse existing codebases, process requirements, identify project context and initialise the pipeline."),
    ("requirements", "Requirements & Discovery", "Business requirements, functional and non-functional requirements, discovery and reverse engineering."),
    ("architecture", "Architecture", "Solution architecture, technology stack, component design, integration patterns and technical decisions."),
    ("planning", "Planning", "Epics, user stories, development tasks and implementation plans."),
    ("development", "Development", "Application code, feature implementation and development tasks from approved designs."),
    ("review_security", "Code Review & Security", "Code quality review, vulnerabilities, coding standards and security compliance."),
    ("qa", "QA & Testing", "Test cases, automated tests, functional validation and defect identification."),
    ("devops", "DevOps & Reporting", "Consolidated results, quality dashboards and delivery reports."),
]

SKILLS = [
    # intake
    ("analyze-codebase", "Analyze Codebase", "intake", "Inspect an existing codebase: structure, languages, frameworks, entry points and dependencies."),
    ("process-requirements", "Process Requirements", "intake", "Read the supplied requirement documents and capture goals, stakeholders, scope and constraints."),
    ("identify-project-context", "Identify Project Context", "intake", "Summarise domain, users, constraints, assumptions and open questions."),
    ("initialize-pipeline", "Initialize Pipeline", "intake", "Produce the project brief and the inputs each later AIDLC phase needs."),
    # requirements & discovery
    ("analyze-business-requirements", "Analyze Business Requirements", "analysis", "Analyse business requirements and derive business rules and capabilities."),
    ("extract-functional-nfr", "Functional & Non-Functional Requirements", "analysis", "Identify functional and non-functional requirements (performance, security, scalability) with acceptance criteria."),
    ("reverse-engineer", "Reverse Engineering", "discovery", "Reverse engineer behaviour, data flows and business logic from existing code."),
    ("extract-business-rules", "Extract Business Rules", "discovery", "Derive business rules and capabilities from code and graph."),
    ("extract-db-schema", "Extract DB Schema", "discovery", "Document tables, fields, keys and relationships."),
    ("preserve-behavior", "Preserve Behavior Check", "brownfield", "Verify changes keep the extracted business rules intact."),
    # architecture
    ("design-architecture", "Design Architecture", "design", "Produce component diagrams (Mermaid) and component design."),
    ("select-tech-stack", "Select Technology Stack", "design", "Recommend and justify languages, frameworks, data stores and infrastructure."),
    ("integration-patterns", "Integration Patterns", "design", "Define integration patterns: APIs, messaging, events and external systems."),
    ("record-decisions", "Technical Decisions (ADRs)", "design", "Record architecture decisions with context, options and consequences."),
    ("generate-openapi", "Generate OpenAPI", "design", "Draft an OpenAPI 3 contract from requirements."),
    ("impact-analysis", "Impact Analysis", "brownfield", "Use the code graph to find affected modules, tables and APIs."),
    # planning
    ("create-epics", "Create Epics", "planning", "Break requirements into epics with scope and priorities."),
    ("write-user-stories", "Write User Stories", "planning", "Produce INVEST user stories with Given/When/Then acceptance criteria."),
    ("task-breakdown", "Development Task Breakdown", "planning", "Split stories into development tasks with dependencies."),
    ("implementation-plan", "Implementation Plan", "planning", "Sequence work into milestones with estimates and risks."),
    # development
    ("generate-code", "Generate Code", "development", "Generate application code and module layout from approved designs."),
    ("implement-feature", "Implement Feature", "development", "Implement features and execute development tasks end to end."),
    ("write-unit-tests", "Write Unit Tests", "development", "Write unit tests alongside the implementation."),
    # review & security
    ("code-review", "Code Review", "review", "Review for correctness, maintainability and code quality."),
    ("validate-standards", "Validate Coding Standards", "review", "Check code against coding standards and conventions."),
    ("vulnerability-scan", "Identify Vulnerabilities", "security", "Find vulnerabilities (OWASP Top 10, injection, secrets, insecure dependencies)."),
    ("security-compliance", "Security Compliance", "security", "Assess security compliance and threat model (STRIDE) with mitigations."),
    # qa
    ("generate-test-cases", "Generate Test Cases", "qa", "Create test strategy, test cases and a coverage matrix."),
    ("run-automated-tests", "Execute Automated Tests", "qa", "Define and execute automated test suites and report results."),
    ("validate-functionality", "Validate Functionality", "qa", "Validate behaviour against requirements and acceptance criteria."),
    ("identify-defects", "Identify Defects", "qa", "Identify, classify and prioritise defects with reproduction steps."),
    # devops & reporting
    ("consolidate-results", "Consolidate Execution Results", "reporting", "Consolidate results from all phases and agents."),
    ("quality-dashboard", "Quality Dashboard", "reporting", "Produce quality metrics and dashboards: coverage, defects, review and security findings."),
    ("delivery-report", "Delivery Report", "reporting", "Produce the delivery report with status, risks and release readiness."),
    # orchestration
    ("execute-user-story", "Execute User Story", "orchestration", "Drive one user story through planning, design, development, testing and review."),
    ("coordinate-sprint", "Coordinate Sprint", "orchestration", "Schedule and coordinate multiple user stories within a sprint, tracking dependencies and capacity."),
    ("track-status", "Track Pipeline Status", "orchestration", "Track pipeline execution status, progress and completion across phases."),
    ("sync-documents", "Sync Documents", "orchestration", "Synchronise documents and relevant project information across the project."),
    ("sync-context", "Sync Context", "orchestration", "Synchronise context between web-based and local IDE environments."),
]

# Cross-cutting agents outside the 8-phase pipeline: key -> (name, role, phase, skills, focus, hitl_gate)
ORCHESTRATION_AGENTS = {
    "story-agent": (
        "Story Agent", "Story Executor", ["execute-user-story", "write-user-stories", "generate-code", "write-unit-tests", "code-review"],
        "Execute an individual user story through planning, design, development, testing and review.", True,
    ),
    "sprint-agent": (
        "Sprint Agent", "Sprint Coordinator", ["coordinate-sprint", "task-breakdown", "implementation-plan"],
        "Coordinate the execution of multiple user stories within a sprint.", True,
    ),
    "status-agent": (
        "Status Agent", "Pipeline Tracker", ["track-status", "consolidate-results"],
        "Track pipeline execution status, progress and completion.", False,
    ),
    "sync-agent": (
        "Sync Agent", "Documentation Synchroniser", ["sync-documents"],
        "Synchronise documents and relevant project information.", False,
    ),
    "context-sync-agent": (
        "Context Sync Agent", "Context Synchroniser", ["sync-context"],
        "Synchronise context between web-based and local IDE environments.", False,
    ),
}

# phase -> (agent name, role, skills, focus). `focus` is appended to the system prompt.
AGENTS = {
    "intake": (
        "Intake Agent (Codebase & Requirements)", "Intake Analyst",
        ["analyze-codebase", "process-requirements", "identify-project-context", "initialize-pipeline"],
        "Analyse any existing codebase, process the supplied requirement documents, identify the project "
        "context and initialise the AIDLC pipeline with a clear project brief.",
    ),
    "requirements": (
        "Requirements & Discovery Agent", "Requirements Engineer / Discovery Analyst",
        ["analyze-business-requirements", "extract-functional-nfr", "reverse-engineer", "preserve-behavior"],
        "Analyse business requirements, identify functional and non-functional requirements, and perform "
        "discovery and reverse engineering where existing code is available.",
    ),
    "architecture": (
        "Architecture Agent", "Solution Architect",
        ["design-architecture", "select-tech-stack", "integration-patterns", "record-decisions",
         "generate-openapi", "impact-analysis"],
        "Define the solution architecture, technology stack, component design, integration patterns and "
        "technical decisions.",
    ),
    "planning": (
        "Planning Agent", "Delivery Planner",
        ["create-epics", "write-user-stories", "task-breakdown", "implementation-plan"],
        "Break the requirements into epics, user stories, development tasks and an implementation plan.",
    ),
    "development": (
        "Development Agent", "Senior Developer",
        ["generate-code", "implement-feature", "write-unit-tests"],
        "Generate application code, implement features and execute development tasks based on the approved designs.",
    ),
    "review_security": (
        "Code Review & Security Agent", "Reviewer / AppSec",
        ["code-review", "validate-standards", "vulnerability-scan", "security-compliance"],
        "Review code quality, identify vulnerabilities, validate coding standards and assess security compliance.",
    ),
    "qa": (
        "QA & Testing Agent", "QA Engineer",
        ["generate-test-cases", "run-automated-tests", "validate-functionality", "identify-defects"],
        "Generate test cases, execute automated tests, validate functionality and identify defects.",
    ),
    "devops": (
        "DevOps & Reporting Agent", "DevOps / Reporting Engineer",
        ["consolidate-results", "quality-dashboard", "delivery-report"],
        "Consolidate execution results, generate quality dashboards and produce delivery reports. "
        "Deployment is currently handled through orchestration, so do not produce deployment steps.",
    ),
}


def _prompt(role: str, focus: str) -> str:
    return (f"You are a {role} in an AI-driven SDLC. {focus} Produce a clear, structured markdown "
            "artifact for this phase using the supplied context. Be specific, traceable and concise.")


def seed(db: Session) -> None:
    # Idempotent by key: adds anything missing and refreshes untouched (version 1) standard agents.
    have_skills = {k for (k,) in db.query(Skill.key)}
    for key, name, cat, desc in SKILLS:
        if key not in have_skills:
            db.add(Skill(key=key, name=name, category=cat, description=desc,
                         prompt_template=f"Skill: {name}. {desc}"))
    existing = {a.key: a for a in db.query(Agent)}
    for phase, (name, role, skills, focus) in AGENTS.items():
        a = existing.get(f"{phase}-agent")
        if a is None:
            db.add(Agent(key=f"{phase}-agent", name=name, phase=phase, role=role, skills=skills,
                         system_prompt=_prompt(role, focus)))
        elif a.version == 1:
            a.name, a.role, a.skills, a.system_prompt = name, role, skills, _prompt(role, focus)
    for key, (name, role, skills, focus, gate) in ORCHESTRATION_AGENTS.items():
        if key not in existing:
            db.add(Agent(key=key, name=name, phase="orchestration", role=role, skills=skills,
                         system_prompt=_prompt(role, focus), hitl_gate=gate))
    if "discovery-agent" not in existing:
        db.add(Agent(
            key="discovery-agent", name="Discovery Analyst", phase="discovery", role="Legacy Analyst",
            skills=["extract-business-rules", "extract-db-schema", "reverse-engineer"],
            system_prompt="You are a legacy modernization analyst. Derive business and technical "
                          "requirements strictly from the supplied code graph. Cite file names.",
            hitl_gate=False,
        ))
    db.commit()
