/* ============================================================
   Defensa · Votación — lógica de la aplicación
   ============================================================ */
(function () {
  'use strict';

  /* ---------- Datos: personas invitadas (edita aquí nombres y colores) ---------- */

  // name: nombre completo (lista «¿Quién eres?»); short: nombre de pila
  // (saludo, confirmación y resultados).
  var VOTERS = [
    { name: 'Ricardo Hidalgo Aragón',    short: 'Ricardo',  email: 'r.hidalgoa.2024@alumnos.urjc.es', color: '#ff4d5e' },
    { name: 'Gregorio Robles Martínez',  short: 'Gregorio', email: 'grex@gsyc.urjc.es',               color: '#ffb8de' },
    { name: 'Jesús González Barahona',   short: 'Jesús',    email: 'jesus.gonzalez.barahona@urjc.es', color: '#3fe3ff' },
    { name: 'Baltasar Fernández Manjón', short: 'Baltasar', email: 'balta@fdi.ucm.es',                color: '#ffb852' },
    { name: 'Raquel Hijón Neira',        short: 'Raquel',   email: 'raquel.hijon@urjc.es',            color: '#b48cff' },
    { name: 'Edmundo Tovar Caro',        short: 'Edmundo',  email: 'edmundo.tovar@upm.es',            color: '#4be07a' }
  ];

  function shortName(v) {
    if (!v) return '';
    return v.short || String(v.name || '').split(' ')[0];
  }

  /* ---------- Datos: días posibles (2027) ---------- */

  var DATES = [
    { id: 'ene29', day: '29', month: 'Enero',   weekday: 'Viernes',   label: '29 de enero',   color: '#ff4d5e' },
    { id: 'feb3',  day: '3',  month: 'Febrero', weekday: 'Miércoles', label: '3 de febrero',  color: '#ffb8de' },
    { id: 'feb5',  day: '5',  month: 'Febrero', weekday: 'Viernes',   label: '5 de febrero',  color: '#3fe3ff' },
    { id: 'feb8',  day: '8',  month: 'Febrero', weekday: 'Lunes',     label: '8 de febrero',  color: '#ffb852' }
  ];

  var STORAGE_KEY = 'defensa.v1';
  var API_URL = ((window.DEFENSA_CONFIG && window.DEFENSA_CONFIG.apiUrl) || '').trim();
  var SERVER = API_URL.length > 0;

  /* ---------- Estado ---------- */

  var state = {
    session: null,        // { email, name }
    candidate: null,      // persona seleccionada a la espera de confirmar su correo
    selected: new Set(),  // ids de fechas marcadas
    returnView: 'login',  // a dónde vuelve "Volver" desde resultados
    sending: false,
    confettiRaf: 0
  };

  /* ---------- Utilidades DOM ---------- */

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function ghost(color) {
    var g = el('span', 'ghost');
    g.style.setProperty('--ghost-color', color);
    g.setAttribute('aria-hidden', 'true');
    return g;
  }

  function normalizeEmail(s) {
    return String(s || '').trim().toLowerCase();
  }

  function voterByEmail(email) {
    var e = normalizeEmail(email);
    for (var i = 0; i < VOTERS.length; i++) {
      if (VOTERS[i].email.toLowerCase() === e) return VOTERS[i];
    }
    return null;
  }

  function dateById(id) {
    for (var i = 0; i < DATES.length; i++) {
      if (DATES[i].id === id) return DATES[i];
    }
    return null;
  }

  // Convierte lo que devuelve el servidor en ids de fecha válidos.
  // Google Sheets puede haber convertido "ene29" en una fecha (Date):
  // "Thu Jan 29 2026 00:00:00 GMT+0100 (...)". También acepta
  // '["ene29","feb5"]' (formato nuevo) o 'ene29,feb5' (texto antiguo).
  var SHEET_DAY_TO_ID = {
    Jan: { 29: 'ene29' },
    Feb: { 3: 'feb3', 5: 'feb5', 8: 'feb8' }
  };

  function normalizeDateIds(raw) {
    var out = [];
    function push(id) {
      if (dateById(id) && out.indexOf(id) === -1) out.push(id);
    }
    if (!Array.isArray(raw)) return out;
    raw.forEach(function (item) {
      if (item === null || item === undefined) return;
      var s = String(item).trim();
      if (!s) return;
      var legacy = s.match(/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+([A-Z][a-z]{2})\s+(\d{1,2})\s+\d{4}\b/);
      if (legacy) {
        var byDay = SHEET_DAY_TO_ID[legacy[1]];
        var mapped = byDay && byDay[parseInt(legacy[2], 10)];
        if (mapped) push(mapped);
        return;
      }
      if (s.charAt(0) === '[') {
        try {
          normalizeDateIds(JSON.parse(s)).forEach(push);
          return;
        } catch (e) { /* sigue como texto */ }
      }
      s.split(',').forEach(function (part) { push(part.trim()); });
    });
    return out;
  }

  var toastTimer = 0;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }

  function showView(id) {
    var views = document.querySelectorAll('.view');
    for (var i = 0; i < views.length; i++) views[i].classList.add('hidden');
    $(id).classList.remove('hidden');
    stopConfetti();
    updateNav();
    if (id !== 'view-results') setHash('');
  }

  function updateNav() {
    $('btn-logout').classList.toggle('hidden', !state.session);
  }

  function setHash(hash) {
    var base = location.pathname + location.search;
    try {
      history.replaceState(null, '', hash ? base + '#' + hash : base);
    } catch (e) { /* ignore */ }
  }

  /* ---------- Almacén local (localStorage) ---------- */

  function loadStore() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      if (!data || typeof data !== 'object') data = {};
      if (!data.votes || typeof data.votes !== 'object') data.votes = {};
      return data;
    } catch (e) {
      return { votes: {} };
    }
  }

  function saveStore(data) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) { /* ignore */ }
  }

  function localVote(email) {
    var store = loadStore();
    return store.votes[normalizeEmail(email)] || null;
  }

  function setLocalVote(email, dates) {
    var store = loadStore();
    store.votes[normalizeEmail(email)] = { dates: dates, updatedAt: new Date().toISOString() };
    saveStore(store);
  }

  /* ---------- Cliente de la API (Apps Script) ---------- */

  function ApiError(code, message) {
    this.name = 'ApiError';
    this.code = code;
    this.message = message;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function api(action, payload) {
    var body = JSON.stringify(Object.assign({ action: action }, payload || {}));
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 25000);

    return fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: body,
      redirect: 'follow',
      signal: controller.signal
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new ApiError('http', 'El servidor respondió con error (' + res.status + ').');
      return res.text();
    }, function () {
      clearTimeout(timer);
      throw new ApiError('network', 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.');
    }).then(function (text) {
      var data;
      try { data = JSON.parse(text); } catch (e) {
        throw new ApiError('parse', 'Respuesta inesperada del servidor.');
      }
      if (!data || data.ok !== true) {
        throw new ApiError((data && data.error) || 'error', (data && data.message) || 'Ha ocurrido un error.');
      }
      return data;
    });
  }

  /* ---------- Acceso ---------- */

  function renderVoters() {
    var box = $('voters');
    box.innerHTML = '';
    VOTERS.forEach(function (v) {
      var b = el('button', 'voter');
      b.type = 'button';
      b.dataset.email = v.email;
      b.appendChild(ghost(v.color));
      var info = el('span', 'voter-info');
      info.appendChild(el('span', 'voter-name', v.name));
      b.appendChild(info);
      b.appendChild(el('span', 'voter-go', '›'));
      b.addEventListener('click', function () { selectVoter(v.email); });
      box.appendChild(b);
    });
  }

  function showVotersPanel() {
    state.candidate = null;
    $('confirm-panel').classList.add('hidden');
    $('voters-panel').classList.remove('hidden');
    $('confirm-error').textContent = '';
    $('confirm-email').value = '';
    $('confirm-form').classList.remove('shake');
  }

  function selectVoter(email) {
    var v = voterByEmail(email);
    if (!v) return;
    state.candidate = v;
    $('confirm-name').textContent = shortName(v);
    var holder = $('confirm-avatar');
    holder.innerHTML = '';
    holder.appendChild(ghost(v.color));
    holder.style.setProperty('--ring', v.color);
    $('confirm-error').textContent = '';
    $('confirm-email').value = '';
    $('confirm-email').classList.remove('is-bad');
    $('confirm-form').classList.remove('shake');
    $('voters-panel').classList.add('hidden');
    $('confirm-panel').classList.remove('hidden');
    $('confirm-email').focus();
  }

  function shake(node) {
    node.classList.remove('shake');
    void node.offsetWidth;
    node.classList.add('shake');
  }

  function confirmIdentity(ev) {
    ev.preventDefault();
    var v = state.candidate;
    if (!v) return;
    var input = $('confirm-email');
    var err = $('confirm-error');
    var typed = normalizeEmail(input.value);
    input.classList.remove('is-bad');
    if (!typed) {
      err.textContent = 'Escribe tu correo electrónico.';
      input.classList.add('is-bad');
      input.focus();
      return;
    }
    if (typed !== v.email.toLowerCase()) {
      err.textContent = 'El correo no coincide con el que tenemos registrado para ' + shortName(v) + '.';
      input.classList.add('is-bad');
      shake($('confirm-form'));
      input.focus();
      input.select();
      return;
    }
    err.textContent = '';

    if (!SERVER) {
      enterSession({ email: v.email, name: v.name });
      return;
    }

    var btn = $('btn-confirm');
    btn.disabled = true;
    btn.textContent = 'Entrando…';
    api('login', { email: v.email }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Confirmar y entrar';
      enterSession({ email: v.email, name: v.name });
    }, function (e) {
      btn.disabled = false;
      btn.textContent = 'Confirmar y entrar';
      err.textContent = e.message || 'No se pudo conectar con el servidor.';
    });
  }

  function enterSession(session) {
    state.session = session;
    var store = loadStore();
    store.session = session;
    saveStore(store);
    state.candidate = null;
    openVote();
  }

  function logout() {
    state.session = null;
    var store = loadStore();
    delete store.session;
    saveStore(store);
    showVotersPanel();
    showView('view-login');
  }

  /* ---------- Votación ---------- */

  function renderDates() {
    var box = $('dates');
    box.innerHTML = '';
    DATES.forEach(function (d) {
      var card = el('button', 'date-card');
      card.type = 'button';
      card.dataset.id = d.id;
      card.setAttribute('aria-pressed', state.selected.has(d.id) ? 'true' : 'false');
      card.appendChild(ghost(d.color));
      var info = el('span', 'date-info');
      var top = el('span', 'date-top');
      top.appendChild(el('span', 'date-day', d.day));
      top.appendChild(el('span', 'date-month', ' ' + d.month));
      info.appendChild(top);
      info.appendChild(el('span', 'date-week', d.weekday));
      card.appendChild(info);
      card.appendChild(el('span', 'date-dot'));
      card.addEventListener('click', function () { toggleDate(d.id, card); });
      box.appendChild(card);
    });
  }

  function toggleDate(id, card) {
    if (state.selected.has(id)) state.selected.delete(id);
    else state.selected.add(id);
    card.setAttribute('aria-pressed', state.selected.has(id) ? 'true' : 'false');
    updateVoteStatus();
  }

  function updateVoteStatus() {
    var n = state.selected.size;
    var st = $('vote-status');
    st.classList.remove('warn');
    if (n === 0) st.textContent = 'Aún no has marcado ningún día.';
    else if (n === 1) st.textContent = '1 día marcado.';
    else st.textContent = n + ' días marcados.';
  }

  function selectedIdsInOrder() {
    var out = [];
    DATES.forEach(function (d) { if (state.selected.has(d.id)) out.push(d.id); });
    return out;
  }

  function openVote() {
    if (!state.session) { showView('view-login'); return; }
    state.returnView = 'vote';
    var me = voterByEmail(state.session.email) || state.session;
    $('vote-hello').textContent = '👋 Hola, ' + shortName(me);
    var saved = localVote(state.session.email);
    state.selected = new Set(saved && Array.isArray(saved.dates) ? saved.dates : []);
    renderDates();
    updateVoteStatus();
    $('vote-fine').textContent = SERVER
      ? 'Tu voto se guarda en el servidor a nombre de ' + state.session.email + '. Puedes volver a entrar y cambiarlo cuando quieras.'
      : 'Modo local: tu voto se guarda en este navegador.';
    showView('view-vote');
  }

  function submitVote() {
    if (state.sending || !state.session) return;
    var ids = selectedIdsInOrder();
    if (ids.length === 0) {
      var st = $('vote-status');
      st.textContent = 'Marca al menos un día para enviar tu voto.';
      st.classList.add('warn');
      return;
    }
    var btn = $('btn-submit');
    state.sending = true;
    btn.disabled = true;
    btn.textContent = 'Enviando…';

    var done = function () {
      state.sending = false;
      btn.disabled = false;
      btn.textContent = '¡WAKA! Enviar mi voto';
    };

    if (!SERVER) {
      setLocalVote(state.session.email, ids);
      done();
      showDone(ids);
      return;
    }

    api('submitVote', { email: state.session.email, dates: ids }).then(function (data) {
      setLocalVote(state.session.email, ids);
      done();
      showDone(ids, data.updatedAt);
    }, function (err) {
      done();
      if (err.code === 'auth') {
        logout();
        toast('Tu sesión ha caducado. Vuelve a entrar.');
      } else {
        toast(err.message || 'No se pudo guardar el voto.');
      }
    });
  }

  /* ---------- Voto registrado ---------- */

  function showDone(ids, updatedAt) {
    state.returnView = 'vote';
    var chips = $('done-chips');
    chips.innerHTML = '';
    ids.forEach(function (id) {
      var d = dateById(id);
      if (d) chips.appendChild(el('li', '', d.label));
    });
    var doneMe = voterByEmail(state.session.email) || state.session;
    $('done-sub').textContent = 'Gracias, ' + shortName(doneMe) + '. Has votado:';
    var when = updatedAt ? new Date(updatedAt) : new Date();
    $('done-fine').textContent = (SERVER
      ? 'Voto guardado en el servidor.'
      : 'Voto guardado en este navegador.') +
      ' Registrado el ' + when.toLocaleString('es-ES') +
      '. Puedes volver a entrar y cambiarlo cuando quieras.';
    showView('view-done');
    startConfetti();
  }

  /* ---------- Resultados ---------- */

  function showResults() {
    if (state.session) state.returnView = 'vote';
    else state.returnView = 'login';
    showView('view-results');
    setHash('resultados');
    $('btn-results-back').textContent = state.session ? 'Volver a mi voto' : 'Volver al inicio';
    loadResults();
  }

  function renderResults(votesByEmail, totalVoters, updatedLabel) {
    var counts = {};
    DATES.forEach(function (d) { counts[d.id] = 0; });
    var namesByDate = {};
    DATES.forEach(function (d) { namesByDate[d.id] = []; });
    var voted = 0;

    Object.keys(votesByEmail).forEach(function (email) {
      var v = votesByEmail[email];
      if (!v || !Array.isArray(v.dates)) return;
      var voter = voterByEmail(email);
      var name = voter ? shortName(voter) : email;
      var isMe = state.session && normalizeEmail(state.session.email) === normalizeEmail(email);
      var label = isMe ? name + ' (tú)' : name;
      var ids = normalizeDateIds(v.dates);
      voted++;
      ids.forEach(function (id) {
        if (counts[id] === undefined) return;
        counts[id]++;
        namesByDate[id].push(label);
      });
    });

    var maxCount = 0;
    DATES.forEach(function (d) { if (counts[d.id] > maxCount) maxCount = counts[d.id]; });

    $('results-summary').textContent = voted + ' de ' + totalVoters + ' personas han votado ya.';

    var box = $('results');
    box.innerHTML = '';
    DATES.forEach(function (d) {
      var c = counts[d.id];
      var row = el('div', 'result-row' + (c > 0 && c === maxCount ? ' lead' : ''));
      var head = el('div', 'result-head');
      head.appendChild(el('span', 'result-date', d.day + ' de ' + d.month.toLowerCase() + ' · ' + d.weekday));
      head.appendChild(el('span', 'result-count', c === 1 ? '1 voto' : c + ' votos'));
      row.appendChild(head);
      var bar = el('div', 'result-bar');
      var fill = el('div', 'result-fill');
      fill.style.width = (maxCount > 0 ? Math.round((c / maxCount) * 100) : 0) + '%';
      bar.appendChild(fill);
      row.appendChild(bar);
      row.appendChild(el('p', 'result-names', namesByDate[d.id].length ? namesByDate[d.id].join(', ') : 'Nadie todavía'));
      box.appendChild(row);
    });

    $('results-updated').textContent = updatedLabel || '';
  }

  function loadResults() {
    $('results-updated').textContent = 'Cargando…';
    if (!SERVER) {
      var votes = loadStore().votes;
      renderResults(votes, VOTERS.length, 'Datos guardados en este navegador (modo local).');
      return;
    }
    var box = $('results');
    box.innerHTML = '';
    box.appendChild(el('p', 'results-loading', 'Cargando resultados…'));
    api('getResults', {}).then(function (data) {
      var byEmail = {};
      (data.votes || []).forEach(function (v) {
        byEmail[normalizeEmail(v.email)] = { dates: normalizeDateIds(v.dates || []) };
      });
      var stamp = new Date().toLocaleTimeString('es-ES');
      renderResults(byEmail, data.totalVoters || VOTERS.length, 'Actualizado a las ' + stamp + '.');
    }, function (err) {
      box.innerHTML = '';
      $('results-updated').textContent = err.message || 'No se pudieron cargar los resultados.';
    });
  }

  /* ---------- Confeti ---------- */

  function stopConfetti() {
    if (state.confettiRaf) {
      cancelAnimationFrame(state.confettiRaf);
      state.confettiRaf = 0;
    }
    var c = $('confetti');
    var ctx = c.getContext && c.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, c.width, c.height);
  }

  function startConfetti() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var canvas = $('confetti');
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var colors = ['#ffe600', '#ff4d5e', '#ffb8de', '#3fe3ff', '#ffb852', '#4be07a', '#b48cff'];
    var parts = [];
    for (var i = 0; i < 130; i++) {
      parts.push({
        x: Math.random() * window.innerWidth,
        y: -20 - Math.random() * window.innerHeight * 0.6,
        w: 6 + Math.random() * 7,
        h: 8 + Math.random() * 10,
        vy: 1.6 + Math.random() * 2.6,
        vx: -0.8 + Math.random() * 1.6,
        rot: Math.random() * Math.PI,
        vr: -0.12 + Math.random() * 0.24,
        color: colors[i % colors.length],
        round: i % 4 === 0
      });
    }

    var start = performance.now();
    var DURATION = 4200;

    function frame(now) {
      var t = now - start;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      var alpha = t > DURATION - 900 ? Math.max(0, (DURATION - t) / 900) : 1;
      ctx.globalAlpha = alpha;
      for (var j = 0; j < parts.length; j++) {
        var p = parts[j];
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        if (p.y > window.innerHeight + 30 && t < DURATION - 600) {
          p.y = -20;
          p.x = Math.random() * window.innerWidth;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (t < DURATION) {
        state.confettiRaf = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        state.confettiRaf = 0;
      }
    }
    state.confettiRaf = requestAnimationFrame(frame);
  }

  /* ---------- Eventos ---------- */

  function bindEvents() {
    $('confirm-form').addEventListener('submit', confirmIdentity);

    $('confirm-email').addEventListener('input', function () {
      this.classList.remove('is-bad');
    });

    $('btn-back').addEventListener('click', function () {
      showVotersPanel();
    });

    $('btn-submit').addEventListener('click', submitVote);

    $('btn-done-results').addEventListener('click', showResults);
    $('btn-change').addEventListener('click', openVote);

    $('btn-results-top').addEventListener('click', showResults);
    $('btn-results-back').addEventListener('click', function () {
      if (state.session) openVote();
      else showView('view-login');
    });
    $('btn-refresh').addEventListener('click', loadResults);
    $('btn-logout').addEventListener('click', logout);

    window.addEventListener('hashchange', function () {
      if (location.hash === '#resultados') showResults();
    });
  }

  /* ---------- Inicio ---------- */

  function init() {
    renderVoters();
    bindEvents();

    $('mode-note').textContent = SERVER
      ? 'Los votos se guardan en el servidor.'
      : 'Modo local: los votos se guardan solo en este navegador (configura apiUrl en config.js para compartirlos).';

    var store = loadStore();
    if (store.session && voterByEmail(store.session.email)) {
      state.session = store.session;
    }

    if (location.hash === '#resultados') {
      showResults();
      return;
    }

    if (state.session) {
      openVote();
    } else {
      showView('view-login');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
