const documentos = [
  {
    id: 'memoria',
    titulo: 'Memoria: funciones del DBA que AURA automatiza',
    resumen: 'De la supervisión manual al latido, la telemetría y el diagnóstico visual.',
    html: `
      <p>En la operación clásica, el administrador comprobaba la instancia con conexiones de prueba, leía el monitor del sistema y revisaba bitácoras de texto para saber si la agencia podía seguir vendiendo. AURA DBA concentra ese trabajo en un panel.</p>
      <p>El módulo Overview envía un latido a cada instancia enrolada. Si SRV-TEC-DB02 deja de responder, el estado pasa a inactivo sin que alguien ejecute un ping o un <em>test connection</em>. El mismo panel traduce procesador, memoria y almacenamiento a barras, y calcula un índice de salud con una fórmula propia.</p>
      <p>Eso cubre las funciones de disponibilidad, capacidad y diagnóstico de primer nivel. El tiempo que antes se iba en recolección queda libre para arquitectura, afinación de consultas y crecimiento de la agencia.</p>
    `
  },
  {
    id: 'formula',
    titulo: 'Fórmula del Health Score',
    resumen: 'Cómo se obtiene el porcentaje sano y el segmento unhealthy.',
    html: `
      <p>El índice parte de 100 y resta penalizaciones solo cuando un recurso cruza su umbral:</p>
      <ul>
        <li>Memoria por encima del 60 %: (uso − 60) × 0.16</li>
        <li>Procesador por encima del 80 %: (uso − 80) × 0.50</li>
        <li>Almacenamiento por encima del 75 %: (uso − 75) × 0.40</li>
        <li>Cada alerta severa de las últimas 24 horas: 1.5 puntos</li>
        <li>Latencia de E/S por encima de 20 ms: (ms − 20) × 0.05</li>
      </ul>
      <p>Con CPU al 35 %, memoria al 75 % y disco al 45 %, sin alertas, la única penalización es de memoria: 15 × 0.16 = 2.4. El resultado es 97.6 % healthy y 2.4 % unhealthy, que es el índice del caso de producción cuando los recursos están en ese nivel.</p>
    `
  },
  {
    id: 'arquitectura',
    titulo: 'Arquitectura de la solución',
    resumen: 'Cliente web, API Node y la instancia SQL Server del laboratorio.',
    html: `
      <p>El navegador es el cliente. Express entrega la interfaz y expone la API. Un colector en segundo plano lee vistas de administración del motor y guarda la telemetría en <strong>AURA_DBA</strong>. Las bases de la agencia (<strong>BD_Reservaciones</strong>, <strong>BD_Vuelos</strong> y <strong>BD_Pagos</strong>) viven en la misma instancia de laboratorio, enrolada con el alias del caso de estudio.</p>
      <p>Las contraseñas de la plataforma se guardan con bcrypt. Las credenciales SQL de cada instancia enrolada se guardan cifradas con AES-256-GCM. La bitácora registra ingresos, cambios de configuración y operaciones de respaldo.</p>
    `
  },
  {
    id: 'guia',
    titulo: 'Guía rápida de módulos',
    resumen: 'Qué problema resuelve cada sección del menú.',
    html: `
      <ul>
        <li><strong>Servers / Overview.</strong> Identidad de la instancia, etiquetas, latido, salud y recursos.</li>
        <li><strong>Instancias.</strong> Alta, pausa y baja del enrolamiento.</li>
        <li><strong>Bases de datos.</strong> Tamaño, recuperación, clasificación, copia, snapshot, movimiento y exclusión.</li>
        <li><strong>Capacidad.</strong> Semáforo de uso y proyección lineal del disco con el histórico capturado.</li>
        <li><strong>Consultas.</strong> Heurísticas sobre procedimientos y los índices que el optimizador echa de menos.</li>
        <li><strong>Respaldos.</strong> Completo, diferencial y de log, con restauración y limpieza.</li>
        <li><strong>Alertas y trazas.</strong> Errores del motor y lotes recientes ligados a su base y objeto.</li>
        <li><strong>Security.</strong> Cuentas de la plataforma, roles, acceso por instancia y bitácora.</li>
      </ul>
    `
  }
];

function listar() {
  return documentos.map(({ id, titulo, resumen }) => ({ id, titulo, resumen }));
}

function obtener(id) {
  return documentos.find((doc) => doc.id === id) || null;
}

module.exports = { listar, obtener };
