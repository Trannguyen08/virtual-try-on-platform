from collections.abc import Generator
from fastapi import Request
from sqlalchemy.orm import Session

from backend.services.orchestrator import TryOnOrchestrator


def get_orchestrator(request: Request) -> TryOnOrchestrator:
    return request.app.state.orchestrator


def get_db(request: Request) -> Generator[Session, None, None]:
    sessions = request.app.state.sessions
    with sessions() as session:
        yield session
