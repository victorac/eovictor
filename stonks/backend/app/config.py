from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    environment: str = "development"
    database_url: str  # required — set DATABASE_URL env var
    notes_dir: str = "./data/notes"
    secret_key: str  # required — set SECRET_KEY env var
    algorithm: str = "HS256"
    token_expire_minutes: int = 15
    refresh_token_expire_days: int = 7
    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:80", "http://localhost"]

    # Cookies — use Lax+insecure for local HTTP, Strict+secure for prod HTTPS
    cookie_secure: bool = False
    cookie_samesite: str = "lax"

    # AWS / S3 — empty means use local filesystem
    aws_region: str = "us-east-1"
    s3_files_bucket: str = ""

    # Seeded admin credentials (required in non-development envs)
    admin_email: str = ""
    admin_password: str = ""

    # Error tracking
    sentry_dsn: str = ""

    model_config = SettingsConfigDict(env_file=".env")


settings = Settings()
