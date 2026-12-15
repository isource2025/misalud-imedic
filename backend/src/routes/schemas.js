const { z } = require('zod');

const dni = z
  .string({ error: 'Ingresá tu DNI' })
  .transform((v) => v.replace(/\D/g, ''))
  .refine((v) => /^\d{7,9}$/.test(v), 'El DNI debe tener entre 7 y 9 dígitos');

const identificador = z
  .string({ error: 'Ingresá tu DNI o email' })
  .trim()
  .min(1, 'Ingresá tu DNI o email')
  .max(254)
  .refine((v) => v.includes('@') || /^\d{7,9}$/.test(v.replace(/\D/g, '')), 'Ingresá un DNI (7 a 9 dígitos) o un email válido');

const seleccion = z.string().trim().min(16).max(500).optional();

const password = z
  .string({ error: 'Ingresá una contraseña' })
  .min(10, 'La contraseña debe tener al menos 10 caracteres')
  .max(128, 'La contraseña es demasiado larga');

const codigo = z.string({ error: 'Ingresá el código' }).regex(/^\d{6}$/, 'El código tiene 6 dígitos');

const email = z.email({ error: 'Email inválido' }).max(254);

/**
 * Teléfono argentino → "+54" + 10 dígitos (característica + número). Acepta +54, 9 de celular, 0 de larga
 * distancia y el 15 local después de la característica (2 a 4 dígitos). Devuelve null si no es válido.
 */
function normalizarTelefonoAr(v) {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('54')) d = d.slice(2);
  if (d.startsWith('9') && d.length === 11) d = d.slice(1);
  if (d.startsWith('0')) d = d.slice(1);
  if (d.length === 12) {
    const sin15 = [2, 3, 4].map((i) => (d.slice(i, i + 2) === '15' ? d.slice(0, i) + d.slice(i + 2) : null)).find(Boolean);
    if (sin15) d = sin15;
  }
  return /^[1-9]\d{9}$/.test(d) ? `+54${d}` : null;
}

const telefono = z
  .string({ error: 'Ingresá tu teléfono' })
  .trim()
  .min(1, 'Ingresá tu teléfono')
  .transform((v, ctx) => {
    const n = normalizarTelefonoAr(v);
    if (!n) ctx.addIssue({ code: 'custom', message: 'Ingresá un teléfono argentino con característica, p. ej. 379 4123456' });
    return n ?? z.NEVER;
  });

const fechaIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');

module.exports = {
  normalizarTelefonoAr,
  registro: z.object({
    dni,
    sexo: z.enum(['M', 'F', 'X'], { error: 'Elegí el sexo que figura en tu DNI' }),
    nombreCompleto: z.string().trim().min(5, 'Ingresá tu nombre y apellido').max(200),
    email: z.email({ error: 'Email inválido' }).max(254),
    telefono,
    password
  }),
  soloDni: z.object({ dni }),
  identificador: z.object({ identificador, seleccion }),
  verificarEmail: z.object({
    dni: dni.optional(),
    identificador: identificador.optional(),
    codigo,
    seleccion
  }).refine((v) => v.identificador || v.dni, { message: 'Ingresá tu DNI o email', path: ['identificador'] }),
  login: z.object({
    dni,
    password: z.string().min(1, 'Ingresá tu contraseña').max(128),
    seleccion
  }),
  reset: z
    .object({
      dni: dni.optional(),
      identificador: identificador.optional(),
      codigo,
      password,
      seleccion
    })
    .refine((v) => v.identificador || v.dni, { message: 'Ingresá tu DNI o email', path: ['identificador'] }),
  olvidePassword: z
    .object({
      dni: dni.optional(),
      identificador: identificador.optional(),
      seleccion
    })
    .refine((v) => v.identificador || v.dni, { message: 'Ingresá tu DNI o email', path: ['identificador'] }),
  cambiarPassword: z.object({ actual: z.string().min(1).max(128), nueva: password }),
  contacto: z.object({ telefono }),
  identidad: z.object({
    metodo: z.enum(['renaper_dni', 'renaper_foto']).default('renaper_dni'),
    fotoDni: z.string().max(8_000_000).optional()
  }),
  filtrosAtenciones: z.object({
    clinica: z.coerce.number().int().positive().optional(),
    tipo: z.enum(['ambulatorio', 'internacion', 'hospital_dia']).optional(),
    desde: fechaIso.optional(),
    hasta: fechaIso.optional()
  }),
  soporteBuscar: z
    .object({
      dni: z
        .string()
        .optional()
        .transform((v) => (v == null || v === '' ? undefined : v.replace(/\D/g, '')))
        .refine((v) => v == null || /^\d{7,9}$/.test(v), 'El DNI debe tener entre 7 y 9 dígitos'),
      email: z
        .string()
        .optional()
        .transform((v) => (v == null || v === '' ? undefined : v.trim().toLowerCase()))
        .refine((v) => v == null || z.email().safeParse(v).success, 'Email inválido')
    })
    .refine((v) => v.dni || v.email, { message: 'Indicá DNI o email', path: ['dni'] }),
  soporteCuentaId: z.object({
    id: z.coerce.number().int().positive()
  }),
  soporteActualizar: z
    .object({
      dni: dni.optional(),
      email: email.optional(),
      nombreCompleto: z.string().trim().min(5).max(200).optional(),
      sexo: z.enum(['M', 'F', 'X']).optional(),
      telefono: z
        .union([
          z.null(),
          z.literal('').transform(() => null),
          z
            .string()
            .trim()
            .min(1)
            .max(30)
            .transform((v, ctx) => {
              const n = normalizarTelefonoAr(v);
              if (!n) {
                ctx.addIssue({ code: 'custom', message: 'Teléfono inválido' });
                return z.NEVER;
              }
              return n;
            })
        ])
        .optional(),
      estado: z.enum(['activa', 'bloqueada']).optional(),
      emailVerificado: z.boolean().optional(),
      identidadVerificada: z.boolean().optional(),
      fechaNacimiento: z.union([fechaIso, z.null()]).optional(),
      operador: z.string().trim().min(2, 'Indicá quién hace el cambio').max(80)
    })
    .refine(
      (v) =>
        v.dni != null ||
        v.email != null ||
        v.nombreCompleto != null ||
        v.sexo != null ||
        v.telefono !== undefined ||
        v.estado != null ||
        v.emailVerificado != null ||
        v.identidadVerificada != null ||
        v.fechaNacimiento !== undefined,
      { message: 'No hay cambios para aplicar', path: ['email'] }
    ),
  soporteRenaper: z.object({
    dni,
    operador: z.string().trim().min(2).max(80).optional()
  }),
  soportePassword: z.object({
    password,
    operador: z.string().trim().min(2).max(80)
  }),
  soporteAcceso: z
    .object({
      dni: dni.optional(),
      idCuenta: z.coerce.number().int().positive().optional(),
      motivo: z.string().trim().min(8, 'El motivo debe tener al menos 8 caracteres').max(200),
      operador: z.string().trim().min(2, 'Indicá quién genera el acceso').max(80),
      minutos: z.coerce.number().int().min(5).max(60).optional()
    })
    .refine((v) => v.idCuenta || v.dni, { message: 'Indicá la cuenta (id o DNI)', path: ['dni'] }),
  soporteCanje: z.object({
    token: z.string().trim().min(16).max(80)
  }),
  soporteCrearCuenta: z.object({
    dni,
    sexo: z.enum(['M', 'F', 'X'], { error: 'Elegí el sexo' }),
    nombreCompleto: z.string().trim().min(5).max(200),
    email,
    telefono: telefono.optional(),
    password,
    emailVerificado: z.boolean().optional(),
    operador: z.string().trim().min(2).max(80)
  }),
  compartir: z.object({
    alcance: z.enum(['pacs_estudio', 'adjunto', 'pdf_atencion']),
    recursoId: z.string().min(8).max(800).optional(),
    horas: z.coerce.number().int().min(1).max(168).optional(),
    maxUsos: z.coerce.number().int().min(1).max(50).nullable().optional()
  })
};
