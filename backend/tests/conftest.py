"""测试夹具：SQLite 内存库 + get_db 覆盖。

不进 TestClient 上下文（lifespan 会连真 MySQL 做 bootstrap）；需要初始 admin 的
用例显式调 ensure_initial_admin。覆盖 get_db 后，路由与 service 都走同一测试会话。
"""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.db.session import get_db
from app.main import app


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    session = factory()
    yield session
    session.close()
    engine.dispose()


@pytest.fixture()
def client(db_session):
    def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    test_client = TestClient(app)
    yield test_client
    test_client.close()
    app.dependency_overrides.clear()


def register_user(client: TestClient, username: str, password: str = "Passw0rd123") -> dict:
    resp = client.post("/api/auth/register", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()


def auth_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


VALID_PROFILE: dict = {
    "track": "AI 工具实测",
    "audience": "想用 AI 提效的职场人",
    "positioning": "只讲亲手跑过的工具",
    "boundary": {"text": "不聊政治", "tags": ["政治"]},
    "language_habits": {"text": "口语化短句", "tags": ["口语"]},
    "banned_words": ["震惊"],
    "values_bottomline": "不夸大效果",
    "sensitive_topics": ["医疗建议"],
    "speed_wpm": 280,
    "max_sentence_len": 25,
}
