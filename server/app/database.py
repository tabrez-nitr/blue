from collections.abc import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}

engine = create_async_engine(
    settings.database_url,
    echo=False,
    future=True,
    connect_args=connect_args,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session


async def init_db() -> None:
    # Ensure all ORM models are registered before creating tables
    from app import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Lightweight SQLite column migration for existing local databases
        if settings.database_url.startswith("sqlite"):
            result = await conn.execute(text("PRAGMA table_info(users)"))
            cols = {row[1] for row in result.fetchall()}
            if "password_hash" not in cols:
                await conn.execute(text("ALTER TABLE users ADD COLUMN password_hash TEXT"))
            if "username" not in cols:
                await conn.execute(text("ALTER TABLE users ADD COLUMN username TEXT"))
                await conn.execute(
                    text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_username ON users (username)")
                )
