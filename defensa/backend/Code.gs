/**
 * Defensa · Votación — backend para Google Apps Script
 * =====================================================
 * Este archivo es OPCIONAL: solo hace falta si quieres que los votos se
 * compartan entre dispositivos y que el acceso se verifique con un código
 * enviado al correo de cada invitado (modo servidor).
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
 * El script usa dos pestañas de la hoja: "Votos" y "Codigos".
 */

var CONFIG = {
  // Déjalo vacío '' si el script está vinculado a la hoja (Extensiones > Apps Script).
  // Si es un script independiente, pega aquí el ID de la hoja de cálculo.
  SPREADSHEET_ID: '',
  SHEET_VOTES: 'Votos',
  SHEET_CODES: 'Codigos',

  // Correos autorizados (en minúsculas).
  ALLOWED: [
    'r.hidalgoa.2024@alumnos.urjc.es',
    'grex@gsyc.urjc.es',
    'jesus.gonzalez.barahona@urjc.es',
    'balta@fdi.ucm.es',
    'raquel.hijon@urjc.es',
    'edmundo.tovar@upm.es'
  ],

  // Fechas válidas (ids que envía la web).
  DATES: ['ene29', 'feb3', 'feb5', 'feb8'],

  CODE_TTL_MINUTES: 10,        // validez del código enviado por correo
  MAX_CODE_ATTEMPTS: 5,        // intentos fallidos antes de invalidar el código
  RESEND_COOLDOWN_SECONDS: 30, // espera mínima entre envíos de código
  TOKEN_TTL_DAYS: 7            // duración de la sesión tras verificar el código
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
    if (action === 'requestCode') return json_(requestCode_(body.email));
    if (action === 'verifyCode') return json_(verifyCode_(body.email, body.code));
    if (action === 'submitVote') return json_(submitVote_(body.token, body.email, body.dates));
    if (action === 'getResults') return json_(getResults_());
    return json_({ ok: false, error: 'unknown_action', message: 'Acción desconocida.' });
  } catch (err) {
    return json_({ ok: false, error: 'server', message: 'Error del servidor: ' + (err && err.message ? err.message : err) });
  }
}

function doGet() {
  return json_({ ok: true, service: 'defensa-votacion' });
}

/** Ejecuta esta función una vez desde el editor para crear las pestañas y dar permisos. */
function setup() {
  votesSheet_();
  codesSheet_();
  ss_().toast('Hojas listas: ' + CONFIG.SHEET_VOTES + ' y ' + CONFIG.SHEET_CODES, 'Defensa', 5);
}

/* ============================================================
   Acciones
   ============================================================ */

function requestCode_(rawEmail) {
  var email = clean_(rawEmail);
  if (!isAllowed_(email)) {
    return { ok: false, error: 'forbidden', message: 'Este correo no está en la lista de invitados.' };
  }

  var codes = codesSheet_();
  var now = Date.now();
  var rowIndex = findRow_(codes, email);
  var row = rowIndex > 0 ? readRow_(codes, rowIndex) : null;

  // Espera mínima entre envíos
  if (row && row.ultimoEnvio && (now - Number(row.ultimoEnvio)) < CONFIG.RESEND_COOLDOWN_SECONDS * 1000) {
    var wait = Math.ceil((CONFIG.RESEND_COOLDOWN_SECONDS * 1000 - (now - Number(row.ultimoEnvio))) / 1000);
    return { ok: false, error: 'cooldown', message: 'Espera ' + wait + ' s antes de pedir otro código.' };
  }

  var code = randomCode_();
  var expires = now + CONFIG.CODE_TTL_MINUTES * 60 * 1000;

  if (rowIndex > 0) {
    codes.getRange(rowIndex, 1, 1, 7).setValues([[email, code, expires, 0, row.token || '', row.tokenExpira || '', now]]);
  } else {
    codes.appendRow([email, code, expires, 0, '', '', now]);
  }

  sendCodeEmail_(email, code);
  return { ok: true };
}

function verifyCode_(rawEmail, rawCode) {
  var email = clean_(rawEmail);
  var code = String(rawCode || '').replace(/\D/g, '');
  if (!isAllowed_(email)) {
    return { ok: false, error: 'forbidden', message: 'Este correo no está en la lista de invitados.' };
  }
  if (code.length !== 6) {
    return { ok: false, error: 'invalid_code', message: 'El código tiene 6 cifras.' };
  }

  var codes = codesSheet_();
  var now = Date.now();
  var rowIndex = findRow_(codes, email);
  if (rowIndex < 0) {
    return { ok: false, error: 'no_code', message: 'No hay ningún código pendiente. Pide uno nuevo.' };
  }

  var row = readRow_(codes, rowIndex);
  if (!row.codigo) {
    return { ok: false, error: 'no_code', message: 'El código ya se usó. Pide uno nuevo si lo necesitas.' };
  }
  if (now > Number(row.expira)) {
    return { ok: false, error: 'expired', message: 'El código ha caducado. Pide uno nuevo.' };
  }
  if (Number(row.intentos) >= CONFIG.MAX_CODE_ATTEMPTS) {
    return { ok: false, error: 'too_many_attempts', message: 'Demasiados intentos fallidos. Pide un código nuevo.' };
  }

  if (String(row.codigo) !== code) {
    codes.getRange(rowIndex, 4).setValue(Number(row.intentos) + 1);
    return { ok: false, error: 'invalid_code', message: 'Código incorrecto.' };
  }

  // Código correcto: emitimos un token de sesión y consumimos el código
  var token = Utilities.getUuid();
  var tokenExpira = now + CONFIG.TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;
  codes.getRange(rowIndex, 1, 1, 7).setValues([[email, '', '', 0, token, tokenExpira, row.ultimoEnvio || '']]);
  return { ok: true, token: token };
}

function submitVote_(token, rawEmail, rawDates) {
  var email = clean_(rawEmail);
  if (!isAllowed_(email)) {
    return { ok: false, error: 'forbidden', message: 'Este correo no está en la lista de invitados.' };
  }
  if (!validToken_(email, token)) {
    return { ok: false, error: 'auth', message: 'Tu sesión ha caducado. Vuelve a entrar.' };
  }

  var dates = normalizeDates_(rawDates);
  if (dates === null) {
    return { ok: false, error: 'invalid_dates', message: 'Las fechas enviadas no son válidas.' };
  }

  var updatedAt = new Date().toISOString();
  var votes = votesSheet_();
  var rowIndex = findRow_(votes, email);
  if (rowIndex > 0) {
    votes.getRange(rowIndex, 1, 1, 3).setValues([[email, dates.join(','), updatedAt]]);
  } else {
    votes.appendRow([email, dates.join(','), updatedAt]);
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
      var dates = String(rows[i][1] || '').split(',').map(function (s) { return s.trim(); }).filter(function (s) { return s; });
      out.push({ email: email, dates: dates, updatedAt: rows[i][2] ? new Date(rows[i][2]).toISOString() : null });
    }
  }
  return { ok: true, votes: out, totalVoters: CONFIG.ALLOWED.length };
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

function randomCode_() {
  return ('000000' + Math.floor(Math.random() * 1000000)).slice(-6);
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

function validToken_(email, token) {
  if (!token) return false;
  var codes = codesSheet_();
  var rowIndex = findRow_(codes, email);
  if (rowIndex < 0) return false;
  var row = readRow_(codes, rowIndex);
  return !!row.token && row.token === String(token) && Date.now() < Number(row.tokenExpira);
}

function sendCodeEmail_(email, code) {
  var minutes = CONFIG.CODE_TTL_MINUTES;
  var subject = 'Tu código para votar la defensa: ' + code;
  var body =
    'Hola:\n\n' +
    'Has pedido entrar en la votación cerrada para elegir el día de la defensa.\n\n' +
    'Tu código de verificación es: ' + code + '\n\n' +
    'Caduca en ' + minutes + ' minutos. Si no has sido tú, ignora este correo.\n';
  MailApp.sendEmail({ to: email, subject: subject, body: body });
}

function ss_() {
  if (CONFIG.SPREADSHEET_ID) return SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  return SpreadsheetApp.getActiveSpreadsheet();
}

function votesSheet_() {
  return sheet_(CONFIG.SHEET_VOTES, ['Email', 'Fechas', 'Actualizado']);
}

function codesSheet_() {
  return sheet_(CONFIG.SHEET_CODES, ['Email', 'Codigo', 'Expira', 'Intentos', 'Token', 'TokenExpira', 'UltimoEnvio']);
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

function readRow_(sheet, rowIndex) {
  var v = sheet.getRange(rowIndex, 1, 1, 7).getValues()[0];
  return {
    email: clean_(v[0]),
    codigo: v[1] === '' || v[1] === null ? '' : String(v[1]),
    expira: v[2],
    intentos: v[3],
    token: v[4] === '' || v[4] === null ? '' : String(v[4]),
    tokenExpira: v[5],
    ultimoEnvio: v[6]
  };
}
