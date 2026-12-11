#!/usr/bin/env node
// Genera un link de acceso de soporte contra un backend en marcha.
//
//   SUPPORT_ACCESS_KEY=... node scripts/generar-acceso-soporte.js --dni 30123456 --motivo "Paciente no ve la epicrisis" --por "Ana Soporte"
//
// Opcionales: --url http://localhost:5010  --minutos 15  --consultar

const args = process.argv.slice(2);
const valor = (nombre, def) => {
  const i = args.indexOf(`--${nombre}`);
  return i >= 0 ? args[i + 1] : def;
};

async function main() {
  const base = String(valor('url', process.env.MISALUD_API_URL || 'http://localhost:5010')).replace(/\/$/, '');
  const clave = process.env.SUPPORT_ACCESS_KEY;
  const dni = valor('dni');
  if (!clave) {
    console.error('Falta SUPPORT_ACCESS_KEY en el entorno.');
    process.exit(1);
  }
  if (!dni) {
    console.error('Uso: node scripts/generar-acceso-soporte.js --dni <dni> --motivo <texto> --por <operador>');
    process.exit(1);
  }

  const headers = { Accept: 'application/json', 'x-soporte-key': clave };

  if (args.includes('--consultar')) {
    const r = await fetch(`${base}/api/soporte/cuentas?dni=${encodeURIComponent(dni)}`, { headers });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error(body?.error?.message || `Error ${r.status}`);
      process.exit(1);
    }
    console.log(JSON.stringify(body.cuenta, null, 2));
    return;
  }

  const motivo = valor('motivo');
  const por = valor('por');
  if (!motivo || !por) {
    console.error('Indicá --motivo y --por.');
    process.exit(1);
  }

  const r = await fetch(`${base}/api/soporte/accesos`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      dni,
      motivo,
      operador: por,
      minutos: valor('minutos') ? Number(valor('minutos')) : undefined
    })
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error(body?.error?.message || `Error ${r.status}`);
    process.exit(1);
  }
  console.log(body.url);
  console.error(`Vence: ${body.expiraEn} · ${body.cuenta.nombreCompleto} · DNI ${body.cuenta.dni}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
