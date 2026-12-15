# Restauración de Base de Datos Local (`cines_db`)

Esta guía describe cómo restaurar un respaldo generado por `scripts/backup_db.sh` (`backups/cines_db_YYYYMMDD_HHMMSS.sql`) en el entorno PostgreSQL local.

## 1. Detener la aplicación antes del restore

```bash
./stop.sh
```

## 2. Restaurar desde archivo `.sql`

### En Linux / macOS / Git Bash

```bash
export PGPASSWORD=cines_pass
psql -h localhost -p 5432 -U cines_user -d cines_db -v ON_ERROR_STOP=1 -f backups/cines_db_YYYYMMDD_HHMMSS.sql
```

### En Windows (PowerShell)

```powershell
$env:PGPASSWORD = "cines_pass"
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -h localhost -p 5432 -U cines_user -d cines_db -v ON_ERROR_STOP=1 -f backups\cines_db_YYYYMMDD_HHMMSS.sql
```

## 3. Verificar esquema y migraciones

```bash
# Confirmar tablas restauradas
psql -h localhost -p 5432 -U cines_user -d cines_db -c "\dt"

# Confirmar que Alembic esté al día con head
./venv/bin/alembic upgrade head   # o .\venv\Scripts\alembic.exe upgrade head en Windows
```

## 4. Reiniciar el sistema

```bash
./start.sh
./status.sh
```
