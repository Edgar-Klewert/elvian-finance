# Personal Finance Hub — Proposta de arquitetura (v1)

> Documento de referência para o desenvolvimento. Responde à seção 17 do prompt: arquitetura e estrutura de pastas **antes** da implementação. Status: **aprovada em 26/11/2026**.

---

## 1. Decisões principais (resumo)

| Tema | Decisão | Por quê |
|---|---|---|
| Estilo | Monólito modular em Next.js 15 (App Router), um módulo por domínio | Simples de operar, sem microsserviços, fronteiras claras para crescer |
| Linguagem | TypeScript `strict` em todo o código | Tipagem ponta a ponta (Zod → serviço → Prisma) |
| Banco | PostgreSQL 16 + Prisma 7 com driver adapter `pg` (cliente sem binário Rust) e migrations versionadas | Pedido no prompt; `Decimal` nativo |
| Dinheiro | `Decimal(19,4)` para valores, `Decimal(28,10)` para quantidades/preços unitários; `decimal.js` na camada de domínio; **nenhum `number` em cálculo financeiro** | Seção 15 |
| Moedas | Todo valor guarda sua moeda; conversão só via `FxRate` registrada (taxa, data, fonte) | "Não misturar moedas sem conversão explícita" |
| Escrita | Server Actions para formulários (proteção de origem nativa contra CSRF) | Menos superfície de API, validação Zod no servidor |
| Leitura/integração | Route Handlers em `/api/v1/*` (exportação, importação, jobs, futuras integrações), documentados em OpenAPI gerado a partir dos schemas Zod | Seção 15 — documentação das APIs |
| Autenticação | Sessões próprias em banco (padrão "Lucia-style") + Argon2id + TOTP opcional | Ver §4: o provider Credentials do Auth.js obriga sessão JWT, o que impede "encerrar sessões" de verdade |
| Saldos | **Derivados** do livro de lançamentos, nunca editados diretamente | Integridade e prevenção de dupla contagem |
| Posições de investimento | **Derivadas** do histórico de operações (event sourcing leve) | Preço médio, vendas, eventos corporativos sempre recalculáveis |
| Integrações externas | Interfaces de provedor (`QuoteProvider`, `FxProvider`, `BenchmarkProvider`, `DividendProvider`, `ImportProvider`, `OpenFinanceProvider`) com implementação `Manual` sempre disponível | Seção 13 — o manual funciona com a API fora do ar |
| Origem dos dados | Enum `DataSource { MANUAL, API, IMPORT }` + `externalId` em todas as entidades importáveis | Seção 13 e deduplicação futura |
| UI | Tailwind + shadcn/ui + Recharts, tema claro/escuro, sidebar, tabelas com TanStack Table | Seção 11 |
| Testes | Vitest (regras financeiras), Vitest + Postgres efêmero (integração), Playwright (fluxos críticos) | Seção 15 |
| Execução | Docker Compose: `app`, `db`, `backup`, `worker` (jobs agendados) | Seções 2 e 6 |

---

## 2. Visão em camadas

```
┌───────────────────────────────────────────────────────────────┐
│  app/ (rotas, layouts, páginas)  — apenas composição de UI    │
├───────────────────────────────────────────────────────────────┤
│  modules/<domínio>/ui        componentes do domínio           │
│  modules/<domínio>/actions   Server Actions (auth + Zod)      │
├───────────────────────────────────────────────────────────────┤
│  modules/<domínio>/service   casos de uso, transações de BD   │
├──────────────────────────────┬────────────────────────────────┤
│  modules/<domínio>/domain    │  modules/<domínio>/repository  │
│  regras puras (sem I/O),     │  único lugar que fala com o    │
│  100% testável               │  Prisma; sempre filtra userId  │
├──────────────────────────────┴────────────────────────────────┤
│  integrations/  provedores externos atrás de interfaces       │
│  lib/  money, auth, rate-limit, logger, errors, env           │
└───────────────────────────────────────────────────────────────┘
```

Regras de dependência (verificadas por lint com `eslint-plugin-boundaries`):

- `domain` não importa nada de I/O (nem Prisma, nem fetch, nem Next).
- `repository` é o único que importa `@prisma/client`.
- Um módulo só usa outro pelo seu `index.ts` público (ex.: `investments` pede cotação a `quotes`, nunca ao provedor diretamente).
- Toda função de serviço recebe `ctx: { userId }`; todo repositório inclui `where: { userId }` — é aqui que mora a **validação de propriedade dos registros**.

---

## 3. Modelo contábil (o que evita dupla contagem)

Este é o ponto mais delicado da seção 10. A regra: **cada real só existe em um lugar por vez**, e só receitas/despesas reais afetam o resultado do mês.

### 3.1 Livro de lançamentos (`Transaction`)

Todo movimento de caixa é uma `Transaction` com um `kind`:

| kind | Efeito na conta | Entra em Receitas/Despesas? | Exemplo |
|---|---|---|---|
| `INCOME` | + | Receita | Salário |
| `EXPENSE` | − | Despesa | Mercado no débito |
| `TRANSFER` | − origem / + destino (par vinculado) | Não | Itaú → Nubank |
| `ADJUSTMENT` | ± | Não (aparece em relatório próprio) | Conciliar saldo |
| `INVESTMENT_OUT` | − | Não | Aporte: dinheiro vira ativo |
| `INVESTMENT_IN` | + | Não (o lucro é medido em Investimentos) | Resgate/venda |
| `INVESTMENT_INCOME` | + | Receita (categoria Rendimentos), marcada como provento | Dividendo creditado |
| `CARD_PAYMENT` | − | **Não** (a despesa já foi lançada na compra) | Pagar fatura |
| `DEBT_PAYMENT` | − | Só a parcela de **juros/encargos** | Parcela do financiamento |

Saldo da conta = `saldoInicial + Σ lançamentos até a data`. "Saldo atual" e "data de referência" do cadastro viram, na prática, um `ADJUSTMENT` automático se o usuário informar um saldo diferente do calculado — nada é sobrescrito.

### 3.2 Cartão de crédito

- A **compra** é a despesa (regime de competência, na data da compra), dividida em `CardInstallment`, cada parcela atribuída a uma `Invoice` (mês de referência calculado pelo dia de fechamento).
- A compra cria **passivo** (saldo devedor do cartão), não sai dinheiro de conta.
- O **pagamento da fatura** é `CARD_PAYMENT`: tira da conta e reduz o passivo. Não gera nova despesa.
- Status da fatura (aberta, fechada, paga, vencida, parcial) é **calculado** a partir de datas e pagamentos.
- Limite disponível = limite total − parcelas ainda não pagas (inclusive futuras).

### 3.3 Investimentos

- Aporte: `INVESTMENT_OUT` na conta + operação `BUY` no ativo, ligados pelo mesmo `linkId`.
- Provento: evento `DIVIDEND/JCP/INTEREST` no ativo; se creditado em conta, gera `INVESTMENT_INCOME` vinculado. Na rentabilidade ele conta como **rendimento recebido**; no patrimônio, conta **uma vez só** (como caixa).

### 3.4 Patrimônio líquido

```
Ativos   = Σ saldos de contas (BRL)
         + Σ posições a valor de mercado (convertidas p/ BRL com FxRate datada)
         + Σ outros bens (Asset manual: imóvel, veículo…)
Passivos = Σ parcelas de cartão não pagas
         + Σ saldo devedor das dívidas
         + Σ outras obrigações pendentes
PL       = Ativos − Passivos
```

`NetWorthSnapshot` é gravado no fim de cada mês (job) e sob demanda, com o detalhamento por categoria em JSON e a referência das cotações/câmbios usados — o histórico não muda se uma cotação for corrigida depois.

---

## 4. Segurança

| Requisito (seção 3) | Implementação |
|---|---|
| Usuário único, sem cadastro público | Usuário criado por CLI (`pnpm user:create`), sem rota de sign-up. `ALLOWED_USER_EMAIL` no `.env` como segunda trava |
| Hash de senha | Argon2id (`@node-rs/argon2`, m=19 MiB, t=2, p=1 — parâmetros mínimos da OWASP) |
| Sessões seguras e revogáveis | Tabela `Session`; token aleatório de 32 bytes, **só o hash SHA-256 fica no banco**; expiração ociosa 7 dias, absoluta 30 dias; rotação no login e na troca de senha |
| Encerrar sessões / alterar senha | Página Configurações → Segurança: lista sessões (dispositivo, IP mascarado, último uso), "encerrar esta", "encerrar todas as outras"; trocar senha revoga as demais |
| 2FA | TOTP opcional (RFC 6238) com códigos de recuperação — **recomendado** |
| Cookies | `__Host-session`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/` |
| CSRF | Server Actions já validam `Origin`; Route Handlers mutáveis exigem verificação de `Origin` + header customizado |
| Rate limiting | Limitador em Postgres (janela deslizante) — login: 5 tentativas/15 min por IP+e-mail com backoff; ações sensíveis e importação com limites próprios. Sem Redis na v1 |
| Proteção de rotas | `middleware.ts` barra quem não tem cookie; **cada action/handler valida a sessão de novo no servidor** (o middleware não é fronteira de segurança) |
| Validação | Zod em toda entrada do servidor; tipos de saída explícitos (DTOs) para não vazar campos |
| XSS | React escapa por padrão; CSP com nonce, sem `dangerouslySetInnerHTML`; logos de bancos só como imagem enviada e revalidada (tipo/tamanho) ou cor + iniciais |
| SQL Injection | Só Prisma; `$queryRaw` apenas com template tag parametrizada e revisada |
| Headers | HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'` |
| Segredos | `.env` validado por Zod na inicialização; `.env*` no `.gitignore`; `.env.example` sem valores; `gitleaks` em pre-commit |
| Tokens de API futuros | Criptografados em repouso (AES-256-GCM, chave em `ENCRYPTION_KEY`) — nunca senhas bancárias |
| Logs | `pino` com redação de campos (`amount`, `balance`, `price`, `quantity`, `password`, `token`…); logs de erro sem payload |
| Auditoria | `AuditLog` (ação, entidade, id, quando, IP hasheado) — **sem valores** |
| Backups | Serviço `backup` no Compose: `pg_dump` diário, criptografado com `age`, retenção 7 diários / 4 semanais / 6 mensais; script de restauração testado |
| Dados de exemplo | Seed só com dados marcados "[DEMO]" e instituições fictícias; flag para apagar tudo que é demo |

---

## 5. Integrações (preparadas, não inventadas)

Contrato comum, por exemplo para cotações:

```ts
interface QuoteProvider {
  id: string;                       // "brapi", "manual", ...
  supports(asset: AssetRef): boolean;
  getQuotes(assets: AssetRef[]): Promise<QuoteResult[]>;
}
type QuoteResult =
  | { ok: true; price: Decimal; currency: Currency; asOf: Date;
      kind: "REALTIME" | "DELAYED" | "CLOSE"; source: string; dailyChangePct?: Decimal }
  | { ok: false; reason: "UNSUPPORTED" | "RATE_LIMITED" | "UNAVAILABLE" | "NOT_CONFIGURED" };
```

- Cada cotação salva em `PriceQuote` com fonte, horário e tipo. A UI mostra o selo **Tempo real / Atrasada / Fechamento / Manual** e marca **Desatualizada** quando passa do limite configurado por classe de ativo.
- Sem chave configurada, o provedor responde `NOT_CONFIGURED` e a UI diz isso — nunca mostra um preço inventado. Preço manual sempre disponível.
- Atualização por job no `worker` (respeitando cota de cada API, com cache), nunca a cada carregamento de página.

| Necessidade | v1 | Candidatos (a validar termos de uso e plano na implementação) |
|---|---|---|
| Cotações B3 | Interface + provedor `brapi` (token no `.env`) + manual | brapi |
| Cotações internacionais | Interface + manual; 1 provedor plugável | Twelve Data, Alpha Vantage, Financial Modeling Prep |
| Câmbio | Provedor PTAX do Banco Central (API pública Olinda) + manual | BCB PTAX |
| Benchmarks CDI / IPCA | Provedor SGS do Banco Central + manual | BCB SGS |
| IBOV / S&P 500 | Via provedor de cotações, quando disponível | idem cotações |
| Proventos anunciados | Interface + cadastro manual | a definir (fonte licenciada) |
| Importação B3 / Open Finance | Só interfaces e enums (fora da v1) | Pluggy, Belvo, Área do Investidor |

Nada é obtido por scraping, incluindo o Investidor10.

---

## 6. Modelo de dados (principais entidades)

**Base:** `User`, `Session`, `AuditLog`, `RateLimitBucket`, `UserSettings` (moeda base, limites de desatualização, tema).

**Contas:** `Institution` (sistema + personalizadas; tipo BANK/BROKER/BOTH; cor/logo), `Account` (tipo, agência/identificação opcionais, moeda, saldo inicial, data de referência), `Transaction`, `Category` (hierárquica: `parentId`), `Tag`.

**Investimentos:** `Asset` (ticker, nome, classe, subclasse, país, bolsa, moeda, setor), `Position` (= `Asset` × `Account` de corretora — custódia preservada), `InvestmentOperation` (`BUY`, `SELL`, `DIVIDEND`, `JCP`, `INTEREST`, `AMORTIZATION`, `BONUS`, `SPLIT`, `REVERSE_SPLIT`, `FEE`, `MANUAL_VALUATION`; com `fxRateId` quando moeda ≠ BRL), `PriceQuote`, `FxRate`, `AssetNote`, `DividendAnnouncement`, `PriceAlert`, `AllocationTarget`, `BenchmarkSeries`/`BenchmarkPoint`.

**Cartões:** `CreditCard`, `CardPurchase`, `CardInstallment`, `Invoice`, `InvoicePayment`.

**Dívidas:** `Debt` (tipo, credor, valor inicial, taxa, sistema PRICE/SAC/livre), `DebtInstallment`, `DebtPayment` (principal × juros).

**Patrimônio e dados:** `OtherAsset` (bens), `NetWorthSnapshot`, `ImportBatch` / `ImportRow` (pré-visualização e deduplicação por hash).

Toda tabela de usuário tem `userId`, `source: DataSource`, `externalId?`, `createdAt`, `updatedAt`, `deletedAt?` (exclusão lógica para manter histórico).

### Regras de cálculo de investimentos (domínio puro, com testes)

- **Preço médio:** padrão brasileiro — custo de compra + taxas ÷ quantidade; **vendas não alteram o preço médio**; zera ao zerar a posição.
- **Resultado realizado:** (preço de venda líquido − preço médio) × quantidade vendida.
- **Desdobramento/grupamento:** ajusta quantidade e preço médio, custo total inalterado.
- **Bonificação:** soma quantidade com o custo atribuído informado (fator configurável).
- **Internacional:** cada operação guarda o câmbio do dia. Rentabilidade separada em:
  - *variação de preço* (em moeda original),
  - *impacto cambial* (diferença entre câmbio atual e câmbio médio de compra),
  - *rendimentos recebidos*.
- **Yield on cost** = proventos 12 meses ÷ custo total da posição.

---

## 7. Estrutura de pastas

```
personal-finance-hub/
├─ docker/
│  ├─ app.Dockerfile
│  ├─ backup/ (backup.sh, restore.sh)
│  └─ postgres/ (init.sql)
├─ docker-compose.yml            # app, db, worker, backup
├─ docker-compose.dev.yml
├─ prisma/
│  ├─ schema.prisma
│  ├─ migrations/
│  └─ seed/ (demo.ts, institutions.ts, categories.ts)   # só dados [DEMO]
├─ scripts/ (create-user.ts, reset-demo.ts, generate-openapi.ts)
├─ docs/
│  ├─ architecture.md
│  ├─ security.md
│  ├─ api/openapi.json
│  └─ adr/                       # decisões registradas
├─ src/
│  ├─ app/
│  │  ├─ (auth)/login/
│  │  ├─ (app)/
│  │  │  ├─ layout.tsx           # sidebar + header + verificação de sessão
│  │  │  ├─ dashboard/
│  │  │  ├─ contas/[id]/
│  │  │  ├─ investimentos/
│  │  │  │  ├─ nacional/  internacional/  corretoras/  proventos/
│  │  │  │  └─ ativo/[positionId]/
│  │  │  ├─ movimentacoes/
│  │  │  ├─ receitas-despesas/
│  │  │  ├─ cartoes/[id]/faturas/[invoiceId]/
│  │  │  ├─ dividas/[id]/
│  │  │  ├─ patrimonio/
│  │  │  ├─ relatorios/
│  │  │  └─ configuracoes/ (seguranca/, categorias/, integracoes/, dados/)
│  │  └─ api/v1/ (export/, import/, jobs/, health/)
│  ├─ modules/
│  │  ├─ auth/          { domain, repository, service, actions, ui }
│  │  ├─ accounts/
│  │  ├─ transactions/
│  │  ├─ categories/
│  │  ├─ investments/   { domain/position-calculator.ts, domain/returns.ts, ... }
│  │  ├─ quotes/
│  │  ├─ fx/
│  │  ├─ dividends/
│  │  ├─ cards/         { domain/invoice-cycle.ts, ... }
│  │  ├─ debts/         { domain/amortization.ts, ... }
│  │  ├─ net-worth/
│  │  ├─ dashboard/     # só leitura, agrega via services dos outros módulos
│  │  ├─ alerts/
│  │  ├─ reports/
│  │  └─ data-transfer/ # import/export CSV, XLSX, JSON
│  ├─ integrations/
│  │  ├─ contracts/     # QuoteProvider, FxProvider, BenchmarkProvider, ...
│  │  ├─ quotes/ (brapi/, twelve-data/, manual/)
│  │  ├─ fx/ (bcb-ptax/, manual/)
│  │  ├─ benchmarks/ (bcb-sgs/, manual/)
│  │  ├─ open-finance/  # só contrato na v1
│  │  └─ registry.ts    # escolhe provedor por configuração
│  ├─ components/
│  │  ├─ ui/            # shadcn
│  │  ├─ charts/        # wrappers Recharts com estados vazio/carregando
│  │  ├─ data-table/
│  │  ├─ money/         # <Money>, <Delta>, <QuoteBadge>
│  │  └─ layout/        # Sidebar, Header, ThemeToggle
│  ├─ lib/ (money.ts, env.ts, db.ts, logger.ts, errors.ts, rate-limit.ts, crypto.ts, dates.ts)
│  ├─ worker/ (index.ts, jobs/refresh-quotes.ts, jobs/snapshot.ts, jobs/fx.ts)
│  └─ middleware.ts
├─ tests/
│  ├─ unit/             # regras financeiras (domínio)
│  ├─ integration/      # serviços + Postgres efêmero
│  └─ e2e/              # Playwright
├─ .env.example
├─ .gitignore  .dockerignore
└─ README.md
```

---

## 8. Interface

- Sidebar recolhível com a navegação da seção 11; no celular vira gaveta + barra inferior com os 4 atalhos principais.
- Tipografia com números tabulares (`font-variant-numeric: tabular-nums`) em todos os valores; formatação `pt-BR` por `Intl`.
- Paleta sóbria, verde/vermelho reservados para variação (com ícone de seta, não só cor). Dark mode como padrão.
- Botão "ocultar valores" no header (útil em público).
- Todo gráfico com estado vazio que diz o que cadastrar e leva ao formulário.
- Formulários em `Sheet` lateral (não troca de página), com React Hook Form + o mesmo schema Zod do servidor.

---

## 9. Plano de etapas (entregável de cada uma)

| Etapa | Entrega utilizável | Testes |
|---|---|---|
| 1. Fundação | Projeto rodando no Docker, login com Argon2id + sessões revogáveis, layout com sidebar e temas, página de Segurança, schema inicial e migration, CI de lint/testes | Auth, rate limit, sessão |
| 2. Contas e movimentações | Instituições, contas, lançamentos (entrada, saída, transferência, ajuste), categorias/subcategorias, filtros, importação CSV com pré-visualização | Saldos derivados, transferências, dedupe |
| 3. Investimentos | Corretoras, ativos, operações, posições por custódia, preço médio, proventos, notas, cotações via provedor + manual, câmbio PTAX | Calculadora de posição, eventos corporativos, separação cambial |
| 4. Cartões e dívidas | Cartões, compras parceladas, ciclo de faturas, pagamentos, dívidas com amortização | Ciclo de fatura, não duplicar despesa, juros × principal |
| 5. Dashboard | PL, snapshots, todos os gráficos, relatórios, benchmarks, alertas de preço, metas de alocação + rebalanceamento | Agregações e PL sem dupla contagem |
| 6. Produção | Backups criptografados, auditoria, headers/CSP, Docker de produção, guia de hospedagem com HTTPS | E2E dos fluxos principais |

Ao fim de cada etapa: código, migrations, testes passando e um resumo do que foi feito.

---

## 9.1 Notas de implementação

- **Etapa 2:** nos módulos `accounts`, `categories` e `transactions`, o acesso a dados fica em `service.ts` (sem `repository.ts` separado), sempre filtrado por `userId`. O módulo `auth` mantém o repositório separado. Se um módulo crescer, o repositório é extraído.
- Saldos de conta são sempre calculados (saldo inicial + lançamentos); "saldo atual" informado vira um lançamento de ajuste.
- Transferências são dois lançamentos (`TRANSFER_OUT`/`TRANSFER_IN`) com o mesmo `transferGroupId`; editar ou excluir um lado afeta os dois.
- Importação CSV: hash de deduplicação por conta + data + valor + descrição normalizada + ocorrência no arquivo.

- **Etapa 3:** posição = ativo × corretora; recalculada sempre a partir de `InvestmentOperation`. Renda fixa usa quantidade 1 e o valor total atualizado vira preço unitário manual. Operações em data futura só para proventos (agenda). Lançamentos de caixa vinculados (`INVESTMENT_OUT/IN/INCOME`) não podem ser editados pela tela de movimentações. Cotações sem fonte nunca são estimadas: a posição é somada pelo custo e sinalizada.

- **Etapa 4:** fatura identificada pelo mês em que fecha; compra no dia do fechamento ou depois vai para a seguinte; dias inexistentes viram o último dia do mês. Parcelas com centavos exatos (diferença na 1ª). A compra é a despesa (competência, na data); pagamento de fatura gera `CARD_PAYMENT`, que não entra em despesas. Dívida: saldo = saldo de referência − amortizações ± ajustes; pagamento gera `DEBT_PAYMENT` e só os juros entram em despesas. Cartão guarda apenas os 4 últimos dígitos.
- **Etapa 5 (parte 1):** patrimônio = contas (sem conta salário e FGTS) + investimentos a mercado − cartões (tudo comprado e não pago, inclusive parcelas futuras) − dívidas. Pagar fatura não altera o patrimônio. Cada visita ao Patrimônio grava a foto do dia (`NetWorthSnapshot`, uma por dia); meses sem foto são reconstruídos do histórico com investimentos pelo custo (não há cotações antigas) e marcados como estimados. Relatórios usam os mesmos fluxos de Receitas e despesas (compra no cartão na data, juros de dívida; sem transferências, aportes e pagamentos de fatura). Backup JSON exclui senha, 2FA, códigos de recuperação e sessões, e é registrado na auditoria.
- **Etapa 5 (parte 2):** índices em `BenchmarkPoint` (dados públicos, não por usuário): CDI (SGS 12) e IPCA (SGS 433) do Banco Central, Ibovespa pela brapi (^BVSP; plano gratuito = 3 meses) e S&P 500 pelo ETF SPY na Twelve Data (em dólar, sem dividendos). Busca só o que falta, no máximo a cada 6 h por índice; falha vira aviso, nunca número estimado. Comparação "mesmo dinheiro, mesmas datas": cada aporte/retirada da carteira é corrigido pelo índice até hoje (CDI diário composto; IPCA a partir do mês seguinte; índices pelo fechamento). Alertas de preço (`PriceAlert`) conferidos a cada atualização de cotação e ao abrir Início/Alertas; avisos aparecem no Início até serem dispensados. Metas de alocação (`AllocationTarget`) por classe (renda fixa, ações/ETFs, FIIs, outros, exterior), somando 100%; a sugestão de aporte cobre primeiro o que falta e não vende nada.

## 10. Decisões confirmadas (26/11/2026)

Todas aprovadas como propostas: código em pasta local, sessões próprias em vez de Auth.js, 2FA TOTP opcional na v1, compra no cartão como despesa na data da compra, pnpm.

### Pontos originalmente em aberto

1. **Onde o código vai morar** (repositório GitHub, pasta no computador ou entrega por arquivo).
2. **Autenticação própria em vez de Auth.js** (motivo em §1 e §4).
3. **2FA por TOTP já na v1** (recomendado).
4. **Compra no cartão como despesa na data da compra** (competência), não no pagamento da fatura.
5. **Gerenciador de pacotes:** pnpm (proposto).
