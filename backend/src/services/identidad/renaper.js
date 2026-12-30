// Proveedores de validación de identidad contra RENAPER.
// - imedic-proxy: usa el endpoint existente de iMedic SaaS GET /api/integrations/bot/renaper/:dni
//   (X-API-Key + X-Empresa-Id), que ya consulta el Federador del MSAL. El portal no maneja credenciales de RENAPER.
// - mock: respuestas simuladas para desarrollo.
// Contrato común: consultar({ dni, sexo, fotoDni }) → { ok: true, persona, personas } | { ok: false, reason }.
// `personas` trae todas las que RENAPER asocia a ese DNI (puede haber una por sexo). `persona` es la primera.
// `fotoDni` queda reservado para la validación con foto del DNI (fase siguiente).
const { config } = require('../../config');
const { normalizeDni, normalizeSexo, titleCase } = require('../../lib/text');

function fechaIso(value) {
  const s = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

function normalizarPersona(p, sexoDetectado) {
  const apellido = String(p.apellido || p.apellidos || '').trim();
  const nombres = String(p.nombres || p.nombre || '').trim();
  return {
    dni: normalizeDni(p.numeroDocumento || p.dni),
    apellido,
    nombres,
    nombreCompleto: titleCase(`${nombres} ${apellido}`),
    sexo: normalizeSexo(p.sexo) || normalizeSexo(sexoDetectado) || (p.idSexo === 1 ? 'F' : p.idSexo === 2 ? 'M' : null),
    fechaNacimiento: fechaIso(p.fechaNacimiento || p.fecha_nacimiento)
  };
}

const imedicProxy = {
  nombre: 'imedic-proxy',
  async consultar({ dni }) {
    const base = String(config.RENAPER_PROXY_BASE_URL || '').replace(/\/$/, '');
    if (!base) throw Object.assign(new Error('RENAPER_PROXY_BASE_URL no configurada'), { code: 'RENAPER_NO_CONFIGURADO' });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), config.RENAPER_TIMEOUT_MS);
    try {
      const resp = await fetch(`${base}/renaper/${encodeURIComponent(normalizeDni(dni))}`, {
        signal: ctrl.signal,
        headers: {
          Accept: 'application/json',
          ...(config.RENAPER_PROXY_API_KEY ? { 'X-API-Key': config.RENAPER_PROXY_API_KEY } : {}),
          ...(config.RENAPER_PROXY_EMPRESA_ID ? { 'X-Empresa-Id': config.RENAPER_PROXY_EMPRESA_ID } : {})
        }
      });
      if (resp.status === 404) return { ok: false, reason: 'not_found' };
      const body = await resp.json().catch(() => null);
      const crudas = Array.isArray(body?.personas) && body.personas.length ? body.personas : body?.persona ? [body.persona] : [];
      if (!resp.ok || !body?.success || !crudas.length) {
        throw Object.assign(new Error(`RENAPER respondió ${resp.status}`), { code: 'RENAPER_UNAVAILABLE' });
      }
      const personas = crudas.map((p) => normalizarPersona(p, crudas.length === 1 ? body.sexoDetectado : null));
      return { ok: true, persona: personas[0], personas };
    } catch (err) {
      if (err.code) throw err;
      throw Object.assign(new Error('RENAPER no disponible'), { code: err.name === 'AbortError' ? 'RENAPER_TIMEOUT' : 'RENAPER_UNAVAILABLE' });
    } finally {
      clearTimeout(timer);
    }
  }
};

// Mock: DNI terminado en 0 → no encontrado. El demo 30123456 es María Laura Gómez.
// Si la cuenta ya declaró un nombre, lo devuelve (así la validación posterior sigue coincidiendo).
// Si solo llega el DNI, arma una persona estable a partir del número, para poder confirmarla en el registro.
const NOMBRES_MOCK = ['ANA', 'JUAN', 'LUCIA', 'PEDRO', 'SOFIA', 'MARTIN', 'VALENTINA', 'DIEGO'];
const APELLIDOS_MOCK = ['PEREZ', 'GONZALEZ', 'RODRIGUEZ', 'LOPEZ', 'MARTINEZ', 'SANCHEZ', 'FERNANDEZ'];

const mock = {
  nombre: 'mock',
  async consultar({ dni, sexo, nombreDeclarado }) {
    await new Promise((r) => setTimeout(r, 700));
    const d = normalizeDni(dni);
    if (d.endsWith('0')) return { ok: false, reason: 'not_found' };
    if (d === '30123456') {
      const persona = normalizarPersona({ numeroDocumento: d, apellido: 'GOMEZ', nombres: 'MARIA LAURA', sexo: 'F', fechaNacimiento: '1985-04-12' });
      return { ok: true, persona, personas: [persona] };
    }
    // Mismo DNI, dos personas: RENAPER informa una por sexo y hay que dejar elegir.
    if (d === '6350529') {
      const personas = [
        normalizarPersona({ numeroDocumento: d, apellido: 'ESCOBAR', nombres: 'MARIA BEATRIZ', sexo: 'F', fechaNacimiento: '1948-11-08' }),
        normalizarPersona({ numeroDocumento: d, apellido: 'SACCO', nombres: 'JORGE ALBERTO', sexo: 'M', fechaNacimiento: '1941-02-13' })
      ];
      return { ok: true, persona: personas[0], personas };
    }
    if (d === '6353656') {
      const personas = [
        normalizarPersona({ numeroDocumento: d, apellido: 'PEREZ', nombres: 'ANA MARIA', sexo: 'F', fechaNacimiento: '1950-03-20' }),
        normalizarPersona({ numeroDocumento: d, apellido: 'LOPEZ', nombres: 'CARLOS', sexo: 'M', fechaNacimiento: '1945-07-10' })
      ];
      return { ok: true, persona: personas[0], personas };
    }
    const n = Number(d.slice(-4)) || 1;
    const fecha = `${1960 + (n % 40)}-${String((n % 12) + 1).padStart(2, '0')}-${String((n % 27) + 1).padStart(2, '0')}`;
    const declarado = String(nombreDeclarado || '').trim();
    if (declarado) {
      const partes = declarado.split(/\s+/);
      const apellido = partes.length > 1 ? partes.pop() : 'Demo';
      const persona = normalizarPersona({ numeroDocumento: d, apellido, nombres: partes.join(' ') || 'Paciente', sexo, fechaNacimiento: fecha });
      return { ok: true, persona, personas: [persona] };
    }
    const persona = normalizarPersona({
      numeroDocumento: d,
      apellido: APELLIDOS_MOCK[Math.floor(n / 3) % APELLIDOS_MOCK.length],
      nombres: NOMBRES_MOCK[n % NOMBRES_MOCK.length],
      sexo: sexo || (n % 2 === 0 ? 'F' : 'M'),
      fechaNacimiento: fecha
    });
    return { ok: true, persona, personas: [persona] };
  }
};

function getRenaperProvider() {
  return config.renaperMode === 'mock' ? mock : imedicProxy;
}

module.exports = { getRenaperProvider, normalizarPersona };
