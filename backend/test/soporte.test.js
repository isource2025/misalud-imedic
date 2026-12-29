process.env.SUPPORT_ACCESS_KEY = 'clave-de-soporte-para-tests-ok';

const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { createApp } = require('../src/app');
const { seedMock, DEMO } = require('../src/mock/seed');
const { getRepos } = require('../src/repos');
const outbox = require('../src/services/email/outbox');

const CLAVE = process.env.SUPPORT_ACCESS_KEY;
let app;

test.before(async () => {
  await seedMock();
  app = createApp();
});
test.after(() => outbox.detenerWorker());

async function cliente() {
  const agent = request.agent(app);
  const csrf = async () => (await agent.get('/api/auth/csrf')).body.csrfToken;
  const post = async (url, body) => {
    const token = await csrf();
    return agent.post(url).set('x-csrf-token', token).send(body);
  };
  const put = async (url, body) => {
    const token = await csrf();
    return agent.put(url).set('x-csrf-token', token).send(body);
  };
  return { agent, post, put };
}

function crearAcceso(body, clave = CLAVE) {
  return request(app).post('/api/soporte/accesos').set('x-soporte-key', clave).send(body);
}

test('sin clave de soporte no se puede generar un acceso', async () => {
  const r = await request(app).post('/api/soporte/accesos').send({
    dni: DEMO.dni,
    motivo: 'Paciente no puede entrar',
    operador: 'Ana Soporte'
  });
  assert.equal(r.status, 401);
  assert.equal(r.body.error.code, 'SOPORTE_NO_AUTORIZADO');
});

test('una clave incorrecta no genera el acceso', async () => {
  const r = await crearAcceso(
    { dni: DEMO.dni, motivo: 'Paciente no puede entrar', operador: 'Ana Soporte' },
    'otra-clave-que-no-coincide-xx'
  );
  assert.equal(r.status, 401);
});

test('consulta la cuenta por DNI con la clave de soporte', async () => {
  const r = await request(app).get(`/api/soporte/cuentas?dni=${DEMO.dni}`).set('x-soporte-key', CLAVE);
  assert.equal(r.status, 200);
  assert.equal(r.body.cuenta.dni, DEMO.dni);
  assert.equal(r.body.cuenta.nombreCompleto, DEMO.nombreCompleto);
  assert.equal(r.body.cuenta.identidadVerificada, true);
  assert.equal(r.body.cuenta.passwordHash, undefined);
});

test('genera un link, entra a la cuenta y deja la sesión marcada como soporte', async () => {
  const creado = await crearAcceso({
    dni: DEMO.dni,
    motivo: 'Revisar por qué no ve la epicrisis',
    operador: 'Ana Soporte',
    minutos: 15
  });
  assert.equal(creado.status, 201);
  assert.match(creado.body.url, /\/soporte\/entrar\//);
  assert.equal(creado.body.cuenta.dni, DEMO.dni);
  const token = creado.body.url.split('/soporte/entrar/').pop();

  const guardado = [...getRepos()._db.accesosSoporte.values()].find((a) => a.id === creado.body.id);
  assert.ok(guardado);
  assert.notEqual(guardado.tokenHash, token);
  assert.equal(guardado.tokenHash.length, 64);

  const c = await cliente();
  const canje = await c.post('/api/soporte/canjear', { token });
  assert.equal(canje.status, 200);
  assert.equal(canje.body.cuenta.dni, DEMO.dni);
  assert.equal(canje.body.cuenta.sesionSoporte, true);

  const me = await c.agent.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.cuenta.sesionSoporte, true);
  assert.equal(me.body.cuenta.dni, DEMO.dni);

  const lista = await c.agent.get('/api/atenciones');
  assert.equal(lista.status, 200);
  assert.ok(lista.body.atenciones.length >= 1);

  const password = await c.put('/api/auth/password', { actual: DEMO.password, nueva: 'otra-clave-segura' });
  assert.equal(password.status, 403);
  assert.equal(password.body.error.code, 'SESION_SOPORTE');

  const contacto = await c.put('/api/auth/contacto', { telefono: '3794123456' });
  assert.equal(contacto.status, 403);
  assert.equal(contacto.body.error.code, 'SESION_SOPORTE');

  const identidad = await c.post('/api/auth/identidad/verificar', { metodo: 'renaper_dni' });
  assert.equal(identidad.status, 403);

  const buscar = await c.post('/api/vinculos/buscar', {});
  assert.equal(buscar.status, 403);

  const atencion = lista.body.atenciones[0];
  const compartir = await c.post(`/api/atenciones/${atencion.id}/compartir`, { alcance: 'pdf_atencion', horas: 24 });
  assert.equal(compartir.status, 403);
  assert.equal(compartir.body.error.code, 'SESION_SOPORTE');

  const otraVez = await c.post('/api/soporte/canjear', { token });
  assert.equal(otraVez.status, 410);
  assert.equal(otraVez.body.error.code, 'ENLACE_USADO');
});

test('un link nuevo revoca el anterior que todavía no se usó', async () => {
  const primero = await crearAcceso({
    dni: DEMO.dni,
    motivo: 'Primer intento de soporte',
    operador: 'Ana Soporte'
  });
  const segundo = await crearAcceso({
    dni: DEMO.dni,
    motivo: 'Segundo intento de soporte',
    operador: 'Ana Soporte'
  });
  assert.equal(primero.status, 201);
  assert.equal(segundo.status, 201);
  const tokenViejo = primero.body.url.split('/soporte/entrar/').pop();
  const c = await cliente();
  const canje = await c.post('/api/soporte/canjear', { token: tokenViejo });
  assert.equal(canje.status, 404);
});

test('el login normal no queda marcado como soporte', async () => {
  const c = await cliente();
  const login = await c.post('/api/auth/login', { dni: DEMO.dni, password: DEMO.password });
  assert.equal(login.status, 200);
  const me = await c.agent.get('/api/auth/me');
  assert.equal(me.body.cuenta.sesionSoporte, false);
});

test('un DNI inexistente responde que no hay cuenta', async () => {
  const r = await crearAcceso({
    dni: '99888777',
    motivo: 'Paciente pide ayuda con el ingreso',
    operador: 'Ana Soporte'
  });
  assert.equal(r.status, 404);
  assert.equal(r.body.error.code, 'CUENTA_NO_ENCONTRADA');
});

test('genera un acceso sin nombre de operador', async () => {
  const sinNombre = await crearAcceso({ dni: DEMO.dni, motivo: 'Adjuntos' });
  assert.equal(sinNombre.status, 201);
  assert.equal(sinNombre.body.operador, 'Soporte');
  const vacio = await crearAcceso({ dni: DEMO.dni, motivo: 'Adjuntos', operador: '  ' });
  assert.equal(vacio.status, 201);
  assert.equal(vacio.body.operador, 'Soporte');
});
