import base64
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from . import config, discovery, documents, engine as wf, llm
from .db import Base, SessionLocal, engine, get_db
from .models import Agent, Artifact, Document, GraphEdge, GraphNode, PhaseRun, Project, Setting, Skill
from .seed import PHASES, seed


_NEW_PROJECT_COLUMNS = [  # existing databases predate build targets and were web-only
    ("build_target", "VARCHAR(20) DEFAULT 'web'"), ("origin", "VARCHAR(10) DEFAULT 'web'"),
    ("workspace_path", "VARCHAR(500) DEFAULT ''"), ("updated_at", "TIMESTAMP"),
]


def _migrate() -> None:
    insp = inspect(engine)
    with engine.begin() as conn:
        cols = {c["name"] for c in insp.get_columns("projects")}
        for name, ddl in _NEW_PROJECT_COLUMNS:
            if name not in cols:
                conn.execute(text(f"ALTER TABLE projects ADD COLUMN {name} {ddl}"))
        if "meta" not in {c["name"] for c in insp.get_columns("phase_runs")}:
            conn.execute(text("ALTER TABLE phase_runs ADD COLUMN meta JSON"))


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(engine)
    _migrate()
    with SessionLocal() as db:
        seed(db)
        llm.bootstrap_ollama(db)
    yield


app = FastAPI(title="AIDLC Platform", version="0.1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


class ProjectIn(BaseModel):
    name: str
    description: str = ""
    mode: str  # discovery | greenfield | brownfield
    source_path: str = ""
    build_target: str = "hybrid"  # hybrid | web | ide
    origin: str = "web"  # web | ide
    workspace_path: str = ""


class AgentIn(BaseModel):
    key: str
    name: str
    phase: str
    role: str = ""
    system_prompt: str = ""
    model: str = ""
    temperature: float = 0.2
    skills: list[str] = []
    hitl_gate: bool = True
    enabled: bool = True


class SkillIn(BaseModel):
    key: str
    name: str
    description: str = ""
    category: str = "general"
    prompt_template: str = ""
    tools: list[str] = []


class DocumentIn(BaseModel):
    filename: str
    content_base64: str


class Decision(BaseModel):
    approve: bool
    feedback: str = ""


class RunIn(BaseModel):
    feedback: str = ""
    client: str = ""  # web | ide: the caller's environment; blank skips the build-target check


class WorkspaceIn(BaseModel):
    path: str


def _row(o, exclude=()):
    return {c.name: getattr(o, c.name) for c in o.__table__.columns if c.name not in exclude}


def _project(db: Session, pid: int) -> Project:
    p = db.get(Project, pid)
    if not p:
        raise HTTPException(404, "Project not found")
    return p


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/meta")
def meta():
    return {"phases": [{"key": k, "name": n, "description": d} for k, n, d in PHASES],
            "modes": ["discovery", "greenfield", "brownfield"]}


@app.get("/api/dashboard")
def dashboard(db: Session = Depends(get_db)):
    projects = db.query(Project).all()
    return {
        "projects": len(projects),
        "by_mode": {m: sum(p.mode == m for p in projects) for m in ("discovery", "greenfield", "brownfield")},
        "agents": db.query(Agent).count(), "skills": db.query(Skill).count(),
        "awaiting_approval": db.query(PhaseRun).filter_by(status="awaiting_approval").count(),
        "approved_phases": db.query(PhaseRun).filter_by(status="approved").count(),
    }


# ---- Settings (API keys are masked on read) ----
@app.get("/api/settings/llm")
def get_llm(db: Session = Depends(get_db)):
    cfg = llm.get_llm_settings(db)
    cfg["profiles"] = [{**{k: v for k, v in p.items() if k != "api_key"}, "api_key_set": bool(p["api_key"])}
                       for p in cfg["profiles"]]
    cfg["providers"] = llm.PROVIDERS
    return cfg


@app.get("/api/settings/llm/ollama-models")
def ollama_models(base: str = ""):
    try:
        return {"models": llm.list_ollama_models(base)}
    except Exception as e:
        raise HTTPException(502, f"Cannot reach Ollama: {e}")


@app.put("/api/settings/llm")
def put_llm(body: dict, db: Session = Depends(get_db)):
    cur = llm.get_llm_settings(db)
    new = {**cur, **{k: v for k, v in body.items() if k in llm.DEFAULT_LLM}}
    if "profiles" in body:
        keys = {p["name"]: p["api_key"] for p in cur["profiles"]}
        profiles, seen = [], set()
        for p in body["profiles"]:
            p = {f: p.get(f, "") or "" for f in llm.PROFILE_FIELDS} | {"api_key": p.get("api_key", "") or ""}
            p["name"] = p["name"].strip()
            if not p["name"] or p["name"] in seen:
                raise HTTPException(422, "Each profile needs a unique name")
            seen.add(p["name"])
            p["api_key"] = p["api_key"] or keys.get(p["name"], "")  # blank keeps the stored key
            profiles.append(p)
        if not profiles:
            raise HTTPException(422, "At least one profile is required")
        new["profiles"] = profiles
    names = {p["name"] for p in new["profiles"]}
    if new["default_profile"] not in names:
        new["default_profile"] = new["profiles"][0]["name"]
    if new["fallback_profile"] and new["fallback_profile"] not in names:
        new["fallback_profile"] = ""
    row = db.get(Setting, "llm") or Setting(key="llm", value={})
    row.value = new
    db.add(row)
    db.commit()
    return get_llm(db)


# ---- Settings sections (benchmarks, validation, security, ...) ----
@app.get("/api/settings/sections")
def settings_sections():
    return config.SECTION_LABELS


@app.get("/api/settings/section/{name}")
def get_section(name: str, db: Session = Depends(get_db)):
    if name not in config.DEFAULTS:
        raise HTTPException(404, "Unknown settings section")
    return config.public(name, config.get(db, name))


@app.put("/api/settings/section/{name}")
def put_section(name: str, body: dict, db: Session = Depends(get_db)):
    if name not in config.DEFAULTS:
        raise HTTPException(404, "Unknown settings section")
    return config.public(name, config.put(db, name, body))


class TestConn(BaseModel):
    base_url: str


@app.post("/api/settings/connections/test")
def test_connection(body: TestConn):
    import httpx
    try:
        r = httpx.get(body.base_url, timeout=8, follow_redirects=True)
        return {"ok": r.status_code < 500, "status": r.status_code}
    except Exception as e:
        return {"ok": False, "error": str(e)}


@app.get("/api/ide/plugin")
def ide_plugin():
    from pathlib import Path
    from fastapi.responses import FileResponse
    files = sorted((Path(__file__).resolve().parents[2] / "ide-plugin").glob("*.vsix"))
    if not files:
        raise HTTPException(404, "Plugin package not built. Run 'npx @vscode/vsce package' in ide-plugin.")
    return FileResponse(files[-1], filename=files[-1].name, media_type="application/octet-stream")


class FactoryReset(BaseModel):
    scope: str = "settings"  # settings | everything
    confirm: str = ""


@app.post("/api/settings/factory-reset")
def factory_reset(body: FactoryReset, db: Session = Depends(get_db)):
    if body.confirm != "RESET":
        raise HTTPException(400, "Type RESET to confirm")
    if body.scope not in ("settings", "everything"):
        raise HTTPException(422, "scope must be 'settings' or 'everything'")
    db.query(Setting).delete()
    if body.scope == "everything":
        for model in (GraphEdge, GraphNode, Artifact, Document, PhaseRun, Project, Agent, Skill):
            db.query(model).delete()
    db.commit()
    seed(db)
    llm.bootstrap_ollama(db)
    return {"reset": body.scope}


class SignOff(BaseModel):
    reviewer: str
    note: str = ""


@app.post("/api/runs/{rid}/partner-signoff")
def partner_signoff(rid: int, body: SignOff, db: Session = Depends(get_db)):
    run = db.get(PhaseRun, rid)
    if not run:
        raise HTTPException(404, "Run not found")
    try:
        return _row(wf.partner_signoff(db, run, body.reviewer, body.note))
    except ValueError as e:
        raise HTTPException(400, str(e))

# ---- Projects ----
@app.get("/api/projects")
def list_projects(db: Session = Depends(get_db)):
    return [_row(p) for p in db.query(Project).order_by(Project.id.desc())]


@app.post("/api/projects", status_code=201)
def create_project(body: ProjectIn, db: Session = Depends(get_db)):
    if body.mode not in ("discovery", "greenfield", "brownfield"):
        raise HTTPException(422, "Invalid mode")
    if body.build_target not in wf.BUILD_TARGETS or body.origin not in ("web", "ide"):
        raise HTTPException(422, "Invalid build target or origin")
    p = Project(**body.model_dump(), updated_at=datetime.utcnow())
    db.add(p)
    db.commit()
    return _row(p)


@app.get("/api/projects/{pid}")
def get_project(pid: int, db: Session = Depends(get_db)):
    p = _project(db, pid)
    return {**_row(p), "pipeline": wf.pipeline(db, p) if p.mode != "discovery" else []}


@app.delete("/api/projects/{pid}", status_code=204)
def delete_project(pid: int, db: Session = Depends(get_db)):
    p = _project(db, pid)
    for m in (GraphEdge, GraphNode, Artifact, PhaseRun, Document):
        db.query(m).filter_by(project_id=pid).delete()
    db.delete(p)
    db.commit()


# ---- Business requirement documents (any format; text is extracted and fed to the agents) ----
def _doc(d: Document) -> dict:
    return {"id": d.id, "filename": d.filename, "size": d.size, "chars": len(d.text),
            "preview": d.text[:300], "created_at": d.created_at}


@app.get("/api/projects/{pid}/documents")
def list_documents(pid: int, db: Session = Depends(get_db)):
    _project(db, pid)
    return [_doc(d) for d in db.query(Document).filter_by(project_id=pid).order_by(Document.id)]


@app.post("/api/projects/{pid}/documents", status_code=201)
def upload_document(pid: int, body: DocumentIn, db: Session = Depends(get_db)):
    _project(db, pid)
    try:
        raw = base64.b64decode(body.content_base64, validate=False)
    except Exception:
        raise HTTPException(422, "Invalid file content")
    sec = config.get(db, "security")
    if len(raw) > min(documents.MAX_BYTES, int(sec["max_upload_mb"]) * 1024 * 1024):
        raise HTTPException(413, f"File too large (max {sec['max_upload_mb']} MB)")
    exts = [e.lower().lstrip(".") for e in sec["allowed_extensions"] if e]
    if exts and body.filename.rsplit(".", 1)[-1].lower() not in exts:
        raise HTTPException(415, f"File type not allowed. Allowed: {', '.join(exts)}")
    d = Document(project_id=pid, filename=body.filename[:300], size=len(raw),
                 text=documents.extract_text(body.filename, raw))
    db.add(d)
    wf.touch(db, _project(db, pid))
    return _doc(d)


@app.delete("/api/projects/{pid}/documents/{did}", status_code=204)
def delete_document(pid: int, did: int, db: Session = Depends(get_db)):
    d = db.get(Document, did)
    if d and d.project_id == pid:
        db.delete(d)
        wf.touch(db, _project(db, pid))


# ---- Web <-> IDE sync ----
def _revision(p: Project) -> str:
    return (p.updated_at or p.created_at).isoformat()


@app.get("/api/projects/{pid}/sync")
def sync(pid: int, since: str = "", db: Session = Depends(get_db)):
    """Snapshot of everything a client needs. Pass the last seen revision to poll cheaply."""
    p = _project(db, pid)
    rev = _revision(p)
    if since == rev:
        return {"revision": rev, "changed": False}
    pipe = wf.pipeline(db, p) if p.mode != "discovery" else []
    runs = {r.id: r for r in (wf.latest_run(db, pid, i["phase"]) for i in pipe) if r}
    return {
        "revision": rev, "changed": True, "project": _row(p), "pipeline": pipe,
        "runs": [_row(r) for r in runs.values()],
        "documents": [_doc(d) for d in db.query(Document).filter_by(project_id=pid)],
        "artifacts": [_row(a) for a in db.query(Artifact).filter_by(project_id=pid)],
    }


@app.post("/api/projects/{pid}/workspace")
def bind_workspace(pid: int, body: WorkspaceIn, db: Session = Depends(get_db)):
    """Record which IDE folder this project is built in."""
    p = _project(db, pid)
    p.workspace_path = body.path
    wf.touch(db, p)
    return _row(p)


# ---- Workflow ----
@app.get("/api/projects/{pid}/runs")
def list_runs(pid: int, db: Session = Depends(get_db)):
    _project(db, pid)
    return [_row(r) for r in db.query(PhaseRun).filter_by(project_id=pid).order_by(PhaseRun.id.desc())]


@app.post("/api/projects/{pid}/phases/{phase}/run")
def run_phase(pid: int, phase: str, body: RunIn = RunIn(), db: Session = Depends(get_db)):
    p = _project(db, pid)
    if p.mode == "discovery":
        raise HTTPException(400, "Discovery projects have no SDLC pipeline")
    try:
        return _row(wf.run_phase(db, p, phase, body.feedback, body.client))
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/runs/{rid}/decision")
def decide(rid: int, body: Decision, db: Session = Depends(get_db)):
    run = db.get(PhaseRun, rid)
    if not run:
        raise HTTPException(404, "Run not found")
    try:
        return _row(wf.decide(db, run, body.approve, body.feedback))
    except ValueError as e:
        raise HTTPException(400, str(e))


# ---- Discovery ----
@app.post("/api/projects/{pid}/discovery/scan")
def scan(pid: int, db: Session = Depends(get_db)):
    p = _project(db, pid)
    try:
        stats = discovery.scan(db, p)
        artifacts = discovery.generate_artifacts(db, p)
        neo4j = discovery.sync_neo4j(db, pid)
        wf.touch(db, p)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(502, f"Discovery failed: {e}")
    return {"stats": stats, "artifacts": artifacts, "neo4j_synced": neo4j}


@app.get("/api/projects/{pid}/graph")
def graph(pid: int, limit: int = 400, db: Session = Depends(get_db)):
    _project(db, pid)
    nodes = db.query(GraphNode).filter_by(project_id=pid).limit(limit).all()
    ids = {n.id for n in nodes}
    edges = db.query(GraphEdge).filter_by(project_id=pid).all()
    return {"nodes": [{"id": n.id, "kind": n.kind, "name": n.props.get("short") or n.name} for n in nodes],
            "links": [{"source": e.src, "target": e.dst, "kind": e.kind}
                      for e in edges if e.src in ids and e.dst in ids]}


@app.get("/api/projects/{pid}/artifacts")
def artifacts(pid: int, db: Session = Depends(get_db)):
    _project(db, pid)
    return [_row(a) for a in db.query(Artifact).filter_by(project_id=pid)]


# ---- Agents & skills (shareable via export/import) ----
@app.get("/api/agents")
def list_agents(phase: Optional[str] = None, db: Session = Depends(get_db)):
    q = db.query(Agent)
    if phase:
        q = q.filter_by(phase=phase)
    return [_row(a) for a in q.order_by(Agent.id)]


@app.post("/api/agents", status_code=201)
def create_agent(body: AgentIn, db: Session = Depends(get_db)):
    if db.query(Agent).filter_by(key=body.key).first():
        raise HTTPException(409, "Agent key exists")
    a = Agent(**body.model_dump())
    db.add(a)
    db.commit()
    return _row(a)


@app.put("/api/agents/{aid}")
def update_agent(aid: int, body: AgentIn, db: Session = Depends(get_db)):
    a = db.get(Agent, aid)
    if not a:
        raise HTTPException(404, "Agent not found")
    for k, v in body.model_dump().items():
        setattr(a, k, v)
    a.version += 1
    db.commit()
    return _row(a)


@app.delete("/api/agents/{aid}", status_code=204)
def delete_agent(aid: int, db: Session = Depends(get_db)):
    a = db.get(Agent, aid)
    if a:
        db.delete(a)
        db.commit()


@app.get("/api/export")
def export_pack(db: Session = Depends(get_db)):
    return {"agents": [_row(a, ("id",)) for a in db.query(Agent)],
            "skills": [_row(s, ("id",)) for s in db.query(Skill)]}


@app.post("/api/import")
def import_pack(pack: dict, db: Session = Depends(get_db)):
    n = {"agents": 0, "skills": 0}
    for s in pack.get("skills", []):
        data = SkillIn(**{k: v for k, v in s.items() if k in SkillIn.model_fields}).model_dump()
        row = db.query(Skill).filter_by(key=data["key"]).first()
        if row:
            for k, v in data.items():
                setattr(row, k, v)
        else:
            db.add(Skill(**data))
        n["skills"] += 1
    for a in pack.get("agents", []):
        data = AgentIn(**{k: v for k, v in a.items() if k in AgentIn.model_fields}).model_dump()
        row = db.query(Agent).filter_by(key=data["key"]).first()
        if row:
            for k, v in data.items():
                setattr(row, k, v)
            row.version += 1
        else:
            db.add(Agent(**data))
        n["agents"] += 1
    db.commit()
    return n


@app.get("/api/skills")
def list_skills(db: Session = Depends(get_db)):
    return [_row(s) for s in db.query(Skill).order_by(Skill.id)]


@app.post("/api/skills", status_code=201)
def create_skill(body: SkillIn, db: Session = Depends(get_db)):
    if db.query(Skill).filter_by(key=body.key).first():
        raise HTTPException(409, "Skill key exists")
    s = Skill(**body.model_dump())
    db.add(s)
    db.commit()
    return _row(s)


@app.put("/api/skills/{sid}")
def update_skill(sid: int, body: SkillIn, db: Session = Depends(get_db)):
    s = db.get(Skill, sid)
    if not s:
        raise HTTPException(404, "Skill not found")
    for k, v in body.model_dump().items():
        setattr(s, k, v)
    db.commit()
    return _row(s)


@app.delete("/api/skills/{sid}", status_code=204)
def delete_skill(sid: int, db: Session = Depends(get_db)):
    s = db.get(Skill, sid)
    if s:
        db.delete(s)
        db.commit()
