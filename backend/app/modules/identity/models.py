from sqlalchemy import Boolean, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, IdMixin, TimestampMixin


class User(IdMixin, TimestampMixin, Base):
    __tablename__ = "users"

    phone_e164: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False, default="agent")  # admin | agent
    locale: Mapped[str] = mapped_column(String(5), nullable=False, default="uz")
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # Telegram username (without @) the public site links to for this realtor's listings
    telegram: Mapped[str | None] = mapped_column(String(32))
