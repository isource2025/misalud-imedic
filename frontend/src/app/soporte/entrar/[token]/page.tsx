import { Suspense } from "react";
import { EntrarSoporte } from "@/components/soporte/EntrarSoporte";

export default function Page({ params }: PageProps<"/soporte/entrar/[token]">) {
  return (
    <Suspense fallback={<p className="p-8 text-sm text-slate-500">Preparando el acceso…</p>}>
      {params.then(({ token }) => <EntrarSoporte token={token} />)}
    </Suspense>
  );
}
