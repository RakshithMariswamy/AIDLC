"""Legacy code discovery: static scan -> graph (Postgres, optional Neo4j) -> requirement artifacts."""
import os
import re
from pathlib import Path

from sqlalchemy.orm import Session

from . import llm
from .models import Agent, Artifact, GraphEdge, GraphNode, Skill

SKIP_DIRS = {".git", "node_modules", "target", "bin", "obj", ".venv", "__pycache__", "dist", "build"}
LANGS = {".java": "java", ".py": "python", ".cs": "csharp", ".js": "javascript", ".ts": "typescript",
         ".sql": "sql", ".cbl": "cobol", ".cob": "cobol"}
MAX_FILES = 2000

CLASS_RE = re.compile(r"^\s*(?:public\s+|private\s+|protected\s+|abstract\s+|final\s+|static\s+)*(?:class|interface)\s+(\w+)", re.M)
FUNC_RE = {
    "java": re.compile(r"^\s*(?:public|private|protected)\s+(?:static\s+)?[\w<>\[\],\s]+?\s+(\w+)\s*\([^)]*\)\s*(?:throws[\w\s,]+)?\{", re.M),
    "csharp": re.compile(r"^\s*(?:public|private|protected|internal)\s+(?:static\s+)?[\w<>\[\],]+\s+(\w+)\s*\([^)]*\)\s*\{?", re.M),
    "python": re.compile(r"^\s*def\s+(\w+)\s*\(", re.M),
    "javascript": re.compile(r"(?:function\s+(\w+)\s*\(|^\s*(?:async\s+)?(\w+)\s*\([^)]*\)\s*\{)", re.M),
    "typescript": re.compile(r"(?:function\s+(\w+)\s*\(|^\s*(?:async\s+)?(\w+)\s*\([^)]*\)\s*[:{])", re.M),
}
IMPORT_RE = re.compile(r"^\s*(?:import|using|from)\s+([\w.]+)", re.M)
CREATE_TABLE_RE = re.compile(r"create\s+table\s+(?:if\s+not\s+exists\s+)?([\w.\"]+)\s*\((.*?)\)\s*;", re.I | re.S)
READ_RE = re.compile(r"\b(?:from|join)\s+([A-Za-z_][\w.]*)", re.I)
WRITE_RE = re.compile(r"\b(?:insert\s+into|update|delete\s+from)\s+([A-Za-z_][\w.]*)", re.I)
RULE_RE = re.compile(r"^\s*(?://|#|\*|--)\s*(?:BR|RULE|BUSINESS RULE)[\s:\-]+(.+)$", re.I | re.M)
SQL_WORDS = {"select", "set", "where", "values", "dual", "table", "into", "the", "a"}
CONSTRAINT_WORDS = ("primary", "foreign", "constraint", "unique", "key", "check", "index")


def _add_node(db, nodes, pid, kind, name, **props):
    k = (kind, name)
    if k not in nodes:
        n = GraphNode(project_id=pid, kind=kind, name=name, props=props)
        db.add(n)
        db.flush()
        nodes[k] = n
    return nodes[k]


def _edge(db, edges, pid, a, b, kind):
    if (a.id, b.id, kind) not in edges:
        edges.add((a.id, b.id, kind))
        db.add(GraphEdge(project_id=pid, src=a.id, dst=b.id, kind=kind))


def parse_columns(body: str):
    cols = []
    for line in re.split(r",\s*(?![^()]*\))", body.strip()):
        parts = line.strip().split()
        if len(parts) < 2 or parts[0].lower() in CONSTRAINT_WORDS:
            continue
        cols.append({"name": parts[0].strip('"'), "type": parts[1],
                     "nullable": "not null" not in line.lower(),
                     "pk": "primary key" in line.lower()})
    return cols


def scan(db: Session, project) -> dict:
    root = Path(project.source_path)
    if not root.is_dir():
        raise ValueError(f"Source path not found: {project.source_path}")
    pid = project.id
    db.query(GraphEdge).filter_by(project_id=pid).delete()
    db.query(GraphNode).filter_by(project_id=pid).delete()
    nodes: dict = {}
    edges: set = set()
    files = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for f in filenames:
            if Path(f).suffix.lower() in LANGS and len(files) < MAX_FILES:
                files.append(Path(dirpath) / f)

    pending_tables = []  # (file_node, read_names, write_names)
    for path in files:
        rel = str(path.relative_to(root)).replace("\\", "/")
        lang = LANGS[path.suffix.lower()]
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        fnode = _add_node(db, nodes, pid, "File", rel, language=lang, loc=text.count("\n") + 1)
        if lang == "sql":
            for m in CREATE_TABLE_RE.finditer(text):
                t = _add_node(db, nodes, pid, "Table", m.group(1).strip('"').lower(), source=rel)
                t.props = {**t.props, "columns": parse_columns(m.group(2))}
                _edge(db, edges, pid, fnode, t, "DEFINES")
        for m in CLASS_RE.finditer(text):
            c = _add_node(db, nodes, pid, "Class", f"{rel}::{m.group(1)}", short=m.group(1), file=rel)
            _edge(db, edges, pid, fnode, c, "CONTAINS")
        if lang in FUNC_RE:
            for m in FUNC_RE[lang].finditer(text):
                name = next((g for g in m.groups() if g), None)
                if name and name not in {"if", "for", "while", "switch", "catch", "return"}:
                    fn = _add_node(db, nodes, pid, "Function", f"{rel}::{name}", short=name, file=rel)
                    _edge(db, edges, pid, fnode, fn, "CONTAINS")
        for m in IMPORT_RE.finditer(text):
            mod = _add_node(db, nodes, pid, "Module", m.group(1))
            _edge(db, edges, pid, fnode, mod, "DEPENDS_ON")
        for m in RULE_RE.finditer(text):
            r = _add_node(db, nodes, pid, "BusinessRule", m.group(1).strip()[:200], file=rel)
            _edge(db, edges, pid, fnode, r, "IMPLEMENTS")
        if lang != "sql" or True:
            reads = {x.lower() for x in READ_RE.findall(text) if x.lower() not in SQL_WORDS}
            writes = {x.lower() for x in WRITE_RE.findall(text) if x.lower() not in SQL_WORDS}
            pending_tables.append((fnode, reads, writes))

    known = {n.name for (k, _), n in nodes.items() if k == "Table"}
    for fnode, reads, writes in pending_tables:
        for t in reads & known:
            _edge(db, edges, pid, fnode, nodes[("Table", t)], "READS")
        for t in writes & known:
            _edge(db, edges, pid, fnode, nodes[("Table", t)], "WRITES")
    db.commit()
    stats = {}
    for (k, _) in nodes:
        stats[k] = stats.get(k, 0) + 1
    stats["edges"] = len(edges)
    stats["files_scanned"] = len(files)
    return stats


def data_dictionary(db: Session, pid: int) -> str:
    tables = db.query(GraphNode).filter_by(project_id=pid, kind="Table").order_by(GraphNode.name).all()
    if not tables:
        return "_No tables discovered._"
    out = []
    for t in tables:
        out.append(f"### {t.name}\n_Defined in `{t.props.get('source', '?')}`_\n")
        out.append("| Column | Type | Nullable | PK |\n|---|---|---|---|")
        for c in t.props.get("columns", []):
            out.append(f"| {c['name']} | {c['type']} | {'yes' if c['nullable'] else 'no'} | {'✔' if c['pk'] else ''} |")
        out.append("")
    return "\n".join(out)


def graph_summary(db: Session, pid: int, limit: int = 60) -> str:
    nodes = db.query(GraphNode).filter_by(project_id=pid).all()
    by = {}
    for n in nodes:
        by.setdefault(n.kind, []).append(n)
    lines = [f"- {k}: {len(v)}" for k, v in by.items()]
    for kind in ("Class", "BusinessRule", "Table"):
        for n in by.get(kind, [])[:limit]:
            lines.append(f"  * {kind}: {n.props.get('short') or n.name} ({n.props.get('file') or n.props.get('source', '')})")
    return "\n".join(lines)


def generate_artifacts(db: Session, project) -> list[str]:
    pid = project.id
    agent = db.query(Agent).filter_by(key="discovery-agent").first()
    system = agent.system_prompt if agent else "You are a legacy analyst."
    skills = [db.query(Skill).filter_by(key=k).first() for k in (agent.skills if agent else [])]
    system += "\n" + "\n".join(s.prompt_template for s in skills if s)
    summary = graph_summary(db, pid)
    made = []
    db.query(Artifact).filter_by(project_id=pid).delete()
    for kind, title in (("brd", "Business Requirements Document"),
                        ("tech_requirements", "Technical Requirements")):
        text, _ = llm.complete(db, system, f"{title} for project '{project.name}'.\nCode graph:\n{summary}",
                               model=agent.model if agent else "")
        db.add(Artifact(project_id=pid, kind=kind, content=f"# {title}\n\n{text}"))
        made.append(kind)
    db.add(Artifact(project_id=pid, kind="data_dictionary",
                    content="# Data Dictionary\n\n" + data_dictionary(db, pid)))
    made.append("data_dictionary")
    db.commit()
    return made


def sync_neo4j(db: Session, pid: int) -> bool:
    """Optional mirror of the graph into Neo4j when NEO4J_URI is configured."""
    uri = os.getenv("NEO4J_URI")
    if not uri:
        return False
    from neo4j import GraphDatabase  # optional dependency

    driver = GraphDatabase.driver(uri, auth=(os.getenv("NEO4J_USER", "neo4j"), os.getenv("NEO4J_PASSWORD", "password")))
    with driver.session() as s:
        s.run("MATCH (n {project_id:$p}) DETACH DELETE n", p=pid)
        for n in db.query(GraphNode).filter_by(project_id=pid):
            s.run(f"CREATE (:{n.kind} {{id:$id, project_id:$p, name:$name}})", id=n.id, p=pid, name=n.name)
        for e in db.query(GraphEdge).filter_by(project_id=pid):
            s.run(f"MATCH (a {{id:$a, project_id:$p}}), (b {{id:$b, project_id:$p}}) CREATE (a)-[:{e.kind}]->(b)",
                  a=e.src, b=e.dst, p=pid)
    driver.close()
    return True
