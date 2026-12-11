-- Links de un solo uso para que soporte entre a una cuenta de paciente.
IF OBJECT_ID('dbo.AccesosSoporte', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.AccesosSoporte (
    Id          BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AccesosSoporte PRIMARY KEY,
    TokenHash   CHAR(64)       NOT NULL,
    IdCuenta    BIGINT         NOT NULL,
    Motivo      NVARCHAR(200)  NOT NULL,
    CreadoPor   NVARCHAR(80)   NOT NULL,
    ExpiraEn    DATETIME2(0)   NOT NULL,
    UsadoEn     DATETIME2(0)   NULL,
    Revocado    BIT            NOT NULL CONSTRAINT DF_AccesosSoporte_Revocado DEFAULT (0),
    CreadoEn    DATETIME2(0)   NOT NULL CONSTRAINT DF_AccesosSoporte_Creado DEFAULT (SYSUTCDATETIME()),
    Ip          VARCHAR(64)    NULL,
    CONSTRAINT UQ_AccesosSoporte_TokenHash UNIQUE (TokenHash),
    CONSTRAINT FK_AccesosSoporte_Cuenta FOREIGN KEY (IdCuenta) REFERENCES dbo.Cuentas(Id)
  );
  CREATE INDEX IX_AccesosSoporte_Cuenta ON dbo.AccesosSoporte (IdCuenta, CreadoEn DESC);
END
GO

IF COL_LENGTH('dbo.Sesiones', 'EsSoporte') IS NULL
  ALTER TABLE dbo.Sesiones ADD EsSoporte BIT NOT NULL CONSTRAINT DF_Sesiones_EsSoporte DEFAULT (0);
GO

IF COL_LENGTH('dbo.Sesiones', 'SoporteActor') IS NULL
  ALTER TABLE dbo.Sesiones ADD SoporteActor NVARCHAR(80) NULL;
GO

IF COL_LENGTH('dbo.Sesiones', 'IdAccesoSoporte') IS NULL
  ALTER TABLE dbo.Sesiones ADD IdAccesoSoporte BIGINT NULL;
GO
