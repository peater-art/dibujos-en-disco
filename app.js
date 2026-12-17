// Dibujos en disco: app web para preparar una foto y enviarla a quien graba los discos.
//
// Todo pasa en el navegador: la foto no sale del equipo hasta que se pulsa «Enviar».
// El archivo que se envía es un PNG de 2048 × 2048 con la foto ya acomodada (lo mismo que el
// programa de escritorio le pasa a Disc Image Studio) y, dentro, un bloque de texto
// «GrabadorImagenesDisco» con el disco, el tono y los datos del pedido. El programa de escritorio
// lo reconoce al abrirlo con «Elegir…» y lo deja listo para grabar.
//
// La composición imita backend.compose() y la vista previa imita backend.quick_preview().
// Licencia: GPL-3.0-or-later.
'use strict';

const VERSION = '1.1';
const EXPORT_SIZE = 2048;
const MAX_FUENTE = 3600;        // lado máximo de la foto en memoria (los iPhone limitan el tamaño de los lienzos)
const MAX_PREVIA = 1600;        // lado máximo para la vista previa (igual que el programa de escritorio)
const DISC_R = 60, HOLE_R = 7.5, CD_EDGE = 57.5;
const LIGHT = [214, 218, 228], DARK = [70, 62, 96];
const PRESET_INICIAL = 'lote-20261213-111101-princo-dvd-r-imprimible';
const CLAVE_PNG = 'GrabadorImagenesDisco';
const BLOQUE_ARCHIVOS = 'gdFi';          // bloques PNG privados con la música o los archivos que van dentro del disco
const PIEZA = 8 * 1024 * 1024;           // tamaño de cada bloque
const MAX_CORREO = 17 * 1024 * 1024;     // lo que cabe en un correo (Gmail admite 25 MB contando la codificación)
const MAX_EXTRAS = 1.9e9;                // WhatsApp admite documentos de hasta 2 GB

const DEF = {
  fit: 'cover', zoom: 100, offX: 0, offY: 0, rot90: 0, tilt: 0, flipH: false, flipV: false,
  invert: false, bg: 'white', dither: 75, bright: 0, contrast: 0, gamma: false, levels: 2,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

let s = { ...DEF };
let presets = { cd: [], dvd: [], bd: [] };
let tipo = 'dvd';
let presetId = PRESET_INICIAL;
let foto = null;                 // { nombre, prev: canvas, full: canvas }
const cacheContraste = { prev: [null, null], full: [null, null] };   // [valor, canvas]
let ruido = { lado: 0, datos: null };
let historia = [], futuro = [], ultimo = null;
let enviado = false;
let extras = [];                 // [{ file, nombre }] música o archivos que irán dentro del disco

// ------------------------------------------------------------------ utilidades

function lienzo(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function geometria() {
  const lista = presets[tipo] || [];
  const p = lista.find((x) => x.id === presetId) || lista[0];
  return p ? { ...p, tipo, borde: tipo === 'cd' ? CD_EDGE : p.r1 } : null;
}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ruidoPara(lado) {
  if (ruido.lado !== lado) {
    const r = mulberry32(1), n = lado * lado, d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = r();
    ruido = { lado, datos: d };
  }
  return ruido.datos;
}

// ------------------------------------------------------------------ foto

async function decodificar(file) {
  // <img> aplica la orientación EXIF de las fotos del celular, igual que load_source().
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function reducir(img, max) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const k = Math.min(1, max / Math.max(w, h));
  const c = lienzo(w * k, h * k);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

async function cargarFoto(file) {
  if (!file) return;
  if (file.type && !file.type.startsWith('image/')) {
    estado('Ese archivo no es una imagen.', 'error');
    return;
  }
  estado('Abriendo la foto…');
  try {
    const img = await decodificar(file);
    foto = { nombre: file.name || 'foto', prev: reducir(img, MAX_PREVIA), full: reducir(img, MAX_FUENTE) };
    cacheContraste.prev = [null, null];
    cacheContraste.full = [null, null];
    enviado = false;
    $('#nombre-foto').textContent = foto.nombre;
    $('#vacio').hidden = true;
    if (!$('#nombre').value.trim()) $('#nombre').value = foto.nombre.replace(/\.[^.]+$/, '').slice(0, 80);
    actualizarBotones();
    estado('');
    pedirDibujo();
  } catch (e) {
    console.error(e);
    estado('No se pudo abrir esa imagen. Prueba con una foto JPG o PNG.', 'error');
  }
}

function conContraste(cual) {
  // Contraste alrededor del gris medio, como _apply_contrast(): +100 % lo duplica, −100 % deja todo gris.
  const base = foto[cual];
  if (!s.contrast) return base;
  const [valor, guardado] = cacheContraste[cual];
  if (valor === s.contrast && guardado) return guardado;
  const f = Math.max(0, 1 + s.contrast / 100);
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round((v - 128) * f + 128);
  const c = lienzo(base.width, base.height);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(base, 0, 0);
  const datos = ctx.getImageData(0, 0, c.width, c.height);
  const d = datos.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]];
  }
  ctx.putImageData(datos, 0, 0);
  cacheContraste[cual] = [s.contrast, c];
  return c;
}

// Igual que backend.compose(): devuelve el cuadrado que recibe Disc Image Studio.
function componer(src, size) {
  const c = lienzo(size, size);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = s.bg === 'white' ? '#fff' : '#000';
  ctx.fillRect(0, 0, size, size);
  const w0 = src.width, h0 = src.height;
  const giro = s.rot90 + s.tilt;
  const th = (giro * Math.PI) / 180;
  const cs = Math.abs(Math.cos(th)), sn = Math.abs(Math.sin(th));
  const w = giro % 360 ? w0 * cs + h0 * sn : w0;
  const h = giro % 360 ? w0 * sn + h0 * cs : h0;
  // «Llenar»: basta con que el lado corto (sin girar) cubra el diámetro, así un giro fino no deja esquinas vacías.
  const base = s.fit === 'cover' ? size / Math.min(w0, h0) : size / Math.max(w, h);
  const escala = base * Math.max(0.1, s.zoom / 100);
  const nw = Math.max(1, Math.round(w * escala)), nh = Math.max(1, Math.round(h * escala));
  const x = Math.floor((size - nw) / 2) + Math.round((s.offX / 100) * size);
  const y = Math.floor((size - nh) / 2) - Math.round((s.offY / 100) * size);
  ctx.save();
  ctx.translate(x + nw / 2, y + nh / 2);
  ctx.scale((s.flipH ? -1 : 1) * escala, (s.flipV ? -1 : 1) * escala);   // los espejos van después del giro
  ctx.rotate(th);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, -w0 / 2, -h0 / 2);
  ctx.restore();
  if (s.invert) {
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';
  }
  return c;
}

// ------------------------------------------------------------------ vista previa

const lienzoVista = $('#lienzo');
let pendiente = false;

function pedirDibujo() {
  if (pendiente) return;
  pendiente = true;
  requestAnimationFrame(() => { pendiente = false; dibujar(); });
}

function circulo(ctx, cx, r) {
  ctx.beginPath();
  ctx.arc(cx, cx, Math.max(0, r), 0, Math.PI * 2);
}

function patron(gris, lado, levels4) {
  // Aproximación del tono de Disc Image Studio (como _apply_tone()): gamma, brillo y umbral con ruido.
  const lut = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    let a = v;
    if (s.gamma) {
      const c = v / 255;
      a = (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)) * 255;
    }
    lut[v] = Math.floor(Math.min(255, Math.max(0, a + s.bright)));
  }
  const n = lado * lado, out = new Uint8Array(n);
  if (levels4) {
    const err = new Float32Array(n);
    for (let i = 0; i < n; i++) err[i] = lut[gris[i]];
    const difu = s.dither > 0;
    for (let y = 0; y < lado; y++) {
      for (let x = 0; x < lado; x++) {
        const i = y * lado + x, v = err[i];
        const q = Math.max(0, Math.min(3, Math.round(v / 85))) * 85;
        out[i] = q;
        if (!difu) continue;
        const e = v - q;
        if (x + 1 < lado) err[i + 1] += (e * 7) / 16;
        if (y + 1 < lado) {
          if (x > 0) err[i + lado - 1] += (e * 3) / 16;
          err[i + lado] += (e * 5) / 16;
          if (x + 1 < lado) err[i + lado + 1] += e / 16;
        }
      }
    }
  } else if (s.dither <= 0) {
    for (let i = 0; i < n; i++) out[i] = lut[gris[i]] >= 128 ? 255 : 0;
  } else {
    const k = Math.min(1, s.dither / 100) * 255, u = ruidoPara(lado);
    for (let i = 0; i < n; i++) out[i] = lut[gris[i]] >= 128 + k * (u[i] - 0.5) ? 255 : 0;
  }
  return out;
}

function dibujar() {
  const S = lienzoVista.width;
  const ctx = lienzoVista.getContext('2d');
  const geo = geometria();
  ctx.clearRect(0, 0, S, S);
  if (!geo) return;
  const ppm = S / (2 * DISC_R), c = S / 2, R = (mm) => mm * ppm;
  // Disco (como _disc_canvas())
  circulo(ctx, c, R(DISC_R) - 1);
  ctx.fillStyle = 'rgb(190,195,206)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, S / 400);
  ctx.strokeStyle = 'rgb(150,155,168)';
  ctx.stroke();
  circulo(ctx, c, R(geo.r0 - 0.4));
  ctx.fillStyle = 'rgb(232,234,238)';
  ctx.fill();
  circulo(ctx, c, R(17));
  ctx.fillStyle = 'rgba(245,246,248,0.59)';
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  circulo(ctx, c, R(HOLE_R));
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  if (!foto) {
    dibujarAnillo(ctx, geo, c, R, S);
    return;
  }

  // Dibujo en el anillo de datos (como quick_preview())
  const lado = Math.max(16, Math.round(2 * geo.borde * ppm));
  const comp = componer(conContraste('prev'), lado);
  const px = comp.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, lado, lado);
  const d = px.data, n = lado * lado, gris = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) gris[i] = (d[j] * 19595 + d[j + 1] * 38470 + d[j + 2] * 7471 + 0x8000) >> 16;
  const pat = patron(gris, lado, tipo === 'cd' && s.levels === 4);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const v = pat[i];
    d[j] = DARK[0] + (((LIGHT[0] - DARK[0]) * v) / 255 | 0);
    d[j + 1] = DARK[1] + (((LIGHT[1] - DARK[1]) * v) / 255 | 0);
    d[j + 2] = DARK[2] + (((LIGHT[2] - DARK[2]) * v) / 255 | 0);
    d[j + 3] = 255;
  }
  const capa = lienzo(lado, lado);
  capa.getContext('2d').putImageData(px, 0, 0);
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R(geo.r1), 0, Math.PI * 2);
  ctx.arc(c, c, R(geo.r0), 0, Math.PI * 2, true);
  ctx.clip('evenodd');
  ctx.imageSmoothingEnabled = false;
  const off = Math.round(c - lado / 2);
  ctx.drawImage(capa, off, off);
  ctx.restore();
  dibujarAnillo(ctx, geo, c, R, S);
}

function dibujarAnillo(ctx, geo, c, R, S) {
  // Zona que ocupan la música o los archivos (en azul, como en Disc Image Studio). Siempre visible aunque sea finísima.
  const an = anilloArchivos(geo);
  if (!an) return;
  const fuera = Math.max(R(an.r), R(geo.r0) + Math.max(2, S / 250));
  ctx.beginPath();
  ctx.arc(c, c, fuera, 0, Math.PI * 2);
  ctx.arc(c, c, R(geo.r0), 0, Math.PI * 2, true);
  ctx.fillStyle = 'rgba(40, 110, 240, 0.8)';
  ctx.fill('evenodd');
}

function ajustarLienzo() {
  const caja = $('#caja');
  const css = caja.clientWidth;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = Math.min(1100, Math.max(200, Math.round(css * dpr)));
  if (lienzoVista.width !== px) {
    lienzoVista.width = px;
    lienzoVista.height = px;
    pedirDibujo();
  }
}

// ------------------------------------------------------------------ controles

function formato(campo, v) {
  switch (campo) {
    case 'zoom': case 'dither': case 'contrast': return `${Math.round(v)} %`;
    case 'offX': case 'offY': return `${Math.round(v)} %`;
    case 'tilt': return `${v.toFixed(1).replace('.0', '').replace('.', ',')}°`;
    default: return String(Math.round(v));
  }
}

function pintarControles() {
  for (const el of $$('input[type=range][data-campo]')) {
    el.value = s[el.dataset.campo];
    const o = $(`output[data-para="${el.dataset.campo}"]`);
    if (o) o.textContent = formato(el.dataset.campo, s[el.dataset.campo]);
  }
  for (const el of $$('input[type=checkbox][data-campo]')) el.checked = !!s[el.dataset.campo];
  for (const g of $$('.segmentos[data-campo]')) {
    for (const b of g.querySelectorAll('button')) b.setAttribute('aria-pressed', String(String(s[g.dataset.campo]) === b.dataset.valor));
  }
  $('#giro-texto').textContent = `${s.rot90}°`;
  $('#fila-niveles').hidden = tipo !== 'cd';
}

function cambiar(cambios, confirmarYa = true) {
  Object.assign(s, cambios);
  pintarControles();
  pedirDibujo();
  if (confirmarYa) confirmar();
}

function confirmar() {
  const actual = JSON.stringify(s);
  if (actual === ultimo) return;
  if (ultimo !== null) historia.push(ultimo);
  if (historia.length > 100) historia.shift();
  ultimo = actual;
  futuro = [];
  actualizarBotones();
}

function deshacer() {
  if (!historia.length) return;
  futuro.push(ultimo);
  ultimo = historia.pop();
  s = JSON.parse(ultimo);
  pintarControles(); pedirDibujo(); actualizarBotones();
}

function rehacer() {
  if (!futuro.length) return;
  historia.push(ultimo);
  ultimo = futuro.pop();
  s = JSON.parse(ultimo);
  pintarControles(); pedirDibujo(); actualizarBotones();
}

function actualizarBotones() {
  $('#deshacer').disabled = !historia.length;
  $('#rehacer').disabled = !futuro.length;
  $('#enviar').disabled = !foto;
  $('#descargar').disabled = !foto;
}

function llenarPresets() {
  const sel = $('#preset');
  sel.innerHTML = '';
  for (const p of presets[tipo] || []) {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = p.nombre;
    sel.append(o);
  }
  if (!(presets[tipo] || []).some((p) => p.id === presetId)) presetId = (presets[tipo][0] || {}).id;
  sel.value = presetId;
  const geo = geometria();
  $('#fuente-preset').textContent = geo && geo.fuente ? geo.fuente : '';
  $('#resumen-disco').textContent = geo ? `${{ cd: 'CD', dvd: 'DVD', bd: 'Blu-ray' }[tipo]} · ${geo.nombre}` : '';
  if (tipo !== 'cd' && s.levels !== 2) s.levels = 2;
  pintarControles();
  pintarExtras();
  pedirDibujo();
}

// ------------------------------------------------------------------ música o archivos dentro del disco

function tamanoTexto(b) {
  if (b < 1e6) return `${Math.max(1, Math.round(b / 1e3))} KB`;
  const v = b / 1e6;
  return `${(v < 100 ? v.toFixed(1) : Math.round(v).toString()).replace('.', ',')} MB`;
}

function bytesExtras() {
  return extras.reduce((t, x) => t + x.file.size, 0);
}

function anilloArchivos(geo) {
  // Aproxima el anillo que ocupan: los sectores crecen con el área (r²) desde el radio interior.
  if (!extras.length || !geo) return null;
  let sect = 26 + 2 * extras.length;   // sistema de archivos (medido: una canción de 9,6 MB llega al sector 4714)
  for (const x of extras) sect += Math.ceil(x.file.size / 2048);
  sect = Math.ceil(sect / 16) * 16;
  const frac = Math.min(1, sect / (geo.sectores_utiles || geo.sectores));
  return { frac, r: Math.sqrt(geo.r0 ** 2 + (geo.r1 ** 2 - geo.r0 ** 2) * frac) };
}

function limiteExtras(geo) {
  // Como mucho la mitad del disco, para que quede sitio para el dibujo.
  return Math.min(MAX_EXTRAS, geo ? (geo.sectores_utiles || geo.sectores) * 2048 * 0.5 : MAX_EXTRAS);
}

function nombreSeguro(nombre, usados) {
  // Nombres válidos en el disco (Joliet: hasta 64 letras) y en Windows, legibles y sin repetir (igual que el programa).
  let n = String(nombre || '').normalize('NFC').replace(/:/g, ' -').replace(/"/g, "'")
    .replace(/[\u0000-\u001f\\/*?<>|;]/g, '_').replace(/[\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  if (!n) n = 'archivo';
  const punto = n.lastIndexOf('.');
  let base = punto > 0 ? n.slice(0, punto) : n, ext = punto > 0 ? n.slice(punto) : '';
  if (ext.length > 12) { base = n; ext = ''; }
  base = base.slice(0, 60 - ext.length).trim().replace(/\.+$/, '') || 'archivo';
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(base)) base = `_${base}`;
  let final = base + ext;
  for (let k = 2; usados.has(final.toLowerCase()); k++) final = `${base.slice(0, 54 - ext.length)} (${k})${ext}`;
  usados.add(final.toLowerCase());
  return final;
}

function agregarExtras(lista) {
  const geo = geometria();
  const limite = limiteExtras(geo);
  const usados = new Set(extras.map((x) => x.nombre.toLowerCase()));
  let total = bytesExtras(), rechazados = 0;
  for (const file of lista) {
    if (!file.size) continue;
    if (total + file.size > limite) { rechazados++; continue; }
    extras.push({ file, nombre: nombreSeguro(file.name, usados) });
    total += file.size;
  }
  pintarExtras();
  pedirDibujo();
  if (rechazados) {
    estado(`No cupo ${rechazados === 1 ? 'un archivo' : `${rechazados} archivos`}: la música y los archivos pueden ocupar como mucho ${tamanoTexto(limite)}, para que quede sitio para el dibujo.`, 'error');
  }
}

function quitarExtra(i) {
  extras.splice(i, 1);
  pintarExtras();
  pedirDibujo();
}

function pintarExtras() {
  const ul = $('#lista-extras');
  ul.innerHTML = '';
  extras.forEach((x, i) => {
    const li = document.createElement('li');
    li.className = 'fila';
    const t = document.createElement('span');
    t.className = 'fila-texto';
    const b = document.createElement('b');
    b.textContent = x.nombre;
    const sm = document.createElement('small');
    sm.textContent = tamanoTexto(x.file.size);
    t.append(b, sm);
    const q = document.createElement('button');
    q.className = 'icono plano';
    q.textContent = '✕';
    q.title = q.ariaLabel = `Quitar ${x.nombre}`;
    q.addEventListener('click', () => quitarExtra(i));
    li.append(t, q);
    ul.append(li);
  });
  const r = $('#resumen-extras');
  const geo = geometria();
  const an = anilloArchivos(geo);
  r.hidden = !an;
  r.className = 'explica';
  if (!an) return;
  const total = bytesExtras();
  const mm = an.r - geo.r0;
  const ancho = mm < 0.1 ? 'menos de 0,1 mm' : `${mm.toFixed(1).replace('.', ',')} mm`;
  let texto = `${extras.length === 1 ? '1 archivo' : `${extras.length} archivos`}, ${tamanoTexto(total)}. `
    + `Ocupa un anillo de ${ancho} junto al centro (en azul en la vista previa); ahí no se ve el dibujo.`;
  if (total + 1e6 > MAX_CORREO) {
    texto += ` Es demasiado para mandarlo por correo (unos ${Math.floor(MAX_CORREO / 1e6)} MB como mucho): usa «Descargar archivo» y envíalo por WhatsApp como «Documento».`;
    r.className = 'explica aviso';
  }
  r.textContent = texto;
}

// ------------------------------------------------------------------ arrastrar, pellizcar, rueda, teclado

const punteros = new Map();
let gesto = null;

function ladoCss() {
  const geo = geometria();
  return lienzoVista.clientWidth * ((geo ? geo.borde : 58) / DISC_R);
}

lienzoVista.addEventListener('pointerdown', (e) => {
  if (!foto) return;
  lienzoVista.setPointerCapture(e.pointerId);
  punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
  lienzoVista.classList.add('arrastrando');
  gesto = null;
});

lienzoVista.addEventListener('pointermove', (e) => {
  if (!punteros.has(e.pointerId)) return;
  const antes = [...punteros.values()];
  const cx0 = antes.reduce((a, p) => a + p.x, 0) / antes.length, cy0 = antes.reduce((a, p) => a + p.y, 0) / antes.length;
  const d0 = antes.length >= 2 ? Math.hypot(antes[0].x - antes[1].x, antes[0].y - antes[1].y) : 0;
  punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const ahora = [...punteros.values()];
  const cx1 = ahora.reduce((a, p) => a + p.x, 0) / ahora.length, cy1 = ahora.reduce((a, p) => a + p.y, 0) / ahora.length;
  const lado = ladoCss();
  const cambios = {
    offX: Math.max(-100, Math.min(100, s.offX + ((cx1 - cx0) / lado) * 100)),
    offY: Math.max(-100, Math.min(100, s.offY - ((cy1 - cy0) / lado) * 100)),
  };
  if (ahora.length >= 2 && d0 > 0) {
    const d1 = Math.hypot(ahora[0].x - ahora[1].x, ahora[0].y - ahora[1].y);
    cambios.zoom = Math.max(50, Math.min(250, s.zoom * (d1 / d0)));
  }
  gesto = true;
  cambiar(cambios, false);
});

function soltar(e) {
  if (!punteros.delete(e.pointerId)) return;
  if (!punteros.size) {
    lienzoVista.classList.remove('arrastrando');
    if (gesto) confirmar();
    gesto = null;
  }
}
lienzoVista.addEventListener('pointerup', soltar);
lienzoVista.addEventListener('pointercancel', soltar);

let temporizadorRueda = null;
lienzoVista.addEventListener('wheel', (e) => {
  if (!foto) return;
  e.preventDefault();
  const paso = e.deltaY < 0 ? 5 : -5;
  cambiar({ zoom: Math.max(50, Math.min(250, s.zoom + paso)) }, false);
  clearTimeout(temporizadorRueda);
  temporizadorRueda = setTimeout(confirmar, 400);
}, { passive: false });

document.addEventListener('keydown', (e) => {
  const enCampo = e.target.closest('input[type=text], textarea, select');
  if ((e.ctrlKey || e.metaKey) && !enCampo) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); deshacer(); return; }
    if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); rehacer(); return; }
  }
  if (!foto || enCampo || e.target.matches('input[type=range]')) return;
  const paso = e.shiftKey ? 5 : 1;
  const mov = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, paso], ArrowDown: [0, -paso] }[e.key];
  if (!mov) return;
  e.preventDefault();
  cambiar({
    offX: Math.max(-100, Math.min(100, s.offX + mov[0])),
    offY: Math.max(-100, Math.min(100, s.offY + mov[1])),
  }, false);
  clearTimeout(temporizadorRueda);
  temporizadorRueda = setTimeout(confirmar, 400);
});

// ------------------------------------------------------------------ archivo de trabajo (PNG con datos)

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes, previo = 0) {
  let c = (previo ^ 0xFFFFFFFF) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function textoAscii(obj) {
  return JSON.stringify(obj).replace(/[\u007f-￿]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function conTexto(png, clave, texto) {
  // Inserta un bloque tEXt antes del final (IEND). Pillow lo lee en Image.open(...).text.
  const datos = new TextEncoder().encode(`${clave}\0${texto}`);
  const bloque = new Uint8Array(12 + datos.length);
  const vista = new DataView(bloque.buffer);
  vista.setUint32(0, datos.length);
  bloque.set([0x74, 0x45, 0x58, 0x74], 4);   // «tEXt»
  bloque.set(datos, 8);
  vista.setUint32(8 + datos.length, crc32(bloque.subarray(4, 8 + datos.length)));
  const fin = png.length - 12;   // el bloque IEND ocupa los últimos 12 bytes
  const out = new Uint8Array(png.length + bloque.length);
  out.set(png.subarray(0, fin), 0);
  out.set(bloque, fin);
  out.set(png.subarray(fin), fin + bloque.length);
  return out;
}

function u32(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0);
  return b;
}

async function bloquesArchivos(progreso) {
  // Cada archivo va troceado en bloques «gdFi» (privados: los visores de imágenes los ignoran), en el orden de la lista.
  const tipoB = new TextEncoder().encode(BLOQUE_ARCHIVOS);
  const crcTipo = crc32(tipoB);
  const total = bytesExtras();
  const partes = [];
  let hecho = 0;
  for (const x of extras) {
    for (let off = 0; off < x.file.size; off += PIEZA) {
      const trozo = x.file.slice(off, Math.min(x.file.size, off + PIEZA));
      const datos = new Uint8Array(await trozo.arrayBuffer());
      const cab = new Uint8Array(8);
      cab.set(u32(datos.length), 0);
      cab.set(tipoB, 4);
      partes.push(cab, datos, u32(crc32(datos, crcTipo)));
      hecho += datos.length;
      if (progreso) progreso(hecho / total);
    }
  }
  return partes;
}

function limpio(t) {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

async function crearArchivo(progreso) {
  const geo = geometria();
  const comp = componer(conContraste('full'), EXPORT_SIZE);
  const imagen = await new Promise((ok, mal) => comp.toBlob((b) => (b ? ok(b) : mal(new Error('toBlob'))), 'image/png'));
  const png = new Uint8Array(await imagen.arrayBuffer());
  const ahora = new Date();
  const nombre = $('#nombre').value.trim(), autor = $('#autor').value.trim(), nota = $('#nota').value.trim();
  const meta = {
    formato: 'grabador-imagenes-disco/trabajo', version: 1, app: `web ${VERSION}`, creado: ahora.toISOString(),
    nombre, autor, nota,
    disco: {
      tipo, preset_id: geo.id, preset_nombre: geo.nombre, sectores: geo.sectores, sectores_utiles: geo.sectores_utiles,
      r0: geo.r0, r1: geo.r1, pitch_linear: geo.pitch_linear || 0, pitch_quadratic: geo.pitch_quadratic || 0,
      pitch_cubic: geo.pitch_cubic || 0,
    },
    tono: { dither: s.dither / 100, brightness: s.bright, gamma: s.gamma, levels: tipo === 'cd' ? s.levels : 2 },
    imagen: {
      ya_aplicado: true, archivo_original: foto.nombre, fit: s.fit, zoom: s.zoom / 100, rotation: s.rot90 + s.tilt,
      flip_h: s.flipH, flip_v: s.flipV, offset_x: s.offX, offset_y: s.offY, contrast: s.contrast, invert: s.invert,
      background: s.bg, lado: EXPORT_SIZE,
    },
    archivos: extras.map((x) => ({ nombre: x.nombre, bytes: x.file.size, tipo: x.file.type || '' })),
    archivos_bloque: BLOQUE_ARCHIVOS,
    archivos_posicion: 'inner',
  };
  const pad = (n) => String(n).padStart(2, '0');
  const sello = `${ahora.getFullYear()}${pad(ahora.getMonth() + 1)}${pad(ahora.getDate())}-${pad(ahora.getHours())}${pad(ahora.getMinutes())}`;
  const conMeta = conTexto(png, CLAVE_PNG, textoAscii(meta));
  const fin = conMeta.length - 12;   // los bloques de archivos van justo antes de IEND
  const partes = extras.length ? [conMeta.subarray(0, fin), ...(await bloquesArchivos(progreso)), conMeta.subarray(fin)] : [conMeta];
  const blob = new Blob(partes, { type: 'image/png' });
  return {
    blob, tamano: blob.size,
    nombreArchivo: `trabajo-${limpio(nombre) || 'disco'}-${sello}.png`,
    nombre, autor, nota, archivos: meta.archivos.map(({ nombre: n, bytes }) => ({ nombre: n, bytes })),
  };
}

function aBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function estado(texto, clase = '') {
  const el = $('#estado');
  el.textContent = texto;
  el.className = `estado ${clase}`;
}

function avance(f) {
  estado(`Preparando el archivo… ${Math.round(f * 100)} %`);
}

async function descargar() {
  if (!foto) return;
  estado('Preparando el archivo…');
  try {
    const a = await crearArchivo(avance);
    const url = URL.createObjectURL(a.blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = a.nombreArchivo;
    document.body.append(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    estado(`Archivo listo: ${a.nombreArchivo} (${tamanoTexto(a.tamano)}). Si lo mandas por WhatsApp, envíalo como «Documento»: como foto lo comprime y se pierde lo que lleva dentro.`, 'bien');
  } catch (e) {
    console.error(e);
    estado(extras.length ? 'No se pudo crear el archivo. Prueba quitando algún archivo grande o con una foto más pequeña.'
      : 'No se pudo crear el archivo. Prueba con una foto más pequeña.', 'error');
  }
}

async function enviar() {
  if (!foto) return;
  if (!window.CONFIG || !CONFIG.envio) {
    estado('El envío automático todavía no está configurado. Usa «Descargar archivo» y mándalo por WhatsApp o correo.', 'error');
    return;
  }
  const clave = $('#clave').value.trim();
  if (!clave) {
    estado('Escribe el código de envío (te lo da quien graba los discos).', 'error');
    $('#clave').focus();
    return;
  }
  if (!$('#nombre').value.trim()) {
    estado('Ponle un nombre al diseño para reconocerlo.', 'error');
    $('#nombre').focus();
    return;
  }
  if (bytesExtras() + 1e6 > MAX_CORREO) {
    estado(`Con la música o los archivos que agregaste no cabe en un correo (unos ${Math.floor(MAX_CORREO / 1e6)} MB como mucho). Pulsa «Descargar archivo» y mándalo por WhatsApp como «Documento».`, 'error');
    return;
  }
  guardarDatos();
  const boton = $('#enviar');
  boton.disabled = true;
  try {
    estado('Preparando el archivo…');
    const a = await crearArchivo(avance);
    if (a.tamano > MAX_CORREO) {
      throw Object.assign(new Error(`El trabajo pesa ${tamanoTexto(a.tamano)} y no cabe en un correo. Pulsa «Descargar archivo» y mándalo por WhatsApp como «Documento».`), { sinReintento: true });
    }
    const bytes = new Uint8Array(await a.blob.arrayBuffer());
    estado(`Enviando ${tamanoTexto(a.tamano)}… (con datos móviles puede tardar ${a.tamano > 5e6 ? 'unos minutos' : 'un minuto'})`);
    const control = new AbortController();
    const espera = setTimeout(() => control.abort(), Math.max(180000, (a.tamano / 1e6) * 40000));
    // Cuerpo de texto plano: así el navegador no hace la consulta previa (CORS) que Apps Script no responde.
    const r = await fetch(CONFIG.envio, {
      method: 'POST',
      body: JSON.stringify({
        clave, nombre: a.nombre, autor: a.autor, nota: a.nota, nombreArchivo: a.nombreArchivo,
        archivos: a.archivos, archivo: aBase64(bytes), app: `web ${VERSION}`,
      }),
      signal: control.signal,
    });
    clearTimeout(espera);
    const d = await r.json().catch(() => ({ ok: false, error: `Respuesta inesperada del servidor (${r.status}).` }));
    if (!d.ok) {
      // El buzón contestó: no es la conexión (código equivocado, archivo no válido…).
      if (/código/i.test(d.error || '')) $('#clave').focus();
      throw Object.assign(new Error(d.error || 'No se pudo enviar.'), { sinReintento: !!d.error });
    }
    enviado = true;
    estado('¡Enviado! Ya le llegó a quien graba los discos.', 'bien');
  } catch (e) {
    console.error(e);
    const msg = e.name === 'AbortError' ? 'El envío tardó demasiado.' : e.message;
    estado(e.sinReintento ? msg : `${msg} Revisa la conexión y vuelve a intentarlo, o usa «Descargar archivo».`, 'error');
  } finally {
    boton.disabled = !foto;
  }
}

function guardarDatos() {
  try {
    localStorage.setItem('autor', $('#autor').value.trim());
    localStorage.setItem('clave', $('#clave').value.trim());
  } catch { /* modo privado */ }
}

// ------------------------------------------------------------------ instalar como app

let avisoInstalar = null;
const esIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  avisoInstalar = e;
  $('#instalar').hidden = false;
});
window.addEventListener('appinstalled', () => { $('#instalar').hidden = true; });

// ------------------------------------------------------------------ arranque

async function iniciar() {
  try {
    presets = await (await fetch('presets.json', { cache: 'no-cache' })).json();
  } catch {
    estado('No se pudieron cargar los tipos de disco. Recarga la página.', 'error');
  }
  try {
    $('#autor').value = localStorage.getItem('autor') || '';
    $('#clave').value = localStorage.getItem('clave') || '';
  } catch { /* modo privado */ }
  if (esIOS && !instalada) $('#instalar').hidden = false;

  for (const el of $$('input[type=range][data-campo]')) {
    el.addEventListener('input', () => cambiar({ [el.dataset.campo]: Number(el.value) }, false));
    el.addEventListener('change', confirmar);
    el.addEventListener('dblclick', () => cambiar({ [el.dataset.campo]: DEF[el.dataset.campo] }));
  }
  for (const el of $$('input[type=checkbox][data-campo]')) {
    el.addEventListener('change', () => cambiar({ [el.dataset.campo]: el.checked }));
  }
  for (const g of $$('.segmentos[data-campo]')) {
    g.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const v = g.dataset.campo === 'levels' ? Number(b.dataset.valor) : b.dataset.valor;
      cambiar({ [g.dataset.campo]: v });
    });
  }
  $('#girar-izq').addEventListener('click', () => cambiar({ rot90: (s.rot90 + 270) % 360 }));
  $('#girar-der').addEventListener('click', () => cambiar({ rot90: (s.rot90 + 90) % 360 }));
  $('#restablecer').addEventListener('click', () => cambiar({ zoom: 100, offX: 0, offY: 0, rot90: 0, tilt: 0, flipH: false, flipV: false }));
  $('#deshacer').addEventListener('click', deshacer);
  $('#rehacer').addEventListener('click', rehacer);
  for (const b of $$('[data-elegir]')) b.addEventListener('click', () => $('#archivo').click());
  $('#archivo').addEventListener('change', (e) => { cargarFoto(e.target.files[0]); e.target.value = ''; });
  $('#agregar-extras').addEventListener('click', () => $('#archivo-extras').click());
  $('#archivo-extras').addEventListener('change', (e) => { agregarExtras([...e.target.files]); e.target.value = ''; });
  $('#tipo').addEventListener('change', (e) => { tipo = e.target.value; llenarPresets(); });
  $('#preset').addEventListener('change', (e) => { presetId = e.target.value; llenarPresets(); });
  $('#enviar').addEventListener('click', enviar);
  $('#descargar').addEventListener('click', descargar);
  $('#ayuda').addEventListener('click', () => $('#dialogo-ayuda').showModal());
  $('#instalar').addEventListener('click', async () => {
    if (avisoInstalar) {
      avisoInstalar.prompt();
      await avisoInstalar.userChoice;
      avisoInstalar = null;
      $('#instalar').hidden = true;
    } else {
      $('#dialogo-ayuda').showModal();
    }
  });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    // Una foto se usa para el dibujo; lo demás (una canción, por ejemplo) va dentro del disco.
    const todos = [...(e.dataTransfer?.files || [])];
    const f = todos.find((x) => x.type.startsWith('image/'));
    if (f) cargarFoto(f);
    const otros = todos.filter((x) => x !== f);
    if (otros.length) agregarExtras(otros);
  });
  window.addEventListener('beforeunload', (e) => {
    if ((foto || extras.length) && !enviado) e.preventDefault();
  });
  new ResizeObserver(ajustarLienzo).observe($('#caja'));

  $('#tipo').value = tipo;
  llenarPresets();
  ultimo = JSON.stringify(s);
  pintarControles();
  actualizarBotones();
  ajustarLienzo();
  pedirDibujo();
  if (!window.CONFIG || !CONFIG.envio) $('#fila-clave').hidden = true;

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

iniciar();
