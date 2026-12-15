"""
Servicio de Envío de Reporte Ejecutivo Diario (06:00 AM VET) — Cines Unidos.
Construye un correo HTML tabular 100 % inline compatible con Gmail Desktop/Mobile y Outlook
con la identidad oficial de Cines Unidos (#C00A25 / #4A1520) + adjunta el PDF vectorial ReportLab.

Soporta doble transporte gratuito:
  1. Brevo Transactional Email API por HTTPS (puerto 443) -> ideal para Render Free (donde SMTP 587/465 está bloqueado).
  2. SMTP TLS (smtp.gmail.com:587 o corporativo) -> ideal para Docker local o VPS con SMTP abierto.
"""

from __future__ import annotations

import base64
import html
import json
import logging
import smtplib
import urllib.error
import urllib.request
from email import encoders
from email.mime.base import MIMEBase
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.services.reportes.ejecutivo_diario_pdf import ReporteEjecutivoDiarioBundle

logger = logging.getLogger("cines_unidos.mailer")

BREVO_API_URL = "https://api.brevo.com/v3/smtp/email"
RESEND_API_URL = "https://api.resend.com/emails"


def _esc(val: Any) -> str:
    return html.escape(str(val if val is not None else ""))


def _get_db_config(db: Session | None, clave: str) -> str:
    if db is None:
        return ""
    try:
        row = db.execute(
            text("SELECT valor FROM public.sistema_configuracion WHERE clave = :k LIMIT 1"),
            {"k": clave},
        ).first()
        return str(row[0]).strip() if row and row[0] else ""
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass
        return ""


def get_google_bridge_url(db: Session | None = None) -> str:
    return settings.google_mail_bridge_url.strip() or _get_db_config(db, "google_mail_bridge_url")


def parse_recipients(raw: str | None = None, db: Session | None = None) -> list[str]:
    source = raw if raw is not None else (settings.report_recipients.strip() or _get_db_config(db, "report_recipients"))
    if not source:
        return []
    return [addr.strip() for addr in source.replace(";", ",").split(",") if addr.strip() and "@" in addr]


def render_executive_email_html(bundle: ReporteEjecutivoDiarioBundle) -> str:
    """Plantilla HTML tabular con CSS 100 % inline y paleta oficial Cines Unidos (#C00A25 / #4A1520)."""
    kpi_rows: list[str] = []
    for i in range(0, len(bundle.kpis_email), 2):
        pair = bundle.kpis_email[i : i + 2]
        cells: list[str] = []
        for idx, (lbl, val, sub) in enumerate(pair):
            accent = "#C00A25" if (i + idx) in (0, 2) else "#4A1520"
            cells.append(
                f'<td width="50%" valign="top" style="padding:6px;">'
                f'<table width="100%" cellpadding="0" cellspacing="0" border="0" '
                f'style="background:#FFFFFF;border:1px solid #D0D5DD;border-top:3px solid {accent};border-radius:4px;">'
                f'<tr><td style="padding:12px 14px;">'
                f'<div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.3px;margin-bottom:4px;">{_esc(lbl)}</div>'
                f'<div style="font-size:20px;font-weight:700;color:#0F172A;font-family:Consolas,monospace;line-height:1.2;">{_esc(val)}</div>'
                f'<div style="font-size:11px;color:#475569;margin-top:4px;line-height:1.35;">{_esc(sub)}</div>'
                f'</td></tr></table></td>'
            )
        if len(cells) == 1:
            cells.append('<td width="50%" style="padding:6px;"></td>')
        kpi_rows.append(f"<tr>{''.join(cells)}</tr>")

    hl_html = "".join(
        f'<tr><td style="padding:9px 12px;border-left:3px solid #C00A25;background:#F8FAFC;'
        f'font-size:13px;color:#1E293B;line-height:1.45;">{item}</td></tr>'
        f'<tr><td style="height:6px;"></td></tr>'
        for item in bundle.highlights
    )

    return f"""<!DOCTYPE html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F1F5F9;padding:20px 10px;">
    <tr>
      <td align="center">
        <table width="640" cellpadding="0" cellspacing="0" border="0" style="max-width:640px;width:100%;background:#FFFFFF;border:1px solid #D0D5DD;border-radius:6px;overflow:hidden;">
          <!-- Cabecera ejecutiva Cines Unidos -->
          <tr>
            <td style="background:#4A1520;border-bottom:4px solid #E4002B;padding:20px 24px;">
              <div style="font-size:11px;font-weight:700;color:#F8FAFC;letter-spacing:1.2px;text-transform:uppercase;opacity:0.9;">
                CINES UNIDOS · OPERACIONES DEL CIRCUITO
              </div>
              <div style="font-size:21px;font-weight:700;color:#FFFFFF;margin-top:4px;line-height:1.25;">
                Reporte Ejecutivo Diario · Corte 06:00 AM
              </div>
              <div style="font-size:12px;color:#E2E8F0;margin-top:6px;">
                Fecha de emisión: {_esc(bundle.fecha_corte_str)}
              </div>
            </td>
          </tr>

          <!-- Cintillo Tasa BCV -->
          <tr>
            <td style="background:#FBFCFC;border-bottom:1px solid #D0D5DD;padding:10px 24px;font-size:12px;color:#0F172A;font-weight:600;">
              &#9679; {_esc(bundle.bcv_line)}
            </td>
          </tr>

          <!-- KPIs 2x2 -->
          <tr>
            <td style="padding:16px 18px 8px 18px;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                {"".join(kpi_rows)}
              </table>
            </td>
          </tr>

          <!-- Hallazgos ejecutivos -->
          <tr>
            <td style="padding:8px 24px 16px 24px;">
              <div style="font-size:12px;font-weight:700;color:#4A1520;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px;">
                Hallazgos y Puntos de Atención del Día
              </div>
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                {hl_html}
              </table>
            </td>
          </tr>

          <!-- Nota de adjunto PDF -->
          <tr>
            <td style="padding:0 24px 18px 24px;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FBFCFC;border:1px solid #D0D5DD;border-radius:4px;">
                <tr>
                  <td style="padding:12px 14px;font-size:12px;color:#334155;line-height:1.45;">
                    <strong style="color:#0F172A;">Documento adjunto:</strong> {_esc(bundle.pdf_filename)}<br/>
                    Incluye el consolidado valorizado de las 20 sedes (Depósito, Barra y Cuarto Frío), detalle de mercancía en tránsito, alertas de reposición de Caramelería y ticket activos de mantenimiento.
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Pie -->
          <tr>
            <td style="background:#F8FAFC;border-top:1px solid #D0D5DD;padding:14px 24px;font-size:11px;color:#64748B;line-height:1.4;">
              Enviado automáticamente por el sistema interno de Operaciones Cines Unidos (Supabase pg_cron + FastAPI ReportLab).
              No responder a este mensaje.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def _send_via_google_bridge(
    *,
    bridge_url: str,
    recipients: list[str],
    subject: str,
    html_body: str,
    pdf_filename: str,
    pdf_bytes: bytes,
) -> dict[str, Any]:
    """Despacho gratuito por HTTPS (443) hacia Google Apps Script conectado a Gmail (100% apto para Venezuela)."""
    url = bridge_url.strip()
    secret = settings.cron_secret.strip()
    payload = {
        "secret": secret,
        "to": recipients,
        "from_name": settings.smtp_from_name,
        "subject": subject,
        "text": f"{subject}\nAdjunto: {pdf_filename}",
        "html": html_body,
        "pdf_filename": pdf_filename,
        "pdf_base64": base64.b64encode(pdf_bytes).decode("ascii"),
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
            data = json.loads(raw) if raw else {}
            if not data.get("ok"):
                raise RuntimeError(f"Google Mail Bridge error: {data.get('error', raw[:250])}")
            return {
                "transport": "google_mail_bridge",
                "status_code": resp.status,
                "recipients": recipients,
            }
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Google Mail Bridge HTTP {exc.code}: {err_body[:300]}") from exc


def _send_via_resend(
    *,
    recipients: list[str],
    subject: str,
    html_body: str,
    pdf_filename: str,
    pdf_bytes: bytes,
) -> dict[str, Any]:
    """Despacho gratuito por HTTPS (443) usando Resend API (3.000 correos/mes gratis, disponible en Venezuela)."""
    from_addr = (settings.smtp_from_email or "onboarding@resend.dev").strip()
    payload = {
        "from": f"{settings.smtp_from_name} <{from_addr}>",
        "to": recipients,
        "subject": subject,
        "html": html_body,
        "attachments": [
            {
                "filename": pdf_filename,
                "content": base64.b64encode(pdf_bytes).decode("ascii"),
            }
        ],
    }
    req = urllib.request.Request(
        RESEND_API_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {settings.resend_api_key.strip()}",
            "Content-Type": "application/json",
            "User-Agent": "CinesUnidos-ERP/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
            data = json.loads(raw) if raw else {}
            return {
                "transport": "resend_https",
                "status_code": resp.status,
                "message_id": data.get("id"),
                "recipients": recipients,
            }
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Resend API HTTP {exc.code}: {err_body[:300]}") from exc


def _send_via_brevo(
    *,
    recipients: list[str],
    subject: str,
    html_body: str,
    pdf_filename: str,
    pdf_bytes: bytes,
) -> dict[str, Any]:
    sender_email = (settings.smtp_from_email or settings.smtp_user or "").strip()
    if not sender_email:
        raise ValueError("Defina SMTP_FROM_EMAIL (o SMTP_USER) verificado en Brevo para enviar correos.")

    payload = {
        "sender": {
            "name": settings.smtp_from_name,
            "email": sender_email,
        },
        "to": [{"email": addr} for addr in recipients],
        "subject": subject,
        "htmlContent": html_body,
        "attachment": [
            {
                "name": pdf_filename,
                "content": base64.b64encode(pdf_bytes).decode("ascii"),
            }
        ],
    }
    req = urllib.request.Request(
        BREVO_API_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "accept": "application/json",
            "content-type": "application/json",
            "api-key": settings.brevo_api_key.strip(),
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
            data = json.loads(raw) if raw else {}
            return {
                "transport": "brevo_https",
                "status_code": resp.status,
                "message_id": data.get("messageId"),
                "recipients": recipients,
            }
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"Brevo API HTTP {exc.code}: {err_body[:300]}") from exc


def _send_via_smtp(
    *,
    recipients: list[str],
    subject: str,
    html_body: str,
    pdf_filename: str,
    pdf_bytes: bytes,
) -> dict[str, Any]:
    if not settings.smtp_user or not settings.smtp_password:
        raise ValueError("Faltan SMTP_USER y SMTP_PASSWORD (o BREVO_API_KEY) en el entorno.")

    from_email = (settings.smtp_from_email or settings.smtp_user).strip()
    msg = MIMEMultipart("mixed")
    msg["Subject"] = subject
    msg["From"] = formataddr((settings.smtp_from_name, from_email))
    msg["To"] = ", ".join(recipients)

    alt = MIMEMultipart("alternative")
    plain_text = (
        f"Reporte Ejecutivo Diario — Cines Unidos ({bundle_fallback_text(subject)})\n"
        f"Adjunto: {pdf_filename}\n"
    )
    alt.attach(MIMEText(plain_text, "plain", "utf-8"))
    alt.attach(MIMEText(html_body, "html", "utf-8"))
    msg.attach(alt)

    part = MIMEBase("application", "pdf")
    part.set_payload(pdf_bytes)
    encoders.encode_base64(part)
    part.add_header("Content-Disposition", f'attachment; filename="{pdf_filename}"')
    msg.attach(part)

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=25) as server:
        server.ehlo()
        server.starttls()
        server.ehlo()
        server.login(settings.smtp_user.strip(), settings.smtp_password.strip())
        server.sendmail(from_email, recipients, msg.as_string())

    return {
        "transport": "smtp_tls",
        "smtp_host": settings.smtp_host,
        "recipients": recipients,
    }


def bundle_fallback_text(subject: str) -> str:
    return subject


def send_daily_executive_email(
    bundle: ReporteEjecutivoDiarioBundle,
    *,
    recipients_override: list[str] | None = None,
    db: Session | None = None,
) -> dict[str, Any]:
    """Envía el reporte ejecutivo diario usando Google Mail Bridge, Resend, Brevo o SMTP TLS."""
    recipients = recipients_override if recipients_override is not None else parse_recipients(db=db)
    if not recipients:
        raise ValueError(
            "No hay destinatarios configurados. Configure REPORT_RECIPIENTS en .env o sistema_configuracion."
        )

    subject = f"[Cines Unidos] Reporte Ejecutivo Diario — {bundle.fecha_iso}"
    html_body = render_executive_email_html(bundle)

    bridge_url = get_google_bridge_url(db)
    if bridge_url:
        logger.info("Despachando reporte ejecutivo 6AM vía Google Apps Script Bridge (Gmail HTTPS) a %d destinatario(s)", len(recipients))
        return _send_via_google_bridge(
            bridge_url=bridge_url,
            recipients=recipients,
            subject=subject,
            html_body=html_body,
            pdf_filename=bundle.pdf_filename,
            pdf_bytes=bundle.pdf_bytes,
        )

    if settings.resend_api_key.strip():
        logger.info("Despachando reporte ejecutivo 6AM vía Resend HTTPS API a %d destinatario(s)", len(recipients))
        return _send_via_resend(
            recipients=recipients,
            subject=subject,
            html_body=html_body,
            pdf_filename=bundle.pdf_filename,
            pdf_bytes=bundle.pdf_bytes,
        )

    if settings.brevo_api_key.strip():
        logger.info("Despachando reporte ejecutivo 6AM vía Brevo HTTPS API a %d destinatario(s)", len(recipients))
        return _send_via_brevo(
            recipients=recipients,
            subject=subject,
            html_body=html_body,
            pdf_filename=bundle.pdf_filename,
            pdf_bytes=bundle.pdf_bytes,
        )

    logger.info("Despachando reporte ejecutivo 6AM vía SMTP TLS (%s) a %d destinatario(s)", settings.smtp_host, len(recipients))
    return _send_via_smtp(
        recipients=recipients,
        subject=subject,
        html_body=html_body,
        pdf_filename=bundle.pdf_filename,
        pdf_bytes=bundle.pdf_bytes,
    )
