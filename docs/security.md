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
- Chaves de API (brapi, Twelve Data) cadastradas em Segurança: guardadas só criptografadas (AES-256-GCM com `ENCRYPTION_KEY`), nunca enviadas ao navegador nem exibidas (nem em parte), fora do backup JSON e dos logs. Cadastrar, trocar e remover exigem a senha da conta, com limite de 5 tentativas a cada 15 minutos; a chave é testada no provedor antes de ser salva e cada mudança (ou senha errada) entra na auditoria sem o valor. Sem chave do usuário, vale a do `.env`.
- Exportações (CSV e backup JSON) exigem sessão, têm limite de frequência e não ficam em cache; o backup não leva senha, segredo do 2FA, códigos de recuperação nem sessões, e cada download fica na auditoria. O arquivo baixado tem seus dados financeiros: guarde fora de pastas sincronizadas públicas.

## Ainda por fazer (Etapa 6)
- Criptografia dos arquivos de backup e teste automático de restauração.
- Varredura de segredos no pre-commit (gitleaks) e auditoria de dependências no CI.
- Guia de hospedagem com HTTPS (Caddy) e firewall.

## Publicação no Git: o que fica de fora

O repositório guarda **só código e exemplos fictícios**. Fica fora do Git (ver `.gitignore`):

- `.env` e qualquer `.env.*`, com senhas, chaves de API e segredos. O modelo versionado é o `.env.example`, sem valores reais.
- `private/`: arquivos de importação com dados reais (faturas, extratos, investimentos) e a lista de termos pessoais.
- PDFs, planilhas, OFX, CSVs reais, ZIPs, backups e dumps do banco.

Para ver o formato dos arquivos de importação, use os modelos fictícios de `examples/importacao/`.

### Verificação automática antes de commit e push

`pnpm check:seguranca` confere os arquivos versionados e procura:

- arquivos proibidos (como `.env`, `private/` e PDFs);
- os valores reais do seu `.env`;
- os termos de `private/identificadores.txt` (nome, e-mail, CPF, número de conta, finais de cartão: um por linha);
- padrões de CPF, número de cartão, chave privada e chave de API em URL.

Os hooks em `.githooks/` rodam essa verificação sozinhos em todo `git commit` (só os arquivos do commit) e em todo `git push` (todos). Eles são ativados no `pnpm install`. Para ativar manualmente: `git config core.hooksPath .githooks`.

### Autor dos commits

Use o e-mail privado do GitHub (`ID+usuario@users.noreply.github.com`) como e-mail dos commits deste repositório. Assim o seu e-mail pessoal não fica público no histórico.
