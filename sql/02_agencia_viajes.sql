/*
  Caso de estudio: bases operativas de la agencia de viajes.
  Incluye objetos con problemas reales a propósito (SELECT *, sin índice)
  para que el módulo de consultas optimizadas tenga hallazgos que reportar.
*/
IF DB_ID(N'BD_Reservaciones') IS NULL CREATE DATABASE BD_Reservaciones;
IF DB_ID(N'BD_Vuelos') IS NULL CREATE DATABASE BD_Vuelos;
IF DB_ID(N'BD_Pagos') IS NULL CREATE DATABASE BD_Pagos;
GO

ALTER DATABASE BD_Reservaciones SET RECOVERY FULL;
ALTER DATABASE BD_Pagos SET RECOVERY FULL;
ALTER DATABASE BD_Vuelos SET RECOVERY SIMPLE;
GO

USE BD_Reservaciones;
GO

IF OBJECT_ID(N'dbo.Clientes', N'U') IS NULL
CREATE TABLE dbo.Clientes (
  ClienteId INT IDENTITY(1,1) PRIMARY KEY,
  Nombre NVARCHAR(120) NOT NULL,
  Correo NVARCHAR(180) NOT NULL,
  Telefono NVARCHAR(30) NULL,
  Pais NVARCHAR(80) NOT NULL
);
GO

IF OBJECT_ID(N'dbo.Reservaciones', N'U') IS NULL
CREATE TABLE dbo.Reservaciones (
  ReservacionId INT IDENTITY(1,1) PRIMARY KEY,
  ClienteId INT NOT NULL REFERENCES dbo.Clientes(ClienteId),
  CodigoVuelo NVARCHAR(20) NOT NULL,
  Origen NVARCHAR(80) NOT NULL,
  Destino NVARCHAR(80) NOT NULL,
  FechaSalida DATETIME2 NOT NULL,
  Asientos INT NOT NULL,
  Total DECIMAL(12,2) NOT NULL,
  Estado NVARCHAR(30) NOT NULL
);
GO

IF OBJECT_ID(N'dbo.PagosReserva', N'U') IS NULL
CREATE TABLE dbo.PagosReserva (
  PagoId INT IDENTITY(1,1) PRIMARY KEY,
  ReservacionId INT NOT NULL REFERENCES dbo.Reservaciones(ReservacionId),
  Monto DECIMAL(12,2) NOT NULL,
  Metodo NVARCHAR(30) NOT NULL,
  FechaPago DATETIME2 NOT NULL
);
GO

CREATE OR ALTER PROCEDURE dbo.usp_ListadoCompleto
AS
BEGIN
  SET NOCOUNT ON;
  SELECT * FROM dbo.Reservaciones;
  SELECT * FROM dbo.Clientes;
END
GO

CREATE OR ALTER PROCEDURE dbo.usp_BuscarReservasCliente
  @ClienteId INT
AS
BEGIN
  SET NOCOUNT ON;
  SELECT * FROM dbo.Reservaciones WHERE ClienteId = @ClienteId;
END
GO

CREATE OR ALTER PROCEDURE dbo.usp_ReservasPorDestino
  @Destino NVARCHAR(80)
AS
BEGIN
  SET NOCOUNT ON;
  SELECT * FROM dbo.Reservaciones WHERE Destino LIKE N'%' + @Destino + N'%';
END
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Clientes)
BEGIN
  INSERT INTO dbo.Clientes (Nombre, Correo, Telefono, Pais) VALUES
  (N'Laura Méndez', N'laura.mendez@correo.com', N'6641002001', N'México'),
  (N'Hiroshi Tanaka', N'hiroshi.tanaka@correo.com', N'8130001122', N'Japón'),
  (N'Elena Ruiz', N'elena.ruiz@correo.com', N'5511223344', N'México'),
  (N'Marc Dubois', N'marc.dubois@correo.com', N'331445566', N'Francia'),
  (N'Sofía Herrera', N'sofia.herrera@correo.com', N'6642003004', N'México'),
  (N'Andrés Paredes', N'andres.paredes@correo.com', N'9983004411', N'México'),
  (N'Nora Ibrahim', N'nora.ibrahim@correo.com', N'9715001122', N'Emiratos Árabes'),
  (N'Diego Salazar', N'diego.salazar@correo.com', N'6647778899', N'México'),
  (N'Camila Ortega', N'camila.ortega@correo.com', N'2221110099', N'México'),
  (N'Peter Novak', N'peter.novak@correo.com', N'420777123', N'Chequia'),
  (N'Valeria Cruz', N'valeria.cruz@correo.com', N'6645550101', N'México'),
  (N'Kenji Sato', N'kenji.sato@correo.com', N'8132223344', N'Japón');

  INSERT INTO dbo.Reservaciones (ClienteId, CodigoVuelo, Origen, Destino, FechaSalida, Asientos, Total, Estado) VALUES
  (1, N'AM410', N'Tijuana', N'Ciudad de México', '2026-12-02T08:20:00', 2, 6400.00, N'Confirmada'),
  (2, N'JL058', N'Tokio', N'Ciudad de México', '2026-12-18T16:40:00', 1, 21450.00, N'Confirmada'),
  (3, N'Y4321', N'Tijuana', N'Cancún', '2026-11-28T11:05:00', 3, 9800.00, N'Pagada'),
  (4, N'AF178', N'París', N'Cancún', '2027-01-09T13:15:00', 2, 31200.00, N'Confirmada'),
  (5, N'AM408', N'Tijuana', N'Madrid', '2026-12-22T21:10:00', 1, 15890.00, N'Pendiente'),
  (6, N'VB221', N'Ciudad de México', N'Tijuana', '2026-11-20T19:40:00', 1, 2100.00, N'Pagada'),
  (7, N'EK142', N'Dubái', N'Ciudad de México', '2027-02-03T02:25:00', 2, 28600.00, N'Confirmada'),
  (8, N'AM412', N'Tijuana', N'Guadalajara', '2026-11-30T06:50:00', 4, 7200.00, N'Pagada'),
  (9, N'Y4902', N'Tijuana', N'Los Ángeles', '2026-12-05T09:15:00', 1, 1850.00, N'Cancelada'),
  (10, N'LH498', N'Fráncfort', N'Cancún', '2027-03-14T10:00:00', 2, 27440.00, N'Confirmada'),
  (11, N'AM722', N'Tijuana', N'Monterrey', '2026-12-11T15:30:00', 2, 4300.00, N'Pagada'),
  (12, N'NH180', N'Tokio', N'Tijuana', '2027-01-22T18:05:00', 1, 19870.00, N'Pendiente'),
  (1, N'AM410', N'Tijuana', N'Ciudad de México', '2027-01-16T08:20:00', 1, 3200.00, N'Confirmada'),
  (3, N'VB990', N'Cancún', N'Tijuana', '2027-01-04T17:45:00', 3, 10120.00, N'Confirmada'),
  (5, N'IB6402', N'Madrid', N'Ciudad de México', '2027-01-08T12:10:00', 1, 14330.00, N'Pagada');

  INSERT INTO dbo.PagosReserva (ReservacionId, Monto, Metodo, FechaPago)
  SELECT ReservacionId, Total, N'Tarjeta', DATEADD(DAY, -2, FechaSalida)
  FROM dbo.Reservaciones
  WHERE Estado = N'Pagada';
END
GO

DECLARE @i INT = 1;
WHILE @i <= 25
BEGIN
  EXEC dbo.usp_BuscarReservasCliente @ClienteId = 1;
  EXEC dbo.usp_ReservasPorDestino @Destino = N'Cancún';
  EXEC dbo.usp_ListadoCompleto;
  SET @i += 1;
END
GO

USE BD_Vuelos;
GO

IF OBJECT_ID(N'dbo.Aerolineas', N'U') IS NULL
CREATE TABLE dbo.Aerolineas (
  AerolineaId INT IDENTITY(1,1) PRIMARY KEY,
  Nombre NVARCHAR(120) NOT NULL,
  CodigoIata NVARCHAR(8) NOT NULL
);
GO

IF OBJECT_ID(N'dbo.Vuelos', N'U') IS NULL
CREATE TABLE dbo.Vuelos (
  VueloId INT IDENTITY(1,1) PRIMARY KEY,
  AerolineaId INT NOT NULL REFERENCES dbo.Aerolineas(AerolineaId),
  Codigo NVARCHAR(20) NOT NULL,
  Origen NVARCHAR(80) NOT NULL,
  Destino NVARCHAR(80) NOT NULL,
  Salida DATETIME2 NOT NULL,
  Asientos INT NOT NULL,
  Precio DECIMAL(12,2) NOT NULL
);
GO

CREATE OR ALTER PROCEDURE dbo.usp_VuelosDisponibles
  @Destino NVARCHAR(80)
AS
BEGIN
  SET NOCOUNT ON;
  SELECT * FROM dbo.Vuelos WHERE Destino LIKE N'%' + @Destino + N'%';
END
GO

CREATE OR ALTER PROCEDURE dbo.usp_MallaCompleta
AS
BEGIN
  SET NOCOUNT ON;
  SELECT * FROM dbo.Vuelos v, dbo.Aerolineas a WHERE v.AerolineaId = a.AerolineaId;
END
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Aerolineas)
BEGIN
  INSERT INTO dbo.Aerolineas (Nombre, CodigoIata) VALUES
  (N'Aeroméxico', N'AM'),
  (N'Viva', N'VB'),
  (N'Volaris', N'Y4'),
  (N'Japan Airlines', N'JL'),
  (N'Air France', N'AF');

  INSERT INTO dbo.Vuelos (AerolineaId, Codigo, Origen, Destino, Salida, Asientos, Precio) VALUES
  (1, N'AM410', N'Tijuana', N'Ciudad de México', '2026-12-02T08:20:00', 160, 3200.00),
  (1, N'AM408', N'Tijuana', N'Madrid', '2026-12-22T21:10:00', 220, 15890.00),
  (2, N'VB221', N'Ciudad de México', N'Tijuana', '2026-11-20T19:40:00', 180, 2100.00),
  (3, N'Y4321', N'Tijuana', N'Cancún', '2026-11-28T11:05:00', 186, 3400.00),
  (4, N'JL058', N'Tokio', N'Ciudad de México', '2026-12-18T16:40:00', 240, 21450.00),
  (5, N'AF178', N'París', N'Cancún', '2027-01-09T13:15:00', 260, 15600.00),
  (1, N'AM412', N'Tijuana', N'Guadalajara', '2026-11-30T06:50:00', 150, 1800.00),
  (3, N'Y4902', N'Tijuana', N'Los Ángeles', '2026-12-05T09:15:00', 140, 1850.00);
END
GO

DECLARE @j INT = 1;
WHILE @j <= 20
BEGIN
  EXEC dbo.usp_VuelosDisponibles @Destino = N'Cancún';
  EXEC dbo.usp_MallaCompleta;
  SET @j += 1;
END
GO

USE BD_Pagos;
GO

IF OBJECT_ID(N'dbo.Movimientos', N'U') IS NULL
CREATE TABLE dbo.Movimientos (
  MovimientoId INT IDENTITY(1,1) PRIMARY KEY,
  Referencia NVARCHAR(40) NOT NULL,
  Concepto NVARCHAR(160) NOT NULL,
  Monto DECIMAL(12,2) NOT NULL,
  Fecha DATETIME2 NOT NULL
);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Movimientos)
BEGIN
  INSERT INTO dbo.Movimientos (Referencia, Concepto, Monto, Fecha) VALUES
  (N'PAG-1001', N'Liquidación reserva TIJ-CUN', 9800.00, '2026-11-10T12:00:00'),
  (N'PAG-1002', N'Liquidación reserva MEX-TIJ', 2100.00, '2026-11-11T09:30:00'),
  (N'PAG-1003', N'Anticipo ruta TIJ-MAD', 5000.00, '2026-11-12T18:10:00'),
  (N'COM-2001', N'Comisión pasarela de pagos', -186.40, '2026-11-12T18:12:00');
END
GO
