const { getRepos } = require('../repos');
const logger = require('../lib/logger');

/** Registra un evento de auditoría sin bloquear ni romper el request si la escritura falla. */
function auditar(req, { idCuenta, accion, idEmpresa, recurso, resultado = 'ok' }) {
  const recursoFinal = req?.sesion?.esSoporte
    ? `soporte:${req.sesion.soporteActor || 'operador'}${recurso ? ` ${recurso}` : ''}`.slice(0, 200)
    : recurso;
  getRepos()
    .auditoria.registrar({
      idCuenta: idCuenta ?? req?.cuenta?.id ?? null,
      accion,
      idEmpresa,
      recurso: recursoFinal,
      ip: req?.ip,
      resultado
    })
    .catch((err) => logger.error('auditoria_error', { accion, message: err.message }));
}

module.exports = { auditar };
