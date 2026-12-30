const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { createApp } = require('../src/app');
const { seedMock, DEMO } = require('../src/mock/seed');
const { render } = require('../src/services/email/templates');
const outbox = require('../src/services/email/outbox');

let app;

test.before(async () => {
  await seedMock();
  app = createApp();
});
test.after(() => outbox.detenerWorker());

async function cliente() {
  const agent = request.agent(app);
  // El token CSRF rota al iniciar sesión: se relee de la cookie antes de cada escritura, como hace el front.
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

test('rechaza POST sin token CSRF', async () => {
  const r = await request(app).post('/api/auth/login').send({ dni: DEMO.dni, password: DEMO.password });
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'CSRF_INVALIDO');
});

test('login con contraseña incorrecta no revela si el DNI existe', async () => {
  const c = await cliente();
  const a = await c.post('/api/auth/login', { dni: DEMO.dni, password: 'incorrecta-123' });
  const b = await c.post('/api/auth/login', { dni: '99888777', password: 'incorrecta-123' });
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.deepEqual(a.body, b.body);
});

test('datos clínicos requieren sesión', async () => {
  const r = await request(app).get('/api/atenciones');
  assert.equal(r.status, 401);
});

test('registro: el DNI consulta RENAPER y el alta usa ese nombre', async () => {
  const c = await cliente();
  const noEsta = await c.post('/api/auth/registro/identidad', { dni: '28765430' });
  assert.equal(noEsta.status, 422);
  assert.equal(noEsta.body.error.code, 'RENAPER_NO_ENCONTRADO');

  const idn = await c.post('/api/auth/registro/identidad', { dni: '28.765.433' });
  assert.equal(idn.status, 200);
  assert.equal(idn.body.persona.dni, '28765433');
  assert.ok(idn.body.persona.nombreCompleto.length >= 3);
  assert.ok(idn.body.identidadToken);
  assert.equal(idn.body.persona.email, undefined);

  const sinToken = await c.post('/api/auth/registro', { email: 'juan@ejemplo.com', telefono: '3794123456', password: 'una-clave-segura' });
  assert.equal(sinToken.status, 400);

  const adulterado = await c.post('/api/auth/registro', {
    identidadToken: `${idn.body.identidadToken}xx`,
    email: 'juan@ejemplo.com',
    telefono: '3794123456',
    password: 'una-clave-segura'
  });
  assert.equal(adulterado.status, 400);
  assert.equal(adulterado.body.error.code, 'IDENTIDAD_VENCIDA');
});

test('registro: un DNI con dos personas en RENAPER deja elegir cuál es', async () => {
  const c = await cliente();
  const idn = await c.post('/api/auth/registro/identidad', { dni: '6.350.529' });
  assert.equal(idn.status, 200);
  assert.equal(idn.body.multiples, true);
  assert.equal(idn.body.personas.length, 2);
  assert.equal(idn.body.identidadToken, undefined);
  const nombres = idn.body.personas.map((p) => p.nombreCompleto).sort();
  assert.deepEqual(nombres, ['Jorge Alberto Sacco', 'Maria Beatriz Escobar']);
  assert.ok(idn.body.personas.every((p) => p.identidadToken && p.dni === '6350529'));

  const elegida = idn.body.personas.find((p) => p.sexo === 'F');
  const reg = await c.post('/api/auth/registro', {
    identidadToken: elegida.identidadToken,
    email: 'beatriz.escobar@ejemplo.com',
    telefono: '3794123456',
    password: 'una-clave-segura'
  });
  assert.equal(reg.status, 202);
  const ok = await c.post('/api/auth/email/verificar', { dni: '6350529', codigo: reg.body.codigoDemo });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.cuenta.nombreCompleto, 'Maria Beatriz Escobar');
  assert.equal(ok.body.cuenta.sexo, 'F');
  assert.equal(ok.body.cuenta.fechaNacimiento, '1948-11-08');
});

test('registro: una persona del DNI ya registrada no vuelve a ofrecerse', async () => {
  const c = await cliente();
  const dni = '6353656';
  const idn1 = await c.post('/api/auth/registro/identidad', { dni });
  assert.equal(idn1.status, 200);
  assert.equal(idn1.body.personas.length, 2);

  const ana = idn1.body.personas.find((p) => p.sexo === 'F');
  const altaAna = await c.post('/api/auth/registro', {
    identidadToken: ana.identidadToken,
    email: 'ana.6353656@ejemplo.com',
    telefono: '3794123456',
    password: 'una-clave-segura'
  });
  assert.equal(altaAna.status, 202);
  await c.post('/api/auth/email/verificar', { dni, codigo: altaAna.body.codigoDemo });

  const idn2 = await c.post('/api/auth/registro/identidad', { dni });
  assert.equal(idn2.status, 200);
  assert.equal(idn2.body.multiples, false);
  assert.equal(idn2.body.personas.length, 1);
  assert.equal(idn2.body.persona.nombreCompleto, 'Carlos Lopez');
  assert.equal(idn2.body.personas[0].nombreCompleto, 'Carlos Lopez');

  const carlos = idn2.body.personas[0];
  const altaCarlos = await c.post('/api/auth/registro', {
    identidadToken: carlos.identidadToken,
    email: 'carlos.6353656@ejemplo.com',
    telefono: '3794999888',
    password: 'otra-clave-segura-12'
  });
  assert.equal(altaCarlos.status, 202);
  await c.post('/api/auth/email/verificar', { identificador: 'carlos.6353656@ejemplo.com', codigo: altaCarlos.body.codigoDemo });

  const idn3 = await c.post('/api/auth/registro/identidad', { dni });
  assert.equal(idn3.status, 422);
  assert.equal(idn3.body.error.code, 'REGISTRO_SIN_PERSONAS');
});

test('flujo completo: registro → email → atenciones → detalle', async () => {
  const c = await cliente();
  const idn = await c.post('/api/auth/registro/identidad', { dni: '28.765.433' });
  assert.equal(idn.status, 200);
  const datos = { identidadToken: idn.body.identidadToken, email: 'juan@ejemplo.com', password: 'una-clave-segura' };
  const sinTelefono = await c.post('/api/auth/registro', datos);
  assert.equal(sinTelefono.status, 400);
  assert.ok(sinTelefono.body.error.campos.telefono);

  const reg = await c.post('/api/auth/registro', { ...datos, telefono: '(0379) 15-4123456' });
  assert.equal(reg.status, 202);
  assert.match(reg.body.codigoDemo, /^\d{6}$/);

  const mal = await c.post('/api/auth/email/verificar', { dni: '28765433', codigo: '000000' });
  assert.equal(mal.status, 400);

  const ok = await c.post('/api/auth/email/verificar', { dni: '28765433', codigo: reg.body.codigoDemo });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.cuenta.identidadVerificada, true);
  assert.equal(ok.body.cuenta.nombreCompleto, idn.body.persona.nombreCompleto);
  assert.equal(ok.body.cuenta.sexo, idn.body.persona.sexo);

  const lista = await c.agent.get('/api/atenciones');
  assert.equal(lista.status, 200);
  assert.ok(lista.body.atenciones.length >= 4);
  assert.deepEqual(lista.body.clinicasNoDisponibles, []);

  const conEpicrisis = lista.body.atenciones.find((a) => a.secciones.epicrisis);
  const det = await c.agent.get(`/api/atenciones/${conEpicrisis.id}`);
  assert.equal(det.status, 200);
  assert.ok(det.body.epicrisis[0].texto.length > 20);
  assert.ok(det.body.hcIngreso[0].motivoConsulta);
  assert.equal(det.body._ref, undefined);

  // Otra cuenta no puede abrir el id opaco de esta atención.
  const demo = await cliente();
  await demo.post('/api/auth/login', { dni: DEMO.dni, password: DEMO.password });
  const ajena = await demo.agent.get(`/api/atenciones/${conEpicrisis.id}`);
  assert.equal(ajena.status, 404);

  const adulterado = await c.agent.get(`/api/atenciones/${conEpicrisis.id.slice(0, -2)}xx`);
  assert.equal(adulterado.status, 404);
});

test('cuenta sin identidad previa todavía puede validar con RENAPER', async () => {
  const { getRepos } = require('../src/repos');
  const { hashPassword } = require('../src/services/auth');
  const dni = '25999887';
  const password = 'clave-legacy-segura';
  const cuenta = await getRepos().cuentas.crear({
    dni,
    sexo: 'F',
    nombreCompleto: 'Lucia Perez',
    email: 'legacy.identidad@ejemplo.com',
    telefono: '+543794111111',
    passwordHash: await hashPassword(password)
  });
  await getRepos().cuentas.actualizar(cuenta.id, { emailVerificadoEn: new Date() });

  const c = await cliente();
  const login = await c.post('/api/auth/login', { dni, password });
  assert.equal(login.status, 200);
  assert.equal(login.body.cuenta.identidadVerificada, false);

  const sinIdentidad = await c.agent.get('/api/atenciones');
  assert.equal(sinIdentidad.status, 403);
  assert.equal(sinIdentidad.body.error.code, 'IDENTIDAD_NO_VERIFICADA');

  const foto = await c.post('/api/auth/identidad/verificar', { metodo: 'renaper_foto' });
  assert.equal(foto.status, 501);

  const idv = await c.post('/api/auth/identidad/verificar', { metodo: 'renaper_dni' });
  assert.equal(idv.status, 200);
  assert.equal(idv.body.cuenta.identidadVerificada, true);
});

test('cuenta demo: ficha duplicada vinculada y homónimo descartado', async () => {
  const c = await cliente();
  await c.post('/api/auth/login', { dni: DEMO.dni, password: DEMO.password });
  const r = await c.agent.get('/api/vinculos');
  const guemes = r.body.clinicas.find((x) => x.id === 103);
  const sarmiento = r.body.clinicas.find((x) => x.id === 101);
  assert.equal(guemes.fichasConfirmadas, 2);
  assert.equal(sarmiento.fichasConfirmadas, 1);
});

test('reset de contraseña revoca sesiones', async () => {
  const c = await cliente();
  await c.post('/api/auth/login', { dni: DEMO.dni, password: DEMO.password });
  assert.equal((await c.agent.get('/api/auth/me')).status, 200);

  const otro = await cliente();
  const olvide = await otro.post('/api/auth/password/olvide', { dni: DEMO.dni });
  const reset = await otro.post('/api/auth/password/reset', { dni: DEMO.dni, codigo: olvide.body.codigoDemo, password: DEMO.password });
  assert.equal(reset.status, 200);

  assert.equal((await c.agent.get('/api/auth/me')).status, 401);
});

test('plantillas escapan HTML', () => {
  const { html, text } = render('codigo-verificacion', { nombre: '<script>x</script>', codigo: '123456', minutos: 10 });
  assert.ok(!html.includes('<script>x'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(text.includes('123456'));
});
