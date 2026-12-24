"""Explicit database provisioning and real JWTs for integration tests."""
from alembic import command
from alembic.config import Config
from backend.db.session import make_engine
from backend.db.models import UserRecord, ResourceOwnerRecord
from backend.core.security import create_access_token


def migrate(url):
    from pathlib import Path
    from sqlalchemy.engine import make_url
    parsed = make_url(url)
    if parsed.drivername.startswith("sqlite") and parsed.database and parsed.database != ":memory:":
        Path(parsed.database).parent.mkdir(parents=True, exist_ok=True)
    engine = make_engine(url)
    with engine.begin() as connection:
        config = Config("alembic.ini")
        config.attributes["connection"] = connection
        command.upgrade(config, "head")
    engine.dispose()


def authenticate(client, user_id="phase0-user-a"):
    app = client.app
    with app.state.sessions.begin() as session:
        if session.get(UserRecord, user_id) is None:
            session.add(UserRecord(id=user_id, email=f"{user_id}@example.com", full_name="Test User", is_verified=True))
    token, _, _ = create_access_token(user_id, "user", app.state.settings)
    client.headers["Authorization"] = f"Bearer {token}"
    return user_id


def grant(client, kind, identifier, user_id="phase0-user-a"):
    with client.app.state.sessions.begin() as session:
        session.add(ResourceOwnerRecord(resource_type=kind, resource_id=identifier, user_id=user_id))
