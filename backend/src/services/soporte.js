// Acceso de soporte: un operador autorizado genera un link de un solo uso y entra a la cuenta
// del paciente para ver lo mismo que ve esa persona. El link vence, se guarda hasheado y la
// sesión que abre queda marcada como soporte (solo lectura de la cuenta).
const crypto = require('crypto');
const { config } = require('../config');
const { getRepos } = require('../repos');
const { randomToken, sha256 } = require('../lib/crypto');
const { normalizeDni } = require('../lib/text');
const { badRequest, notFound, gone, unauthorized } = require('../lib/errors');
const sessions = require('./sessions');
const auth = require('./auth');

const LINK_MIN_DEFAULT = () => config.SOPORTE_LINK_MIN;

function habilitado() {
  return Boolean(config.SUPPORT_ACCESS_KEY);
}

function claveValida(recibida) {
  const esperada = config.SUPPORT_ACCESS_KEY;
  if (!esperada || recibida == null || recibida === '') return false;
  const a = crypto.createHash('sha256').update(String(recibida)).digest();
  const b = crypto.createHash('sha256').update(String(esperada)).digest();
  return crypto.timingSafeEqual(a, b);
}

function exigirClave(req) {
  if (!habilitado()) throw notFound('Recurso inexistente');
  if (!claveValida(req.get('x-soporte-key'))) {
    throw unauthorized('Clave de soporte inválida.', 'SOPORTE_NO_AUTORIZADO');
  }
}

function frontBase() {
  return (config.corsOrigins?.[0] || process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
}

function cuentaSoporte(c) {
  return {
    dni: c.dni,
    nombreCompleto: c.nombreCompleto,
    email: c.email,
    estado: c.estado,
    emailVerificado: Boolean(c.emailVerificadoEn),
    identidadVerificada: Boolean(c.identidadVerificadaEn),
    tieneTelefono: Boolean(c.telefono),
    creadoEn: c.creadoEn
  };
}

async function buscarCuenta(dniRaw) {
  const dni = normalizeDni(dniRaw);
  if (!/^\d{7,9}$/.test(dni)) throw badRequest('El DNI debe tener entre 7 y 9 dígitos.', 'VALIDACION');
  const cuenta = await getRepos().cuentas.porDni(dni);
  if (!cuenta) throw notFound('No hay una cuenta con ese DNI.', 'CUENTA_NO_ENCONTRADA');
  return cuenta;
}

async function consultar(dniRaw) {
  return { cuenta: cuentaSoporte(await buscarCuenta(dniRaw)) };
}

async function crearAcceso({ dni, motivo, operador, minutos }, req) {
  const cuenta = await buscarCuenta(dni);
  if (cuenta.estado !== 'activa') {
    throw badRequest('La cuenta no está activa.', 'CUENTA_INACTIVA');
  }
  const motivoLimpio = String(motivo || '').trim();
  const operadorLimpio = String(operador || '').trim();
  if (motivoLimpio.length < 8 || motivoLimpio.length > 200) {
    throw badRequest('El motivo debe tener entre 8 y 200 caracteres.', 'VALIDACION');
  }
  if (operadorLimpio.length < 2 || operadorLimpio.length > 80) {
    throw badRequest('Indicá quién genera el acceso (entre 2 y 80 caracteres).', 'VALIDACION');
  }
  const mins = Math.min(60, Math.max(5, Number(minutos) || LINK_MIN_DEFAULT()));
  const repos = getRepos();
  await repos.accesosSoporte.revocarPendientes(cuenta.id);

  const token = randomToken(24);
  const expiraEn = new Date(Date.now() + mins * 60_000);
  const row = await repos.accesosSoporte.crear({
    tokenHash: sha256(token),
    idCuenta: cuenta.id,
    motivo: motivoLimpio,
    creadoPor: operadorLimpio,
    expiraEn,
    ip: req?.ip || null
  });

  return {
    id: row.id,
    url: `${frontBase()}/soporte/entrar/${token}`,
    expiraEn: expiraEn.toISOString(),
    minutos: mins,
    motivo: motivoLimpio,
    operador: operadorLimpio,
    cuenta: cuentaSoporte(cuenta)
  };
}

async function canjear(tokenRaw, req, res) {
  const token = String(tokenRaw || '').trim();
  if (!token || token.length < 16 || token.length > 80) throw notFound('Enlace no encontrado');
  const repos = getRepos();
  const hash = sha256(token);
  const consumido = await repos.accesosSoporte.consumir(hash);
  if (!consumido) {
    const previo = await repos.accesosSoporte.porTokenHash(hash);
    if (!previo || previo.revocado) throw notFound('Enlace no encontrado');
    const expira = previo.expiraEn instanceof Date ? previo.expiraEn : new Date(previo.expiraEn);
    if (expira.getTime() < Date.now()) throw gone('Este enlace de soporte expiró.', 'ENLACE_EXPIRADO');
    throw gone('Este enlace de soporte ya fue usado.', 'ENLACE_USADO');
  }

  const cuenta = await repos.cuentas.porId(consumido.idCuenta);
  if (!cuenta || cuenta.estado !== 'activa') throw notFound('Enlace no encontrado');

  await sessions.crear(res, cuenta.id, req, {
    esSoporte: true,
    soporteActor: consumido.creadoPor,
    idAccesoSoporte: consumido.id
  });

  return {
    cuenta: { ...auth.cuentaPublica(cuenta), sesionSoporte: true },
    motivo: consumido.motivo,
    operador: consumido.creadoPor
  };
}

module.exports = { habilitado, exigirClave, consultar, crearAcceso, canjear, claveValida };
