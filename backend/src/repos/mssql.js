// Repositorios sobre la base propia del portal (SQL Server). Todas las consultas son parametrizadas.
const { sql, getPortalPool } = require('../db/portalDb');

const CUENTA_COLS = `Id, DNI, Sexo, NombreCompleto, Email, Telefono, PasswordHash, FechaNacimiento,
  EmailVerificadoEn, TelefonoVerificadoEn, IdentidadVerificadaEn, MetodoIdentidad, Estado, CreadoEn`;

const toCuenta = (r) =>
  r && {
    id: Number(r.Id),
    dni: r.DNI,
    sexo: r.Sexo,
    nombreCompleto: r.NombreCompleto,
    email: r.Email,
    telefono: r.Telefono,
    passwordHash: r.PasswordHash,
    fechaNacimiento: r.FechaNacimiento ? new Date(r.FechaNacimiento).toISOString().slice(0, 10) : null,
    emailVerificadoEn: r.EmailVerificadoEn,
    telefonoVerificadoEn: r.TelefonoVerificadoEn,
    identidadVerificadaEn: r.IdentidadVerificadaEn,
    metodoIdentidad: r.MetodoIdentidad,
    estado: r.Estado,
    creadoEn: r.CreadoEn
  };

const CUENTA_PATCH = {
  dni: ['DNI', sql.VarChar(12)],
  sexo: ['Sexo', sql.Char(1)],
  nombreCompleto: ['NombreCompleto', sql.NVarChar(200)],
  email: ['Email', sql.NVarChar(254)],
  telefono: ['Telefono', sql.VarChar(30)],
  passwordHash: ['PasswordHash', sql.VarChar(255)],
  fechaNacimiento: ['FechaNacimiento', sql.Date],
  emailVerificadoEn: ['EmailVerificadoEn', sql.DateTime2(0)],
  telefonoVerificadoEn: ['TelefonoVerificadoEn', sql.DateTime2(0)],
  identidadVerificadaEn: ['IdentidadVerificadaEn', sql.DateTime2(0)],
  metodoIdentidad: ['MetodoIdentidad', sql.VarChar(30)],
  estado: ['Estado', sql.VarChar(20)]
};

function filaAcceso(x) {
  if (!x) return null;
  return {
    id: Number(x.Id),
    tokenHash: x.TokenHash,
    idCuenta: Number(x.IdCuenta),
    motivo: x.Motivo,
    creadoPor: x.CreadoPor,
    expiraEn: x.ExpiraEn,
    usadoEn: x.UsadoEn,
    revocado: Boolean(x.Revocado),
    creadoEn: x.CreadoEn
  };
}

function createMssqlRepos() {
  const req = async () => (await getPortalPool()).request();

  const cuentas = {
    async crear(d) {
      const r = await (await req())
        .input('dni', sql.VarChar(12), d.dni)
        .input('sexo', sql.Char(1), d.sexo)
        .input('nombre', sql.NVarChar(200), d.nombreCompleto)
        .input('email', sql.NVarChar(254), d.email)
        .input('tel', sql.VarChar(30), d.telefono || null)
        .input('hash', sql.VarChar(255), d.passwordHash)
        .query(`INSERT INTO dbo.Cuentas (DNI, Sexo, NombreCompleto, Email, Telefono, PasswordHash)
                OUTPUT INSERTED.Id VALUES (@dni, @sexo, @nombre, @email, @tel, @hash)`);
      return cuentas.porId(r.recordset[0].Id);
    },
    async porId(id) {
      const r = await (await req()).input('id', sql.BigInt, id).query(`SELECT ${CUENTA_COLS} FROM dbo.Cuentas WHERE Id = @id`);
      return toCuenta(r.recordset[0]) || null;
    },
    async porDni(dni) {
      const rows = await cuentas.porDniTodos(dni);
      return rows[0] || null;
    },
    async porDniTodos(dni) {
      const r = await (await req())
        .input('dni', sql.VarChar(12), dni)
        .query(`SELECT ${CUENTA_COLS} FROM dbo.Cuentas WHERE DNI = @dni ORDER BY Id`);
      return r.recordset.map(toCuenta);
    },
    async porEmail(email) {
      const r = await (await req())
        .input('email', sql.NVarChar(254), String(email || '').toLowerCase())
        .query(`SELECT ${CUENTA_COLS} FROM dbo.Cuentas WHERE LOWER(Email) = @email`);
      return toCuenta(r.recordset[0]) || null;
    },
    async buscar({ dni, email } = {}) {
      const request = await req();
      const where = [];
      if (dni) {
        request.input('dni', sql.VarChar(12), dni);
        where.push('DNI = @dni');
      }
      if (email) {
        request.input('email', sql.NVarChar(254), String(email).toLowerCase());
        where.push('LOWER(Email) = @email');
      }
      if (!where.length) return [];
      const r = await request.query(`SELECT ${CUENTA_COLS} FROM dbo.Cuentas WHERE ${where.join(' AND ')} ORDER BY Id`);
      return r.recordset.map(toCuenta);
    },
    async existeEmailVerificado(email, exceptId) {
      const r = await (await req())
        .input('email', sql.NVarChar(254), email)
        .input('id', sql.BigInt, exceptId || 0)
        .query('SELECT TOP 1 1 AS x FROM dbo.Cuentas WHERE Email = @email AND EmailVerificadoEn IS NOT NULL AND Id <> @id');
      return r.recordset.length > 0;
    },
    async actualizar(id, patch) {
      const request = (await req()).input('id', sql.BigInt, id);
      const sets = ['ActualizadoEn = SYSUTCDATETIME()'];
      for (const [key, value] of Object.entries(patch)) {
        const def = CUENTA_PATCH[key];
        if (!def) throw new Error(`Campo no actualizable: ${key}`);
        request.input(key, def[1], value);
        sets.push(`${def[0]} = @${key}`);
      }
      await request.query(`UPDATE dbo.Cuentas SET ${sets.join(', ')} WHERE Id = @id`);
      return cuentas.porId(id);
    }
  };

  const codigos = {
    async crear({ idCuenta, canal, proposito, codigoHash, expiraEn }) {
      const r = await (await req())
        .input('c', sql.BigInt, idCuenta)
        .input('canal', sql.VarChar(10), canal)
        .input('p', sql.VarChar(20), proposito)
        .input('h', sql.Char(64), codigoHash)
        .input('exp', sql.DateTime2(0), expiraEn)
        .query(`UPDATE dbo.CodigosVerificacion SET UsadoEn = SYSUTCDATETIME()
                  WHERE IdCuenta = @c AND Proposito = @p AND UsadoEn IS NULL;
                INSERT INTO dbo.CodigosVerificacion (IdCuenta, Canal, Proposito, CodigoHash, ExpiraEn)
                  OUTPUT INSERTED.Id VALUES (@c, @canal, @p, @h, @exp);`);
      return Number(r.recordset[0].Id);
    },
    async vigente(idCuenta, proposito) {
      const r = await (await req())
        .input('c', sql.BigInt, idCuenta)
        .input('p', sql.VarChar(20), proposito)
        .query(`SELECT TOP 1 Id, IdCuenta, CodigoHash, ExpiraEn, Intentos FROM dbo.CodigosVerificacion
                WHERE IdCuenta = @c AND Proposito = @p AND UsadoEn IS NULL AND ExpiraEn > SYSUTCDATETIME()
                ORDER BY Id DESC`);
      const x = r.recordset[0];
      return x ? { id: Number(x.Id), idCuenta: Number(x.IdCuenta), codigoHash: x.CodigoHash, expiraEn: x.ExpiraEn, intentos: x.Intentos } : null;
    },
    async sumarIntento(id) {
      await (await req()).input('id', sql.BigInt, id).query('UPDATE dbo.CodigosVerificacion SET Intentos = Intentos + 1 WHERE Id = @id');
    },
    async marcarUsado(id) {
      await (await req()).input('id', sql.BigInt, id).query('UPDATE dbo.CodigosVerificacion SET UsadoEn = SYSUTCDATETIME() WHERE Id = @id');
    }
  };

  const sesiones = {
    async crear(s) {
      await (await req())
        .input('id', sql.UniqueIdentifier, s.id)
        .input('c', sql.BigInt, s.idCuenta)
        .input('h', sql.Char(64), s.refreshHash)
        .input('ua', sql.DateTime2(0), s.ultimaActividad)
        .input('exp', sql.DateTime2(0), s.expiraEn)
        .input('ip', sql.VarChar(64), s.ip || null)
        .input('agent', sql.NVarChar(300), (s.userAgent || '').slice(0, 300) || null)
        .input('soporte', sql.Bit, s.esSoporte ? 1 : 0)
        .input('actor', sql.NVarChar(80), s.soporteActor || null)
        .input('acceso', sql.BigInt, s.idAccesoSoporte || null)
        .query(`INSERT INTO dbo.Sesiones (Id, IdCuenta, RefreshHash, UltimaActividad, ExpiraEn, Ip, UserAgent, EsSoporte, SoporteActor, IdAccesoSoporte)
                VALUES (@id, @c, @h, @ua, @exp, @ip, @agent, @soporte, @actor, @acceso)`);
    },
    async porId(id) {
      const r = await (await req())
        .input('id', sql.UniqueIdentifier, id)
        .query('SELECT Id, IdCuenta, RefreshHash, UltimaActividad, ExpiraEn, Revocada, EsSoporte, SoporteActor, IdAccesoSoporte FROM dbo.Sesiones WHERE Id = @id');
      const x = r.recordset[0];
      return x
        ? {
            id: String(x.Id).toLowerCase(),
            idCuenta: Number(x.IdCuenta),
            refreshHash: x.RefreshHash,
            ultimaActividad: x.UltimaActividad,
            expiraEn: x.ExpiraEn,
            revocada: Boolean(x.Revocada),
            esSoporte: Boolean(x.EsSoporte),
            soporteActor: x.SoporteActor || null,
            idAccesoSoporte: x.IdAccesoSoporte == null ? null : Number(x.IdAccesoSoporte)
          }
        : null;
    },
    async rotar(id, refreshHash, ultimaActividad) {
      await (await req())
        .input('id', sql.UniqueIdentifier, id)
        .input('h', sql.Char(64), refreshHash)
        .input('ua', sql.DateTime2(0), ultimaActividad)
        .query('UPDATE dbo.Sesiones SET RefreshHash = @h, UltimaActividad = @ua WHERE Id = @id');
    },
    async tocar(id, ultimaActividad) {
      await (await req())
        .input('id', sql.UniqueIdentifier, id)
        .input('ua', sql.DateTime2(0), ultimaActividad)
        .query('UPDATE dbo.Sesiones SET UltimaActividad = @ua WHERE Id = @id');
    },
    async revocar(id) {
      await (await req()).input('id', sql.UniqueIdentifier, id).query('UPDATE dbo.Sesiones SET Revocada = 1 WHERE Id = @id');
    },
    async revocarTodas(idCuenta) {
      await (await req()).input('c', sql.BigInt, idCuenta).query('UPDATE dbo.Sesiones SET Revocada = 1 WHERE IdCuenta = @c');
    }
  };

  const vinculos = {
    async upsert({ idCuenta, idEmpresa, idPaciente, estado, puntaje, motivo }) {
      const r = await (await req())
        .input('c', sql.BigInt, idCuenta)
        .input('e', sql.Int, idEmpresa)
        .input('p', sql.Int, idPaciente)
        .input('estado', sql.VarChar(12), estado)
        .input('puntaje', sql.Int, puntaje)
        .input('motivo', sql.NVarChar(200), motivo || null)
        .query(`
          DECLARE @prev VARCHAR(12) = (SELECT Estado FROM dbo.Vinculos WHERE IdCuenta = @c AND IdEmpresa = @e AND IDPaciente = @p);
          MERGE dbo.Vinculos AS t
          USING (SELECT @c AS IdCuenta, @e AS IdEmpresa, @p AS IDPaciente) AS s
          ON t.IdCuenta = s.IdCuenta AND t.IdEmpresa = s.IdEmpresa AND t.IDPaciente = s.IDPaciente
          WHEN MATCHED THEN UPDATE SET Estado = @estado, Puntaje = @puntaje, Motivo = @motivo, ActualizadoEn = SYSUTCDATETIME(),
            VerificadoEn = COALESCE(t.VerificadoEn, CASE WHEN @estado = 'confirmado' THEN SYSUTCDATETIME() END)
          WHEN NOT MATCHED THEN INSERT (IdCuenta, IdEmpresa, IDPaciente, Estado, Puntaje, Motivo, VerificadoEn)
            VALUES (@c, @e, @p, @estado, @puntaje, @motivo, CASE WHEN @estado = 'confirmado' THEN SYSUTCDATETIME() END)
          OUTPUT INSERTED.Id, @prev AS Prev;`);
      const row = r.recordset[0];
      return { id: Number(row.Id), idCuenta, idEmpresa, idPaciente, estado, puntaje, motivo, cambio: row.Prev !== estado };
    },
    async listarPorCuenta(idCuenta) {
      const r = await (await req())
        .input('c', sql.BigInt, idCuenta)
        .query('SELECT Id, IdEmpresa, IDPaciente, Estado, Puntaje, Motivo, VerificadoEn, CreadoEn FROM dbo.Vinculos WHERE IdCuenta = @c');
      return r.recordset.map((x) => ({
        id: Number(x.Id),
        idCuenta,
        idEmpresa: x.IdEmpresa,
        idPaciente: x.IDPaciente,
        estado: x.Estado,
        puntaje: x.Puntaje,
        motivo: x.Motivo,
        verificadoEn: x.VerificadoEn,
        creadoEn: x.CreadoEn
      }));
    },
    async registrarBusqueda(idCuenta, idEmpresa) {
      await (await req())
        .input('c', sql.BigInt, idCuenta)
        .input('e', sql.Int, idEmpresa)
        .query(`
          UPDATE dbo.BusquedasVinculo SET BuscadoEn = SYSUTCDATETIME() WHERE IdCuenta = @c AND IdEmpresa = @e;
          IF @@ROWCOUNT = 0
            BEGIN TRY
              INSERT INTO dbo.BusquedasVinculo (IdCuenta, IdEmpresa) VALUES (@c, @e);
            END TRY
            BEGIN CATCH
              IF ERROR_NUMBER() <> 2627 THROW;
            END CATCH`);
    },
    async busquedasPorCuenta(idCuenta) {
      const r = await (await req())
        .input('c', sql.BigInt, idCuenta)
        .query('SELECT IdEmpresa, BuscadoEn FROM dbo.BusquedasVinculo WHERE IdCuenta = @c');
      return new Map(r.recordset.map((x) => [x.IdEmpresa, x.BuscadoEn]));
    }
  };

  const empresas = {
    async listar() {
      const r = await (await req()).query(
        'SELECT IdEmpresa, Habilitada, NombreVisible, SeccionesVisibles, TiposAdjuntoVisibles, DemoraPublicacionHoras, FileServerUrl, PacsUrl FROM dbo.EmpresasPortal'
      );
      return r.recordset.map((x) => ({
        idEmpresa: x.IdEmpresa,
        habilitada: Boolean(x.Habilitada),
        nombreVisible: x.NombreVisible,
        seccionesVisibles: JSON.parse(x.SeccionesVisibles || '[]'),
        tiposAdjuntoVisibles: x.TiposAdjuntoVisibles ? JSON.parse(x.TiposAdjuntoVisibles) : null,
        demoraPublicacionHoras: x.DemoraPublicacionHoras,
        fileServerUrl: x.FileServerUrl || null,
        pacsUrl: x.PacsUrl || null
      }));
    }
  };

  const emails = {
    async encolar({ para, plantilla, datos }) {
      const r = await (await req())
        .input('para', sql.NVarChar(254), para)
        .input('pl', sql.VarChar(60), plantilla)
        .input('d', sql.NVarChar(sql.MAX), JSON.stringify(datos))
        .query('INSERT INTO dbo.EmailsSalida (Para, Plantilla, Datos) OUTPUT INSERTED.Id VALUES (@para, @pl, @d)');
      return Number(r.recordset[0].Id);
    },
    async tomarPendientes(limite) {
      // READPAST permite varias réplicas del back sin tomar el mismo email dos veces.
      const r = await (await req()).input('n', sql.Int, limite).query(`
        UPDATE TOP (@n) e SET Estado = 'enviando'
        OUTPUT INSERTED.Id, INSERTED.Para, INSERTED.Plantilla, INSERTED.Datos, INSERTED.Intentos
        FROM dbo.EmailsSalida e WITH (ROWLOCK, READPAST, UPDLOCK)
        WHERE e.Estado = 'pendiente' AND e.ProximoIntentoEn <= SYSUTCDATETIME()`);
      return r.recordset.map((x) => ({
        id: Number(x.Id),
        para: x.Para,
        plantilla: x.Plantilla,
        datos: x.Datos ? JSON.parse(x.Datos) : {},
        intentos: x.Intentos
      }));
    },
    async marcarEnviado(id) {
      await (await req())
        .input('id', sql.BigInt, id)
        .query(`UPDATE dbo.EmailsSalida SET Estado = 'enviado', Datos = NULL, EnviadoEn = SYSUTCDATETIME(),
                Intentos = Intentos + 1, UltimoError = NULL WHERE Id = @id`);
    },
    async marcarError(id, { error, proximoIntentoEn, fallido }) {
      await (await req())
        .input('id', sql.BigInt, id)
        .input('err', sql.NVarChar(400), String(error || '').slice(0, 400))
        .input('prox', sql.DateTime2(0), proximoIntentoEn)
        .input('f', sql.Bit, fallido ? 1 : 0)
        .query(`UPDATE dbo.EmailsSalida SET Intentos = Intentos + 1, UltimoError = @err, ProximoIntentoEn = @prox,
                Estado = CASE WHEN @f = 1 THEN 'fallido' ELSE 'pendiente' END,
                Datos = CASE WHEN @f = 1 THEN NULL ELSE Datos END
                WHERE Id = @id`);
    }
  };

  const enlaces = {
    async crear(d) {
      const r = await (await req())
        .input('th', sql.Char(64), d.tokenHash)
        .input('c', sql.BigInt, d.idCuenta)
        .input('e', sql.Int, d.idEmpresa)
        .input('v', sql.Int, d.numeroVisita)
        .input('alc', sql.VarChar(30), d.alcance)
        .input('rec', sql.NVarChar(500), d.recurso)
        .input('meta', sql.NVarChar(500), d.meta)
        .input('exp', sql.DateTime2(0), d.expiraEn)
        .input('mu', sql.Int, d.maxUsos)
        .query(`INSERT INTO dbo.EnlacesCompartidos
          (TokenHash, IdCuenta, IdEmpresa, NumeroVisita, Alcance, Recurso, Meta, ExpiraEn, MaxUsos)
          OUTPUT INSERTED.Id, INSERTED.CreadoEn
          VALUES (@th, @c, @e, @v, @alc, @rec, @meta, @exp, @mu)`);
      return {
        id: Number(r.recordset[0].Id),
        usos: 0,
        revocado: false,
        creadoEn: r.recordset[0].CreadoEn,
        ...d
      };
    },
    async porTokenHash(tokenHash) {
      const r = await (await req())
        .input('th', sql.Char(64), tokenHash)
        .query(`SELECT Id, TokenHash, IdCuenta, IdEmpresa, NumeroVisita, Alcance, Recurso, Meta,
                       ExpiraEn, MaxUsos, Usos, Revocado, CreadoEn
                FROM dbo.EnlacesCompartidos WHERE TokenHash = @th`);
      const x = r.recordset[0];
      return x
        ? {
            id: Number(x.Id),
            tokenHash: x.TokenHash,
            idCuenta: Number(x.IdCuenta),
            idEmpresa: x.IdEmpresa,
            numeroVisita: x.NumeroVisita,
            alcance: x.Alcance,
            recurso: x.Recurso,
            meta: x.Meta,
            expiraEn: x.ExpiraEn,
            maxUsos: x.MaxUsos == null ? null : Number(x.MaxUsos),
            usos: Number(x.Usos),
            revocado: Boolean(x.Revocado),
            creadoEn: x.CreadoEn
          }
        : null;
    },
    async listarPorVisita(idCuenta, idEmpresa, numeroVisita) {
      const r = await (await req())
        .input('c', sql.BigInt, idCuenta)
        .input('e', sql.Int, idEmpresa)
        .input('v', sql.Int, numeroVisita)
        .query(`SELECT TOP 50 Id, Alcance, Meta, ExpiraEn, MaxUsos, Usos, Revocado, CreadoEn
                FROM dbo.EnlacesCompartidos
                WHERE IdCuenta = @c AND IdEmpresa = @e AND NumeroVisita = @v
                ORDER BY CreadoEn DESC`);
      return r.recordset.map((x) => ({
        id: Number(x.Id),
        alcance: x.Alcance,
        meta: x.Meta,
        expiraEn: x.ExpiraEn,
        maxUsos: x.MaxUsos == null ? null : Number(x.MaxUsos),
        usos: Number(x.Usos),
        revocado: Boolean(x.Revocado),
        creadoEn: x.CreadoEn
      }));
    },
    async revocar(idCuenta, id) {
      const r = await (await req())
        .input('c', sql.BigInt, idCuenta)
        .input('id', sql.BigInt, id)
        .query(`UPDATE dbo.EnlacesCompartidos SET Revocado = 1
                WHERE Id = @id AND IdCuenta = @c AND Revocado = 0`);
      return r.rowsAffected[0] > 0;
    },
    async registrarUso(id) {
      await (await req())
        .input('id', sql.BigInt, id)
        .query('UPDATE dbo.EnlacesCompartidos SET Usos = Usos + 1 WHERE Id = @id');
    }
  };

  const accesosSoporte = {
    async crear(d) {
      const r = await (await req())
        .input('th', sql.Char(64), d.tokenHash)
        .input('c', sql.BigInt, d.idCuenta)
        .input('m', sql.NVarChar(200), d.motivo)
        .input('p', sql.NVarChar(80), d.creadoPor)
        .input('exp', sql.DateTime2(0), d.expiraEn)
        .input('ip', sql.VarChar(64), d.ip || null)
        .query(`INSERT INTO dbo.AccesosSoporte (TokenHash, IdCuenta, Motivo, CreadoPor, ExpiraEn, Ip)
                OUTPUT INSERTED.Id, INSERTED.CreadoEn
                VALUES (@th, @c, @m, @p, @exp, @ip)`);
      return { id: Number(r.recordset[0].Id), usadoEn: null, revocado: false, creadoEn: r.recordset[0].CreadoEn, ...d };
    },
    async porTokenHash(tokenHash) {
      const r = await (await req())
        .input('th', sql.Char(64), tokenHash)
        .query(`SELECT Id, TokenHash, IdCuenta, Motivo, CreadoPor, ExpiraEn, UsadoEn, Revocado, CreadoEn
                FROM dbo.AccesosSoporte WHERE TokenHash = @th`);
      return filaAcceso(r.recordset[0]);
    },
    async revocarPendientes(idCuenta) {
      await (await req())
        .input('c', sql.BigInt, idCuenta)
        .query('UPDATE dbo.AccesosSoporte SET Revocado = 1 WHERE IdCuenta = @c AND UsadoEn IS NULL AND Revocado = 0');
    },
    async consumir(tokenHash) {
      const r = await (await req())
        .input('th', sql.Char(64), tokenHash)
        .query(`UPDATE dbo.AccesosSoporte
                SET UsadoEn = SYSUTCDATETIME()
                OUTPUT INSERTED.Id, INSERTED.TokenHash, INSERTED.IdCuenta, INSERTED.Motivo, INSERTED.CreadoPor,
                       INSERTED.ExpiraEn, INSERTED.UsadoEn, INSERTED.Revocado, INSERTED.CreadoEn
                WHERE TokenHash = @th AND UsadoEn IS NULL AND Revocado = 0 AND ExpiraEn > SYSUTCDATETIME()`);
      return filaAcceso(r.recordset[0]);
    }
  };

  const auditoria = {
    async registrar({ idCuenta, accion, idEmpresa, recurso, ip, resultado }) {
      await (await req())
        .input('c', sql.BigInt, idCuenta || null)
        .input('a', sql.VarChar(60), accion)
        .input('e', sql.Int, idEmpresa || null)
        .input('r', sql.NVarChar(200), recurso ? String(recurso).slice(0, 200) : null)
        .input('ip', sql.VarChar(64), ip || null)
        .input('res', sql.VarChar(20), resultado)
        .query('INSERT INTO dbo.Auditoria (IdCuenta, Accion, IdEmpresa, Recurso, Ip, Resultado) VALUES (@c, @a, @e, @r, @ip, @res)');
    }
  };

  const metricas = {
    async resumen(desde) {
      const r = await (await req())
        .input('desde', sql.DateTime2(0), desde)
        .query(`
          SELECT
            (SELECT COUNT(*) FROM dbo.Cuentas WHERE Estado = 'activa') AS usuarios,
            (SELECT COUNT(DISTINCT s.IdCuenta)
               FROM dbo.Sesiones s
              WHERE ISNULL(s.EsSoporte, 0) = 0
                AND s.UltimaActividad >= @desde) AS usuariosActivosHoy
        `);
      const row = r.recordset[0] || {};
      return {
        usuarios: Number(row.usuarios) || 0,
        usuariosActivosHoy: Number(row.usuariosActivosHoy) || 0
      };
    }
  };

  const syncEmail = {
    /** Cuentas con email e identidad verificados que nunca se sincronizaron, cambiaron o ya les toca. */
    async pendientes(limite) {
      const r = await (await req()).input('n', sql.Int, limite).query(`
        SELECT TOP (@n) c.*, s.Email AS SyncEmail, s.DNI AS SyncDni, s.Fichas AS SyncFichas, s.Intentos AS SyncIntentos
        FROM (SELECT ${CUENTA_COLS} FROM dbo.Cuentas) c
        LEFT JOIN dbo.SyncEmailImedic s ON s.IdCuenta = c.Id
        WHERE c.Estado = 'activa' AND c.EmailVerificadoEn IS NOT NULL AND c.IdentidadVerificadaEn IS NOT NULL
          AND (s.IdCuenta IS NULL OR s.ProximoEn <= SYSUTCDATETIME()
               OR s.Email <> c.Email OR s.DNI <> c.DNI OR s.Sexo <> c.Sexo
               OR s.NombreCompleto COLLATE Latin1_General_BIN2 <> c.NombreCompleto COLLATE Latin1_General_BIN2)
        ORDER BY CASE WHEN s.IdCuenta IS NULL THEN 0 ELSE 1 END, s.ProximoEn, c.Id`);
      return r.recordset.map((x) => ({
        cuenta: toCuenta(x),
        previo: x.SyncEmail == null ? null : { email: x.SyncEmail, dni: x.SyncDni, fichas: JSON.parse(x.SyncFichas), intentos: x.SyncIntentos }
      }));
    },
    async guardar(cuenta, { fichas, intentos, proximoEn }) {
      await (await req())
        .input('c', sql.BigInt, cuenta.id)
        .input('e', sql.NVarChar(254), cuenta.email)
        .input('d', sql.VarChar(12), cuenta.dni)
        .input('nom', sql.NVarChar(200), cuenta.nombreCompleto)
        .input('sx', sql.Char(1), cuenta.sexo)
        .input('f', sql.NVarChar(sql.MAX), JSON.stringify(fichas))
        .input('i', sql.Int, intentos)
        .input('p', sql.DateTime2(0), proximoEn)
        .query(`
          MERGE dbo.SyncEmailImedic WITH (HOLDLOCK) AS t
          USING (SELECT @c AS IdCuenta) AS s ON t.IdCuenta = s.IdCuenta
          WHEN MATCHED THEN UPDATE SET Email = @e, DNI = @d, NombreCompleto = @nom, Sexo = @sx, Fichas = @f,
            Intentos = @i, ProximoEn = @p, ActualizadoEn = SYSUTCDATETIME()
          WHEN NOT MATCHED THEN INSERT (IdCuenta, Email, DNI, NombreCompleto, Sexo, Fichas, Intentos, ProximoEn)
            VALUES (@c, @e, @d, @nom, @sx, @f, @i, @p);`);
    }
  };

  return { kind: 'mssql', syncEmail, cuentas, codigos, sesiones, vinculos, empresas, emails, enlaces, accesosSoporte, auditoria, metricas };
}

module.exports = { createMssqlRepos };
