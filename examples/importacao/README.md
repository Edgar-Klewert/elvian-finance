# Modelos de importação (dados fictícios)

Estes arquivos mostram o formato aceito pelos scripts de importação. Todos os valores são **fictícios**.

| Arquivo | Comando |
|---|---|
| `cartao.example.json` | `pnpm card:import private/meu-cartao.json` |
| `conta.example.json` | `pnpm conta:import private/minha-conta.json` |
| `investimentos.example.json` | `pnpm inv:import private/meus-investimentos.json` |

Como usar:

1. Copie o modelo para a pasta `private/` (ela é ignorada pelo Git) e troque os valores pelos seus.
2. Rode o comando sem `--aplicar` para simular e conferir os totais.
3. Rode de novo com `--aplicar` para gravar.

Nunca coloque arquivos com dados reais fora de `private/`. A verificação `pnpm check:seguranca` bloqueia commits com segredos ou dados pessoais conhecidos.

### Pagamento de dívida no extrato

Use `"kind": "DEBT_PAYMENT"` com o bloco `"debt"`: `match` é parte do nome do credor ou da dívida já cadastrada;
`interest` (opcional) é a parte de juros. Se a dívida ainda não existir, `create` a cadastra na hora. Sem dívida
correspondente, o lançamento entra como despesa comum e a simulação avisa.
