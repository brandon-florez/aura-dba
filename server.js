require('dotenv').config();
const path = require('path');
const express = require('express');
const { connect } = require('./src/db');
const { mount } = require('./src/routes');
const { startCollector } = require('./src/collector');

async function main() {
  if (!process.env.AURA_SECRET) {
    console.error('Falta el archivo .env. Primero ejecuta: npm run setup');
    process.exit(1);
  }
  await connect();
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.static(path.join(__dirname, 'public')));
  mount(app);
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status || 500;
    console.error(error);
    res.status(status).json({ error: error.message || 'Ocurrió un error en el servidor.' });
  });
  startCollector();
  const port = Number(process.env.PORT || 3080);
  app.listen(port, () => {
    console.log(`AURA DBA disponible en http://localhost:${port}`);
  });
}

main().catch((error) => {
  console.error('No se pudo iniciar AURA DBA.');
  console.error(error.message);
  process.exit(1);
});
