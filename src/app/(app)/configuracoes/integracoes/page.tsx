import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, CircleDashed } from "lucide-react";
import { db } from "@/lib/db";
import { requireSession } from "@/modules/auth";
import { credentialStatus } from "@/modules/integrations/credentials";
import { QUOTE_PROVIDERS, FX_PROVIDERS } from "@/integrations/registry";
import { PageHeader } from "@/components/layout/page-header";

export const metadata: Metadata = { title: "Fontes de dados" };

const fmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export default async function IntegrationsPage() {
  const { user } = await requireSession();
  const keys = await credentialStatus(db, user.id);
  const lastBySource = await db.priceQuote.groupBy({ by: ["source"], _max: { createdAt: true }, _count: { _all: true } });
  const lastFx = await db.fxRate.findFirst({ orderBy: { createdAt: "desc" } });
  const env = {
    brapi: { key: "BRAPI_TOKEN", source: "brapi.dev", signup: "https://brapi.dev" },
    twelvedata: { key: "TWELVE_DATA_API_KEY", source: "Twelve Data", signup: "https://twelvedata.com" },
  } as const;

  return (
    <>
      <Link href="/configuracoes" className="mb-2 inline-block text-sm text-muted hover:underline">
        Configurações
      </Link>
      <PageHeader title="Fontes de dados" description="De onde vêm cotações e câmbio. Sem fonte configurada, o app funciona com preços manuais e diz isso em cada ativo." />
      <div className="grid gap-4">
        {QUOTE_PROVIDERS.map((p) => {
          const meta = env[p.id as keyof typeof env];
          const stats = lastBySource.find((s) => s.source === meta?.source);
          const key = keys.find((k) => k.provider === p.id);
          const ok = !!key && key.source !== "none" && !key.unreadable;
          return (
            <section key={p.id} className="rounded-lg border border-border bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">{p.label}</h2>
                  <p className="mt-1 max-w-[70ch] text-sm text-muted">{p.notes}</p>
                </div>
                <Status ok={ok} label={ok ? (key!.source === "user" ? "Sua chave" : "Chave do .env") : "Não configurado"} />
              </div>
              <p className="mt-3 text-sm text-muted">
                {stats?._max.createdAt ? `Última atualização: ${fmt.format(stats._max.createdAt)} · ${stats._count._all} cotação(ões) registradas` : "Nenhuma cotação obtida ainda."}
              </p>
              {!ok && meta ? (
                <p className="mt-3 text-sm">
                  Para ativar: crie uma chave gratuita em <span className="font-medium">{meta.signup.replace("https://", "")}</span> e cadastre em{" "}
                  <Link href="/configuracoes/seguranca" className="underline">
                    Segurança › Chaves de API
                  </Link>
                  . A chave fica criptografada no servidor; nunca vai para o navegador nem para os logs.
                </p>
              ) : null}
            </section>
          );
        })}
        {FX_PROVIDERS.map((p) => (
          <section key={p.id} className="rounded-lg border border-border bg-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold">{p.label}</h2>
                <p className="mt-1 max-w-[70ch] text-sm text-muted">Câmbio oficial de fechamento (venda), API pública do Banco Central. Usado para converter ativos do exterior e preencher o câmbio das operações. Sem chave.</p>
              </div>
              <Status ok label="Pública" />
            </div>
            <p className="mt-3 text-sm text-muted">{lastFx ? `Último câmbio obtido: ${lastFx.base} R$ ${lastFx.rate.toFixed(4).replace(".", ",")} (${lastFx.source}, ${lastFx.date.toISOString().slice(0, 10).split("-").reverse().join("/")})` : "Nenhum câmbio obtido ainda."}</p>
          </section>
        ))}
        <section className="rounded-lg border border-dashed border-border p-5 text-sm text-muted">
          <h2 className="mb-1 font-semibold text-foreground">Ainda não disponíveis (arquitetura pronta)</h2>
          <p>Proventos anunciados por fonte externa, importação da B3 e Open Finance ficam para depois da v1. Os índices (CDI, IPCA, Ibovespa, S&amp;P 500) estão em Investimentos › Comparar com índices. Nenhum dado é obtido por scraping.</p>
        </section>
      </div>
    </>
  );
}

function Status({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium ${ok ? "bg-positive/10 text-positive" : "bg-surface-2 text-muted"}`}>
      {ok ? <CheckCircle2 className="size-3.5" aria-hidden /> : <CircleDashed className="size-3.5" aria-hidden />}
      {label}
    </span>
  );
}
