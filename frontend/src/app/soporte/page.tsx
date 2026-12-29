"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Logo } from "@/components/ui/Logo";

type CuentaSoporte = {
  id: number;
  dni: string;
  nombreCompleto: string;
  sexo: string;
  email: string;
  telefono: string | null;
  fechaNacimiento: string | null;
  estado: string;
  emailVerificado: boolean;
  identidadVerificada: boolean;
  metodoIdentidad: string | null;
  tieneTelefono: boolean;
};

type Acceso = {
  url: string;
  expiraEn: string;
  minutos: number;
  cuenta: CuentaSoporte;
};

async function pedir(path: string, clave: string, init?: RequestInit) {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "x-soporte-key": clave,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const campo = Object.values(data?.error?.campos || {})[0];
    throw new Error((typeof campo === "string" && campo) || data?.error?.message || "No pudimos completar la operación.");
  }
  return data;
}

export default function SoportePage() {
  const [clave, setClave] = useState("");
  const [dni, setDni] = useState("");
  const [emailBusqueda, setEmailBusqueda] = useState("");
  const [motivo, setMotivo] = useState("");
  const [operador, setOperador] = useState("");
  const [minutos, setMinutos] = useState(15);
  const [cuentas, setCuentas] = useState<CuentaSoporte[]>([]);
  const [cuenta, setCuenta] = useState<CuentaSoporte | null>(null);
  const [acceso, setAcceso] = useState<Acceso | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [errorLink, setErrorLink] = useState<string | null>(null);
  // El nombre es opcional; "Soporte" queda registrado en la auditoría si no se completa.
  const operadorAudit = operador.trim().length >= 2 ? operador.trim() : "Soporte";

  const [editDni, setEditDni] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editNombre, setEditNombre] = useState("");
  const [editSexo, setEditSexo] = useState("F");
  const [editTelefono, setEditTelefono] = useState("");
  const [editEstado, setEditEstado] = useState("activa");
  const [editFecha, setEditFecha] = useState("");
  const [editEmailVerificado, setEditEmailVerificado] = useState(false);
  const [editIdentidad, setEditIdentidad] = useState(false);
  const [nuevaPassword, setNuevaPassword] = useState("");

  function cargarFormulario(c: CuentaSoporte) {
    setCuenta(c);
    setEditDni(c.dni);
    setEditEmail(c.email);
    setEditNombre(c.nombreCompleto);
    setEditSexo(c.sexo || "F");
    setEditTelefono(c.telefono || "");
    setEditEstado(c.estado);
    setEditFecha(c.fechaNacimiento || "");
    setEditEmailVerificado(c.emailVerificado);
    setEditIdentidad(c.identidadVerificada);
    setNuevaPassword("");
    setAcceso(null);
    setErrorLink(null);
    setOk(null);
  }

  async function buscar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    setAcceso(null);
    setOcupado("buscar");
    try {
      const qs = new URLSearchParams();
      if (dni.trim()) qs.set("dni", dni.trim());
      if (emailBusqueda.trim()) qs.set("email", emailBusqueda.trim());
      const r = await pedir(`/soporte/cuentas?${qs}`, clave);
      const lista = (r.cuentas || (r.cuenta ? [r.cuenta] : [])) as CuentaSoporte[];
      setCuentas(lista);
      if (lista.length === 1) cargarFormulario(lista[0]);
      else {
        setCuenta(null);
        if (!lista.length) setError("No hay una cuenta con esos datos.");
      }
    } catch (err) {
      setCuentas([]);
      setCuenta(null);
      setError(err instanceof Error ? err.message : "No pudimos buscar la cuenta.");
    } finally {
      setOcupado(null);
    }
  }

  async function guardarCambios() {
    if (!cuenta) return;
    setError(null);
    setOk(null);
    setOcupado("guardar");
    try {
      const r = (await pedir(`/soporte/cuentas/${cuenta.id}`, clave, {
        method: "PATCH",
        body: JSON.stringify({
          dni: editDni,
          email: editEmail,
          nombreCompleto: editNombre,
          sexo: editSexo,
          telefono: editTelefono,
          estado: editEstado,
          fechaNacimiento: editFecha || null,
          emailVerificado: editEmailVerificado,
          identidadVerificada: editIdentidad,
          operador: operadorAudit,
        }),
      })) as { cuenta: CuentaSoporte };
      cargarFormulario(r.cuenta);
      setCuentas((prev) => prev.map((c) => (c.id === r.cuenta.id ? r.cuenta : c)));
      setOk("Cuenta actualizada. El email queda disponible para recuperar la contraseña.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos guardar los cambios.");
    } finally {
      setOcupado(null);
    }
  }

  async function cargarRenaper() {
    if (!cuenta) return;
    setError(null);
    setOk(null);
    setOcupado("renaper");
    try {
      const r = (await pedir(`/soporte/cuentas/${cuenta.id}/renaper`, clave, {
        method: "POST",
        body: JSON.stringify({ dni: editDni || cuenta.dni, operador: operadorAudit }),
      })) as {
        cuenta: CuentaSoporte;
        persona: { dni: string; nombreCompleto: string; sexo: string | null; fechaNacimiento: string | null };
        clinicas?: { nombre: string; disponible: boolean; confirmado?: number }[];
      };
      // RENAPER solo actualiza identidad: nombre, sexo y fecha. Email y teléfono no se tocan.
      cargarFormulario(r.cuenta);
      setCuentas((prev) => prev.map((c) => (c.id === r.cuenta.id ? r.cuenta : c)));
      const confirmados = (r.clinicas || []).reduce((n, c) => n + (c.confirmado || 0), 0);
      setOk(
        confirmados
          ? `RENAPER aplicado. Nombre, sexo y fecha actualizados; se rebuscaron pacientes (${confirmados} ficha${confirmados === 1 ? "" : "s"} confirmada${confirmados === 1 ? "" : "s"}). Email y teléfono sin cambios.`
          : "RENAPER aplicado. Nombre, sexo y fecha actualizados; se rebuscaron pacientes en las clínicas. Email y teléfono sin cambios."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos consultar RENAPER.");
    } finally {
      setOcupado(null);
    }
  }

  async function guardarPassword() {
    if (!cuenta) return;
    setError(null);
    setOk(null);
    setOcupado("password");
    try {
      await pedir(`/soporte/cuentas/${cuenta.id}/password`, clave, {
        method: "POST",
        body: JSON.stringify({ password: nuevaPassword, operador: operadorAudit }),
      });
      setNuevaPassword("");
      setOk("Contraseña actualizada. Se cerraron las sesiones de esa cuenta.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos cambiar la contraseña.");
    } finally {
      setOcupado(null);
    }
  }

  async function generar() {
    if (!cuenta) return;
    setError(null);
    setErrorLink(null);
    setOk(null);
    setAcceso(null);
    if (!Number.isInteger(minutos) || minutos < 5 || minutos > 60) {
      setErrorLink("La validez del link debe estar entre 5 y 60 minutos.");
      return;
    }
    setOcupado("crear");
    try {
      const r = (await pedir("/soporte/accesos", clave, {
        method: "POST",
        body: JSON.stringify({ idCuenta: cuenta.id, motivo: motivo.trim(), operador: operadorAudit, minutos }),
      })) as Acceso;
      setCuenta(r.cuenta);
      setAcceso(r);
    } catch (err) {
      setErrorLink(err instanceof Error ? err.message : "No pudimos generar el link.");
    } finally {
      setOcupado(null);
    }
  }

  async function copiar() {
    if (!acceso) return;
    try {
      await navigator.clipboard.writeText(acceso.url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setError("No pudimos copiar el link. Seleccionalo manualmente.");
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 py-10">
      <Logo />
      <h1 className="mt-8 text-[32px] font-semibold tracking-tight">Gestión de cuentas</h1>
      <p className="mt-2 text-slate-500">
        Buscá una cuenta por DNI o email, corregí el email de ingreso, la contraseña o el estado, y generá un link de
        soporte si necesitás ver lo mismo que el paciente.
      </p>

      <form onSubmit={buscar} className="mt-8 space-y-4 rounded-3xl border border-slate-100 bg-white p-6 shadow-soft">
        <Field label="Clave de soporte" type="password" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="DNI" inputMode="numeric" value={dni} onChange={(e) => setDni(e.target.value)} placeholder="Ej. 12687355" />
          <Field label="Email" type="email" value={emailBusqueda} onChange={(e) => setEmailBusqueda(e.target.value)} placeholder="Opcional" />
        </div>
        <Field label="Tu nombre (opcional)" maxLength={80} value={operador} onChange={(e) => setOperador(e.target.value)} placeholder="Quién opera" />
        {error && <Alert tone="error">{error}</Alert>}
        {ok && <Alert tone="success">{ok}</Alert>}
        <Button type="submit" variant="secondary" loading={ocupado === "buscar"} disabled={!clave || (!dni && !emailBusqueda)}>
          Buscar cuenta
        </Button>
      </form>

      {cuentas.length > 1 && (
        <section className="mt-6 space-y-3 rounded-3xl border border-amber-100 bg-amber-50/60 p-6">
          <h2 className="text-lg font-semibold tracking-tight">Hay {cuentas.length} cuentas con esos datos</h2>
          <p className="text-sm text-slate-600">Elegí cuál gestionar. Los DNI repetidos se resuelven así también en el login del paciente.</p>
          <ul className="space-y-2">
            {cuentas.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => cargarFormulario(c)}
                  className={`w-full rounded-2xl border px-4 py-3 text-left transition ${
                    cuenta?.id === c.id ? "border-brand-300 bg-white shadow-soft" : "border-transparent bg-white/70 hover:border-slate-200"
                  }`}
                >
                  <div className="font-medium">{c.nombreCompleto}</div>
                  <div className="mt-0.5 text-sm text-slate-500">
                    DNI {c.dni} · {c.email} · {c.estado}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {cuenta && (
        <section className="mt-6 space-y-5 rounded-3xl border border-slate-100 bg-white p-6 shadow-soft">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Cuenta #{cuenta.id}</h2>
            <p className="mt-1 text-sm text-slate-500">
              DNI {cuenta.dni} · email verificado: {cuenta.emailVerificado ? "sí" : "no"} · identidad:{" "}
              {cuenta.identidadVerificada ? "sí" : "no"}
            </p>
          </div>

          <div className="rounded-2xl border border-brand-100 bg-brand-50/40 p-4 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <Field
                label="DNI"
                inputMode="numeric"
                value={editDni}
                onChange={(e) => setEditDni(e.target.value.replace(/\D/g, ""))}
                className="flex-1"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={cargarRenaper}
                loading={ocupado === "renaper"}
                disabled={!clave || !editDni || editDni.length < 7}
              >
                Cargar RENAPER
              </Button>
            </div>
            <p className="text-sm text-slate-600">
              Consulta RENAPER con el DNI y completa nombre, sexo y fecha de nacimiento. No modifica email ni teléfono. También
              vuelve a buscar al paciente en las clínicas.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nombre completo" value={editNombre} onChange={(e) => setEditNombre(e.target.value)} />
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-slate-600">
              Sexo
              <select
                className="h-12 rounded-2xl border border-slate-200 bg-white px-4 text-[15px] text-ink outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
                value={editSexo}
                onChange={(e) => setEditSexo(e.target.value)}
              >
                <option value="F">F</option>
                <option value="M">M</option>
                <option value="X">X</option>
              </select>
            </label>
            <Field label="Fecha de nacimiento" type="date" value={editFecha} onChange={(e) => setEditFecha(e.target.value)} />
            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-slate-600">
              Estado
              <select
                className="h-12 rounded-2xl border border-slate-200 bg-white px-4 text-[15px] text-ink outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-100"
                value={editEstado}
                onChange={(e) => setEditEstado(e.target.value)}
              >
                <option value="activa">activa</option>
                <option value="bloqueada">bloqueada</option>
              </select>
            </label>
            <Field label="Email de ingreso" type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
            <Field label="Teléfono" value={editTelefono} onChange={(e) => setEditTelefono(e.target.value)} placeholder="+54 9 ..." />
          </div>

          <div className="flex flex-wrap gap-4 text-sm text-slate-700">
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={editEmailVerificado} onChange={(e) => setEditEmailVerificado(e.target.checked)} />
              Email verificado (necesario para recuperar contraseña)
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={editIdentidad} onChange={(e) => setEditIdentidad(e.target.checked)} />
              Identidad validada
            </label>
          </div>

          <Button type="button" onClick={guardarCambios} loading={ocupado === "guardar"} disabled={!clave}>
            Guardar cambios
          </Button>

          <div className="border-t border-slate-100 pt-5">
            <h3 className="font-semibold tracking-tight">Nueva contraseña</h3>
            <p className="mt-1 text-sm text-slate-500">Mínimo 10 caracteres. Cierra todas las sesiones de la cuenta.</p>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              <Field label="Contraseña" type="password" value={nuevaPassword} onChange={(e) => setNuevaPassword(e.target.value)} className="flex-1" />
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={guardarPassword}
                  loading={ocupado === "password"}
                  disabled={!clave || nuevaPassword.length < 10}
                >
                  Cambiar contraseña
                </Button>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5 space-y-3">
            <h3 className="font-semibold tracking-tight">Link de soporte</h3>
            <Field label="Motivo" maxLength={200} hint="Mínimo 8 caracteres." value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Qué hay que revisar" />
            <Field
              label="Minutos de validez del link"
              type="number"
              min={5}
              max={60}
              value={minutos}
              onChange={(e) => setMinutos(Number(e.target.value) || 15)}
            />
            {errorLink && <Alert tone="error">{errorLink}</Alert>}
            <Button
              type="button"
              onClick={generar}
              loading={ocupado === "crear"}
              disabled={!clave || motivo.trim().length < 8}
            >
              Generar link de acceso
            </Button>
          </div>
        </section>
      )}

      {acceso && (
        <section className="mt-6 space-y-3 rounded-3xl border border-brand-100 bg-brand-50 p-6">
          <h2 className="text-lg font-semibold tracking-tight">Link listo</h2>
          <p className="text-sm text-slate-600">
            Vale {acceso.minutos} minutos y se puede usar una sola vez. Vence {new Date(acceso.expiraEn).toLocaleString("es-AR")}.
          </p>
          <p className="break-all rounded-2xl bg-white px-4 py-3 text-sm">{acceso.url}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={copiar}>
              {copiado ? "Copiado" : "Copiar link"}
            </Button>
            <a href={acceso.url} className="inline-flex h-11 items-center rounded-2xl bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700">
              Entrar a la cuenta
            </a>
          </div>
        </section>
      )}
    </main>
  );
}
