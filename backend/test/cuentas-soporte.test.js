process.env.SUPPORT_ACCESS_KEY = 'clave-de-soporte-para-tests-ok';

const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { createApp } = require('../src/app');
const { seedMock } = require('../src/mock/seed');
const { getRepos } = require('../src/repos');
const { hashPassword } = require('../src/services/auth');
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
  return { agent, post };
}

async function crearCuentaPrueba({ dni, email, password, nombreCompleto = 'Cuenta Prueba Soporte', sexo = 'F' }) {
  const repos = getRepos();
  const cuenta = await repos.cuentas.crear({
    dni,
    sexo,
    nombreCompleto,
    email,
    telefono: '+5493794333333',
    passwordHash: await hashPassword(password)
  });
  return repos.cuentas.actualizar(cuenta.id, { emailVerificadoEn: new Date() });
}

test('soporte busca por email y actualiza el email de la cuenta', async () => {
  const password = 'ClaveSoporteEmail1';
  const cuenta = await crearCuentaPrueba({
    dni: '40111222',
    email: 'antes.soporte@ejemplo.com',
    password,
    nombreCompleto: 'Email Editable Soporte'
  });

  const busqueda = await request(app)
    .get(`/api/soporte/cuentas?email=${encodeURIComponent('antes.soporte@ejemplo.com')}`)
    .set('x-soporte-key', CLAVE);
  assert.equal(busqueda.status, 200);
  assert.equal(busqueda.body.cuentas.length, 1);
  assert.equal(busqueda.body.cuenta.id, cuenta.id);
  assert.equal(busqueda.body.cuenta.telefono, '+5493794333333');

  const nuevoEmail = 'despues.soporte@ejemplo.com';
  const patch = await request(app)
    .patch(`/api/soporte/cuentas/${cuenta.id}`)
    .set('x-soporte-key', CLAVE)
    .send({
      email: nuevoEmail,
      emailVerificado: true,
      operador: 'Ana Soporte'
    });
  assert.equal(patch.status, 200);
  assert.equal(patch.body.cuenta.email, nuevoEmail);
  assert.equal(patch.body.cuenta.emailVerificado, true);
  assert.equal(patch.body.cuenta.telefono, '+5493794333333');

  // El login sigue siendo por DNI.
  const c = await cliente();
  const login = await c.post('/api/auth/login', { dni: '40111222', password });
  assert.equal(login.status, 200);
  assert.equal(login.body.cuenta.email, nuevoEmail);

  // La recuperación acepta el email actualizado.
  const olvide = await c.post('/api/auth/password/olvide', { identificador: nuevoEmail });
  assert.equal(olvide.status, 200);
  assert.ok(olvide.body.codigoDemo);
});

test('soporte puede definir una contraseña nueva', async () => {
  const cuenta = await crearCuentaPrueba({
    dni: '40111333',
    email: 'password.soporte@ejemplo.com',
    password: 'ClaveViejaSoporte1',
    nombreCompleto: 'Password Editable Soporte'
  });
  const nueva = 'ClaveNuevaSoporte1';
  const r = await request(app)
    .post(`/api/soporte/cuentas/${cuenta.id}/password`)
    .set('x-soporte-key', CLAVE)
    .send({ password: nueva, operador: 'Ana Soporte' });
  assert.equal(r.status, 200);

  const c = await cliente();
  const login = await c.post('/api/auth/login', { dni: '40111333', password: nueva });
  assert.equal(login.status, 200);
});

test('si el DNI está repetido el login pide elegir la cuenta', async () => {
  const dni = '12687355';
  await crearCuentaPrueba({
    dni,
    email: 'uno.12687355@ejemplo.com',
    password: 'PasswordUno11',
    nombreCompleto: 'Paciente Uno Test',
    sexo: 'F'
  });
  await crearCuentaPrueba({
    dni,
    email: 'dos.12687355@ejemplo.com',
    password: 'PasswordDos22',
    nombreCompleto: 'Paciente Dos Test',
    sexo: 'M'
  });

  const c = await cliente();
  const primera = await c.post('/api/auth/login', { dni, password: 'PasswordUno11' });
  assert.equal(primera.status, 200);
  assert.equal(primera.body.requiereSeleccion, true);
  assert.equal(primera.body.opciones.length, 2);

  const opcionUno = primera.body.opciones.find((o) => o.nombreCompleto === 'Paciente Uno Test');
  assert.ok(opcionUno);

  const segunda = await c.post('/api/auth/login', {
    dni,
    password: 'PasswordUno11',
    seleccion: opcionUno.seleccion
  });
  assert.equal(segunda.status, 200);
  assert.equal(segunda.body.cuenta.nombreCompleto, 'Paciente Uno Test');
  assert.equal(segunda.body.cuenta.email, 'uno.12687355@ejemplo.com');

  const soporte = await request(app).get(`/api/soporte/cuentas?dni=${dni}`).set('x-soporte-key', CLAVE);
  assert.equal(soporte.status, 200);
  assert.equal(soporte.body.cuentas.length, 2);
  assert.equal(soporte.body.cuenta, null);
});

test('soporte carga RENAPER y actualiza nombre/sexo/fecha sin tocar email ni teléfono', async () => {
  const cuenta = await crearCuentaPrueba({
    dni: '40111444',
    email: 'renaper.soporte@ejemplo.com',
    password: 'ClaveRenaper01',
    nombreCompleto: 'Nombre Viejo Incorrecto',
    sexo: 'M'
  });
  const repos = getRepos();
  await repos.cuentas.actualizar(cuenta.id, { telefono: '+5493794555555', fechaNacimiento: '1970-01-01' });

  const consult = await request(app)
    .post('/api/soporte/renaper')
    .set('x-soporte-key', CLAVE)
    .send({ dni: '30123456' });
  assert.equal(consult.status, 200);
  assert.equal(consult.body.persona.nombreCompleto, 'Maria Laura Gomez');
  assert.equal(consult.body.persona.sexo, 'F');
  assert.equal(consult.body.persona.fechaNacimiento, '1985-04-12');
  assert.equal(consult.body.persona.email, undefined);
  assert.equal(consult.body.persona.telefono, undefined);

  const aplicado = await request(app)
    .post(`/api/soporte/cuentas/${cuenta.id}/renaper`)
    .set('x-soporte-key', CLAVE)
    .send({ dni: '30123456', operador: 'Ana Soporte' });
  assert.equal(aplicado.status, 200);
  assert.equal(aplicado.body.cuenta.dni, '30123456');
  assert.equal(aplicado.body.cuenta.nombreCompleto, 'Maria Laura Gomez');
  assert.equal(aplicado.body.cuenta.sexo, 'F');
  assert.equal(aplicado.body.cuenta.fechaNacimiento, '1985-04-12');
  assert.equal(aplicado.body.cuenta.email, 'renaper.soporte@ejemplo.com');
  assert.equal(aplicado.body.cuenta.telefono, '+5493794555555');
  assert.equal(aplicado.body.cuenta.identidadVerificada, true);
});

test('recuperar contraseña acepta email y DNI ambiguo con selección', async () => {
  const dni = '12687356';
  await crearCuentaPrueba({
    dni,
    email: 'recupera.a@ejemplo.com',
    password: 'RecuperaPass01',
    nombreCompleto: 'Recupera Uno'
  });
  await crearCuentaPrueba({
    dni,
    email: 'recupera.b@ejemplo.com',
    password: 'RecuperaPass02',
    nombreCompleto: 'Recupera Dos'
  });

  const c = await cliente();
  const porEmail = await c.post('/api/auth/password/olvide', { identificador: 'recupera.b@ejemplo.com' });
  assert.equal(porEmail.status, 200);
  assert.ok(porEmail.body.codigoDemo);
  assert.equal(porEmail.body.requiereSeleccion, undefined);

  const porDni = await c.post('/api/auth/password/olvide', { identificador: dni });
  assert.equal(porDni.status, 200);
  assert.equal(porDni.body.requiereSeleccion, true);
  assert.equal(porDni.body.opciones.length, 2);

  const opcion = porDni.body.opciones.find((o) => o.nombreCompleto === 'Recupera Dos');
  const elegido = await c.post('/api/auth/password/olvide', { identificador: dni, seleccion: opcion.seleccion });
  assert.equal(elegido.status, 200);
  assert.ok(elegido.body.codigoDemo);
});

test('soporte edita la cuenta y la contraseña sin nombre de operador', async () => {
  const cuenta = await crearCuentaPrueba({ dni: '40111555', email: 'sin.operador@ejemplo.com', password: 'ClaveSinOperador1' });
  const patch = await request(app).patch(`/api/soporte/cuentas/${cuenta.id}`).set('x-soporte-key', CLAVE).send({ estado: 'activa' });
  assert.equal(patch.status, 200);
  const pw = await request(app).post(`/api/soporte/cuentas/${cuenta.id}/password`).set('x-soporte-key', CLAVE).send({ password: 'ClaveSinOperador2' });
  assert.equal(pw.status, 200);
});
