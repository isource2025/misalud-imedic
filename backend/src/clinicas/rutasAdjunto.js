// Variantes de PatchServidor para pedir un adjunto al file server. Mismo criterio que pathLookupCandidates de
// iMedic (src/utils/fileNameEncoding.js).

const sinAcentos = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const enieGuion = (s) => s.replace(/[Ññ]/g, '_');
// El file server ps1-unc-v1 (Sarmiento) guarda el nombre con los bytes UTF-8 leídos como Latin-1 ("Ñ" → "Ã\u0091"),
// pero iMedic repara ese texto antes de guardarlo en la base.
const comoLatin1 = (s) => Buffer.from(s, 'utf8').toString('latin1');

function variantesNombre(ruta) {
  const base = ruta.normalize('NFC').replace(/[?\uFFFD]/g, 'Ñ');
  const corte = base.lastIndexOf('\\') + 1;
  const dir = base.slice(0, corte);
  const archivo = base.slice(corte);
  return [
    base,
    dir + comoLatin1(archivo),
    sinAcentos(base),
    dir + sinAcentos(archivo),
    sinAcentos(dir) + archivo,
    enieGuion(base),
    comoLatin1(base)
  ];
}

/** Variantes de PatchServidor que entienden los file servers (el PowerShell y el firmado resuelven el resto). */
function rutasCandidatas(ruta) {
  const original = String(ruta || '').trim();
  if (!original) return [];
  const out = [original];
  const unidad = original.replace(/^[DF]:\\/i, 'E:\\');
  if (unidad !== original) out.push(unidad);
  const legacy = original.match(/^\\\\[^\\]+\\imagenes\\[^\\]+\\(.+)$/i);
  if (legacy) out.push(legacy[1]);
  return [...new Set([...out, ...out.flatMap(variantesNombre)])];
}

module.exports = { rutasCandidatas };
