# ==============================================================================
# Cines Unidos Operaciones · Backend FastAPI + ReportLab + openpyxl
# Compatible con Render Free (runtime Docker, $PORT dinámico) y Docker Compose
# ==============================================================================
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    TZ=America/Caracas \
    PORT=8010

WORKDIR /app

# Dependencias del sistema para psycopg2, Pillow, ReportLab y tzdata
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    libjpeg62-turbo-dev \
    zlib1g-dev \
    tzdata \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt /app/requirements.txt
RUN pip install --upgrade pip && pip install -r /app/requirements.txt

COPY alembic.ini /app/alembic.ini
COPY alembic /app/alembic
COPY app /app/app
COPY images.png /app/images.png
COPY brands /app/brands

# Usuario no-root para endurecimiento de contenedor
RUN useradd --create-home --shell /bin/bash appuser \
    && mkdir -p /app/logs \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8010

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/health" || exit 1

# Permite ejecutar migraciones Alembic al iniciar si RUN_MIGRATIONS_ON_START=true
CMD ["sh", "-c", "if [ \"$RUN_MIGRATIONS_ON_START\" = \"true\" ]; then alembic upgrade head; fi && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8010} --proxy-headers"]
