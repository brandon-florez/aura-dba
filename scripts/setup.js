const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const envPath = path.join(root, '.env');
const SQL_PASSWORD = 'AuraDBA_2026_Lab!';

function sqlcmd(args) {
  execFileSync('sqlcmd', ['-S', 'localhost', '-E', '-C', '-b', '-f', '65001', ...args], {
    stdio: ['ignore', 'ignore', 'inherit']
  });
}

function leerEnv() {
  if (!fs.existsSync(envPath)) return {};
  return Object.fromEntries(
    fs.readFileSync(envPath, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith('#') && line.includes('='))
      .map((line) => {
        const index = line.indexOf('=');
        return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
      })
  );
}

function escribirEnv(actual) {
  const crypto = require('crypto');
  const secret = actual.AURA_SECRET || crypto.randomBytes(24).toString('hex');
  const contenido = [
    'PORT=3080',
    'AURA_SQL_SERVER=localhost',
    'AURA_SQL_PORT=1433',
    'AURA_SQL_USER=aura_app',
    `AURA_SQL_PASSWORD=${actual.AURA_SQL_PASSWORD || SQL_PASSWORD}`,
    `AURA_SECRET=${secret}`,
    ''
  ].join('\n');
  fs.writeFileSync(envPath, contenido, 'utf8');
  return secret;
}

function crearLogin() {
  const comando = `
IF NOT EXISTS (SELECT 1 FROM sys.sql_logins WHERE name = N'aura_app')
  CREATE LOGIN aura_app WITH PASSWORD = N'${SQL_PASSWORD}', CHECK_POLICY = ON, DEFAULT_DATABASE = master;
IF IS_SRVROLEMEMBER('sysadmin', 'aura_app') = 0
  ALTER SERVER ROLE sysadmin ADD MEMBER aura_app;
ALTER LOGIN aura_app WITH DEFAULT_DATABASE = AURA_DBA;
`;
  sqlcmd(['-Q', comando]);
}

async function sembrar(secret) {
  process.env.AURA_SQL_USER = 'aura_app';
  process.env.AURA_SQL_PASSWORD = SQL_PASSWORD;
  process.env.AURA_SQL_SERVER = 'localhost';
  process.env.AURA_SQL_PORT = '1433';
  process.env.AURA_SECRET = secret;
  const bcrypt = require('bcryptjs');
  const { connect, query, sql } = require('../src/db');
  const { encrypt } = require('../src/secrets');
  await connect();
  const usuarios = await query('SELECT COUNT(*) AS n FROM dbo.Usuarios');
  if (usuarios.recordset[0].n > 0) {
    console.log('La plataforma ya tiene usuarios. No se vuelven a insertar.');
    return;
  }
  const cuentas = [
    ['Brandon Eduardo Florez Zarate', 'brandon.florez@tec.tijuana.edu.mx', 'Aura#2026', 'Administrador', null],
    ['Isury Michelle Cab Piñon', 'isury.cab@tec.tijuana.edu.mx', 'Aura#2026', 'Administrador', null],
    ['Angel Ivan Navarro Jimenez', 'angel.navarro@tec.tijuana.edu.mx', 'Aura#2026', 'Administrador', null],
    ['Operador de mostrador', 'operador@aura.local', 'Operador#2026', 'Usuario', '2027-12-31']
  ];
  const ids = [];
  for (const [nombre, correo, password, rol, expira] of cuentas) {
    const insert = await query(`
      INSERT INTO dbo.Usuarios (Nombre, Correo, PasswordHash, Rol, FechaExpiracion)
      OUTPUT INSERTED.Id AS Id
      VALUES (@n, @c, @h, @r, @f)
    `, {
      n: { type: sql.NVarChar(120), value: nombre },
      c: { type: sql.NVarChar(180), value: correo },
      h: { type: sql.NVarChar(200), value: bcrypt.hashSync(password, 10) },
      r: { type: sql.NVarChar(30), value: rol },
      f: { type: sql.Date, value: expira }
    });
    ids.push(insert.recordset[0].Id);
  }
  const secreto = encrypt(SQL_PASSWORD);
  const prod = await query(`
    INSERT INTO dbo.Instancias (
      Alias, NombreInstancia, HostLogico, Host, Puerto, DireccionIP, Plataforma, ModoAcceso,
      TipoAutenticacion, UsuarioSql, SecretoCifrado, Cifrado, ConfiarCertificado,
      SistemaOperativo, Motor, MonitoreoActivo
    )
    OUTPUT INSERTED.Id AS Id
    VALUES (
      N'Agencia_Viajes_Produccion', N'MSSQLSERVER', N'SRV-TEC-DB01', N'localhost', 1433, N'192.168.1.50',
      N'on-premise', N'directo', N'sql', N'aura_app', @s, 1, 1,
      N'Windows Server 2025', N'SQL Server 2025', 1
    )
  `, { s: { type: sql.NVarChar(500), value: secreto } });
  const cont = await query(`
    INSERT INTO dbo.Instancias (
      Alias, NombreInstancia, HostLogico, Host, Puerto, DireccionIP, Plataforma, ModoAcceso,
      TipoAutenticacion, UsuarioSql, SecretoCifrado, Cifrado, ConfiarCertificado,
      SistemaOperativo, Motor, MonitoreoActivo,
      CpuPct, MemoriaUsadaMb, MemoriaTotalMb, DiscoUsadoGb, DiscoTotalGb, IoStallMs,
      DatosMb, LogMb, NumeroBases, CpuCount, UltimoLatido, UltimoError
    )
    OUTPUT INSERTED.Id AS Id
    VALUES (
      N'Agencia_Viajes_Contingencia', N'MSSQLSERVER', N'SRV-TEC-DB02', N'127.0.0.1', 14330, N'192.168.1.60',
      N'on-premise', N'vpn', N'sql', N'aura_app', @s, 1, 1,
      N'Windows Server 2025', N'SQL Server 2025', 1,
      22, 10240, 24576, 210, 1000, 8,
      180, 64, 3, 4, DATEADD(HOUR, -2, SYSDATETIME()),
      N'No se estableció conexión con el host de contingencia.'
    )
  `, { s: { type: sql.NVarChar(500), value: secreto } });
  const idProd = prod.recordset[0].Id;
  const idCont = cont.recordset[0].Id;
  const tags = [
    [idProd, 'Producción', '#FFBD59'],
    [idProd, 'Crítico', '#FF3030'],
    [idProd, 'Datos Confidenciales', '#FFDE58'],
    [idCont, 'Contingencia', '#7EB6FF'],
    [idCont, 'Producción', '#FFBD59']
  ];
  for (const [id, nombre, color] of tags) {
    await query('INSERT INTO dbo.InstanciaEtiquetas (InstanciaId, Nombre, Color) VALUES (@i, @n, @c)', {
      i: { type: sql.Int, value: id },
      n: { type: sql.NVarChar(60), value: nombre },
      c: { type: sql.NVarChar(20), value: color }
    });
  }
  for (const userId of ids.slice(0, 3)) {
    await query('INSERT INTO dbo.UsuarioInstancia (UsuarioId, InstanciaId) VALUES (@u, @a), (@u, @b)', {
      u: { type: sql.Int, value: userId },
      a: { type: sql.Int, value: idProd },
      b: { type: sql.Int, value: idCont }
    });
    await query(`
      INSERT INTO dbo.Favoritos (UsuarioId, InstanciaId, NombreBase)
      VALUES (@u, @i, N'BD_Reservaciones'), (@u, @i, N'BD_Vuelos')
    `, {
      u: { type: sql.Int, value: userId },
      i: { type: sql.Int, value: idProd }
    });
  }
  await query('INSERT INTO dbo.UsuarioInstancia (UsuarioId, InstanciaId) VALUES (@u, @i)', {
    u: { type: sql.Int, value: ids[3] },
    i: { type: sql.Int, value: idProd }
  });
  const clases = [
    [idProd, 'BD_Reservaciones', 'Confidencial'],
    [idProd, 'BD_Vuelos', 'Interna'],
    [idProd, 'BD_Pagos', 'Restringida'],
    [idProd, 'AURA_DBA', 'Restringida']
  ];
  for (const [id, base, nivel] of clases) {
    await query('INSERT INTO dbo.ClasificacionDatos (InstanciaId, NombreBase, Nivel) VALUES (@i, @b, @n)', {
      i: { type: sql.Int, value: id },
      b: { type: sql.NVarChar(128), value: base },
      n: { type: sql.NVarChar(30), value: nivel }
    });
  }
  console.log('Usuarios, instancias y favoritos listos.');
}

async function main() {
  console.log('Creando la base de metadatos y el caso de la agencia...');
  sqlcmd(['-i', path.join(root, 'sql', '01_aura_metadata.sql')]);
  sqlcmd(['-i', path.join(root, 'sql', '02_agencia_viajes.sql')]);
  console.log('Creando el inicio de sesión del laboratorio...');
  crearLogin();
  const actual = leerEnv();
  const secret = escribirEnv(actual);
  await sembrar(actual.AURA_SECRET || secret);
  console.log('Setup terminado. Arranca la plataforma con: npm start');
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
