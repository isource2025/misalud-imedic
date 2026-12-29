-- Nueva regla de vinculación (DNI + nombre): se olvidan las búsquedas anteriores para que cada cuenta
-- vuelva a evaluar sus fichas la próxima vez que entre al portal. Los vínculos existentes se conservan.
DELETE FROM dbo.BusquedasVinculo;
GO
