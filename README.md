# Cines Unidos · Plataforma de Operaciones del Circuito & Inventario ERP

Sistema interno de gestión operativa, mantenimiento (CMMS), caramelería e inventario ERP de doble partida para las **20 sedes de Cines Unidos en Venezuela**.

---

## Arquitectura General

| Capa | Tecnología | Despliegue Cloud ($0 / mes) |
| :--- | :--- | :--- |
| **Base de Datos + Crons** | PostgreSQL 17 · SQLAlchemy 2.0 · Alembic · `pg_cron` + `pg_net` | **Supabase Free** |
| **Backend API + Reportes** | Python 3.12 · FastAPI · ReportLab (PDF) · openpyxl (Excel) | **Render Free (Docker)** |
| **Frontend Web** | Next.js 15 · React 19 · TypeScript · Tailwind CSS (Modo Claro + Oscuro Graphite) | **Vercel Free** *(+ Docker incluido)* |
| **Correo Ejecutivo 6:00 AM** | HTML inline tabular + PDF vectorial adjunto | **Brevo API HTTPS (443)** o **SMTP TLS** |

```text
[ Navegador ] ──▶ [ Vercel Free: Next.js 15 ]
                         │  HTTPS (/backend/v1/*)
                         ▼
                  [ Render Free: Docker FastAPI + ReportLab ] ──▶ [ Brevo HTTPS / SMTP ] (PDF 06:00 AM)
                         ▲                          │
      pg_cron + pg_net   │ (X-Cron-Secret)          │ SQLAlchemy SSL (:5432 Pooler)
      (12:58 / 01:00 /   │                          ▼
       01:15 / 05:58 /   └────────────── [ Supabase Free: PostgreSQL + Vault ]
       06:00 AM VET)
```

---

## Módulos Principales

1. **Resumen Hoy (`/resumen`):** Excepciones activas, tasa oficial BCV (`USD` / `EUR`) y estado del circuito.
2. **Sedes (`/sedes`) y Configuración Maestra (`/configuracion`):**
   - **Sedes:** Alta, edición, cobertura de salas y aprovisionamiento automático de almacenes base.
   - **Salas:** Inventario de salas, capacidades en butacas y estado operativo.
   - **Almacenes (Catálogo Maestro):** 60 almacenes físicos (`DEP`, `CAR`, `FRI` por sede). Control estricto de gobierno: solo `rol: sistema` (Superusuario) puede crear, renombrar o desactivar almacenes; `gerente` accede en modo verificación.
   - **Tránsitos (Catálogo Maestro):** Gestión de ubicaciones puente de tránsito (`TRN-CIRCUITO` troncal y rutas configurables).
3. **Incidencias (`/incidencias`) y Mantenimiento CMMS (`/activos`, `/ordenes`):**
   - Tickets con seguimiento cronológico por tipo de gestión (`nota`, `llamada`, `whatsapp`, `correo`, `visita`), equipos afectados y órdenes de trabajo preventivas/correctivas.
4. **Caramelería (`/productos`):**
   - Precios en USD y Bs. (tasa BCV oficial), desglose por ubicación (`Depósito / Barra / Cuarto Frío / Tránsito`), semáforo de stock y accesos directos de operación (`Recibir 101`, `Surtir 311`, `Transf. 303`).
5. **Inventario ERP (`/movimientos`):**
   - Motor de doble partida con bloqueos transaccionales `SELECT ... FOR UPDATE`, correlativos automáticos y códigos tipo SAP (`101`, `311/313/315`, `303/305`, `261`, `201`, `551`, `701/702`, `102`).
   - Control valorizado de **Inventario en Tránsito (`TRN-CIRCUITO`)**, **Kardex Inmutable** con saldos `antes -> después`, **Conteo Físico** y popup detallado al hacer clic en cualquier fila.
6. **Reportería Ejecutiva Python (`/v1/reportes/*`):**
   - Exportación instantánea en **Excel (.xlsx)** y **PDF vectorial (.pdf)** respetando todos los filtros activos de cada módulo, con identidad visual corporativa de Cines Unidos.
7. **Personal, Turnos, Disponibilidad y Usuarios (`/turnos`, `/disponibilidad`, `/usuarios`):**
   - Cuadrantes por sede/área y control de acceso RBAC con overrides por usuario.

---

## Tareas Programadas Automáticas (Supabase `pg_cron` · Hora Venezuela UTC-4)

El script [deploy/supabase_pg_cron_setup.sql](deploy/supabase_pg_cron_setup.sql) configura 5 jobs (incluyendo despertadores para contenedores gratuitos en *spin down*):

| Hora VET | Cron UTC | Acción | Objetivo |
| :--- | :--- | :--- | :--- |
| **12:58 AM** | `58 4 * * *` | `GET /health` | Despierta el contenedor Docker en Render Free |
| **01:00 AM** | `0 5 * * *` | `POST /v1/cron/bcv-sync` | Actualiza tasa oficial BCV (USD/EUR), verifica en `tasa_cambio_bcv` y registra en `cron_ejecuciones_log` |
| **01:15 AM** | `15 5 * * *` | `SELECT public.verificar_bcv_1am()` | Verifica directo en PostgreSQL si la tasa del día quedó guardada; si falló, dispara reintento automático |
| **05:58 AM** | `58 9 * * *` | `GET /health` | Despierta el contenedor Docker antes del envío matutino |
| **06:00 AM** | `0 10 * * *` | `POST /v1/cron/reporte-ejecutivo-6am` | Genera el PDF Ejecutivo Diario (ReportLab) y envía correo HTML + PDF adjunto (con idempotencia anti-duplicados) |

Endpoints administrativos adicionales (autenticados con `X-Cron-Secret` o JWT de `gerente`/`sistema`):
- `GET /v1/cron/status` — Estado de verificación BCV de hoy e historial de corridas (`cron_ejecuciones_log`).
- `GET /v1/cron/reporte-ejecutivo-6am/preview-pdf` — Descarga inmediata del PDF ejecutivo diario.
- `POST /v1/cron/reporte-ejecutivo-6am?dry_run=true` — Prueba completa sin enviar correo.
- `POST /v1/cron/reporte-ejecutivo-6am?force=true` — Fuerza reenvío manual el mismo día.

---

## Ejecución con Docker

### 1. Docker conectado a Supabase (BD externa)
```bash
cp .env.supabase.example .env.supabase
# Complete DATABASE_URL (Session Pooler :5432?sslmode=require), SECRET_KEY, CRON_SECRET y correo
docker compose -f docker-compose.supabase.yml --env-file .env.supabase up -d --build
```
- Frontend: `http://localhost:3000`
- Backend API + Swagger: `http://localhost:8010/docs`

### 2. Docker completo local (PostgreSQL 17 + Backend + Frontend)
```bash
docker compose up -d --build
```

---

## Guía Rápida de Despliegue en la Nube ($0 / mes)

### Paso 1 — Base de Datos en Supabase
1. Crea un proyecto gratuito en **Supabase** y copia el connection string del **Session Pooler (puerto `5432`, IPv4)** añadiendo `?sslmode=require`.
2. Aplica las migraciones (o deja `RUN_MIGRATIONS_ON_START=true` en el primer arranque del backend):
   ```bash
   DATABASE_URL="postgresql+psycopg2://postgres.<REF>:<PASS>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require" alembic upgrade head
   ```
3. *(Opcional)* Si deseas migrar los datos existentes de producción local:
   ```bash
   pg_dump -Fc -d cines_db -f cines_db_prod.dump
   pg_restore --no-owner --no-acl -d "postgresql://postgres.<REF>:<PASS>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require" cines_db_prod.dump
   ```

### Paso 2 — Backend Docker en Render Free
1. Conecta este repositorio GitHub en **Render → New → Web Service** (o usa el Blueprint `render.yaml`).
2. Selecciona **Runtime: Docker** y `Dockerfile Path: ./docker/Dockerfile.backend`.
3. Configura las variables de entorno según `.env.supabase.example`:
   - `DATABASE_URL`, `SECRET_KEY`, `CRON_SECRET`, `RUN_MIGRATIONS_ON_START=true`
   - `BREVO_API_KEY`, `SMTP_FROM_EMAIL`, `SMTP_FROM_NAME`, `REPORT_RECIPIENTS`
4. Verifica que `https://<tu-servicio>.onrender.com/health` responda `{"status":"ok"}`.

### Paso 3 — Frontend Next.js en Vercel Free
1. Importa este repositorio en **Vercel** configurando **Root Directory: `frontend`**.
2. Define la variable de entorno:
   - `NEXT_PUBLIC_API_URL=https://<tu-servicio>.onrender.com`
   - `NEXT_PUBLIC_APP_ENV=production`
3. Despliega y verifica acceso en `https://<tu-proyecto>.vercel.app/login`.

### Paso 4 — Activar Crons en Supabase
1. Abre **Supabase → SQL Editor**, pega [deploy/supabase_pg_cron_setup.sql](deploy/supabase_pg_cron_setup.sql).
2. Reemplaza `cines_backend_url` (URL de Render) y `cines_cron_secret` (el mismo `CRON_SECRET` de Render).
3. Ejecuta el script y confirma que aparezcan los 5 jobs `cines_*` activos.

---

## Desarrollo Local sin Docker

```bash
# Backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8010

# Frontend
cd frontend
npm ci
npm run build
npm run start -- -p 3000
```
