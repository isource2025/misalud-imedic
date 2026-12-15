const express = require('express');
const soporte = require('../services/soporte');
const { auditar } = require('../services/audit');
const { validate } = require('../middleware/validate');
const rl = require('../middleware/rateLimit');
const s = require('./schemas');
const { asyncHandler, HttpError } = require('../lib/errors');

const router = express.Router();

function conClave(handler) {
  return asyncHandler(async (req, res) => {
    soporte.exigirClave(req);
    return handler(req, res);
  });
}

router.get(
  '/cuentas',
  rl.soporteIp,
  validate(s.soporteBuscar, 'query'),
  conClave(async (req, res) => {
    const r = await soporte.consultar(req.validQuery);
    auditar(req, {
      accion: 'soporte_cuenta_consultar',
      recurso: `dni:${req.validQuery.dni || '-'} email:${req.validQuery.email || '-'}`.slice(0, 200)
    });
    res.set('Cache-Control', 'no-store').json(r);
  })
);

router.post(
  '/cuentas',
  rl.soporteIp,
  validate(s.soporteCrearCuenta),
  conClave(async (req, res) => {
    const r = await soporte.crearCuenta(req.body);
    auditar(req, {
      accion: 'soporte_cuenta_crear',
      recurso: `id:${r.cuenta.id} por:${req.body.operador}`.slice(0, 200)
    });
    res.status(201).set('Cache-Control', 'no-store').json(r);
  })
);

router.patch(
  '/cuentas/:id',
  rl.soporteIp,
  validate(s.soporteCuentaId, 'params'),
  validate(s.soporteActualizar),
  conClave(async (req, res) => {
    const r = await soporte.actualizarCuenta(req.validParams.id, req.body);
    auditar(req, {
      accion: 'soporte_cuenta_actualizar',
      recurso: `id:${r.cuenta.id} por:${req.body.operador}`.slice(0, 200)
    });
    res.set('Cache-Control', 'no-store').json(r);
  })
);

router.post(
  '/cuentas/:id/password',
  rl.soporteIp,
  validate(s.soporteCuentaId, 'params'),
  validate(s.soportePassword),
  conClave(async (req, res) => {
    const r = await soporte.setPassword(req.validParams.id, req.body.password);
    auditar(req, {
      accion: 'soporte_cuenta_password',
      recurso: `id:${r.cuenta.id} por:${req.body.operador}`.slice(0, 200)
    });
    res.set('Cache-Control', 'no-store').json(r);
  })
);

router.post(
  '/renaper',
  rl.soporteIp,
  validate(s.soporteRenaper),
  conClave(async (req, res) => {
    const r = await soporte.consultarRenaper(req.body.dni);
    auditar(req, {
      accion: 'soporte_renaper_consultar',
      recurso: `dni:${r.persona.dni}`.slice(0, 200)
    });
    res.set('Cache-Control', 'no-store').json(r);
  })
);

router.post(
  '/cuentas/:id/renaper',
  rl.soporteIp,
  validate(s.soporteCuentaId, 'params'),
  validate(s.soporteRenaper),
  conClave(async (req, res) => {
    const r = await soporte.aplicarRenaper(req.validParams.id, req.body);
    auditar(req, {
      accion: 'soporte_renaper_aplicar',
      recurso: `id:${r.cuenta.id} dni:${r.persona.dni} por:${req.body.operador || '-'}`.slice(0, 200)
    });
    res.set('Cache-Control', 'no-store').json(r);
  })
);

router.post(
  '/accesos',
  rl.soporteIp,
  validate(s.soporteAcceso),
  conClave(async (req, res) => {
    try {
      const r = await soporte.crearAcceso(req.body, req);
      auditar(req, {
        accion: 'soporte_acceso_crear',
        recurso: `id:${r.cuenta.id} por:${r.operador}`.slice(0, 200)
      });
      res.status(201).set('Cache-Control', 'no-store').json(r);
    } catch (err) {
      if (err instanceof HttpError && err.code === 'CUENTA_AMBIGUA' && err.extra) {
        return res.status(400).json({ error: { code: err.code, message: err.message }, ...err.extra });
      }
      throw err;
    }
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
