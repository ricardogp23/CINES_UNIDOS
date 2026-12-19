from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parent.parent.parent / ".env"


class Settings(BaseSettings):
    """Configuración central de la aplicación cargada desde variables de entorno."""

    model_config = SettingsConfigDict(
        env_file=str(_ROOT_ENV),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "Cines Unidos - Gestión Interna API"
    app_env: str = "production"
    api_v1_prefix: str = "/v1"
    debug: bool = False
    database_url: str = "postgresql+psycopg2://cines_user:cines_pass@localhost:5432/cines_db"
    secret_key: str = "cines-unidos-super-secret-key-change-in-production-2026"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 480

    # --- Conector VISTA (Adapter Pattern) ---
    vista_source: str = ""  # csv | db | api | connect
    vista_csv_path: str = ""
    vista_csv_processed_dir: str = ""

    vista_db_dialect: str = "postgresql"  # postgresql | mssql_pyodbc | mssql_pymssql
    vista_db_odbc_driver: str = "ODBC Driver 18 for SQL Server"
    vista_db_host: str = ""
    vista_db_port: int = 5432
    vista_db_name: str = ""
    vista_db_user: str = ""
    vista_db_password: str = ""
    vista_db_query: str = ""

    vista_api_url: str = ""
    vista_api_auth_type: str = "bearer"  # bearer | api_key | connect_token
    vista_api_token: str = ""
    vista_api_key_header: str = "X-API-Key"
    vista_api_timeout_seconds: float = 15.0

    # Vista Connect API / OCAPI (licencia oficial Vista Entertainment Solutions)
    vista_connect_base_url: str = ""
    vista_connect_token: str = ""
    vista_connect_tenant_id: str = ""
    vista_connect_timeout_seconds: float = 20.0

    # --- Tareas Programadas Cloud (Supabase pg_cron -> FastAPI) y Correo Ejecutivo ---
    cron_secret: str = ""
    google_mail_bridge_url: str = ""
    resend_api_key: str = ""
    brevo_api_key: str = ""
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""
    smtp_from_name: str = "Cines Unidos · Operaciones del Circuito"
    report_recipients: str = ""  # Correos separados por coma


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


settings: Settings = get_settings()
