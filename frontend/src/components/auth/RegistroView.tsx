"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, IdCard, MailCheck, Sparkles } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import clsx from "clsx";
import { AuthShell } from "./AuthShell";
import { Stepper } from "./Stepper";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Alert } from "@/components/ui/Alert";
import { OtpInput } from "@/components/ui/OtpInput";
import { api, ApiError, mensajeError } from "@/lib/api";
import { borrarPendiente, guardarPendiente, leerPendiente } from "@/lib/session";
import { fechaLarga, formatearDni } from "@/lib/format";
import { ERROR_TELEFONO, telefonoArValido } from "@/lib/telefono";
import type { Cuenta } from "@/lib/types";

const PASOS = ["Identidad", "Tus datos", "Email"];

const SEXO: Record<string, string> = { F: "Femenino", M: "Masculino", X: "X" };

type PersonaRenaper = {
  dni: string;
  nombreCompleto: string;
  sexo: "F" | "M" | "X";
  fechaNacimiento: string | null;
  identidadToken: string;
};

function fuerza(pw: string) {
  let s = 0;
  if (pw.length >= 10) s++;
  if (pw.length >= 14) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return s;
}

const slide = {
  initial: { opacity: 0, x: 24 },
  animate: { opacity: 1, x: 0, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] as const } },
  exit: { opacity: 0, x: -24, transition: { duration: 0.2 } },
};

export function RegistroView() {
  const router = useRouter();
  const [paso, setPaso] = useState(0);
  const [dni, setDni] = useState("");
  const [opciones, setOpciones] = useState<PersonaRenaper[]>([]);
  const [persona, setPersona] = useState<PersonaRenaper | null>(null);
  const [identidadToken, setIdentidadToken] = useState("");
  const [form, setForm] = useState({ email: "", telefono: "", password: "" });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [codigoDemo, setCodigoDemo] = useState<string | undefined>();
  const [emailMostrado, setEmailMostrado] = useState("");
  const [espera, setEspera] = useState(0);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const p = leerPendiente();
      if (!p) return;
      setDni(p.dni);
      setEmailMostrado(p.emailEnmascarado || "");
      setCodigoDemo(p.codigoDemo);
      setPaso(2);
      setEspera(60);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (espera <= 0) return;
    const t = setTimeout(() => setEspera((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [espera]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function volverAEscribirDni() {
    setOpciones([]);
    setPersona(null);
    setIdentidadToken("");
    setDni("");
    setError(null);
    setErrores({});
  }

  function elegirPersona(elegida: PersonaRenaper) {
    setPersona(elegida);
    setIdentidadToken(elegida.identidadToken);
    setError(null);
  }

  async function validarIdentidad(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const limpio = dni.replace(/\D/g, "");
    if (!/^\d{7,9}$/.test(limpio)) {
      setErrores({ dni: "Ingresá tu DNI (7 a 9 dígitos)" });
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      const r = await api<{ personas: PersonaRenaper[]; persona?: PersonaRenaper; identidadToken?: string }>("/auth/registro/identidad", {
        method: "POST",
        body: { dni: limpio },
      });
      const personas = r.personas?.length ? r.personas : r.persona && r.identidadToken ? [{ ...r.persona, identidadToken: r.identidadToken }] : [];
      if (!personas.length) throw new ApiError(422, "RENAPER_NO_ENCONTRADO", "RENAPER no encontró una persona con ese DNI.");
      setDni(limpio);
      setOpciones(personas);
      if (personas.length === 1) elegirPersona(personas[0]);
      else {
        setPersona(null);
        setIdentidadToken("");
      }
    } catch (err) {
      if (err instanceof ApiError && err.campos) setErrores(err.campos);
      else setError(mensajeError(err));
    } finally {
      setEnviando(false);
    }
  }

  async function enviarDatos(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const faltan: Record<string, string> = {};
    if (!identidadToken || !persona) faltan.email = "Volvé a validar tu DNI";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) faltan.email = "Ingresá un email válido";
    if (!telefonoArValido(form.telefono)) faltan.telefono = form.telefono.trim() ? ERROR_TELEFONO : "Ingresá tu teléfono";
    if (form.password.length < 10) faltan.password = "La contraseña debe tener al menos 10 caracteres";
    setErrores(faltan);
    if (Object.keys(faltan).length) return;
    setEnviando(true);
    try {
      const r = await api<{ codigoDemo?: string }>("/auth/registro", {
        method: "POST",
        body: { identidadToken, email: form.email, telefono: form.telefono, password: form.password },
      });
      guardarPendiente({ dni: persona!.dni, emailEnmascarado: form.email, codigoDemo: r.codigoDemo });
      setCodigoDemo(r.codigoDemo);
      setEmailMostrado(form.email);
      setEspera(60);
      setPaso(2);
    } catch (err) {
      if (err instanceof ApiError && err.code === "IDENTIDAD_VENCIDA") {
        volverAEscribirDni();
        setPaso(0);
        setError(mensajeError(err));
      } else if (err instanceof ApiError && err.campos) setErrores(err.campos);
      else setError(mensajeError(err));
    } finally {
      setEnviando(false);
    }
  }

  async function verificarCodigo(e?: FormEvent) {
    e?.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      const r = await api<{ cuenta: Cuenta }>("/auth/email/verificar", { method: "POST", body: { dni, codigo } });
      borrarPendiente();
      router.push(r.cuenta?.identidadVerificada ? "/inicio" : "/identidad");
    } catch (err) {
      setError(mensajeError(err));
      setCodigo("");
    } finally {
      setEnviando(false);
    }
  }

  async function reenviar() {
    setError(null);
    try {
      const r = await api<{ codigoDemo?: string }>("/auth/email/enviar-codigo", { method: "POST", body: { dni } });
      setCodigoDemo(r.codigoDemo);
      setEspera(60);
    } catch (err) {
      setError(mensajeError(err));
    }
  }

  const f = fuerza(form.password);

  return (
    <AuthShell>
      <div className="mb-8">
        <Link href="/" className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-ink">
          <ArrowLeft className="size-4" /> Volver
        </Link>
        <Stepper pasos={PASOS} actual={paso} />
      </div>

      <AnimatePresence mode="wait">
        {paso === 0 && !persona && opciones.length === 0 && (
          <motion.form key="identidad" {...slide} onSubmit={validarIdentidad} className="space-y-4" noValidate>
            <div className="mb-6">
              <h1 className="text-[28px] font-semibold tracking-tight">Validá tu identidad</h1>
              <p className="mt-1.5 text-slate-500">Ingresá tu DNI. Consultamos RENAPER para confirmar quién sos.</p>
            </div>
            <Field
              label="DNI"
              inputMode="numeric"
              placeholder="Sin puntos"
              value={dni}
              onChange={(e) => setDni(e.target.value)}
              error={errores.dni}
              autoComplete="username"
              autoFocus
            />
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" size="lg" className="w-full" loading={enviando}>
              {enviando ? "Consultando RENAPER…" : "Continuar"}
            </Button>
            <p className="pt-2 text-center text-sm text-slate-500">
              ¿Ya tenés cuenta?{" "}
              <Link href="/" className="font-semibold text-brand-600">
                Ingresá
              </Link>
            </p>
          </motion.form>
        )}

        {paso === 0 && !persona && opciones.length > 1 && (
          <motion.div key="elegir" {...slide} className="space-y-4">
            <div className="mb-2">
              <h1 className="text-[28px] font-semibold tracking-tight">Elegí quién sos</h1>
              <p className="mt-1.5 text-slate-500">
                El DNI {formatearDni(dni)} corresponde a {opciones.length} personas en RENAPER. Elegí la correcta para cargar tus datos.
              </p>
            </div>
            <div className="space-y-2.5">
              {opciones.map((opcion) => (
                <button
                  key={`${opcion.sexo}-${opcion.nombreCompleto}-${opcion.fechaNacimiento || ""}`}
                  type="button"
                  onClick={() => elegirPersona(opcion)}
                  className="flex w-full items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-brand-500 hover:bg-brand-50/40"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                    <IdCard className="size-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-base font-semibold text-ink">{opcion.nombreCompleto}</span>
                    <span className="mt-1 block text-sm text-slate-500">
                      {SEXO[opcion.sexo] || opcion.sexo}
                      {opcion.fechaNacimiento ? ` · Nac. ${fechaLarga(opcion.fechaNacimiento)}` : ""}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="button" size="lg" variant="secondary" className="w-full" onClick={volverAEscribirDni}>
              No soy ninguna, volver a escribir el DNI
            </Button>
          </motion.div>
        )}

        {paso === 0 && persona && (
          <motion.div key="persona" {...slide} className="space-y-4">
            <div className="mb-2">
              <h1 className="text-[28px] font-semibold tracking-tight">¿Sos vos?</h1>
              <p className="mt-1.5 text-slate-500">Encontramos esta persona en RENAPER con el DNI {formatearDni(persona.dni)}.</p>
            </div>
            <div className="rounded-2xl border-2 border-brand-500 bg-brand-50/40 p-4">
              <div className="flex items-start gap-3">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 shadow-soft">
                  <IdCard className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-base font-semibold text-ink">{persona.nombreCompleto}</p>
                  <p className="mt-1 text-sm text-slate-500">DNI {formatearDni(persona.dni)}</p>
                  <p className="text-sm text-slate-500">
                    {SEXO[persona.sexo] || persona.sexo}
                    {persona.fechaNacimiento ? ` · Nac. ${fechaLarga(persona.fechaNacimiento)}` : ""}
                  </p>
                </div>
              </div>
            </div>
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="button" size="lg" className="w-full" onClick={() => setPaso(1)}>
              Sí, soy yo
            </Button>
            {opciones.length > 1 ? (
              <Button
                type="button"
                size="lg"
                variant="secondary"
                className="w-full"
                onClick={() => {
                  setPersona(null);
                  setIdentidadToken("");
                }}
              >
                Elegir otra persona
              </Button>
            ) : (
              <Button type="button" size="lg" variant="secondary" className="w-full" onClick={volverAEscribirDni}>
                No, volver a escribir el DNI
              </Button>
            )}
          </motion.div>
        )}

        {paso === 1 && persona && (
          <motion.form key="datos" {...slide} onSubmit={enviarDatos} className="space-y-4" noValidate>
            <div className="mb-2">
              <h1 className="text-[28px] font-semibold tracking-tight">Creá tu cuenta</h1>
              <p className="mt-1.5 text-slate-500">El nombre ya lo tomamos de RENAPER. Completá cómo te contactamos y tu contraseña.</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-sm font-semibold text-ink">{persona.nombreCompleto}</p>
              <p className="text-xs text-slate-500">DNI {formatearDni(persona.dni)}</p>
            </div>
            <Field label="Email" type="email" value={form.email} onChange={set("email")} error={errores.email} autoComplete="email" autoFocus />
            <Field label="Teléfono" type="tel" inputMode="tel" placeholder="Ej.: 379 4123456" value={form.telefono} onChange={set("telefono")} error={errores.telefono} autoComplete="tel" />
            <div>
              <Field
                label="Contraseña"
                type="password"
                value={form.password}
                onChange={set("password")}
                error={errores.password}
                autoComplete="new-password"
                hint="Mínimo 10 caracteres."
              />
              {form.password && (
                <div className="mt-2 flex gap-1.5" aria-hidden>
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={clsx(
                        "h-1 flex-1 rounded-full transition-colors",
                        i < f ? (f <= 1 ? "bg-amber-400" : f === 2 ? "bg-brand-400" : "bg-emerald-500") : "bg-slate-100"
                      )}
                    />
                  ))}
                </div>
              )}
            </div>
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" size="lg" className="w-full" loading={enviando}>
              Continuar
            </Button>
            <button type="button" onClick={() => setPaso(0)} className="w-full text-center text-sm font-semibold text-brand-600">
              Volver a la identidad
            </button>
          </motion.form>
        )}

        {paso === 2 && (
          <motion.form key="codigo" {...slide} onSubmit={verificarCodigo} className="space-y-6">
            <div>
              <span className="mb-5 flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
                <MailCheck className="size-7" />
              </span>
              <h1 className="text-[28px] font-semibold tracking-tight">Revisá tu email</h1>
              <p className="mt-1.5 text-slate-500">
                Te enviamos un código de 6 dígitos{emailMostrado ? <> a <b className="font-semibold text-ink">{emailMostrado}</b></> : null}. Vence en 10
                minutos.
              </p>
            </div>
            {codigoDemo && (
              <div className="flex items-center gap-2 rounded-2xl border border-dashed border-brand-200 bg-brand-50/50 px-4 py-3 text-sm text-brand-800">
                <Sparkles className="size-4 text-brand-500" /> Modo demo: tu código es <b className="font-mono tracking-widest">{codigoDemo}</b>
              </div>
            )}
            <OtpInput value={codigo} onChange={setCodigo} error={Boolean(error)} autoFocus />
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" size="lg" className="w-full" loading={enviando} disabled={codigo.length !== 6}>
              Verificar email
            </Button>
            <p className="text-center text-sm text-slate-500">
              ¿No te llegó?{" "}
              {espera > 0 ? (
                <span className="tabular-nums">Podés pedir otro en {espera} s</span>
              ) : (
                <button type="button" onClick={reenviar} className="font-semibold text-brand-600">
                  Reenviar código
                </button>
              )}
            </p>
          </motion.form>
        )}
      </AnimatePresence>
    </AuthShell>
  );
}
