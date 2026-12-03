const fs = require('fs');
const path = require('path');
const { sql, query, getPool, ident, assertOperable } = require('./db');
const { openTarget, isLocalApp } = require('./collector');

function falla(error) {
  const message = error?.originalError?.info?.message || error.message || 'SQL Server rechazó la operación.';
  const wrapped = new Error(message);
  wrapped.status = error.status || 400;
  return wrapped;
}

function bind(request, inputs = {}) {
  Object.entries(inputs).forEach(([name, value]) => {
    if (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, 'type')) {
      request.input(name, value.type, value.value);
    } else {
      request.input(name, value);
    }
  });
}

async function withEngine(inst, fn) {
  const target = await openTarget(inst);
  const engine = async (text, inputs = {}) => {
    const request = target.local ? getPool().request() : target.pool.request();
    bind(request, inputs);
    return request.query(text);
  };
  try {
    return await fn(engine, target);
  } finally {
    await target.close().catch(() => {});
  }
}

async function rutaRespaldo(engine) {
  const result = await engine(`
    DECLARE @path nvarchar(400);
    EXEC master.dbo.xp_instance_regread
      N'HKEY_LOCAL_MACHINE',
      N'Software\\Microsoft\\MSSQLServer\\MSSQLServer',
      N'BackupDirectory',
      @path OUTPUT;
    SELECT @path AS Ruta
  `);
  const ruta = result.recordset[0] && result.recordset[0].Ruta;
  if (!ruta) throw new Error('SQL Server no tiene un directorio de respaldos configurado.');
  return ruta;
}

function sello() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function listarBases(inst) {
  const meta = await query(`
    SELECT NombreBase, Nivel FROM dbo.ClasificacionDatos WHERE InstanciaId = @id;
    SELECT NombreBase FROM dbo.BasesExcluidas WHERE InstanciaId = @id
  `, { id: { type: sql.Int, value: inst.Id } });
  return withEngine(inst, async (engine) => {
    const bases = await engine(`
      SELECT
        d.name AS Nombre,
        d.state_desc AS Estado,
        d.recovery_model_desc AS Recuperacion,
        CAST(SUM(CASE WHEN mf.type_desc = 'ROWS' THEN mf.size ELSE 0 END) * 8.0 / 1024 AS decimal(14,1)) AS DatosMb,
        CAST(SUM(CASE WHEN mf.type_desc = 'LOG' THEN mf.size ELSE 0 END) * 8.0 / 1024 AS decimal(14,1)) AS LogMb,
        CAST(SUM(mf.size) * 8.0 / 1024 AS decimal(14,1)) AS TamanoMb
      FROM sys.databases d
      JOIN sys.master_files mf ON mf.database_id = d.database_id
      WHERE d.database_id > 4
      GROUP BY d.name, d.state_desc, d.recovery_model_desc, d.database_id
      ORDER BY d.name
    `);
    const cpu = await engine(`
      SELECT DB_NAME(qt.dbid) AS Nombre, SUM(qs.total_worker_time) AS Cpu
      FROM sys.dm_exec_query_stats qs
      CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) qt
      WHERE qt.dbid > 4
      GROUP BY qt.dbid
    `);
    const memoria = await engine(`
      SELECT DB_NAME(database_id) AS Nombre, COUNT(*) * 8.0 / 1024 AS BufferMb
      FROM sys.dm_os_buffer_descriptors
      WHERE database_id > 4
      GROUP BY database_id
    `);
    const stall = await engine(`
      SELECT DB_NAME(database_id) AS Nombre,
        CAST(CASE WHEN SUM(num_of_reads + num_of_writes) = 0 THEN 0
          ELSE SUM(io_stall_read_ms + io_stall_write_ms) * 1.0 / SUM(num_of_reads + num_of_writes)
        END AS decimal(12,1)) AS StallMs
      FROM sys.dm_io_virtual_file_stats(NULL, NULL)
      WHERE database_id > 4
      GROUP BY database_id
    `);
    const totalCpu = cpu.recordset.reduce((sum, row) => sum + Number(row.Cpu || 0), 0) || 1;
    const cpuMap = new Map(cpu.recordset.map((row) => [row.Nombre, Number(row.Cpu || 0)]));
    const memMap = new Map(memoria.recordset.map((row) => [row.Nombre, Number(row.BufferMb || 0)]));
    const stallMap = new Map(stall.recordset.map((row) => [row.Nombre, Number(row.StallMs || 0)]));
    const clase = new Map(meta.recordsets[0].map((row) => [row.NombreBase, row.Nivel]));
    const excluidas = new Set(meta.recordsets[1].map((row) => row.NombreBase));
    return bases.recordset.map((row) => ({
      nombre: row.Nombre,
      estado: row.Estado === 'ONLINE' ? 'en línea' : row.Estado === 'RESTORING' ? 'en recuperación' : 'fuera de línea',
      estadoMotor: row.Estado,
      recuperacion: ({ FULL: 'completo', SIMPLE: 'simple', BULK_LOGGED: 'con registro masivo' })[row.Recuperacion] || row.Recuperacion,
      tamanoMb: Number(row.TamanoMb) || 0,
      datosMb: Number(row.DatosMb) || 0,
      logMb: Number(row.LogMb) || 0,
      memoriaMb: Math.round((memMap.get(row.Nombre) || 0) * 10) / 10,
      cpuPct: Math.round(((cpuMap.get(row.Nombre) || 0) / totalCpu) * 1000) / 10,
      ioStallMs: stallMap.get(row.Nombre) || 0,
      clasificacion: clase.get(row.Nombre) || 'Sin clasificar',
      excluida: excluidas.has(row.Nombre),
      plataforma: row.Nombre === 'AURA_DBA'
    }));
  });
}

async function detalleBase(inst, nombre) {
  return withEngine(inst, async (engine) => {
    const id = await engine('SELECT DB_ID(@n) AS Id', { n: { type: sql.NVarChar(128), value: nombre } });
    if (!id.recordset[0] || !id.recordset[0].Id) {
      const error = new Error('Esa base no está en la instancia conectada.');
      error.status = 404;
      throw error;
    }
    const files = await engine(`
      SELECT name AS Logico, physical_name AS Fisico, type_desc AS Tipo,
        CAST(size * 8.0 / 1024 AS decimal(14,1)) AS Mb
      FROM sys.master_files
      WHERE database_id = DB_ID(@n)
    `, { n: { type: sql.NVarChar(128), value: nombre } });
    return files.recordset;
  });
}

async function existeBase(engine, nombre) {
  const found = await engine('SELECT DB_ID(@n) AS Id', { n: { type: sql.NVarChar(128), value: nombre } });
  return !!(found.recordset[0] && found.recordset[0].Id);
}

async function nombreLibre(engine, base) {
  let candidato = `${base}_copia`;
  let n = 2;
  while (await existeBase(engine, candidato)) {
    candidato = `${base}_copia${n}`;
    n += 1;
  }
  return candidato;
}

async function copiarBase(inst, nombre) {
  assertOperable(nombre);
  try {
    return await withEngine(inst, async (engine) => {
      const nuevo = await nombreLibre(engine, nombre);
      const bak = path.win32.join(await rutaRespaldo(engine), `AURA_${nuevo}_${sello()}.bak`);
      await engine(`BACKUP DATABASE ${ident(nombre)} TO DISK = @p WITH COPY_ONLY, COMPRESSION, INIT`, {
        p: { type: sql.NVarChar(400), value: bak }
      });
      const lista = await engine('RESTORE FILELISTONLY FROM DISK = @p', {
        p: { type: sql.NVarChar(400), value: bak }
      });
      const dirs = await engine(`
        SELECT
          CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(300)) AS Datos,
          CAST(SERVERPROPERTY('InstanceDefaultLogPath') AS nvarchar(300)) AS Logs
      `);
      const dataDir = dirs.recordset[0].Datos;
      const logDir = dirs.recordset[0].Logs;
      const moves = lista.recordset.map((file) => {
        const esLog = String(file.Type).trim() === 'L';
        const destino = path.win32.join(esLog ? logDir : dataDir, `${nuevo}_${file.LogicalName}${esLog ? '.ldf' : '.mdf'}`);
        return `MOVE ${ident(file.LogicalName)} TO N'${destino.replace(/'/g, "''")}'`;
      });
      await engine(`RESTORE DATABASE ${ident(nuevo)} FROM DISK = @p WITH ${moves.join(', ')}, RECOVERY`, {
        p: { type: sql.NVarChar(400), value: bak }
      });
      await query(`
        INSERT INTO dbo.Copias (InstanciaId, NombreBase, Origen, Tipo)
        VALUES (@id, @nuevo, @origen, N'copia')
      `, {
        id: { type: sql.Int, value: inst.Id },
        nuevo: { type: sql.NVarChar(128), value: nuevo },
        origen: { type: sql.NVarChar(128), value: nombre }
      });
      return { base: nuevo, respaldo: bak };
    });
  } catch (error) {
    throw falla(error);
  }
}

async function snapshotBase(inst, nombre) {
  assertOperable(nombre);
  try {
    return await withEngine(inst, async (engine) => {
      const files = await engine(`
        SELECT name AS Logico, physical_name AS Fisico
        FROM sys.master_files
        WHERE database_id = DB_ID(@n) AND type_desc = 'ROWS'
      `, { n: { type: sql.NVarChar(128), value: nombre } });
      if (!files.recordset.length) throw new Error('La base no tiene archivos de datos.');
      const nuevo = `${nombre}_snap_${sello()}`;
      const partes = files.recordset.map((file) => {
        const dir = path.win32.dirname(file.Fisico);
        const destino = path.win32.join(dir, `${nuevo}.ss`);
        return `(NAME = ${ident(file.Logico)}, FILENAME = N'${destino.replace(/'/g, "''")}')`;
      });
      await engine(`CREATE DATABASE ${ident(nuevo)} ON ${partes.join(', ')} AS SNAPSHOT OF ${ident(nombre)}`);
      await query(`
        INSERT INTO dbo.Copias (InstanciaId, NombreBase, Origen, Tipo)
        VALUES (@id, @nuevo, @origen, N'snapshot')
      `, {
        id: { type: sql.Int, value: inst.Id },
        nuevo: { type: sql.NVarChar(128), value: nuevo },
        origen: { type: sql.NVarChar(128), value: nombre }
      });
      return { base: nuevo };
    });
  } catch (error) {
    throw falla(error);
  }
}

async function moverBase(inst, nombre, directorio) {
  assertOperable(nombre);
  if (!isLocalApp(inst)) {
    const error = new Error('Mover archivos solo está disponible cuando la instancia corre en este equipo.');
    error.status = 400;
    throw error;
  }
  const destino = String(directorio || '').trim();
  if (!/^[A-Za-z]:\\/.test(destino) && !destino.startsWith('\\\\')) {
    const error = new Error('Indica una carpeta absoluta, por ejemplo D:\\SQLData.');
    error.status = 400;
    throw error;
  }
  return withEngine(inst, async (engine) => {
    const files = await engine(`
      SELECT name AS Logico, physical_name AS Fisico
      FROM sys.master_files
      WHERE database_id = DB_ID(@n)
    `, { n: { type: sql.NVarChar(128), value: nombre } });
    const plan = files.recordset.map((file) => ({
      logico: file.Logico,
      desde: file.Fisico,
      hacia: path.win32.join(destino, path.win32.basename(file.Fisico))
    }));
    try {
      for (const file of plan) {
        await engine(`
          ALTER DATABASE ${ident(nombre)}
          MODIFY FILE (NAME = ${ident(file.logico)}, FILENAME = N'${file.hacia.replace(/'/g, "''")}')
        `);
      }
      await engine(`ALTER DATABASE ${ident(nombre)} SET OFFLINE WITH ROLLBACK IMMEDIATE`);
      for (const file of plan) {
        await fs.promises.mkdir(path.win32.dirname(file.hacia), { recursive: true });
        await fs.promises.rename(file.desde, file.hacia);
      }
      await engine(`ALTER DATABASE ${ident(nombre)} SET ONLINE`);
      return { archivos: plan.map((file) => file.hacia) };
    } catch (error) {
      for (const file of plan) {
        await engine(`
          ALTER DATABASE ${ident(nombre)}
          MODIFY FILE (NAME = ${ident(file.logico)}, FILENAME = N'${file.desde.replace(/'/g, "''")}')
        `).catch(() => {});
      }
      await engine(`ALTER DATABASE ${ident(nombre)} SET ONLINE`).catch(() => {});
      throw falla(error);
    }
  });
}

async function excluirBase(instanciaId, nombre, excluir) {
  if (excluir) {
    await query(`
      IF NOT EXISTS (SELECT 1 FROM dbo.BasesExcluidas WHERE InstanciaId = @id AND NombreBase = @n)
        INSERT INTO dbo.BasesExcluidas (InstanciaId, NombreBase) VALUES (@id, @n)
    `, {
      id: { type: sql.Int, value: instanciaId },
      n: { type: sql.NVarChar(128), value: nombre }
    });
  } else {
    await query('DELETE FROM dbo.BasesExcluidas WHERE InstanciaId = @id AND NombreBase = @n', {
      id: { type: sql.Int, value: instanciaId },
      n: { type: sql.NVarChar(128), value: nombre }
    });
  }
}

async function clasificar(instanciaId, nombre, nivel) {
  const permitidos = ['Pública', 'Interna', 'Confidencial', 'Restringida'];
  if (!permitidos.includes(nivel)) {
    const error = new Error('El nivel debe ser Pública, Interna, Confidencial o Restringida.');
    error.status = 400;
    throw error;
  }
  await query(`
    MERGE dbo.ClasificacionDatos AS d
    USING (SELECT @id AS InstanciaId, @n AS NombreBase) AS s
      ON d.InstanciaId = s.InstanciaId AND d.NombreBase = s.NombreBase
    WHEN MATCHED THEN UPDATE SET Nivel = @nivel
    WHEN NOT MATCHED THEN INSERT (InstanciaId, NombreBase, Nivel) VALUES (@id, @n, @nivel);
  `, {
    id: { type: sql.Int, value: instanciaId },
    n: { type: sql.NVarChar(128), value: nombre },
    nivel: { type: sql.NVarChar(30), value: nivel }
  });
}

function hallazgoSelect(definicion) {
  const texto = String(definicion || '');
  const notas = [];
  let mejora = 0;
  if (/select\s+\*/i.test(texto)) {
    notas.push('Usa SELECT *. Proyectar solo las columnas necesarias reduce memoria y E/S.');
    mejora = Math.max(mejora, 18);
  }
  if (/from\s+[\[\]\w.]+\s+\w+\s*,\s*[\[\]\w.]+/i.test(texto)) {
    notas.push('La unión está escrita con comas. Un JOIN explícito deja claro el predicado y evita productos cartesianos.');
    mejora = Math.max(mejora, 12);
  }
  if (/like\s+N?'%/i.test(texto)) {
    notas.push('LIKE con comodín al inicio impide un seek. Si el negocio lo permite, busca por prefijo o por una columna normalizada.');
    mejora = Math.max(mejora, 15);
  }
  return { notas, mejora };
}

async function analizarConsultas(inst) {
  const excl = await query('SELECT NombreBase FROM dbo.BasesExcluidas WHERE InstanciaId = @id', {
    id: { type: sql.Int, value: inst.Id }
  });
  const excluidas = new Set(excl.recordset.map((row) => row.NombreBase));
  const hallazgos = await withEngine(inst, async (engine) => {
    const bases = await engine(`
      SELECT name FROM sys.databases
      WHERE database_id > 4 AND state = 0
    `);
    const lista = [];
    for (const base of bases.recordset) {
      const nombre = base.name;
      if (nombre === 'AURA_DBA' || excluidas.has(nombre)) continue;
      const mods = await engine(`
        SELECT
          OBJECT_SCHEMA_NAME(o.object_id, DB_ID(@db)) AS Esquema,
          o.name AS Objeto,
          m.definition AS Definicion
        FROM ${ident(nombre)}.sys.sql_modules m
        JOIN ${ident(nombre)}.sys.objects o ON o.object_id = m.object_id
        WHERE o.type IN ('P', 'V')
      `, { db: { type: sql.NVarChar(128), value: nombre } });
      mods.recordset.forEach((mod) => {
        const rev = hallazgoSelect(mod.Definicion);
        if (!rev.notas.length) return;
        lista.push({
          objeto: `${mod.Esquema}.${mod.Objeto}`,
          base: nombre,
          mejora: rev.mejora,
          hallazgo: rev.notas.join(' ')
        });
      });
      const indices = await engine(`
        SELECT
          OBJECT_NAME(mid.object_id, mid.database_id) AS Objeto,
          CAST(migs.avg_user_impact AS decimal(6,1)) AS Impacto,
          ISNULL(mid.equality_columns, N'') AS Igualdad,
          ISNULL(mid.inequality_columns, N'') AS Desigualdad
        FROM sys.dm_db_missing_index_details mid
        JOIN sys.dm_db_missing_index_groups mig ON mid.index_handle = mig.index_handle
        JOIN sys.dm_db_missing_index_group_stats migs ON mig.index_group_handle = migs.group_handle
        WHERE mid.database_id = DB_ID(@db)
      `, { db: { type: sql.NVarChar(128), value: nombre } });
      indices.recordset.forEach((idx) => {
        const columnas = [idx.Igualdad, idx.Desigualdad].filter(Boolean).join(', ');
        lista.push({
          objeto: idx.Objeto || '(tabla)',
          base: nombre,
          mejora: Math.min(95, Number(idx.Impacto) || 10),
          hallazgo: `El optimizador estima un índice faltante${columnas ? ` sobre ${columnas}` : ''}. El impacto medio reportado por el motor es ${idx.Impacto} %.`
        });
      });
    }
    return lista;
  });
  await query('DELETE FROM dbo.AnalisisConsultas WHERE InstanciaId = @id', {
    id: { type: sql.Int, value: inst.Id }
  });
  let n = 1;
  for (const item of hallazgos) {
    await query(`
      INSERT INTO dbo.AnalisisConsultas (InstanciaId, Identificador, NombreObjeto, BaseDatos, MejoraPct, Hallazgo)
      VALUES (@id, @ident, @obj, @base, @mejora, @hallazgo)
    `, {
      id: { type: sql.Int, value: inst.Id },
      ident: { type: sql.NVarChar(40), value: `OPT-${String(n).padStart(4, '0')}` },
      obj: { type: sql.NVarChar(200), value: item.objeto },
      base: { type: sql.NVarChar(128), value: item.base },
      mejora: item.mejora,
      hallazgo: { type: sql.NVarChar(600), value: item.hallazgo }
    });
    n += 1;
  }
  return hallazgos.length;
}

async function crearRespaldo(inst, usuarioId, body) {
  const nombre = String(body.baseDatos || '').trim();
  assertOperable(nombre);
  const tipo = String(body.tipo || '').toLowerCase();
  if (!['completo', 'diferencial', 'log'].includes(tipo)) {
    const error = new Error('El tipo de respaldo debe ser completo, diferencial o de log.');
    error.status = 400;
    throw error;
  }
  const destino = body.destino === 'remoto' ? 'remoto' : 'local';
  const compresion = !!body.compresion;
  const truncarLog = !!body.truncarLog;
  const soloCopia = !!body.soloCopia;
  const cifrado = !!body.cifrado;
  if (tipo === 'log' && truncarLog && soloCopia) {
    const error = new Error('El truncado de log no aplica a un respaldo de solo copia.');
    error.status = 400;
    throw error;
  }
  try {
    return await withEngine(inst, async (engine) => {
      const recuperacion = await engine(`
        SELECT recovery_model_desc AS Modelo FROM sys.databases WHERE name = @n
      `, { n: { type: sql.NVarChar(128), value: nombre } });
      if (!recuperacion.recordset.length) {
        const error = new Error('La base de datos no existe en la instancia.');
        error.status = 404;
        throw error;
      }
      if (tipo === 'log' && recuperacion.recordset[0].Modelo === 'SIMPLE') {
        const error = new Error('El modelo de recuperación simple no admite respaldo de log.');
        error.status = 400;
        throw error;
      }
      const extension = tipo === 'log' ? 'trn' : 'bak';
      const archivo = `AURA_${nombre}_${tipo}_${sello()}.${extension}`;
      let ruta;
      if (destino === 'remoto') {
        const remota = String(body.ruta || '').trim();
        if (!/^[A-Za-z]:\\/.test(remota) && !remota.startsWith('\\\\')) {
          const error = new Error('El destino remoto debe ser una ruta absoluta o UNC.');
          error.status = 400;
          throw error;
        }
        ruta = /\.(bak|trn)$/i.test(remota) ? remota : path.win32.join(remota, archivo);
      } else {
        ruta = path.win32.join(await rutaRespaldo(engine), archivo);
      }
      const insert = await query(`
        INSERT INTO dbo.Respaldos
          (InstanciaId, BaseDatos, Tipo, Destino, Ruta, Compresion, TruncarLog, SoloCopia, Cifrado, Estado, SolicitadoPor)
        OUTPUT INSERTED.Id AS Id
        VALUES (@id, @base, @tipo, @dest, @ruta, @comp, @trunc, @copy, @cif, N'activo', @user)
      `, {
        id: { type: sql.Int, value: inst.Id },
        base: { type: sql.NVarChar(128), value: nombre },
        tipo: { type: sql.NVarChar(30), value: tipo },
        dest: { type: sql.NVarChar(30), value: destino },
        ruta: { type: sql.NVarChar(400), value: ruta },
        comp: compresion,
        trunc: truncarLog,
        copy: soloCopia,
        cif: cifrado,
        user: { type: sql.Int, value: usuarioId }
      });
      const respaldoId = insert.recordset[0].Id;
      const opciones = [];
      if (tipo === 'diferencial') opciones.push('DIFFERENTIAL');
      if (compresion) opciones.push('COMPRESSION');
      if (soloCopia || (tipo === 'log' && !truncarLog)) opciones.push('COPY_ONLY');
      if (cifrado) opciones.push('ENCRYPTION (ALGORITHM = AES_256, SERVER CERTIFICATE = AURA_BackupCert)');
      const withSql = opciones.length ? `WITH ${opciones.join(', ')}` : '';
      const verbo = tipo === 'log' ? 'BACKUP LOG' : 'BACKUP DATABASE';
      try {
        await engine(`${verbo} ${ident(nombre)} TO DISK = @p ${withSql}`, {
          p: { type: sql.NVarChar(400), value: ruta }
        });
        await query(`
          UPDATE dbo.Respaldos SET Estado = N'completado', FechaFin = SYSDATETIME(), Error = NULL WHERE Id = @id
        `, { id: { type: sql.Int, value: respaldoId } });
        return { id: respaldoId, ruta, estado: 'completado' };
      } catch (error) {
        const message = (error?.originalError?.info?.message || error.message || 'Error de respaldo').slice(0, 800);
        await query(`
          UPDATE dbo.Respaldos SET Estado = N'error', FechaFin = SYSDATETIME(), Error = @e WHERE Id = @id
        `, {
          id: { type: sql.Int, value: respaldoId },
          e: { type: sql.NVarChar(800), value: message }
        });
        throw error;
      }
    });
  } catch (error) {
    throw falla(error);
  }
}

async function restaurar(inst, respaldoId, opciones = {}) {
  const enLinea = opciones.enLinea !== false;
  const row = await query('SELECT * FROM dbo.Respaldos WHERE Id = @id', {
    id: { type: sql.Int, value: respaldoId }
  });
  const respaldo = row.recordset[0];
  if (!respaldo) {
    const error = new Error('El respaldo no existe.');
    error.status = 404;
    throw error;
  }
  if (respaldo.Estado !== 'completado' || !respaldo.Ruta) {
    const error = new Error('Solo se restaura un respaldo completado y con archivo.');
    error.status = 400;
    throw error;
  }
  if (Number(respaldo.InstanciaId) !== Number(inst.Id)) {
    const error = new Error('El respaldo no pertenece a esta instancia.');
    error.status = 400;
    throw error;
  }
  assertOperable(respaldo.BaseDatos);
  const nombre = ident(respaldo.BaseDatos);
  try {
    return await withEngine(inst, async (engine) => {
      const estado = await engine(`
        SELECT state_desc AS Estado FROM sys.databases WHERE name = @n
      `, { n: { type: sql.NVarChar(128), value: respaldo.BaseDatos } });
      const state = estado.recordset[0] ? estado.recordset[0].Estado : '';
      if (respaldo.Tipo === 'log') {
        if (state !== 'RESTORING') {
          const error = new Error('Primero restaura el completo sin dejar la base en línea.');
          error.status = 400;
          throw error;
        }
        await engine(`RESTORE LOG ${nombre} FROM DISK = @p WITH ${enLinea ? 'RECOVERY' : 'NORECOVERY'}`, {
          p: { type: sql.NVarChar(400), value: respaldo.Ruta }
        });
        return { base: respaldo.BaseDatos, ruta: respaldo.Ruta, enLinea };
      }
      let single = false;
      try {
        if (state !== 'RESTORING') {
          await engine(`ALTER DATABASE ${nombre} SET SINGLE_USER WITH ROLLBACK IMMEDIATE`);
          single = true;
        }
        const partes = [enLinea ? 'RECOVERY' : 'NORECOVERY'];
        if (respaldo.Tipo === 'diferencial') partes.push('DIFFERENTIAL');
        else partes.push('REPLACE');
        await engine(`RESTORE DATABASE ${nombre} FROM DISK = @p WITH ${partes.join(', ')}`, {
          p: { type: sql.NVarChar(400), value: respaldo.Ruta }
        });
        if (enLinea && single) await engine(`ALTER DATABASE ${nombre} SET MULTI_USER`);
        return { base: respaldo.BaseDatos, ruta: respaldo.Ruta, enLinea };
      } catch (error) {
        if (single) await engine(`ALTER DATABASE ${nombre} SET MULTI_USER`).catch(() => {});
        throw error;
      }
    });
  } catch (error) {
    throw falla(error);
  }
}

async function limpiarRespaldos(inst, dias) {
  const n = Number(dias);
  if (!Number.isInteger(n) || n < 1 || n > 3650) {
    const error = new Error('Indica un número de días entre 1 y 3650.');
    error.status = 400;
    throw error;
  }
  const rows = await query(`
    SELECT Id, BaseDatos, Tipo, Ruta, FechaFin
    FROM dbo.Respaldos
    WHERE InstanciaId = @id AND Estado = N'completado' AND FechaFin < DATEADD(DAY, -@dias, SYSDATETIME())
    ORDER BY FechaFin DESC
  `, {
    id: { type: sql.Int, value: inst.Id },
    dias: n
  });
  const ultimo = new Set();
  const eliminados = [];
  const local = isLocalApp(inst);
  for (const row of rows.recordset) {
    if (row.Tipo === 'completo' && !ultimo.has(row.BaseDatos)) {
      ultimo.add(row.BaseDatos);
      continue;
    }
    if (local && row.Ruta) {
      await fs.promises.unlink(row.Ruta).catch(() => {});
    }
    await query(`
      UPDATE dbo.Respaldos
      SET Estado = N'limpiado', Error = NULL
      WHERE Id = @id
    `, { id: { type: sql.Int, value: row.Id } });
    eliminados.push({ id: row.Id, ruta: row.Ruta, archivoBorrado: local });
  }
  return eliminados;
}

async function trazasVivas(inst) {
  return withEngine(inst, async (engine) => {
    const vivas = await engine(`
      SELECT TOP 40
        COALESCE(DB_NAME(qt.dbid), N'(ad hoc)') AS BaseDatos,
        COALESCE(OBJECT_NAME(qt.objectid, qt.dbid), N'(lote)') AS Objeto,
        SUBSTRING(qt.text, 1, 240) AS Detalle,
        qs.execution_count AS Ejecuciones,
        qs.last_execution_time AS Fecha,
        qs.total_worker_time / 1000 AS CpuMs
      FROM sys.dm_exec_query_stats qs
      CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) qt
      WHERE qt.dbid IS NULL OR qt.dbid > 4
      ORDER BY qs.last_execution_time DESC
    `);
    return vivas.recordset.map((row) => ({
      evento: 'Lote ejecutado',
      objeto: row.Objeto,
      baseDatos: row.BaseDatos,
      loginName: null,
      detalle: row.Detalle,
      fecha: row.Fecha,
      ejecuciones: row.Ejecuciones,
      cpuMs: Number(row.CpuMs) || 0,
      origen: 'motor'
    }));
  });
}

async function consultasPesadas(inst) {
  return withEngine(inst, async (engine) => {
    const rows = await engine(`
      SELECT TOP 8
        COALESCE(DB_NAME(qt.dbid), N'(ad hoc)') AS BaseDatos,
        SUBSTRING(qt.text, 1, 220) AS Texto,
        qs.execution_count AS Ejecuciones,
        qs.total_worker_time / 1000 AS CpuMs,
        qs.total_elapsed_time / 1000 AS ElapsedMs,
        qs.total_logical_reads AS Lecturas
      FROM sys.dm_exec_query_stats qs
      CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) qt
      ORDER BY qs.total_worker_time DESC
    `);
    return rows.recordset;
  });
}

module.exports = {
  listarBases,
  detalleBase,
  copiarBase,
  snapshotBase,
  moverBase,
  excluirBase,
  clasificar,
  analizarConsultas,
  crearRespaldo,
  restaurar,
  limpiarRespaldos,
  trazasVivas,
  consultasPesadas
};
