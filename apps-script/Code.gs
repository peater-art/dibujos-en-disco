/**
 * Buzón de «Dibujos en disco»: recibe los trabajos que envía la app web y te los manda por correo.
 *
 * Se instala en TU cuenta de Google (script.google.com) y envía los correos desde tu Gmail a tu Gmail.
 * Solo pide dos permisos: enviar correo en tu nombre y saber cuál es tu dirección.
 * No guarda nada en Drive ni lee tu correo.
 *
 * Antes de implementarlo, cambia CLAVE por el código que darás a quienes te envían diseños.
 */
const CLAVE = 'CAMBIA-ESTO';
const MAX_MB = 18;   // Gmail admite 25 MB contando la codificación del adjunto (la app web no manda más de 17)

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (CLAVE === 'CAMBIA-ESTO') return respuesta_({ ok: false, error: 'Falta configurar el código de envío del buzón.' });
    if (String(d.clave || '').trim() !== CLAVE) return respuesta_({ ok: false, error: 'El código de envío no es correcto.' });

    const bytes = Utilities.base64Decode(String(d.archivo || ''));
    if (bytes.length < 100 || bytes.length > MAX_MB * 1024 * 1024) {
      return respuesta_({ ok: false, error: 'El archivo está vacío o es demasiado grande.' });
    }
    const firmaPng = [137, 80, 78, 71, 13, 10, 26, 10];
    for (let i = 0; i < firmaPng.length; i++) {
      if ((bytes[i] & 255) !== firmaPng[i]) return respuesta_({ ok: false, error: 'El archivo no es un trabajo válido.' });
    }

    const nombre = texto_(d.nombre, 80) || 'Sin nombre';
    const autor = texto_(d.autor, 60) || 'Alguien';
    const nota = texto_(d.nota, 500);
    let archivo = texto_(d.nombreArchivo, 100).replace(/[^A-Za-z0-9._-]/g, '-');
    if (!/\.png$/i.test(archivo)) archivo = 'trabajo-disco.png';
    const adjunto = Utilities.newBlob(bytes, 'image/png', archivo);
    const extras = (Array.isArray(d.archivos) ? d.archivos : []).slice(0, 50)
      .map(function (x) { return html_(texto_(x && x.nombre, 64)) + ' (' + ((Number(x && x.bytes) || 0) / 1e6).toFixed(1).replace('.', ',') + ' MB)'; });

    const html =
      '<p><b>' + html_(autor) + '</b> te envió un diseño para grabar: <b>' + html_(nombre) + '</b>.</p>' +
      (nota ? '<p>Nota: ' + html_(nota).replace(/\n/g, '<br>') + '</p>' : '') +
      (extras.length ? '<p>Dentro del disco irá también: ' + extras.join(', ') + '. Viene dentro del mismo archivo.</p>' : '') +
      '<p>Para grabarlo: descarga el adjunto, abre el <b>Grabador de imágenes en disco</b> y elige el archivo con ' +
      '«Elegir…» (o arrástralo a la ventana). Ya trae el disco y el tono elegidos; solo mete el disco y pulsa ' +
      '«Grabar disco».</p>' +
      '<p style="color:#777">Archivo: ' + html_(archivo) + ' · ' + (bytes.length / 1e6).toFixed(1).replace('.', ',') + ' MB · ' +
      html_(texto_(d.app, 20)) + '</p>';

    MailApp.sendEmail({
      to: Session.getEffectiveUser().getEmail(),
      subject: 'Diseño para grabar: ' + nombre + ' (de ' + autor + ')',
      htmlBody: html,
      name: 'Dibujos en disco',
      attachments: [adjunto],
    });
    return respuesta_({ ok: true });
  } catch (err) {
    return respuesta_({ ok: false, error: 'El buzón no pudo enviar el correo: ' + err });
  }
}

function doGet() {
  return respuesta_({ ok: true, servicio: 'Dibujos en disco', listo: CLAVE !== 'CAMBIA-ESTO' });
}

function respuesta_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function texto_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
}

function html_(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
