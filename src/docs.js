const documentos = [
  {
    id: 'memoria',
    titulo: 'Memoria: funciones del DBA que AURA automatiza',
    resumen: 'Disponibilidad, capacidad, mantenimiento, respaldo, seguridad y auditoría que el panel toma del trabajo manual del DBA.',
    html: `
      <p>La administración de bases de datos dejó de ser una ronda de comprobaciones hechas a mano. El administrador clásico verificaba que la instancia respondiera, medía el espacio, afinaba consultas, resguardaba la información, controlaba quién entra y reconstruía lo ocurrido cuando algo fallaba. AURA DBA concentra esas funciones en un panel conectado a un SQL Server real, sobre el caso de la agencia de viajes. Lo que sigue es el mapa entre esas funciones y los módulos que las cubren.</p>
      <h3>Disponibilidad</h3>
      <p>La función más inmediata es saber si el motor está arriba. Antes eso significaba abrir una sesión, ejecutar un ping o una prueba de conexión y mirar el monitor del sistema operativo. El colector de AURA envía un latido a cada instancia enrolada. Si el host responde, el Overview muestra el estado Activo, la hora de arranque y el instante del último latido. Si deja de responder, como ocurre con la instancia de contingencia apuntada a un puerto cerrado, el estado pasa a Inactivo y queda el error, sin que alguien tenga que conectarse a mano. Pausar el monitoreo distingue una instancia en mantenimiento de una instancia caída. Enrolar un segundo motor —con su host, puerto y autenticación— extiende esa vigilancia sin cambiar de herramienta.</p>
      <h3>Capacidad</h3>
      <p>El administrador vigila procesador, memoria y almacenamiento para anticipar el momento en que el servicio se degrada. El Overview traduce esas lecturas a barras y calcula un índice de salud propio: parte de 100 y solo penaliza al cruzar umbrales de memoria, CPU, disco, alertas severas y latencia de E/S. La planeación de capacidad compara lo disponible, lo utilizado y una holgura recomendada, con semáforo verde, amarillo o rojo, e incluye la latencia de cada recurso. La proyección de disco es una regresión lineal sobre las muestras que el colector guarda en AURA_DBA. La decisión de crecer un volumen deja de depender de una revisión ocasional del disco.</p>
      <h3>Mantenimiento y afinación</h3>
      <p>En la operación cotidiana se revisan procedimientos lentos, índices ausentes y patrones que obligan al motor a leer de más. El módulo de consultas recorre procedimientos y vistas de las bases de la agencia. Marca el uso de SELECT *, las uniones escritas con comas y los LIKE con comodín al inicio, y añade los índices que el optimizador echa de menos, con un porcentaje estimado de mejora y la fecha del análisis. Copiar una base, tomar un snapshot, mover archivos de datos y de log, o excluir una base del monitoreo, cubren las tareas de almacenamiento que antes vivían en scripts sueltos. Esas operaciones se ejecutan en la instancia enrolada, no en un catálogo simulado.</p>
      <h3>Respaldo y recuperación</h3>
      <p>Proteger la información es la responsabilidad que no se delega. AURA registra cada respaldo completo, diferencial o de log: quién lo pidió, cuándo, sobre qué base, en qué ruta y si terminó bien o con error. Compresión, truncado, solo copia y cifrado quedan en esa bitácora. Restaurar puede dejar la base en línea o en estado RESTORING, para aplicar después el respaldo de log. La limpieza marca los respaldos viejos y, cuando el archivo está en este equipo, lo borra; en un servidor remoto el registro se cierra y el archivo permanece en el motor. El Insight resume la tasa de éxito, el conteo por tipo, el último completado y el último error: la lectura que se necesita antes de dar por cerrada la ventana de mantenimiento.</p>
      <h3>Seguridad y auditoría</h3>
      <p>El administrador de la plataforma no es el inicio de sesión del motor. AURA guarda las contraseñas con bcrypt, cifra con AES-256-GCM las credenciales SQL de cada instancia y distingue el rol Administrador del rol Usuario. Cada cuenta puede expirar y puede quedar limitada a ciertas instancias mediante una lista de verificación. El panel de Security muestra el total de credenciales y la distribución de esos roles. La bitácora anota ingresos, cambios de configuración y operaciones críticas. Las alertas severas listan origen, código, fecha y mensaje, con búsqueda. El análisis de trazas correlaciona el lote ejecutado con la base y el objeto, de modo que una incidencia se reconstruye sin recorrer a ciegas el registro del motor.</p>
      <p>En conjunto, el software automatiza la recolección, el diagnóstico de primer nivel y el registro de las acciones. El criterio —cuándo crecer un disco, qué índice crear, cuándo restaurar— sigue siendo del administrador. Lo que cambia es que ese criterio se apoya en datos actuales de la instancia, no en una revisión que alguien recordó hacer.</p>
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
