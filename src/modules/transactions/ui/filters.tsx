import Link from "next/link";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { AccountOption, CategoryOption } from "./transaction-form";

/**
 * Filtros em formulário GET: a URL guarda o estado (dá para favoritar e voltar),
 * e funciona sem JavaScript.
 */
export function TransactionFiltersForm({
  values,
  accounts,
  institutions,
  categories,
}: {
  values: Record<string, string | undefined>;
  accounts: AccountOption[];
  institutions: { id: string; name: string }[];
  categories: CategoryOption[];
}) {
  const label = "mb-1 block text-xs font-medium text-muted";
  const active = ["q", "from", "to", "kind", "accountId", "categoryId", "institutionId", "min", "max"].filter((k) => values[k]).length;
  return (
    <div className="mb-6">
    {/* No celular os filtros ficam recolhidos (sem JavaScript: checkbox + CSS). */}
    <input type="checkbox" id="toggle-filters" className="peer sr-only" defaultChecked={active > 0} />
    <label htmlFor="toggle-filters" className="mb-3 inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-sm peer-focus-visible:outline-2 peer-focus-visible:outline-ring lg:hidden">
      Filtros{active ? ` (${active})` : ""}
    </label>
    <form method="get" className="hidden gap-3 rounded-lg border border-border bg-surface p-4 peer-checked:grid sm:grid-cols-2 lg:grid lg:grid-cols-6">
      <div className="lg:col-span-2">
        <label htmlFor="f-q" className={label}>
          Buscar na descrição
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input id="f-q" name="q" defaultValue={values.q} className="pl-9" placeholder="Ex.: mercado" />
        </div>
      </div>
      <div>
        <label htmlFor="f-from" className={label}>
          De
        </label>
        <Input id="f-from" name="from" type="date" defaultValue={values.from} />
      </div>
      <div>
        <label htmlFor="f-to" className={label}>
          Até
        </label>
        <Input id="f-to" name="to" type="date" defaultValue={values.to} />
      </div>
      <div>
        <label htmlFor="f-kind" className={label}>
          Tipo
        </label>
        <Select id="f-kind" name="kind" defaultValue={values.kind ?? ""}>
          <option value="">Todos</option>
          <option value="EXPENSE">Saídas</option>
          <option value="INCOME">Entradas</option>
          <option value="TRANSFER">Transferências</option>
          <option value="ADJUSTMENT">Ajustes</option>
          <option value="INVESTMENT">Investimentos</option>
          <option value="PAYMENTS">Faturas e dívidas</option>
        </Select>
      </div>
      <div>
        <label htmlFor="f-account" className={label}>
          Conta
        </label>
        <Select id="f-account" name="accountId" defaultValue={values.accountId ?? ""}>
          <option value="">Todas</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.institutionName} · {a.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="lg:col-span-2">
        <label htmlFor="f-category" className={label}>
          Categoria
        </label>
        <Select id="f-category" name="categoryId" defaultValue={values.categoryId ?? ""}>
          <option value="">Todas</option>
          {categories.map((c) => (
            <optgroup key={c.id} label={c.kind === "INCOME" ? `Receita · ${c.name}` : `Despesa · ${c.name}`}>
              <option value={c.id}>{c.name} (inclui subcategorias)</option>
              {c.children.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>
      <div>
        <label htmlFor="f-inst" className={label}>
          Instituição
        </label>
        <Select id="f-inst" name="institutionId" defaultValue={values.institutionId ?? ""}>
          <option value="">Todas</option>
          {institutions.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </Select>
      </div>
      <div>
        <label htmlFor="f-min" className={label}>
          Valor mínimo
        </label>
        <Input id="f-min" name="min" inputMode="decimal" defaultValue={values.min} placeholder="0,00" />
      </div>
      <div>
        <label htmlFor="f-max" className={label}>
          Valor máximo
        </label>
        <Input id="f-max" name="max" inputMode="decimal" defaultValue={values.max} placeholder="0,00" />
      </div>
      <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-2 lg:justify-end">
        <Button asChild variant="ghost">
          <Link href="?">Limpar</Link>
        </Button>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </div>
    </form>
    </div>
  );
}
