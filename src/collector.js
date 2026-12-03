const crypto = require('crypto');
const { sql, query, externalConfig } = require('./db');
const { decrypt } = require('./secrets');
const { desdeSql } = require('./fechas');

const inflight = new Map();
const lastMetric = new Map();
const lastLog = new Map();
const lastFailTry = new Map();

function isLocalApp(inst) {
  const host = String(inst.Host || '').toLowerCase();
  const local = ['localhost', '127.0.0.1', '(local)', '.'].includes(host);
  return local && Number(inst.Puerto) === Number(process.env.AURA_SQL_PORT || 1433);
}

async function openTarget(inst) {
  if (isLocalApp(inst)) return { pool: null, local: true, close: async () => {} };
  const windows = String(inst.TipoAutenticacion).toLowerCase() === 'windows';
  if (!windows && (!inst.SecretoCifrado || !inst.UsuarioSql)) {
    throw new Error('La instancia no tiene credenciales SQL guardadas.');
  }
  const password = windows ? '' : decrypt(inst.SecretoCifrado);
  const target = new sql.ConnectionPool(externalConfig({
    host: inst.Host,
    puerto: Number(inst.Puerto) || 1433,
    usuario: inst.UsuarioSql,
    password,
    cifrado: !!inst.Cifrado,
    confiarCertificado: !!inst.ConfiarCertificado,
    windows
  }));
  await target.connect();
  return { pool: target, local: false, close: () => target.close() };
}

async function q(target, text) {
  const request = target.local ? require('./db').getPool().request() : target.pool.request();
  return request.query(text);
}

async function readMetrics(target) {
  const cpu = await q(target, `
    SELECT TOP 1
      CONVERT(xml, record).value('(./Record/SchedulerMonitorEvent/SystemHealth/SystemIdle)[1]', 'int') AS Idle,
      CONVERT(xml, record).value('(./Record/SchedulerMonitorEvent/SystemHealth/ProcessUtilization)[1]', 'int') AS SqlCpu
    FROM sys.dm_os_ring_buffers
    WHERE ring_buffer_type = N'RING_BUFFER_SCHEDULER_MONITOR'
    ORDER BY timestamp DESC
  `).catch(() => ({ recordset: [] }));
  let anillo = null;
  const cpuRowRaw = cpu.recordset[0] || {};
  if (cpuRowRaw.Idle != null) anillo = Math.max(0, 100 - Number(cpuRowRaw.Idle));
  else if (cpuRowRaw.SqlCpu != null) anillo = Number(cpuRowRaw.SqlCpu);
  const mem = await q(target, `
    SELECT
      total_physical_memory_kb / 1024 AS TotalMb,
      (total_physical_memory_kb - available_physical_memory_kb) / 1024 AS UsadaMb
    FROM sys.dm_os_sys_memory
  `);
  const info = await q(target, `
    SELECT
      sqlserver_start_time AS Arranque,
      cpu_count AS Nucleos
    FROM sys.dm_os_sys_info;
    SELECT
      CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(40)) AS Version,
      CAST(SERVERPROPERTY('Edition') AS nvarchar(140)) AS Edicion,
      (SELECT COUNT(*) FROM sys.databases WHERE database_id > 4) AS Bases
  `);
  let os = null;
  try {
    const host = await q(target, `
      SELECT CONCAT(host_distribution, N' ', ISNULL(host_release, N'')) AS Os
      FROM sys.dm_os_host_info
    `);
    os = host.recordset[0] ? String(host.recordset[0].Os).trim() : null;
  } catch (_) {
    os = null;
  }
  const disco = await q(target, `
    SELECT DISTINCT
      vs.volume_mount_point AS Montaje,
      CAST(vs.total_bytes / 1024.0 / 1024 / 1024 AS decimal(12,2)) AS TotalGb,
      CAST((vs.total_bytes - vs.available_bytes) / 1024.0 / 1024 / 1024 AS decimal(12,2)) AS UsadoGb
    FROM sys.master_files mf
    CROSS APPLY sys.dm_os_volume_stats(mf.database_id, mf.file_id) vs
  `);
  const archivos = await q(target, `
    SELECT
      CAST(SUM(CASE WHEN type_desc = 'ROWS' THEN size ELSE 0 END) * 8.0 / 1024 AS decimal(14,2)) AS DatosMb,
      CAST(SUM(CASE WHEN type_desc = 'LOG' THEN size ELSE 0 END) * 8.0 / 1024 AS decimal(14,2)) AS LogMb
    FROM sys.master_files
    WHERE database_id > 4
  `);
  const stall = await q(target, `
    SELECT CAST(CASE WHEN SUM(num_of_reads + num_of_writes) = 0 THEN 0
      ELSE SUM(io_stall) * 1.0 / SUM(num_of_reads + num_of_writes) END AS decimal(12,2)) AS Ms
    FROM sys.dm_io_virtual_file_stats(NULL, NULL)
  `);
  const cola = await q(target, `
    SELECT CAST(AVG(CAST(runnable_tasks_count AS decimal(8,2))) AS decimal(8,2)) AS Cola
    FROM sys.dm_os_schedulers
    WHERE status = 'VISIBLE ONLINE' AND is_online = 1
  `);
  let grants = 0;
  try {
    const g = await q(target, `
      SELECT TOP 1 cntr_value AS Grants
      FROM sys.dm_os_performance_counters
      WHERE RTRIM(counter_name) = 'Memory Grants Pending'
    `);
    grants = g.recordset[0] ? Number(g.recordset[0].Grants) : 0;
  } catch (_) {
    grants = 0;
  }

  const cpuRow = cpu.recordset[0] || {};
  cpuRow.PorAnillo = anillo;
  const memRow = mem.recordset[0] || {};
  const infoRow = info.recordsets[0][0] || {};
  const verRow = info.recordsets[1][0] || {};
  let usado = 0;
  let total = 0;
  disco.recordset.forEach((vol) => {
    usado += Number(vol.UsadoGb) || 0;
    total += Number(vol.TotalGb) || 0;
  });
  const files = archivos.recordset[0] || {};
  return {
    cpu: Number(anillo ?? 0),
    memTotal: Number(memRow.TotalMb) || 0,
    memUsada: Number(memRow.UsadaMb) || 0,
    arranque: infoRow.Arranque || null,
    nucleos: Number(infoRow.Nucleos) || null,
    version: verRow.Version || null,
    edicion: verRow.Edicion || null,
    bases: Number(verRow.Bases) || 0,
    os,
    discoUsado: Math.round(usado * 100) / 100,
    discoTotal: Math.round(total * 100) / 100,
    datosMb: Number(files.DatosMb) || 0,
    logMb: Number(files.LogMb) || 0,
    stall: Number(stall.recordset[0] ? stall.recordset[0].Ms : 0) || 0,
    cola: Number(cola.recordset[0] ? cola.recordset[0].Cola : 0) || 0,
    grants
  };
}

function textoError(error) {
  const odbc = error && error.odbcErrors && error.odbcErrors[0] && error.odbcErrors[0].message;
  const info = error && error.originalError && error.originalError.info && error.originalError.info.message;
  const original = error && error.originalError && error.originalError.message;
  const propio = error && error.message;
  const candidatos = [info, original, odbc, propio];
  for (const item of candidatos) {
    if (typeof item === 'string' && item.trim() && item !== '[object Object]') return item.slice(0, 400);
  }
  return 'No se pudo conectar con la instancia.';
}

async function registrarAlerta(instanciaId, origen, codigo, mensaje, fecha, severidad) {
  const firma = crypto.createHash('sha256')
    .update(`${instanciaId}|${codigo}|${new Date(fecha).toISOString()}|${String(mensaje).slice(0, 180)}`)
    .digest('hex');
  const existe = await query('SELECT 1 AS n FROM dbo.Alertas WHERE InstanciaId = @id AND Firma = @f', {
    id: { type: sql.Int, value: instanciaId },
    f: { type: sql.NVarChar(64), value: firma }
  });
  if (existe.recordset.length) return false;
  await query(`
    INSERT INTO dbo.Alertas (InstanciaId, Origen, CodigoError, Mensaje, Fecha, Severidad, Firma)
    VALUES (@id, @origen, @codigo, @mensaje, @fecha, @sev, @firma)
  `, {
    id: { type: sql.Int, value: instanciaId },
    origen: { type: sql.NVarChar(120), value: origen },
    codigo: { type: sql.NVarChar(40), value: codigo },
    mensaje: { type: sql.NVarChar(800), value: String(mensaje).slice(0, 800) },
    fecha: { type: sql.DateTime2, value: new Date(fecha) },
    sev: { type: sql.NVarChar(20), value: severidad },
    firma: { type: sql.NVarChar(64), value: firma }
  });
  return true;
}

async function leerErrores(target, instanciaId) {
  const ahora = Date.now();
  if (ahora - (lastLog.get(instanciaId) || 0) < 60000) return;
  lastLog.set(instanciaId, ahora);
  const log = await q(target, `
    IF OBJECT_ID('tempdb..#elog') IS NOT NULL DROP TABLE #elog;
    CREATE TABLE #elog (
      LogDate datetime,
      ProcessInfo nvarchar(64),
      Texto nvarchar(max)
    );
    INSERT INTO #elog EXEC xp_readerrorlog 0, 1, N'Error:';
    SELECT TOP 20 LogDate, ProcessInfo, Texto
    FROM #elog
    ORDER BY LogDate DESC
  `);
  for (const row of log.recordset) {
    const texto = String(row.Texto || '');
    const match = texto.match(/Error:\s*(\d+),\s*Severity:\s*(\d+)/i);
    const codigo = match ? match[1] : 'SQL';
    const severity = match ? Number(match[2]) : 16;
    const grave = severity >= 17 || ['823', '824', '825', '701', '802'].includes(codigo);
    const nueva = await registrarAlerta(
      instanciaId,
      row.ProcessInfo || 'SQL Server',
      codigo,
      texto,
      row.LogDate || new Date(),
      grave ? 'Alta' : 'Media'
    );
    if (nueva && grave) {
      await query(`
        INSERT INTO dbo.Notificaciones (UsuarioId, Titulo, Mensaje)
        SELECT Id, @t, @m FROM dbo.Usuarios WHERE Activo = 1
      `, {
        t: { type: sql.NVarChar(160), value: `Error ${codigo} en la instancia` },
        m: { type: sql.NVarChar(500), value: texto.slice(0, 500) }
      });
    }
  }
}

async function guardarFallo(inst, error) {
  const mensaje = textoError(error);
  await query(`
    UPDATE dbo.Instancias
    SET UltimoChequeo = SYSDATETIME(), UltimoError = @error
    WHERE Id = @id
  `, {
    id: { type: sql.Int, value: inst.Id },
    error: { type: sql.NVarChar(400), value: mensaje }
  });
  const hora = new Date().toISOString().slice(0, 13);
  const firma = crypto.createHash('sha256').update(`${inst.Id}|AURA-1001|${hora}`).digest('hex');
  const existe = await query('SELECT 1 AS n FROM dbo.Alertas WHERE InstanciaId = @id AND Firma = @f', {
    id: { type: sql.Int, value: inst.Id },
    f: { type: sql.NVarChar(64), value: firma }
  });
  if (!existe.recordset.length) {
    await query(`
      INSERT INTO dbo.Alertas (InstanciaId, Origen, CodigoError, Mensaje, Fecha, Severidad, Firma)
      VALUES (@id, N'AURA Monitor', N'AURA-1001', @m, SYSDATETIME(), N'Alta', @f)
    `, {
      id: { type: sql.Int, value: inst.Id },
      m: { type: sql.NVarChar(800), value: `La instancia ${inst.Alias} no responde al latido. ${mensaje}`.slice(0, 800) },
      f: { type: sql.NVarChar(64), value: firma }
    });
    await query(`
      INSERT INTO dbo.Notificaciones (UsuarioId, Titulo, Mensaje)
      SELECT Id, @t, @m FROM dbo.Usuarios WHERE Activo = 1
    `, {
      t: { type: sql.NVarChar(160), value: `${inst.Alias} no responde` },
      m: { type: sql.NVarChar(500), value: mensaje.slice(0, 500) }
    });
  }
}

async function collectOne(inst) {
  if (!inst || !inst.MonitoreoActivo) return;
  if (inflight.has(inst.Id)) return inflight.get(inst.Id);
  if (inst.UltimoError && Date.now() - (lastFailTry.get(inst.Id) || 0) < 20000) return;
  const job = recolectar(inst).finally(() => inflight.delete(inst.Id));
  inflight.set(inst.Id, job);
  return job;
}

async function recolectar(inst) {
  lastFailTry.set(inst.Id, Date.now());
  let target = null;
  try {
    target = await openTarget(inst);
    const m = await readMetrics(target);
    await query(`
      UPDATE dbo.Instancias SET
        UltimoChequeo = SYSDATETIME(),
        UltimoLatido = SYSDATETIME(),
        UltimoError = NULL,
        CpuPct = @cpu,
        MemoriaUsadaMb = @mu,
        MemoriaTotalMb = @mt,
        DiscoUsadoGb = @du,
        DiscoTotalGb = @dt,
        IoStallMs = @io,
        CpuCount = @cores,
        NumeroBases = @bases,
        DatosMb = @datos,
        LogMb = @log,
        ColaCpu = @cola,
        GrantsPendientes = @grants,
        HoraArranque = @arranque,
        VersionMotor = COALESCE(@version, VersionMotor),
        Edicion = COALESCE(@edicion, Edicion),
        SistemaOperativoDetectado = COALESCE(@os, SistemaOperativoDetectado)
      WHERE Id = @id
    `, {
      id: { type: sql.Int, value: inst.Id },
      cpu: m.cpu,
      mu: Math.round(m.memUsada),
      mt: Math.round(m.memTotal),
      du: m.discoUsado,
      dt: m.discoTotal,
      io: m.stall,
      cores: m.nucleos,
      bases: m.bases,
      datos: m.datosMb,
      log: m.logMb,
      cola: m.cola,
      grants: m.grants,
      arranque: { type: sql.DateTime2, value: m.arranque ? new Date(m.arranque) : null },
      version: { type: sql.NVarChar(160), value: m.version },
      edicion: { type: sql.NVarChar(160), value: m.edicion },
      os: { type: sql.NVarChar(180), value: m.os }
    });
    const ahora = Date.now();
    if (ahora - (lastMetric.get(inst.Id) || 0) > 30000) {
      lastMetric.set(inst.Id, ahora);
      await query(`
        INSERT INTO dbo.Metricas (InstanciaId, CpuPct, MemoriaUsadaMb, MemoriaTotalMb, DiscoUsadoGb, DiscoTotalGb, DatosMb, LogMb)
        VALUES (@id, @cpu, @mu, @mt, @du, @dt, @datos, @log)
      `, {
        id: { type: sql.Int, value: inst.Id },
        cpu: m.cpu,
        mu: Math.round(m.memUsada),
        mt: Math.round(m.memTotal),
        du: m.discoUsado,
        dt: m.discoTotal,
        datos: m.datosMb,
        log: m.logMb
      });
    }
    try {
      await leerErrores(target, inst.Id);
    } catch (logError) {
      console.error('Bitácora de errores:', logError.message);
    }
  } catch (error) {
    try {
      await guardarFallo(inst, error);
    } catch (inner) {
      console.error('No se pudo registrar el fallo de latido:', inner.message);
    }
  } finally {
    if (target) await target.close().catch(() => {});
  }
}

async function tick() {
  const rows = await query('SELECT * FROM dbo.Instancias WHERE MonitoreoActivo = 1');
  for (const inst of rows.recordset) {
    await collectOne(inst);
  }
  const cfg = await query("SELECT Valor FROM dbo.Configuracion WHERE Clave = N'retencion_dias'");
  const dias = Number(cfg.recordset[0] ? cfg.recordset[0].Valor : 30) || 30;
  await query('DELETE FROM dbo.Metricas WHERE Fecha < DATEADD(DAY, -@dias, SYSDATETIME())', { dias });
  await query('DELETE FROM dbo.Sesiones WHERE Expira < SYSDATETIME()');
}

function startCollector() {
  const loop = async () => {
    try {
      await tick();
    } catch (error) {
      console.error('Colector:', error.message);
    }
    const cfg = await query("SELECT Valor FROM dbo.Configuracion WHERE Clave = N'intervalo_latido_ms'").catch(() => null);
    const ms = Math.min(60000, Math.max(2000, Number(cfg && cfg.recordset[0] ? cfg.recordset[0].Valor : 3000) || 3000));
    setTimeout(loop, ms);
  };
  loop();
}

async function refrescar(id) {
  const found = await query('SELECT * FROM dbo.Instancias WHERE Id = @id', { id: { type: sql.Int, value: id } });
  const inst = found.recordset[0];
  if (!inst || !inst.MonitoreoActivo) return inst;
  const latido = desdeSql(inst.UltimoLatido);
  const edad = latido ? Date.now() - latido.getTime() : Infinity;
  if (!inst.UltimoError && edad < 2500) return inst;
  await collectOne(inst);
  const again = await query('SELECT * FROM dbo.Instancias WHERE Id = @id', { id: { type: sql.Int, value: id } });
  return again.recordset[0];
}

module.exports = { startCollector, refrescar, collectOne, openTarget, isLocalApp };
