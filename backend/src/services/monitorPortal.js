// Conteos agregados para el centro de monitoreo de iMedic. Sin datos personales.
const { getRepos } = require('../repos');

function inicioDiaArgentina(ahora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(ahora);
  const get = (tipo) => Number(partes.find((p) => p.type === tipo).value);
  const localComoUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  const offset = localComoUtc - ahora.getTime();
  const medianocheLocal = Date.UTC(get('year'), get('month') - 1, get('day'), 0, 0, 0);
  return new Date(medianocheLocal - offset);
}

async function resumen() {
  const desde = inicioDiaArgentina();
  const datos = await getRepos().metricas.resumen(desde);
  return {
    ok: true,
    usuarios: datos.usuarios,
    usuariosActivosHoy: datos.usuariosActivosHoy,
    desde: desde.toISOString()
  };
}

module.exports = { resumen, inicioDiaArgentina };
