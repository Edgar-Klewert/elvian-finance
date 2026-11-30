# Personal Finance Hub

Gestão financeira e patrimonial pessoal: contas, investimentos (Brasil e exterior), cartões, dívidas e patrimônio líquido. Uso por um único titular, cadastro manual, arquitetura pronta para integrações futuras.

Arquitetura completa: [`docs/architecture.md`](docs/architecture.md) · Segurança: [`docs/security.md`](docs/security.md)

## Estado atual

| Etapa | Conteúdo | Status |
|---|---|---|
| 1. Fundação | Stack, banco, autenticação, layout, migrations, Docker | ✅ concluída |
| 2. Contas e movimentações | Instituições, contas, lançamentos, transferências, ajustes, categorias, filtros, importação/exportação CSV | ✅ concluída |
| 3. Investimentos | Corretoras, ativos BR/exterior, operações, preço médio, posições por custódia, proventos, notas, cotações (brapi/Twelve Data/manual), câmbio PTAX | ✅ concluída |
| 4. Cartões e dívidas | Cartões, compras parceladas, ciclo e status de faturas, pagamentos sem duplicar despesa, limite; dívidas com juros × amortização, ajustes, evolução; alertas | ✅ concluída |
| 5. Dashboard | Patrimônio (composição e histórico mensal), relatórios por período e categoria, exportação CSV e backup JSON, comparação com CDI/IPCA/Ibovespa/S&P 500, alertas de preço, metas de alocação com sugestão de aporte | ✅ concluída |
| 6. Produção | Backups criptografados, E2E, hospedagem | próxima |

## Requisitos

- Node.js 20.11+ (recomendado 22) e pnpm (`corepack enable`)
- Docker Desktop (para o Postgres) — ou um PostgreSQL 16 local

## Rodar em desenvolvimento

No Windows, tudo de uma vez: `powershell -ExecutionPolicy Bypass -File .\setup.ps1`

Passo a passo:

```bash
pnpm install                       # também gera o Prisma Client
cp .env.example .env               # preencha SESSION_SECRET, ENCRYPTION_KEY, ALLOWED_USER_EMAIL e a senha do banco
docker compose -f docker-compose.dev.yml up -d   # Postgres em 127.0.0.1:5432 (+ banco pfh_test)
pnpm db:deploy                     # aplica as migrations
pnpm user:create                   # cria o único usuário (pede a senha sem exibir)
pnpm dev                           # http://localhost:3000
```

Gerar os segredos:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # SESSION_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"      # ENCRYPTION_KEY
```

Esqueceu a senha? `pnpm user:create --reset-password` (encerra todas as sessões).

## Atualizar depois de receber uma nova etapa

```bash
pnpm install        # só se package.json mudou
pnpm db:deploy      # aplica as migrations novas
pnpm dev
```

## Cotações automáticas (opcional)

Sem chave, tudo funciona com preço manual. Para cotações automáticas, adicione ao `.env` e reinicie:

```
BRAPI_TOKEN="..."          # B3 — brapi.dev
TWELVE_DATA_API_KEY="..."  # exterior — twelvedata.com
```

O câmbio PTAX do Banco Central é público e não precisa de chave. Status em Configurações → Fontes de dados.

## Testes

```bash
pnpm test              # unitários + integração (usa o banco pfh_test)
pnpm test:unit
pnpm typecheck && pnpm lint
```

Os testes de integração usam `TEST_DATABASE_URL` (padrão `postgresql://pfh:devpass@localhost:5432/pfh_test`) e **apagam os dados desse banco**. Nunca aponte para o banco real. Antes da primeira execução: `DATABASE_URL=<url do pfh_test> pnpm db:deploy`.

## Rodar tudo em Docker

```bash
docker compose up -d --build
docker compose exec app npx tsx scripts/create-user.ts
```

O app fica em `127.0.0.1:3000` (não exposto à rede). Para acessar de fora, coloque um proxy HTTPS na frente e use `APP_URL=https://...` — isso ativa cookies `__Host-` com `Secure`. Backups diários vão para `./backups`.

## Estrutura

```
src/
  app/            rotas (apenas composição de UI)
  modules/<dom>/  domain (regras puras) · repository (Prisma) · service · actions · ui
  integrations/   provedores externos atrás de interfaces
  components/     UI compartilhada
  lib/            dinheiro, env, crypto, logs, rate limit
prisma/           schema, migrations versionadas, seed (só dados [DEMO])
tests/            unit · integration
docker/           Dockerfile, backup
```

## Regras do projeto

- Dinheiro sempre em `Decimal` (banco e `decimal.js`), nunca `number`.
- Nenhuma cotação, provento ou benchmark inventado: sem fonte, a tela diz que não há fonte.
- Seeds e exemplos somente com dados fictícios marcados `[DEMO]`.
- Logs e auditoria não registram valores financeiros.

## Importar histórico de um cartão

Para trazer faturas antigas (compras, parceladas e pagamentos) de uma vez, monte um arquivo JSON e guarde em `private/` (pasta fora do Git):

```powershell
pnpm card:import private/meu-cartao.json            # simulação: mostra as faturas e confere os totais
pnpm card:import private/meu-cartao.json --aplicar  # grava
```

O formato está em `src/modules/cards/history-import.ts`. Pode rodar de novo sem duplicar nada.

## Segurança ao publicar

Segredos (`.env`), dados reais (`private/`) e documentos financeiros nunca vão para o Git. Antes de cada commit e push, a verificação `pnpm check:seguranca` roda sozinha e bloqueia o envio se encontrar chave, senha ou dado pessoal. Os modelos de importação com dados fictícios estão em `examples/importacao/`. Mais detalhes em `docs/security.md`.
