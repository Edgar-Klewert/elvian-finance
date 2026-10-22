import type { Metadata } from "next";
import Link from "next/link";
import { requireSession } from "@/modules/auth";

export const metadata: Metadata = { title: "Dashboard" };

const FIRST_STEPS = [
  { title: "Cadastre suas contas", body: "Bancos e saldos iniciais. É a base do patrimônio.", href: "/contas", stage: "Etapa 2" },
  { title: "Registre seus investimentos", body: "Corretoras, ativos e operações no Brasil e no exterior.", href: "/investimentos/nacional", stage: "Etapa 3" },
  { title: "Adicione cartões e dívidas", body: "Faturas, parcelamentos e saldos devedores entram nos passivos.", href: "/cartoes", stage: "Etapa 4" },
];

export default async function DashboardPage() {
  const { user } = await requireSession();
  const first = (user.name ?? "").split(" ")[0];

  return (
    <div className="grid gap-10">
      <section aria-labelledby="pl" className="grid gap-2">
        <p className="text-muted">{first ? `Olá, ${first}.` : "Olá."} Seu patrimônio líquido</p>
        <h1 id="pl" className="font-[family-name:var(--font-figure)] text-[clamp(44px,7vw,76px)] leading-none font-medium tracking-tight text-muted/60" data-sensitive>
          R$ —
        </h1>
        <p className="max-w-[60ch] text-muted">
          Ainda não há dados. O valor aparece assim que houver contas, investimentos ou dívidas cadastrados — nada é estimado.
        </p>
      </section>

      <section aria-labelledby="passos" className="rounded-lg border border-border bg-surface">
        <h2 id="passos" className="border-b border-border px-5 py-4 text-[15px] font-semibold">Primeiros passos</h2>
        <ol className="divide-y divide-border">
          {FIRST_STEPS.map((s, i) => (
            <li key={s.href} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <span className="grid size-8 shrink-0 place-items-center rounded-full border border-brass/50 font-[family-name:var(--font-figure)] text-brass">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <Link href={s.href} className="font-medium underline-offset-4 hover:underline">{s.title}</Link>
                <p className="text-sm text-muted">{s.body}</p>
              </div>
              <span className="basis-full pl-12 text-sm text-muted sm:basis-auto sm:pl-0">Disponível na {s.stage}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
