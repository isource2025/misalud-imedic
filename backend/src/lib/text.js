const normalizeDni = (value) => String(value ?? '').replace(/\D/g, '').replace(/^0+/, '');

const normalizeName = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** ¿A lo sumo una letra de diferencia (sustitución, alta o baja)? */
function unaLetraDeDiferencia(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

// Tokens de 4+ letras con una letra de diferencia cuentan como iguales: errores de tipeo y el género cambiado en la
// ficha de la clínica (MARTIN / MARTINA).
const tokensParecidos = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && unaLetraDeDiferencia(a, b));

/** Similitud de nombres por tokens (0..1), tolerante al orden "APELLIDO NOMBRE". */
function nameSimilarity(a, b) {
  const ta = [...new Set(normalizeName(a).split(' ').filter((t) => t.length > 1))];
  const tb = [...new Set(normalizeName(b).split(' ').filter((t) => t.length > 1))];
  if (!ta.length || !tb.length) return 0;
  const libres = [...tb];
  let inter = 0;
  for (const t of ta) {
    const i = libres.indexOf(t) >= 0 ? libres.indexOf(t) : libres.findIndex((u) => tokensParecidos(t, u));
    if (i >= 0) {
      inter += 1;
      libres.splice(i, 1);
    }
  }
  return inter / Math.min(ta.length, tb.length);
}

const PARTICULAS = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'DA', 'DI', 'DO', 'DOS', 'VAN', 'VON', 'MAC']);
// Cambio de género (FRANCISCO / FRANCISCA, MARTIN / MARTINA): puede ser otra persona con el mismo DNI.
const soloCambiaGenero = (a, b) => {
  const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
  if (corto.length === largo.length) return corto.slice(0, -1) === largo.slice(0, -1) && /^[AOE]{2}$/.test(corto.slice(-1) + largo.slice(-1));
  return largo === `${corto}A`;
};

/**
 * ¿Son el mismo nombre, sin importar el orden? Exige al menos dos palabras en común (nombre y apellido) y que
 * todas las del nombre más corto estén en el otro. `estricto` no acepta palabras que solo cambian de género.
 */
function mismoNombre(a, b, { estricto = false } = {}) {
  const tokens = (v) => [...new Set(normalizeName(v).split(' ').filter((t) => t.length > 1 && !PARTICULAS.has(t)))];
  let [corto, largo] = [tokens(a), tokens(b)];
  if (corto.length > largo.length) [corto, largo] = [largo, corto];
  if (corto.length < 2) return false;
  const libres = new Set(largo);
  const resto = corto.filter((t) => !libres.delete(t));
  return resto.every((t) => {
    const par = [...libres].find((u) => tokensParecidos(t, u) && !(estricto && soloCambiaGenero(t, u)));
    return par !== undefined && libres.delete(par);
  });
}

const normalizeSexo = (value) => {
  const s = normalizeName(value).charAt(0);
  return s === 'M' || s === 'F' ? s : s === 'X' ? 'X' : null;
};

const maskEmail = (email) => {
  const [user, domain] = String(email || '').split('@');
  if (!domain) return '';
  return `${user.slice(0, 1)}${'*'.repeat(Math.max(2, user.length - 1))}@${domain}`;
};

const titleCase = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/(^|\s|-)(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase())
    .trim();

module.exports = { normalizeDni, normalizeName, nameSimilarity, mismoNombre, normalizeSexo, maskEmail, titleCase };
