/**
 * Cines Unidos · Puente Gratuito de Correo por HTTPS (Google Apps Script -> Gmail)
 * 100 % gratis ($0/mes), disponible en Venezuela, sin tarjeta y sin dominio propio.
 * Permite enviar desde tu cuenta Gmail a cualquier destinatario con adjunto PDF desde Render Free.
 *
 * Pasos (1 minuto):
 *  1. Entra a https://script.google.com con tu cuenta Gmail y crea un proyecto nuevo.
 *  2. Borra el código de ejemplo, pega este archivo completo y reemplaza MAIL_BRIDGE_SECRET
 *     con tu CRON_SECRET de Render.
 *  3. Clic en "Implementar" -> "Nueva implementación" -> Tipo: "Aplicación web"
 *     - Ejecutar como: "Yo"
 *     - Quién tiene acceso: "Cualquier persona"
 *  4. Autoriza los permisos de Gmail y copia la URL (https://script.google.com/macros/s/.../exec).
 *  5. Guarda esa URL en Render en la variable GOOGLE_MAIL_BRIDGE_URL.
 */

const MAIL_BRIDGE_SECRET = "REEMPLAZAR_CON_TU_CRON_SECRET";

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents || "{}");
    if (!data.secret || data.secret !== MAIL_BRIDGE_SECRET) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: "unauthorized" })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    const toList = Array.isArray(data.to) ? data.to.join(",") : String(data.to || "");
    if (!toList) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: "missing_recipients" })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    const options = {
      name: data.from_name || "Cines Unidos · Operaciones del Circuito",
      htmlBody: data.html || "",
    };

    if (data.pdf_base64 && data.pdf_filename) {
      const pdfBytes = Utilities.base64Decode(data.pdf_base64);
      options.attachments = [
        Utilities.newBlob(pdfBytes, "application/pdf", data.pdf_filename),
      ];
    }

    GmailApp.sendEmail(
      toList,
      data.subject || "[Cines Unidos] Reporte Ejecutivo Diario",
      data.text || "Adjunto encontrará el Reporte Ejecutivo Diario en formato PDF.",
      options
    );

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, to: toList })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
