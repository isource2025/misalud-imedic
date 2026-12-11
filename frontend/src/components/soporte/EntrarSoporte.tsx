"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { api, mensajeError } from "@/lib/api";
import type { Cuenta } from "@/lib/types";

export function EntrarSoporte({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function entrar() {
    setOcupado(true);
    setError(null);
    try {
      const r = await api<{ cuenta: Cuenta }>("/soporte/canjear", { method: "POST", body: { token } });
      sessionStorage.removeItem("ms_intro");
      router.replace(r.cuenta.identidadVerificada ? "/inicio" : "/identidad");
    } catch (err) {
      setError(mensajeError(err));
      setOcupado(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <Logo />
      <h1 className="mt-8 text-[28px] font-semibold tracking-tight">Entrar como soporte</h1>
      <p className="mt-2 text-slate-500">
        Vas a abrir la cuenta del paciente para revisar el portal. El link se consume al entrar y la sesión queda marcada como soporte.
      </p>
      {error && (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <Button className="mt-6" size="lg" onClick={entrar} loading={ocupado}>
        Entrar a la cuenta
      </Button>
    </main>
  );
}
