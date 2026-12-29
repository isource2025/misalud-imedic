-- Estado de la carga del email verificado en las fichas de iMedic (todas las empresas).
-- Guarda los datos de la cuenta con los que se sincronizó: si cambian, se vuelve a sincronizar.
-- Fichas: lista JSON de "idEmpresa:idPaciente" ya cargadas con este email y DNI.
CREATE TABLE dbo.SyncEmailImedic (
  IdCuenta         BIGINT         NOT NULL CONSTRAINT PK_SyncEmailImedic PRIMARY KEY
                                  CONSTRAINT FK_SyncEmailImedic_Cuenta REFERENCES dbo.Cuentas(Id) ON DELETE CASCADE,
  Email            NVARCHAR(254)  NOT NULL,
  DNI              VARCHAR(12)    NOT NULL,
  NombreCompleto   NVARCHAR(200)  NOT NULL,
  Sexo             CHAR(1)        NOT NULL,
  Fichas           NVARCHAR(MAX)  NOT NULL,
  Intentos         INT            NOT NULL,
  ProximoEn        DATETIME2(0)   NOT NULL,
  ActualizadoEn    DATETIME2(0)   NOT NULL CONSTRAINT DF_SyncEmailImedic_ActualizadoEn DEFAULT (SYSUTCDATETIME())
);
GO
