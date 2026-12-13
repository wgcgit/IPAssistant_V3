"""测试夹具：SQLite 内存库 + get_db 覆盖。

不进 TestClient 上下文（lifespan 会连真 MySQL 做 bootstrap）；需要初始 admin 的
用例显式调 ensure_initial_admin。覆盖 get_db 后，路由与 service 都走同一测试会话。
SQLite 开 foreign_keys pragma：让 DB 级 ON DELETE CASCADE 与生产 MySQL 同语义
（ORM 关系配了 passive_deletes 时靠它删级联行）。
"""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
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

    @event.listens_for(engine, "connect")
    def _fk_pragma(dbapi_conn, _record):
        dbapi_conn.execute("pragma foreign_keys=ON")

    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    session = factory()
    yield session
    session.close()
    engine.dispose()


class FakeGateway:
    """脚本化 gateway：pop 响应队列；空了用默认文本。记录调用次数与消息。"""

    model = "fake-model"

    def __init__(self, responses: list[str] | None = None, default: str | None = None):
        self.responses = list(responses or [])
        self.default = default or '{"layers": {"hook": "测试钩子"}, "missing": []}'
        self.calls: list[list[dict]] = []

    def chat(self, messages, *, temperature: float = 0.3) -> str:
        self.calls.append(messages)
        if self.responses:
            return self.responses.pop(0)
        return self.default


@pytest.fixture()
def fake_gateway(monkeypatch, db_session):
    """注入：拆解服务的会话工厂=测试会话工厂、gateway=FakeGateway、提交=同步直调。

    依赖了 deconstruct_service 的模块级可注入点（规格 §4.2 测试确定性约定）。
    """
    from app.services import deconstruct_service

    gw = FakeGateway()
    factory = sessionmaker(bind=db_session.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(deconstruct_service, "_session_factory", factory)
    monkeypatch.setattr(deconstruct_service, "_gateway_factory", lambda: gw)
    monkeypatch.setattr(deconstruct_service, "_submit", lambda fn: fn())
    return gw


@pytest.fixture()
def deconstruct_sync(monkeypatch, db_session):
    """同 fake_gateway，但返回 (FakeGateway, 会话工厂)，供状态机用例手工驱动。"""
    from app.services import deconstruct_service

    gw = FakeGateway()
    factory = sessionmaker(bind=db_session.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(deconstruct_service, "_session_factory", factory)
    monkeypatch.setattr(deconstruct_service, "_gateway_factory", lambda: gw)
    monkeypatch.setattr(deconstruct_service, "_submit", lambda fn: fn())
    return gw, factory


@pytest.fixture()
def client(db_session):
    def override_get_db():
        yield db_session
        # 请求收尾：提交并清空身份映射——worker 在独立会话写入后，
        # 同一会话的下一次查询必须回库重读（expire_on_commit=False 会缓存旧值）
        db_session.commit()
        db_session.expire_all()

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
