"use client";

import { useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Logo } from "@/components/ui/Logo";

type CuentaSoporte = {
  dni: string;
  nombreCompleto: string;
  email: string;
  estado: string;
  emailVerificado: boolean;
  identidadVerificada: boolean;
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
  if (!res.ok) throw new Error(data?.error?.message || "No pudimos completar la operación.");
  return data;
}

export default function SoportePage() {
  const [clave, setClave] = useState("");
  const [dni, setDni] = useState("");
  const [motivo, setMotivo] = useState("");
  const [operador, setOperador] = useState("");
  const [minutos, setMinutos] = useState(15);
  const [cuenta, setCuenta] = useState<CuentaSoporte | null>(null);
  const [acceso, setAcceso] = useState<Acceso | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<"buscar" | "crear" | null>(null);
  const [copiado, setCopiado] = useState(false);

  async function buscar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setAcceso(null);
    setOcupado("buscar");
    try {
      const r = await pedir(`/soporte/cuentas?dni=${encodeURIComponent(dni)}`, clave);
      setCuenta(r.cuenta);
    } catch (err) {
      setCuenta(null);
      setError(err instanceof Error ? err.message : "No pudimos buscar la cuenta.");
    } finally {
      setOcupado(null);
    }
  }

  async function generar() {
    setError(null);
    setOcupado("crear");
    try {
      const r = (await pedir("/soporte/accesos", clave, {
        method: "POST",
        body: JSON.stringify({ dni, motivo, operador, minutos }),
      })) as Acceso;
      setAcceso(r);
      setCuenta(r.cuenta);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos generar el link.");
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
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-5 py-10">
      <Logo />
      <h1 className="mt-8 text-[32px] font-semibold tracking-tight">Acceso de soporte</h1>
      <p className="mt-2 text-slate-500">
        Generá un link de un solo uso para entrar a una cuenta de paciente y revisar lo que ve en el portal.
      </p>

      <form onSubmit={buscar} className="mt-8 space-y-4 rounded-3xl border border-slate-100 bg-white p-6 shadow-soft">
        <Field label="Clave de soporte" type="password" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} />
        <Field label="DNI de la cuenta" inputMode="numeric" value={dni} onChange={(e) => setDni(e.target.value)} />
        <Field label="Tu nombre" value={operador} onChange={(e) => setOperador(e.target.value)} placeholder="Quién va a dar soporte" />
        <Field label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Qué hay que revisar" />
        <Field
          label="Minutos de validez del link"
          type="number"
          min={5}
          max={60}
          value={minutos}
          onChange={(e) => setMinutos(Number(e.target.value) || 15)}
        />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="secondary" loading={ocupado === "buscar"} disabled={!clave || !dni}>
            Buscar cuenta
          </Button>
          <Button type="button" onClick={generar} loading={ocupado === "crear"} disabled={!clave || !dni || motivo.trim().length < 8 || operador.trim().length < 2}>
            Generar link
          </Button>
        </div>
      </form>

      {cuenta && (
        <section className="mt-6 rounded-3xl border border-slate-100 bg-white p-6 shadow-soft">
          <h2 className="text-lg font-semibold tracking-tight">{cuenta.nombreCompleto}</h2>
          <dl className="mt-3 space-y-1.5 text-sm text-slate-600">
            <div>DNI {cuenta.dni}</div>
            <div>{cuenta.email}</div>
            <div>Estado: {cuenta.estado}</div>
            <div>Email verificado: {cuenta.emailVerificado ? "sí" : "no"}</div>
            <div>Identidad validada: {cuenta.identidadVerificada ? "sí" : "no"}</div>
            <div>Teléfono cargado: {cuenta.tieneTelefono ? "sí" : "no"}</div>
          </dl>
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
