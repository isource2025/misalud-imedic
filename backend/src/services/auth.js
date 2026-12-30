// Cuenta del paciente. Diseño tomado de IOSCOR (registro → verificación de email → login → recuperación),
// corrigiendo sus fallas: códigos de un solo uso con hash y vencimiento, contraseña validada antes que cualquier
// otra cosa, respuestas uniformes que no revelan si un DNI existe, Argon2id y revocación de sesiones.
const argon2 = require('argon2');
const { config } = require('../config');
const { getRepos } = require('../repos');
const codes = require('./codes');
const outbox = require('./email/outbox');
const { getRenaperProvider } = require('./identidad/renaper');
const vinculos = require('./vinculos');
const { normalizeDni, nameSimilarity, maskEmail } = require('../lib/text');
const { sealId, openId } = require('../lib/crypto');
const { HttpError, unprocessable, forbidden } = require('../lib/errors');
const logger = require('../lib/logger');

const SELECCION_MIN = 15;

function esEmail(valor) {
  return String(valor || '').includes('@');
}

function opcionCuenta(c) {
  return {
    seleccion: sealId({ t: 'sel', id: c.id, exp: Date.now() + SELECCION_MIN * 60_000 }),
    nombreCompleto: c.nombreCompleto,
    emailEnmascarado: maskEmail(c.email),
    emailVerificado: Boolean(c.emailVerificadoEn)
  };
}

async function resolverCuentasPorIdentificador(identificador) {
  const raw = String(identificador || '').trim();
  if (!raw) return [];
  if (esEmail(raw)) {
    const cuenta = await getRepos().cuentas.porEmail(raw.toLowerCase());
    return cuenta ? [cuenta] : [];
  }
  return getRepos().cuentas.porDniTodos(normalizeDni(raw));
}

function cuentaDesdeSeleccion(seleccion, candidatas) {
  const payload = openId(seleccion);
  if (!payload || payload.t !== 'sel' || !payload.id || Number(payload.exp) < Date.now()) {
    throw new HttpError(400, 'SELECCION_INVALIDA', 'La elección de cuenta venció. Volvé a ingresar.');
  }
  const cuenta = candidatas.find((c) => c.id === Number(payload.id));
  if (!cuenta) throw new HttpError(400, 'SELECCION_INVALIDA', 'Esa cuenta no corresponde al DNI o email ingresado.');
  return cuenta;
}

const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 };
let dummyHash = null;
const getDummyHash = async () => (dummyHash ||= await argon2.hash('contraseña-inexistente-para-timing', ARGON_OPTS));

const hashPassword = (pw) => argon2.hash(pw, ARGON_OPTS);

async function passwordValida(cuenta, password) {
  const hash = cuenta?.passwordHash || (await getDummyHash());
  const ok = await argon2.verify(hash, password).catch(() => false);
  return Boolean(cuenta) && ok;
}

const primerNombre = (nombreCompleto) => String(nombreCompleto || '').trim().split(/\s+/)[0] || '';

/** En MOCK_MODE se devuelve el código en la respuesta para poder probar sin email real. */
const demo = (codigo) => (config.MOCK_MODE && codigo ? { codigoDemo: codigo } : {});

function cuentaPublica(c) {
  return {
    dni: c.dni,
    nombreCompleto: c.nombreCompleto,
    nombre: primerNombre(c.nombreCompleto),
    sexo: c.sexo,
    email: c.email,
    telefono: c.telefono,
    fechaNacimiento: c.fechaNacimiento,
    emailVerificado: Boolean(c.emailVerificadoEn),
    identidadVerificada: Boolean(c.identidadVerificadaEn),
    metodoIdentidad: c.metodoIdentidad,
    creadoEn: c.creadoEn
  };
}

async function enviarCodigo(cuenta, proposito) {
  const { codigo, minutos } = await codes.emitir(cuenta.id, proposito);
  await outbox.encolar(cuenta.email, proposito === 'reset' ? 'codigo-reset' : 'codigo-verificacion', {
    nombre: primerNombre(cuenta.nombreCompleto),
    codigo,
    minutos
  });
  return codigo;
}

const RESPUESTA_REGISTRO = {
  ok: true,
  siguiente: 'verificar-email',
  mensaje: 'Si los datos son correctos, te enviamos un código de 6 dígitos a tu email.'
};

const REGISTRO_IDENTIDAD_MIN = 30;

function sexoCuenta(valor) {
  return valor === 'M' || valor === 'F' || valor === 'X' ? valor : 'X';
}

function personaRegistro(p, dni) {
  const nombreCompleto = String(p?.nombreCompleto || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  if (nombreCompleto.length < 3) return null;
  return {
    dni,
    nombreCompleto,
    sexo: sexoCuenta(p.sexo),
    fechaNacimiento: p.fechaNacimiento || null
  };
}

function tokenRegistro(persona) {
  return sealId({ t: 'reg', ...persona, exp: Date.now() + REGISTRO_IDENTIDAD_MIN * 60_000 });
}

/** Misma persona de RENAPER que ya quedó en una cuenta (el DNI puede compartirse entre dos). */
function mismaPersonaRenaper(cuenta, persona) {
  if (normalizeDni(cuenta.dni) !== normalizeDni(persona.dni)) return false;
  const sexoC = sexoCuenta(cuenta.sexo);
  const sexoP = sexoCuenta(persona.sexo);
  if (sexoC !== 'X' && sexoP !== 'X' && sexoC !== sexoP) return false;
  if (nameSimilarity(cuenta.nombreCompleto, persona.nombreCompleto) < 0.85) return false;
  const fC = cuenta.fechaNacimiento ? String(cuenta.fechaNacimiento).slice(0, 10) : null;
  const fP = persona.fechaNacimiento ? String(persona.fechaNacimiento).slice(0, 10) : null;
  if (fC && fP && fC !== fP) return false;
  return true;
}

/** Consulta RENAPER solo con el DNI y devuelve las personas para que el paciente elija la suya. */
async function consultarIdentidadRegistro(dniRaw) {
  const dni = normalizeDni(dniRaw);
  let resultado;
  try {
    resultado = await getRenaperProvider().consultar({ dni });
  } catch (err) {
    throw new HttpError(503, 'RENAPER_NO_DISPONIBLE', 'No pudimos consultar RENAPER en este momento. Probá de nuevo en unos minutos.');
  }
  const crudas = resultado?.personas?.length ? resultado.personas : resultado?.persona ? [resultado.persona] : [];
  const personas = [];
  for (const cruda of crudas) {
    const persona = personaRegistro(cruda, dni);
    if (!persona) continue;
    if (personas.some((x) => x.nombreCompleto === persona.nombreCompleto && x.sexo === persona.sexo && x.fechaNacimiento === persona.fechaNacimiento)) continue;
    personas.push({ ...persona, identidadToken: tokenRegistro(persona) });
  }
  if (!resultado?.ok || !personas.length) {
    throw unprocessable('RENAPER no encontró una persona con ese DNI. Revisá el número e intentá de nuevo.', 'RENAPER_NO_ENCONTRADO');
  }
  const cuentasDni = await getRepos().cuentas.porDniTodos(dni);
  const disponibles = personas.filter((p) => !cuentasDni.some((c) => mismaPersonaRenaper(c, p)));
  if (!disponibles.length) {
    throw unprocessable(
      'Las personas de ese DNI ya tienen cuenta en MiSalud. Ingresá o recuperá tu contraseña.',
      'REGISTRO_SIN_PERSONAS'
    );
  }
  const unica = disponibles.length === 1 ? disponibles[0] : null;
  return {
    personas: disponibles,
    multiples: disponibles.length > 1,
    ...(unica ? { persona: { dni: unica.dni, nombreCompleto: unica.nombreCompleto, sexo: unica.sexo, fechaNacimiento: unica.fechaNacimiento }, identidadToken: unica.identidadToken } : {})
  };
}

function personaDesdeToken(token) {
  const payload = openId(token);
  if (!payload || payload.t !== 'reg' || !payload.dni || !payload.nombreCompleto || Number(payload.exp) < Date.now()) {
    throw new HttpError(400, 'IDENTIDAD_VENCIDA', 'La validación de identidad venció. Volvé a ingresar tu DNI.');
  }
  return {
    dni: normalizeDni(payload.dni),
    nombreCompleto: String(payload.nombreCompleto).trim().replace(/\s+/g, ' ').slice(0, 200),
    sexo: sexoCuenta(payload.sexo),
    fechaNacimiento: payload.fechaNacimiento || null
  };
}

async function registrar(datos) {
  const repos = getRepos();
  const persona = personaDesdeToken(datos.identidadToken);
  const dni = persona.dni;
  const email = datos.email.trim().toLowerCase();
  const mismas = await repos.cuentas.porDniTodos(dni);
  const existenteMismoEmail = mismas.find((c) => c.email.toLowerCase() === email);
  const cuentasMismaPersona = mismas.filter((c) => mismaPersonaRenaper(c, persona));
  const verificadaMismaPersona = cuentasMismaPersona.find((c) => c.emailVerificadoEn);

  // Misma persona de RENAPER (puede haber otra distinta con el mismo número de DNI).
  if (verificadaMismaPersona && existenteMismoEmail?.id !== verificadaMismaPersona.id) {
    await outbox.encolar(verificadaMismaPersona.email, 'registro-existente', { nombre: primerNombre(verificadaMismaPersona.nombreCompleto) });
    return RESPUESTA_REGISTRO;
  }
  if (existenteMismoEmail?.emailVerificadoEn && mismaPersonaRenaper(existenteMismoEmail, persona)) {
    await outbox.encolar(existenteMismoEmail.email, 'registro-existente', { nombre: primerNombre(existenteMismoEmail.nombreCompleto) });
    return RESPUESTA_REGISTRO;
  }
  const otraCuentaMismaPersona = cuentasMismaPersona.find((c) => c.email.toLowerCase() !== email);
  if (otraCuentaMismaPersona) {
    throw new HttpError(409, 'PERSONA_REGISTRADA', 'Esa persona ya tiene una cuenta en MiSalud. Ingresá o recuperá tu contraseña.');
  }
  if (await repos.cuentas.existeEmailVerificado(email, existenteMismoEmail?.id)) {
    throw new HttpError(409, 'EMAIL_EN_USO', 'Ese email ya está asociado a otra cuenta.');
  }

  const fields = {
    sexo: persona.sexo,
    nombreCompleto: persona.nombreCompleto,
    email,
    telefono: datos.telefono || null,
    passwordHash: await hashPassword(datos.password),
    fechaNacimiento: persona.fechaNacimiento,
    identidadVerificadaEn: new Date(),
    metodoIdentidad: 'renaper_dni'
  };
  // Un registro sin email verificado no da acceso a nada: se puede rehacer.
  const cuenta = existenteMismoEmail
    ? await repos.cuentas.actualizar(existenteMismoEmail.id, fields)
    : await repos.cuentas.crear({ dni, ...fields });
  const codigo = await enviarCodigo(cuenta, 'verificar');
  return { ...RESPUESTA_REGISTRO, ...demo(codigo) };
}

async function reenviarCodigoEmail(identificador) {
  const candidatas = await resolverCuentasPorIdentificador(identificador);
  const cuenta = candidatas.find((c) => !c.emailVerificadoEn) || candidatas[0];
  let codigo = null;
  if (cuenta && !cuenta.emailVerificadoEn) codigo = await enviarCodigo(cuenta, 'verificar');
  return { ok: true, mensaje: 'Si corresponde, te enviamos un código nuevo.', ...demo(codigo) };
}

async function verificarEmail(identificador, codigo, seleccion) {
  const repos = getRepos();
  const candidatas = await resolverCuentasPorIdentificador(identificador);
  let cuenta = null;
  if (seleccion) cuenta = cuentaDesdeSeleccion(seleccion, candidatas);
  else if (candidatas.length === 1) cuenta = candidatas[0];
  else if (candidatas.length > 1) {
    throw new HttpError(409, 'CUENTA_AMBIGUA', 'Hay más de una cuenta con ese DNI. Elegí cuál verificar.', {
      requiereSeleccion: true,
      opciones: candidatas.map(opcionCuenta)
    });
  }
  if (!cuenta || cuenta.emailVerificadoEn || !(await codes.verificar(cuenta.id, 'verificar', codigo))) {
    throw new HttpError(400, 'CODIGO_INVALIDO', 'El código es incorrecto o venció. Pedí uno nuevo.');
  }
  if (await repos.cuentas.existeEmailVerificado(cuenta.email, cuenta.id)) {
    throw new HttpError(409, 'EMAIL_EN_USO', 'Ese email ya está asociado a otra cuenta.');
  }
  const verificada = await repos.cuentas.actualizar(cuenta.id, { emailVerificadoEn: new Date() });
  // La identidad ya se confirmó con RENAPER al registrarse: al validar el email buscamos las fichas.
  if (verificada.identidadVerificadaEn) {
    await prepararAccesoClinico(verificada).catch((err) => logger.warn('vinculos_post_email', { error: err.message }));
  }
  return verificada;
}

/**
 * Login por DNI. Si hay varias cuentas con el mismo DNI y no eligieron cuál, devolvemos opciones.
 */
async function login({ dni, password, seleccion } = {}) {
  const candidatas = await getRepos().cuentas.porDniTodos(normalizeDni(dni));

  if (!seleccion && candidatas.length > 1) {
    return {
      requiereSeleccion: true,
      opciones: candidatas.map(opcionCuenta),
      mensaje: 'Hay más de una cuenta con este DNI. Elegí cuál es la tuya.'
    };
  }

  const cuenta = seleccion ? cuentaDesdeSeleccion(seleccion, candidatas) : candidatas[0] || null;
  if (!(await passwordValida(cuenta, password)) || cuenta.estado !== 'activa') {
    throw new HttpError(401, 'CREDENCIALES_INVALIDAS', 'DNI o contraseña incorrectos.');
  }
  if (!cuenta.emailVerificadoEn) {
    const codigo = await enviarCodigo(cuenta, 'verificar');
    return { cuenta, requiereVerificacionEmail: true, emailEnmascarado: maskEmail(cuenta.email), ...demo(codigo) };
  }
  return { cuenta, requiereVerificacionEmail: false };
}

async function olvidePassword(identificador, seleccion) {
  const candidatas = await resolverCuentasPorIdentificador(identificador);
  if (!seleccion && candidatas.length > 1 && !esEmail(identificador)) {
    return {
      ok: true,
      requiereSeleccion: true,
      opciones: candidatas.map(opcionCuenta),
      mensaje: 'Hay más de una cuenta con este DNI. Elegí cuál es la tuya.'
    };
  }
  const cuenta = seleccion ? cuentaDesdeSeleccion(seleccion, candidatas) : candidatas[0] || null;
  let codigo = null;
  if (cuenta?.emailVerificadoEn && cuenta.estado === 'activa') codigo = await enviarCodigo(cuenta, 'reset');
  return {
    ok: true,
    mensaje: 'Si hay una cuenta con esos datos, te enviamos un código al email registrado.',
    ...demo(codigo)
  };
}

async function resetPassword(identificador, codigo, password, seleccion) {
  const repos = getRepos();
  const candidatas = await resolverCuentasPorIdentificador(identificador);
  let cuenta = null;
  if (seleccion) cuenta = cuentaDesdeSeleccion(seleccion, candidatas);
  else if (candidatas.length === 1) cuenta = candidatas[0];
  else if (candidatas.length > 1) {
    throw new HttpError(409, 'CUENTA_AMBIGUA', 'Hay más de una cuenta con ese DNI. Elegí cuál restablecer.', {
      requiereSeleccion: true,
      opciones: candidatas.map(opcionCuenta)
    });
  }
  if (!cuenta || !(await codes.verificar(cuenta.id, 'reset', codigo))) {
    throw new HttpError(400, 'CODIGO_INVALIDO', 'El código es incorrecto o venció. Pedí uno nuevo.');
  }
  await repos.cuentas.actualizar(cuenta.id, { passwordHash: await hashPassword(password) });
  await repos.sesiones.revocarTodas(cuenta.id);
  await outbox.encolar(cuenta.email, 'password-cambiada', { nombre: primerNombre(cuenta.nombreCompleto) });
  return { ok: true };
}

async function cambiarPassword(cuenta, actual, nueva) {
  const repos = getRepos();
  const fresca = await repos.cuentas.porId(cuenta.id);
  if (!(await passwordValida(fresca, actual))) throw new HttpError(400, 'PASSWORD_ACTUAL_INVALIDA', 'La contraseña actual no es correcta.');
  await repos.cuentas.actualizar(cuenta.id, { passwordHash: await hashPassword(nueva) });
  await repos.sesiones.revocarTodas(cuenta.id);
  await outbox.encolar(fresca.email, 'password-cambiada', { nombre: primerNombre(fresca.nombreCompleto) });
}

async function actualizarContacto(cuenta, { telefono }) {
  return getRepos().cuentas.actualizar(cuenta.id, { telefono, telefonoVerificadoEn: null });
}

const METODOS_IDENTIDAD = ['renaper_dni', 'renaper_foto'];

/**
 * Verificación de identidad. MVP: RENAPER con número de DNI (decisión 1).
 * 'renaper_foto' (foto del DNI) queda reservado: mismo contrato, otro proveedor.
 */
async function verificarIdentidad(cuenta, { metodo = 'renaper_dni', fotoDni } = {}, { auditar } = {}) {
  if (!cuenta.emailVerificadoEn) throw forbidden('Primero verificá tu email.', 'EMAIL_NO_VERIFICADO');
  if (metodo === 'renaper_foto') {
    throw new HttpError(501, 'METODO_NO_DISPONIBLE', 'La validación con foto del DNI todavía no está disponible.');
  }
  if (cuenta.identidadVerificadaEn) {
    return { cuenta, clinicas: await vinculos.buscar(cuenta, { auditar }) };
  }

  let resultado;
  try {
    resultado = await getRenaperProvider().consultar({ dni: cuenta.dni, sexo: cuenta.sexo, nombreDeclarado: cuenta.nombreCompleto, fotoDni });
  } catch (err) {
    throw new HttpError(503, 'RENAPER_NO_DISPONIBLE', 'No pudimos consultar RENAPER en este momento. Probá de nuevo en unos minutos.');
  }
  if (!resultado.ok) {
    auditar?.({ accion: 'identidad_verificar', resultado: 'no_encontrado' });
    throw unprocessable('RENAPER no encontró una persona con ese DNI.', 'RENAPER_NO_ENCONTRADO');
  }

  const candidatas = resultado.personas?.length ? resultado.personas : [resultado.persona];
  const p = candidatas.find((persona) => {
    const sexoOk = !persona.sexo || cuenta.sexo === 'X' || persona.sexo === cuenta.sexo;
    const nombreOk = nameSimilarity(cuenta.nombreCompleto, `${persona.nombres} ${persona.apellido}`) >= 0.5;
    return sexoOk && nombreOk;
  });
  if (!p) {
    auditar?.({ accion: 'identidad_verificar', resultado: 'no_coincide' });
    throw unprocessable(
      'Los datos de tu cuenta no coinciden con RENAPER. Revisá que el nombre y el sexo sean los de tu DNI.',
      'RENAPER_NO_COINCIDE'
    );
  }

  const actualizada = await getRepos().cuentas.actualizar(cuenta.id, {
    identidadVerificadaEn: new Date(),
    metodoIdentidad: metodo,
    // El vínculo con las fichas de iMedic se decide por DNI y nombre: se guarda el nombre oficial de RENAPER.
    ...(p.nombres && p.apellido ? { nombreCompleto: p.nombreCompleto.slice(0, 200) } : {}),
    fechaNacimiento: p.fechaNacimiento || null,
    ...(p.sexo ? { sexo: p.sexo } : {})
  });
  auditar?.({ accion: 'identidad_verificar', resultado: 'ok' });
  const clinicas = await prepararAccesoClinico(actualizada, auditar, p);
  return { cuenta: actualizada, clinicas };
}

/** En mock crea fichas de ejemplo; después busca al paciente en las clínicas habilitadas. */
async function prepararAccesoClinico(cuenta, auditar, personaRenaper) {
  if (config.MOCK_MODE) {
    const nombre = personaRenaper?.apellido && personaRenaper?.nombres
      ? `${personaRenaper.apellido} ${personaRenaper.nombres}`
      : cuenta.nombreCompleto;
    require('../clinicas/mockSource').asegurarPaciente({
      dni: cuenta.dni,
      nombre,
      sexo: personaRenaper?.sexo || cuenta.sexo,
      fechaNacimiento: personaRenaper?.fechaNacimiento || cuenta.fechaNacimiento
    });
  }
  return vinculos.buscar(cuenta, { auditar });
}

module.exports = {
  consultarIdentidadRegistro,
  registrar,
  reenviarCodigoEmail,
  verificarEmail,
  login,
  olvidePassword,
  resetPassword,
  cambiarPassword,
  actualizarContacto,
  verificarIdentidad,
  cuentaPublica,
  hashPassword,
  METODOS_IDENTIDAD,
  resolverCuentasPorIdentificador,
  opcionCuenta
};
