// CSRF por doble envío (cookie ms_csrf legible + header x-csrf-token) y chequeo de Origin.
// Complementa SameSite=Strict de las cookies de sesión.
const { config } = require('../config');
const { COOKIE_CSRF } = require('../services/sessions');
const { safeEqual } = require('../lib/crypto');
const { forbidden } = require('../lib/errors');

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

function csrfProtection(req, res, next) {
  if (SAFE.has(req.method)) return next();
  // Gestión de cuentas y accesos de soporte: se autentican con x-soporte-key, no con la sesión.
  if (
    req.path === '/soporte/accesos' ||
    req.path === '/soporte/cuentas' ||
    req.path === '/soporte/renaper' ||
    /^\/soporte\/cuentas\/\d+(\/(password|renaper))?$/.test(req.path)
  ) {
    return next();
  }
  const origin = req.get('origin');
  if (origin && !config.corsOrigins.includes(origin.replace(/\/$/, ''))) {
    return next(forbidden('Origen no permitido', 'ORIGEN_INVALIDO'));
  }
  const cookie = req.cookies?.[COOKIE_CSRF];
  const header = req.get('x-csrf-token');
  if (!cookie || !header || !safeEqual(cookie, header)) {
    return next(forbidden('Token CSRF inválido. Recargá la página.', 'CSRF_INVALIDO'));
  }
  next();
}

module.exports = { csrfProtection };
