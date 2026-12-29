const path = require('path');
const { z } = require('zod');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const bool = (def) =>
  z
    .string()
    .optional()
    .transform((v) => (v == null || v === '' ? def : /^(1|true|yes|si)$/i.test(v)));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(5010),
  MOCK_MODE: bool(false),
  FRONTEND_URL: z.string().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().optional(),
  TRUST_PROXY: z.coerce.number().int().default(1),

  SESSION_JWT_SECRET: z.string().optional(),
  OPAQUE_ID_KEY: z.string().optional(),
  CODE_PEPPER: z.string().optional(),
  ACCESS_TOKEN_MIN: z.coerce.number().int().default(10),
  SESSION_IDLE_MIN: z.coerce.number().int().default(30),
  SESSION_MAX_HOURS: z.coerce.number().int().default(12),

  PORTAL_DB_SERVER: z.string().optional(),
  PORTAL_DB_PORT: z.coerce.number().int().default(1433),
  PORTAL_DB_NAME: z.string().default('MiSaludPortal'),
  PORTAL_DB_USER: z.string().optional(),
  PORTAL_DB_PASSWORD: z.string().optional(),
  PORTAL_DB_ENCRYPT: bool(true),
  PORTAL_DB_TRUST_CERT: bool(false),

  EMPRESAS_SOURCE: z.enum(['portal', 'imedic']).default('portal'),
  CATALOGO_DB_HOST: z.string().optional(),
  CATALOGO_DB_PORT: z.coerce.number().int().default(3306),
  CATALOGO_DB_NAME: z.string().optional(),
  CATALOGO_DB_USER: z.string().default('misalud_catalogo_ro'),
  CATALOGO_DB_PASSWORD: z.string().optional(),
  CATALOGO_DB_SSL: bool(false),
  CLINICA_DB_USER_DEFAULT: z.string().default('misalud_portal_ro'),
  CLINICA_TIMEOUT_MS: z.coerce.number().int().default(8000),
  CLINICA_CACHE_SEG: z.coerce.number().int().default(180),
  VINCULOS_REBUSQUEDA_HORAS: z.coerce.number().int().default(24),

  RENAPER_MODE: z.enum(['mock', 'imedic-proxy']).default('imedic-proxy'),
  RENAPER_PROXY_BASE_URL: z.string().optional(),
  RENAPER_PROXY_API_KEY: z.string().optional(),
  RENAPER_PROXY_EMPRESA_ID: z.string().optional(),
  RENAPER_TIMEOUT_MS: z.coerce.number().int().default(20000),

  // Carga del email verificado en las fichas de todas las empresas de iMedic. Sin clave queda apagada.
  IMEDIC_API_KEY: z.string().optional(),
  IMEDIC_API_URL: z.string().optional(),
  IMEDIC_TIMEOUT_MS: z.coerce.number().int().default(120000),
  IMEDIC_REVISAR_HORAS: z.coerce.number().int().min(1).default(24),

  MAIL_DISPLAY_NAME: z.string().default('MiSalud'),
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  EMAIL_TRANSPORT: z.enum(['auto', 'console']).default('auto'),

  MOCK_CLINICA_CAIDA: z.string().optional(),

  // Clave para generar links de soporte. Si está vacía, el acceso de soporte queda apagado.
  SUPPORT_ACCESS_KEY: z.string().optional(),
  SOPORTE_LINK_MIN: z.coerce.number().int().default(15),
  SOPORTE_SESION_MIN: z.coerce.number().int().default(30),
  SOPORTE_IDLE_MIN: z.coerce.number().int().default(15)
});

function loadConfig(env = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida: ${detail}`);
  }
  const c = parsed.data;

  if (c.MOCK_MODE && c.NODE_ENV === 'production') {
    throw new Error('MOCK_MODE no puede usarse con NODE_ENV=production');
  }

  if (c.SUPPORT_ACCESS_KEY && c.SUPPORT_ACCESS_KEY.length < 24) {
    throw new Error('SUPPORT_ACCESS_KEY debe tener al menos 24 caracteres');
  }

  if (c.IMEDIC_API_KEY && c.IMEDIC_API_KEY.length < 32) {
    throw new Error('IMEDIC_API_KEY debe tener al menos 32 caracteres');
  }
  // Por defecto, el mismo backend de iMedic que se usa para RENAPER.
  const imedicApiUrl = (
    c.IMEDIC_API_URL || String(c.RENAPER_PROXY_BASE_URL || '').replace(/\/integrations\/bot\/?$/, '/integrations/misalud')
  ).replace(/\/$/, '');
  if (c.IMEDIC_API_KEY && !c.MOCK_MODE && !/\/integrations\/misalud$/.test(imedicApiUrl)) {
    throw new Error('IMEDIC_API_KEY requiere IMEDIC_API_URL (https://<iMedic>/api/integrations/misalud)');
  }

  const devSecret = (name) => {
    if (c[name]) return c[name];
    if (c.NODE_ENV === 'production') throw new Error(`Falta ${name}`);
    return `dev-only-${name}-cambiar`;
  };

  if (!c.MOCK_MODE) {
    const faltantes = ['PORTAL_DB_SERVER', 'PORTAL_DB_USER', 'PORTAL_DB_PASSWORD'].filter((k) => !c[k]);
    if (faltantes.length) {
      throw new Error(`Faltan variables de la base del portal: ${faltantes.join(', ')} (o usá MOCK_MODE=true)`);
    }
    if (c.EMPRESAS_SOURCE === 'imedic') {
      const faltan = ['CATALOGO_DB_HOST', 'CATALOGO_DB_NAME', 'CATALOGO_DB_PASSWORD'].filter((k) => !c[k]);
      if (faltan.length) throw new Error(`EMPRESAS_SOURCE=imedic requiere ${faltan.join(', ')}`);
    }
  }

  const corsOrigins = (c.CORS_ORIGINS || c.FRONTEND_URL)
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);

  return {
    ...c,
    isProd: c.NODE_ENV === 'production',
    corsOrigins,
    imedicApiUrl,
    renaperMode: c.MOCK_MODE ? 'mock' : c.RENAPER_MODE,
    emailTransport: c.MOCK_MODE ? 'console' : c.EMAIL_TRANSPORT,
    secrets: {
      sessionJwt: devSecret('SESSION_JWT_SECRET'),
      opaqueId: devSecret('OPAQUE_ID_KEY'),
      codePepper: devSecret('CODE_PEPPER')
    }
  };
}

const config = loadConfig();

module.exports = { config, loadConfig };
