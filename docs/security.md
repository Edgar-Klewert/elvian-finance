# Segurança — o que está implementado (Etapa 1)

## Autenticação
- **Usuário único**: criado só pela CLI (`pnpm user:create`), restrito a `ALLOWED_USER_EMAIL`. Não existe rota de cadastro.
- **Senha**: Argon2id (m=19 MiB, t=2, p=1). Política: 12+ caracteres, maiúsculas e minúsculas, número ou símbolo.
- **Login**: mensagem única para usuário inexistente e senha errada; tempo de resposta igualado com hash fictício.
- **Rate limit** (Postgres): 5 tentativas / 15 min por IP+e-mail, 20 / 15 min por IP; 2FA 5 / 10 min.
- **Bloqueio de conta**: 10 falhas seguidas bloqueiam por 15 min, independentemente do IP.
- **2FA TOTP opcional**: segredo criptografado com AES-256-GCM; códigos não podem ser reutilizados; 10 códigos de recuperação de uso único (guardados como hash).

## Sessões
- Token aleatório de 256 bits no cookie; no banco fica só o SHA-256.
- Expiração: 7 dias sem uso, 30 dias no máximo. Sessão pendente de 2FA: 10 min e sem acesso ao app.
- Rotação do token no login com 2FA e na troca de senha.
- Trocar a senha invalida todas as sessões (versão de senha gravada na sessão).
- Página **Configurações → Segurança**: listar sessões, encerrar uma, encerrar todas as outras.
- Cookie `HttpOnly`, `SameSite=Lax`, `Secure` + prefixo `__Host-` quando `APP_URL` é HTTPS.

## Requisições
- Server Actions (validação de `Origin` nativa do Next → proteção CSRF). Toda ação revalida a sessão no servidor; o middleware é só um atalho de UX.
- Validação Zod em todas as entradas do servidor.
- CSP com nonce por requisição e `strict-dynamic`; `frame-ancestors 'none'`; HSTS; `nosniff`; `Referrer-Policy`; `Permissions-Policy`.
- Prisma (consultas parametrizadas). O único SQL manual (rate limit) usa template parametrizado.

## Dados
- Segredos só em variáveis de ambiente, validadas na inicialização (a app não sobe sem eles). `.env*` fora do Git.
- Logs (pino) com redação automática de campos de valores e credenciais.
- Auditoria de eventos de acesso, sem valores e com IP em HMAC.
- `robots.txt` e meta `noindex`.

## Ainda por fazer (Etapa 6)
- Criptografia dos arquivos de backup e teste automático de restauração.
- Varredura de segredos no pre-commit (gitleaks) e auditoria de dependências no CI.
- Guia de hospedagem com HTTPS (Caddy) e firewall.
