import os
import tempfile

os.environ["AIDLC_AUTO_OLLAMA"] = "0"
os.environ["DATABASE_URL"] = "sqlite:///" + os.path.join(tempfile.mkdtemp(), "t.db").replace("\\", "/")

from pathlib import Path  # noqa: E402

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

SAMPLE = str(Path(__file__).resolve().parents[2] / "samples" / "legacy-java-app")


def test_discovery_flow():
    with TestClient(app) as c:
        p = c.post("/api/projects", json={"name": "Legacy", "mode": "discovery", "source_path": SAMPLE}).json()
        r = c.post(f"/api/projects/{p['id']}/discovery/scan")
        assert r.status_code == 200, r.text
        assert r.json()["stats"]["Table"] == 2
        arts = {a["kind"]: a["content"] for a in c.get(f"/api/projects/{p['id']}/artifacts").json()}
        assert "credit_limit" in arts["data_dictionary"]
        g = c.get(f"/api/projects/{p['id']}/graph").json()
        assert any(n["kind"] == "BusinessRule" for n in g["nodes"])
        assert any(l["kind"] == "WRITES" for l in g["links"])


def test_greenfield_gate_and_approval():
    with TestClient(app) as c:
        p = c.post("/api/projects", json={"name": "New", "mode": "greenfield", "description": "x"}).json()
        assert c.post(f"/api/projects/{p['id']}/phases/requirements/run").status_code == 400
        run = c.post(f"/api/projects/{p['id']}/phases/intake/run").json()
        assert run["status"] == "awaiting_approval"
        assert c.post(f"/api/runs/{run['id']}/decision", json={"approve": True}).json()["status"] == "approved"
        assert c.post(f"/api/projects/{p['id']}/phases/requirements/run").status_code == 200


def test_agent_export_import_and_settings():
    with TestClient(app) as c:
        pack = c.get("/api/export").json()
        assert len(pack["agents"]) >= 9
        assert c.post("/api/import", json=pack).json()["agents"] == len(pack["agents"])
        profiles = [
            {"name": "mock", "provider": "mock", "model": "mock-model"},
            {"name": "gpt", "provider": "openai", "model": "gpt-4o", "api_key": "secret"},
            {"name": "claude", "provider": "anthropic", "model": "anthropic/claude-sonnet-4"},
        ]
        c.put("/api/settings/llm", json={"profiles": profiles})
        # blank key on re-save keeps the stored one; keys are never returned
        profiles[1]["api_key"] = ""
        cfg = c.put("/api/settings/llm", json={"profiles": profiles}).json()
        assert [p["name"] for p in cfg["profiles"]] == ["mock", "gpt", "claude"]
        assert cfg["profiles"][1]["api_key_set"] and all("api_key" not in p for p in cfg["profiles"])
        assert not cfg["profiles"][2]["api_key_set"]
        # an agent pinned to a profile resolves to that profile
        from app import llm
        assert llm.resolve({**llm.DEFAULT_LLM, "profiles": [{"name": "gpt", "model": "gpt-4o"}], "default_profile": "gpt"},
                           "gpt")[1] == "gpt-4o"


def test_business_documents_feed_agents():
    import base64
    import io
    import zipfile

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml",
                   '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                   "<w:body><w:p><w:r><w:t>Customers must pay invoices within 30 days</w:t></w:r></w:p></w:body></w:document>")
    with TestClient(app) as c:
        p = c.post("/api/projects", json={"name": "Docs", "mode": "greenfield"}).json()
        b64 = lambda b: base64.b64encode(b).decode()  # noqa: E731
        d = c.post(f"/api/projects/{p['id']}/documents", json={"filename": "brd.docx", "content_base64": b64(buf.getvalue())})
        assert d.status_code == 201 and "30 days" in d.json()["preview"]
        assert c.post(f"/api/projects/{p['id']}/documents", json={"filename": "n.txt", "content_base64": b64(b"hello")}).status_code == 201
        assert len(c.get(f"/api/projects/{p['id']}/documents").json()) == 2
        from app import engine as wf
        from app.db import SessionLocal
        from app.models import Project
        with SessionLocal() as db:
            ctx = wf._context(db, db.get(Project, p["id"]), "intake")
        assert "brd.docx" in ctx and "30 days" in ctx
        c.delete(f"/api/projects/{p['id']}")


def test_build_target_enforcement_and_sync():
    with TestClient(app) as c:
        mk = lambda t: c.post("/api/projects", json={"name": t, "mode": "greenfield", "description": "x", "build_target": t}).json()  # noqa: E731
        h, w, i = mk("hybrid"), mk("web"), mk("ide")
        assert c.post("/api/projects", json={"name": "b", "mode": "greenfield", "build_target": "nope"}).status_code == 422
        pipe = c.get(f"/api/projects/{h['id']}").json()["pipeline"]
        assert [x["where"] for x in pipe] == ["web"] * 4 + ["ide"] * 4
        # a phase can only run in its configured environment
        assert c.post(f"/api/projects/{i['id']}/phases/intake/run", json={"client": "web"}).status_code == 400
        assert c.post(f"/api/projects/{w['id']}/phases/intake/run", json={"client": "ide"}).status_code == 400
        run = c.post(f"/api/projects/{h['id']}/phases/intake/run", json={"client": "web"}).json()
        assert run["status"] == "awaiting_approval"
        # sync: revision changes on every mutation and snapshots carry run output
        s1 = c.get(f"/api/projects/{h['id']}/sync").json()
        assert s1["changed"] and s1["runs"][0]["output"]
        assert not c.get(f"/api/projects/{h['id']}/sync", params={"since": s1["revision"]}).json()["changed"]
        c.post(f"/api/runs/{run['id']}/decision", json={"approve": True})  # approval is allowed from either client
        s2 = c.get(f"/api/projects/{h['id']}/sync", params={"since": s1["revision"]}).json()
        assert s2["changed"] and s2["revision"] != s1["revision"]
        assert c.post(f"/api/projects/{h['id']}/workspace", json={"path": "C:/code/app"}).json()["workspace_path"] == "C:/code/app"


def test_standard_agents_cover_all_phases():
    with TestClient(app) as c:
        agents = c.get("/api/agents").json()
        phases = ["intake", "requirements", "architecture", "planning", "development",
                  "review_security", "qa", "devops"]
        for ph in phases:
            a = [x for x in agents if x["phase"] == ph]
            assert a and a[0]["skills"], ph


def test_settings_sections_behaviour():
    with TestClient(app) as c:
        assert "benchmarks" in c.get("/api/settings/sections").json()
        b = c.put("/api/settings/section/benchmarks", json={"enabled": True, "target_score": 8}).json()
        assert b["enabled"] and b["target_score"] == 8 and b["repair_attempts"] == 2
        # connection tokens are masked on read and kept when blank
        c.put("/api/settings/section/connections", json={"profiles": [{"name": "jira", "type": "jira", "token": "s3cret"}]})
        c.put("/api/settings/section/connections", json={"profiles": [{"name": "jira", "type": "jira", "token": ""}]})
        got = c.get("/api/settings/section/connections").json()["profiles"][0]
        assert got["token_set"] is True and "token" not in got
        # benchmark loop with an unscorable (mock) judge must still finish and record meta
        c.put("/api/settings/section/security", json={"allowed_extensions": ["txt"]})
        p = c.post("/api/projects", json={"name": "S", "mode": "greenfield", "description": "x"}).json()
        import base64 as b64
        bad = c.post(f"/api/projects/{p['id']}/documents", json={"filename": "a.exe", "content_base64": b64.b64encode(b"x").decode()})
        assert bad.status_code == 415
        c.put("/api/settings/section/security", json={"allowed_extensions": []})
        run = c.post(f"/api/projects/{p['id']}/phases/intake/run", json={}).json()
        assert run["status"] == "awaiting_approval" and "benchmark" in run["meta"]
        c.put("/api/settings/section/validation", json={"min_chars": 100000, "on_fail": "reject"})
        run = c.post(f"/api/projects/{p['id']}/phases/intake/run", json={}).json()
        assert run["status"] == "rejected" and run["meta"]["validation"]
        assert c.post("/api/settings/factory-reset", json={"scope": "settings"}).status_code == 400
        assert c.post("/api/settings/factory-reset", json={"scope": "settings", "confirm": "RESET"}).status_code == 200
        assert c.get("/api/settings/section/benchmarks").json()["enabled"] is False