// Carga el email verificado de cada cuenta en sus fichas de paciente de TODAS las empresas de iMedic,
// a través de la API privada /api/integrations/misalud. No crea vínculos ni habilita datos clínicos.
// Un worker recorre las cuentas pendientes, así cubre altas, cambios desde soporte y cuentas existentes.
// Cada ficha se pisa una sola vez por email: las revisiones periódicas solo completan fichas nuevas.
const { config } = require('../config');
const { getRepos } = require('../repos');
const { evaluarCandidato } = require('./vinculos');
const { auditar } = require('./audit');
const { normalizeDni, normalizeSexo } = require('../lib/text');
const logger = require('../lib/logger');

const HORA = 3_600_000;
let timer = null;
let corriendo = false;

async function pedir(ruta, cuerpo) {
  const resp = await fetch(`${config.imedicApiUrl}${ruta}`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(config.IMEDIC_TIMEOUT_MS),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-misalud-key': config.IMEDIC_API_KEY },
    body: JSON.stringify(cuerpo)
  });
  const body = await resp.json().catch(() => null);
  if (!resp.ok || !body?.success) throw Object.assign(new Error(`iMedic respondió ${resp.status}`), { code: `IMEDIC_${resp.status}` });
  return body;
}

const clienteHttp = {
  buscarFichas: async (dni) => (await pedir('/fichas/buscar', { dni })).empresas,
  cargarEmail: async (datos) => (await pedir('/fichas/email', datos)).resultados
};

const apta = (c) => Boolean(c && c.estado === 'activa' && c.emailVerificadoEn && c.identidadVerificadaEn);
const sexo = (v) => (String(v) === '1' ? 'F' : String(v) === '2' ? 'M' : normalizeSexo(v));
const clave = (f) => `${f.idEmpresa}:${f.idPaciente}`;

async function sincronizar(cuenta, previo, cliente) {
  const repos = getRepos();
  const dni = normalizeDni(cuenta.dni);
  const hechas = new Set(previo && previo.email === cuenta.email && previo.dni === cuenta.dni ? previo.fichas : []);
  let fallo = false;
  try {
    const empresas = await cliente.buscarFichas(dni);
    fallo = empresas.some((e) => !e.disponible);
    // Si dos cuentas verificadas reclaman la misma ficha, no se toca.
    const otras = (await repos.cuentas.porDniTodos(cuenta.dni)).filter((c) => c.id !== cuenta.id && apta(c));
    const coincide = (c, f) => evaluarCandidato(c, f).estado === 'confirmado';

    const fichas = [];
    for (const e of empresas) {
      for (const cruda of e.fichas || []) {
        const f = { ...cruda, sexo: sexo(cruda.sexo) };
        const ref = { idEmpresa: e.idEmpresa, idPaciente: f.idPaciente };
        if (hechas.has(clave(ref)) || !coincide(cuenta, f)) continue;
        if (otras.some((c) => coincide(c, f))) {
          auditar(null, { idCuenta: cuenta.id, accion: 'imedic_email', idEmpresa: e.idEmpresa, recurso: `paciente:${f.idPaciente}`, resultado: 'ambigua' });
          continue;
        }
        fichas.push(ref);
      }
    }

    if (fichas.length) {
      const resultados = await cliente.cargarEmail({ dni, email: cuenta.email, fichas: fichas.slice(0, 200) });
      if (fichas.length > 200) fallo = true;
      for (const r of resultados) {
        if (r.estado === 'error') {
          fallo = true;
          continue;
        }
        if (r.estado !== 'no_encontrada') hechas.add(clave(r));
        if (r.estado !== 'sin_cambios') {
          auditar(null, { idCuenta: cuenta.id, accion: 'imedic_email', idEmpresa: r.idEmpresa, recurso: `paciente:${r.idPaciente}`, resultado: r.estado });
        }
      }
    }
  } catch (err) {
    fallo = true;
    logger.warn('imedic_email_error', { idCuenta: cuenta.id, code: err.code || err.name });
  }

  const revision = config.IMEDIC_REVISAR_HORAS * HORA;
  const intentos = fallo ? (previo?.intentos || 0) + 1 : 0;
  const espera = fallo ? Math.min(5 * 60_000 * 2 ** (intentos - 1), revision) : revision;
  await repos.syncEmail.guardar(cuenta, { fichas: [...hechas], intentos, proximoEn: new Date(Date.now() + espera) });
}

async function procesar(cliente = clienteHttp) {
  if (corriendo) return;
  corriendo = true;
  try {
    for (const { cuenta, previo } of await getRepos().syncEmail.pendientes(10)) await sincronizar(cuenta, previo, cliente);
  } finally {
    corriendo = false;
  }
}

function iniciarWorker(intervaloMs = 30_000) {
  if (timer || config.MOCK_MODE || !config.IMEDIC_API_KEY) return;
  const correr = () => procesar().catch((err) => logger.error('imedic_email_worker_error', { message: err.message }));
  timer = setInterval(correr, intervaloMs);
  timer.unref();
  correr();
  logger.info('imedic_email_activo');
}

function detenerWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { procesar, iniciarWorker, detenerWorker };
