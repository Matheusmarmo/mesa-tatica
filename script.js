/* ==========================================================
   Mesa Tática — A Guerra da Feitiçaria
   VTT simples em JavaScript puro (sem dependências)
   Tudo é salvo no localStorage do navegador.
   ========================================================== */
(() => {
  'use strict';

  /* ---------------------------------------------------------
     Utilidades
  --------------------------------------------------------- */
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
  const STORE_KEY = 'vtt-rpg-v1';
  const TX_KEY = 'vtt-rpg-v1-tx';
  // modo jogador: abra index.html?modo=jogador. Essa tela nunca lê nem grava o salvamento do mestre.
  const ROOM = (new URLSearchParams(location.search).get('sala') || '').toLowerCase().replace(/[^a-z0-9-]/g, ''); // sala online (PeerJS)
  const PLAYER = new URLSearchParams(location.search).get('modo') === 'jogador' || location.hash === '#jogador' || !!ROOM;
  document.body.classList.toggle('player-mode', PLAYER);
  const SLOT_NAMES = ['Avatar (ícone do token)', 'Normal (tela grande)', 'Machucado', 'Caído / Morto'];
  const SLOT_SHORT = ['Avatar', 'Normal', 'Machucado', 'Caído'];
  const NSLOTS = 4;
  const STATUS_GLYPH = { bem: '✓', machucado: '!', morto: '✖' };
  const PALETTE = ['#5b4bd6', '#d6453f', '#1f9d6b', '#d98a1b', '#2c7bd6', '#b13fc4', '#0e9aa7', '#8a5a2b'];

  let toastTimer = null;
  function toast(msg, ms = 3200, action) {
    const el = $('toast');
    el.textContent = msg; el.hidden = false;
    if (action) {
      const b = document.createElement('button');
      b.className = 'toastbtn'; b.textContent = action.label;
      b.addEventListener('click', () => { el.hidden = true; action.fn(); });
      el.appendChild(b);
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  /* ---------------------------------------------------------
     Estado
  --------------------------------------------------------- */
  function defaultState() {
    return {
      v: 2,
      map: {
        src: '', natW: 0, natH: 0,
        cell: 70, offX: 0, offY: 0, cols: 30, rows: 20, mpc: 1.5,
        gridOn: true, gridColor: '#ffffff', gridOpacity: 0.25, snap: true,
      },
      tokens: [],
      objects: [],
      domains: [],
      dom: defaultDomCfg(),
      nextId: 1,
      view: { x: 40, y: 40, k: 1, fitted: false },
      opts: { hideNpc: true },
    };
  }

  // configuração global dos domínios (menu Mapa → Domínios)
  function defaultDomCfg() {
    return { r: 6, rs: 2, ra: 8, name: '', audio: 'audio/exemplo-dominio.wav', vol: 0.8, dur: 4, op: 0.82, noFx: false };
  }
  function normalizeDomCfg(c) {
    const d = defaultDomCfg();
    if (!c || typeof c !== 'object') return d;
    return {
      r: clamp(num(c.r, d.r), 0.5, 60), rs: clamp(num(c.rs, d.rs), 0.5, 60), ra: clamp(num(c.ra, d.ra), 0.5, 60),
      name: String(c.name ?? '').slice(0, 60),
      audio: typeof c.audio === 'string' ? c.audio : d.audio,
      vol: clamp(num(c.vol, d.vol), 0, 1), dur: clamp(num(c.dur, d.dur), 2, 20),
      op: clamp(num(c.op, d.op), 0.3, 0.95), noFx: c.noFx === true,
    };
  }
  function normalizeDomain(d, i = 0) {
    return {
      id: d.id ?? ('d' + Date.now() + i),
      kind: d.kind === 'simples' ? 'simples' : d.kind === 'aberto' ? 'aberto' : 'expansao',
      gx: num(d.gx, 0), gy: num(d.gy, 0),
      r: clamp(num(d.r, 4), 0.5, 60),
      tokenId: d.tokenId ? String(d.tokenId) : null,
      name: String(d.name ?? '').slice(0, 60),
    };
  }
  function normalizeObj(o, i = 0) {
    const kind = ['img', 'rect', 'circle'].includes(o.kind) ? o.kind : 'img';
    const rot = ((num(o.rot, 0) % 360) + 360) % 360;
    return {
      id: o.id ?? ('o' + Date.now() + i),
      kind,
      name: String(o.name ?? 'Objeto').slice(0, 40),
      src: typeof o.src === 'string' ? o.src : '',
      color: /^#[0-9a-f]{6}$/i.test(o.color || '') ? o.color : '#6b7280',
      gx: num(o.gx, 0), gy: num(o.gy, 0),
      w: clamp(num(o.w, 1), 0.25, 60), h: clamp(num(o.h, 1), 0.25, 60),
      rot, op: clamp(num(o.op, 1), 0.1, 1), locked: o.locked === true,
    };
  }

  // legacy = cena salva no formato antigo (3 fotos: normal, ação, caído) → [avatar, normal, machucado, caído]
  function normalizeToken(t, i = 0, legacy = false) {
    let photos = Array.isArray(t.photos) ? t.photos.slice(0, NSLOTS) : [];
    let photoIndex = Math.round(num(t.photoIndex, 0));
    if (legacy) {
      const p = photos.map((x) => (typeof x === 'string' ? x : ''));
      photos = [p[0] || '', p[0] || '', '', p[2] || ''];
      photoIndex = photoIndex === 2 ? 3 : 0;
    }
    while (photos.length < NSLOTS) photos.push('');
    return {
      id: t.id ?? ('t' + Date.now() + i),
      name: String(t.name ?? 'Token').slice(0, 40),
      gx: num(t.gx, 0), gy: num(t.gy, 0),
      size: clamp(Math.round(num(t.size, 1)), 1, 4),
      photos: photos.map((p) => (typeof p === 'string' ? p : '')),
      photoIndex: clamp(photoIndex, 0, NSLOTS - 1),
      faceMode: t.faceMode === 'auto' ? 'auto' : 'fixed', // 'fixed' = sempre a foto escolhida; 'auto' = muda com o estado
      status: ['bem', 'machucado', 'morto'].includes(t.status) ? t.status : 'bem',
      hp: num(t.hp, 0), hpMax: Math.max(0, num(t.hpMax, 0)),
      ea: num(t.ea, 0), eaMax: Math.max(0, num(t.eaMax, 0)),
      color: /^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : PALETTE[i % PALETTE.length],
      notes: String(t.notes ?? ''),
      // aceita "npc" e também "vilao"/"vilão"/"inimigo" (tudo que não é jogador é NPC/vilão)
      tipo: ['npc', 'vilao', 'vilão', 'inimigo'].includes(String(t.tipo || '').toLowerCase()) ? 'npc' : 'jogador',
    };
  }

  function normalizeState(raw) {
    const d = defaultState();
    if (!raw || typeof raw !== 'object') return d;
    const m = Object.assign({}, d.map, raw.map || {});
    m.cell = clamp(num(m.cell, 70), 16, 400);
    m.cols = clamp(Math.round(num(m.cols, 30)), 4, 200);
    m.rows = clamp(Math.round(num(m.rows, 20)), 4, 200);
    m.mpc = clamp(num(m.mpc, 1.5), 0.1, 100);
    m.offX = num(m.offX, 0); m.offY = num(m.offY, 0);
    m.gridOpacity = clamp(num(m.gridOpacity, 0.25), 0.05, 1);
    m.natW = num(m.natW, 0); m.natH = num(m.natH, 0);
    m.src = typeof m.src === 'string' ? m.src : '';
    m.gridOn = m.gridOn !== false; m.snap = m.snap !== false;
    if (!/^#[0-9a-f]{6}$/i.test(m.gridColor || '')) m.gridColor = '#ffffff';
    const legacy = !(num(raw.v, 1) >= 2);
    const tokens = Array.isArray(raw.tokens) ? raw.tokens.map((t, i) => normalizeToken(t, i, legacy)) : [];
    const objects = Array.isArray(raw.objects) ? raw.objects.map(normalizeObj) : [];
    const domains = Array.isArray(raw.domains) ? raw.domains.map(normalizeDomain) : [];
    const idNum = (x) => parseInt(String(x.id).replace(/\D/g, ''), 10) || 0;
    const maxN = [...tokens, ...objects, ...domains].reduce((a, x) => Math.max(a, idNum(x)), 0);
    const view = Object.assign({}, d.view, raw.view || {});
    const opts = { hideNpc: !(raw.opts && raw.opts.hideNpc === false) };
    return { v: 2, map: m, tokens, objects, domains, dom: normalizeDomCfg(raw.dom), nextId: Math.max(num(raw.nextId, 1), maxN + 1), view, opts };
  }

  let state = defaultState();
  let hadSavedState = false;

  function load() {
    if (PLAYER) return; // tela dos jogadores não usa o salvamento do mestre
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) { state = normalizeState(JSON.parse(raw)); hadSavedState = true; }
    } catch (e) { console.warn('Não foi possível ler o localStorage', e); }
  }

  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 200);
    queueTx();
  }
  function saveNow() {
    if (PLAYER) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) {
      console.warn(e);
      toast('⚠ Armazenamento do navegador cheio. Use imagens do repositório (caminho) em vez de enviar arquivos.', 6000);
    }
  }
  window.addEventListener('beforeunload', saveNow);

  /* ---------------------------------------------------------
     Geometria do mundo / transformação
  --------------------------------------------------------- */
  const viewport = $('viewport');
  const mapLayer = $('mapLayer');
  const tokenLayer = $('tokenLayer');
  const objLayer = $('objLayer');
  const domLayer = $('domLayer');
  const mapImg = $('mapImg');
  const mapBlank = $('mapBlank');
  const gridCanvas = $('gridCanvas');
  const fxCanvas = $('fxCanvas');

  function worldSize() {
    const m = state.map;
    if (m.src && m.natW > 0 && m.natH > 0) return { w: m.natW, h: m.natH };
    return { w: m.cols * m.cell, h: m.rows * m.cell };
  }
  const gridToWorld = (gx, gy) => ({ x: state.map.offX + gx * state.map.cell, y: state.map.offY + gy * state.map.cell });
  const worldToGrid = (x, y) => ({ gx: (x - state.map.offX) / state.map.cell, gy: (y - state.map.offY) / state.map.cell });

  function screenToWorld(sx, sy) {
    const v = state.view;
    return { x: (sx - v.x) / v.k, y: (sy - v.y) / v.k };
  }
  function vpPoint(e) {
    const r = viewport.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function applyView() {
    const v = state.view;
    const tf = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
    mapLayer.style.transform = tf;
    tokenLayer.style.transform = tf;
    objLayer.style.transform = tf;
    domLayer.style.transform = tf;
    for (const L of [tokenLayer, objLayer, domLayer]) L.style.setProperty('--inv', String(1 / v.k));
    $('zoomLabel').textContent = Math.round(v.k * 100) + '%';
    drawGrid();
    drawFx();
    save();
  }

  function applyMapLayout() {
    const m = state.map;
    const { w, h } = worldSize();
    if (m.src && m.natW > 0) {
      mapImg.hidden = false;
      mapImg.style.width = w + 'px'; mapImg.style.height = h + 'px';
      mapBlank.style.display = 'none';
    } else {
      mapImg.hidden = true;
      mapBlank.style.display = 'block';
      mapBlank.style.width = w + 'px'; mapBlank.style.height = h + 'px';
    }
  }

  function fitView() {
    const { w, h } = worldSize();
    const vw = viewport.clientWidth, vh = viewport.clientHeight;
    if (!vw || !vh) return;
    const pad = 24;
    const k = clamp(Math.min((vw - pad * 2) / w, (vh - pad * 2) / h), 0.05, 4);
    state.view.k = k;
    state.view.x = (vw - w * k) / 2;
    state.view.y = (vh - h * k) / 2;
    state.view.fitted = true;
    applyView();
  }

  function zoomAt(factor, sx, sy) {
    const v = state.view;
    const nk = clamp(v.k * factor, 0.05, 6);
    const wx = (sx - v.x) / v.k, wy = (sy - v.y) / v.k;
    v.k = nk; v.x = sx - wx * nk; v.y = sy - wy * nk;
    applyView();
  }
  function zoomCenter(factor) { zoomAt(factor, viewport.clientWidth / 2, viewport.clientHeight / 2); }

  /* ---------------------------------------------------------
     Canvas: grade + régua
  --------------------------------------------------------- */
  function sizeCanvas(c) {
    const dpr = window.devicePixelRatio || 1;
    const w = viewport.clientWidth, h = viewport.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return ctx;
  }

  function drawGrid() {
    const ctx = sizeCanvas(gridCanvas);
    const m = state.map, v = state.view;
    const { w, h } = worldSize();
    // borda do mapa
    ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(v.x) + .5, Math.round(v.y) + .5, Math.round(w * v.k), Math.round(h * v.k));
    if (!m.gridOn) return;
    const step = m.cell * v.k;
    if (step < 7) return; // denso demais para desenhar
    ctx.strokeStyle = m.gridColor; ctx.globalAlpha = m.gridOpacity; ctx.lineWidth = 1;
    ctx.beginPath();
    const i0 = Math.ceil((0 - m.offX) / m.cell), i1 = Math.floor((w - m.offX) / m.cell);
    const j0 = Math.ceil((0 - m.offY) / m.cell), j1 = Math.floor((h - m.offY) / m.cell);
    const top = v.y, bottom = v.y + h * v.k, left = v.x, right = v.x + w * v.k;
    for (let i = i0; i <= i1; i++) {
      const sx = Math.round(v.x + (m.offX + i * m.cell) * v.k) + .5;
      ctx.moveTo(sx, top); ctx.lineTo(sx, bottom);
    }
    for (let j = j0; j <= j1; j++) {
      const sy = Math.round(v.y + (m.offY + j * m.cell) * v.k) + .5;
      ctx.moveTo(left, sy); ctx.lineTo(right, sy);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // régua
  let rulerMode = false;
  let ruler = null; // {a:{x,y}, b:{x,y}} em coordenadas do mundo

  function drawFx() {
    const ctx = sizeCanvas(fxCanvas);
    const label = $('rulerLabel');
    if (!ruler) { label.hidden = true; return; }
    const v = state.view, m = state.map;
    const ax = v.x + ruler.a.x * v.k, ay = v.y + ruler.a.y * v.k;
    const bx = v.x + ruler.b.x * v.k, by = v.y + ruler.b.y * v.k;
    ctx.lineWidth = 3; ctx.strokeStyle = '#ffd166'; ctx.lineCap = 'round';
    ctx.shadowColor = '#000'; ctx.shadowBlur = 6;
    ctx.setLineDash([10, 7]);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(ax, ay, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(bx, by, 6, 0, Math.PI * 2); ctx.fill();
    const dist = Math.hypot(ruler.b.x - ruler.a.x, ruler.b.y - ruler.a.y) / m.cell;
    const fmt = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 0 });
    label.textContent = `${fmt(dist)} casas · ${fmt(dist * m.mpc)} m`;
    label.style.left = (bx) + 'px'; label.style.top = (by) + 'px';
    label.hidden = false;
  }

  /* ---------------------------------------------------------
     Tokens (renderização)
  --------------------------------------------------------- */
  const tokenEls = new Map();
  let selectedId = null;

  // foto usada no ícone do token: a escolhida (padrão: avatar) e, se faltar, a primeira que existir
  function faceSlot(t) {
    let order;
    if (t.faceMode === 'auto') { // segue o estado: Bem = avatar, Machucado = machucado, Morto = caído
      order = t.status === 'morto' ? [3, 2, 0, 1] : t.status === 'machucado' ? [2, 0, 1, 3] : [0, 1, 2, 3];
    } else order = [t.photoIndex, 0, 1, 2, 3];
    for (const i of order) if (t.photos[i]) return i;
    return -1; // nenhuma
  }

  // foto grande que combina com o estado: bem = normal, machucado = machucado, morto = caído (com alternativas)
  function statusSlot(t) {
    const pref = t.status === 'morto' ? [3, 2, 1, 0] : t.status === 'machucado' ? [2, 1, 0, 3] : [1, 0, 2, 3];
    for (const i of pref) if (t.photos[i]) return i;
    return pref[0];
  }

  // tokens NPC/vilão têm PV, EA e anotações escondidos quando a opção global está ligada
  const isHidden = (t) => t.tipo === 'npc' && state.opts.hideNpc;

  function findToken(id) { return state.tokens.find((t) => String(t.id) === String(id)); }

  function renderToken(t) {
    const m = state.map;
    let el = tokenEls.get(t.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'token';
      el.dataset.id = t.id;
      tokenEls.set(t.id, el);
      tokenLayer.appendChild(el);
    }
    const px = t.size * m.cell;
    const pos = gridToWorld(t.gx, t.gy);
    el.style.left = pos.x + 'px'; el.style.top = pos.y + 'px';
    el.style.width = px + 'px'; el.style.height = px + 'px';
    el.style.setProperty('--tcolor', t.color);
    el.style.setProperty('--bw', Math.max(3, px * 0.055) + 'px');
    el.style.setProperty('--fs', px * 0.42 + 'px');
    el.style.setProperty('--bs', Math.max(18, px * 0.28) + 'px');
    el.style.setProperty('--barh', Math.max(4, px * 0.07) + 'px');
    el.className = 'token st-' + t.status + (t.id === selectedId ? ' selected' : '') + (isMine(t.id) ? ' mine' : '');

    const slot = faceSlot(t);
    const src = slot >= 0 ? t.photos[slot] : '';
    const key = src + '|' + t.name.charAt(0);
    let html = '';
    if (el.dataset.face !== key || !el.firstChild) {
      el.dataset.face = key;
      el.innerHTML = '<div class="face"></div><div class="badge"></div><div class="bars"></div><div class="label"></div>';
      const face = el.firstChild;
      if (src) {
        const img = new Image();
        img.draggable = false; img.alt = '';
        img.onerror = () => { img.remove(); face.insertAdjacentHTML('beforeend', `<span class="initial">${escapeHtml((t.name || '?').charAt(0).toUpperCase())}</span>`); };
        img.src = src;
        face.appendChild(img);
      } else {
        face.innerHTML = `<span class="initial">${escapeHtml((t.name || '?').charAt(0).toUpperCase())}</span>`;
      }
    }
    el.querySelector('.badge').textContent = STATUS_GLYPH[t.status];
    const lab = el.querySelector('.label');
    lab.textContent = t.name;
    lab.style.fontSize = `calc(12px * var(--inv, 1))`;
    lab.style.padding = `calc(1px * var(--inv, 1)) calc(8px * var(--inv, 1))`;
    const bars = el.querySelector('.bars');
    let b = '';
    if (!isHidden(t) && t.hpMax > 0) b += `<div class="bar hp"><i style="width:${clamp((t.hp / t.hpMax) * 100, 0, 100)}%"></i></div>`;
    if (!isHidden(t) && t.eaMax > 0) b += `<div class="bar ea"><i style="width:${clamp((t.ea / t.eaMax) * 100, 0, 100)}%"></i></div>`;
    bars.innerHTML = b;
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderAllTokens() {
    const ids = new Set(state.tokens.map((t) => t.id));
    for (const [id, el] of tokenEls) if (!ids.has(id)) { el.remove(); tokenEls.delete(id); }
    state.tokens.forEach((t) => { renderToken(t); tokenLayer.appendChild(tokenEls.get(t.id)); });
    $('emptyHint').hidden = state.tokens.length > 0;
    // objetos e domínios dependem do tamanho da casa e da posição dos tokens: mantêm tudo em sincronia
    renderAllObjs();
    renderDomains();
    if (!$('mapPanel').hidden) refreshDomCenter();
  }

  function snapToken(t) {
    if (!state.map.snap) return;
    t.gx = Math.round(t.gx); t.gy = Math.round(t.gy);
  }

  function createToken(base = {}) {
    const c = screenToWorld(viewport.clientWidth / 2, viewport.clientHeight / 2);
    const g = worldToGrid(c.x, c.y);
    const t = normalizeToken(Object.assign({
      id: 't' + state.nextId++, name: 'Novo token',
      gx: Math.floor(g.gx), gy: Math.floor(g.gy),
      color: PALETTE[state.tokens.length % PALETTE.length],
    }, base), state.tokens.length);
    // evita empilhar exatamente no mesmo lugar
    let guard = 0;
    while (state.tokens.some((o) => o.gx === t.gx && o.gy === t.gy) && guard++ < 50) { t.gx += 1; if (guard % 6 === 0) { t.gx -= 6; t.gy += 1; } }
    state.tokens.push(t);
    renderAllTokens();
    save();
    return t;
  }

  /* ---------------------------------------------------------
     Interação: pan, zoom, arrastar tokens, régua
  --------------------------------------------------------- */
  const pointers = new Map();
  let mode = 'none'; // 'pan' | 'drag' | 'ruler' | 'pinch'
  let panStart = null, dragState = null, pinch = null, tapTok = null;

  viewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.panel') || e.target.closest('#rulerLabel')) return;
    pointers.set(e.pointerId, vpPoint(e));
    try { viewport.setPointerCapture(e.pointerId); } catch (_) {}

    if (pointers.size === 2) { // pinça
      cancelCurrent();
      const [p1, p2] = [...pointers.values()];
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      pinch = { d0: Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1, k0: state.view.k, w: screenToWorld(mid.x, mid.y) };
      mode = 'pinch';
      return;
    }
    if (pointers.size > 2) return;

    const p = vpPoint(e);
    const tokEl = e.target.closest('.token');
    tapTok = PLAYER && tokEl ? { id: tokEl.dataset.id, sx: p.x, sy: p.y } : null;

    if (rulerMode && (e.button === 0 || e.pointerType !== 'mouse')) {
      let w = screenToWorld(p.x, p.y);
      if (tokEl) {
        const t = findToken(tokEl.dataset.id);
        const pos = gridToWorld(t.gx, t.gy), half = (t.size * state.map.cell) / 2;
        w = { x: pos.x + half, y: pos.y + half };
      } else if (state.map.snap) {
        w = snapPointToCellCenter(w);
      }
      ruler = { a: w, b: w };
      mode = 'ruler'; drawFx();
      return;
    }

    if (tokEl && e.button === 0 && (!PLAYER || isMine(tokEl.dataset.id))) {
      const t = findToken(tokEl.dataset.id);
      if (!t) return;
      selectToken(t.id);
      dragState = { kind: 'token', id: t.id, sx: p.x, sy: p.y, gx0: t.gx, gy0: t.gy, moved: false, el: tokEl };
      mode = 'drag';
      return;
    }

    // etiqueta ✥ de um domínio livre (sem token): arrastar move o círculo
    const handleEl = e.target.closest('.dom.free .dlabel');
    if (!PLAYER && handleEl && e.button === 0) {
      const dom = state.domains.find((x) => String(x.id) === handleEl.parentElement.dataset.id);
      if (dom) {
        dragState = { kind: 'dom', id: dom.id, sx: p.x, sy: p.y, gx0: dom.gx, gy0: dom.gy, moved: false, el: handleEl.parentElement };
        mode = 'drag';
        return;
      }
    }

    // objeto (não travado)
    const objEl = e.target.closest('.obj');
    if (!PLAYER && objEl && e.button === 0) {
      const o = findObj(objEl.dataset.id);
      if (o && !o.locked) {
        selectObj(o.id, false);
        dragState = { kind: 'obj', id: o.id, sx: p.x, sy: p.y, gx0: o.gx, gy0: o.gy, moved: false, el: objEl };
        mode = 'drag';
        return;
      }
    }

    if (e.button === 0 || e.button === 1 || e.button === 2 || e.pointerType !== 'mouse') {
      if (!tokEl) { selectToken(null); selectObj(null); }
      panStart = { sx: p.x, sy: p.y, vx: state.view.x, vy: state.view.y };
      mode = 'pan';
      viewport.classList.add('panning');
    }
  });

  function snapPointToCellCenter(w) {
    const m = state.map;
    const gx = Math.floor((w.x - m.offX) / m.cell), gy = Math.floor((w.y - m.offY) / m.cell);
    return { x: m.offX + (gx + 0.5) * m.cell, y: m.offY + (gy + 0.5) * m.cell };
  }

  viewport.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const p = vpPoint(e);
    pointers.set(e.pointerId, p);

    if (mode === 'pinch' && pointers.size >= 2 && pinch) {
      const [p1, p2] = [...pointers.values()];
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1;
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const k = clamp(pinch.k0 * (d / pinch.d0), 0.05, 6);
      state.view.k = k;
      state.view.x = mid.x - pinch.w.x * k;
      state.view.y = mid.y - pinch.w.y * k;
      applyView();
      return;
    }
    if (pointers.size > 1) return;

    if (mode === 'drag' && dragState) {
      const dx = p.x - dragState.sx, dy = p.y - dragState.sy;
      if (!dragState.moved && Math.hypot(dx, dy) < 5) return;
      if (!dragState.moved) { dragState.moved = true; dragState.el.classList.add('dragging'); }
      const ngx = dragState.gx0 + dx / state.view.k / state.map.cell;
      const ngy = dragState.gy0 + dy / state.view.k / state.map.cell;
      if (dragState.kind === 'token') {
        const t = findToken(dragState.id);
        t.gx = ngx; t.gy = ngy;
        const pos = gridToWorld(t.gx, t.gy);
        dragState.el.style.left = pos.x + 'px'; dragState.el.style.top = pos.y + 'px';
        renderDomains(); // domínios presos ao token acompanham
      } else if (dragState.kind === 'obj') {
        const o = findObj(dragState.id);
        o.gx = ngx; o.gy = ngy;
        const pos = gridToWorld(o.gx, o.gy);
        dragState.el.style.left = pos.x + 'px'; dragState.el.style.top = pos.y + 'px';
      } else if (dragState.kind === 'dom') {
        const dom = state.domains.find((x) => x.id === dragState.id);
        dom.gx = ngx; dom.gy = ngy;
        renderDomains();
      }
    } else if (mode === 'pan' && panStart) {
      state.view.x = panStart.vx + (p.x - panStart.sx);
      state.view.y = panStart.vy + (p.y - panStart.sy);
      applyView();
    } else if (mode === 'ruler' && ruler) {
      let w = screenToWorld(p.x, p.y);
      if (state.map.snap) w = snapPointToCellCenter(w);
      ruler.b = w; drawFx();
    }
  });

  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    try { viewport.releasePointerCapture(e.pointerId); } catch (_) {}

    if (mode === 'drag' && dragState) {
      const ds = dragState;
      ds.el.classList.remove('dragging');
      if (ds.kind === 'token') {
        const t = findToken(ds.id);
        if (ds.moved && t) {
          snapToken(t);
          if (PLAYER) { // jogador online: o admin (anfitrião) confere e aplica o movimento
            renderToken(t); renderDomains();
            netSendPlayer({ t: 'move', id: t.id, gx: t.gx, gy: t.gy });
          } else {
            // traz para a frente
            state.tokens = state.tokens.filter((o) => o !== t).concat(t);
            renderAllTokens(); save();
          }
        } else if (t && e.type === 'pointerup') {
          if (PLAYER) openTokenForPlayer(t.id); else openModal(t.id);
        }
      } else if (ds.kind === 'obj') {
        const o = findObj(ds.id);
        if (o && ds.moved) {
          snapObj(o); renderObj(o); save();
          if (!$('objPanel').hidden) fillObjPanel();
        } else if (o && e.type === 'pointerup') {
          selectObj(o.id, true);
        }
      } else if (ds.kind === 'dom') {
        const dom = state.domains.find((x) => x.id === ds.id);
        if (dom && ds.moved) {
          if (state.map.snap) { dom.gx = Math.round(dom.gx * 2) / 2; dom.gy = Math.round(dom.gy * 2) / 2; }
          renderDomains(); save();
        }
      }
      dragState = null;
      if (pendingSnap) { const s = pendingSnap; pendingSnap = null; applyRemote(s); }
    }
    if (PLAYER && mode === 'pan' && tapTok && e.type === 'pointerup') {
      const q = vpPoint(e);
      if (Math.hypot(q.x - tapTok.sx, q.y - tapTok.sy) < 6) openTokenForPlayer(tapTok.id);
    }
    tapTok = null;
    if (mode === 'pan') { viewport.classList.remove('panning'); panStart = null; }
    if (mode === 'pinch') { if (pointers.size < 2) { pinch = null; mode = 'none'; } }
    else mode = 'none';
  }
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);

  function cancelCurrent() {
    if (dragState) {
      const k = dragState.kind;
      const it = k === 'token' ? findToken(dragState.id) : k === 'obj' ? findObj(dragState.id) : state.domains.find((x) => x.id === dragState.id);
      if (it) { it.gx = dragState.gx0; it.gy = dragState.gy0; }
      if (k === 'token' && it) renderToken(it); else if (k === 'obj' && it) renderObj(it); else renderDomains();
      dragState.el.classList.remove('dragging'); dragState = null;
    }
    panStart = null; viewport.classList.remove('panning');
  }

  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = vpPoint(e);
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
    zoomAt(factor, p.x, p.y);
  }, { passive: false });
  viewport.addEventListener('contextmenu', (e) => e.preventDefault());

  function selectToken(id) {
    selectedId = id;
    for (const t of state.tokens) { const el = tokenEls.get(t.id); if (el) el.classList.toggle('selected', t.id === id); }
  }

  function setRulerMode(on) {
    rulerMode = on;
    $('btnRuler').classList.toggle('on', on);
    viewport.classList.toggle('ruler', on);
    if (!on) { ruler = null; drawFx(); }
  }

  /* ---------------------------------------------------------
     Imagens: upload com compressão
  --------------------------------------------------------- */
  function fileToDataURL(file, maxDim, mime, quality) {
    return new Promise((resolve, reject) => {
      if (file.type === 'image/svg+xml' && file.size < 400 * 1024) {
        const r = new FileReader();
        r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * s));
        c.height = Math.max(1, Math.round(img.naturalHeight * s));
        const ctx = c.getContext('2d');
        if (mime === 'image/jpeg') { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL(mime, quality));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagem inválida')); };
      img.src = url;
    });
  }

  /* ---------------------------------------------------------
     Mapa: painel
  --------------------------------------------------------- */
  function setMapSource(src) {
    const m = state.map;
    if (!src) {
      m.src = ''; m.natW = 0; m.natH = 0;
      mapImg.removeAttribute('src');
      applyMapLayout(); renderAllTokens(); fitView(); save();
      return;
    }
    const probe = new Image();
    probe.onload = () => {
      m.src = src; m.natW = probe.naturalWidth || 1400; m.natH = probe.naturalHeight || 1000;
      mapImg.src = src;
      applyMapLayout(); renderAllTokens(); fitView(); save(); syncMapPanel();
    };
    probe.onerror = () => toast('Não consegui carregar a imagem: ' + (src.length > 60 ? src.slice(0, 57) + '…' : src), 5000);
    probe.src = src;
  }

  function syncMapPanel() {
    const m = state.map;
    $('mapSrc').value = m.src.startsWith('data:') ? '' : m.src;
    $('mapSrc').placeholder = m.src.startsWith('data:') ? '(imagem enviada do computador)' : 'img/mapas/meu-mapa.png';
    $('cellSize').value = m.cell; $('metersPerCell').value = m.mpc;
    $('offX').value = m.offX; $('offY').value = m.offY;
    $('cols').value = m.cols; $('rows').value = m.rows;
    $('gridColor').value = m.gridColor; $('gridOpacity').value = m.gridOpacity;
    $('snap').checked = m.snap;
    $('btnGrid').classList.toggle('on', m.gridOn);
    const noImg = !(m.src && m.natW > 0);
    $('cols').disabled = !noImg; $('rows').disabled = !noImg;
    syncDomPanel();
  }

  function bindMapPanel() {
    const M = () => state.map;
    const upd = () => { applyMapLayout(); renderAllTokens(); drawGrid(); drawFx(); save(); };
    $('cellSize').addEventListener('input', (e) => { M().cell = clamp(num(e.target.value, 70), 16, 400); upd(); });
    $('metersPerCell').addEventListener('input', (e) => { M().mpc = clamp(num(e.target.value, 1.5), 0.1, 100); updDomMeters(); save(); });
    $('offX').addEventListener('input', (e) => { M().offX = num(e.target.value); upd(); });
    $('offY').addEventListener('input', (e) => { M().offY = num(e.target.value); upd(); });
    $('cols').addEventListener('input', (e) => { M().cols = clamp(Math.round(num(e.target.value, 30)), 4, 200); upd(); });
    $('rows').addEventListener('input', (e) => { M().rows = clamp(Math.round(num(e.target.value, 20)), 4, 200); upd(); });
    $('gridColor').addEventListener('input', (e) => { M().gridColor = e.target.value; drawGrid(); save(); });
    $('gridOpacity').addEventListener('input', (e) => { M().gridOpacity = num(e.target.value, .25); drawGrid(); save(); });
    $('snap').addEventListener('change', (e) => { M().snap = e.target.checked; save(); });
    $('btnMapApply').addEventListener('click', () => { const v = $('mapSrc').value.trim(); if (v) setMapSource(v); else toast('Digite o caminho da imagem (ex.: img/mapas/coliseu.png).'); });
    $('mapSrc').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnMapApply').click(); });
    $('btnMapClear').addEventListener('click', () => setMapSource(''));
    $('mapFile').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      try {
        const data = await fileToDataURL(f, 2600, 'image/jpeg', 0.86);
        setMapSource(data);
      } catch (err) { toast('Não foi possível ler essa imagem.'); }
    });
    $('libMaps').addEventListener('change', (e) => {
      const i = e.target.value; e.target.value = '';
      if (i === '') return;
      const item = library.mapas[+i];
      if (!item) return;
      if (item.cell) M().cell = clamp(num(item.cell, 70), 16, 400);
      if (item.metrosPorQuadrado) M().mpc = num(item.metrosPorQuadrado, 1.5);
      M().offX = num(item.offX, 0); M().offY = num(item.offY, 0);
      setMapSource(item.src); syncMapPanel();
    });
  }

  /* ---------------------------------------------------------
     Biblioteca (data/biblioteca.json)
  --------------------------------------------------------- */
  let library = { mapas: [], personagens: [], objetos: [] };
  async function loadLibrary() {
    try {
      const r = await fetch('data/biblioteca.json', { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      library.mapas = Array.isArray(j.mapas) ? j.mapas : [];
      library.personagens = Array.isArray(j.personagens) ? j.personagens : [];
      library.objetos = Array.isArray(j.objetos) ? j.objetos : [];
    } catch (e) { /* sem biblioteca: tudo bem (ex.: abrindo via file://) */ }
    library.mapas.forEach((mp, i) => $('libMaps').add(new Option(mp.nome || mp.src, i)));
    library.objetos.forEach((ob, i) => $('libObjs').add(new Option(ob.nome || ob.src, i)));
    // personagens agrupados (campo "grupo" no JSON); sem grupo ficam soltos no menu
    const sel = $('libChars'), groups = new Map();
    library.personagens.forEach((p, i) => {
      const g = p.grupo || '';
      let parent = sel;
      if (g) {
        if (!groups.has(g)) { const og = document.createElement('optgroup'); og.label = g; sel.appendChild(og); groups.set(g, og); }
        parent = groups.get(g);
      }
      parent.appendChild(new Option(p.nome || 'Personagem', i));
    });
  }

  // testa se uma imagem existe (evita fotos quebradas quando o arquivo ainda não foi enviado)
  function probeImage(src) {
    // tenta o caminho informado e, se falhar, as outras extensões comuns (png, jpg, jpeg, webp)
    const m = /^(.*)\.(png|jpe?g|webp)$/i.exec(src || '');
    const candidates = m ? [src, ...['png', 'jpg', 'jpeg', 'webp'].map((x) => `${m[1]}.${x}`).filter((c) => c !== src)] : [src];
    const tryOne = (c) => new Promise((resolve) => {
      if (!c) return resolve('');
      const im = new Image();
      im.onload = () => resolve(c);
      im.onerror = () => resolve('');
      im.src = c;
    });
    return candidates.reduce((p, c) => p.then((found) => found || tryOne(c)), Promise.resolve(''));
  }

  /* ---------------------------------------------------------
     Modal do personagem
  --------------------------------------------------------- */
  let curId = null, curSlot = 0, modalReveal = false, modalOpenedAt = 0;
  const modal = $('modal');

  function openModal(id) {
    const t = findToken(id); if (!t) return;
    curId = id;
    curSlot = statusSlot(t);
    modalReveal = false; // dados de NPC sempre abrem ocultos
    modalOpenedAt = performance.now();
    modal.hidden = false;
    renderModal();
  }
  function closeModal() { modal.hidden = true; curId = null; modalReveal = false; }

  function renderModal(onlyGallery = false) {
    const t = findToken(curId); if (!t) return;
    const src = t.photos[curSlot];
    const big = $('mBigImg');
    if (src) { big.hidden = false; big.src = src; $('mBigEmpty').hidden = true; }
    else { big.hidden = true; big.removeAttribute('src'); $('mBigEmpty').hidden = false; }
    big.onerror = () => { big.hidden = true; $('mBigEmpty').hidden = false; $('mBigEmpty').textContent = 'Imagem não encontrada'; };
    big.onload = () => { big.hidden = false; $('mBigEmpty').hidden = true; };
    $('mBigEmpty').textContent = 'Sem foto';
    const prev = document.querySelector('.m-preview');
    prev.className = 'm-preview st-' + t.status;
    $('mSlotBadge').textContent = `${curSlot + 1}/${NSLOTS} · ${SLOT_NAMES[curSlot]}`;
    $('mSlotName').textContent = `Foto ${curSlot + 1} — ${SLOT_NAMES[curSlot]}`;
    const isData = (src || '').startsWith('data:');
    $('mSlotSrc').value = isData ? '' : (src || '');
    $('mSlotSrc').placeholder = isData ? '(imagem enviada do computador)' : 'caminho (img/personagens/nome.png) ou URL';

    const onMap = faceSlot(t);
    const th = $('mThumbs'); th.innerHTML = '';
    for (let i = 0; i < NSLOTS; i++) {
      const b = document.createElement('button');
      b.className = 'thumb' + (i === curSlot ? ' active' : '') + (i === onMap ? ' isface' : '');
      b.title = SLOT_NAMES[i];
      b.innerHTML = t.photos[i] ? `<img src="${escapeHtml(t.photos[i])}" alt="" draggable="false">` : '<span class="empty">＋</span>';
      b.innerHTML += `<span class="cap">${SLOT_SHORT[i]}</span>`;
      const im = b.querySelector('img'); if (im) im.onerror = () => { im.remove(); };
      b.addEventListener('click', () => { curSlot = i; renderModal(true); });
      th.appendChild(b);
    }
    document.querySelectorAll('#mStatus .st').forEach((b) => b.classList.toggle('active', b.dataset.status === t.status));
    $('mFace').value = t.faceMode === 'auto' ? 'auto' : String(t.photoIndex);
    if (onlyGallery) return;
    $('mName').value = t.name;
    $('mHp').value = t.hp; $('mHpMax').value = t.hpMax;
    $('mEa').value = t.ea; $('mEaMax').value = t.eaMax;
    $('mSize').value = String(t.size);
    $('mColor').value = t.color;
    $('mNotes').value = t.notes;
    $('mTipo').value = t.tipo;
    applyPrivacy(t);
  }

  // mostra/esconde PV, EA e anotações no modal conforme o tipo do token e a opção global
  function applyPrivacy(t) {
    const npcMode = t.tipo === 'npc' && state.opts.hideNpc;
    const hide = npcMode && !modalReveal;
    $('mPrivacy').hidden = !npcMode;
    $('mStatsBox').hidden = hide;
    $('mNotesBox').hidden = hide;
    $('mPrivacyText').textContent = hide ? '🔒 PV, EA e anotações ocultos para a mesa.' : '🔓 Dados do mestre visíveis (some ao fechar a ficha).';
    $('mReveal').textContent = hide ? '👁 Mostrar (mestre)' : '🙈 Ocultar';
  }

  function touch(t) { renderToken(t); save(); }

  function bindModal() {
    const T = () => findToken(curId);
    // o toque que abre a ficha gera um "clique fantasma" no celular, que cairia num botão da ficha recém-aberta: ignora cliques logo após abrir
    modal.addEventListener('click', (e) => { if (performance.now() - modalOpenedAt < 450) { e.stopPropagation(); e.preventDefault(); } }, true);
    $('mClose').addEventListener('click', closeModal);
    $('mDone').addEventListener('click', closeModal);
    modal.addEventListener('pointerdown', (e) => { if (e.target === modal) closeModal(); });
    $('mPrev').addEventListener('click', () => { curSlot = (curSlot + NSLOTS - 1) % NSLOTS; renderModal(true); });
    $('mNext').addEventListener('click', () => { curSlot = (curSlot + 1) % NSLOTS; renderModal(true); });
    // (ignora o "clique fantasma" que o celular dispara logo após abrir a ficha com o toque no token)
    $('mBigImg').addEventListener('click', () => { const t = T(); if (t && t.photos[curSlot] && performance.now() - modalOpenedAt > 500) openViewer(t.id, curSlot); });
    $('mFull').addEventListener('click', () => {
      const t = T(); if (!t) return;
      if (!t.photos[curSlot]) { toast('Essa posição ainda não tem foto.'); return; }
      openViewer(t.id, curSlot);
    });

    $('mName').addEventListener('input', (e) => { const t = T(); if (!t) return; t.name = e.target.value || 'Sem nome'; touch(t); });
    $('mHp').addEventListener('input', (e) => { const t = T(); if (!t) return; t.hp = num(e.target.value); touch(t); });
    $('mHpMax').addEventListener('input', (e) => { const t = T(); if (!t) return; t.hpMax = Math.max(0, num(e.target.value)); touch(t); });
    $('mEa').addEventListener('input', (e) => { const t = T(); if (!t) return; t.ea = num(e.target.value); touch(t); });
    $('mEaMax').addEventListener('input', (e) => { const t = T(); if (!t) return; t.eaMax = Math.max(0, num(e.target.value)); touch(t); });
    $('mSize').addEventListener('change', (e) => { const t = T(); if (!t) return; t.size = +e.target.value; touch(t); });
    $('mColor').addEventListener('input', (e) => { const t = T(); if (!t) return; t.color = e.target.value; touch(t); });
    $('mNotes').addEventListener('input', (e) => { const t = T(); if (!t) return; t.notes = e.target.value; save(); });
    $('mTipo').addEventListener('change', (e) => {
      const t = T(); if (!t) return;
      t.tipo = e.target.value === 'npc' ? 'npc' : 'jogador';
      modalReveal = false; touch(t); applyPrivacy(t);
    });
    $('mReveal').addEventListener('click', () => { const t = T(); if (!t) return; modalReveal = !modalReveal; applyPrivacy(t); });

    $('mStatus').addEventListener('click', (e) => {
      const b = e.target.closest('.st'); const t = T(); if (!b || !t) return;
      t.status = b.dataset.status;
      curSlot = statusSlot(t); // a foto grande acompanha o estado
      touch(t); renderModal(true);
    });

    const setSlot = (value) => {
      const t = T(); if (!t) return;
      t.photos[curSlot] = value;
      if (value && !t.photos[t.photoIndex]) t.photoIndex = curSlot;
      touch(t); renderModal(true);
    };
    $('mSlotSrc').addEventListener('change', (e) => setSlot(e.target.value.trim()));
    $('mSlotSrc').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    $('mSlotClear').addEventListener('click', () => setSlot(''));
    $('mSlotFile').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try { setSlot(await fileToDataURL(f, curSlot === 0 ? 420 : 1400, 'image/webp', 0.88)); }
      catch (err) { toast('Não foi possível ler essa imagem.'); }
    });
    $('mUseOnMap').addEventListener('click', () => {
      const t = T(); if (!t) return;
      if (!t.photos[curSlot]) { toast('Essa posição ainda não tem foto.'); return; }
      t.photoIndex = curSlot; t.faceMode = 'fixed';
      touch(t); renderModal(true);
      toast(`Token do mapa: ${SLOT_SHORT[curSlot]}.`);
    });
    // escolha direta da foto que aparece no token do mapa (ou automática, que acompanha o estado)
    $('mFace').addEventListener('change', (e) => {
      const t = T(); if (!t) return;
      if (e.target.value === 'auto') { t.faceMode = 'auto'; toast('Token do mapa: segue o estado (Bem = avatar, Machucado, Morto = caído).', 4500); }
      else {
        const i = +e.target.value;
        t.faceMode = 'fixed'; t.photoIndex = i;
        if (!t.photos[i]) toast(`A foto "${SLOT_SHORT[i]}" ainda não existe; o token usa a mais próxima.`, 4500);
      }
      touch(t); renderModal(true);
    });

    $('mDuplicate').addEventListener('click', () => {
      const t = T(); if (!t) return;
      const c = createToken(Object.assign({}, JSON.parse(JSON.stringify(t)), { id: 't' + state.nextId++, name: t.name + ' (cópia)', gx: t.gx + t.size, gy: t.gy }));
      openModal(c.id);
    });
    $('mDelete').addEventListener('click', () => {
      const t = T(); if (!t) return;
      if (!confirm(`Remover "${t.name}" do mapa?`)) return;
      removeToken(t.id); closeModal();
    });
  }

  // lista de fotos da biblioteca → 4 posições. Formato antigo (até 3: normal, ação, caído) é convertido.
  function fotos4(l) {
    if (l.length >= 4) return l.slice(0, 4);
    return [l[0] || '', l[0] || '', '', l[2] || ''];
  }

  /* ---------------------------------------------------------
     Visualizador em tela cheia (para mostrar a imagem grande à mesa)
  --------------------------------------------------------- */
  let viewerId = null, viewerSlot = 1, remoteViewerOpen = false;
  function openViewer(id, slot) {
    const t = findToken(id); if (!t || !t.photos[slot]) return;
    viewerId = id; viewerSlot = slot;
    renderViewer();
    $('viewer').hidden = false;
  }
  function closeViewer() {
    const was = !$('viewer').hidden;
    $('viewer').hidden = true; viewerId = null; remoteViewerOpen = false;
    if (!PLAYER && was) tcast({ t: 'viewer', open: false });
  }
  function renderViewer() {
    const t = findToken(viewerId); if (!t) { closeViewer(); return; }
    const v = $('viewer');
    v.className = 'viewer st-' + t.status;
    $('vImg').src = t.photos[viewerSlot];
    $('vName').textContent = t.name;
    $('vSlot').textContent = SLOT_NAMES[viewerSlot];
    const have = t.photos.filter(Boolean).length;
    $('vPrev').hidden = $('vNext').hidden = have < 2;
    if (!PLAYER && tx.viewer) tcast({ t: 'viewer', open: true, name: t.name, src: t.photos[viewerSlot], slot: SLOT_NAMES[viewerSlot], status: t.status });
  }
  function stepViewer(dir) {
    const t = findToken(viewerId); if (!t) return;
    for (let k = 1; k <= NSLOTS; k++) {
      const i = (viewerSlot + dir * k + NSLOTS * 2) % NSLOTS;
      if (t.photos[i]) { viewerSlot = i; renderViewer(); return; }
    }
  }
  function bindViewer() {
    $('vClose').addEventListener('click', closeViewer);
    $('vPrev').addEventListener('click', (e) => { e.stopPropagation(); stepViewer(-1); });
    $('vNext').addEventListener('click', (e) => { e.stopPropagation(); stepViewer(+1); });
    $('viewer').addEventListener('click', (e) => { if (e.target.id === 'viewer' || e.target.id === 'vFig') closeViewer(); });
    $('vImg').addEventListener('error', () => { toast('Não consegui carregar essa imagem.'); closeViewer(); });
  }

  function removeToken(id, undoable = true) {
    const t = findToken(id);
    if (t && undoable) pushUndo(`remover "${t.name}"`);
    if (t) { // domínios presos a esse token ficam parados onde estavam
      for (const d of state.domains) if (String(d.tokenId) === String(id)) { d.gx = t.gx + t.size / 2; d.gy = t.gy + t.size / 2; d.tokenId = null; }
    }
    state.tokens = state.tokens.filter((t) => String(t.id) !== String(id));
    if (selectedId === id) selectedId = null;
    renderAllTokens(); save(); refreshDomList();
    if (t && undoable) toast(`"${t.name}" removido.`, 7000, { label: 'Desfazer', fn: undo });
  }

  /* ---------------------------------------------------------
     Objetos (props no mapa: imagens, retângulos, círculos)
  --------------------------------------------------------- */
  const objEls = new Map();
  let selectedObjId = null;
  const findObj = (id) => state.objects.find((o) => String(o.id) === String(id));
  const fmtN = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });

  function renderObj(o) {
    let el = objEls.get(o.id);
    if (!el) {
      el = document.createElement('div');
      el.dataset.id = o.id;
      objEls.set(o.id, el);
      objLayer.appendChild(el);
    }
    const c = state.map.cell;
    const pos = gridToWorld(o.gx, o.gy);
    el.style.left = pos.x + 'px'; el.style.top = pos.y + 'px';
    el.style.width = o.w * c + 'px'; el.style.height = o.h * c + 'px';
    el.style.transform = `rotate(${o.rot}deg)`;
    el.style.opacity = o.op;
    el.title = o.name;
    el.className = 'obj k-' + o.kind + (o.locked ? ' locked' : '') + (o.id === selectedObjId ? ' selected' : '') + (el.dataset.broken ? ' broken' : '');
    const key = o.kind + '|' + o.src;
    if (el.dataset.key !== key) {
      el.dataset.key = key; delete el.dataset.broken; el.textContent = '';
      if (o.kind === 'img') {
        const img = new Image();
        img.draggable = false; img.alt = '';
        img.onerror = () => { img.remove(); el.dataset.broken = '1'; el.classList.add('broken'); el.textContent = '?'; };
        img.src = o.src;
        el.appendChild(img);
      }
    }
    el.style.background = o.kind === 'img' ? '' : o.color;
  }

  function renderAllObjs() {
    const ids = new Set(state.objects.map((o) => o.id));
    for (const [id, el] of objEls) if (!ids.has(id)) { el.remove(); objEls.delete(id); }
    state.objects.forEach((o) => { renderObj(o); objLayer.appendChild(objEls.get(o.id)); }); // a ordem do array é a ordem de empilhamento
  }

  // encaixa pela caixa visível (considera 90°/270°), para o objeto alinhar com as linhas da grade
  function snapObj(o) {
    if (!state.map.snap) return;
    const r = ((o.rot % 180) + 180) % 180;
    const vert = Math.abs(r - 90) < 1;
    const sw = vert ? o.h : o.w, sh = vert ? o.w : o.h;
    const cx = o.gx + o.w / 2, cy = o.gy + o.h / 2;
    const left = Math.round(cx - sw / 2), top = Math.round(cy - sh / 2);
    o.gx = left + sw / 2 - o.w / 2; o.gy = top + sh / 2 - o.h / 2;
  }

  function selectObj(id, openPanel = false) {
    selectedObjId = id;
    for (const o of state.objects) { const el = objEls.get(o.id); if (el) el.classList.toggle('selected', o.id === id); }
    if (!id) { $('objPanel').hidden = true; refreshObjList(); return; }
    if (openPanel) {
      if (window.innerWidth <= 760) togglePanel('mapPanel', false);
      $('dicePanel').hidden = true; $('btnDice').classList.remove('on');
      $('objPanel').hidden = false; fillObjPanel();
    }
    refreshObjList();
  }

  function fillObjPanel() {
    const o = findObj(selectedObjId); if (!o) return;
    $('oName').value = o.name;
    $('oW').value = o.w; $('oH').value = o.h;
    $('oRot').value = Math.round(o.rot); $('oRotVal').textContent = Math.round(o.rot) + '°';
    $('oColor').value = o.color; $('oColorRow').hidden = o.kind === 'img';
    $('oOp').value = o.op; $('oLock').checked = o.locked;
  }

  function refreshObjList() {
    const ul = $('objList'); ul.innerHTML = '';
    if (!state.objects.length) { ul.innerHTML = '<li class="empty">Nenhum objeto no mapa.</li>'; return; }
    state.objects.forEach((o) => {
      const li = document.createElement('li');
      if (o.id === selectedObjId) li.className = 'sel';
      const b = document.createElement('button');
      b.className = 'nm'; b.title = 'Selecionar e centralizar';
      b.textContent = `${o.locked ? '🔒 ' : ''}${o.name} · ${fmtN(o.w)}×${fmtN(o.h)}`;
      b.addEventListener('click', () => { selectObj(o.id, true); centerOnGrid(o.gx + o.w / 2, o.gy + o.h / 2); });
      li.appendChild(b);
      ul.appendChild(li);
    });
  }

  function centerOnGrid(gx, gy) {
    const p = gridToWorld(gx, gy), v = state.view;
    v.x = viewport.clientWidth / 2 - p.x * v.k; v.y = viewport.clientHeight / 2 - p.y * v.k;
    applyView();
  }

  function imageAspect(src) {
    return new Promise((resolve) => {
      const im = new Image();
      im.onload = () => resolve({ ok: true, w: im.naturalWidth || 1, h: im.naturalHeight || 1 });
      im.onerror = () => resolve({ ok: false, w: 1, h: 1 });
      im.src = src;
    });
  }

  function addObject(base) {
    const c = screenToWorld(viewport.clientWidth / 2, viewport.clientHeight / 2);
    const g = worldToGrid(c.x, c.y);
    const o = normalizeObj(Object.assign({ id: 'o' + state.nextId++, name: 'Objeto' }, base));
    o.gx = g.gx - o.w / 2; o.gy = g.gy - o.h / 2;
    if (state.map.snap) snapObj(o); else { o.gx = Math.round(o.gx * 2) / 2; o.gy = Math.round(o.gy * 2) / 2; }
    for (let g = 0; g < 30 && state.objects.some((x) => Math.abs(x.gx - o.gx) < 0.01 && Math.abs(x.gy - o.gy) < 0.01); g++) { o.gx += 1; o.gy += 1; } // não nasce exatamente em cima de outro
    state.objects.push(o);
    renderAllObjs(); save();
    selectObj(o.id, true);
    return o;
  }

  // imagem com proporção natural: o lado maior ocupa `maxCasas` casas
  async function addImageObject(src, name, w, h) {
    // sempre confere se a imagem existe: caminho errado avisa em vez de criar um quadrado com "?"
    const a = await imageAspect(src);
    if (!a.ok) { toast('Não encontrei a imagem do objeto: ' + (src.length > 50 ? src.slice(0, 47) + '…' : src) + ' (confira se o arquivo foi enviado ao repositório).', 6000); return null; }
    if (!w || !h) {
      const long = 2;
      if (a.w >= a.h) { w = long; h = Math.max(0.25, +(long * a.h / a.w).toFixed(2)); } else { h = long; w = Math.max(0.25, +(long * a.w / a.h).toFixed(2)); }
    }
    return addObject({ kind: 'img', src, name, w, h });
  }

  function bindObjects() {
    const O = () => findObj(selectedObjId);
    const upd = (o, full = false) => { renderObj(o); save(); if (full) refreshObjList(); };

    $('btnObjRect').addEventListener('click', () => addObject({ kind: 'rect', name: 'Parede', w: 3, h: 1, color: '#6b7280' }));
    $('btnObjCircle').addEventListener('click', () => addObject({ kind: 'circle', name: 'Círculo', w: 2, h: 2, color: '#8a5a2b' }));
    $('objFile').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        const data = await fileToDataURL(f, 900, 'image/webp', 0.88);
        await addImageObject(data, f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Imagem');
      } catch (err) { toast('Não foi possível ler essa imagem.'); }
    });
    const addByPath = async () => {
      const v = $('objSrc').value.trim();
      if (!v) { toast('Digite o caminho da imagem (ex.: img/objetos/caixa.png).'); return; }
      const nome = decodeURIComponent(v.split('/').pop().replace(/\.[^.]+$/, '')) || 'Objeto';
      if (await addImageObject(v, nome)) $('objSrc').value = '';
    };
    $('btnObjAdd').addEventListener('click', addByPath);
    $('objSrc').addEventListener('keydown', (e) => { if (e.key === 'Enter') addByPath(); });
    $('libObjs').addEventListener('change', async (e) => {
      const i = e.target.value; e.target.value = ''; if (i === '') return;
      const it = library.objetos[+i]; if (!it) return;
      await addImageObject(it.src, it.nome || 'Objeto', num(it.largura, 0) || 0, num(it.altura, 0) || 0);
    });

    $('oClose').addEventListener('click', () => selectObj(null));
    $('oName').addEventListener('input', (e) => { const o = O(); if (!o) return; o.name = e.target.value || 'Objeto'; upd(o, true); });
    $('oW').addEventListener('input', (e) => { const o = O(); if (!o) return; o.w = clamp(num(e.target.value, o.w), 0.25, 60); upd(o, true); });
    $('oH').addEventListener('input', (e) => { const o = O(); if (!o) return; o.h = clamp(num(e.target.value, o.h), 0.25, 60); upd(o, true); });
    const setRot = (o, deg) => { o.rot = ((deg % 360) + 360) % 360; $('oRot').value = Math.round(o.rot); $('oRotVal').textContent = Math.round(o.rot) + '°'; upd(o); };
    $('oRot').addEventListener('input', (e) => { const o = O(); if (!o) return; setRot(o, num(e.target.value)); });
    $('oRotL').addEventListener('click', () => { const o = O(); if (o) setRot(o, o.rot - 15); });
    $('oRotR').addEventListener('click', () => { const o = O(); if (o) setRot(o, o.rot + 15); });
    $('oRot90').addEventListener('click', () => { const o = O(); if (o) setRot(o, o.rot + 90); });
    $('oColor').addEventListener('input', (e) => { const o = O(); if (!o) return; o.color = e.target.value; upd(o); });
    $('oOp').addEventListener('input', (e) => { const o = O(); if (!o) return; o.op = clamp(num(e.target.value, 1), 0.1, 1); upd(o); });
    $('oLock').addEventListener('change', (e) => { const o = O(); if (!o) return; o.locked = e.target.checked; upd(o, true); });
    const move = (dir) => {
      const o = O(); if (!o) return;
      const i = state.objects.indexOf(o), j = clamp(i + dir, 0, state.objects.length - 1);
      if (i === j) return;
      state.objects.splice(i, 1); state.objects.splice(j, 0, o);
      renderAllObjs(); save();
    };
    $('oFront').addEventListener('click', () => move(+1));
    $('oBack').addEventListener('click', () => move(-1));
    $('oDup').addEventListener('click', () => {
      const o = O(); if (!o) return;
      const c = normalizeObj(Object.assign({}, JSON.parse(JSON.stringify(o)), { id: 'o' + state.nextId++, name: o.name + ' (cópia)', gx: o.gx + 1, gy: o.gy + 1, locked: false }));
      state.objects.push(c); renderAllObjs(); save(); selectObj(c.id, true);
    });
    $('oDel').addEventListener('click', () => { const o = O(); if (o && confirm(`Remover "${o.name}"?`)) removeObject(o.id); });
  }

  function removeObject(id) {
    state.objects = state.objects.filter((o) => String(o.id) !== String(id));
    if (selectedObjId === id) { selectedObjId = null; $('objPanel').hidden = true; }
    renderAllObjs(); save(); refreshObjList();
  }

  /* ---------------------------------------------------------
     Domínios: Expansão de Domínio (cena + áudio + círculo escuro)
     e Domínio Simples (anel que segue o token)
  --------------------------------------------------------- */
  const domEls = new Map();
  const spawnIds = new Set();
  let domAudio = null, audioTesting = false;
  let fxActive = false, fxTimers = [], fxOnSpawn = null;

  function domCenterOf(d) {
    if (d.tokenId) {
      const t = findToken(d.tokenId);
      if (t) return { gx: t.gx + t.size / 2, gy: t.gy + t.size / 2 };
    }
    return { gx: d.gx, gy: d.gy };
  }
  const domAttached = (d) => !!(d.tokenId && findToken(d.tokenId));

  function renderDomains() {
    domLayer.style.setProperty('--dop', String(state.dom.op));
    const ids = new Set(state.domains.map((d) => d.id));
    for (const [id, el] of domEls) if (!ids.has(id)) { el.remove(); domEls.delete(id); }
    const cell = state.map.cell;
    for (const d of state.domains) {
      let el = domEls.get(d.id);
      if (!el) {
        el = document.createElement('div');
        el.dataset.id = d.id;
        el.innerHTML = '<div class="pop"><div class="ring"></div><div class="shock"></div></div><div class="dlabel"></div>';
        if (spawnIds.has(d.id)) {
          spawnIds.delete(d.id);
          el.classList.add('spawn');
          el.querySelector('.pop').addEventListener('animationend', () => el.classList.remove('spawn'), { once: true });
          setTimeout(() => el.classList.remove('spawn'), 1600);
        }
        domEls.set(d.id, el);
        domLayer.appendChild(el);
      }
      const c = domCenterOf(d), pos = gridToWorld(c.gx, c.gy), R = d.r * cell;
      el.style.left = pos.x - R + 'px'; el.style.top = pos.y - R + 'px';
      el.style.width = el.style.height = R * 2 + 'px';
      const wasSpawn = el.classList.contains('spawn');
      const free = !domAttached(d);
      el.className = 'dom ' + d.kind + (free ? ' free' : '') + (wasSpawn ? ' spawn' : '');
      const lab = el.querySelector('.dlabel');
      lab.textContent = (free ? '✥ ' : '') + (d.kind === 'simples' ? 'Domínio Simples' : (d.name || (d.kind === 'aberto' ? 'Domínio Aberto' : 'Expansão de Domínio')));
      lab.title = free ? 'Arraste para mover o domínio' : '';
    }
    // Domínio Simples sempre por cima das Expansões; só mexe no DOM se a ordem mudou (não reinicia as animações)
    const ord = [...state.domains.filter((d) => d.kind === 'expansao'), ...state.domains.filter((d) => d.kind === 'aberto'), ...state.domains.filter((d) => d.kind === 'simples')];
    ord.forEach((d, i) => { const el = domEls.get(d.id); if (domLayer.children[i] !== el) domLayer.insertBefore(el, domLayer.children[i] || null); });
  }

  function refreshDomCenter() {
    const sel = $('domCenter'), keep = sel.value;
    sel.innerHTML = '<option value="">📍 Centro da tela</option>';
    state.tokens.forEach((t) => sel.add(new Option('● ' + t.name, t.id)));
    sel.value = state.tokens.some((t) => String(t.id) === keep) ? keep : '';
  }

  function refreshDomList() {
    const ul = $('domList'); ul.innerHTML = '';
    if (!state.domains.length) { ul.innerHTML = '<li class="empty">Nenhum domínio ativo.</li>'; return; }
    state.domains.forEach((d) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      const tk = domAttached(d) ? findToken(d.tokenId) : null;
      b.className = 'nm'; b.title = 'Centralizar na tela';
      b.textContent = (d.kind === 'simples' ? '◌ Simples' : d.kind === 'aberto' ? '◍ Aberto' : '● Expansão') + (tk ? ' · ' + tk.name : '');
      b.addEventListener('click', () => { const c = domCenterOf(d); centerOnGrid(c.gx, c.gy); });
      const r = document.createElement('input');
      r.type = 'number'; r.min = '0.5'; r.max = '60'; r.step = '0.5'; r.value = d.r; r.title = 'Raio em casas';
      r.addEventListener('input', () => { d.r = clamp(num(r.value, d.r), 0.5, 60); renderDomains(); save(); });
      const x = document.createElement('button');
      x.className = 'x'; x.textContent = '✕'; x.title = 'Encerrar este domínio';
      x.addEventListener('click', () => removeDomain(d.id));
      li.append(b, r, x);
      ul.appendChild(li);
    });
  }

  function removeDomain(id) {
    state.domains = state.domains.filter((d) => d.id !== id);
    renderDomains(); save(); refreshDomList();
  }

  // posição escolhida no menu: token (preso) ou centro da tela
  function pickDomCenter() {
    const tid = $('domCenter').value, t = tid && findToken(tid);
    if (t) return { gx: t.gx + t.size / 2, gy: t.gy + t.size / 2, tokenId: t.id };
    const c = screenToWorld(viewport.clientWidth / 2, viewport.clientHeight / 2), g = worldToGrid(c.x, c.y);
    return { gx: Math.round(g.gx * 2) / 2, gy: Math.round(g.gy * 2) / 2, tokenId: null };
  }

  function addDomain(kind, c, animate = true) {
    const cfg = state.dom;
    const d = normalizeDomain({
      id: 'd' + state.nextId++, kind, gx: c.gx, gy: c.gy,
      r: kind === 'simples' ? cfg.rs : kind === 'aberto' ? cfg.ra : cfg.r,
      tokenId: kind === 'simples' ? c.tokenId : null, // só o Domínio Simples segue o token
      name: kind !== 'simples' ? cfg.name : '',
    });
    state.domains.push(d);
    if (animate) spawnIds.add(d.id);
    renderDomains(); save(); refreshDomList();
    return d;
  }

  /* ----- áudio ----- */
  function stopDomAudio() {
    if (domAudio) { try { domAudio.pause(); } catch (_) {} domAudio = null; }
    audioTesting = false;
    $('btnDomAudioTest').textContent = '🔊 Testar áudio';
  }
  function playDomAudio(force = false) {
    stopDomAudio();
    const src = (state.dom.audio || '').trim();
    if (!src) return false;
    if (!force && !PLAYER && playersAlive()) { toast('🔊 O áudio toca na janela dos jogadores.', 2500); return true; }
    const a = new Audio(src);
    a.volume = clamp(state.dom.vol, 0, 1);
    a.addEventListener('ended', () => { if (domAudio === a) stopDomAudio(); });
    domAudio = a;
    a.play().catch(() => {
      if (domAudio === a) stopDomAudio();
      toast('Não consegui tocar o áudio. Use um arquivo .mp3, .ogg ou .wav (caminho do repositório ou link direto para o arquivo).', 6500);
    });
    return true;
  }

  /* ----- cena em tela cheia ----- */
  function runDomainFx(onSpawn, kind = 'expansao') {
    const fx = $('domFx'), dur = state.dom.dur;
    fx.classList.toggle('open', kind === 'aberto');
    $('domFxTitle').textContent = kind === 'aberto' ? 'DOMÍNIO ABERTO' : 'EXPANSÃO DE DOMÍNIO';
    fxActive = true; fxOnSpawn = onSpawn;
    ['mapPanel', 'objPanel'].forEach((p) => { $(p).hidden = true; });
    $('btnMap').classList.remove('on');
    $('domFxSub').textContent = state.dom.name || '';
    $('domFxSub').hidden = !state.dom.name;
    fx.style.setProperty('--dur', dur + 's');
    fx.hidden = false; fx.classList.remove('run'); void fx.offsetWidth; fx.classList.add('run');
    playDomAudio();
    fxTimers = [
      setTimeout(fireSpawn, dur * 780),   // o círculo nasce quando a cena começa a sumir
      setTimeout(endFx, dur * 1000 + 60),
    ];
  }
  function fireSpawn() { if (fxOnSpawn) { const f = fxOnSpawn; fxOnSpawn = null; f(); } }
  function endFx() {
    fxTimers.forEach(clearTimeout); fxTimers = [];
    fireSpawn();
    const fx = $('domFx'); fx.hidden = true; fx.classList.remove('run');
    fxActive = false;
  }
  function skipFx() { if (!fxActive) return; stopDomAudio(); endFx(); }

  function triggerExpansion(kind = 'expansao') {
    if (fxActive) return;
    const c = pickDomCenter();
    if (state.dom.noFx) { addDomain(kind, c); return; }
    tcast({ t: 'fx', kind, name: state.dom.name, dur: state.dom.dur, audio: state.dom.audio, vol: state.dom.vol });
    runDomainFx(() => addDomain(kind, c), kind);
  }
  function triggerSimple() {
    addDomain('simples', pickDomCenter());
  }

  function syncDomPanel() {
    const c = state.dom;
    $('domR').value = c.r; $('domRs').value = c.rs; $('domRa').value = c.ra; $('domName').value = c.name;
    $('domAudio').value = c.audio; $('domVol').value = c.vol; $('domDur').value = c.dur;
    $('domOp').value = c.op; $('domNoFx').checked = c.noFx;
    updDomMeters(); refreshDomCenter(); refreshDomList(); refreshObjList();
  }
  function updDomMeters() {
    const c = state.dom, m = state.map.mpc;
    $('domMeters').textContent = `Expansão ≈ ${fmtN(c.r * m)} m de raio · Domínio Aberto ≈ ${fmtN(c.ra * m)} m · Domínio Simples ≈ ${fmtN(c.rs * m)} m (1 casa = ${fmtN(m)} m).`;
  }

  function bindDomains() {
    const C = () => state.dom;
    $('domR').addEventListener('input', (e) => { C().r = clamp(num(e.target.value, 6), 0.5, 60); updDomMeters(); save(); });
    $('domRa').addEventListener('input', (e) => { C().ra = clamp(num(e.target.value, 8), 0.5, 60); updDomMeters(); save(); });
    $('domRs').addEventListener('input', (e) => { C().rs = clamp(num(e.target.value, 2), 0.5, 60); updDomMeters(); save(); });
    $('domName').addEventListener('input', (e) => { C().name = e.target.value.slice(0, 60); save(); });
    $('domAudio').addEventListener('change', (e) => { C().audio = e.target.value.trim(); save(); });
    $('domVol').addEventListener('input', (e) => { C().vol = clamp(num(e.target.value, 0.8), 0, 1); if (domAudio) domAudio.volume = C().vol; save(); });
    $('domDur').addEventListener('input', (e) => { C().dur = clamp(num(e.target.value, 4), 2, 20); save(); });
    $('domOp').addEventListener('input', (e) => { C().op = clamp(num(e.target.value, 0.82), 0.3, 0.95); renderDomains(); save(); });
    $('domNoFx').addEventListener('change', (e) => { C().noFx = e.target.checked; save(); });
    $('btnDomAudioTest').addEventListener('click', () => {
      if (audioTesting) { stopDomAudio(); return; }
      C().audio = $('domAudio').value.trim();
      if (!C().audio) { toast('Digite o caminho ou o link do áudio primeiro.'); return; }
      if (playDomAudio(true)) { audioTesting = true; $('btnDomAudioTest').textContent = '⏹ Parar'; }
    });
    $('btnExpd').addEventListener('click', () => { C().audio = $('domAudio').value.trim(); triggerExpansion(); });
    $('btnDomAberto').addEventListener('click', () => { C().audio = $('domAudio').value.trim(); triggerExpansion('aberto'); });
    $('btnDomSimples').addEventListener('click', triggerSimple);
    $('btnDomClear').addEventListener('click', () => {
      if (!state.domains.length) return;
      state.domains = []; renderDomains(); save(); refreshDomList();
    });
    $('domFx').addEventListener('pointerdown', (e) => { e.stopPropagation(); skipFx(); });
    $('domCenter').addEventListener('change', () => {});

    // acordeão: abrir uma seção fecha as outras
    const secs = ['secMapa', 'secDom', 'secObj'].map($);
    secs.forEach((s) => s.addEventListener('toggle', () => {
      if (s.open) secs.forEach((o) => { if (o !== s) o.open = false; });
      if (s.open) { refreshDomCenter(); refreshDomList(); refreshObjList(); $('mapPanel').querySelector('.panel-body').scrollTop = 0; }
    }));
  }

  /* ---------------------------------------------------------
     Dados
  --------------------------------------------------------- */
  const rollRe = /^\s*(\d*)d(\d+)(?:(kh|kl)(\d*))?\s*([+-]\s*\d+)?\s*$/i;
  function rollDice(expr) {
    const m = rollRe.exec(expr);
    if (!m) return null;
    const n = clamp(parseInt(m[1] || '1', 10), 1, 100);
    const sides = clamp(parseInt(m[2], 10), 2, 1000);
    const mod = m[5] ? parseInt(m[5].replace(/\s+/g, ''), 10) : 0;
    const rolls = Array.from({ length: n }, () => 1 + Math.floor(Math.random() * sides));
    let kept = rolls.map((v, i) => ({ v, i, keep: true }));
    if (m[3]) {
      const k = clamp(parseInt(m[4] || '1', 10), 1, n);
      const order = [...kept].sort((a, b) => (m[3].toLowerCase() === 'kh' ? b.v - a.v : a.v - b.v));
      const keepIdx = new Set(order.slice(0, k).map((o) => o.i));
      kept = kept.map((o) => ({ ...o, keep: keepIdx.has(o.i) }));
    }
    const sum = kept.filter((o) => o.keep).reduce((a, o) => a + o.v, 0);
    return { n, sides, mod, kept, total: sum + mod, label: `${n}d${sides}${m[3] ? m[3].toLowerCase() + (m[4] || '1') : ''}${mod ? (mod > 0 ? '+' + mod : mod) : ''}` };
  }
  function doRoll(expr) {
    const r = rollDice(expr);
    if (!r) { toast('Fórmula inválida. Exemplos: 1d20, 4d20kh1+9, 3d10+9'); return; }
    const li = document.createElement('li');
    const detail = r.kept.map((o) => (o.keep ? `${o.v}` : `<s>${o.v}</s>`)).join(', ');
    let cls = '';
    if (r.n === 1 && r.sides === 20) cls = r.kept[0].v === 20 ? 'crit' : (r.kept[0].v === 1 ? 'fail' : '');
    li.innerHTML = `<span class="total ${cls}">${r.total}</span><span class="expr">${escapeHtml(r.label)}</span><span class="detail">[${detail}]${r.mod ? ' ' + (r.mod > 0 ? '+' : '−') + Math.abs(r.mod) : ''}</span>`;
    const log = $('diceLog');
    log.prepend(li);
    while (log.children.length > 30) log.lastChild.remove();
    if (PLAYER && ROOM) netSendPlayer({ t: 'roll', label: r.label, total: r.total, detail: r.kept.map((o) => (o.keep ? o.v : '(' + o.v + ')')).join(', ') });
  }

  /* ---------------------------------------------------------
     Cena: exportar / importar / publicar / reset
  --------------------------------------------------------- */
  function exportScene(forPublish = false) {
    saveNow();
    const blob = new Blob([JSON.stringify(forPublish ? publicSnapshot() : state, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = forPublish ? 'cena.json' : `cena-vtt-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function replaceState(raw, keepView = false) {
    const old = state.view;
    state = normalizeState(raw);
    if (keepView) state.view = old;
    for (const el of tokenEls.values()) el.remove();
    tokenEls.clear();
    for (const el of objEls.values()) el.remove();
    objEls.clear();
    for (const el of domEls.values()) el.remove();
    domEls.clear();
    selectedId = null; selectedObjId = null; $('objPanel').hidden = true;
    bootView();
    syncMapPanel();
    saveNow();
  }

  function syncHideButton() {
    const on = state.opts.hideNpc;
    const b = $('btnHide');
    b.classList.toggle('on', on);
    b.textContent = on ? '🔒 NPCs ocultos' : '🔓 NPCs visíveis';
  }

  function bootView() {
    syncHideButton();
    const m = state.map;
    if (m.src) { mapImg.src = m.src; }
    else mapImg.removeAttribute('src');
    applyMapLayout();
    renderAllTokens();
    if (!state.view.fitted) fitView(); else applyView();
  }

  async function loadPublished(silent = false) {
    try {
      const r = await fetch('data/cena.json', { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      replaceState(j);
      if (PLAYER) { redactInPlace(state); renderAllTokens(); } // a tela dos jogadores nunca mostra dados ocultos, mesmo de um cena.json antigo
      fitView();
      if (!silent) toast('Cena do mestre carregada.');
      return true;
    } catch (e) {
      if (!silent) toast('Não encontrei data/cena.json. O mestre precisa publicar a cena no repositório primeiro.', 5000);
      return false;
    }
  }

  function bindScene() {
    $('btnExport').addEventListener('click', () => exportScene(false));
    $('btnExportPub').addEventListener('click', () => exportScene(true));
    $('importFile').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        const j = JSON.parse(await f.text());
        if (!j || typeof j !== 'object' || !('tokens' in j || 'map' in j)) throw new Error('formato');
        replaceState(j); fitView(); toast('Cena importada.');
      } catch (err) { toast('Arquivo inválido: não é uma cena exportada por esta mesa.'); }
    });
    $('btnLoadPublished').addEventListener('click', () => {
      if (state.tokens.length && !confirm('Isso substitui a sua cena atual pela do mestre. Continuar?')) return;
      loadPublished(false);
    });
    $('btnReset').addEventListener('click', () => {
      if (!confirm('Apagar mapa, tokens e posições deste navegador? (Exporte a cena antes se quiser guardar.)')) return;
      localStorage.removeItem(STORE_KEY);
      replaceState(defaultState()); fitView(); toast('Mesa limpa.');
    });
  }

  /* ---------------------------------------------------------
     Painéis / barra / atalhos
  --------------------------------------------------------- */
  function togglePanel(id, force) {
    const el = $(id);
    const show = force ?? el.hidden;
    ['mapPanel', 'scenePanel', 'txPanel'].forEach((p) => { if (p !== id) $(p).hidden = true; });
    el.hidden = !show;
    if (id === 'txPanel') $('btnTx').classList.toggle('on', show);
    if (id === 'mapPanel') $('btnMap').classList.toggle('on', show);
    if (id === 'dicePanel') { $('btnDice').classList.toggle('on', show); if (show) selectObj(null); }
    if (id === 'mapPanel' && show) syncMapPanel();
  }

  function bindToolbar() {
    $('btnAddToken').addEventListener('click', () => { const t = createToken(); selectToken(t.id); openModal(t.id); });
    $('libChars').addEventListener('change', async (e) => {
      const i = e.target.value; e.target.value = '';
      if (i === '') return;
      const p = library.personagens[+i]; if (!p) return;
      const lista = fotos4(Array.isArray(p.fotos) ? p.fotos : []);
      const fotos = await Promise.all(lista.map((src) => probeImage(src || '')));
      const t = createToken({
        name: p.nome, photos: fotos, size: p.tamanho || 1,
        hp: p.pv ?? p.pvMax ?? 0, hpMax: p.pvMax ?? p.pv ?? 0, ea: p.ea ?? p.eaMax ?? 0, eaMax: p.eaMax ?? p.ea ?? 0,
        color: p.cor, notes: p.notas || '',
        tipo: p.tipo || (p.grupo === 'Jogadores' ? 'jogador' : 'npc'),
        // opcional no JSON: "fotoMapa": "avatar" | "normal" | "machucado" | "caido" | "auto"
        photoIndex: { avatar: 0, normal: 1, machucado: 2, caido: 3, 'caído': 3 }[String(p.fotoMapa || '').toLowerCase()] ?? 0,
        faceMode: String(p.fotoMapa || '').toLowerCase() === 'auto' ? 'auto' : 'fixed',
      });
      selectToken(t.id);
      toast(`"${t.name}" adicionado ao mapa.`);
    });
    $('btnArrange').addEventListener('click', () => {
      if (!state.tokens.length) return;
      const tl = screenToWorld(20, 20);
      const g = worldToGrid(tl.x, tl.y);
      const maxCols = Math.max(1, Math.floor((viewport.clientWidth - 40) / state.view.k / state.map.cell));
      let cx = Math.ceil(g.gx), cy = Math.ceil(g.gy), rowH = 1;
      state.tokens.forEach((t) => {
        if (cx - Math.ceil(g.gx) + t.size > maxCols) { cx = Math.ceil(g.gx); cy += rowH; rowH = 1; }
        t.gx = cx; t.gy = cy; cx += t.size; rowH = Math.max(rowH, t.size);
      });
      renderAllTokens(); save();
    });
    $('btnMap').addEventListener('click', () => togglePanel('mapPanel'));
    $('btnScene').addEventListener('click', () => togglePanel('scenePanel'));
    $('btnHide').addEventListener('click', () => {
      state.opts.hideNpc = !state.opts.hideNpc;
      syncHideButton(); renderAllTokens();
      const t = findToken(curId); if (!modal.hidden && t) { modalReveal = false; applyPrivacy(t); }
      save();
      toast(state.opts.hideNpc ? 'Dados de NPCs e vilões ocultos.' : 'Dados de NPCs e vilões visíveis para todos.');
    });
    $('btnDice').addEventListener('click', () => togglePanel('dicePanel'));
    $('btnTx').addEventListener('click', () => togglePanel('txPanel'));
    $('btnGather').addEventListener('click', () => gatherTokens('player'));
    $('tokOps').addEventListener('change', (e) => {
      const v = e.target.value; e.target.value = '';
      if (v === 'gatherPlayers') gatherTokens('player');
      else if (v === 'gatherNpcs') gatherTokens('npc');
      else if (v === 'rmPlayers') removeMany('player');
      else if (v === 'rmNpcs') removeMany('npc');
      else if (v === 'rmAll') removeMany('all');
    });
    $('btnGrid').addEventListener('click', () => { state.map.gridOn = !state.map.gridOn; $('btnGrid').classList.toggle('on', state.map.gridOn); drawGrid(); save(); });
    $('btnRuler').addEventListener('click', () => setRulerMode(!rulerMode));
    $('btnZoomIn').addEventListener('click', () => zoomCenter(1.25));
    $('btnZoomOut').addEventListener('click', () => zoomCenter(1 / 1.25));
    $('btnFit').addEventListener('click', fitView);
    document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => {
      togglePanel(b.dataset.close, false);
    }));
    document.querySelectorAll('[data-die]').forEach((b) => b.addEventListener('click', () => doRoll(b.dataset.die)));
    $('diceForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('diceExpr').value.trim(); if (v) doRoll(v); });

    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if (e.key === 'Escape') {
        if (fxActive) skipFx();
        else if (!$('viewer').hidden) closeViewer();
        else if (!modal.hidden) closeModal();
        else { ['mapPanel', 'scenePanel', 'txPanel', 'dicePanel'].forEach((p) => togglePanel(p, false)); selectObj(null); setRulerMode(false); }
        return;
      }
      if (!$('viewer').hidden && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { stepViewer(e.key === 'ArrowLeft' ? -1 : +1); return; }
      if (!PLAYER && !typing && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
      if (typing || !modal.hidden || !$('viewer').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key) {
        case 'g': case 'G': $('btnGrid').click(); break;
        case 'r': case 'R': $('btnRuler').click(); break;
        case '+': case '=': zoomCenter(1.25); break;
        case '-': case '_': zoomCenter(1 / 1.25); break;
        case '0': fitView(); break;
        case 'Delete': case 'Backspace': {
          if (PLAYER) break;
          const ob = selectedObjId && findObj(selectedObjId);
          if (ob) { if (confirm(`Remover "${ob.name}"?`)) removeObject(ob.id); break; }
          const t = selectedId && findToken(selectedId);
          if (t && confirm(`Remover "${t.name}" do mapa?`)) removeToken(t.id);
          break;
        }
      }
    });
  }

  /* ---------------------------------------------------------
     Tokens em lote (recolher / remover) e desfazer
  --------------------------------------------------------- */
  let undoSnap = null;
  function pushUndo(label) {
    undoSnap = { label, tokens: JSON.parse(JSON.stringify(state.tokens)), domains: JSON.parse(JSON.stringify(state.domains)), nextId: state.nextId };
  }
  function undo() {
    if (!undoSnap) { toast('Nada para desfazer.'); return; }
    const s = undoSnap; undoSnap = null;
    state.tokens = s.tokens; state.domains = s.domains; state.nextId = Math.max(state.nextId, s.nextId);
    selectedId = null;
    renderAllTokens(); save(); refreshDomList();
    toast('↶ Desfeito: ' + s.label + '.');
  }

  const KIND_NAME = { player: 'jogadores', npc: 'NPCs / vilões', all: 'tokens' };
  const tokensOf = (kind) => state.tokens.filter((t) => kind === 'all' || (kind === 'npc' ? t.tipo === 'npc' : t.tipo !== 'npc'));

  // junta os tokens do grupo escolhido num bloco compacto no centro da tela, sem cair em cima dos outros tokens
  function gatherTokens(kind) {
    const list = tokensOf(kind);
    if (!list.length) { toast(`Não há ${KIND_NAME[kind]} no mapa.`); return; }
    pushUndo('recolher ' + KIND_NAME[kind]);
    const ids = new Set(list.map((t) => t.id));
    const occ = new Set();
    const mark = (x, y, s) => { for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) occ.add((x + i) + ',' + (y + j)); };
    state.tokens.forEach((t) => { if (!ids.has(t.id)) mark(Math.round(t.gx), Math.round(t.gy), t.size); });
    const m = state.map, ws = worldSize();
    const maxGx = Math.max(2, Math.floor((ws.w - m.offX) / m.cell)), maxGy = Math.max(2, Math.floor((ws.h - m.offY) / m.cell));
    const c = screenToWorld(viewport.clientWidth / 2, viewport.clientHeight / 2), g = worldToGrid(c.x, c.y);
    const cx = clamp(Math.round(g.gx), 0, maxGx - 1), cy = clamp(Math.round(g.gy), 0, maxGy - 1);
    const fits = (x, y, s) => {
      if (x < 0 || y < 0 || x + s > maxGx || y + s > maxGy) return false;
      for (let i = 0; i < s; i++) for (let j = 0; j < s; j++) if (occ.has((x + i) + ',' + (y + j))) return false;
      return true;
    };
    const maxR = Math.max(maxGx, maxGy);
    for (const t of [...list].sort((a, b) => b.size - a.size)) { // os grandes primeiro, para não fragmentar o bloco
      let spot = null;
      for (let r = 0; r <= maxR && !spot; r++) {
        const cand = [];
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) cand.push([dx, dy]);
        cand.sort((a, b) => (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]));
        for (const [dx, dy] of cand) { if (fits(cx + dx, cy + dy, t.size)) { spot = { x: cx + dx, y: cy + dy }; break; } }
      }
      if (!spot) spot = { x: cx, y: cy };
      t.gx = spot.x; t.gy = spot.y;
      mark(spot.x, spot.y, t.size);
    }
    renderAllTokens(); save();
    toast(`${list.length} ${KIND_NAME[kind]} recolhidos no centro da tela.`, 7000, { label: 'Desfazer', fn: undo });
  }

  function removeMany(kind) {
    const list = tokensOf(kind);
    if (!list.length) { toast(`Não há ${KIND_NAME[kind]} no mapa.`); return; }
    const what = kind === 'all' ? `TODOS os ${list.length} tokens` : `${list.length} ${KIND_NAME[kind]}`;
    if (!confirm(`Remover ${what} do mapa?\n(Logo depois dá para desfazer com o botão ou Ctrl+Z.)`)) return;
    pushUndo('remover ' + what);
    const ids = new Set(list.map((t) => String(t.id)));
    for (const d of state.domains) { // domínios presos a esses tokens ficam parados onde estavam
      if (d.tokenId && ids.has(String(d.tokenId))) {
        const t = findToken(d.tokenId);
        if (t) { d.gx = t.gx + t.size / 2; d.gy = t.gy + t.size / 2; }
        d.tokenId = null;
      }
    }
    state.tokens = state.tokens.filter((t) => !ids.has(String(t.id)));
    if (selectedId && ids.has(String(selectedId))) selectedId = null;
    renderAllTokens(); save(); refreshDomList();
    toast(`${what} removidos.`, 9000, { label: 'Desfazer', fn: undo });
  }

  /* ---------------------------------------------------------
     Tela dos jogadores: o mestre transmite um "retrato" da cena
     (sem dados ocultos) por BroadcastChannel entre janelas do
     mesmo navegador. A tela dos jogadores só recebe e desenha.
  --------------------------------------------------------- */
  const bc = ('BroadcastChannel' in window) ? new BroadcastChannel('vtt-mesa-v1') : null;
  const PID = Math.random().toString(36).slice(2);
  const tx = { live: true, curtain: false, viewer: true };
  try { Object.assign(tx, JSON.parse(localStorage.getItem(TX_KEY) || '{}')); } catch (_) {}
  tx.curtain = false; // a cortina nunca fica ligada de uma sessão para outra
  const saveTx = () => { try { localStorage.setItem(TX_KEY, JSON.stringify({ live: tx.live, viewer: tx.viewer })); } catch (_) {} };
  const peers = new Map();       // janelas de jogadores conectadas: id -> última vez visto
  let lastSent = null, txPending = false, txTimer = null;

  const tcast = (msg) => {
    if (PLAYER) return;
    if (bc) { try { bc.postMessage(msg); } catch (e) { console.warn(e); } }
    netBroadcast(msg);
  };
  const playersAlive = () => [...peers.values()].some((ts) => Date.now() - ts < 11000);
  const playersCount = () => [...peers.values()].filter((ts) => Date.now() - ts < 11000).length;

  // remove o que a mesa não pode ver (anotações e PV/EA de NPC com 🔒 ligado)
  function redactInPlace(s) {
    for (const t of s.tokens) {
      t.notes = '';
      if (t.tipo === 'npc' && s.opts.hideNpc) { t.hp = 0; t.hpMax = 0; t.ea = 0; t.eaMax = 0; }
    }
    return s;
  }
  function publicSnapshot() {
    const c = JSON.parse(JSON.stringify(state));
    delete c.view;
    return redactInPlace(c);
  }
  function sendSnapshot() {
    if (!bc && !net.open) return;
    clearTimeout(txTimer);
    lastSent = publicSnapshot(); txPending = false;
    tcast({ t: 'state', snap: lastSent, curtain: tx.curtain });
    updateTxUi();
  }
  function queueTx() {
    if (PLAYER || (!bc && !net.open)) return;
    if (!tx.live) { if (!txPending) { txPending = true; updateTxUi(); } return; }
    clearTimeout(txTimer); txTimer = setTimeout(sendSnapshot, 250);
  }

  function updateTxUi() {
    if (PLAYER) return;
    const n = playersCount();
    const dot = $('txDot');
    dot.className = 'txdot' + (tx.curtain ? ' curtain' : txPending ? ' pend' : n ? ' on' : '');
    $('txInfo').textContent = !bc ? '⚠ Este navegador não suporta janelas ligadas. Use o link do modo jogador (cena publicada).'
      : (n ? `🟢 ${n} janela(s) de jogadores conectada(s).` : '⚪ Nenhuma janela de jogadores aberta ainda.')
        + (txPending ? ' · 🟡 há mudanças que a mesa ainda não viu.' : '');
    document.querySelectorAll('input[name=txmode]').forEach((r) => { r.checked = (r.value === 'live') === tx.live; });
    $('btnTxSend').classList.toggle('pend', txPending);
    $('btnTxSend').disabled = tx.live;
    $('btnCurtain').classList.toggle('on', tx.curtain);
    $('txViewer').checked = tx.viewer;
  }

  function onGmMsg(m) {
    if (!m || typeof m !== 'object' || (m.t !== 'hello' && m.t !== 'ping')) return;
    const isNew = !peers.has(m.id);
    peers.set(m.id, Date.now());
    if (m.t === 'hello' || isNew) { // janela nova de jogador: manda o que a mesa deve ver agora
      if (lastSent) tcast({ t: 'state', snap: lastSent, curtain: tx.curtain });
      else if (tx.live) sendSnapshot();
      else tcast({ t: 'curtain', on: tx.curtain });
    }
    updateTxUi();
  }

  function playerUrl() { const u = new URL(location.href); u.search = '?modo=jogador'; u.hash = ''; return u.toString(); }

  function bindTx() {
    if (PLAYER) return;
    if (bc) bc.onmessage = (ev) => onGmMsg(ev.data);
    $('btnOpenPlayers').addEventListener('click', () => {
      const w = window.open(playerUrl(), 'vtt-jogadores', 'popup,width=1280,height=800');
      if (!w) toast('O navegador bloqueou a janela. Permita pop-ups para este site e tente de novo.', 5000);
      else toast('Janela dos jogadores aberta. Compartilhe só ela na chamada.', 5000);
    });
    $('btnCopyLink').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(playerUrl()); toast('Link copiado.'); }
      catch (_) { prompt('Copie o link do modo jogador:', playerUrl()); }
    });
    document.querySelectorAll('input[name=txmode]').forEach((r) => r.addEventListener('change', () => {
      tx.live = r.value === 'live'; saveTx();
      if (tx.live) sendSnapshot(); else updateTxUi();
      toast(tx.live ? 'Transmissão ao vivo.' : 'Transmissão manual: use “Enviar à mesa agora”.');
    }));
    $('btnTxSend').addEventListener('click', () => { sendSnapshot(); toast('Cena enviada à mesa.'); });
    $('btnCurtain').addEventListener('click', () => {
      tx.curtain = !tx.curtain; tcast({ t: 'curtain', on: tx.curtain }); updateTxUi();
      toast(tx.curtain ? 'Cortina fechada: a mesa não vê nada.' : 'Cortina aberta.');
    });
    $('txViewer').addEventListener('change', (e) => { tx.viewer = e.target.checked; saveTx(); });
    setInterval(updateTxUi, 3000);
    updateTxUi();
  }

  /* ----- lado da mesa (janela dos jogadores) ----- */
  let hadRemote = false;
  const setPlayerStatus = (s) => { $('playerStatus').textContent = s; };
  const setCurtain = (on) => { $('curtain').hidden = !on; };

  let pendingSnap = null;
  function applyRemote(snap) {
    if (dragState && dragState.kind === 'token') { pendingSnap = snap; return; } // não puxa o token da mão do jogador
    const old = state.view, oldSrc = state.map.src;
    state = normalizeState(snap);
    state.view = old;
    if (state.map.src !== oldSrc || !hadRemote) { if (state.map.src) mapImg.src = state.map.src; else mapImg.removeAttribute('src'); }
    applyMapLayout(); renderAllTokens();
    if (!hadRemote || state.map.src !== oldSrc) fitView(); else applyView();
    drawGrid(); drawFx();
    hadRemote = true;
    $('emptyHint').hidden = true;
  }

  function showRemoteViewer(m) {
    viewerId = null; remoteViewerOpen = true;
    const v = $('viewer');
    v.className = 'viewer st-' + (m.status || 'bem');
    $('vImg').src = m.src; $('vName').textContent = m.name || ''; $('vSlot').textContent = m.slot || '';
    $('vPrev').hidden = $('vNext').hidden = true;
    v.hidden = false;
  }

  function remoteFx(m) {
    if (fxActive) return;
    state.dom = Object.assign({}, state.dom, { name: String(m.name || '').slice(0, 60), dur: clamp(num(m.dur, 4), 2, 20), audio: String(m.audio || ''), vol: clamp(num(m.vol, 0.8), 0, 1) });
    runDomainFx(null, m.kind === 'aberto' ? 'aberto' : 'expansao');
  }

  // toque num token na tela dos jogadores: abre a imagem grande (só para quem tocou)
  function openTokenForPlayer(id) {
    const t = findToken(id); if (!t) return;
    const pref = statusSlot(t);
    const slot = t.photos[pref] ? pref : t.photos.findIndex(Boolean);
    if (slot < 0) { toast(t.name); return; }
    openViewer(t.id, slot);
  }

  function onPlayerMsg(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'state' && m.snap) { applyRemote(m.snap); setCurtain(!!m.curtain); setPlayerStatus(ROOM ? '🟢 ' + my.name + ' · ao vivo' : '🟢 ao vivo com o mestre'); }
    else if (m.t === 'curtain') setCurtain(!!m.on);
    else if (m.t === 'viewer') { if (m.open && m.src) showRemoteViewer(m); else if (remoteViewerOpen) closeViewer(); }
    else if (m.t === 'fx') remoteFx(m);
  }

  async function initPlayer() {
    document.title = 'Mesa Tática — Jogadores';
    $('emptyHint').textContent = 'Aguardando o mestre iniciar a cena…'; $('emptyHint').hidden = false;
    bootView();
    if (ROOM) {
      const h = $('soundHint'); h.hidden = false;
      window.addEventListener('pointerdown', () => { h.hidden = true; }, { once: true });
      initOnlinePlayer();
      return;
    }
    if (bc) {
      bc.onmessage = (ev) => onPlayerMsg(ev.data);
      bc.postMessage({ t: 'hello', id: PID });
      setInterval(() => bc.postMessage({ t: 'ping', id: PID }), 4000);
    }
    const hint = $('soundHint');
    hint.hidden = false;
    window.addEventListener('pointerdown', () => { hint.hidden = true; }, { once: true });
    await new Promise((r) => setTimeout(r, 900)); // dá tempo da janela do mestre responder
    if (!hadRemote) {
      const ok = await loadPublished(true);
      setPlayerStatus(ok ? '📄 cena publicada (sem ligação ao vivo)' : 'aguardando o mestre…');
      if (ok) $('emptyHint').hidden = true;
    }
  }

  /* ---------------------------------------------------------
     Sala online (PeerJS / WebRTC)
     O navegador do ADMINISTRADOR (quem abre a sala) funciona como
     servidor: guarda a mesa, valida a senha e decide o que cada
     jogador pode fazer. Jogadores só recebem a cena já "limpa"
     (sem PV/EA de NPC nem anotações) e só movem os tokens que o
     admin atribuir a eles. Nada passa por servidor próprio:
     o PeerJS Cloud só apresenta os navegadores uns aos outros.
  --------------------------------------------------------- */
  const ROOM_KEY = 'vtt-room-v1';
  const net = { peer: null, open: false, cfg: null, players: new Set(), retry: 0, retryTimer: null };

  async function sha(s) {
    const data = new TextEncoder().encode('vtt-gf|' + s);
    if (window.crypto && crypto.subtle) {
      const h = await crypto.subtle.digest('SHA-256', data);
      return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 5381; for (const b of data) h = ((h << 5) + h + b) | 0;
    return 'x' + (h >>> 0).toString(16);
  }
  const cleanCode = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  const peerIdOf = (code) => 'vtt-gf-' + code;
  function peerOpts() {
    const q = new URLSearchParams(location.search), h = q.get('peerhost');
    if (h) return { host: h, port: +q.get('peerport') || 9000, path: q.get('peerpath') || '/', secure: q.get('peersecure') === '1' };
    try { const o = JSON.parse(localStorage.getItem('vtt-peer-opts') || 'null'); if (o && typeof o === 'object') return o; } catch (_) {}
    return {};
  }
  const roomLink = (code) => {
    const u = new URL(location.href), q = new URLSearchParams(location.search), n = new URLSearchParams();
    n.set('sala', code);
    ['peerhost', 'peerport', 'peerpath', 'peersecure'].forEach((k) => { if (q.get(k)) n.set(k, q.get(k)); }); // só para testes com servidor próprio
    u.search = '?' + n.toString(); u.hash = '';
    return u.toString();
  };

  // strings enormes (mapa e fotos enviados do computador) vão uma vez só por conexão; depois vai só uma referência
  const heavyKeys = new Map();
  function heavyKey(v) {
    let k = heavyKeys.get(v);
    if (!k) {
      let h = 2166136261;
      for (let i = 0; i < v.length; i += 7) { h ^= v.charCodeAt(i); h = Math.imul(h, 16777619); }
      k = v.length.toString(36) + '-' + (h >>> 0).toString(36);
      heavyKeys.set(v, k);
      if (heavyKeys.size > 300) heavyKeys.delete(heavyKeys.keys().next().value);
    }
    return k;
  }
  function packFor(rec, msg) {
    if (msg.t !== 'state') return msg;
    const blobs = {};
    const snap = JSON.parse(JSON.stringify(msg.snap));
    const walk = (o) => {
      for (const k in o) {
        const v = o[k];
        if (typeof v === 'string') {
          if (v.length > 1500) {
            const key = heavyKey(v);
            o[k] = '@ref:' + key;
            if (!rec.sent.has(key)) { rec.sent.add(key); blobs[key] = v; }
          }
        } else if (v && typeof v === 'object') walk(v);
      }
    };
    walk(snap);
    return { t: 'state', snap, curtain: msg.curtain, blobs };
  }
  const blobCache = new Map();
  function unpack(m) {
    if (m.t !== 'state' || !m.snap) return m;
    if (m.blobs) for (const k in m.blobs) blobCache.set(k, m.blobs[k]);
    const walk = (o) => {
      for (const k in o) {
        const v = o[k];
        if (typeof v === 'string') { if (v.startsWith('@ref:')) o[k] = blobCache.get(v.slice(5)) || ''; }
        else if (v && typeof v === 'object') walk(v);
      }
    };
    walk(m.snap);
    return m;
  }

  /* ----- lado do ADMINISTRADOR (anfitrião) ----- */
  function saveRoomCfg() { try { localStorage.setItem(ROOM_KEY, JSON.stringify(net.cfg)); } catch (_) {} }
  function loadRoomCfg() {
    try { const c = JSON.parse(localStorage.getItem(ROOM_KEY) || 'null'); if (c && c.code && c.adminHash) return c; } catch (_) {}
    return null;
  }
  const ownedOf = (rec) => ((net.cfg.owners || {})[rec.key] || []).map(String).filter((id) => findToken(id));
  function netSendRec(rec, msg) { try { rec.conn.send(packFor(rec, msg)); } catch (e) { console.warn(e); } }
  function netBroadcast(msg) {
    if (!net.open) return;
    for (const rec of net.players) if (rec.authed) netSendRec(rec, msg);
  }
  const netPlayersOnline = () => [...net.players].filter((r) => r.authed).length;

  async function openRoom(code, adminPass, playerPass) {
    if (typeof Peer === 'undefined') { toast('A biblioteca PeerJS não carregou. Verifique a conexão e recarregue a página.', 6000); return; }
    code = cleanCode(code);
    if (!code) { toast('Digite um código para a sala (letras e números).'); return; }
    if (!adminPass) { toast('Digite a senha de administrador.'); return; }
    const saved = loadRoomCfg();
    const aHash = await sha(adminPass);
    if (saved && saved.code === code && saved.adminHash !== aHash) { toast('Senha de administrador incorreta para esta sala.', 4500); return; }
    const pHash = playerPass ? await sha(playerPass) : '';
    net.cfg = { code, adminHash: aHash, playerHash: pHash, owners: saved && saved.code === code ? (saved.owners || {}) : {} };
    saveRoomCfg();
    try { sessionStorage.setItem('vtt-admin-ok', aHash); } catch (_) {}
    startPeer();
  }

  function startPeer() {
    if (net.peer) { try { net.peer.destroy(); } catch (_) {} net.peer = null; }
    net.open = false; clearTimeout(net.retryTimer);
    const peer = new Peer(peerIdOf(net.cfg.code), Object.assign({ debug: 0 }, peerOpts()));
    net.peer = peer;
    renderNetUi('Abrindo a sala…');
    peer.on('open', () => {
      net.open = true; net.retry = 0;
      try { sessionStorage.setItem('vtt-room-open', '1'); } catch (_) {}
      renderNetUi(); sendSnapshot();
      toast('🌐 Sala "' + net.cfg.code + '" aberta. Mande o link aos jogadores.', 5000);
    });
    peer.on('connection', hostOnConn);
    peer.on('disconnected', () => { if (net.peer === peer && !peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch (_) {} }, 2000); });
    peer.on('error', (err) => {
      if (net.peer !== peer) return;
      if (err.type === 'unavailable-id') {
        if (net.retry++ < 6) { renderNetUi('Esse código ainda aparece em uso (pode ser a aba anterior). Tentando de novo…'); net.retryTimer = setTimeout(startPeer, 4000); }
        else { closeRoom(true); toast('Esse código de sala já está aberto em outra aba ou computador. Feche-o ou escolha outro código.', 7000); }
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
        renderNetUi('⚠ Sem conexão com o servidor de apresentação do PeerJS. Verifique a internet.');
      } else console.warn('peer', err);
    });
  }

  function closeRoom(silent) {
    clearTimeout(net.retryTimer);
    for (const rec of net.players) { try { rec.conn.send({ t: 'deny', reason: 'A sala foi fechada pelo mestre.' }); rec.conn.close(); } catch (_) {} }
    net.players.clear();
    if (net.peer) { try { net.peer.destroy(); } catch (_) {} net.peer = null; }
    net.open = false;
    try { sessionStorage.removeItem('vtt-room-open'); } catch (_) {}
    renderNetUi();
    if (!silent) toast('Sala fechada.');
  }

  function hostOnConn(conn) {
    const rec = { conn, authed: false, name: '', key: '', sent: new Set(), lastMove: 0 };
    rec.timer = setTimeout(() => { if (!rec.authed) { try { conn.close(); } catch (_) {} } }, 12000);
    net.players.add(rec);
    conn.on('data', (m) => hostOnData(rec, m));
    conn.on('close', () => { clearTimeout(rec.timer); net.players.delete(rec); renderNetUi(); });
    conn.on('error', (e) => console.warn(e));
  }

  async function hostOnData(rec, m) {
    if (!m || typeof m !== 'object') return;
    if (!rec.authed) {
      if (m.t !== 'hello') return;
      const deny = (reason) => { try { rec.conn.send({ t: 'deny', reason }); } catch (_) {} setTimeout(() => { try { rec.conn.close(); } catch (_) {} }, 400); };
      const name = String(m.name || '').trim().slice(0, 24);
      if (!name) return deny('Digite um nome.');
      if (net.cfg.playerHash && (await sha(String(m.pass || ''))) !== net.cfg.playerHash) return deny('Senha da sala incorreta.');
      const key = name.toLowerCase();
      for (const o of net.players) if (o !== rec && o.authed && o.key === key) { try { o.conn.send({ t: 'deny', reason: 'Você entrou de outro lugar.', replaced: true }); o.conn.close(); } catch (_) {} net.players.delete(o); }
      rec.name = name; rec.key = key; rec.authed = true; clearTimeout(rec.timer);
      netSendRec(rec, { t: 'welcome', name });
      netSendRec(rec, { t: 'you', tokens: ownedOf(rec) });
      if (!lastSent) lastSent = publicSnapshot();
      netSendRec(rec, { t: 'state', snap: lastSent, curtain: tx.curtain });
      renderNetUi(); toast('🟢 ' + name + ' entrou na mesa.');
      return;
    }
    if (m.t === 'move') {
      const now = Date.now();
      if (now - rec.lastMove < 25) return; rec.lastMove = now;
      const id = String(m.id), t = findToken(id), gx = num(m.gx, NaN), gy = num(m.gy, NaN);
      if (!t || !ownedOf(rec).includes(id) || !Number.isFinite(gx) || !Number.isFinite(gy) || Math.abs(gx) > 500 || Math.abs(gy) > 500) {
        netSendRec(rec, { t: 'state', snap: lastSent || publicSnapshot(), curtain: tx.curtain });
        return;
      }
      t.gx = gx; t.gy = gy; snapToken(t);
      renderToken(t); renderDomains(); save();
    } else if (m.t === 'roll') {
      const label = String(m.label || '').slice(0, 24), total = num(m.total, 0), detail = String(m.detail || '').slice(0, 80);
      const li = document.createElement('li');
      li.innerHTML = `<span class="total">${total}</span><span class="expr">${escapeHtml(rec.name)}: ${escapeHtml(label)}</span><span class="detail">[${escapeHtml(detail)}]</span>`;
      $('diceLog').prepend(li);
      while ($('diceLog').children.length > 30) $('diceLog').lastChild.remove();
      toast(`🎲 ${rec.name}: ${label} = ${total}`, 4500);
    }
  }

  function assignToken(rec, id, on) {
    const owners = net.cfg.owners || (net.cfg.owners = {});
    const set = new Set((owners[rec.key] || []).map(String));
    if (on) set.add(String(id)); else set.delete(String(id));
    owners[rec.key] = [...set];
    saveRoomCfg();
    netSendRec(rec, { t: 'you', tokens: ownedOf(rec) });
    renderNetUi();
  }

  function renderNetUi(msg) {
    if (PLAYER) return;
    const open = net.open, cfg = net.cfg;
    $('netSetup').hidden = !!(cfg && net.peer);
    $('netLive').hidden = !(cfg && net.peer);
    if (!cfg || !net.peer) return;
    $('netStatus').textContent = msg || (open ? `🟢 Sala "${cfg.code}" aberta · ${netPlayersOnline()} jogador(es) conectado(s)` : '🟡 Abrindo a sala…');
    $('netLink').value = roomLink(cfg.code);
    const ul = $('netPlayers'); ul.innerHTML = '';
    const online = [...net.players].filter((r) => r.authed);
    if (!online.length) { ul.innerHTML = '<li class="empty">Ninguém conectado ainda.</li>'; return; }
    for (const rec of online) {
      const li = document.createElement('li'); li.className = 'netp';
      const head = document.createElement('div'); head.className = 'netp-head';
      const nm = document.createElement('b'); nm.textContent = rec.name;
      const kick = document.createElement('button'); kick.className = 'x'; kick.textContent = '✕'; kick.title = 'Expulsar';
      kick.addEventListener('click', () => { try { rec.conn.send({ t: 'deny', reason: 'Você foi removido da sala.' }); rec.conn.close(); } catch (_) {} net.players.delete(rec); renderNetUi(); });
      head.append(nm, kick);
      const own = ownedOf(rec);
      const chips = document.createElement('div'); chips.className = 'netp-chips';
      own.forEach((id) => {
        const t = findToken(id);
        const c = document.createElement('button'); c.className = 'chip'; c.textContent = '● ' + t.name + ' ✕'; c.title = 'Tirar este token do jogador';
        c.addEventListener('click', () => assignToken(rec, id, false));
        chips.appendChild(c);
      });
      if (!own.length) chips.textContent = 'Sem token: só assiste.';
      const row = document.createElement('div'); row.className = 'row';
      const sel = document.createElement('select');
      sel.add(new Option('Dar um token…', ''));
      [...state.tokens].sort((a, b) => (a.tipo === 'jogador' ? 0 : 1) - (b.tipo === 'jogador' ? 0 : 1)).forEach((t) => { if (!own.includes(String(t.id))) sel.add(new Option(t.name, t.id)); });
      sel.addEventListener('change', () => { if (sel.value) assignToken(rec, sel.value, true); });
      row.appendChild(sel);
      li.append(head, chips, row);
      ul.appendChild(li);
    }
  }

  function bindNet() {
    if (PLAYER) return;
    const saved = loadRoomCfg();
    if (saved) { $('netCode').value = saved.code; }
    $('btnNetOpen').addEventListener('click', () => openRoom($('netCode').value, $('netAdminPass').value, $('netPlayerPass').value));
    $('btnNetClose').addEventListener('click', () => closeRoom());
    $('btnNetCopy').addEventListener('click', async () => {
      const link = $('netLink').value;
      try { await navigator.clipboard.writeText(link); toast('Link da sala copiado.'); }
      catch (_) { $('netLink').select(); prompt('Copie o link dos jogadores:', link); }
    });
    // atualizar a tela dos jogadores quando algo muda no painel
    $('btnTx').addEventListener('click', () => renderNetUi());
    // F5 na mesma aba: reabre a sala sozinho (a senha de admin já foi confirmada nesta aba)
    try {
      if (saved && sessionStorage.getItem('vtt-room-open') === '1' && sessionStorage.getItem('vtt-admin-ok') === saved.adminHash) {
        net.cfg = saved; startPeer();
      }
    } catch (_) {}
  }

  /* ----- lado do JOGADOR (online) ----- */
  const my = { name: '', pass: '', tokens: new Set() };
  const isMine = (id) => PLAYER && !!ROOM && my.tokens.has(String(id));
  let ppeer = null, pconn = null, pRetry = null, pWelcome = false, pStop = false, pPing = null;
  function netSendPlayer(msg) { if (pconn && pconn.open) { try { pconn.send(msg); } catch (e) { console.warn(e); } } }

  function loginMsg(s, bad) { const el = $('loginMsg'); el.textContent = s || ''; el.className = bad ? 'bad' : ''; }
  function showLogin(show) { $('login').hidden = !show; }

  function playerConnect() {
    if (pStop) return;
    clearTimeout(pRetry);
    if (typeof Peer === 'undefined') { loginMsg('A biblioteca PeerJS não carregou. Recarregue a página.', true); return; }
    const retry = () => { if (pStop) return; setPlayerStatus('🔴 reconectando…'); clearTimeout(pRetry); pRetry = setTimeout(playerConnect, 3500); };
    const connect = () => {
      if (pconn) { try { pconn.close(); } catch (_) {} }
      const c = ppeer.connect(peerIdOf(ROOM), { reliable: true });
      pconn = c;
      c.on('open', () => c.send({ t: 'hello', name: my.name, pass: my.pass }));
      c.on('data', (m) => netPlayerData(m));
      c.on('close', () => { if (pconn === c) { pWelcome = false; retry(); } });
      c.on('error', () => { if (pconn === c) retry(); });
    };
    if (ppeer && !ppeer.destroyed && !ppeer.disconnected) { connect(); return; }
    if (ppeer) { try { ppeer.destroy(); } catch (_) {} }
    ppeer = new Peer(undefined, Object.assign({ debug: 0 }, peerOpts()));
    ppeer.on('open', connect);
    ppeer.on('error', (err) => {
      if (err.type === 'peer-unavailable') {
        if (!pWelcome) loginMsg('Sala não encontrada. O mestre ainda não abriu a sala ou o código está errado. Tentando de novo…', true);
        setPlayerStatus('🔴 sala fechada, aguardando…');
        retry();
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
        loginMsg('Sem conexão com o servidor de apresentação. Tentando de novo…', true); retry();
      } else console.warn('peer', err);
    });
  }

  function netPlayerData(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'welcome') {
      pWelcome = true; showLogin(false);
      try { localStorage.setItem('vtt-player-name', my.name); sessionStorage.setItem('vtt-player-pass', my.pass); } catch (_) {}
      setPlayerStatus('🟢 ' + my.name + ' · conectado');
      clearInterval(pPing); pPing = setInterval(() => netSendPlayer({ t: 'ping' }), 8000);
    } else if (m.t === 'deny') {
      pStop = !!m.replaced || /senha|nome/i.test(m.reason || '');
      if (/fechada|removido|outro lugar/i.test(m.reason || '')) pStop = true;
      pWelcome = false;
      loginMsg(m.reason || 'Entrada recusada.', true);
      if (pStop) { showLogin(true); setPlayerStatus('🔴 desconectado'); $('btnLogin').disabled = false; }
    } else if (m.t === 'you') {
      my.tokens = new Set((m.tokens || []).map(String));
      renderAllTokens();
      const first = [...my.tokens][0];
      if (first && !pWelcome) { /* nada */ }
    } else {
      onPlayerMsg(unpack(m));
    }
  }

  function initOnlinePlayer() {
    $('loginRoom').textContent = ROOM;
    $('loginName').value = localStorage.getItem('vtt-player-name') || '';
    $('loginPass').value = sessionStorage.getItem('vtt-player-pass') || '';
    $('emptyHint').textContent = 'Entre na mesa para ver a cena…'; $('emptyHint').hidden = false;
    setPlayerStatus('⚪ não conectado');
    showLogin(true);
    $('loginForm').addEventListener('submit', (e) => {
      e.preventDefault();
      my.name = $('loginName').value.trim().slice(0, 24); my.pass = $('loginPass').value;
      if (!my.name) { loginMsg('Digite seu nome.', true); return; }
      pStop = false; loginMsg('Conectando…'); $('btnLogin').disabled = true;
      setTimeout(() => { $('btnLogin').disabled = false; }, 4000);
      playerConnect();
    });
    window.addEventListener('beforeunload', () => { pStop = true; try { if (pconn) pconn.close(); } catch (_) {} });
  }

  /* ---------------------------------------------------------
     Inicialização
  --------------------------------------------------------- */
  async function init() {
    load();
    window.VTT = { get state() { return state; }, rollDice };
    bindToolbar(); bindMapPanel(); bindModal(); bindScene(); bindObjects(); bindDomains(); bindViewer(); bindTx(); bindNet();
    new ResizeObserver(() => { drawGrid(); drawFx(); }).observe(viewport);
    const tb = $('toolbar');
    const syncTb = () => document.documentElement.style.setProperty('--tb', tb.offsetHeight + 'px');
    new ResizeObserver(syncTb).observe(tb); syncTb();

    if (PLAYER) { await initPlayer(); return; }

    if (!hadSavedState) {
      // primeira visita: tenta carregar a cena publicada pelo mestre (se existir)
      const ok = await loadPublished(true);
      if (ok) toast('Cena do mestre carregada automaticamente.');
    }
    bootView();
    syncMapPanel();
    loadLibrary();
    if (tx.live) sendSnapshot();
  }
  init();
})();
