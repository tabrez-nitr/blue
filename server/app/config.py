from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: str = "development"
    app_url: str = "http://localhost:3000"
    api_url: str = "http://localhost:8000"
    database_url: str = "sqlite+aiosqlite:///./orbit.db"

    default_timezone: str = "Asia/Kolkata"
    default_currency: str = "INR"
    default_year: int = 2027
    default_monthly_budget_paise: int = 1_500_000  # ₹15,000.00

    # Comma-separated list of authorized Google emails (enforced server-side)
    allowed_emails: str = ""

    # Google OAuth 2.0
    google_client_id: str = ""
    google_client_secret: str = ""

    # 32-byte hex key (64 hex chars) for AES-GCM encryption of Gmail refresh tokens at rest
    encryption_key: str = ""

    # Web Push VAPID
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:you@example.com"

    @property
    def allowed_emails_set(self) -> set[str]:
        return {e.strip().lower() for e in self.allowed_emails.split(",") if e.strip()}

    @property
    def is_google_configured(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret)

    @property
    def is_dev(self) -> bool:
        return self.environment.lower() == "development"


settings = Settings()
