import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireSession } from "@/modules/auth";
import { listSessions } from "@/modules/auth/service";
import { PageHeader } from "@/components/layout/page-header";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { ChangePasswordForm } from "@/modules/auth/ui/change-password-form";
import { SessionsList } from "@/modules/auth/ui/sessions-list";
import { TotpSettings } from "@/modules/auth/ui/totp-settings";
import { credentialStatus } from "@/modules/integrations/credentials";
import { CREDENTIAL_PROVIDERS } from "@/integrations/contracts/credentials";
import { ApiKeysSettings } from "@/modules/integrations/ui/api-keys-settings";

export const metadata: Metadata = { title: "Segurança" };

export default async function SecurityPage() {
  const session = await requireSession();
  const sessions = await listSessions(db, session.user.id, session.sessionId);
  const keys = await credentialStatus(db, session.user.id);
  const fmtDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });
  const audit = await db.auditLog.findMany({
    where: { userId: session.user.id, action: { startsWith: "auth." } },
    orderBy: { createdAt: "desc" },
    take: 8,
    select: { id: true, action: true, createdAt: true },
  });

  return (
    <>
      <Link href="/configuracoes" className="mb-2 inline-block text-sm text-muted hover:underline">Configurações</Link>
      <PageHeader title="Segurança" description="Controle quem acessa seus dados financeiros." />
      <div className="grid gap-6">
        <Panel>
          <PanelHeader title="Sessões ativas" description="Dispositivos conectados à sua conta. Sessões expiram após 7 dias sem uso ou 30 dias no total." />
          <SessionsList
            sessions={sessions.map((s) => ({ ...s, createdAt: s.createdAt.toISOString(), lastUsedAt: s.lastUsedAt.toISOString() }))}
          />
        </Panel>

        <Panel>
          <PanelHeader title="Verificação em duas etapas" description="Pede um código do celular além da senha." />
          <TotpSettings enabled={session.user.totpEnabled} />
        </Panel>

        <Panel>
          <PanelHeader title="Alterar senha" description="Ao alterar, todas as outras sessões são encerradas." />
          <ChangePasswordForm />
        </Panel>

        <Panel>
          <PanelHeader
            title="Chaves de API"
            description="Chaves dos serviços de cotação. Ficam criptografadas no servidor, nunca aparecem na tela depois de salvas e cadastrar, trocar ou remover pede a sua senha."
          />
          <ApiKeysSettings
            rows={keys.map((k) => ({
              provider: k.provider,
              label: CREDENTIAL_PROVIDERS[k.provider].label,
              usedFor: CREDENTIAL_PROVIDERS[k.provider].usedFor,
              signup: CREDENTIAL_PROVIDERS[k.provider].signup,
              envVar: CREDENTIAL_PROVIDERS[k.provider].envVar,
              source: k.source,
              updatedAt: k.updatedAt ? fmtDate.format(k.updatedAt) : null,
              unreadable: k.unreadable,
            }))}
          />
        </Panel>

        <Panel>
          <PanelHeader title="Atividade recente" description="Eventos de acesso. Nenhum valor financeiro é registrado." />
          {audit.length ? (
            <ul className="divide-y divide-border">
              {audit.map((a) => (
                <li key={a.id} className="flex justify-between gap-4 px-5 py-3 text-sm">
                  <span>{AUDIT_LABELS[a.action] ?? a.action}</span>
                  <time className="text-muted tabular" dateTime={a.createdAt.toISOString()}>
                    {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(a.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-muted">Nenhum evento registrado.</p>
          )}
        </Panel>
      </div>
    </>
  );
}

const AUDIT_LABELS: Record<string, string> = {
  "auth.login.success": "Login realizado",
  "auth.login.failure": "Tentativa de login recusada",
  "auth.login.locked": "Login bloqueado por excesso de tentativas",
  "auth.login.password_ok_totp_pending": "Senha correta, aguardando código",
  "auth.totp.failure": "Código de verificação recusado",
  "auth.logout": "Saída",
  "auth.session.revoke": "Sessão encerrada",
  "auth.session.revoke_others": "Outras sessões encerradas",
  "auth.password.change": "Senha alterada",
  "auth.password.change_failure": "Falha ao alterar senha",
  "auth.password.reset_cli": "Senha redefinida pelo terminal",
  "auth.totp.enable": "Verificação em duas etapas ativada",
  "auth.totp.disable": "Verificação em duas etapas desativada",
  "auth.owner.create": "Conta criada",
  "auth.apikey.set": "Chave de API cadastrada",
  "auth.apikey.update": "Chave de API trocada",
  "auth.apikey.delete": "Chave de API removida",
  "auth.apikey.failure": "Senha incorreta ao mexer em chave de API",
};
