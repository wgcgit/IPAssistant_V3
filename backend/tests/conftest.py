"""Pytest 共享夹具。

注意（沿 V2 教训）：不依赖真实 MySQL 的接口测试优先；需要库的用例打 marker，
跑全量前先起本机库。全量 pytest 放后台跑并写文件（V2 本机全量 >10 分钟）。
"""
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)
