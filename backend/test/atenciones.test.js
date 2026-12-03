const test = require('node:test');
const assert = require('node:assert');

const empresas = require('../src/clinicas/empresas');
const source = require('../src/clinicas/source');
const vinculos = require('../src/services/vinculos');

const CLINICA = { idEmpresa: 101, nombre: 'Sanatorio Sarmiento', seccionesVisibles: ['resumen'] };
const VISITA = { numeroVisita: 7, fechaIngreso: '2026-11-18', clase: 'A', tieneHcIngreso: false, tieneEpicrisis: false };

let respuestas = [];
let llamadas = 0;
empresas.listarHabilitadas = async () => [CLINICA];
vinculos.confirmadosPorEmpresa = async () => new Map([[101, [1]]]);
source.getClinicSource = () => ({
  listarAtenciones: async () => {
    llamadas += 1;
    const r = respuestas.shift();
    if (r instanceof Error) throw r;
    return r;
  }
});
const atenciones = require('../src/services/atenciones');
const cache = require('../src/services/atencionesCache');

test.beforeEach(() => {
  cache.invalidarCuenta(1);
  llamadas = 0;
});

test('un resultado vacío no se cachea: la próxima consulta ve la atención nueva', async () => {
  respuestas = [[], [VISITA]];
  assert.equal((await atenciones.listar({ id: 1 })).atenciones.length, 0);
  assert.equal((await atenciones.listar({ id: 1 })).atenciones.length, 1);
  assert.equal(llamadas, 2);
});

test('una clínica caída no se cachea como vacía', async () => {
  respuestas = [Object.assign(new Error('Timeout de clínica'), { code: 'CLINICA_TIMEOUT' }), [VISITA]];
  const caida = await atenciones.listar({ id: 1 });
  assert.equal(caida.clinicasNoDisponibles.length, 1);
  assert.equal(caida.atenciones.length, 0);
  assert.equal((await atenciones.listar({ id: 1 })).atenciones.length, 1);
});

test('un resultado con datos sí se cachea', async () => {
  respuestas = [[VISITA]];
  await atenciones.listar({ id: 1 });
  assert.equal((await atenciones.listar({ id: 1 })).atenciones.length, 1);
  assert.equal(llamadas, 1);
});

test('una atención sin egreso se lista como en curso; la cerrada en el día no', async () => {
  respuestas = [[
    { ...VISITA, numeroVisita: 8, fechaEgreso: null },
    { ...VISITA, numeroVisita: 9, fechaIngreso: '2026-11-17', fechaEgreso: '2026-11-17' }
  ]];
  const { atenciones: lista } = await atenciones.listar({ id: 1 });
  assert.equal(lista.length, 2);
  assert.deepEqual(lista.map((a) => [a.fechaEgreso, a.enCurso]), [[null, true], [null, false]]);
});

test('egreso NULL, 0 o anterior al ingreso cuenta como sin egreso', () => {
  const { egresoValido } = require('../src/clinicas/mssqlSource');
  assert.equal(egresoValido(null, '2026-11-18'), null);
  assert.equal(egresoValido(0, '2026-11-18'), null);
  assert.equal(egresoValido(new Date('1900-01-01T00:00:00Z'), '2026-11-18'), null);
  assert.equal(egresoValido(new Date('2026-11-20T00:00:00Z'), '2026-11-18'), '2026-11-20');
  assert.equal(egresoValido(new Date('2026-11-20T00:00:00Z'), null), '2026-11-20');
});
