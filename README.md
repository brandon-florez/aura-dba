# AURA DBA

Suite de administración y monitoreo para el caso de estudio de una agencia de viajes sobre SQL Server. El panel de inicio reproduce el Overview de la entrega de la unidad 4 y, a partir de ahí, cubre el enrolamiento de instancias, el espacio en disco, la afinación, los respaldos, las alertas y el control de acceso de la plataforma.

## Requisitos

- Node.js 18 o superior
El motor de este laboratorio está en modo de autenticación de Windows. AURA se conecta con la cuenta de Windows que ejecuta `npm start` (la misma con la que `sqlcmd -E` entra al servidor). No hace falta activar la autenticación mixta.
- `sqlcmd` disponible en el PATH

## Puesta en marcha

```powershell
npm install
npm run setup
npm start
```

Abre `http://localhost:3080`.

`npm run setup` crea:

- la base de metadatos `AURA_DBA`
- las bases del caso `BD_Reservaciones`, `BD_Vuelos` y `BD_Pagos`
- el inicio de sesión `aura_app`, creado por si más adelante se habilita autenticación de SQL Server. Hoy el motor solo acepta Windows, así que la plataforma entra con la cuenta de Windows del operador.
- el certificado `AURA_BackupCert` para respaldos cifrados
- el archivo `.env`, que no se versiona

## Cuentas de la plataforma

| Correo | Contraseña | Rol |
| --- | --- | --- |
| brandon.florez@tec.tijuana.edu.mx | Aura#2026 | Administrador |
| isury.cab@tec.tijuana.edu.mx | Aura#2026 | Administrador |
| angel.navarro@tec.tijuana.edu.mx | Aura#2026 | Administrador |
| operador@aura.local | Operador#2026 | Usuario, solo producción, expira el 31/12/2027 |

Las contraseñas se guardan con bcrypt. Las credenciales SQL de cada instancia enrolada se guardan con AES-256-GCM.

## Instancias del caso

- **Agencia_Viajes_Produccion** se presenta como `SRV-TEC-DB01` / `192.168.1.50` y se conecta de verdad a `localhost:1433`.
- **Agencia_Viajes_Contingencia** se presenta como `SRV-TEC-DB02` y apunta a `127.0.0.1:14330`, un puerto cerrado, para que el latido la marque inactiva sin intervención manual.

## Health Score

El índice parte de 100 y solo penaliza al cruzar un umbral:

- memoria mayor a 60 %: `(uso - 60) × 0.16`
- procesador mayor a 80 %: `(uso - 80) × 0.50`
- almacenamiento mayor a 75 %: `(uso - 75) × 0.40`
- cada alerta severa de las últimas 24 horas: `1.5`
- latencia de E/S mayor a 20 ms: `(ms - 20) × 0.05`

Con CPU al 35 %, memoria al 75 % y disco al 45 %, sin alertas, el resultado es 97.6 % healthy.

## Arquitectura

El navegador habla con Express. Un colector lee las vistas de administración del motor y guarda la telemetría en `AURA_DBA`. Los respaldos se escriben en el directorio de backup de la instancia. La proyección de disco es una regresión lineal sobre las muestras reales de ese colector.

## Módulos

Servers (Overview, instancias, bases, capacidad, consultas, respaldos, alertas, trazas y desempeño), Security, Gateway, Subscription, Document y Favorites.
