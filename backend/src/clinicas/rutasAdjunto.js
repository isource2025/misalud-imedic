// Variantes de PatchServidor que entienden los file servers. Mismo criterio que pathLookupCandidates de iMedic
// (src/utils/fileNameEncoding.js): en Sarmiento la base guarda Ñ y acentos y el archivo en disco puede no tenerlos.

const MOJIBAKE = { '‘': 'Ñ', '?': 'Ñ', '‰': 'É', '“': 'Ó', 'š': 'Ú', 'œ': 'Ü' };

/** Repara UTF-8 leído como Latin-1 ("PEÃ‘A" → "PEÑA"). */
function reparar(s) {
  const t = s
    .normalize('NFC')
    .replace(/Ã([‘?‰“šœ])/g, (_, c) => MOJIBAKE[c])
    .replace(/Ã([\u0080-\u00bf])/g, (m, c) => Buffer.from([0xc3, c.charCodeAt(0)]).toString('utf8'));
  return t.replace(/\uFFFD/g, '?').normalize('NFC');
}

const sinAcentos = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const enieGuion = (s) => s.replace(/[Ññ]/g, '_');

function variantesNombre(ruta) {
  const base = reparar(ruta).replace(/\?/g, 'Ñ');
  const corte = base.lastIndexOf('\\') + 1;
  const dir = base.slice(0, corte);
  const archivo = base.slice(corte);
  return [
    base,
    sinAcentos(base),
    dir + sinAcentos(archivo),
    sinAcentos(dir) + archivo,
    enieGuion(base),
    enieGuion(sinAcentos(dir)) + enieGuion(archivo),
    enieGuion(dir) + sinAcentos(archivo)
  ];
}

/** Parte bajo la raíz de adjuntos, solo para las raíces conocidas. */
function relativa(ruta) {
  const m = ruta.match(/^(?:\\\\[^\\]+|[A-Za-z]:)\\imagenes\\[^\\]+\\(.+)$/i) || ruta.match(/^[A-Za-z]:\\(?:imedic\\)?adjuntos\\(.+)$/i);
  return m ? m[1] : null;
}

function rutasCandidatas(ruta) {
  const original = String(ruta || '').trim();
  if (!original) return [];
  const win = original.replace(/\//g, '\\');
  const unidad = win.replace(/^[DF]:\\/i, 'E:\\');
  const rel = relativa(win);
  const out = [original];
  for (const base of [unidad, original, rel]) if (base) out.push(...variantesNombre(base));
  // Raíz de Sarmiento, como iMedic. Solo con carpeta propia, para no tomar un archivo suelto homónimo.
  if (rel && rel.includes('\\') && !/^C:\\imedic\\adjuntos\\/i.test(win)) {
    out.push(...variantesNombre(`C:\\imedic\\adjuntos\\${rel}`));
  }
  return [...new Set(out)];
}

module.exports = { rutasCandidatas };
