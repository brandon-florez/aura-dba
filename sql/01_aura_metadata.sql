/*
  AURA DBA — base de metadatos de la plataforma.
  Guarda usuarios, instancias enroladas, bitácora, respaldos y telemetría.
  La ejecución es idempotente: se puede correr de nuevo sin perder el esquema.
*/
IF DB_ID(N'AURA_DBA') IS NULL
  CREATE DATABASE AURA_DBA;
GO

USE AURA_DBA;
GO

IF OBJECT_ID(N'dbo.Usuarios', N'U') IS NULL
CREATE TABLE dbo.Usuarios (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  Nombre NVARCHAR(120) NOT NULL,
  Correo NVARCHAR(180) NOT NULL UNIQUE,
  PasswordHash NVARCHAR(200) NOT NULL,
  Rol NVARCHAR(30) NOT NULL CONSTRAINT CK_Usuarios_Rol CHECK (Rol IN (N'Administrador', N'Usuario')),
  Activo BIT NOT NULL CONSTRAINT DF_Usuarios_Activo DEFAULT (1),
  FechaExpiracion DATE NULL,
  FechaCreacion DATETIME2 NOT NULL CONSTRAINT DF_Usuarios_Alta DEFAULT (SYSDATETIME())
);
GO

IF OBJECT_ID(N'dbo.Instancias', N'U') IS NULL
CREATE TABLE dbo.Instancias (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  Alias NVARCHAR(120) NOT NULL,
  NombreInstancia NVARCHAR(120) NOT NULL,
  HostLogico NVARCHAR(120) NULL,
  Host NVARCHAR(180) NOT NULL,
  Puerto INT NOT NULL CONSTRAINT DF_Inst_Puerto DEFAULT (1433),
  DireccionIP NVARCHAR(60) NULL,
  Plataforma NVARCHAR(40) NOT NULL,
  ModoAcceso NVARCHAR(40) NOT NULL,
  TipoAutenticacion NVARCHAR(40) NOT NULL,
  UsuarioSql NVARCHAR(120) NULL,
  SecretoCifrado NVARCHAR(500) NULL,
  Cifrado BIT NOT NULL CONSTRAINT DF_Inst_Cifrado DEFAULT (1),
  ConfiarCertificado BIT NOT NULL CONSTRAINT DF_Inst_Trust DEFAULT (1),
  CredencialSo NVARCHAR(180) NULL,
  SistemaOperativo NVARCHAR(120) NULL,
  SistemaOperativoDetectado NVARCHAR(180) NULL,
  Motor NVARCHAR(80) NULL,
  VersionMotor NVARCHAR(160) NULL,
  Edicion NVARCHAR(160) NULL,
  HoraArranque DATETIME2 NULL,
  MonitoreoActivo BIT NOT NULL CONSTRAINT DF_Inst_Mon DEFAULT (1),
  FechaAlta DATETIME2 NOT NULL CONSTRAINT DF_Inst_Alta DEFAULT (SYSDATETIME()),
  UltimoChequeo DATETIME2 NULL,
  UltimoLatido DATETIME2 NULL,
  UltimoError NVARCHAR(400) NULL,
  CpuPct DECIMAL(6,2) NULL,
  MemoriaUsadaMb INT NULL,
  MemoriaTotalMb INT NULL,
  DiscoUsadoGb DECIMAL(12,2) NULL,
  DiscoTotalGb DECIMAL(12,2) NULL,
  IoStallMs DECIMAL(12,2) NULL,
  CpuCount INT NULL,
  NumeroBases INT NULL,
  DatosMb DECIMAL(14,2) NULL,
  LogMb DECIMAL(14,2) NULL,
  ColaCpu DECIMAL(8,2) NULL,
  GrantsPendientes INT NULL
);
GO

IF OBJECT_ID(N'dbo.InstanciaEtiquetas', N'U') IS NULL
CREATE TABLE dbo.InstanciaEtiquetas (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id) ON DELETE CASCADE,
  Nombre NVARCHAR(60) NOT NULL,
  Color NVARCHAR(20) NOT NULL
);
GO

IF OBJECT_ID(N'dbo.UsuarioInstancia', N'U') IS NULL
CREATE TABLE dbo.UsuarioInstancia (
  UsuarioId INT NOT NULL REFERENCES dbo.Usuarios(Id) ON DELETE CASCADE,
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id) ON DELETE CASCADE,
  CONSTRAINT PK_UsuarioInstancia PRIMARY KEY (UsuarioId, InstanciaId)
);
GO

IF OBJECT_ID(N'dbo.BasesExcluidas', N'U') IS NULL
CREATE TABLE dbo.BasesExcluidas (
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id) ON DELETE CASCADE,
  NombreBase NVARCHAR(128) NOT NULL,
  CONSTRAINT PK_BasesExcluidas PRIMARY KEY (InstanciaId, NombreBase)
);
GO

IF OBJECT_ID(N'dbo.ClasificacionDatos', N'U') IS NULL
CREATE TABLE dbo.ClasificacionDatos (
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id) ON DELETE CASCADE,
  NombreBase NVARCHAR(128) NOT NULL,
  Nivel NVARCHAR(30) NOT NULL,
  CONSTRAINT PK_Clasificacion PRIMARY KEY (InstanciaId, NombreBase)
);
GO

IF OBJECT_ID(N'dbo.Favoritos', N'U') IS NULL
CREATE TABLE dbo.Favoritos (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  UsuarioId INT NOT NULL REFERENCES dbo.Usuarios(Id) ON DELETE CASCADE,
  InstanciaId INT NOT NULL,
  NombreBase NVARCHAR(128) NOT NULL
);
GO

IF OBJECT_ID(N'dbo.Recientes', N'U') IS NULL
CREATE TABLE dbo.Recientes (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  UsuarioId INT NOT NULL REFERENCES dbo.Usuarios(Id) ON DELETE CASCADE,
  Ruta NVARCHAR(200) NOT NULL,
  Titulo NVARCHAR(200) NOT NULL,
  Fecha DATETIME2 NOT NULL CONSTRAINT DF_Recientes_Fecha DEFAULT (SYSDATETIME())
);
GO

IF OBJECT_ID(N'dbo.Bitacora', N'U') IS NULL
CREATE TABLE dbo.Bitacora (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  UsuarioId INT NULL,
  Accion NVARCHAR(80) NOT NULL,
  Detalle NVARCHAR(500) NULL,
  Fecha DATETIME2 NOT NULL CONSTRAINT DF_Bitacora_Fecha DEFAULT (SYSDATETIME())
);
GO

IF OBJECT_ID(N'dbo.Notificaciones', N'U') IS NULL
CREATE TABLE dbo.Notificaciones (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  UsuarioId INT NULL,
  Titulo NVARCHAR(160) NOT NULL,
  Mensaje NVARCHAR(500) NOT NULL,
  Leida BIT NOT NULL CONSTRAINT DF_Notif_Leida DEFAULT (0),
  Fecha DATETIME2 NOT NULL CONSTRAINT DF_Notif_Fecha DEFAULT (SYSDATETIME())
);
GO

IF OBJECT_ID(N'dbo.Metricas', N'U') IS NULL
CREATE TABLE dbo.Metricas (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id) ON DELETE CASCADE,
  Fecha DATETIME2 NOT NULL CONSTRAINT DF_Metricas_Fecha DEFAULT (SYSDATETIME()),
  CpuPct DECIMAL(6,2) NOT NULL,
  MemoriaUsadaMb INT NOT NULL,
  MemoriaTotalMb INT NOT NULL,
  DiscoUsadoGb DECIMAL(12,2) NOT NULL,
  DiscoTotalGb DECIMAL(12,2) NOT NULL,
  DatosMb DECIMAL(14,2) NULL,
  LogMb DECIMAL(14,2) NULL
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Metricas_Instancia_Fecha')
  CREATE INDEX IX_Metricas_Instancia_Fecha ON dbo.Metricas(InstanciaId, Fecha DESC);
GO

IF OBJECT_ID(N'dbo.Respaldos', N'U') IS NULL
CREATE TABLE dbo.Respaldos (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id),
  BaseDatos NVARCHAR(128) NOT NULL,
  Tipo NVARCHAR(30) NOT NULL,
  Destino NVARCHAR(30) NOT NULL,
  Ruta NVARCHAR(400) NULL,
  Compresion BIT NOT NULL CONSTRAINT DF_Resp_Comp DEFAULT (0),
  TruncarLog BIT NOT NULL CONSTRAINT DF_Resp_Trunc DEFAULT (0),
  SoloCopia BIT NOT NULL CONSTRAINT DF_Resp_Copy DEFAULT (0),
  Cifrado BIT NOT NULL CONSTRAINT DF_Resp_Cif DEFAULT (0),
  Estado NVARCHAR(30) NOT NULL,
  SolicitadoPor INT NULL,
  FechaSolicitud DATETIME2 NOT NULL CONSTRAINT DF_Resp_Sol DEFAULT (SYSDATETIME()),
  FechaFin DATETIME2 NULL,
  Error NVARCHAR(800) NULL
);
GO

IF OBJECT_ID(N'dbo.AnalisisConsultas', N'U') IS NULL
CREATE TABLE dbo.AnalisisConsultas (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id) ON DELETE CASCADE,
  Identificador NVARCHAR(40) NOT NULL,
  NombreObjeto NVARCHAR(200) NOT NULL,
  BaseDatos NVARCHAR(128) NOT NULL,
  MejoraPct DECIMAL(6,2) NOT NULL,
  Hallazgo NVARCHAR(600) NOT NULL,
  FechaAnalisis DATETIME2 NOT NULL CONSTRAINT DF_Analisis_Fecha DEFAULT (SYSDATETIME())
);
GO

IF OBJECT_ID(N'dbo.Alertas', N'U') IS NULL
CREATE TABLE dbo.Alertas (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id) ON DELETE CASCADE,
  Origen NVARCHAR(120) NOT NULL,
  CodigoError NVARCHAR(40) NOT NULL,
  Mensaje NVARCHAR(800) NOT NULL,
  Fecha DATETIME2 NOT NULL,
  Severidad NVARCHAR(20) NOT NULL,
  Firma NVARCHAR(64) NOT NULL,
  CONSTRAINT UQ_Alertas_Firma UNIQUE (InstanciaId, Firma)
);
GO

IF OBJECT_ID(N'dbo.Trazas', N'U') IS NULL
CREATE TABLE dbo.Trazas (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id) ON DELETE CASCADE,
  Evento NVARCHAR(120) NOT NULL,
  Objeto NVARCHAR(200) NULL,
  BaseDatos NVARCHAR(128) NULL,
  LoginName NVARCHAR(120) NULL,
  Detalle NVARCHAR(500) NULL,
  Fecha DATETIME2 NOT NULL
);
GO

IF OBJECT_ID(N'dbo.Sesiones', N'U') IS NULL
CREATE TABLE dbo.Sesiones (
  Token NVARCHAR(80) PRIMARY KEY,
  UsuarioId INT NOT NULL REFERENCES dbo.Usuarios(Id) ON DELETE CASCADE,
  Expira DATETIME2 NOT NULL
);
GO

IF OBJECT_ID(N'dbo.Configuracion', N'U') IS NULL
CREATE TABLE dbo.Configuracion (
  Clave NVARCHAR(80) PRIMARY KEY,
  Valor NVARCHAR(200) NOT NULL
);
GO

IF OBJECT_ID(N'dbo.Copias', N'U') IS NULL
CREATE TABLE dbo.Copias (
  Id INT IDENTITY(1,1) PRIMARY KEY,
  InstanciaId INT NOT NULL REFERENCES dbo.Instancias(Id) ON DELETE CASCADE,
  NombreBase NVARCHAR(128) NOT NULL,
  Origen NVARCHAR(128) NOT NULL,
  Tipo NVARCHAR(20) NOT NULL,
  Fecha DATETIME2 NOT NULL CONSTRAINT DF_Copias_Fecha DEFAULT (SYSDATETIME())
);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Configuracion WHERE Clave = N'retencion_dias')
  INSERT INTO dbo.Configuracion (Clave, Valor) VALUES (N'retencion_dias', N'30');
IF NOT EXISTS (SELECT 1 FROM dbo.Configuracion WHERE Clave = N'intervalo_latido_ms')
  INSERT INTO dbo.Configuracion (Clave, Valor) VALUES (N'intervalo_latido_ms', N'3000');
IF NOT EXISTS (SELECT 1 FROM dbo.Configuracion WHERE Clave = N'plan')
  INSERT INTO dbo.Configuracion (Clave, Valor) VALUES (N'plan', N'AURA Monitor Académico');
GO

/* Certificado para respaldos cifrados, en la instancia de laboratorio. */
USE master;
GO
IF NOT EXISTS (SELECT 1 FROM sys.symmetric_keys WHERE name = N'##MS_DatabaseMasterKey##')
  CREATE MASTER KEY ENCRYPTION BY PASSWORD = N'AuraMasterKey_2026!Lab';
GO
IF NOT EXISTS (SELECT 1 FROM sys.certificates WHERE name = N'AURA_BackupCert')
  CREATE CERTIFICATE AURA_BackupCert WITH SUBJECT = N'Certificado de respaldos AURA DBA';
GO
