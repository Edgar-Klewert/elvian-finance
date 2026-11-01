/** Categorias iniciais (seção 9 do prompt). O usuário pode renomear, arquivar e criar outras. */
export const DEFAULT_CATEGORIES: { kind: "INCOME" | "EXPENSE"; name: string; color: string; children?: string[] }[] = [
  { kind: "INCOME", name: "Salário", color: "#4fb88b" },
  { kind: "INCOME", name: "Freelances", color: "#58a6c7" },
  { kind: "INCOME", name: "Rendimentos", color: "#c8a25a" },
  { kind: "INCOME", name: "Dividendos", color: "#b48ad6" },
  { kind: "INCOME", name: "Receitas extras", color: "#8aa1a4" },
  { kind: "EXPENSE", name: "Alimentação", color: "#e27565", children: ["Mercado", "Restaurantes", "Delivery"] },
  { kind: "EXPENSE", name: "Moradia", color: "#c8a25a", children: ["Aluguel", "Condomínio", "Energia", "Água", "Internet"] },
  { kind: "EXPENSE", name: "Transporte", color: "#58a6c7", children: ["Combustível", "Aplicativos", "Transporte público"] },
  { kind: "EXPENSE", name: "Saúde", color: "#4fb88b", children: ["Plano de saúde", "Farmácia", "Consultas"] },
  { kind: "EXPENSE", name: "Educação", color: "#b48ad6" },
  { kind: "EXPENSE", name: "Lazer", color: "#e0a458" },
  { kind: "EXPENSE", name: "Compras", color: "#d77fa1" },
  { kind: "EXPENSE", name: "Assinaturas", color: "#7f97c9" },
  { kind: "EXPENSE", name: "Outras despesas", color: "#8aa1a4" },
];
