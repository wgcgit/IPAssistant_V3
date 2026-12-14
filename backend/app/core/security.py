"""安全原语：bcrypt 密码哈希、不透明 token 生成与哈希。

会话形态见规格 §1：库里只存 token 的 SHA-256，明文 token 只在登录响应里出现一次。
"""
import hashlib
import secrets

import bcrypt


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("ascii")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("ascii"))
    except ValueError:
        return False


def generate_token() -> str:
    """32 字节随机 → 43 字符 URL-safe 明文 token（响应一次性返回，不落库）。"""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def validate_password_strength(password: str) -> str | None:
    """返回 None 表示合格；否则返回中文错误文案（P01 弹层口径：≥10 位且含字母与数字）。"""
    if len(password) < 10:
        return "密码至少 10 位"
    if not any(c.isalpha() for c in password):
        return "密码必须包含字母"
    if not any(c.isdigit() for c in password):
        return "密码必须包含数字"
    return None

USERNAME_PATTERN = r"^[A-Za-z0-9_.+@-]+$"
USERNAME_RULE_HINT = "用户名只能包含字母、数字、下划线、点、减号、加号和 @（可直接用邮箱），长度 3–50 位"


def validate_username_chars(v: str) -> str:
    """用户名字符集校验：允许邮箱式账号名（2026-12-14 主理人验收反馈）。
    返回空串=通过；否则返回中文提示。"""
    import re

    if not re.match(USERNAME_PATTERN, v or ""):
        return USERNAME_RULE_HINT
    return ""
