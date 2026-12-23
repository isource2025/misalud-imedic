const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { createApp } = require('../src/app');
const { seedMock, DEMO } = require('../src/mock/seed');
const { inicioDiaArgentina } = require('../src/services/monitorPortal');
const outbox = require('../src/services/email/outbox');

let app;

test.before(async () => {
  await seedMock();
  app = createApp();
});
test.after(() => outbox.detenerWorker());

test('inicioDiaArgentina cae a las 00:00 de Buenos Aires', () => {
  const inicio = inicioDiaArgentina(new Date('2026-12-23T15:00:00.000Z'));
  assert.equal(inicio.toISOString(), '2026-12-23T03:00:00.000Z');
});

test('GET /api/monitor cuenta usuarios y activos del día sin pedir sesión', async () => {
  const antes = await request(app).get('/api/monitor');
  assert.equal(antes.status, 200);
  assert.equal(antes.body.ok, true);
  assert.ok(antes.body.usuarios >= 1);
  assert.equal(antes.body.usuariosActivosHoy, 0);

  const agent = request.agent(app);
  const csrf = (await agent.get('/api/auth/csrf')).body.csrfToken;
  const login = await agent.post('/api/auth/login').set('x-csrf-token', csrf).send({
    dni: DEMO.dni,
    password: DEMO.password
  });
  assert.equal(login.status, 200);

  const despues = await request(app).get('/api/monitor');
  assert.equal(despues.status, 200);
  assert.equal(despues.body.usuariosActivosHoy, 1);
});
