"""ORM 实体汇总：Alembic target_metadata 靠这里的导入拾取全部表。"""
from app.models.article import Article
from app.models.article_type import ArticleType
from app.models.profile import Profile
from app.models.session import Session
from app.models.user import User

__all__ = ["User", "Profile", "Session", "ArticleType", "Article"]
