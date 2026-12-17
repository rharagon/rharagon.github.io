/**
 * Defensa · Votación — backend para Google Apps Script
 * =====================================================
 * Este archivo es OPCIONAL: solo hace falta si quieres que los votos se
 * compartan entre dispositivos y ver los resultados de todos (modo servidor).
 *
 * Puesta en marcha (resumen; los pasos detallados están en ../README.md):
 *   1. Crea una hoja de cálculo de Google nueva (p. ej. "Votación defensa").
 *   2. Extensiones > Apps Script, borra lo que haya y pega este archivo.
 *   3. Ejecuta la función `setup` una vez y autoriza los permisos.
 *   4. Implementar > Nueva implementación > Aplicación web
 *        - Ejecutar como: Yo
 *        - Quién puede acceder: Cualquier persona
 *   5. Copia la URL /exec y pégala en defensa/config.js (apiUrl).
 *
 * El acceso lo controla la web: la persona pulsa su nombre y escribe su correo,
 * que debe coincidir con el registrado. El servidor vuelve a comprobar que el
 * correo está en ALLOWED antes de aceptar el voto.
 *
 * El script usa una pestaña de la hoja: "Votos".
 */

var CONFIG = {
  // Déjalo vacío '' si el script está vinculado a la hoja (Extensiones > Apps Script).
  // Si es un script independiente, pega aquí el ID de la hoja de cálculo.
  SPREADSHEET_ID: '',
  SHEET_VOTES: 'Votos',

  // Correos autorizados (en minúsculas). Deben coincidir con VOTERS de app.js.
  ALLOWED: [
    'r.hidalgoa.2024@alumnos.urjc.es',
    'grex@gsyc.urjc.es',
    'jesus.gonzalez.barahona@urjc.es',
    'balta@fdi.ucm.es',
    'raquel.hijon@urjc.es',
    'edmundo.tovar@upm.es'
  ],

  // Fechas válidas (ids que envía la web).
  DATES: ['ene29', 'feb3', 'feb5', 'feb8']
};

/* ============================================================
   Puntos de entrada HTTP
   ============================================================ */

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
    var action = body.action;
    if (action === 'login') return json_(login_(body.email));
    if (action === 'submitVote') return json_(submitVote_(body.email, body.dates));
    if (action === 'getResults') return json_(getResults_());
    return json_({ ok: false, error: 'unknown_action', message: 'Acción desconocida.' });
  } catch (err) {
    return json_({ ok: false, error: 'server', message: 'Error del servidor: ' + (err && err.message ? err.message : err) });
  }
}

function doGet() {
  return json_({ ok: true, service: 'defensa-votacion' });
}

/** Ejecuta esta función una vez desde el editor para crear la pestaña y dar permisos. */
function setup() {
  votesSheet_();
  ss_().toast('Hoja lista: ' + CONFIG.SHEET_VOTES, 'Defensa', 5);
}

/* ============================================================
   Acciones
   ============================================================ */

/** Comprueba que el correo está en la lista de invitados. */
function login_(rawEmail) {
  var email = clean_(rawEmail);
  if (!isAllowed_(email)) {
    return { ok: false, error: 'forbidden', message: 'Este correo no está en la lista de invitados.' };
  }
  return { ok: true };
}

function submitVote_(rawEmail, rawDates) {
  var email = clean_(rawEmail);
  if (!isAllowed_(email)) {
    return { ok: false, error: 'forbidden', message: 'Este correo no está en la lista de invitados.' };
  }

  var dates = normalizeDates_(rawDates);
  if (dates === null) {
    return { ok: false, error: 'invalid_dates', message: 'Las fechas enviadas no son válidas.' };
  }

  var updatedAt = new Date().toISOString();
  var votes = votesSheet_();
  var rowIndex = findRow_(votes, email);
  // Se guarda como JSON (["ene29","feb5"]) para que Google Sheets no interprete
  // "ene29" como una fecha al escribir una sola fecha.
  var cell = JSON.stringify(dates);
  if (rowIndex > 0) {
    votes.getRange(rowIndex, 2).setNumberFormat('@');
    votes.getRange(rowIndex, 1, 1, 3).setValues([[email, cell, updatedAt]]);
  } else {
    var next = votes.getLastRow() + 1;
    votes.getRange(next, 2).setNumberFormat('@');
    votes.getRange(next, 1, 1, 3).setValues([[email, cell, updatedAt]]);
  }
  return { ok: true, updatedAt: updatedAt };
}

function getResults_() {
  var votes = votesSheet_();
  var last = votes.getLastRow();
  var out = [];
  if (last > 1) {
    var rows = votes.getRange(2, 1, last - 1, 3).getValues();
    for (var i = 0; i < rows.length; i++) {
      var email = clean_(rows[i][0]);
      if (!email) continue;
      out.push({ email: email, dates: parseDates_(rows[i][1]), updatedAt: rows[i][2] ? new Date(rows[i][2]).toISOString() : null });
    }
  }
  return { ok: true, votes: out, totalVoters: CONFIG.ALLOWED.length };
}

/**
 * Interpreta la celda de fechas:
 *  - '["ene29","feb5"]' (formato nuevo)
 *  - 'ene29,feb5' (texto antiguo)
 *  - Date: una versión anterior guardaba "ene29" y Sheets lo convertía en la
 *    fecha 29-ene; se recupera el id a partir del día y el mes.
 */
function parseDates_(cell) {
  var out = [];
  function push(id) {
    if (CONFIG.DATES.indexOf(id) !== -1 && out.indexOf(id) === -1) out.push(id);
  }
  if (Object.prototype.toString.call(cell) === '[object Date]') {
    var legacy = { 0: { 29: 'ene29' }, 1: { 3: 'feb3', 5: 'feb5', 8: 'feb8' } };
    var byDay = legacy[cell.getMonth()];
    if (byDay && byDay[cell.getDate()]) push(byDay[cell.getDate()]);
    return out;
  }
  var s = String(cell === null || cell === undefined ? '' : cell).trim();
  if (!s) return out;
  if (s.charAt(0) === '[') {
    try {
      var arr = JSON.parse(s);
      if (Array.isArray(arr)) {
        for (var i = 0; i < arr.length; i++) push(String(arr[i]).trim());
        return out;
      }
    } catch (e) { /* sigue como texto */ }
  }
  var parts = s.split(',');
  for (var j = 0; j < parts.length; j++) push(parts[j].trim());
  return out;
}

/* ============================================================
   Utilidades
   ============================================================ */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function clean_(s) {
  return String(s || '').trim().toLowerCase();
}

function isAllowed_(email) {
  return CONFIG.ALLOWED.indexOf(email) !== -1;
}

function normalizeDates_(raw) {
  if (!Array.isArray(raw)) return null;
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var d = String(raw[i]);
    if (CONFIG.DATES.indexOf(d) === -1) return null;
    if (out.indexOf(d) === -1) out.push(d);
  }
  return out;
}

function ss_() {
  if (CONFIG.SPREADSHEET_ID) return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  return SpreadsheetApp.getActiveSpreadsheet();
}

function votesSheet_() {
  return sheet_(CONFIG.SHEET_VOTES, ['Email', 'Fechas', 'Actualizado']);
}

function sheet_(name, headers) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
  }
  return sh;
}

function findRow_(sheet, email) {
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var values = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < values.length; i++) {
    if (clean_(values[i][0]) === email) return i + 2;
  }
  return -1;
}
