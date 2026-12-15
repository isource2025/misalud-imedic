-- Un DNI puede aparecer en más de una cuenta (homónimos / cargas erróneas).
-- El email verificado sigue siendo único. El login con DNI duplicado pide elegir la cuenta.
ALTER TABLE dbo.Cuentas DROP CONSTRAINT UQ_Cuentas_DNI;
GO

CREATE INDEX IX_Cuentas_DNI ON dbo.Cuentas (DNI);
GO
