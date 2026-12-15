# Observabilidad Local — Cines Unidos

El script consolidado [health_check.py](../scripts/health_check.py) ejecuta 6 verificaciones en menos de 5 segundos sin servicios externos (sin Grafana, Prometheus ni Sentry), registrando alertas en `logs/alerts.log` con deduplicación anti-spam de 1 hora (`logs/.alert_state.json`) y notificación de escritorio opcional vía `notify-send`.

---

## 1. Verificaciones incluidas

| # | Chequeo | Qué evalúa | Severidad |
|---|---|---|---|
| A | `backend` | `GET http://localhost:8000/v1/health` (fallback `/health`), timeout 3s, `status == "ok"` | `CRITICAL` si falla |
| B | `vista_sync` | Último timestamp en `logs/vista-sync.log` (o `MAX(fecha)` en `registros_venta_pos`) | `WARN` > 30 min · `CRITICAL` > 2 h |
| C | `stock_bajo` | Productos con `stock_actual <= stock_minimo` (lista máx. 10 en el mensaje) | `WARN` si > 0 |
| D | `ordenes_vencidas` | Órdenes `pendiente`/`asignada`/`en_proceso` con `fecha_programada < NOW()` | `WARN` si > 0 |
| E | `incidencias_abiertas` | Incidencias en estado `abierta` con `created_at > 24h` | `WARN` si > 0 |
| F | `backup_reciente` | Presencia de `backups/cines_db_YYYYMMDD_*.sql` con fecha de hoy | `WARN` si falta |

Si una verificación lanza una excepción, el fallo queda aislado y no bloquea las demás.

---

## 2. Formato e interpretación de `logs/alerts.log`

Cada línea sigue el formato:

```text
2026-12-01T19:45:00Z [WARN] [stock_bajo] (a3f91c2b8e4d109a) 4 productos con stock bajo: Combo Estreno Coleccionable (10/15), ...
```

- **Timestamp UTC:** momento exacto de detección.
- **Severidad:** `INFO` (todo sano), `WARN` (requiere atención operativa), `CRITICAL` (servicio caído o sync estancado > 2h).
- **Chequeo:** identificador de la verificación (`backend`, `vista_sync`, `stock_bajo`, etc.).
- **Hash (`a3f91c2b8e4d109a`):** huella de deduplicación usada para evitar repeticiones durante 1 hora y para silenciar alertas puntuales.

---

## 3. Programación automática cada 5 minutos

### Opción A: `cron` del usuario local (Linux / macOS)

Ejecuta `crontab -e` y agrega:

```cron
*/5 * * * * /ruta/al/proyecto/scripts/health_check_cron.sh
0 3 * * * /usr/sbin/logrotate -s /ruta/al/proyecto/logs/logrotate-alerts.state /ruta/al/proyecto/scripts/logrotate-alerts.conf
```

### Opción B: `systemd --user` timer (Linux)

```bash
mkdir -p ~/.config/systemd/user
cp deploy/health-check.service deploy/health-check.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now health-check.timer
systemctl --user list-timers --all
```

---

## 4. Silenciar temporalmente una alerta específica

Toma el hash entre paréntesis de `logs/alerts.log` (por ejemplo `a3f91c2b8e4d109a`) y ejecuta:

```bash
python scripts/health_check.py --silence a3f91c2b8e4d109a --hours 24
```

La alerta quedará suprimida en `logs/.alert_state.json` durante las horas indicadas. Para forzar una evaluación inmediata ignorando la ventana de deduplicación de 1 hora:

```bash
python scripts/health_check.py --force
```

---

## 5. Cómo añadir alertas por email (opcional con `msmtp`)

Si deseas recibir alertas `CRITICAL` por correo desde tu laptop sin levantar un servidor SMTP:

1. Instala `msmtp` y configura `~/.msmtprc` (permisos `chmod 600 ~/.msmtprc`):
   ```ini
   account default
   host smtp.gmail.com
   port 587
   auth on
   tls on
   user tu_correo@dominio.com
   password tu_app_password
   from tu_correo@dominio.com
   ```
2. Agrega un envío simple en `scripts/health_check_cron.sh` al final (o en `_notify_desktop` de `health_check.py`) cuando aparezca una nueva línea `[CRITICAL]` en `logs/alerts.log`:
   ```bash
   tail -n 1 logs/alerts.log | grep -q "\[CRITICAL\]" && \
     printf "Subject: [CRITICAL] Alerta Cines Unidos Local\n\n%s\n" "$(tail -n 5 logs/alerts.log)" | msmtp tu_correo@dominio.com
   ```
