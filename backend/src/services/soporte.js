// Acceso de soporte: consulta y gestión de cuentas, más links de un solo uso para entrar
// a ver lo mismo que el paciente. La clave SUPPORT_ACCESS_KEY autentica al operador.
const crypto = require('crypto');
const { config } = require('../config');
const { getRepos } = require('../repos');
const { randomToken, sha256 } = require('../lib/crypto');
const { normalizeDni, nameSimilarity } = require('../lib/text');
const { badRequest, notFound, gone, unauthorized, unprocessable, HttpError } = require('../lib/errors');
const sessions = require('./sessions');
const auth = require('./auth');
const { getRenaperProvider } = require('./identidad/renaper');
const vinculos = require('./vinculos');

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
    id: c.id,
    dni: c.dni,
    nombreCompleto: c.nombreCompleto,
    sexo: c.sexo,
    email: c.email,
    telefono: c.telefono || null,
    fechaNacimiento: c.fechaNacimiento || null,
    estado: c.estado,
    emailVerificado: Boolean(c.emailVerificadoEn),
    identidadVerificada: Boolean(c.identidadVerificadaEn),
    metodoIdentidad: c.metodoIdentidad || null,
    tieneTelefono: Boolean(c.telefono),
    creadoEn: c.creadoEn
  };
}

async function buscarCuentaPorDni(dniRaw) {
  const dni = normalizeDni(dniRaw);
  if (!/^\d{7,9}$/.test(dni)) throw badRequest('El DNI debe tener entre 7 y 9 dígitos.', 'VALIDACION');
  const cuentas = await getRepos().cuentas.porDniTodos(dni);
  if (!cuentas.length) throw notFound('No hay una cuenta con ese DNI.', 'CUENTA_NO_ENCONTRADA');
  return cuentas;
}

async function buscarCuentaPorId(id) {
  const cuenta = await getRepos().cuentas.porId(Number(id));
  if (!cuenta) throw notFound('No hay una cuenta con ese id.', 'CUENTA_NO_ENCONTRADA');
  return cuenta;
}

async function consultar({ dni, email } = {}) {
  const repos = getRepos();
  const filtro = {};
  if (dni) filtro.dni = normalizeDni(dni);
  if (email) filtro.email = String(email).trim().toLowerCase();
  if (!filtro.dni && !filtro.email) throw badRequest('Indicá DNI o email.', 'VALIDACION');

  const cuentas = await repos.cuentas.buscar(filtro);
  if (!cuentas.length) throw notFound('No hay una cuenta con esos datos.', 'CUENTA_NO_ENCONTRADA');

  // Compatibilidad: si hay una sola, también devolvemos `cuenta`.
  const lista = cuentas.map(cuentaSoporte);
  return { cuentas: lista, cuenta: lista.length === 1 ? lista[0] : null };
}

async function actualizarCuenta(id, cambios) {
  const repos = getRepos();
  const cuenta = await buscarCuentaPorId(id);
  const patch = {};

  if (cambios.dni != null) {
    const dni = normalizeDni(cambios.dni);
    if (!/^\d{7,9}$/.test(dni)) throw badRequest('El DNI debe tener entre 7 y 9 dígitos.', 'VALIDACION');
    patch.dni = dni;
  }
  if (cambios.email != null) {
    const email = String(cambios.email).trim().toLowerCase();
    if (await repos.cuentas.existeEmailVerificado(email, cuenta.id)) {
      throw badRequest('Ese email ya está verificado en otra cuenta.', 'EMAIL_EN_USO');
    }
    patch.email = email;
    // Si cambia el email, hay que volver a verificar salvo que el operador lo marque verificado.
    if (cambios.emailVerificado !== true && email !== cuenta.email.toLowerCase()) {
      patch.emailVerificadoEn = null;
    }
  }
  if (cambios.nombreCompleto != null) patch.nombreCompleto = String(cambios.nombreCompleto).trim().replace(/\s+/g, ' ');
  if (cambios.sexo != null) patch.sexo = cambios.sexo;
  if (cambios.telefono !== undefined) patch.telefono = cambios.telefono || null;
  if (cambios.estado != null) patch.estado = cambios.estado;
  if (cambios.fechaNacimiento !== undefined) patch.fechaNacimiento = cambios.fechaNacimiento || null;

  if (cambios.emailVerificado === true) patch.emailVerificadoEn = cuenta.emailVerificadoEn || new Date();
  if (cambios.emailVerificado === false) patch.emailVerificadoEn = null;

  if (cambios.identidadVerificada === true) {
    patch.identidadVerificadaEn = cuenta.identidadVerificadaEn || new Date();
    if (!cuenta.metodoIdentidad && !patch.metodoIdentidad) patch.metodoIdentidad = 'soporte';
  }
  if (cambios.identidadVerificada === false) {
    patch.identidadVerificadaEn = null;
    patch.metodoIdentidad = null;
  }

  if (!Object.keys(patch).length) throw badRequest('No hay cambios para aplicar.', 'VALIDACION');

  const actualizada = await repos.cuentas.actualizar(cuenta.id, patch);
  if (patch.estado === 'bloqueada') await repos.sesiones.revocarTodas(cuenta.id);

  return { cuenta: cuentaSoporte(actualizada) };
}

/** Consulta RENAPER. Solo devuelve datos de identidad (nunca email ni teléfono). */
async function consultarRenaper(dniRaw) {
  const dni = normalizeDni(dniRaw);
  if (!/^\d{7,9}$/.test(dni)) throw badRequest('El DNI debe tener entre 7 y 9 dígitos.', 'VALIDACION');

  let resultado;
  try {
    resultado = await getRenaperProvider().consultar({ dni });
  } catch (err) {
    throw new HttpError(503, 'RENAPER_NO_DISPONIBLE', 'No pudimos consultar RENAPER en este momento. Probá de nuevo en unos minutos.');
  }
  if (!resultado.ok) {
    throw unprocessable('RENAPER no encontró una persona con ese DNI.', 'RENAPER_NO_ENCONTRADO');
  }
  const lista = (resultado.personas?.length ? resultado.personas : [resultado.persona]).map((p) => ({
    dni: p.dni || dni,
    nombreCompleto: p.nombreCompleto,
    sexo: p.sexo || null,
    fechaNacimiento: p.fechaNacimiento || null
  }));
  return { persona: lista[0], personas: lista, multiples: lista.length > 1 };
}

/** Si el DNI es de más de una persona, elige la que coincide con la cuenta. */
function personaParaCuenta(personas, cuenta) {
  if (personas.length === 1) return personas[0];
  const delSexo = cuenta.sexo && cuenta.sexo !== 'X' ? personas.filter((p) => !p.sexo || p.sexo === cuenta.sexo) : personas;
  const pool = delSexo.length ? delSexo : personas;
  const orden = pool
    .map((p) => ({ p, sim: nameSimilarity(cuenta.nombreCompleto, p.nombreCompleto) }))
    .sort((a, b) => b.sim - a.sim);
  if (orden[0]?.sim >= 0.5) return orden[0].p;
  throw unprocessable('Ese DNI corresponde a más de una persona en RENAPER y ninguna coincide con esta cuenta.', 'RENAPER_MULTIPLE');
}

/**
 * Aplica RENAPER a la cuenta: DNI, nombre, sexo y fecha de nacimiento.
 * No modifica email ni teléfono. Marca identidad verificada y vuelve a buscar pacientes en clínicas.
 */
async function aplicarRenaper(id, { dni: dniRaw, operador } = {}) {
  const repos = getRepos();
  const cuenta = await buscarCuentaPorId(id);
  const dni = normalizeDni(dniRaw || cuenta.dni);
  const consulta = await consultarRenaper(dni);
  const persona = personaParaCuenta(consulta.personas, cuenta);

  const patch = {
    dni: persona.dni,
    nombreCompleto: persona.nombreCompleto,
    identidadVerificadaEn: new Date(),
    metodoIdentidad: 'renaper_dni'
  };
  if (persona.sexo) patch.sexo = persona.sexo;
  if (persona.fechaNacimiento) patch.fechaNacimiento = persona.fechaNacimiento;

  const actualizada = await repos.cuentas.actualizar(cuenta.id, patch);
  let clinicas = [];
  try {
    clinicas = await vinculos.buscar(actualizada);
  } catch {
    clinicas = [];
  }

  return {
    cuenta: cuentaSoporte(actualizada),
    persona,
    clinicas,
    operador: String(operador || '').trim() || null
  };
}

async function setPassword(id, password) {
  const repos = getRepos();
  const cuenta = await buscarCuentaPorId(id);
  await repos.cuentas.actualizar(cuenta.id, { passwordHash: await auth.hashPassword(password) });
  await repos.sesiones.revocarTodas(cuenta.id);
  return { ok: true, cuenta: cuentaSoporte(await repos.cuentas.porId(cuenta.id)) };
}

async function crearCuenta(datos) {
  const repos = getRepos();
  const dni = normalizeDni(datos.dni);
  const email = String(datos.email).trim().toLowerCase();
  if (await repos.cuentas.existeEmailVerificado(email)) {
    throw badRequest('Ese email ya está verificado en otra cuenta.', 'EMAIL_EN_USO');
  }
  const misma = (await repos.cuentas.porDniTodos(dni)).find((c) => c.email.toLowerCase() === email);
  if (misma) throw badRequest('Ya existe una cuenta con ese DNI y email.', 'CUENTA_EXISTENTE');

  const creada = await repos.cuentas.crear({
    dni,
    sexo: datos.sexo,
    nombreCompleto: String(datos.nombreCompleto).trim().replace(/\s+/g, ' '),
    email,
    telefono: datos.telefono || null,
    passwordHash: await auth.hashPassword(datos.password)
  });
  const patch = {};
  if (datos.emailVerificado) patch.emailVerificadoEn = new Date();
  const cuenta = Object.keys(patch).length ? await repos.cuentas.actualizar(creada.id, patch) : creada;
  return { cuenta: cuentaSoporte(cuenta) };
}

async function crearAcceso({ dni, idCuenta, motivo, operador, minutos }, req) {
  let cuenta;
  if (idCuenta) {
    cuenta = await buscarCuentaPorId(idCuenta);
  } else {
    const mismas = await buscarCuentaPorDni(dni);
    if (mismas.length > 1) {
      throw badRequest('Hay varias cuentas con ese DNI. Elegí una por id.', 'CUENTA_AMBIGUA', {
        cuentas: mismas.map(cuentaSoporte)
      });
    }
    cuenta = mismas[0];
  }
  if (cuenta.estado !== 'activa') {
    throw badRequest('La cuenta no está activa.', 'CUENTA_INACTIVA');
  }
  const motivoLimpio = String(motivo || '').trim();
  const operadorLimpio = String(operador || '').trim() || 'Soporte';
  if (motivoLimpio.length < 8 || motivoLimpio.length > 200) {
    throw badRequest('El motivo debe tener entre 8 y 200 caracteres.', 'VALIDACION');
  }
  if (operadorLimpio.length > 80) {
    throw badRequest('El nombre del operador admite hasta 80 caracteres.', 'VALIDACION');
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

module.exports = {
  habilitado,
  exigirClave,
  consultar,
  actualizarCuenta,
  consultarRenaper,
  aplicarRenaper,
  setPassword,
  crearCuenta,
  crearAcceso,
  canjear,
  claveValida
};
