/**
 * Google Apps Script Bridge (v2 — Multi-Adjunto PDF) para Cines Unidos Operaciones.
 *
 * Recibe POST JSON desde Render FastAPI (/v1/cron/reporte-ejecutivo-6am) y despacha
 * el correo HTML + TODOS los PDFs adjuntos (Reporte Ejecutivo Diario + Reporte Consolidado de Facturación)
 * usando Gmail sin costo mensual ni bloqueos SMTP.
 *
 * Actualizar en script.google.com -> Implementar -> Administrar implementaciones -> Nueva versión.
 */
function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var expected = PropertiesService.getScriptProperties().getProperty("CRON_SECRET") || "";
    if (expected && data.secret !== expected) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: "unauthorized" })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var blobs = [];
    if (Array.isArray(data.attachments) && data.attachments.length > 0) {
      for (var i = 0; i < data.attachments.length; i++) {
        var att = data.attachments[i];
        var bytes = Utilities.base64Decode(att.content_base64);
        blobs.push(
          Utilities.newBlob(
            bytes,
            att.mime_type || "application/pdf",
            att.filename || ("reporte_" + (i + 1) + ".pdf")
          )
        );
      }
    } else if (data.pdf_base64) {
      var singleBytes = Utilities.base64Decode(data.pdf_base64);
      blobs.push(
        Utilities.newBlob(
          singleBytes,
          "application/pdf",
          data.pdf_filename || "Reporte_Ejecutivo_Cines_Unidos.pdf"
        )
      );
    }

    var recipients = Array.isArray(data.to) ? data.to.join(",") : String(data.to || "");
    GmailApp.sendEmail(recipients, data.subject || "Reporte Ejecutivo Cines Unidos", data.text || "", {
      name: data.from_name || "Cines Unidos · Operaciones del Circuito",
      htmlBody: data.html || "",
      attachments: blobs,
    });

    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, attachments_sent: blobs.length })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
