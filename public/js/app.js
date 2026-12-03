const app = document.querySelector('#app');
const state = {
  user: null,
  view: 'overview',
  arg: '',
  instancias: [],
  instanciaId: null,
  favoritos: [],
  recientes: [],
  noLeidas: 0,
  overview: null,
  data: null,
  error: '',
  toast: '',
  pop: null,
  editUser: null,
  editInst: null,
  doc: null
};

const SERVER_VIEWS = ['overview', 'instancias', 'bases', 'capacidad', 'consultas', 'respaldos', 'alertas', 'trazas', 'desempeno', 'base'];
const TITULOS = {
  overview: 'Overview',
  instancias: 'Instancias',
  bases: 'Bases de datos',
  capacidad: 'Planeación de capacidad',
  consultas: 'Consultas optimizadas',
  respaldos: 'Respaldo y recuperación',
  alertas: 'Errores y alertas',
  trazas: 'Análisis de trazas',
  desempeno: 'Desempeño',
  base: 'Base de datos',
  security: 'Security',
  gateway: 'Gateway',
  subscription: 'Subscription',
  document: 'Document'
};

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'No se pudo completar la operación.');
  return data;
}

function iconLogo() {
  return `<svg viewBox="0 0 64 64" aria-hidden="true">
    <g fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round">
      <circle cx="32" cy="26" r="5.5"></circle>
      <path d="M20 44c1.8-7 6.2-10 12-10s10.2 3 12 10"></path>
      <path d="M18 50h10M36 50h10"></path>
      <path d="M32 6v7M32 38v6M10 20l6 4M54 20l-6 4M6 30h8M50 30h8M12 42l6-4M52 42l-6-4M16 12l4 6M48 12l-4 6"></path>
    </g>
  </svg>`;
}

function icon(name) {
  const paths = {
    rocket: '<path d="M12 19c2-6 6-9 12-11 0 6-1 10-4 13-4 1-8 0-8-2z"/><path d="M14 15l-4 1 2 4"/><path d="M12 20c-2 2-3 5-3 5s3-1 5-3"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.4 8.4-8 9-4.6-.6-8-4-8-9V6l8-3z"/>',
    gateway: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10M12 16v4"/>',
    card: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/>',
    doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/>',
    bell: '<path d="M6 16h12l-1.2-2.2A6 6 0 0 1 12 4a6 6 0 0 1 4.8 9.8L16 16z"/><path d="M10 16a2 2 0 0 0 4 0"/>',
    user: '<circle cx="12" cy="8" r="3.2"/><path d="M5 19c1.2-3 3.4-4.5 7-4.5S17.8 16 19 19"/>',
    db: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
    star: '<path d="M12 3l2.4 5.2L20 9l-4 3.8.9 5.7L12 16.2 7.1 18.5 8 12.8 4 9l5.6-.8z"/>',
    arrow: '<path d="M8 12h8M12 8l4 4-4 4"/>'
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${paths[name]}</svg>`;
}

function relativo(iso) {
  if (!iso) return 'Sin latido';
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `Hace ${Math.max(1, seconds)} segundo${seconds === 1 ? '' : 's'}`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `Hace ${minutes} minuto${minutes === 1 ? '' : 's'}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `Hace ${hours} hora${hours === 1 ? '' : 's'}`;
  return fmt(iso);
}

function fmt(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function trimNum(value) {
  const rounded = Math.round(Number(value) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function capacidad(usado, total) {
  if (usado == null || total == null) return '—';
  const fmtGb = (gb) => (gb >= 1024 ? `${trimNum(gb / 1024)} TB` : `${trimNum(gb)} GB`);
  return `${fmtGb(usado)} / ${fmtGb(total)}`;
}

function tagColor(color) {
  return String(color).toLowerCase() === '#ff3030' ? '#fff' : '#2b2416';
}

function admin() {
  return state.user && state.user.rol === 'Administrador';
}

function instanciaActual() {
  return state.instancias.find((item) => item.id === state.instanciaId) || null;
}

function applyPanel(panel) {
  state.user = panel.usuario;
  state.instancias = panel.instancias;
  state.favoritos = panel.favoritos;
  state.recientes = panel.recientes;
  state.noLeidas = panel.noLeidas;
  if (!state.instancias.some((item) => item.id === state.instanciaId)) {
    state.instanciaId = state.instancias[0] ? state.instancias[0].id : null;
  }
}

function aviso(mensaje) {
  state.toast = mensaje;
  render();
  setTimeout(() => {
    if (state.toast === mensaje) {
      state.toast = '';
      const node = document.querySelector('.toast');
      if (node) node.remove();
    }
  }, 4200);
}

async function boot() {
  try {
    state.user = await api('/api/auth/yo');
  } catch (_) {
    state.user = null;
    render();
    return;
  }
  const panel = await api('/api/panel');
  applyPanel(panel);
  const raw = decodeURIComponent((location.hash || '#overview').slice(1));
  const [view, arg] = raw.split(':');
  await abrir(view || 'overview', arg || '', false);
  if (!state.timer) {
    state.timer = setInterval(latidoVisual, 1000);
    state.poll = setInterval(refrescarOverview, 3000);
  }
}

let navegacion = 0;

async function abrir(view, arg = '', escribirHash = true) {
  const ticket = ++navegacion;
  state.view = view;
  state.arg = arg || '';
  state.error = '';
  state.pop = null;
  if (view !== 'instancias') state.editInst = null;
  state.data = null;
  const hash = arg ? `${view}:${encodeURIComponent(arg)}` : view;
  if (escribirHash && decodeURIComponent(location.hash.slice(1)) !== `${view}:${arg}` && location.hash.slice(1) !== hash) {
    location.hash = hash;
  }
  render();
  try {
    if (!state.instanciaId && SERVER_VIEWS.includes(view)) throw new Error('No hay instancias asignadas a tu cuenta.');
    let data = null;
    let bitacora = null;
    let doc = null;
    let overview = null;
    if (view === 'overview') overview = await api(`/api/instancias/${state.instanciaId}/overview`);
    if (view === 'bases') data = await api(`/api/instancias/${state.instanciaId}/bases`);
    if (view === 'base') data = await api(`/api/instancias/${state.instanciaId}/bases?detalle=${encodeURIComponent(arg)}`);
    if (view === 'capacidad') data = await api(`/api/instancias/${state.instanciaId}/capacidad`);
    if (view === 'consultas') data = await api(`/api/instancias/${state.instanciaId}/consultas`);
    if (view === 'respaldos') data = await api(`/api/instancias/${state.instanciaId}/respaldos`);
    if (view === 'alertas') data = await api(`/api/instancias/${state.instanciaId}/alertas`);
    if (view === 'trazas') data = await api(`/api/instancias/${state.instanciaId}/trazas`);
    if (view === 'desempeno') data = await api(`/api/instancias/${state.instanciaId}/desempeno`);
    if (view === 'security') {
      data = admin() ? await api('/api/usuarios') : { usuarios: [], instancias: [] };
      bitacora = await api('/api/bitacora');
    }
    if (view === 'document') {
      data = await api('/api/documentos');
      doc = state.arg ? await api(`/api/documentos/${state.arg}`) : null;
    }
    if (view === 'subscription') data = await api('/api/suscripcion');
    if (ticket !== navegacion) return;
    if (overview) {
      state.overview = overview;
      if (overview.noLeidas != null) state.noLeidas = overview.noLeidas;
    }
    if (data) state.data = data;
    if (bitacora) state.bitacora = bitacora;
    if (view === 'document') state.doc = doc;
    if (SERVER_VIEWS.includes(view) || ['security', 'gateway', 'subscription', 'document'].includes(view)) {
      api('/api/recientes', { method: 'POST', body: { ruta: hash, titulo: TITULOS[view] || view } }).catch(() => {});
    }
  } catch (error) {
    if (ticket !== navegacion) return;
    state.error = error.message;
  }
  if (ticket !== navegacion) return;
  render();
}

function latidoVisual() {
  const node = document.querySelector('[data-latido]');
  if (node && state.overview) node.textContent = relativo(state.overview.ultimoLatido);
}

async function refrescarOverview() {
  if (!state.user || state.view !== 'overview' || !state.instanciaId || state.pop) return;
  try {
    const overview = await api(`/api/instancias/${state.instanciaId}/overview`);
    state.overview = overview;
    state.noLeidas = overview.noLeidas;
    const badge = document.querySelector('[data-badge]');
    if (badge) {
      badge.textContent = overview.noLeidas;
      badge.hidden = !overview.noLeidas;
    }
    paintOverview(overview);
  } catch (_) { /* el siguiente latido lo reintenta */ }
}

function paintOverview(overview) {
  const lat = document.querySelector('[data-latido]');
  if (lat) lat.textContent = relativo(overview.ultimoLatido);
  const estado = document.querySelector('[data-estado]');
  if (estado) estado.innerHTML = estadoHtml(overview);
  const pie = document.querySelector('[data-pie]');
  if (pie) pie.style.background = pieFondo(overview);
  const un = document.querySelector('[data-unhealthy]');
  const he = document.querySelector('[data-healthy]');
  if (un) un.innerHTML = `Unhealthy<br>${esc(overview.unhealthy)}%`;
  if (he) he.innerHTML = `Healthy<br>${esc(overview.salud)}%`;
  document.querySelectorAll('[data-bar]').forEach((bar) => {
    const key = bar.dataset.bar;
    const pct = key === 'cpu' ? overview.cpu : key === 'mem'
      ? (overview.memoriaUsadaMb / overview.memoriaTotalMb) * 100
      : (overview.discoUsadoGb / overview.discoTotalGb) * 100;
    if (Number.isFinite(pct)) bar.style.width = `max(${Math.max(8, Math.min(100, pct))}%, 9.2rem)`;
  });
  const cpu = document.querySelector('[data-cpu]');
  const mem = document.querySelector('[data-mem]');
  const disk = document.querySelector('[data-disk]');
  if (cpu) cpu.textContent = overview.cpu == null ? '—' : `${trimNum(overview.cpu)}%`;
  if (mem) mem.textContent = capacidad(overview.memoriaUsadaMb / 1024, overview.memoriaTotalMb / 1024);
  if (disk) disk.textContent = capacidad(overview.discoUsadoGb, overview.discoTotalGb);
}

function estadoHtml(overview) {
  const color = overview.estado === 'Activo' ? '' : overview.estado === 'Pausado' ? 'gris' : 'rojo';
  return `<span class="dot ${color}"></span> ${esc(overview.estado)}`;
}

function pieFondo(overview) {
  const unhealthy = Math.max(0, Math.min(100, Number(overview.unhealthy) || 0));
  return `conic-gradient(var(--slice) 0 ${unhealthy}%, var(--blue) ${unhealthy}% 100%)`;
}

function selectorInstancia() {
  if (!state.instancias.length) return '';
  const options = state.instancias.map((item) => `<option value="${item.id}" ${item.id === state.instanciaId ? 'selected' : ''}>${esc(item.alias)}</option>`).join('');
  return `<select data-change="instancia" aria-label="Instancia">${options}</select>`;
}

function shell(contenido) {
  const serverActive = SERVER_VIEWS.includes(state.view);
  const nav = [
    ['overview', 'Servers', 'rocket', serverActive],
    ['security', 'Security', 'shield', state.view === 'security'],
    ['gateway', 'Gateway', 'gateway', state.view === 'gateway'],
    ['subscription', 'Subscription', 'card', state.view === 'subscription'],
    ['document', 'Document', 'doc', state.view === 'document']
  ].map(([view, label, name, active]) => `
    <button class="nav-btn ${active ? 'active' : ''}" data-go="${view}">${icon(name)} ${label}</button>
  `).join('');
  const recientes = state.recientes.slice(0, 4).map((item) => `
    <button class="recent-btn" data-go-raw="${esc(item.Ruta)}">${esc(item.Titulo)}</button>
  `).join('');
  const favoritos = state.favoritos.map((item) => `
    <button class="fav-btn ${state.view === 'base' && state.arg === item.NombreBase ? 'active' : ''}" data-go="base" data-arg="${esc(item.NombreBase)}" data-inst="${item.InstanciaId}">
      ${icon('arrow')} ${esc(item.NombreBase)}
    </button>
  `).join('');
  const tabs = serverActive ? `
    <div class="tabs">
      ${['overview', 'instancias', 'bases', 'capacidad', 'consultas', 'respaldos', 'alertas', 'trazas', 'desempeno'].map((view) => `
        <button class="${state.view === view || (view === 'bases' && state.view === 'base') ? 'active' : ''}" data-go="${view}">${esc(TITULOS[view])}</button>
      `).join('')}
      <span class="grow">${selectorInstancia()}</span>
    </div>` : '';
  return `
    <div class="shell">
      <header class="topbar">
        <div class="brand">${iconLogo()} AURA DBA</div>
        <div class="top-actions">
          <button class="icon-btn" data-action="bell" aria-label="Notificaciones">
            ${icon('bell')}
            <span class="badge" data-badge ${state.noLeidas ? '' : 'hidden'}>${esc(state.noLeidas)}</span>
          </button>
          <button class="icon-btn" data-action="user" aria-label="Cuenta">${icon('user')}</button>
        </div>
      </header>
      <div class="body">
        <aside class="sidebar">
          <nav class="nav">${nav}</nav>
          <div class="side-bottom">
            ${recientes ? `<div class="side-label">RECIENTES</div>${recientes}` : ''}
            <div class="fav-head">${icon('star')} Favorites</div>
            ${favoritos || '<div class="small muted" style="padding:0 16px">Sin favoritos</div>'}
          </div>
        </aside>
        <main class="content">
          ${tabs}
          ${state.error ? `<div class="error">${esc(state.error)}</div>` : ''}
          ${contenido}
        </main>
      </div>
      ${state.pop === 'bell' ? popNotificaciones() : ''}
      ${state.pop === 'user' ? popUsuario() : ''}
      ${state.toast ? `<div class="toast">${esc(state.toast)}</div>` : ''}
    </div>`;
}

function popUsuario() {
  return `<div class="pop user">
    <div class="note"><strong>${esc(state.user.nombre)}</strong><br><span class="small">${esc(state.user.correo)}</span><br><span class="small">${esc(state.user.rol)}</span></div>
    <button class="item" data-action="logout">Cerrar sesión</button>
  </div>`;
}

function popNotificaciones() {
  const items = (state.notificaciones || []).map((item) => `
    <div class="note ${item.Leida ? '' : 'unread'}">
      <strong>${esc(item.Titulo)}</strong>
      <div class="small">${esc(item.Mensaje)}</div>
      <div class="small muted">${esc(fmt(item.Fecha))}</div>
    </div>`).join('') || '<div class="note">No hay notificaciones.</div>';
  return `<div class="pop">${items}<button class="item" data-action="leer">Marcar como leídas</button></div>`;
}

function viewLogin() {
  return `<div class="auth-wrap"><header class="topbar"><div class="brand">${iconLogo()} AURA DBA</div></header>
    <div class="auth-card">
      <h1>Iniciar sesión</h1>
      <p class="lead">Administración de la agencia de viajes sobre SQL Server.</p>
      ${state.error ? `<div class="error">${esc(state.error)}</div>` : ''}
      <form data-form="login">
        <label>Correo<input name="correo" type="email" autocomplete="username" required value="brandon.florez@tec.tijuana.edu.mx"></label>
        <label>Contraseña<input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn" type="submit">Entrar</button>
      </form>
      <div class="links" style="margin-top:12px">
        <button type="button" data-screen="registro">Crear cuenta</button>
        <button type="button" data-screen="recuperar">Recuperar contraseña</button>
      </div>
      <div class="hint"><strong>Cuenta del equipo</strong>brandon.florez@tec.tijuana.edu.mx<br>Contraseña inicial: Aura#2026</div>
    </div></div>`;
}

function viewRegistro() {
  return `<div class="auth-wrap"><header class="topbar"><div class="brand">${iconLogo()} AURA DBA</div></header>
    <div class="auth-card">
      <h1>Crear cuenta</h1>
      ${state.error ? `<div class="error">${esc(state.error)}</div>` : ''}
      <form data-form="registro">
        <label>Nombre<input name="nombre" required></label>
        <label>Correo<input name="correo" type="email" required></label>
        <label>Contraseña<input name="password" type="password" minlength="8" required></label>
        <button class="btn" type="submit">Registrar</button>
      </form>
      <div class="links" style="margin-top:12px"><button type="button" data-screen="login">Ya tengo cuenta</button></div>
    </div></div>`;
}

function viewRecuperar() {
  return `<div class="auth-wrap"><header class="topbar"><div class="brand">${iconLogo()} AURA DBA</div></header>
    <div class="auth-card">
      <h1>Recuperar contraseña</h1>
      ${state.error ? `<div class="error">${esc(state.error)}</div>` : ''}
      ${state.temporal ? `<div class="hint"><strong>Contraseña temporal</strong>${esc(state.temporal)}<br>${esc(state.aviso || '')}</div>` : ''}
      <form data-form="recuperar">
        <label>Correo<input name="correo" type="email" required></label>
        <button class="btn" type="submit">Generar contraseña</button>
      </form>
      <div class="links" style="margin-top:12px"><button type="button" data-screen="login">Volver</button></div>
    </div></div>`;
}

function viewOverview() {
  const overview = state.overview;
  if (!overview) return '<div class="panel">Cargando telemetría…</div>';
  const tags = (overview.etiquetas || []).map((tag) => `<span class="tag" style="background:${esc(tag.color)};color:${tagColor(tag.color)}">[${esc(tag.nombre)}]</span>`).join('');
  const memPct = overview.memoriaTotalMb ? (overview.memoriaUsadaMb / overview.memoriaTotalMb) * 100 : 0;
  const diskPct = overview.discoTotalGb ? (overview.discoUsadoGb / overview.discoTotalGb) * 100 : 0;
  const barra = (key, etiqueta, pct, valor, dataVal) => `
    <div class="stat">
      <div class="stat-bar" data-bar="${key}" style="width:max(${Math.max(8, Math.min(100, pct || 0))}%, 9.2rem)">${esc(etiqueta)}</div>
      <span class="stat-val" data-${dataVal}>${esc(valor)}</span>
    </div>`;
  const charts = chartsHtml(overview.serie || [], overview.datosMb, overview.logMb);
  const advertencias = (overview.advertencias || []).map((item) => `<li>${esc(item)}</li>`).join('');
  return `
    <div class="page-title">${icon('db')} SQL SERVER | OVERVIEW</div>
    <section class="panel">
      <div class="panel-head">
        <div class="info-title">Information | ${esc(overview.alias)}</div>
        ${tags}
      </div>
      <div class="overview-grid">
        <div>
          <div class="estado" data-estado>${estadoHtml(overview)}</div>
          <table class="info-table">
            <tr><th>Instancia</th><td>${esc(overview.nombreInstancia)}</td></tr>
            <tr><th>Sistema Operativo</th><td>${esc(overview.sistemaOperativo || '—')}</td></tr>
            <tr><th>Motor y Versión</th><td>${esc(overview.motor || '—')}</td></tr>
            <tr><th>Host</th><td>${esc(overview.hostLogico || overview.host)}</td></tr>
            <tr><th>Dirección IP</th><td>${esc(overview.direccionIp || '—')}</td></tr>
            <tr><th>Hora de Arranque</th><td>${esc(fmt(overview.horaArranque))}</td></tr>
            <tr><th>Último Latido</th><td data-latido>${esc(relativo(overview.ultimoLatido))}</td></tr>
          </table>
        </div>
        <div class="health-col">
          <div class="pie-box">
            <div class="health-name">Health Score</div>
            <div class="pie" data-pie style="background:${pieFondo(overview)}"></div>
            <div class="pie-un" data-unhealthy>Unhealthy<br>${esc(overview.unhealthy)}%</div>
            <div class="pie-he" data-healthy>Healthy<br>${esc(overview.salud)}%</div>
          </div>
          <div class="stats">
            <h3>Statistics</h3>
            ${barra('cpu', 'Procesador', overview.cpu, overview.cpu == null ? '—' : `${trimNum(overview.cpu)}%`, 'cpu')}
            ${barra('mem', 'Memoria', memPct, capacidad(overview.memoriaUsadaMb / 1024, overview.memoriaTotalMb / 1024), 'mem')}
            ${barra('disk', 'Almacenamiento', diskPct, capacidad(overview.discoUsadoGb, overview.discoTotalGb), 'disk')}
          </div>
        </div>
      </div>
      ${overview.ultimoError ? `<div class="error" style="margin-top:12px">${esc(overview.ultimoError)}</div>` : ''}
      <div class="conn-note">Instancia enrolada: ${esc(overview.host)}:${esc(overview.puerto)} · ${esc(overview.formula)}</div>
    </section>
    <div class="grid-2">
      <section class="panel"><h2>Espacio asignado</h2>${charts.espacio}</section>
      <section class="panel"><h2>Procesador en el tiempo</h2>${charts.cpu}</section>
    </div>
    <section class="panel">
      <h2>Advertencias y predicciones</h2>
      ${advertencias ? `<ul>${advertencias}</ul>` : '<p class="muted">Sin advertencias activas con el histórico capturado.</p>'}
      <p class="small muted">Muestras de disco: ${esc(overview.proyeccion.muestras)}. Pendiente: ${esc(overview.proyeccion.pendienteGbDia)} GB/día.</p>
    </section>`;
}

function chartsHtml(serie, datosMb, logMb) {
  const total = (Number(datosMb) || 0) + (Number(logMb) || 0) || 1;
  const datosPct = ((Number(datosMb) || 0) / total) * 100;
  const logPct = 100 - datosPct;
  const espacio = `<div class="stack"><span class="datos" style="width:${datosPct}%">Datos ${trimNum(datosMb || 0)} MB</span><span class="log" style="width:${logPct}%">Log ${trimNum(logMb || 0)} MB</span></div>`;
  if (!serie || serie.length < 2) {
    return { espacio, cpu: '<p class="muted">El colector está guardando las primeras muestras.</p>' };
  }
  const width = 560;
  const height = 160;
  const pad = 18;
  const max = Math.max(...serie.map((punto) => punto.cpu), 1);
  const coords = serie.map((punto, index) => {
    const x = pad + (index * (width - pad * 2)) / (serie.length - 1);
    const y = height - pad - (punto.cpu / max) * (height - pad * 2);
    return `${x},${y}`;
  }).join(' ');
  const cpu = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Uso de procesador">
    <polyline fill="none" stroke="#4a7ff7" stroke-width="3" points="${coords}"></polyline>
  </svg><p class="small muted">Último punto: ${esc(trimNum(serie[serie.length - 1].cpu))} %</p>`;
  return { espacio, cpu };
}

function viewInstancias() {
  const filas = state.instancias.map((item) => `
    <tr>
      <td>${esc(item.alias)}<div class="small muted">${esc(item.hostLogico || '')}</div></td>
      <td>${esc(item.motor || '')}<div class="small">${esc(item.edicion || item.version || '')}</div></td>
      <td>${esc(item.numeroBases ?? '—')}</td>
      <td>${esc(item.salud)}%</td>
      <td>${esc(fmt(item.ultimoChequeo))}</td>
      <td>${esc(item.host)}:${esc(item.puerto)}</td>
      <td class="actions">
        ${admin() ? `<button class="btn ghost small" data-action="editar-instancia" data-id="${item.id}">Editar</button>
        <button class="btn ghost small" data-action="monitoreo" data-id="${item.id}" data-activo="${item.monitoreoActivo ? '0' : '1'}">${item.monitoreoActivo ? 'Pausar' : 'Reanudar'}</button>
        <button class="btn danger small" data-action="baja-instancia" data-id="${item.id}">Quitar</button>` : ''}
      </td>
    </tr>`).join('');
  return `
    <div class="page-title">Instancias enroladas</div>
    <section class="panel">
      <div class="table-wrap"><table class="data">
        <thead><tr><th>Alias</th><th>Motor y edición</th><th>Bases</th><th>Salud</th><th>Último chequeo</th><th>Conexión</th><th></th></tr></thead>
        <tbody>${filas}</tbody>
      </table></div>
    </section>
    ${admin() ? `<section class="panel"><h2>${state.editInst ? `Editar ${esc(state.editInst.alias)}` : 'Enrolar una instancia'}</h2>${formInstancia(state.editInst)}${state.editInst ? '<button class="btn ghost" type="button" data-action="cancelar-edicion">Cancelar</button>' : ''}</section>` : ''}`;
}

function opcion(valor, actual, etiqueta) {
  const selected = String(actual) === String(valor) ? ' selected' : '';
  return `<option value="${esc(valor)}"${selected}>${esc(etiqueta || valor)}</option>`;
}

function formInstancia(inst) {
  const edit = !!inst;
  const tags = edit ? (inst.etiquetas || []).map((tag) => tag.nombre).join(', ') : '';
  return `<form data-form="${edit ? 'editar-instancia' : 'enroll'}">
    ${edit ? `<input type="hidden" name="id" value="${esc(inst.id)}">` : ''}
    <div class="row-2">
      <label>Alias<input name="alias" required placeholder="Agencia_Viajes_QA" value="${edit ? esc(inst.alias) : ''}"></label>
      <label>Nombre de instancia<input name="nombreInstancia" value="${esc(edit ? inst.nombreInstancia : 'MSSQLSERVER')}"></label>
      <label>Servidor<input name="host" required placeholder="localhost" value="${edit ? esc(inst.host) : ''}"></label>
      <label>Puerto<input name="puerto" type="number" value="${esc(edit ? inst.puerto : 1433)}" required></label>
      <label>Host lógico<input name="hostLogico" placeholder="SRV-TEC-DB03" value="${edit ? esc(inst.hostLogico || '') : ''}"></label>
      <label>Dirección IP<input name="direccionIp" placeholder="192.168.1.70" value="${edit ? esc(inst.direccionIp || '') : ''}"></label>
      <label>Plataforma<select name="plataforma">${['on-premise', 'nube', 'contenedor'].map((item) => opcion(item, edit ? inst.plataforma : 'on-premise')).join('')}</select></label>
      <label>Modo de acceso<select name="modoAcceso">${['directo', 'vpn', 'gateway'].map((item) => opcion(item, edit ? inst.modoAcceso : 'directo')).join('')}</select></label>
      <label>Autenticación<select name="tipoAutenticacion">${opcion('sql', edit ? inst.tipoAutenticacion : 'sql', 'SQL Server')}${opcion('windows', edit ? inst.tipoAutenticacion : 'sql', 'Windows')}</select></label>
      <label>Motor<input name="motor" value="${esc(edit ? (inst.motor || 'SQL Server') : 'SQL Server 2025')}"></label>
      <label>Usuario SQL<input name="usuario" placeholder="aura_app" value="${edit ? esc(inst.usuarioSql || '') : ''}"></label>
      <label>Contraseña<input name="contrasena" type="password" placeholder="${edit ? 'Vacía para conservar la actual' : ''}"></label>
      <label>Sistema operativo<input name="sistemaOperativo" placeholder="Windows Server 2025" value="${edit ? esc(inst.sistemaOperativo || '') : ''}"></label>
      <label>Credencial del SO<input name="credencialSo" placeholder="Opcional" value="${edit ? esc(inst.credencialSo || '') : ''}"></label>
    </div>
    <label>Etiquetas (separadas por coma)<input name="etiquetas" placeholder="Producción, Crítico" value="${esc(tags)}"></label>
    <div class="checks">
      <label><input type="checkbox" name="cifrado" ${!edit || inst.cifrado ? 'checked' : ''}> Cifrado de conexión</label>
      <label><input type="checkbox" name="confiarCertificado" ${!edit || inst.confiarCertificado ? 'checked' : ''}> Confiar en el certificado</label>
    </div>
    <button class="btn" type="submit">${edit ? 'Guardar cambios' : 'Enrolar'}</button>
  </form>`;
}

function viewBases() {
  const data = state.data || { bases: [] };
  const filas = (data.bases || []).map((base) => `
    <tr>
      <td><button class="btn ghost small" data-go="base" data-arg="${esc(base.nombre)}">${esc(base.nombre)}</button></td>
      <td>${esc(base.recuperacion)}</td>
      <td>${esc(base.estado)}</td>
      <td>${esc(base.tamanoMb)} MB</td>
      <td>${esc(base.memoriaMb)} MB</td>
      <td>${esc(base.cpuPct)} %</td>
      <td>${esc(base.ioStallMs)} ms</td>
      <td>${esc(base.clasificacion)}</td>
      <td>${base.excluida ? 'Sí' : 'No'}</td>
      <td class="actions">
        <button class="btn ghost small" data-action="favorito" data-base="${esc(base.nombre)}">Favorito</button>
        ${admin() && !base.plataforma ? `
          <button class="btn ghost small" data-action="copiar" data-base="${esc(base.nombre)}">Copiar</button>
          <button class="btn ghost small" data-action="snapshot" data-base="${esc(base.nombre)}">Snapshot</button>
          <button class="btn ghost small" data-action="excluir" data-base="${esc(base.nombre)}" data-on="${base.excluida ? '0' : '1'}">${base.excluida ? 'Incluir' : 'Excluir'}</button>` : ''}
      </td>
    </tr>`).join('');
  return `<div class="page-title">Bases de datos</div>
    ${data.aviso ? `<div class="error">${esc(data.aviso)}</div>` : ''}
    <section class="panel"><div class="table-wrap"><table class="data">
      <thead><tr><th>Nombre</th><th>Recuperación</th><th>Estado</th><th>Tamaño</th><th>Memoria</th><th>CPU</th><th>IO stall</th><th>Clasificación</th><th>Excluida</th><th></th></tr></thead>
      <tbody>${filas || '<tr><td colspan="10">No hay bases de usuario.</td></tr>'}</tbody>
    </table></div></section>`;
}

function viewBase() {
  const data = state.data || { bases: [], archivos: [] };
  const base = (data.bases || []).find((item) => item.nombre === state.arg);
  if (!base) return `<div class="panel">No se encontró ${esc(state.arg)}.</div>`;
  const files = (data.archivos || []).map((file) => `<tr><td>${esc(file.Logico)}</td><td>${esc(file.Tipo)}</td><td>${esc(file.Mb)} MB</td><td>${esc(file.Fisico)}</td></tr>`).join('');
  return `<div class="page-title">${icon('db')} ${esc(base.nombre)}</div>
    <section class="panel">
      <p>Estado ${esc(base.estado)} · recuperación ${esc(base.recuperacion)} · clasificación ${esc(base.clasificacion)}</p>
      <p>Tamaño ${esc(base.tamanoMb)} MB (datos ${esc(base.datosMb)} / log ${esc(base.logMb)})</p>
      <div class="table-wrap"><table class="data"><thead><tr><th>Lógico</th><th>Tipo</th><th>Tamaño</th><th>Archivo</th></tr></thead><tbody>${files}</tbody></table></div>
      ${admin() && !base.plataforma ? `<form data-form="mover" style="margin-top:14px">
        <input type="hidden" name="base" value="${esc(base.nombre)}">
        <label>Nueva carpeta para los archivos<input name="directorio" placeholder="D:\\SQLData" required></label>
        <button class="btn" type="submit">Mover archivos</button>
      </form>
      <form data-form="clasificar" style="margin-top:14px">
        <input type="hidden" name="base" value="${esc(base.nombre)}">
        <label>Clasificación de datos<select name="nivel">
          ${['Pública', 'Interna', 'Confidencial', 'Restringida'].map((nivel) => `<option ${base.clasificacion === nivel ? 'selected' : ''}>${nivel}</option>`).join('')}
        </select></label>
        <button class="btn ghost" type="submit">Guardar clasificación</button>
      </form>` : ''}
    </section>`;
}

function textoProyeccion(proy) {
  if (!proy || proy.muestras < 2) {
    return 'El colector todavía no tiene dos lecturas de disco. En cuanto las guarde, aquí aparece la pendiente.';
  }
  if (!proy.suficiente) {
    return `Hay ${proy.muestras} muestras, en un intervalo todavía corto. La proyección se calcula al cumplir 15 minutos de histórico, para no convertir una variación de segundos en una fecha de saturación.`;
  }
  if (proy.diasParaLlenar && proy.diasParaLlenar > 0) {
    return `Con ${proy.muestras} muestras, el disco crece ${proy.pendienteGbDia} GB por día. A ese ritmo el espacio libre se agota en unos ${proy.diasParaLlenar} días.`;
  }
  return `Con ${proy.muestras} muestras, la pendiente es ${proy.pendienteGbDia} GB por día. El ritmo actual mantiene el disco dentro del horizonte medido.`;
}

function viewCapacidad() {
  const data = state.data;
  const recursos = data && Array.isArray(data.recursos) ? data.recursos : null;
  if (!recursos) return '<div class="panel">Calculando capacidad…</div>';
  const cards = recursos.map((recurso) => `
    <article class="cap-card">
      <h3><span class="luz ${esc(recurso.semaforo)}"></span>${esc(recurso.nombre)}</h3>
      <dl>
        <dt>Disponible</dt><dd>${esc(recurso.disponible)}</dd>
        <dt>Utilizado</dt><dd>${esc(recurso.utilizado)}</dd>
        <dt>Ideal a tener</dt><dd>${esc(recurso.ideal)}</dd>
        <dt>Latencia</dt><dd><span class="luz ${esc(recurso.semaforoLatencia)}"></span>${esc(recurso.latencia)}</dd>
      </dl>
      <div class="cap-meter" aria-hidden="true"><span style="width:${Math.max(0, Math.min(100, Number(recurso.usoPct) || 0))}%"></span></div>
    </article>`).join('');
  return `<div class="page-title">Planeación de capacidad</div>
    <section class="panel">
      <p class="muted">Para cada recurso se compara lo disponible, lo que está en uso y la holgura recomendada. El color marca el nivel de riesgo.</p>
      <div class="cap-grid">${cards}</div>
    </section>
    <section class="panel">
      <h2>Proyección de almacenamiento</h2>
      <p>${esc(textoProyeccion(data.proyeccion))}</p>
    </section>`;
}

function viewConsultas() {
  const filas = ((state.data && state.data.analisis) || []).map((row) => `
    <tr>
      <td>${esc(row.Identificador)}</td>
      <td>${esc(row.NombreObjeto)}</td>
      <td>${esc(row.BaseDatos)}</td>
      <td>${esc(row.MejoraPct)} %</td>
      <td>${esc(fmt(row.FechaAnalisis))}</td>
      <td>${esc(row.Hallazgo)}</td>
    </tr>`).join('');
  return `<div class="page-title">Consultas optimizadas</div>
    <section class="panel">
      <button class="btn" data-action="analizar">Analizar ahora</button>
      <div class="table-wrap" style="margin-top:12px"><table class="data">
        <thead><tr><th>Identificador</th><th>Objeto</th><th>Base de datos</th><th>Mejora estimada</th><th>Fecha</th><th>Recomendación</th></tr></thead>
        <tbody>${filas || '<tr><td colspan="6">Todavía no hay un análisis. Ejecuta el barrido de procedimientos e índices faltantes.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

function viewRespaldos() {
  const rows = (state.data && state.data.respaldos) || [];
  const tabla = (lista) => lista.map((row) => `
    <tr>
      <td>${esc(row.BaseDatos)}</td><td>${esc(row.Tipo)}</td><td>${esc(row.Destino)}</td>
      <td>${esc(row.Estado)}</td><td>${esc(row.Solicitante || '—')}</td><td>${esc(fmt(row.FechaSolicitud))}</td>
      <td>${esc(row.Ruta || row.Error || '')}</td>
      <td>${admin() && row.Estado === 'completado' ? `<button class="btn small" data-action="restaurar" data-id="${row.Id}">Restaurar</button>` : ''}</td>
    </tr>`).join('');
  const head = '<tr><th>Base</th><th>Tipo</th><th>Destino</th><th>Estado</th><th>Solicitó</th><th>Fecha</th><th>Detalle</th><th></th></tr>';
  const activas = rows.filter((row) => row.Estado === 'activo');
  const completados = rows.filter((row) => row.Estado === 'completado').length;
  const tasa = rows.length ? Math.round((completados / rows.length) * 1000) / 10 : 0;
  const porTipo = rows.reduce((map, row) => {
    const tipo = row.Tipo || 'otro';
    map[tipo] = (map[tipo] || 0) + 1;
    return map;
  }, {});
  const ultimoOk = rows.find((row) => row.Estado === 'completado');
  const ultimoErr = rows.find((row) => row.Estado === 'error');
  return `<div class="page-title">Backup & Recovery</div>
    ${admin() ? `<section class="panel"><h2>Nuevo respaldo</h2>
      <form data-form="backup">
        <div class="row-2">
          <label>Base de datos<input name="baseDatos" required placeholder="BD_Vuelos"></label>
          <label>Tipo<select name="tipo"><option value="completo">Completo</option><option value="diferencial">Diferencial</option><option value="log">De log</option></select></label>
          <label>Destino<select name="destino"><option value="local">Almacenamiento local</option><option value="remoto">Ruta remota</option></select></label>
          <label>Ruta remota<input name="ruta" placeholder="\\\\servidor\\backups"></label>
        </div>
        <div class="checks">
          <label><input type="checkbox" name="compresion"> Compresión</label>
          <label><input type="checkbox" name="truncarLog"> Truncar log</label>
          <label><input type="checkbox" name="soloCopia"> Solo copia</label>
          <label><input type="checkbox" name="cifrado"> Cifrado</label>
        </div>
        <button class="btn" type="submit">Ejecutar respaldo</button>
      </form>
    </section>` : ''}
    ${admin() ? `<label class="checks"><input type="checkbox" data-en-linea checked> Dejar en línea. Si lo quitas, la base queda en RESTORING para aplicar un log después.</label>` : ''}
    <section class="panel"><h2>Activas</h2><div class="table-wrap"><table class="data"><thead>${head}</thead><tbody>${tabla(activas) || '<tr><td colspan="8">No hay operaciones en curso.</td></tr>'}</tbody></table></div></section>
    <section class="panel"><h2>Historial</h2><div class="table-wrap"><table class="data"><thead>${head}</thead><tbody>${tabla(rows) || '<tr><td colspan="8">Sin respaldos.</td></tr>'}</tbody></table></div>
      ${admin() ? `<form data-form="limpiar" style="margin-top:12px"><label>Limpiar completados con más de <input name="dias" type="number" value="15" min="1" style="width:80px"> días</label><button class="btn ghost" type="submit">Limpiar</button></form>` : ''}
    </section>
    <section class="panel"><h2>Insight</h2>
      <div class="cards">
        <article class="cap-card"><h3>Tasa de éxito</h3><p class="big">${esc(tasa)}%</p><p class="small">${esc(completados)} de ${esc(rows.length)} completados</p></article>
        <article class="cap-card"><h3>Por tipo</h3><p class="small">Completo: ${esc(porTipo.completo || 0)}</p><p class="small">Diferencial: ${esc(porTipo.diferencial || 0)}</p><p class="small">Log: ${esc(porTipo.log || 0)}</p></article>
        <article class="cap-card"><h3>Último completado</h3>${ultimoOk ? `<p>${esc(ultimoOk.BaseDatos)} · ${esc(ultimoOk.Tipo)}</p><p class="small">${esc(fmt(ultimoOk.FechaFin || ultimoOk.FechaSolicitud))}</p><p class="small muted">${esc(ultimoOk.Ruta || '')}</p>` : '<p class="muted">Todavía no hay un respaldo completado.</p>'}</article>
        <article class="cap-card"><h3>Último error</h3>${ultimoErr ? `<p>${esc(ultimoErr.BaseDatos)} · ${esc(ultimoErr.Tipo)}</p><p class="small">${esc(fmt(ultimoErr.FechaFin || ultimoErr.FechaSolicitud))}</p><p class="small">${esc(ultimoErr.Error || 'Sin mensaje')}</p>` : '<p class="muted">Sin errores registrados.</p>'}</article>
      </div>
    </section>`;
}

function viewAlertas() {
  const filas = ((state.data && state.data.alertas) || []).map((row) => `
    <tr><td>${esc(row.Origen)}</td><td>${esc(row.CodigoError)}</td><td>${esc(fmt(row.Fecha))}</td><td>${esc(row.Severidad)}</td><td>${esc(row.Mensaje)}</td></tr>
  `).join('');
  return `<div class="page-title">Errores y alertas severas</div>
    <section class="panel">
      <form data-form="buscar-alerta"><label>Buscar<input name="q" value="${esc((state.data && state.data.q) || '')}" placeholder="código, origen o texto"></label><button class="btn" type="submit">Filtrar</button></form>
      <div class="table-wrap" style="margin-top:12px"><table class="data">
        <thead><tr><th>Origen</th><th>Identificador</th><th>Fecha</th><th>Severidad</th><th>Mensaje</th></tr></thead>
        <tbody>${filas || '<tr><td colspan="5">No hay alertas con ese filtro.</td></tr>'}</tbody>
      </table></div>
    </section>`;
}

function viewTrazas() {
  const filas = ((state.data && state.data.trazas) || []).map((row) => `
    <tr>
      <td>${esc(row.origen)}</td><td>${esc(row.Evento || row.evento)}</td><td>${esc(row.BaseDatos || row.baseDatos)}</td>
      <td>${esc(row.Objeto || row.objeto)}</td><td>${esc(row.LoginName || row.loginName || '—')}</td>
      <td>${esc(fmt(row.Fecha || row.fecha))}</td><td>${esc(row.Detalle || row.detalle)}</td>
    </tr>`).join('');
  return `<div class="page-title">Análisis de trazas</div>
    <section class="panel"><div class="table-wrap"><table class="data">
      <thead><tr><th>Origen</th><th>Evento</th><th>Base</th><th>Objeto</th><th>Login</th><th>Fecha</th><th>Detalle</th></tr></thead>
      <tbody>${filas || '<tr><td colspan="7">Sin eventos correlacionados.</td></tr>'}</tbody>
    </table></div></section>`;
}

function viewDesempeno() {
  const data = state.data || { serie: [], pesadas: [] };
  const chart = chartsHtml(data.serie || [], 0, 0);
  const filas = (data.pesadas || []).map((row) => `
    <tr><td>${esc(row.BaseDatos)}</td><td>${esc(row.Ejecuciones)}</td><td>${esc(row.CpuMs)}</td><td>${esc(row.ElapsedMs)}</td><td>${esc(row.Lecturas)}</td><td>${esc(row.Texto)}</td></tr>
  `).join('');
  return `<div class="page-title">Desempeño</div>
    <section class="panel"><h2>CPU capturado</h2>${chart.cpu}</section>
    <section class="panel"><h2>Consultas por tiempo de CPU</h2><div class="table-wrap"><table class="data">
      <thead><tr><th>Base</th><th>Ejecuciones</th><th>CPU ms</th><th>Duración ms</th><th>Lecturas</th><th>Texto</th></tr></thead>
      <tbody>${filas || '<tr><td colspan="6">Sin estadísticas todavía.</td></tr>'}</tbody>
    </table></div></section>`;
}

function donaRoles(admins, usuarios) {
  const total = admins + usuarios;
  const circunferencia = 2 * Math.PI * 42;
  const tramoAdmin = total ? (circunferencia * admins) / total : 0;
  const tramoUsuario = total ? circunferencia - tramoAdmin : 0;
  const arco = (color, largo, offset) => largo > 0
    ? `<circle cx="60" cy="60" r="42" fill="none" stroke="${color}" stroke-width="16" stroke-dasharray="${largo} ${circunferencia}" stroke-dashoffset="${offset}" transform="rotate(-90 60 60)"></circle>`
    : '';
  return `<section class="panel"><h2>Distribución de roles</h2><div class="dona-wrap">
    <svg class="dona" viewBox="0 0 120 120" role="img" aria-label="Distribución de roles">
      ${total ? '' : '<circle cx="60" cy="60" r="42" fill="none" stroke="#d9d9d9" stroke-width="16"></circle>'}
      ${arco('#7EB6FF', tramoUsuario, -tramoAdmin)}
      ${arco('#498471', tramoAdmin, 0)}
      <text x="60" y="56" text-anchor="middle">${total}</text>
      <text x="60" y="74" text-anchor="middle" class="dona-sub">cuentas</text>
    </svg>
    <div class="dona-leyenda">
      <span><i class="swatch" style="background:#498471"></i> Administrador ${esc(admins)}</span>
      <span><i class="swatch" style="background:#7EB6FF"></i> Usuario ${esc(usuarios)}</span>
    </div>
  </div></section>`;
}

function viewSecurity() {
  if (!admin()) {
    const filas = ((state.bitacora && state.bitacora.bitacora) || []).map((row) => `
      <tr><td>${esc(fmt(row.Fecha))}</td><td>${esc(row.Accion)}</td><td>${esc(row.Detalle || '')}</td></tr>`).join('');
    return `<div class="page-title">Security</div><section class="panel"><h2>Tu bitácora</h2><table class="data"><tbody>${filas}</tbody></table></section>`;
  }
  const users = (state.data && state.data.usuarios) || [];
  const instancias = (state.data && state.data.instancias) || [];
  const admins = users.filter((user) => user.Rol === 'Administrador').length;
  const activos = users.filter((user) => user.Activo).length;
  const filas = users.map((user) => `
    <tr>
      <td>${esc(user.Nombre)}<div class="small muted">${esc(user.Correo)}</div></td>
      <td>${esc(user.Rol)}</td>
      <td>${user.Activo ? 'Activa' : 'Deshabilitada'}</td>
      <td>${user.FechaExpiracion ? esc(String(user.FechaExpiracion).slice(0, 10)) : '—'}</td>
      <td>${esc((user.instancias || []).length)}</td>
      <td class="actions">
        <button class="btn ghost small" data-action="editar-usuario" data-id="${user.Id}">Editar</button>
        <button class="btn ghost small" data-action="reset-password" data-id="${user.Id}">Restablecer</button>
        <button class="btn danger small" data-action="eliminar-usuario" data-id="${user.Id}">Baja</button>
      </td>
    </tr>`).join('');
  const edit = state.editUser;
  const checks = instancias.map((inst) => `
    <label><input type="checkbox" name="instancia" value="${inst.Id}" ${(edit && edit.instancias || []).includes(inst.Id) ? 'checked' : ''}> ${esc(inst.Alias)}</label>
  `).join('');
  const bitas = ((state.bitacora && state.bitacora.bitacora) || []).map((row) => `
    <tr><td>${esc(fmt(row.Fecha))}</td><td>${esc(row.Nombre || '—')}</td><td>${esc(row.Accion)}</td><td>${esc(row.Detalle || '')}</td></tr>`).join('');
  const usuariosRol = users.length - admins;
  return `<div class="page-title">Security</div>
    ${donaRoles(admins, usuariosRol)}
    <div class="cards">
      <article class="cap-card"><h3>Credenciales</h3><p style="font-size:32px;margin:0">${esc(users.length)}</p><p class="small">Activas: ${esc(activos)}</p></article>
      <article class="cap-card"><h3>Administradores</h3><p style="font-size:32px;margin:0">${esc(admins)}</p></article>
      <article class="cap-card"><h3>Usuarios</h3><p style="font-size:32px;margin:0">${esc(users.length - admins)}</p></article>
    </div>
    <section class="panel"><div class="table-wrap"><table class="data">
      <thead><tr><th>Cuenta</th><th>Rol</th><th>Estado</th><th>Expira</th><th>Instancias</th><th></th></tr></thead>
      <tbody>${filas}</tbody>
    </table></div></section>
    <section class="panel"><h2>${edit ? 'Editar cuenta' : 'Nueva cuenta'}</h2>
      <form data-form="usuario">
        <input type="hidden" name="id" value="${edit ? edit.Id : ''}">
        <div class="row-2">
          <label>Nombre<input name="nombre" required value="${edit ? esc(edit.Nombre) : ''}"></label>
          <label>Correo<input name="correo" type="email" required value="${edit ? esc(edit.Correo) : ''}"></label>
          <label>Rol<select name="rol"><option ${edit && edit.Rol === 'Usuario' ? 'selected' : ''}>Usuario</option><option ${edit && edit.Rol === 'Administrador' ? 'selected' : ''}>Administrador</option></select></label>
          <label>Expiración<input name="fechaExpiracion" type="date" value="${edit && edit.FechaExpiracion ? esc(String(edit.FechaExpiracion).slice(0, 10)) : ''}"></label>
          ${edit ? '' : '<label>Contraseña<input name="password" type="password" minlength="8" required></label>'}
        </div>
        <div class="checks"><label><input type="checkbox" name="activo" ${!edit || edit.Activo ? 'checked' : ''}> Cuenta habilitada</label>${checks}</div>
        <button class="btn" type="submit">${edit ? 'Guardar cambios' : 'Crear usuario'}</button>
      </form>
    </section>
    <section class="panel"><h2>Bitácora de actividad</h2><div class="table-wrap"><table class="data">
      <thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Detalle</th></tr></thead><tbody>${bitas}</tbody>
    </table></div></section>`;
}

function viewGateway() {
  return `<div class="page-title">Gateway</div>
    <section class="panel">
      <h2>Probar conexión antes de enrolar</h2>
      <p class="muted">El cliente llega a SQL Server por este punto: valida cifrado, certificado, usuario y puerto sin guardar la instancia.</p>
      <form data-form="gateway">${formCamposGateway()}</form>
      ${state.gatewayResult ? `<div class="hint"><strong>${state.gatewayResult.ok ? 'Conexión aceptada' : 'Conexión rechazada'}</strong>${esc(state.gatewayResult.texto)}</div>` : ''}
    </section>`;
}

function formCamposGateway() {
  return `<div class="row-2">
      <label>Alias<input name="alias" required value="Prueba_gateway"></label>
      <label>Servidor<input name="host" required value="localhost"></label>
      <label>Puerto<input name="puerto" type="number" value="1433" required></label>
      <label>Plataforma<select name="plataforma"><option>on-premise</option><option>nube</option><option>contenedor</option></select></label>
      <label>Modo de acceso<select name="modoAcceso"><option value="gateway">gateway</option><option>directo</option><option>vpn</option></select></label>
      <label>Autenticación<select name="tipoAutenticacion"><option value="windows">Windows</option><option value="sql">SQL Server</option></select></label>
      <label>Usuario<input name="usuario" value=""></label>
      <label>Contraseña<input name="contrasena" type="password"></label>
    </div>
    <div class="checks">
      <label><input type="checkbox" name="cifrado" checked> Cifrado</label>
      <label><input type="checkbox" name="confiarCertificado" checked> Confiar en el certificado</label>
    </div>
    <button class="btn" type="submit">Probar conexión</button>`;
}

function viewSubscription() {
  const data = state.data || { configuracion: {}, instancias: [] };
  const cfg = data.configuracion || {};
  const filas = (data.instancias || []).map((inst) => `
    <tr><td>${esc(inst.Alias)}</td><td>${inst.MonitoreoActivo ? 'Cubierta' : 'Pausada'}</td><td>${esc(relativo(inst.UltimoLatido))}</td><td>${esc(inst.UltimoError || 'En seguimiento')}</td></tr>
  `).join('');
  return `<div class="page-title">Subscription</div>
    <section class="panel">
      <h2>${esc(cfg.plan || 'AURA Monitor')}</h2>
      <p>El plan académico cubre el latido, la retención de muestras y las instancias enroladas. No es un cobro: es el contrato de monitoreo del DBA.</p>
      ${admin() ? `<form data-form="suscripcion">
        <div class="row-2">
          <label>Retención de métricas (días)<input name="retencionDias" type="number" min="1" max="365" value="${esc(cfg.retencion_dias || 30)}"></label>
          <label>Latido (milisegundos)<input name="intervaloMs" type="number" min="2000" max="60000" step="1000" value="${esc(cfg.intervalo_latido_ms || 3000)}"></label>
        </div>
        <button class="btn" type="submit">Guardar plan</button>
      </form>` : ''}
      <div class="table-wrap" style="margin-top:12px"><table class="data">
        <thead><tr><th>Instancia</th><th>Cobertura</th><th>Latido</th><th>Nota</th></tr></thead>
        <tbody>${filas}</tbody>
      </table></div>
    </section>`;
}

function viewDocument() {
  const lista = ((state.data && state.data.documentos) || []).map((doc) => `
    <button data-go="document" data-arg="${esc(doc.id)}"><strong>${esc(doc.titulo)}</strong><div class="small muted">${esc(doc.resumen)}</div></button>
  `).join('');
  const cuerpo = state.doc ? `<section class="panel"><h2>${esc(state.doc.titulo)}</h2>${state.doc.html}</section>` : '';
  return `<div class="page-title">Document</div><section class="panel"><div class="doc-list">${lista}</div></section>${cuerpo}`;
}

function render() {
  if (!state.user) {
    const screen = state.screen || 'login';
    app.innerHTML = screen === 'registro' ? viewRegistro() : screen === 'recuperar' ? viewRecuperar() : viewLogin();
    return;
  }
  const views = {
    overview: viewOverview, instancias: viewInstancias, bases: viewBases, base: viewBase,
    capacidad: viewCapacidad, consultas: viewConsultas, respaldos: viewRespaldos,
    alertas: viewAlertas, trazas: viewTrazas, desempeno: viewDesempeno,
    security: viewSecurity, gateway: viewGateway, subscription: viewSubscription, document: viewDocument
  };
  const view = views[state.view] || viewOverview;
  app.innerHTML = shell(view());
}

function formData(form) {
  const data = {};
  new FormData(form).forEach((value, key) => {
    if (data[key] !== undefined) {
      data[key] = [].concat(data[key], value);
    } else {
      data[key] = value;
    }
  });
  form.querySelectorAll('input[type="checkbox"]').forEach((box) => {
    if (!box.name) return;
    if (box.name === 'instancia') return;
    data[box.name] = box.checked;
  });
  return data;
}

document.addEventListener('click', async (event) => {
  const screen = event.target.closest('[data-screen]');
  if (screen) { state.screen = screen.dataset.screen; state.error = ''; render(); return; }
  const go = event.target.closest('[data-go]');
  if (go && state.user) {
    if (go.dataset.inst) state.instanciaId = Number(go.dataset.inst);
    await abrir(go.dataset.go, go.dataset.arg || '');
    return;
  }
  const raw = event.target.closest('[data-go-raw]');
  if (raw) {
    const [view, arg] = raw.dataset.goRaw.split(':');
    await abrir(view, arg ? decodeURIComponent(arg) : '');
    return;
  }
  const action = event.target.closest('[data-action]');
  if (!action) {
    if (state.pop && !event.target.closest('.pop') && !event.target.closest('.icon-btn')) {
      state.pop = null;
      render();
    }
    return;
  }
  const name = action.dataset.action;
  try {
    if (name === 'bell') {
      state.notificaciones = (await api('/api/notificaciones')).notificaciones;
      state.pop = state.pop === 'bell' ? null : 'bell';
      render();
    } else if (name === 'user') {
      state.pop = state.pop === 'user' ? null : 'user';
      render();
    } else if (name === 'leer') {
      await api('/api/notificaciones/leer', { method: 'POST', body: {} });
      state.noLeidas = 0;
      state.pop = null;
      aviso('Notificaciones marcadas como leídas.');
    } else if (name === 'logout') {
      await api('/api/auth/logout', { method: 'POST', body: {} });
      state.user = null;
      state.screen = 'login';
      render();
    } else if (name === 'editar-instancia') {
      state.editInst = state.instancias.find((item) => item.id === Number(action.dataset.id)) || null;
      render();
    } else if (name === 'cancelar-edicion') {
      state.editInst = null;
      render();
    } else if (name === 'monitoreo') {
      await api(`/api/instancias/${action.dataset.id}/monitoreo`, { method: 'POST', body: { activo: action.dataset.activo === '1' } });
      applyPanel(await api('/api/panel'));
      aviso('Monitoreo actualizado.');
    } else if (name === 'baja-instancia') {
      if (!confirm('¿Quitar esta instancia del enrolamiento?')) return;
      await api(`/api/instancias/${action.dataset.id}`, { method: 'DELETE' });
      applyPanel(await api('/api/panel'));
      aviso('Instancia dada de baja.');
    } else if (name === 'analizar') {
      const result = await api(`/api/instancias/${state.instanciaId}/consultas/analizar`, { method: 'POST', body: {} });
      aviso(`Análisis listo: ${result.total} hallazgos.`);
      await abrir('consultas', '', false);
    } else if (name === 'copiar' || name === 'snapshot') {
      const result = await api(`/api/instancias/${state.instanciaId}/bases/${encodeURIComponent(action.dataset.base)}/${name === 'copiar' ? 'copiar' : 'snapshot'}`, { method: 'POST', body: {} });
      aviso(name === 'copiar' ? `Copia creada: ${result.base}` : `Snapshot creado: ${result.base}`);
      await abrir('bases', '', false);
    } else if (name === 'excluir') {
      await api(`/api/instancias/${state.instanciaId}/bases/${encodeURIComponent(action.dataset.base)}/excluir`, {
        method: 'POST', body: { excluir: action.dataset.on === '1' }
      });
      await abrir('bases', '', false);
    } else if (name === 'favorito') {
      await api('/api/favoritos', { method: 'POST', body: { instanciaId: state.instanciaId, nombreBase: action.dataset.base } });
      applyPanel(await api('/api/panel'));
      render();
    } else if (name === 'restaurar') {
      const caja = document.querySelector('[data-en-linea]');
      const enLinea = caja ? caja.checked : true;
      const avisoRestore = enLinea
        ? '¿Restaurar esta base y dejarla en línea?'
        : '¿Restaurar sin dejar la base en línea? Quedará en RESTORING para aplicar un log después.';
      if (!confirm(avisoRestore)) return;
      const result = await api(`/api/respaldos/${action.dataset.id}/restaurar`, { method: 'POST', body: { enLinea } });
      aviso(result.enLinea === false ? `${result.base} quedó lista para aplicar un log.` : `Restauración completada: ${result.base}`);
      await abrir('respaldos', '', false);
    } else if (name === 'editar-usuario') {
      state.editUser = state.data.usuarios.find((user) => user.Id === Number(action.dataset.id));
      render();
    } else if (name === 'reset-password') {
      const result = await api(`/api/usuarios/${action.dataset.id}/password`, { method: 'POST', body: {} });
      aviso(`Contraseña temporal: ${result.temporal}`);
    } else if (name === 'eliminar-usuario') {
      if (!confirm('¿Dar de baja esta cuenta?')) return;
      await api(`/api/usuarios/${action.dataset.id}`, { method: 'DELETE' });
      aviso('Cuenta eliminada.');
      await abrir('security', '', false);
    }
  } catch (error) {
    state.error = error.message;
    render();
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target.closest('form');
  if (!form) return;
  event.preventDefault();
  const data = formData(form);
  const kind = form.dataset.form;
  try {
    if (kind === 'login') {
      await api('/api/auth/login', { method: 'POST', body: data });
      location.hash = 'overview';
      await boot();
    } else if (kind === 'registro') {
      await api('/api/auth/registro', { method: 'POST', body: data });
      state.screen = 'login';
      state.error = '';
      state.toast = 'Cuenta creada. Ya puedes entrar.';
      render();
    } else if (kind === 'recuperar') {
      const result = await api('/api/auth/recuperar', { method: 'POST', body: data });
      state.temporal = result.temporal;
      state.aviso = result.aviso;
      state.error = '';
      render();
    } else if (kind === 'enroll' || kind === 'editar-instancia') {
      data.puerto = Number(data.puerto);
      data.etiquetas = String(data.etiquetas || '').split(',').map((nombre) => ({ nombre: nombre.trim() })).filter((tag) => tag.nombre);
      if (!data.contrasena) delete data.contrasena;
      if (kind === 'editar-instancia') {
        await api(`/api/instancias/${data.id}`, { method: 'PUT', body: data });
        state.editInst = null;
        applyPanel(await api('/api/panel'));
        aviso('Instancia actualizada.');
      } else {
        await api('/api/instancias', { method: 'POST', body: data });
        applyPanel(await api('/api/panel'));
        aviso('Instancia enrolada. El latido empezará enseguida.');
      }
    } else if (kind === 'backup') {
      let fallo = '';
      try {
        await api(`/api/instancias/${state.instanciaId}/respaldos`, { method: 'POST', body: data });
      } catch (error) {
        fallo = error.message;
      }
      await abrir('respaldos', '', false);
      if (fallo) {
        state.error = fallo;
        render();
      } else {
        aviso('Respaldo completado.');
      }
    } else if (kind === 'limpiar') {
      const result = await api(`/api/instancias/${state.instanciaId}/respaldos/limpiar`, { method: 'POST', body: { dias: Number(data.dias) } });
      aviso(`Limpieza: ${result.eliminados.length} respaldos.`);
      await abrir('respaldos', '', false);
    } else if (kind === 'mover') {
      if (!confirm('La base se pondrá fuera de línea mientras se mueven los archivos. ¿Continuar?')) return;
      await api(`/api/instancias/${state.instanciaId}/bases/${encodeURIComponent(data.base)}/mover`, {
        method: 'POST', body: { directorio: data.directorio, confirmar: true }
      });
      aviso('Archivos movidos y base en línea.');
      await abrir('base', data.base, false);
    } else if (kind === 'clasificar') {
      await api(`/api/instancias/${state.instanciaId}/bases/${encodeURIComponent(data.base)}/clasificacion`, {
        method: 'PUT', body: { nivel: data.nivel }
      });
      aviso('Clasificación actualizada.');
      await abrir('base', data.base, false);
    } else if (kind === 'buscar-alerta') {
      state.data = await api(`/api/instancias/${state.instanciaId}/alertas?q=${encodeURIComponent(data.q || '')}`);
      state.data.q = data.q || '';
      render();
    } else if (kind === 'usuario') {
      const instancias = [...form.querySelectorAll('input[name="instancia"]:checked')].map((box) => Number(box.value));
      const body = { ...data, instancias, activo: !!data.activo };
      if (data.id) await api(`/api/usuarios/${data.id}`, { method: 'PUT', body });
      else await api('/api/usuarios', { method: 'POST', body });
      state.editUser = null;
      aviso('Cuenta guardada.');
      await abrir('security', '', false);
    } else if (kind === 'gateway') {
      data.puerto = Number(data.puerto);
      try {
        const result = await api('/api/gateway/probar', { method: 'POST', body: data });
        state.gatewayResult = { ok: true, texto: `${result.Servidor} · ${result.Edicion} · ${result.Bases} bases` };
      } catch (error) {
        state.gatewayResult = { ok: false, texto: error.message };
      }
      render();
    } else if (kind === 'suscripcion') {
      await api('/api/suscripcion', { method: 'PUT', body: { retencionDias: Number(data.retencionDias), intervaloMs: Number(data.intervaloMs) } });
      aviso('Plan de monitoreo actualizado.');
      await abrir('subscription', '', false);
    }
  } catch (error) {
    state.error = error.message;
    render();
  }
});

document.addEventListener('change', (event) => {
  const select = event.target.closest('[data-change="instancia"]');
  if (!select) return;
  state.instanciaId = Number(select.value);
  abrir(state.view === 'base' ? 'bases' : state.view, '', false);
});

window.addEventListener('hashchange', () => {
  if (!state.user) return;
  const raw = decodeURIComponent((location.hash || '#overview').slice(1));
  const [view, arg] = raw.split(':');
  if (view === state.view && (arg || '') === state.arg) return;
  abrir(view || 'overview', arg || '', false);
});

boot();
