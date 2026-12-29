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

test('DNI y nombre coinciden en otro orden, con otra fecha → confirmado', () => {
  const c = { dni: '14000111', sexo: 'F', fechaNacimiento: '1961-06-04', nombreCompleto: 'Francisca Aveldaño' };
  const r = evaluarCandidato(c, { dni: '14000111', sexo: 'F', fechaNacimiento: '1961-06-23', nombre: 'AVELDAÑO FRANCISCA' });
  assert.equal(r.estado, 'confirmado');
  assert.match(r.motivo, /fecha de nacimiento distinta/);
});

test('fecha distinta y solo el apellido en común → descartado', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: 'F', fechaNacimiento: '1990-01-01', nombre: 'GOMEZ ROSA' });
  assert.equal(r.estado, 'descartado');
});

test('ficha sin fecha y mismo nombre → confirmado', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: 'F', fechaNacimiento: null, nombre: 'GOMEZ MARIA' });
  assert.equal(r.estado, 'confirmado');
});

test('ficha sin fecha y nombre parcial → pendiente', () => {
  const r = evaluarCandidato(cuenta, { dni: '30123456', sexo: 'F', fechaNacimiento: null, nombre: 'GOMEZ MARIA ROSA' });
  assert.equal(r.estado, 'pendiente');
});

test('otra persona con el mismo DNI y nombre de otro género → descartado', () => {
  const c = { dni: '6000111', sexo: 'F', fechaNacimiento: '1945-06-04', nombreCompleto: 'Francisca Sosa' };
  const r = evaluarCandidato(c, { dni: '6000111', sexo: 'M', fechaNacimiento: '1940-01-01', nombre: 'SOSA FRANCISCO' });
  assert.equal(r.estado, 'descartado');
});

test('mismoNombre: orden libre, exige nombre y apellido', () => {
  const { mismoNombre } = require('../src/lib/text');
  assert.ok(mismoNombre('Juan de la Cruz Pérez', 'PEREZ, JUAN'));
  assert.ok(mismoNombre('Ana González', 'GONZALES ANA'));
  assert.ok(!mismoNombre('Ana', 'GOMEZ ANA'));
  assert.ok(!mismoNombre('Ana de la Fuente', 'ROSA DE LA FUENTE'));
  assert.ok(!mismoNombre('', ''));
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
