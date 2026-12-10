"""Workspace settings sections (everything except LLM profiles, which live in llm.py)."""
import copy
import re

from sqlalchemy.orm import Session

from .models import Setting

PHASE_KEYS = ["intake", "requirements", "architecture", "planning", "development", "review_security", "qa", "devops"]

DEFAULTS: dict[str, dict] = {
    "benchmarks": {
        "enabled": False, "target_score": 9, "repair_attempts": 2, "extra_token_pct": 25, "repair_minutes": 5,
        "non_regression": True, "human_review_fallback": True,
        "phase_overrides": {},  # phase -> {"score": n, "attempts": n}
    },
    "validation": {
        "enabled": True, "min_chars": 200, "require_headings": True, "forbidden_phrases": ["lorem ipsum", "TODO: fill"],
        "on_fail": "warn",  # warn | reject
    },
    "agent_config": {
        "default_temperature": 0.2, "default_hitl_gate": True, "global_instructions": "",
        "max_context_chars": 30000, "include_approved_outputs": True,
    },
    "connections": {"profiles": []},  # {name,type,base_url,username,token,notes}
    "discovery_templates": {"templates": []},  # {name,description,include,exclude,prompt}
    "partner_qa": {
        "enabled": False, "reviewers": [], "phases": ["qa"], "instructions": "", "block_until_signed_off": False,
    },
    "security": {
        "redact_secrets": True, "redact_pii": False, "max_upload_mb": 20, "allowed_extensions": [],
        "mask_api_keys": True, "require_approval_for_deploy": True,
    },
    "server_ide": {
        "backend_url": "http://127.0.0.1:8001", "web_url": "http://localhost:5173", "ollama_url": "http://127.0.0.1:11434",
        "default_build_target": "hybrid", "sync_interval_seconds": 5,
    },
    "standards": {"standards": []},  # {name,category,content,phases,enabled}
}
SECTION_LABELS = {
    "benchmarks": "Benchmarks", "validation": "Agent Validation", "agent_config": "Agent Configuration",
    "connections": "Connection Profiles", "discovery_templates": "Discovery Templates", "partner_qa": "Partner QA",
    "security": "Security", "server_ide": "Server & IDE Setup", "standards": "Standards Library",
}
SECRET_FIELDS = {"connections": ("profiles", "token")}


def get(db: Session, name: str) -> dict:
    if name not in DEFAULTS:
        raise KeyError(name)
    row = db.get(Setting, f"cfg:{name}")
    return {**copy.deepcopy(DEFAULTS[name]), **(row.value if row else {})}


def put(db: Session, name: str, body: dict) -> dict:
    cur = get(db, name)
    new = {**cur, **{k: v for k, v in body.items() if k in DEFAULTS[name]}}
    if name in SECRET_FIELDS:  # blank secret keeps the stored one
        lst, field = SECRET_FIELDS[name]
        old = {p["name"]: p.get(field, "") for p in cur[lst]}
        new[lst] = [{**p, field: p.get(field) or old.get(p.get("name"), "")} for p in new[lst]]
    row = db.get(Setting, f"cfg:{name}") or Setting(key=f"cfg:{name}", value={})
    row.value = new
    db.add(row)
    db.commit()
    return new


def public(name: str, cfg: dict) -> dict:
    if name in SECRET_FIELDS:
        lst, field = SECRET_FIELDS[name]
        cfg = {**cfg, lst: [{**{k: v for k, v in p.items() if k != field}, f"{field}_set": bool(p.get(field))}
                            for p in cfg[lst]]}
    return cfg


# ---- behaviour used by the engine ----
_SECRET_RE = re.compile(
    r"(?i)(api[_-]?key|secret|token|password|passwd)(\s*[:=]\s*)(['\"]?)[^\s'\"]{6,}\3|\b(sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,})\b")
_PII_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+|\b\d{3}[-.\s]?\d{2}[-.\s]?\d{4}\b|\b(?:\d[ -]?){13,16}\b")


def redact(db: Session, text: str) -> str:
    sec = get(db, "security")
    if sec["redact_secrets"]:
        text = _SECRET_RE.sub(lambda m: f"{m.group(1)}{m.group(2)}[REDACTED]" if m.group(1) else "[REDACTED]", text)
    if sec["redact_pii"]:
        text = _PII_RE.sub("[PII]", text)
    return text


def standards_for(db: Session, phase: str) -> str:
    items = [s for s in get(db, "standards")["standards"]
             if s.get("enabled", True) and (not s.get("phases") or phase in s["phases"])]
    return "\n\n".join(f"### {s['name']} ({s.get('category', '')})\n{s['content']}" for s in items)


def validate_output(db: Session, text: str) -> list[str]:
    v = get(db, "validation")
    if not v["enabled"]:
        return []
    issues = []
    if len(text.strip()) < int(v["min_chars"]):
        issues.append(f"Output shorter than {v['min_chars']} characters")
    if v["require_headings"] and not re.search(r"(?m)^#{1,6}\s+\S", text):
        issues.append("Output has no Markdown headings")
    low = text.lower()
    issues += [f"Contains forbidden phrase '{p}'" for p in v["forbidden_phrases"] if p and p.lower() in low]
    return issues


def benchmark_for(db: Session, phase: str) -> dict:
    b = get(db, "benchmarks")
    o = b["phase_overrides"].get(phase) or {}
    return {**b, "target_score": float(o.get("score") or b["target_score"]),
            "repair_attempts": int(o["attempts"]) if str(o.get("attempts", "")).strip() != "" else b["repair_attempts"]}
