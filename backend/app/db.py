import os

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

# SQLite is the default for zero-setup local runs; for Postgres set
# DATABASE_URL=postgresql+psycopg://aidlc:aidlc@localhost:5432/aidlc
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./aidlc.db")

_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
