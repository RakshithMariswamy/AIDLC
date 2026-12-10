# AIDLC Platform

Agentic SDLC with three pillars: **Discovery** (legacy → graph → requirements/DB schema), **Greenfield** and **Brownfield** (8 phases: Intake, Requirements, Architecture, Planning, Development, Review & Security, QA, DevOps).

Stack: React + TypeScript + MUI (frontend), FastAPI + SQLAlchemy (backend), PostgreSQL (database), optional Neo4j mirror, LiteLLM for LLM-agnostic calls.

## Run

```powershell
# 1. Database (optional, needs Docker) - skip to use the default SQLite
docker compose up -d postgres

# 2. Backend
cd backend
python -m venv .venv; .\.venv\Scripts\pip install -r requirements.txt
# optional real LLMs / Neo4j: .\.venv\Scripts\pip install litellm neo4j
# SQLite (./aidlc.db) is the default; for Postgres: $env:DATABASE_URL="postgresql+psycopg://aidlc:aidlc@localhost:5432/aidlc"
.\.venv\Scripts\uvicorn app.main:app --reload --port 8000

# 3. Frontend
cd frontend; npm install; npm run dev     # http://localhost:5173
```

Tests: `cd backend; .\.venv\Scripts\python -m pytest`

## Try it
1. Settings: keep **Mock** for an offline demo, or pick a provider and add a key.
2. Projects → New → **Discovery**, source path `samples\legacy-java-app` (absolute) → *Scan legacy code*.
3. Greenfield: run each phase, then Approve to unlock the next one.
4. Agents: edit prompts, skills, model, approval gate. Export/Import packs to share agents.

## Layout
- `backend/app/engine.py`: phase workflow + approval gates (swap in LangGraph behind this interface)
- `backend/app/discovery.py`: static scan → graph → BRD / tech requirements / data dictionary
- `backend/app/llm.py`: model gateway with fallback
- `backend/app/seed.py`: default phases, skills, agents
