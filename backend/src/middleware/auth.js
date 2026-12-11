const sessions = require('../services/sessions');
const { getRepos } = require('../repos');
const { unauthorized, forbidden, asyncHandler } = require('../lib/errors');

const requireAuth = asyncHandler(async (req, res, next) => {
  const token = req.cookies?.[sessions.COOKIE_AT];
  const payload = token && sessions.verificarAccess(token);
  if (!payload) throw unauthorized();
  const sesion = await sessions.validarSesion(payload.sid, payload.idCuenta);
  if (!sesion) {
    sessions.clearCookies(res);
    throw unauthorized('Tu sesión venció. Ingresá de nuevo.', 'SESION_VENCIDA');
  }
  const cuenta = await getRepos().cuentas.porId(payload.idCuenta);
  if (!cuenta || cuenta.estado !== 'activa') throw unauthorized();
  req.cuenta = cuenta;
  req.sesion = {
    sid: payload.sid,
    esSoporte: Boolean(sesion.esSoporte),
    soporteActor: sesion.soporteActor || null
  };
  next();
});

/** Los datos clínicos exigen email verificado e identidad validada. */
const requireIdentidad = (req, res, next) => {
  if (!req.cuenta?.emailVerificadoEn) return next(forbidden('Verificá tu email para continuar.', 'EMAIL_NO_VERIFICADO'));
  if (!req.cuenta?.identidadVerificadaEn) return next(forbidden('Validá tu identidad para ver tu información clínica.', 'IDENTIDAD_NO_VERIFICADA'));
  // Soporte tiene que poder ver la cuenta aunque el paciente todavía no haya cargado el teléfono.
  if (!req.cuenta?.telefono && !req.sesion?.esSoporte) return next(forbidden('Cargá tu teléfono para continuar.', 'TELEFONO_REQUERIDO'));
  next();
};

/** Una sesión abierta con un link de soporte no modifica la cuenta ni crea links nuevos. */
const bloquearSiSoporte = (req, res, next) => {
  if (req.sesion?.esSoporte) {
    return next(forbidden('Esta acción no está disponible en una sesión de soporte.', 'SESION_SOPORTE'));
  }
  next();
};

module.exports = { requireAuth, requireIdentidad, bloquearSiSoporte };
