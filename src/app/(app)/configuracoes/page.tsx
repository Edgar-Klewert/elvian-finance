import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck, Tags, Plug, Database } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";

export const metadata: Metadata = { title: "Configurações" };

const SECTIONS: { href: string; icon: typeof ShieldCheck; title: string; body: string; ready: boolean; stage?: string }[] = [
  { href: "/configuracoes/seguranca", icon: ShieldCheck, title: "Segurança", body: "Senha, verificação em duas etapas e sessões ativas.", ready: true },
  { href: "/configuracoes/categorias", icon: Tags, title: "Categorias", body: "Categorias e subcategorias de receitas e despesas.", ready: true },
  { href: "/configuracoes/integracoes", icon: Plug, title: "Fontes de dados", body: "Provedores de cotações e câmbio, status e como configurar.", ready: true },
  { href: "/configuracoes/importacao", icon: Database, title: "Importação", body: "Importar extratos em CSV com pré-visualização. A exportação fica em Movimentações.", ready: true },
];

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Configurações" />
      <ul className="grid gap-3 sm:grid-cols-2">
        {SECTIONS.map(({ href, icon: Icon, title, body, ready, stage }) => {
          const inner = (
            <>
              <Icon className="size-5 text-brass" aria-hidden />
              <div>
                <p className="font-medium">{title}</p>
                <p className="text-sm text-muted">{body}</p>
                {!ready ? <p className="mt-1 text-sm text-muted">Chega na {stage}.</p> : null}
              </div>
            </>
          );
          return (
            <li key={title}>
              {ready ? (
                <Link href={href} className="flex gap-4 rounded-lg border border-border bg-surface p-5 transition-colors hover:border-brass/60">{inner}</Link>
              ) : (
                <div className="flex gap-4 rounded-lg border border-dashed border-border p-5 opacity-80" aria-disabled>{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
