const sql = require('mssql/msnodesqlv8');

let pool;

function sqlConfig() {
  const server = process.env.AURA_SQL_SERVER || 'localhost';
  return {
    connectionString: `Driver={ODBC Driver 18 for SQL Server};Server=${server};Database=AURA_DBA;Trusted_Connection=Yes;TrustServerCertificate=Yes;`,
    driver: 'msnodesqlv8',
    requestTimeout: 120000
  };
}

function externalConfig({ host, puerto, usuario, password, cifrado = true, confiarCertificado = true, windows = false }) {
  const trust = confiarCertificado ? 'Yes' : 'No';
  const encrypt = cifrado ? 'Yes' : 'No';
  const auth = windows
    ? 'Trusted_Connection=Yes;'
    : `Uid=${usuario};Pwd={${String(password).replace(/}/g, '}}')};`;
  return {
    connectionString: `Driver={ODBC Driver 18 for SQL Server};Server=${host},${puerto};Database=master;${auth}Encrypt=${encrypt};TrustServerCertificate=${trust};Connection Timeout=3;`,
    driver: 'msnodesqlv8',
    requestTimeout: 20000
  };
}

async function connect() {
  pool = await new sql.ConnectionPool(sqlConfig()).connect();
  return pool;
}

function getPool() {
  if (!pool) throw new Error('No hay conexión con SQL Server.');
  return pool;
}

async function query(text, inputs = {}) {
  const request = getPool().request();
  Object.entries(inputs).forEach(([name, value]) => {
    if (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, 'type')) {
      request.input(name, value.type, value.value);
    } else {
      request.input(name, value);
    }
  });
  return request.query(text);
}

function ident(name) {
  const value = String(name || '');
  if (!/^[\p{L}0-9_ ]+$/u.test(value)) {
    const error = new Error('Nombre de base u objeto no válido.');
    error.status = 400;
    throw error;
  }
  return `[${value.replace(/]/g, ']]')}]`;
}

const PROTEGIDAS = new Set(['master', 'model', 'msdb', 'tempdb', 'AURA_DBA']);

function assertOperable(nombre) {
  if (PROTEGIDAS.has(String(nombre))) {
    const error = new Error(`La base ${nombre} forma parte del motor o de la plataforma y no se modifica desde esta operación.`);
    error.status = 400;
    throw error;
  }
  return ident(nombre);
}

module.exports = { sql, connect, getPool, query, ident, assertOperable, sqlConfig, externalConfig };
