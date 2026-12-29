const test = require('node:test');
const assert = require('node:assert');
const { getRepos } = require('../src/repos');
const { loadConfig } = require('../src/config');
const { procesar } = require('../src/services/syncEmailImedic');

const repos = getRepos();
const DNI = '30000111';
const escrituras = [];
let caida = false;
const cliente = {
  buscarFichas: async () => [
    { idEmpresa: 102, disponible: true, fichas: [
      { idPaciente: 1, dni: DNI, nombre: 'PEREZ ANA', sexo: 'F', fechaNacimiento: '1990-01-01' },
      { idPaciente: 2, dni: DNI, nombre: 'GOMEZ ROBERTO', sexo: 'M', fechaNacimiento: '1950-01-01' }
    ] },
    caida ? { idEmpresa: 200, disponible: false, fichas: [] }
      : { idEmpresa: 200, disponible: true, fichas: [{ idPaciente: 7, dni: DNI, nombre: 'ANA PEREZ', sexo: 'F', fechaNacimiento: null }] }
  ],
  cargarEmail: async ({ email, fichas }) => {
    escrituras.push({ email, fichas: fichas.map((f) => f.idPaciente) });
    return fichas.map((f) => ({ ...f, estado: 'actualizada' }));
  }
};
const vencer = (id) => { repos._db.syncEmail.get(id).proximoEn = new Date(0); };

test('carga el email verificado una vez por ficha y reintenta las empresas caídas', async () => {
  const c = await repos.cuentas.crear({ dni: DNI, sexo: 'F', nombreCompleto: 'Ana Pérez', email: 'ana@x.com', emailVerificadoEn: new Date() });
  await procesar(cliente);
  assert.equal(escrituras.length, 0, 'sin identidad verificada no se escribe');

  await repos.cuentas.actualizar(c.id, { identidadVerificadaEn: new Date() });
  caida = true;
  await procesar(cliente);
  assert.deepEqual(escrituras, [{ email: 'ana@x.com', fichas: [1] }]);
  assert.equal(repos._db.syncEmail.get(c.id).intentos, 1);

  caida = false;
  vencer(c.id);
  await procesar(cliente);
  assert.deepEqual(escrituras[1], { email: 'ana@x.com', fichas: [7] });

  vencer(c.id);
  await procesar(cliente);
  assert.equal(escrituras.length, 2, 'una ficha ya cargada no se vuelve a pisar');

  await repos.cuentas.actualizar(c.id, { email: 'nueva@x.com' });
  await procesar(cliente);
  assert.deepEqual(escrituras[2], { email: 'nueva@x.com', fichas: [1, 7] });
  assert.equal((await repos.vinculos.listarPorCuenta(c.id)).length, 0, 'no crea vínculos clínicos');

  await repos.cuentas.crear({ dni: DNI, sexo: 'F', nombreCompleto: 'Ana Pérez', email: 'otra@x.com', emailVerificadoEn: new Date(), identidadVerificadaEn: new Date() });
  await procesar(cliente);
  assert.equal(escrituras.length, 3, 'una ficha reclamada por dos cuentas no se toca');
});

test('la URL de iMedic se deriva de la de RENAPER', () => {
  const base = { PORTAL_DB_SERVER: 's', PORTAL_DB_USER: 'u', PORTAL_DB_PASSWORD: 'p', IMEDIC_API_KEY: 'k'.repeat(32) };
  const c = loadConfig({ ...base, RENAPER_PROXY_BASE_URL: 'https://api.x/api/integrations/bot/' });
  assert.equal(c.imedicApiUrl, 'https://api.x/api/integrations/misalud');
  assert.throws(() => loadConfig(base), /IMEDIC_API_URL/);
});
