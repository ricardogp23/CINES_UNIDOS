# Guía de Troubleshooting Local — Cines Unidos

Soluciones rápidas a los errores más frecuentes al operar el sistema localmente.

---

## 1. Puerto ocupado (`8000` o `3000`)

**Síntoma:** `Address already in use` o `EADDRINUSE` en `logs/backend.log` o `logs/frontend.log`.

**Solución:**
```bash
./stop.sh
./status.sh
```
Si quedó un proceso huérfano fuera de `logs/*.pid`:
- **Windows (PowerShell):**
  ```powershell
  Get-NetTCPConnection -LocalPort 8000,3000 -ErrorAction SilentlyContinue | Select-Object LocalPort, OwningProcess
  Stop-Process -Id <PID> -Force
  ```
- **Linux / macOS:**
  ```bash
  lsof -i :8000 -i :3000
  kill -9 <PID>
  ```

---

## 2. PostgreSQL no conecta (`connection refused` o `password authentication failed`)

**Síntoma:** `psycopg2.OperationalError` al arrancar FastAPI o ejecutar Alembic.

**Solución:**
1. Verifica que el servicio PostgreSQL esté corriendo:
   - **Windows:** `Get-Service *postgres*` (si está detenido: `Start-Service postgresql-x64-18`).
   - **Linux:** `sudo systemctl status postgresql`.
2. Confirma que `.env` apunta a `postgresql+psycopg2://cines_user:cines_pass@localhost:5432/cines_db`.
3. Ejecuta el script idempotente de configuración:
   ```bash
   PGPASSWORD=<clave_postgres> ./scripts/setup_db.sh
   ```

---

## 3. Migraciones pendientes (`UndefinedColumn` o `UndefinedTable`)

**Síntoma:** Error SQL indicando columna o tabla inexistente tras actualizar código.

**Solución:**
```bash
# Ver revisión actual vs head
alembic current
alembic heads

# Aplicar migraciones pendientes
alembic upgrade head
```

---

## 4. Chunks JS en `404` en Next.js (`main-app.js 404`)

**Síntoma:** La página `/login` renderiza HTML pero los botones no responden o hacen submit nativo (`GET /login?`).

**Causa:** Mezcla de archivos en `frontend/.next` entre `npm run dev` y `npm run build`.

**Solución:**
```bash
./stop.sh
rm -rf frontend/.next
./start.sh --stable   # o ./start.sh para modo dev limpio
```

---

## 5. Error en sincronización VISTA (`VistaConfigError` / `VistaFetchError`)

**Síntoma:** `logs/vista-sync.log` muestra `VISTA_SOURCE no está configurado` o `HTTP 401/500`.

**Solución:**
1. Verifica `VISTA_SOURCE` (`csv`, `db` o `api`) y sus variables asociadas en `.env` (ver `.env.example`).
2. Para `csv`, valida que el archivo exista en `VISTA_CSV_PATH` con cabecera `external_id,fecha,monto,producto_sku,cine_id` y sin duplicados internos.
3. Para `db`, verifica que `VISTA_DB_QUERY` empiece por `SELECT` o `WITH` (cualquier query de escritura es bloqueada por diseño).
4. Para `api`, confirma `VISTA_API_URL`, `VISTA_API_AUTH_TYPE` (`bearer` o `api_key`) y `VISTA_API_TOKEN`.

---

## 6. Error `401 Unauthorized` o sesión expirada en el navegador

**Causa:** El token JWT dura 8 horas (`ACCESS_TOKEN_EXPIRE_MINUTES=480`) o `SECRET_KEY` cambió al reiniciar el backend.

**Solución:** Inicia sesión nuevamente en `http://localhost:3000/login` (por ejemplo `admin@cines.local` / `Admin123!`). Si el usuario inicial no existe, corre `python scripts/seed_admin.py`.
