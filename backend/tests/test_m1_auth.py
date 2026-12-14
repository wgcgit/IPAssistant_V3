

def test_register_email_style_username(client, db_session):
    """验收反馈（2026-12-14）：用户名允许邮箱式（@/+）——主理人用邮箱注册被 422 拦。"""
    resp = client.post(
        "/api/auth/register",
        json={"username": "zhanghang@163.com", "password": "123456qwerty"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["username"] == "zhanghang@163.com"
    # 登录也走同一账号名（登录接口不限字符集）
    login = client.post(
        "/api/auth/login",
        json={"username": "zhanghang@163.com", "password": "123456qwerty"},
    )
    assert login.status_code == 200, login.text


def test_register_invalid_username_chinese_message(client, db_session):
    """非法字符 → 422 且错误文案是中文（原先是英文正则原文）。"""
    resp = client.post(
        "/api/auth/register",
        json={"username": "张 hang", "password": "123456qwerty"},
    )
    assert resp.status_code == 422, resp.text
    detail = resp.json()["detail"]
    msg = detail[0]["msg"] if isinstance(detail, list) else str(detail)
    assert "用户名" in msg and "邮箱" in msg
