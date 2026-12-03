const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { sql, query, externalConfig } = require('./db');
const { encrypt } = require('./secrets');
const { desdeSql } = require('./fechas');
const { healthScore, semaforoUso, proyectarDisco } = require('./health');
const { refrescar } = require('./collector');
const docs = require('./docs');
const ops = require('./sqlops');

const TAGS = {
  'Producción': '#FFBD59',
  'Crítico': '#FF3030',
  'Datos Confidenciales': '#FFDE58',
  'Contingencia': '#7EB6FF'
};

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function cookieToken(req) {
  const raw = req.headers.cookie || '';
  const part = raw.split(';').map((item) => item.trim()).find((item) => item.startsWith('aura='));
  return part ? decodeURIComponent(part.slice(5)) : null;
}

function escribirSesion(res, token) {
  res.setHeader('Set-Cookie', `aura=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 12}`);
}

function borrarSesion(res) {
  res.setHeader('Set-Cookie', 'aura=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

function dayKeyFromSql(value) {
  const date = new Date(value);
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${p(date.getUTCMonth() + 1)}-${p(date.getUTCDate())}`;
}

function todayKey() {
  const date = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

async function bitacora(usuarioId, accion, detalle) {
  await query(`
    INSERT INTO dbo.Bitacora (UsuarioId, Accion, Detalle) VALUES (@u, @a, @d)
  `, {
    u: { type: sql.Int, value: usuarioId || null },
    a: { type: sql.NVarChar(80), value: accion },
    d: { type: sql.NVarChar(500), value: detalle ? String(detalle).slice(0, 500) : null }
  });
}

async function usuarioPorToken(token) {
  if (!token) return null;
  const found = await query(`
    SELECT u.Id, u.Nombre, u.Correo, u.Rol, u.Activo, u.FechaExpiracion
    FROM dbo.Sesiones s
    JOIN dbo.Usuarios u ON u.Id = s.UsuarioId
    WHERE s.Token = @t AND s.Expira > SYSDATETIME()
  `, { t: { type: sql.NVarChar(80), value: token } });
  const user = found.recordset[0];
  if (!user || !user.Activo) return null;
  if (user.FechaExpiracion && dayKeyFromSql(user.FechaExpiracion) < todayKey()) return null;
  const access = await query('SELECT InstanciaId FROM dbo.UsuarioInstancia WHERE UsuarioId = @id', {
    id: { type: sql.Int, value: user.Id }
  });
  user.instancias = access.recordset.map((row) => row.InstanciaId);
  user.esAdmin = user.Rol === 'Administrador';
  return user;
}

async function requireUser(req, res, next) {
  try {
    const user = await usuarioPorToken(cookieToken(req));
    if (!user) return res.status(401).json({ error: 'Inicia sesión para continuar.' });
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function requireAdmin(req, res, next) {
  if (!req.user.esAdmin) return res.status(403).json({ error: 'Esta acción está reservada al administrador.' });
  next();
}

async function cargarInstancia(id) {
  const found = await query('SELECT * FROM dbo.Instancias WHERE Id = @id', {
    id: { type: sql.Int, value: id }
  });
  return found.recordset[0] || null;
}

async function etiquetasDe(id) {
  const tags = await query('SELECT Nombre, Color FROM dbo.InstanciaEtiquetas WHERE InstanciaId = @id ORDER BY Id', {
    id: { type: sql.Int, value: id }
  });
  return tags.recordset.map((row) => ({ nombre: row.Nombre, color: row.Color }));
}

async function exigirInstancia(req, id) {
  const inst = await cargarInstancia(Number(id));
  if (!inst) throw httpError(404, 'La instancia no existe.');
  if (!req.user.esAdmin && !req.user.instancias.includes(inst.Id)) {
    throw httpError(403, 'No tienes acceso a esta instancia.');
  }
  return inst;
}

function ajustar(rows, campos) {
  return rows.map((row) => {
    const copia = { ...row };
    campos.forEach((campo) => {
      if (copia[campo]) copia[campo] = desdeSql(copia[campo]);
    });
    return copia;
  });
}

function estadoDe(inst) {
  if (!inst.MonitoreoActivo) return 'Pausado';
  if (inst.UltimoError) return 'Inactivo';
  const latido = desdeSql(inst.UltimoLatido);
  if (!latido) return 'Inactivo';
  const edad = Date.now() - latido.getTime();
  return edad < 20000 ? 'Activo' : 'Inactivo';
}

async function resumenInstancia(inst) {
  const etiquetas = await etiquetasDe(inst.Id);
  const memPct = inst.MemoriaTotalMb ? (inst.MemoriaUsadaMb / inst.MemoriaTotalMb) * 100 : 0;
  const diskPct = inst.DiscoTotalGb ? (inst.DiscoUsadoGb / inst.DiscoTotalGb) * 100 : 0;
  const alertas = await query(`
    SELECT COUNT(*) AS n FROM dbo.Alertas
    WHERE InstanciaId = @id AND Severidad = N'Alta' AND Fecha > DATEADD(HOUR, -24, SYSDATETIME())
  `, { id: { type: sql.Int, value: inst.Id } });
  const salud = healthScore({
    cpu: Number(inst.CpuPct) || 0,
    memPct,
    diskPct,
    alertasSeveras: alertas.recordset[0].n,
    ioStall: Number(inst.IoStallMs) || 0
  });
  return {
    id: inst.Id,
    alias: inst.Alias,
    nombreInstancia: inst.NombreInstancia,
    hostLogico: inst.HostLogico,
    host: inst.Host,
    puerto: inst.Puerto,
    direccionIp: inst.DireccionIP,
    plataforma: inst.Plataforma,
    modoAcceso: inst.ModoAcceso,
    tipoAutenticacion: inst.TipoAutenticacion,
    usuarioSql: inst.UsuarioSql,
    cifrado: !!inst.Cifrado,
    confiarCertificado: !!inst.ConfiarCertificado,
    credencialSo: inst.CredencialSo,
    sistemaOperativo: inst.SistemaOperativo,
    sistemaDetectado: inst.SistemaOperativoDetectado,
    motor: inst.Motor,
    version: inst.VersionMotor,
    edicion: inst.Edicion,
    horaArranque: desdeSql(inst.HoraArranque),
    ultimoChequeo: desdeSql(inst.UltimoChequeo),
    ultimoLatido: desdeSql(inst.UltimoLatido),
    ultimoError: inst.UltimoError,
    monitoreoActivo: !!inst.MonitoreoActivo,
    cpu: inst.CpuPct == null ? null : Number(inst.CpuPct),
    memoriaUsadaMb: inst.MemoriaUsadaMb,
    memoriaTotalMb: inst.MemoriaTotalMb,
    discoUsadoGb: inst.DiscoUsadoGb == null ? null : Number(inst.DiscoUsadoGb),
    discoTotalGb: inst.DiscoTotalGb == null ? null : Number(inst.DiscoTotalGb),
    ioStall: inst.IoStallMs == null ? null : Number(inst.IoStallMs),
    cpuCount: inst.CpuCount,
    numeroBases: inst.NumeroBases,
    datosMb: inst.DatosMb == null ? null : Number(inst.DatosMb),
    logMb: inst.LogMb == null ? null : Number(inst.LogMb),
    colaCpu: inst.ColaCpu == null ? null : Number(inst.ColaCpu),
    grantsPendientes: inst.GrantsPendientes,
    etiquetas,
    estado: estadoDe(inst),
    ...salud
  };
}

async function serieDe(id) {
  const rows = await query(`
    SELECT TOP 40 Fecha, CpuPct, MemoriaUsadaMb, MemoriaTotalMb, DiscoUsadoGb, DiscoTotalGb, DatosMb, LogMb
    FROM dbo.Metricas
    WHERE InstanciaId = @id
    ORDER BY Fecha DESC
  `, { id: { type: sql.Int, value: id } });
  return rows.recordset.reverse().map((row) => ({
    fecha: desdeSql(row.Fecha),
    cpu: Number(row.CpuPct),
    memoria: row.MemoriaTotalMb ? Math.round((row.MemoriaUsadaMb / row.MemoriaTotalMb) * 1000) / 10 : 0,
    discoGb: Number(row.DiscoUsadoGb),
    discoTotal: Number(row.DiscoTotalGb),
    datosMb: Number(row.DatosMb) || 0,
    logMb: Number(row.LogMb) || 0
  }));
}

function validarAlta(body) {
  const errores = [];
  if (!String(body.alias || '').trim()) errores.push('alias requerido');
  if (!String(body.host || '').trim()) errores.push('servidor requerido');
  const puerto = Number(body.puerto);
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) errores.push('puerto inválido');
  const tipo = String(body.tipoAutenticacion || '').toLowerCase();
  if (!['sql', 'windows'].includes(tipo)) errores.push('tipo de autenticación requerido');
  if (tipo === 'sql') {
    if (!String(body.usuario || '').trim()) errores.push('usuario requerido');
    if (!String(body.contrasena || '').trim() && !body.conservarSecreto) errores.push('contraseña requerida');
  }
  const plataforma = String(body.plataforma || '');
  if (!['on-premise', 'nube', 'contenedor'].includes(plataforma)) errores.push('plataforma requerida');
  const acceso = String(body.modoAcceso || '');
  if (!['directo', 'vpn', 'gateway'].includes(acceso)) errores.push('modo de acceso requerido');
  return errores;
}

async function guardarEtiquetas(instanciaId, etiquetas) {
  await query('DELETE FROM dbo.InstanciaEtiquetas WHERE InstanciaId = @id', {
    id: { type: sql.Int, value: instanciaId }
  });
  const lista = Array.isArray(etiquetas) ? etiquetas : [];
  for (const tag of lista) {
    const nombre = String(tag.nombre || tag || '').trim();
    if (!nombre) continue;
    const color = tag.color || TAGS[nombre] || '#D9D9D9';
    await query(`
      INSERT INTO dbo.InstanciaEtiquetas (InstanciaId, Nombre, Color) VALUES (@id, @n, @c)
    `, {
      id: { type: sql.Int, value: instanciaId },
      n: { type: sql.NVarChar(60), value: nombre.slice(0, 60) },
      c: { type: sql.NVarChar(20), value: String(color).slice(0, 20) }
    });
  }
}

async function noLeidas(usuarioId) {
  const count = await query(`
    SELECT COUNT(*) AS n FROM dbo.Notificaciones
    WHERE Leida = 0 AND (UsuarioId = @id OR UsuarioId IS NULL)
  `, { id: { type: sql.Int, value: usuarioId } });
  return count.recordset[0].n;
}

function mount(app) {
  app.post('/api/auth/login', wrap(async (req, res) => {
    const correo = String(req.body.correo || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!correo) return res.status(400).json({ error: 'usuario requerido' });
    if (!password) return res.status(400).json({ error: 'contraseña requerida' });
    const found = await query('SELECT * FROM dbo.Usuarios WHERE Correo = @c', {
      c: { type: sql.NVarChar(180), value: correo }
    });
    const user = found.recordset[0];
    const ok = user && bcrypt.compareSync(password, user.PasswordHash);
    if (!user || !ok) {
      await bitacora(user ? user.Id : null, 'login_fallido', correo);
      return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
    }
    if (!user.Activo) return res.status(403).json({ error: 'La cuenta está deshabilitada.' });
    if (user.FechaExpiracion && dayKeyFromSql(user.FechaExpiracion) < todayKey()) {
      return res.status(403).json({ error: 'La cuenta expiró. Pide al administrador que la renueve.' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    await query(`
      INSERT INTO dbo.Sesiones (Token, UsuarioId, Expira)
      VALUES (@t, @u, DATEADD(HOUR, 12, SYSDATETIME()))
    `, {
      t: { type: sql.NVarChar(80), value: token },
      u: { type: sql.Int, value: user.Id }
    });
    await bitacora(user.Id, 'login', 'Inicio de sesión');
    escribirSesion(res, token);
    res.json({ id: user.Id, nombre: user.Nombre, correo: user.Correo, rol: user.Rol });
  }));

  app.post('/api/auth/registro', wrap(async (req, res) => {
    const nombre = String(req.body.nombre || '').trim();
    const correo = String(req.body.correo || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!nombre) return res.status(400).json({ error: 'nombre requerido' });
    if (!correo || !correo.includes('@')) return res.status(400).json({ error: 'correo requerido' });
    if (password.length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });
    const dup = await query('SELECT 1 AS n FROM dbo.Usuarios WHERE Correo = @c', {
      c: { type: sql.NVarChar(180), value: correo }
    });
    if (dup.recordset.length) return res.status(409).json({ error: 'Ese correo ya está registrado.' });
    const hash = bcrypt.hashSync(password, 10);
    const insert = await query(`
      INSERT INTO dbo.Usuarios (Nombre, Correo, PasswordHash, Rol, Activo)
      OUTPUT INSERTED.Id AS Id
      VALUES (@n, @c, @h, N'Usuario', 1)
    `, {
      n: { type: sql.NVarChar(120), value: nombre },
      c: { type: sql.NVarChar(180), value: correo },
      h: { type: sql.NVarChar(200), value: hash }
    });
    const id = insert.recordset[0].Id;
    await query(`
      INSERT INTO dbo.UsuarioInstancia (UsuarioId, InstanciaId)
      SELECT @u, Id FROM dbo.Instancias
    `, { u: { type: sql.Int, value: id } });
    await bitacora(id, 'registro', correo);
    res.status(201).json({ ok: true });
  }));

  app.post('/api/auth/recuperar', wrap(async (req, res) => {
    const correo = String(req.body.correo || '').trim().toLowerCase();
    if (!correo) return res.status(400).json({ error: 'correo requerido' });
    const found = await query('SELECT Id FROM dbo.Usuarios WHERE Correo = @c', {
      c: { type: sql.NVarChar(180), value: correo }
    });
    if (!found.recordset.length) return res.status(404).json({ error: 'No hay una cuenta con ese correo.' });
    const temporal = `Aura-${crypto.randomBytes(4).toString('hex')}`;
    const hash = bcrypt.hashSync(temporal, 10);
    await query('UPDATE dbo.Usuarios SET PasswordHash = @h WHERE Id = @id', {
      h: { type: sql.NVarChar(200), value: hash },
      id: { type: sql.Int, value: found.recordset[0].Id }
    });
    await bitacora(found.recordset[0].Id, 'recuperar_contraseña', 'Se generó una contraseña temporal');
    res.json({
      ok: true,
      temporal,
      aviso: 'En un entorno con correo esto se enviaría por mensaje. Aquí se muestra una sola vez porque el laboratorio no tiene SMTP.'
    });
  }));

  app.post('/api/auth/logout', wrap(async (req, res) => {
    const token = cookieToken(req);
    const user = await usuarioPorToken(token);
    if (token) await query('DELETE FROM dbo.Sesiones WHERE Token = @t', { t: { type: sql.NVarChar(80), value: token } });
    if (user) await bitacora(user.Id, 'logout', 'Cierre de sesión');
    borrarSesion(res);
    res.json({ ok: true });
  }));

  app.get('/api/auth/yo', wrap(async (req, res) => {
    const user = await usuarioPorToken(cookieToken(req));
    if (!user) return res.status(401).json({ error: 'Sin sesión.' });
    res.json({ id: user.Id, nombre: user.Nombre, correo: user.Correo, rol: user.Rol });
  }));

  app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/auth/')) return next();
    return requireUser(req, res, next);
  });

  app.get('/api/panel', wrap(async (req, res) => {
    const instancias = await query(`
      SELECT * FROM dbo.Instancias
      WHERE @admin = 1 OR Id IN (SELECT InstanciaId FROM dbo.UsuarioInstancia WHERE UsuarioId = @u)
      ORDER BY Id
    `, {
      admin: req.user.esAdmin ? 1 : 0,
      u: { type: sql.Int, value: req.user.Id }
    });
    const lista = [];
    for (const inst of instancias.recordset) lista.push(await resumenInstancia(inst));
    const fav = await query(`
      SELECT f.Id, f.InstanciaId, f.NombreBase, i.Alias
      FROM dbo.Favoritos f
      JOIN dbo.Instancias i ON i.Id = f.InstanciaId
      WHERE f.UsuarioId = @u
      ORDER BY f.Id
    `, { u: { type: sql.Int, value: req.user.Id } });
    const recientes = await query(`
      SELECT TOP 8 Ruta, Titulo, Fecha FROM dbo.Recientes
      WHERE UsuarioId = @u ORDER BY Fecha DESC
    `, { u: { type: sql.Int, value: req.user.Id } });
    res.json({
      usuario: { id: req.user.Id, nombre: req.user.Nombre, correo: req.user.Correo, rol: req.user.Rol },
      instancias: lista,
      favoritos: fav.recordset,
      recientes: ajustar(recientes.recordset, ['Fecha']),
      noLeidas: await noLeidas(req.user.Id)
    });
  }));

  app.get('/api/instancias/:id/overview', wrap(async (req, res) => {
    await exigirInstancia(req, req.params.id);
    const fresco = await refrescar(Number(req.params.id));
    const resumen = await resumenInstancia(fresco);
    const serie = await serieDe(fresco.Id);
    const proy = proyectarDisco(serie.map((punto) => ({ t: new Date(punto.fecha).getTime(), v: punto.discoGb })));
    const advertencias = [];
    if (resumen.estado === 'Inactivo') advertencias.push('La instancia no responde al latido. El estado se actualizó sin una comprobación manual.');
    if (resumen.partes.some((p) => p.startsWith('memoria'))) advertencias.push('La memoria superó el umbral del 60 % usado por el índice de salud.');
    if (proy.suficiente && proy.pendienteGbDia > 0.05 && resumen.discoTotalGb) {
      const dias = (resumen.discoTotalGb - resumen.discoUsadoGb) / proy.pendienteGbDia;
      if (dias < 120) advertencias.push(`La proyección lineal llena el disco en aproximadamente ${Math.max(1, Math.round(dias))} días.`);
    }
    const alertas = await query(`
      SELECT COUNT(*) AS n FROM dbo.Alertas
      WHERE InstanciaId = @id AND Severidad = N'Alta' AND Fecha > DATEADD(HOUR, -24, SYSDATETIME())
    `, { id: { type: sql.Int, value: fresco.Id } });
    if (alertas.recordset[0].n >= 3) {
      advertencias.push('Hay 3 o más alertas severas en las últimas 24 horas.');
    }
    res.json({
      ...resumen,
      serie,
      proyeccion: proy,
      advertencias,
      noLeidas: await noLeidas(req.user.Id),
      formula: '100 − penalización de memoria (>60 %), CPU (>80 %), disco (>75 %), alertas severas y latencia de E/S (>20 ms).'
    });
  }));

  app.post('/api/instancias', requireAdmin, wrap(async (req, res) => {
    const errores = validarAlta(req.body);
    if (errores.length) return res.status(400).json({ error: errores[0], errores });
    const secreto = String(req.body.tipoAutenticacion).toLowerCase() === 'sql'
      ? encrypt(String(req.body.contrasena))
      : null;
    const insert = await query(`
      INSERT INTO dbo.Instancias (
        Alias, NombreInstancia, HostLogico, Host, Puerto, DireccionIP, Plataforma, ModoAcceso,
        TipoAutenticacion, UsuarioSql, SecretoCifrado, Cifrado, ConfiarCertificado, CredencialSo,
        SistemaOperativo, Motor, MonitoreoActivo
      )
      OUTPUT INSERTED.Id AS Id
      VALUES (
        @alias, @instancia, @hostLogico, @host, @puerto, @ip, @plataforma, @acceso,
        @auth, @usuario, @secreto, @cifrado, @trust, @so, @os, @motor, 1
      )
    `, {
      alias: { type: sql.NVarChar(120), value: String(req.body.alias).trim() },
      instancia: { type: sql.NVarChar(120), value: String(req.body.nombreInstancia || 'MSSQLSERVER').trim() },
      hostLogico: { type: sql.NVarChar(120), value: String(req.body.hostLogico || '').trim() || null },
      host: { type: sql.NVarChar(180), value: String(req.body.host).trim() },
      puerto: Number(req.body.puerto),
      ip: { type: sql.NVarChar(60), value: String(req.body.direccionIp || '').trim() || null },
      plataforma: { type: sql.NVarChar(40), value: req.body.plataforma },
      acceso: { type: sql.NVarChar(40), value: req.body.modoAcceso },
      auth: { type: sql.NVarChar(40), value: String(req.body.tipoAutenticacion).toLowerCase() },
      usuario: { type: sql.NVarChar(120), value: String(req.body.usuario || '').trim() || null },
      secreto: { type: sql.NVarChar(500), value: secreto },
      cifrado: req.body.cifrado === false ? 0 : 1,
      trust: req.body.confiarCertificado === false ? 0 : 1,
      so: { type: sql.NVarChar(180), value: String(req.body.credencialSo || '').trim() || null },
      os: { type: sql.NVarChar(120), value: String(req.body.sistemaOperativo || '').trim() || null },
      motor: { type: sql.NVarChar(80), value: String(req.body.motor || 'SQL Server').trim() }
    });
    const id = insert.recordset[0].Id;
    await guardarEtiquetas(id, req.body.etiquetas);
    await query(`
      INSERT INTO dbo.UsuarioInstancia (UsuarioId, InstanciaId)
      SELECT Id, @i FROM dbo.Usuarios WHERE Rol = N'Administrador'
    `, { i: { type: sql.Int, value: id } });
    await bitacora(req.user.Id, 'enrolar_instancia', req.body.alias);
    res.status(201).json({ id });
  }));

  app.put('/api/instancias/:id', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    const body = { ...req.body, conservarSecreto: !req.body.contrasena };
    const errores = validarAlta(body);
    if (errores.length) return res.status(400).json({ error: errores[0], errores });
    const secreto = req.body.contrasena ? encrypt(String(req.body.contrasena)) : inst.SecretoCifrado;
    await query(`
      UPDATE dbo.Instancias SET
        Alias = @alias, NombreInstancia = @instancia, HostLogico = @hostLogico, Host = @host,
        Puerto = @puerto, DireccionIP = @ip, Plataforma = @plataforma, ModoAcceso = @acceso,
        TipoAutenticacion = @auth, UsuarioSql = @usuario, SecretoCifrado = @secreto,
        Cifrado = @cifrado, ConfiarCertificado = @trust, CredencialSo = @so,
        SistemaOperativo = @os, Motor = @motor
      WHERE Id = @id
    `, {
      id: { type: sql.Int, value: inst.Id },
      alias: { type: sql.NVarChar(120), value: String(req.body.alias).trim() },
      instancia: { type: sql.NVarChar(120), value: String(req.body.nombreInstancia || inst.NombreInstancia).trim() },
      hostLogico: { type: sql.NVarChar(120), value: String(req.body.hostLogico || '').trim() || null },
      host: { type: sql.NVarChar(180), value: String(req.body.host).trim() },
      puerto: Number(req.body.puerto),
      ip: { type: sql.NVarChar(60), value: String(req.body.direccionIp || '').trim() || null },
      plataforma: { type: sql.NVarChar(40), value: req.body.plataforma },
      acceso: { type: sql.NVarChar(40), value: req.body.modoAcceso },
      auth: { type: sql.NVarChar(40), value: String(req.body.tipoAutenticacion).toLowerCase() },
      usuario: { type: sql.NVarChar(120), value: String(req.body.usuario || '').trim() || null },
      secreto: { type: sql.NVarChar(500), value: secreto },
      cifrado: req.body.cifrado === false ? 0 : 1,
      trust: req.body.confiarCertificado === false ? 0 : 1,
      so: { type: sql.NVarChar(180), value: String(req.body.credencialSo || '').trim() || null },
      os: { type: sql.NVarChar(120), value: String(req.body.sistemaOperativo || '').trim() || null },
      motor: { type: sql.NVarChar(80), value: String(req.body.motor || inst.Motor).trim() }
    });
    await guardarEtiquetas(inst.Id, req.body.etiquetas);
    await bitacora(req.user.Id, 'editar_instancia', req.body.alias);
    res.json({ ok: true });
  }));

  app.post('/api/instancias/:id/monitoreo', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    const activo = req.body.activo ? 1 : 0;
    await query('UPDATE dbo.Instancias SET MonitoreoActivo = @a WHERE Id = @id', {
      a: activo,
      id: { type: sql.Int, value: inst.Id }
    });
    await bitacora(req.user.Id, activo ? 'reanudar_monitoreo' : 'pausar_monitoreo', inst.Alias);
    res.json({ ok: true, activo: !!activo });
  }));

  app.delete('/api/instancias/:id', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    const total = await query('SELECT COUNT(*) AS n FROM dbo.Instancias');
    if (total.recordset[0].n < 2) throw httpError(400, 'Debe permanecer al menos una instancia enrolada.');
    await query('DELETE FROM dbo.Respaldos WHERE InstanciaId = @id', { id: { type: sql.Int, value: inst.Id } });
    await query('DELETE FROM dbo.Instancias WHERE Id = @id', { id: { type: sql.Int, value: inst.Id } });
    await bitacora(req.user.Id, 'baja_instancia', inst.Alias);
    res.json({ ok: true });
  }));

  app.post('/api/gateway/probar', wrap(async (req, res) => {
    const errores = validarAlta({ ...req.body, etiquetas: [] });
    if (errores.length) return res.status(400).json({ error: errores[0], errores });
    const pool = new sql.ConnectionPool(externalConfig({
      host: String(req.body.host).trim(),
      puerto: Number(req.body.puerto),
      usuario: String(req.body.usuario || '').trim(),
      password: String(req.body.contrasena || ''),
      cifrado: req.body.cifrado !== false,
      confiarCertificado: req.body.confiarCertificado !== false,
      windows: String(req.body.tipoAutenticacion).toLowerCase() === 'windows'
    }));
    try {
      await pool.connect();
      const info = await pool.request().query(`
        SELECT
          CAST(@@SERVERNAME AS nvarchar(120)) AS Servidor,
          CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(40)) AS Version,
          CAST(SERVERPROPERTY('Edition') AS nvarchar(140)) AS Edicion,
          (SELECT COUNT(*) FROM sys.databases) AS Bases
      `);
      await bitacora(req.user.Id, 'prueba_conexion', `${req.body.host}:${req.body.puerto}`);
      res.json({ ok: true, ...info.recordset[0] });
    } catch (error) {
      const message = error?.originalError?.info?.message || error.message;
      res.status(400).json({ error: message });
    } finally {
      await pool.close().catch(() => {});
    }
  }));

  app.get('/api/instancias/:id/bases', wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    if (inst.UltimoError && !esLocal(inst)) {
      return res.json({ bases: [], aviso: inst.UltimoError, archivos: [] });
    }
    const bases = await ops.listarBases(inst);
    const nombre = req.query.detalle ? String(req.query.detalle) : '';
    const archivos = nombre ? await ops.detalleBase(inst, nombre) : [];
    res.json({ bases, archivos, detalle: nombre });
  }));

  app.post('/api/instancias/:id/bases/:nombre/copiar', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    asegurarViva(inst);
    const result = await ops.copiarBase(inst, req.params.nombre);
    await bitacora(req.user.Id, 'copiar_base', `${req.params.nombre} → ${result.base}`);
    res.json(result);
  }));

  app.post('/api/instancias/:id/bases/:nombre/snapshot', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    asegurarViva(inst);
    const result = await ops.snapshotBase(inst, req.params.nombre);
    await bitacora(req.user.Id, 'snapshot', `${req.params.nombre} → ${result.base}`);
    res.json(result);
  }));

  app.post('/api/instancias/:id/bases/:nombre/mover', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    asegurarViva(inst);
    if (req.body.confirmar !== true) throw httpError(400, 'Confirma el movimiento para continuar.');
    const result = await ops.moverBase(inst, req.params.nombre, req.body.directorio);
    await bitacora(req.user.Id, 'mover_archivos', `${req.params.nombre} → ${req.body.directorio}`);
    res.json(result);
  }));

  app.post('/api/instancias/:id/bases/:nombre/excluir', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    await ops.excluirBase(inst.Id, req.params.nombre, req.body.excluir !== false);
    await bitacora(req.user.Id, 'excluir_monitoreo', `${req.params.nombre}: ${req.body.excluir !== false ? 'excluida' : 'incluida'}`);
    res.json({ ok: true });
  }));

  app.put('/api/instancias/:id/bases/:nombre/clasificacion', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    await ops.clasificar(inst.Id, req.params.nombre, req.body.nivel);
    await bitacora(req.user.Id, 'clasificar_datos', `${req.params.nombre} = ${req.body.nivel}`);
    res.json({ ok: true });
  }));

  app.get('/api/instancias/:id/capacidad', wrap(async (req, res) => {
    await exigirInstancia(req, req.params.id);
    const fresco = await refrescar(Number(req.params.id));
    const resumen = await resumenInstancia(fresco);
    const serie = await serieDe(fresco.Id);
    const proy = proyectarDisco(serie.map((punto) => ({ t: new Date(punto.fecha).getTime(), v: punto.discoGb })));
    const cpuPct = resumen.cpu || 0;
    const memPct = resumen.memoriaTotalMb ? (resumen.memoriaUsadaMb / resumen.memoriaTotalMb) * 100 : 0;
    const diskPct = resumen.discoTotalGb ? (resumen.discoUsadoGb / resumen.discoTotalGb) * 100 : 0;
    const idealCpu = cpuPct >= 50 && resumen.cpuCount ? Math.ceil((resumen.cpuCount * cpuPct / 100) / 0.6) : resumen.cpuCount;
    const idealMem = memPct >= 65 ? Math.ceil(resumen.memoriaUsadaMb / 0.65) : resumen.memoriaTotalMb;
    const idealDisk = diskPct >= 70 ? Math.ceil(resumen.discoUsadoGb / 0.7) : resumen.discoTotalGb;
    let dias = null;
    if (proy.suficiente && proy.pendienteGbDia > 0.001 && resumen.discoTotalGb) {
      dias = Math.round((resumen.discoTotalGb - resumen.discoUsadoGb) / proy.pendienteGbDia);
    }
    res.json({
      resumen,
      serie,
      proyeccion: { ...proy, diasParaLlenar: dias },
      recursos: [
        {
          nombre: 'Procesador',
          disponible: resumen.cpuCount ? `${resumen.cpuCount} núcleos` : 'Sin dato',
          utilizado: resumen.cpu == null ? 'Sin dato' : `${resumen.cpu} %`,
          ideal: idealCpu ? `${idealCpu} núcleos al 60 %` : 'Sin dato',
          usoPct: cpuPct,
          semaforo: semaforoUso(cpuPct),
          latencia: `Cola de schedulers: ${resumen.colaCpu ?? 0}`,
          semaforoLatencia: (resumen.colaCpu || 0) >= 2 ? 'rojo' : (resumen.colaCpu || 0) >= 1 ? 'amarillo' : 'verde'
        },
        {
          nombre: 'Memoria',
          disponible: resumen.memoriaTotalMb ? `${(resumen.memoriaTotalMb / 1024).toFixed(1)} GB` : 'Sin dato',
          utilizado: resumen.memoriaUsadaMb != null ? `${(resumen.memoriaUsadaMb / 1024).toFixed(1)} GB` : 'Sin dato',
          ideal: idealMem ? `${(idealMem / 1024).toFixed(1)} GB` : 'Sin dato',
          usoPct: memPct,
          semaforo: semaforoUso(memPct),
          latencia: `Concesiones pendientes: ${resumen.grantsPendientes ?? 0}`,
          semaforoLatencia: (resumen.grantsPendientes || 0) > 0 ? 'rojo' : 'verde'
        },
        {
          nombre: 'Almacenamiento',
          disponible: resumen.discoTotalGb != null ? `${resumen.discoTotalGb} GB` : 'Sin dato',
          utilizado: resumen.discoUsadoGb != null ? `${resumen.discoUsadoGb} GB` : 'Sin dato',
          ideal: idealDisk != null ? `${idealDisk} GB` : 'Sin dato',
          usoPct: diskPct,
          semaforo: semaforoUso(diskPct),
          latencia: `IO stall: ${resumen.ioStall ?? 0} ms`,
          semaforoLatencia: (resumen.ioStall || 0) >= 50 ? 'rojo' : (resumen.ioStall || 0) >= 20 ? 'amarillo' : 'verde'
        }
      ]
    });
  }));

  app.get('/api/instancias/:id/consultas', wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    const rows = await query(`
      SELECT Identificador, NombreObjeto, BaseDatos, MejoraPct, Hallazgo, FechaAnalisis
      FROM dbo.AnalisisConsultas WHERE InstanciaId = @id ORDER BY MejoraPct DESC, Identificador
    `, { id: { type: sql.Int, value: inst.Id } });
    res.json({ analisis: ajustar(rows.recordset, ['FechaAnalisis']) });
  }));

  app.post('/api/instancias/:id/consultas/analizar', wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    asegurarViva(inst);
    const total = await ops.analizarConsultas(inst);
    await bitacora(req.user.Id, 'analizar_consultas', `${inst.Alias}: ${total} hallazgos`);
    res.json({ total });
  }));

  app.get('/api/instancias/:id/respaldos', wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    const rows = await query(`
      SELECT r.*, u.Nombre AS Solicitante
      FROM dbo.Respaldos r
      LEFT JOIN dbo.Usuarios u ON u.Id = r.SolicitadoPor
      WHERE r.InstanciaId = @id
      ORDER BY r.FechaSolicitud DESC
    `, { id: { type: sql.Int, value: inst.Id } });
    res.json({ respaldos: ajustar(rows.recordset, ['FechaSolicitud', 'FechaFin']) });
  }));

  app.post('/api/instancias/:id/respaldos', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    asegurarViva(inst);
    const result = await ops.crearRespaldo(inst, req.user.Id, req.body);
    await bitacora(req.user.Id, 'respaldo', `${req.body.baseDatos} ${req.body.tipo} → ${result.ruta}`);
    await query(`
      INSERT INTO dbo.Trazas (InstanciaId, Evento, Objeto, BaseDatos, LoginName, Detalle, Fecha)
      VALUES (@id, N'Respaldo', @tipo, @base, @login, @det, SYSDATETIME())
    `, {
      id: { type: sql.Int, value: inst.Id },
      tipo: { type: sql.NVarChar(200), value: req.body.tipo },
      base: { type: sql.NVarChar(128), value: req.body.baseDatos },
      login: { type: sql.NVarChar(120), value: req.user.correo },
      det: { type: sql.NVarChar(500), value: result.ruta }
    });
    res.status(201).json(result);
  }));

  app.post('/api/respaldos/:id/restaurar', requireAdmin, wrap(async (req, res) => {
    const found = await query('SELECT InstanciaId FROM dbo.Respaldos WHERE Id = @id', {
      id: { type: sql.Int, value: Number(req.params.id) }
    });
    if (!found.recordset[0]) throw httpError(404, 'El respaldo no existe.');
    const inst = await exigirInstancia(req, found.recordset[0].InstanciaId);
    asegurarViva(inst);
    const enLinea = req.body.enLinea !== false;
    const result = await ops.restaurar(inst, Number(req.params.id), { enLinea });
    await bitacora(req.user.Id, 'restaurar', `${result.base} desde ${result.ruta}${enLinea ? '' : ' (NORECOVERY)'}`);
    res.json(result);
  }));

  app.post('/api/instancias/:id/respaldos/limpiar', requireAdmin, wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    const eliminados = await ops.limpiarRespaldos(inst, Number(req.body.dias || 15));
    await bitacora(req.user.Id, 'limpiar_respaldos', `${eliminados.length} archivos`);
    res.json({ eliminados });
  }));

  app.get('/api/instancias/:id/alertas', wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    const q = String(req.query.q || '').trim();
    const rows = await query(`
      SELECT TOP 200 Origen, CodigoError, Mensaje, Fecha, Severidad
      FROM dbo.Alertas
      WHERE InstanciaId = @id
        AND (@q = N'' OR Mensaje LIKE @like OR CodigoError LIKE @like OR Origen LIKE @like)
      ORDER BY Fecha DESC
    `, {
      id: { type: sql.Int, value: inst.Id },
      q: { type: sql.NVarChar(80), value: q },
      like: { type: sql.NVarChar(80), value: `%${q}%` }
    });
    res.json({ alertas: ajustar(rows.recordset, ['Fecha']) });
  }));

  app.get('/api/instancias/:id/trazas', wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    const propias = await query(`
      SELECT Evento, Objeto, BaseDatos, LoginName, Detalle, Fecha
      FROM dbo.Trazas WHERE InstanciaId = @id ORDER BY Fecha DESC
    `, { id: { type: sql.Int, value: inst.Id } });
    let motor = [];
    if (!inst.UltimoError || esLocal(inst)) {
      try { motor = await ops.trazasVivas(inst); } catch (_) { motor = []; }
    }
    res.json({
      trazas: ajustar([
        ...propias.recordset.map((row) => ({ ...row, origen: 'plataforma' })),
        ...motor
      ], ['Fecha', 'fecha'])
    });
  }));

  app.get('/api/instancias/:id/desempeno', wrap(async (req, res) => {
    const inst = await exigirInstancia(req, req.params.id);
    const serie = await serieDe(inst.Id);
    let pesadas = [];
    if (!inst.UltimoError || esLocal(inst)) {
      try { pesadas = await ops.consultasPesadas(inst); } catch (_) { pesadas = []; }
    }
    res.json({ serie, pesadas });
  }));

  app.get('/api/notificaciones', wrap(async (req, res) => {
    const rows = await query(`
      SELECT TOP 30 Id, Titulo, Mensaje, Leida, Fecha
      FROM dbo.Notificaciones
      WHERE UsuarioId = @id OR UsuarioId IS NULL
      ORDER BY Fecha DESC
    `, { id: { type: sql.Int, value: req.user.Id } });
    res.json({ notificaciones: ajustar(rows.recordset, ['Fecha']), noLeidas: await noLeidas(req.user.Id) });
  }));

  app.post('/api/notificaciones/leer', wrap(async (req, res) => {
    await query(`
      UPDATE dbo.Notificaciones SET Leida = 1
      WHERE Leida = 0 AND (UsuarioId = @id OR UsuarioId IS NULL)
    `, { id: { type: sql.Int, value: req.user.Id } });
    res.json({ ok: true });
  }));

  app.post('/api/recientes', wrap(async (req, res) => {
    const titulo = String(req.body.titulo || '').trim().slice(0, 200);
    const ruta = String(req.body.ruta || '').trim().slice(0, 200);
    if (!titulo || !ruta) return res.json({ ok: true });
    await query(`
      INSERT INTO dbo.Recientes (UsuarioId, Ruta, Titulo) VALUES (@u, @r, @t);
      DELETE FROM dbo.Recientes
      WHERE UsuarioId = @u AND Id NOT IN (
        SELECT TOP 8 Id FROM dbo.Recientes WHERE UsuarioId = @u ORDER BY Fecha DESC
      )
    `, {
      u: { type: sql.Int, value: req.user.Id },
      r: { type: sql.NVarChar(200), value: ruta },
      t: { type: sql.NVarChar(200), value: titulo }
    });
    res.json({ ok: true });
  }));

  app.post('/api/favoritos', wrap(async (req, res) => {
    const instanciaId = Number(req.body.instanciaId);
    const nombre = String(req.body.nombreBase || '').trim();
    await exigirInstancia(req, instanciaId);
    const existe = await query(`
      SELECT Id FROM dbo.Favoritos
      WHERE UsuarioId = @u AND InstanciaId = @i AND NombreBase = @n
    `, {
      u: { type: sql.Int, value: req.user.Id },
      i: { type: sql.Int, value: instanciaId },
      n: { type: sql.NVarChar(128), value: nombre }
    });
    if (existe.recordset.length) {
      await query('DELETE FROM dbo.Favoritos WHERE Id = @id', { id: existe.recordset[0].Id });
      return res.json({ favorito: false });
    }
    await query(`
      INSERT INTO dbo.Favoritos (UsuarioId, InstanciaId, NombreBase) VALUES (@u, @i, @n)
    `, {
      u: { type: sql.Int, value: req.user.Id },
      i: { type: sql.Int, value: instanciaId },
      n: { type: sql.NVarChar(128), value: nombre }
    });
    res.json({ favorito: true });
  }));

  app.get('/api/usuarios', requireAdmin, wrap(async (req, res) => {
    const users = await query(`
      SELECT Id, Nombre, Correo, Rol, Activo, FechaExpiracion, FechaCreacion
      FROM dbo.Usuarios ORDER BY Nombre
    `);
    const links = await query('SELECT UsuarioId, InstanciaId FROM dbo.UsuarioInstancia');
    const instancias = await query('SELECT Id, Alias FROM dbo.Instancias ORDER BY Alias');
    res.json({
      usuarios: users.recordset.map((user) => ({
        ...user,
        instancias: links.recordset.filter((link) => link.UsuarioId === user.Id).map((link) => link.InstanciaId)
      })),
      instancias: instancias.recordset
    });
  }));

  app.post('/api/usuarios', requireAdmin, wrap(async (req, res) => {
    const nombre = String(req.body.nombre || '').trim();
    const correo = String(req.body.correo || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const rol = req.body.rol === 'Administrador' ? 'Administrador' : 'Usuario';
    if (!nombre) return res.status(400).json({ error: 'nombre requerido' });
    if (!correo) return res.status(400).json({ error: 'correo requerido' });
    if (password.length < 8) return res.status(400).json({ error: 'contraseña requerida' });
    const hash = bcrypt.hashSync(password, 10);
    const insert = await query(`
      INSERT INTO dbo.Usuarios (Nombre, Correo, PasswordHash, Rol, Activo, FechaExpiracion)
      OUTPUT INSERTED.Id AS Id
      VALUES (@n, @c, @h, @r, @a, @f)
    `, {
      n: { type: sql.NVarChar(120), value: nombre },
      c: { type: sql.NVarChar(180), value: correo },
      h: { type: sql.NVarChar(200), value: hash },
      r: { type: sql.NVarChar(30), value: rol },
      a: req.body.activo === false ? 0 : 1,
      f: { type: sql.Date, value: req.body.fechaExpiracion || null }
    });
    await reemplazarAcceso(insert.recordset[0].Id, req.body.instancias);
    await bitacora(req.user.Id, 'alta_usuario', correo);
    res.status(201).json({ id: insert.recordset[0].Id });
  }));

  app.put('/api/usuarios/:id', requireAdmin, wrap(async (req, res) => {
    const id = Number(req.params.id);
    const actual = await query('SELECT * FROM dbo.Usuarios WHERE Id = @id', { id: { type: sql.Int, value: id } });
    if (!actual.recordset.length) throw httpError(404, 'El usuario no existe.');
    const rol = req.body.rol === 'Administrador' ? 'Administrador' : 'Usuario';
    if (id === req.user.Id && rol !== 'Administrador') {
      throw httpError(400, 'No puedes quitarte el rol de administrador.');
    }
    if (id === req.user.Id && req.body.activo === false) {
      throw httpError(400, 'No puedes deshabilitar tu propia cuenta.');
    }
    await query(`
      UPDATE dbo.Usuarios
      SET Nombre = @n, Correo = @c, Rol = @r, Activo = @a, FechaExpiracion = @f
      WHERE Id = @id
    `, {
      id: { type: sql.Int, value: id },
      n: { type: sql.NVarChar(120), value: String(req.body.nombre || '').trim() },
      c: { type: sql.NVarChar(180), value: String(req.body.correo || '').trim().toLowerCase() },
      r: { type: sql.NVarChar(30), value: rol },
      a: req.body.activo === false ? 0 : 1,
      f: { type: sql.Date, value: req.body.fechaExpiracion || null }
    });
    await reemplazarAcceso(id, req.body.instancias);
    await bitacora(req.user.Id, 'editar_usuario', req.body.correo);
    res.json({ ok: true });
  }));

  app.delete('/api/usuarios/:id', requireAdmin, wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user.Id) throw httpError(400, 'No puedes eliminar tu propia cuenta.');
    await query('DELETE FROM dbo.Usuarios WHERE Id = @id', { id: { type: sql.Int, value: id } });
    await bitacora(req.user.Id, 'baja_usuario', String(id));
    res.json({ ok: true });
  }));

  app.post('/api/usuarios/:id/password', requireAdmin, wrap(async (req, res) => {
    const id = Number(req.params.id);
    const temporal = `Aura-${crypto.randomBytes(4).toString('hex')}`;
    const hash = bcrypt.hashSync(temporal, 10);
    await query('UPDATE dbo.Usuarios SET PasswordHash = @h WHERE Id = @id', {
      h: { type: sql.NVarChar(200), value: hash },
      id: { type: sql.Int, value: id }
    });
    await bitacora(req.user.Id, 'restablecer_contraseña', `Usuario ${id}`);
    res.json({ temporal });
  }));

  app.get('/api/bitacora', wrap(async (req, res) => {
    const rows = await query(`
      SELECT TOP 200 b.Accion, b.Detalle, b.Fecha, u.Nombre, u.Correo
      FROM dbo.Bitacora b
      LEFT JOIN dbo.Usuarios u ON u.Id = b.UsuarioId
      WHERE @admin = 1 OR b.UsuarioId = @u
      ORDER BY b.Fecha DESC
    `, {
      admin: req.user.esAdmin ? 1 : 0,
      u: { type: sql.Int, value: req.user.Id }
    });
    res.json({ bitacora: ajustar(rows.recordset, ['Fecha']) });
  }));

  app.get('/api/documentos', wrap(async (req, res) => {
    res.json({ documentos: docs.listar() });
  }));

  app.get('/api/documentos/:id', wrap(async (req, res) => {
    const doc = docs.obtener(req.params.id);
    if (!doc) throw httpError(404, 'El documento no existe.');
    res.json(doc);
  }));

  app.get('/api/suscripcion', wrap(async (req, res) => {
    const cfg = await query('SELECT Clave, Valor FROM dbo.Configuracion');
    const map = Object.fromEntries(cfg.recordset.map((row) => [row.Clave, row.Valor]));
    const instancias = await query('SELECT Id, Alias, MonitoreoActivo, UltimoLatido, UltimoError FROM dbo.Instancias');
    res.json({ configuracion: map, instancias: ajustar(instancias.recordset, ['UltimoLatido']) });
  }));

  app.put('/api/suscripcion', requireAdmin, wrap(async (req, res) => {
    const dias = Number(req.body.retencionDias);
    const intervalo = Number(req.body.intervaloMs);
    if (!Number.isInteger(dias) || dias < 1 || dias > 365) throw httpError(400, 'La retención debe estar entre 1 y 365 días.');
    if (!Number.isInteger(intervalo) || intervalo < 2000 || intervalo > 60000) {
      throw httpError(400, 'El latido debe estar entre 2 y 60 segundos.');
    }
    await query("UPDATE dbo.Configuracion SET Valor = @v WHERE Clave = N'retencion_dias'", {
      v: { type: sql.NVarChar(200), value: String(dias) }
    });
    await query("UPDATE dbo.Configuracion SET Valor = @v WHERE Clave = N'intervalo_latido_ms'", {
      v: { type: sql.NVarChar(200), value: String(intervalo) }
    });
    await bitacora(req.user.Id, 'suscripcion', `Retención ${dias} días, latido ${intervalo} ms`);
    res.json({ ok: true });
  }));
}

function esLocal(inst) {
  const host = String(inst.Host || '').toLowerCase();
  return ['localhost', '127.0.0.1', '(local)', '.'].includes(host) && Number(inst.Puerto) === Number(process.env.AURA_SQL_PORT || 1433);
}

function asegurarViva(inst) {
  if (!esLocal(inst) && inst.UltimoError) {
    throw httpError(409, `La instancia no está respondiendo: ${inst.UltimoError}`);
  }
}

async function reemplazarAcceso(usuarioId, instancias) {
  await query('DELETE FROM dbo.UsuarioInstancia WHERE UsuarioId = @id', {
    id: { type: sql.Int, value: usuarioId }
  });
  const lista = Array.isArray(instancias) ? instancias : [];
  for (const instId of lista) {
    await query(`
      IF EXISTS (SELECT 1 FROM dbo.Instancias WHERE Id = @i)
        INSERT INTO dbo.UsuarioInstancia (UsuarioId, InstanciaId) VALUES (@u, @i)
    `, {
      u: { type: sql.Int, value: usuarioId },
      i: { type: sql.Int, value: Number(instId) }
    });
  }
}

module.exports = { mount };
