const express = require('express');
const soporte = require('../services/soporte');
const { auditar } = require('../services/audit');
const { validate } = require('../middleware/validate');
const rl = require('../middleware/rateLimit');
const s = require('./schemas');
const { asyncHandler } = require('../lib/errors');

const router = express.Router();

router.get(
  '/cuentas',
  rl.soporteIp,
  validate(s.soporteCuenta, 'query'),
  asyncHandler(async (req, res) => {
    soporte.exigirClave(req);
    const r = await soporte.consultar(req.validQuery.dni);
    auditar(req, { accion: 'soporte_cuenta_consultar', recurso: `dni:${r.cuenta.dni}` });
    res.set('Cache-Control', 'no-store').json(r);
  })
);

router.post(
  '/accesos',
  rl.soporteIp,
  validate(s.soporteAcceso),
  asyncHandler(async (req, res) => {
    soporte.exigirClave(req);
    const r = await soporte.crearAcceso(req.body, req);
    auditar(req, {
      accion: 'soporte_acceso_crear',
      recurso: `dni:${r.cuenta.dni} por:${r.operador}`.slice(0, 200)
    });
    res.status(201).set('Cache-Control', 'no-store').json(r);
  })
);

router.post(
  '/canjear',
  rl.soporteCanjeIp,
  validate(s.soporteCanje),
  asyncHandler(async (req, res) => {
    const r = await soporte.canjear(req.body.token, req, res);
    auditar(req, {
      accion: 'soporte_acceso_canjear',
      recurso: `dni:${r.cuenta.dni} por:${r.operador}`.slice(0, 200)
    });
    res.set('Cache-Control', 'no-store').json(r);
  })
);

module.exports = router;
