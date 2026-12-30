# MiSalud · portal del paciente de iMedic

Portal donde el paciente ve, con su DNI, la información clínica que publican las clínicas que usan iMedic SaaS:
atenciones, historia clínica de ingreso, diagnósticos y epicrisis. Es **solo lectura** y no reemplaza a iMedic.

```
frontend/   Next.js 16 + TypeScript + Tailwind 4 + motion  → Vercel
backend/    Node + Express + mssql (BFF)                   → Railway, con su propia base SQL Server
```

El navegador habla solo con el frontend: Next reenvía `/api/*` al backend, así las cookies de sesión son
first-party (`SameSite=Strict`). El backend lee cada clínica directo de su SQL Server, con un login de solo
lectura, y nunca escribe directo en las bases de iMedic. El único dato que envía es el email verificado, a través
de una API de iMedic.

## Correr todo en modo mock (sin acceso a las clínicas)

Requiere Node 20 o más nuevo.

```bash
# Terminal 1: backend en http://localhost:5010 (todo en memoria; RENAPER, clínicas y emails simulados)
cd backend && npm install && npm run mock

# Terminal 2: frontend en http://localhost:3000
cd frontend && npm install && npm run dev
```

- **Cuenta demo:** DNI `30123456`, contraseña `MiSalud2026!`. Tiene fichas en Güemes (dos fichas duplicadas)
  y en Sarmiento, más un homónimo descartado.
- **Soporte local:** `SUPPORT_ACCESS_KEY=clave-de-soporte-para-tests-ok npm run mock` y abrí `/soporte`.
- **Registro:** cualquier DNI que no termine en 0 (los que terminan en 0 simulan "RENAPER no lo encontró").
  El DNI `6350529` devuelve dos personas para elegir. El primer paso muestra la persona de RENAPER para confirmarla.
  El código de verificación aparece en pantalla y en la consola del backend. Al verificar el email, el mock crea
  fichas de ejemplo en ambas clínicas.
- **Clínica caída:** `MOCK_CLINICA_CAIDA=101 npm run mock` muestra el aviso de clínica no disponible.
- Tests del backend: `cd backend && npm test`.

## Qué hace el MVP

1. **Registro:** primero solo el DNI. Se consulta RENAPER y, si ese número corresponde a más de una persona,
   el paciente elige la suya (o vuelve a escribir el DNI). Después se piden email, teléfono y contraseña;
   el nombre, el sexo y la fecha de nacimiento salen de la persona elegida. Se verifica el email con un código de 6 dígitos.
2. **Identidad:** las cuentas nuevas quedan validadas en el registro. Las cuentas que todavía no validaron
   siguen pudiendo hacerlo contra RENAPER **solo con el número de DNI** (a través del endpoint de iMedic SaaS).
   La validación con foto del DNI ya tiene lugar en la API (`metodo: "renaper_foto"`) y responde 501 por ahora.
3. **Vínculos:** busca el DNI en cada clínica habilitada y confirma la ficha si coinciden DNI y nombre, sin importar
   el orden de nombre y apellido ni diferencias en la fecha de nacimiento o el sexo. Si el nombre no alcanza, se
   confirma cuando coinciden DNI, sexo y fecha de nacimiento. Los homónimos y los casos dudosos no muestran datos.
4. **Portal:** inicio, atenciones de todas las clínicas con filtros, detalle con resumen, historia de ingreso,
   diagnóstico y epicrisis, estudios y adjuntos, clínicas vinculadas y perfil.
5. **Adjuntos:** lista `imPedidosEstudiosAdjuntos` de cada atención y los abre/descarga a través del backend
   (proxy al file server de la clínica). El navegador nunca ve rutas, URLs del túnel ni ids de la clínica; cada
   apertura vuelve a validar que el adjunto sea de una visita de una ficha confirmada de la cuenta.

## Seguridad

Parte de la base de auth y del motor de emails de IOSCOR, sin sus fallas:

- Sesión con cookie httpOnly de acceso (JWT de 10 min) y refresh rotativo guardado como hash en la base;
  inactividad de 30 min, máximo 12 h, revocación en cada pedido.
- CSRF de doble cookie con header `x-csrf-token` y control de `Origin`.
- Contraseñas con argon2id; códigos con HMAC + pepper, 10 min y 5 intentos; respuestas uniformes (no revelan si un
  DNI o email existe) y rate limit por IP y por DNI.
- Los ids que ve el navegador son opacos (AES-256-GCM) y atados a la cuenta: no se puede pedir la atención de otro.
- Auditoría de cada lectura de datos clínicos.
- `MOCK_MODE` está prohibido con `NODE_ENV=production`.

### Integración con iMedic SaaS ([iMedicSaaSBack#3](https://github.com/isource2025/iMedicSaaSBack/pull/3))

- **Clínicas (SQL Server):** login `misalud_portal_ro` (script S4), contraseña distinta por clínica en
  `CLINICA_<ID>_DB_PASSWORD`. Las tablas que el rol no puede leer se detectan con `HAS_PERMS_BY_NAME` y se omiten
  (por ejemplo, nombres de profesionales de `imPersonal`/`imPassword`).
- **Catálogo (MySQL de plataforma):** vista `vw_MiSaludEmpresas` con el usuario `misalud_catalogo_ro` (script S5),
  nunca la tabla `Empresas`. Aporta nombre, servidor/base SQL, `FileServerUrl` y `PacsUrl`. Qué clínica se publica
  lo decide `EmpresasPortal` del portal.
- **File server / PACS:** pedidos firmados con `x-imedic-sig`, mismo esquema y mismas claves que iMedic
  (`backend/src/lib/signedFileToken.js` es copia textual del de iMedic; no se edita acá). Mientras una clínica no
  tenga clave, el pedido sale sin firma (los file servers PowerShell instalados hoy no validan nada);
  `FILE_SERVER_EXIGIR_FIRMA=true` lo prohíbe. Las URLs de los túneles están en `EmpresasPortal.FileServerUrl`.
- **Verificación en producción:** dentro del contenedor del backend, `node scripts/verificar-adjuntos.js`
  (grants del login de solo lectura, estado del file server, descarga de muestra y recorrido completo con las
  cuentas vinculadas). Imprime solo conteos y estados.
- **Email en las fichas:** el email verificado de cada cuenta con identidad validada se carga en `imPacientes.Mail`
  de sus fichas en **todas** las empresas de iMedic, y reemplaza el que hubiera. Usa la misma regla que los vínculos
  y no habilita datos clínicos. Cada ficha se actualiza una vez por email; cada 24 h se buscan fichas nuevas y los
  fallos se reintentan. Se activa con la misma clave en `IMEDIC_API_KEY` (MiSalud) y `MISALUD_API_KEY` (iMedic).
- **Fotos:** las URLs firmadas de iMedic vencen en 2–3 h; el portal no las guarda en ningún lado.

## Variables y migraciones

- `backend/.env.example` documenta todas las variables (base del portal, clínicas, catálogo, firma, RENAPER,
  email, sesión).
- `frontend/.env.example`: `BACKEND_URL`.
- Migraciones en `backend/db/migrations/*.sql` (separadas por `GO`). `npm run migrate` aplica las pendientes y las
  registra en `SchemaMigraciones`.

## Despliegue

**Backend en Railway**

1. Servicio desde este repo con *root directory* `backend/` (usa `backend/railway.json`: Railpack, `npm run migrate`
   antes de cada deploy, healthcheck en `/api/health`).
2. Base del portal: SQL Server propio (servicio de Railway con la imagen `mcr.microsoft.com/mssql/server` o un SQL
   gestionado). Cargar `PORTAL_DB_*`.
3. Secretos: `SESSION_JWT_SECRET`, `CODE_PEPPER`, `OPAQUE_ID_KEY` (ver `.env.example`).
4. `FRONTEND_URL` con la URL de Vercel, `NODE_ENV=production`, `TRUST_PROXY=2` (Vercel + proxy de Railway).
5. Clínicas, catálogo, RENAPER, email y claves de firma según `.env.example`.

**Frontend en Vercel**

Proyecto con *root directory* `frontend/` y `BACKEND_URL` apuntando al servicio de Railway.

## Acceso de soporte y gestión de cuentas

En `/soporte`, con la clave de soporte podés **gestionar cuentas** (no solo mirarlas):

1. Cargá `SUPPORT_ACCESS_KEY` en el backend (mínimo 24 caracteres). Sin esa variable, el acceso de soporte queda apagado.
2. Abrí `/soporte`, ingresá la clave y buscá por **DNI o email**. Si el DNI está repetido, elegís cuál cuenta gestionar.
3. Desde ahí podés corregir DNI/email/teléfono, **cargar RENAPER** (rellena nombre, sexo y fecha de nacimiento; no toca email ni teléfono y vuelve a buscar al paciente en las clínicas), marcar verificaciones y **definir una contraseña nueva**.
4. El campo **Tu nombre** es opcional (si queda vacío se registra `Soporte`). También podés generar un link de un solo uso (`/soporte/entrar/<token>`) para entrar a ver lo mismo que el paciente. Vale 15 minutos por defecto (entre 5 y 60).
5. Esa sesión de soporte no puede cambiar la contraseña, el teléfono ni la identidad, no vuelve a buscar vínculos y no crea ni revoca links compartidos. Dura 30 minutos y vence a los 15 sin actividad.
6. Cada consulta, cambio, generación, canje y lectura clínica de esa sesión queda en la auditoría.

**Login:** sigue siendo con DNI. Si hay más de una cuenta con el mismo DNI, el portal pide elegir quién es. **Recuperar contraseña** acepta DNI o email.

Desde una terminal, contra el backend:

```bash
SUPPORT_ACCESS_KEY=... node backend/scripts/generar-acceso-soporte.js --url http://localhost:5010 --dni 30123456 --motivo "Paciente no ve la epicrisis" --por "Ana Soporte"
```

`--consultar` muestra el estado de la cuenta sin generar el link.

## Pendiente

- El script S4 de iMedic deja `imHCI` en Fase 2, pero el MVP muestra la historia clínica de ingreso. Hasta que
  `imHCI` pase a la lista del MVP, esa pestaña queda vacía con el login de solo lectura.
- Imágenes PACS en Fase 2, usando `backend/src/clinicas/clinicaHttp.js`.
- Panel de administración de clínicas (lo maneja el super admin de iMedic).
- Rate limit compartido (Redis) si el backend corre con más de una instancia.
- Las migraciones y consultas SQL no se probaron contra un SQL Server real.
