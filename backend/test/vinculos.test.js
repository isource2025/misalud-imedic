const test = require('node:test');
const assert = require('node:assert');
const { evaluarCandidato } = require('../src/services/vinculos');

const cuenta = { dni: '30123456', sexo: 'F', fechaNacimiento: '1985-04-12', nombreCompleto: 'María Laura Gómez' };

test('DNI + sexo + fecha coinciden → confirmado', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: 'F', fechaNacimiento: '1985-04-12', nombre: 'GOMEZ, MARIA LAURA' });
  assert.equal(r.estado, 'confirmado');
});

test('sexo distinto → descartado', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: 'M', fechaNacimiento: '1950-01-30', nombre: 'GOMEZ JUAN CARLOS' });
  assert.equal(r.estado, 'descartado');
});

test('fecha distinta → descartado', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: 'F', fechaNacimiento: '1990-01-01', nombre: 'GOMEZ MARIA LAURA' });
  assert.equal(r.estado, 'descartado');
});

test('ficha sin fecha y nombre parecido → pendiente', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: 'F', fechaNacimiento: null, nombre: 'GOMEZ MARIA' });
  assert.equal(r.estado, 'pendiente');
});

test('ficha sin fecha y nombre distinto → descartado', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: null, fechaNacimiento: null, nombre: 'PEREZ ROBERTO' });
  assert.equal(r.estado, 'descartado');
});

test('todo coincide salvo el nombre → pendiente', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: 'F', fechaNacimiento: '1985-04-12', nombre: 'RODRIGUEZ ANA' });
  assert.equal(r.estado, 'pendiente');
});

test('sexo distinto pero DNI, fecha y nombre coinciden (género cambiado en la ficha) → confirmado', () => {
  const c = { dni: '40111222', sexo: 'M', fechaNacimiento: '1999-02-03', nombreCompleto: 'Martin Sosa' };
  const r = evaluarCandidato(c, { dni: '40111222', sexo: 'F', fechaNacimiento: '1999-02-03', nombre: 'SOSA MARTINA BELEN' });
  assert.equal(r.estado, 'confirmado');
});

test('sexo distinto con fecha igual pero otro nombre → descartado', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: 'M', fechaNacimiento: '1985-04-12', nombre: 'GOMEZ JUAN CARLOS' });
  assert.equal(r.estado, 'descartado');
});

test('nombres: una letra de diferencia en tokens de 4+ letras cuenta; tokens cortos o muy distintos no', () => {
  const { nameSimilarity } = require('../src/lib/text');
  assert.equal(nameSimilarity('Martin Sosa', 'SOSA MARTINA'), 1);
  assert.equal(nameSimilarity('Gonzalez Ana', 'GONZALES ANA'), 1);
  assert.equal(nameSimilarity('Sosa Ana', 'SOSA ANN'), 0.5);
  assert.equal(nameSimilarity('Sosa Juan', 'SOSA JULIAN'), 0.5);
});
