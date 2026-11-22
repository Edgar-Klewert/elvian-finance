"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Sheet } from "@/components/ui/sheet";
import { FormMessage } from "@/components/ui/form-message";
import { formatMoney, parseMoneyInput } from "@/lib/money";
import { ASSET_CATEGORIES, brokerSuggestionsFor, categoriesFor, GROUP_LABEL, INTL_CURRENCIES, isValuedByTotal, OPERATION_LABEL, OPERATION_TYPES, type AssetCategoryValue, type OperationTypeValue } from "../domain/catalog";
import { operationInputSchema } from "../schemas";
import { fetchFxAction, recordOperationAction } from "../actions";

export interface AssetOption {
  id: string;
  ticker: string | null;
  name: string;
  category: string;
  currency: string;
  trackByValue?: boolean;
}
export interface BrokerOption {
  id: string;
  name: string;
}
export interface CashAccountOption {
  id: string;
  name: string;
  currency: string;
  institutionName: string;
}
export interface FixedPosition {
  positionId: string;
  label: string;
  currency: string;
  category: string;
  trackByValue?: boolean;
}

interface Values {
  assetChoice: string; // id do ativo ou "__new__"
  brokerChoice: string; // id da corretora ou "__new__"
  newBrokerName: string;
  category: string;
  ticker: string;
  name: string;
  currency: string;
  country: string;
  exchange: string;
  type: OperationTypeValue;
  date: string;
  quantity: string;
  unitPrice: string;
  amount: string;
  fees: string;
  taxes: string;
  factor: string;
  fxRate: string;
  accountId: string;
  notes: string;
}

const NEW = "__new__";

const FIELDS: Record<OperationTypeValue, { quantity?: string; unitPrice?: string; amount?: string; fees?: boolean; taxes?: boolean; factor?: boolean; cash: boolean; hint?: string }> = {
  BUY: { quantity: "Quantidade", unitPrice: "Preço unitário", fees: true, cash: true },
  SELL: { quantity: "Quantidade", unitPrice: "Preço unitário", fees: true, cash: true, hint: "A venda não altera o preço médio; o resultado vai para “realizado”." },
  DIVIDEND: { amount: "Valor bruto recebido", taxes: true, cash: true, hint: "Data futura = provento anunciado (agenda)." },
  JCP: { amount: "Valor bruto", taxes: true, cash: true, hint: "Informe o IR retido (normalmente 15%) em “Impostos retidos”." },
  INTEREST: { amount: "Valor recebido", taxes: true, cash: true },
  AMORTIZATION: { amount: "Valor amortizado", taxes: true, cash: true, hint: "Devolução de capital: reduz o custo da posição." },
  BONUS: { quantity: "Quantidade recebida", unitPrice: "Custo atribuído por ação", cash: false, hint: "Use o custo informado pela empresa (pode ser zero)." },
  SPLIT: { factor: true, cash: false, hint: "Fator 2 = cada ação virou 2." },
  REVERSE_SPLIT: { factor: true, cash: false, hint: "Fator 10 = cada 10 ações viraram 1." },
  FEE: { amount: "Valor da taxa", cash: true, hint: "Taxa avulsa (custódia, por exemplo). Reduz o resultado." },
};

export function NewOperationButton(props: {
  market: "BR" | "INTL";
  assets: AssetOption[];
  brokers: BrokerOption[];
  accounts: CashAccountOption[];
  today: string;
  fixed?: FixedPosition;
  label?: string;
  variant?: "primary" | "outline";
  initialType?: OperationTypeValue;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={props.variant ?? "primary"} onClick={() => setOpen(true)}>
        <Plus />
        {props.label ?? "Nova operação"}
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title={props.fixed ? `Nova operação · ${props.fixed.label}` : "Nova operação"} description="Compras, vendas, proventos e eventos ficam no histórico; a posição é recalculada a partir dele.">
        {open ? <OperationForm {...props} onDone={() => setOpen(false)} /> : null}
      </Sheet>
    </>
  );
}

function OperationForm({
  market,
  assets,
  brokers,
  accounts,
  today,
  fixed,
  initialType,
  onDone,
}: {
  market: "BR" | "INTL";
  assets: AssetOption[];
  brokers: BrokerOption[];
  accounts: CashAccountOption[];
  today: string;
  fixed?: FixedPosition;
  initialType?: OperationTypeValue;
  onDone: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [fxPending, startFx] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // Formulário longo: a mensagem de erro do servidor precisa aparecer na tela.
  useEffect(() => {
    if (serverError) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [serverError]);
  const [fxSource, setFxSource] = useState<string>("Manual");
  const cats = categoriesFor(market);
  const { register, handleSubmit, watch, setValue, setError, clearErrors, formState: { errors } } = useForm<Values>({
    defaultValues: {
      assetChoice: assets[0]?.id ?? NEW,
      brokerChoice: brokers[0]?.id ?? NEW,
      newBrokerName: "",
      category: cats[0]!,
      ticker: "",
      name: "",
      currency: market === "BR" ? "BRL" : "USD",
      country: market === "BR" ? "BR" : "US",
      exchange: "",
      type: initialType ?? "BUY",
      date: today,
      quantity: "",
      unitPrice: "",
      amount: "",
      fees: "",
      taxes: "",
      factor: "",
      fxRate: "",
      accountId: "",
      notes: "",
    },
  });
  const v = watch();
  const isNewAsset = !fixed && (v.assetChoice === NEW || assets.length === 0);
  const currency = fixed?.currency ?? (isNewAsset ? v.currency : (assets.find((a) => a.id === v.assetChoice)?.currency ?? "BRL"));
  const category = (fixed?.category ?? (isNewAsset ? v.category : assets.find((a) => a.id === v.assetChoice)?.category)) as AssetCategoryValue | undefined;
  const trackByValue = !isNewAsset && !!(fixed?.trackByValue ?? assets.find((a) => a.id === v.assetChoice)?.trackByValue);
  const byTotal = category ? isValuedByTotal(category, trackByValue) : false;
  const f = FIELDS[v.type];
  const needsFx = currency !== "BRL";

  const total = useMemo(() => {
    const q = parseMoneyInput(v.quantity ?? "");
    const p = parseMoneyInput(v.unitPrice ?? "");
    const fees = parseMoneyInput(v.fees ?? "") ?? null;
    if ((v.type === "BUY" || v.type === "SELL") && q && p) {
      const gross = q.times(p);
      return v.type === "BUY" ? gross.plus(fees ?? 0) : gross.minus(fees ?? 0);
    }
    return null;
  }, [v.quantity, v.unitPrice, v.fees, v.type]);

  const fetchFx = () =>
    startFx(async () => {
      const r = await fetchFxAction(currency, v.date);
      if (r.ok) {
        setValue("fxRate", r.data.rate);
        setFxSource(r.data.source);
        toast.success(`${r.data.source}: R$ ${r.data.rate} (${r.data.date.split("-").reverse().join("/")})`);
      } else toast.error(r.error);
    });

  const onSubmit = handleSubmit(() => {
    setServerError(null);
    clearErrors();
    const payload = {
      positionId: fixed?.positionId,
      assetId: !fixed && !isNewAsset ? v.assetChoice : undefined,
      newAsset: !fixed && isNewAsset ? { market, category: v.category, ticker: v.ticker, name: v.name || v.ticker, currency: v.currency, country: v.country, exchange: v.exchange } : undefined,
      brokerId: !fixed && v.brokerChoice !== NEW && brokers.length ? v.brokerChoice : undefined,
      newBrokerName: !fixed && (v.brokerChoice === NEW || !brokers.length) ? v.newBrokerName : undefined,
      type: v.type,
      date: v.date,
      quantity: f.quantity ? (byTotal && v.type === "BUY" && !v.quantity ? "1" : v.quantity) : undefined,
      unitPrice: f.unitPrice ? v.unitPrice : undefined,
      amount: f.amount ? v.amount : undefined,
      fees: f.fees ? v.fees : undefined,
      taxes: f.taxes ? v.taxes : undefined,
      factor: f.factor ? v.factor : undefined,
      fxRate: needsFx ? v.fxRate : undefined,
      fxSource: needsFx && v.fxRate ? fxSource : undefined,
      accountId: f.cash ? v.accountId : undefined,
      notes: v.notes,
    };
    const parsed = operationInputSchema.safeParse(payload);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] === "newAsset" ? (issue.path[1] as keyof Values) : issue.path[0] === "assetId" ? "assetChoice" : issue.path[0] === "brokerId" ? "brokerChoice" : (issue.path[0] as keyof Values);
        setError(key, { message: issue.message });
      }
      return;
    }
    start(async () => {
      const r = await recordOperationAction(payload);
      if (r.ok) {
        toast.success(r.message ?? "Registrado.");
        onDone();
        router.refresh();
      } else {
        setServerError(r.error);
      }
    });
  });

  const cashAccounts = accounts.filter((a) => a.currency === currency || a.currency === "BRL");

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <div ref={errorRef}>{serverError ? <FormMessage tone="error">{serverError}</FormMessage> : null}</div>

      {!fixed ? (
        <>
          <Field label="Ativo" htmlFor="assetChoice" error={errors.assetChoice?.message}>
            <Select id="assetChoice" {...register("assetChoice")}>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.ticker ? `${a.ticker} · ${a.name}` : a.name}
                </option>
              ))}
              <option value={NEW}>+ Novo ativo…</option>
            </Select>
          </Field>

          {isNewAsset ? (
            <fieldset className="grid gap-4 rounded-md border border-border p-4">
              <legend className="px-1 text-sm font-medium">Novo ativo</legend>
              <Field label="Categoria" htmlFor="category">
                <Select id="category" {...register("category")}>
                  {(["VARIABLE", "FIXED", "OTHER", "INTL"] as const).map((g) => {
                    const list = cats.filter((c) => ASSET_CATEGORIES[c].group === g);
                    return list.length ? (
                      <optgroup key={g} label={GROUP_LABEL[g]}>
                        {list.map((c) => (
                          <option key={c} value={c}>
                            {ASSET_CATEGORIES[c].label}
                          </option>
                        ))}
                      </optgroup>
                    ) : null;
                  })}
                </Select>
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={byTotal ? "Código (opcional)" : "Ticker / código"} htmlFor="ticker" error={errors.ticker?.message}>
                  <Input id="ticker" autoComplete="off" placeholder={market === "BR" ? "Ex.: PETR4" : "Ex.: AAPL"} {...register("ticker")} className="uppercase" />
                </Field>
                <Field label="Nome" htmlFor="name" error={errors.name?.message} hint={byTotal ? "Ex.: CDB Banco X 110% CDI venc. 2028" : undefined}>
                  <Input id="name" autoComplete="off" {...register("name")} />
                </Field>
              </div>
              {market === "INTL" ? (
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Moeda" htmlFor="currency">
                    <Select id="currency" {...register("currency")}>
                      {INTL_CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="País" htmlFor="country" error={errors.country?.message}>
                    <Input id="country" maxLength={2} {...register("country")} className="uppercase" />
                  </Field>
                  <Field label="Bolsa (opcional)" htmlFor="exchange">
                    <Input id="exchange" placeholder="NYSE, NASDAQ…" {...register("exchange")} />
                  </Field>
                </div>
              ) : (
                <Field label="Bolsa (opcional)" htmlFor="exchange">
                  <Input id="exchange" placeholder="B3" {...register("exchange")} />
                </Field>
              )}
            </fieldset>
          ) : null}

          <Field label="Corretora (custódia)" htmlFor="brokerChoice" error={errors.brokerChoice?.message}>
            {brokers.length ? (
              <Select id="brokerChoice" {...register("brokerChoice")}>
                {brokers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
                <option value={NEW}>+ Nova corretora…</option>
              </Select>
            ) : null}
          </Field>
          {v.brokerChoice === NEW || !brokers.length ? (
            <Field label="Nome da corretora" htmlFor="newBrokerName" error={errors.newBrokerName?.message}>
              <Input id="newBrokerName" list="broker-suggestions" autoComplete="off" placeholder={market === "INTL" ? "Ex.: Nomad, Avenue" : "Ex.: XP Investimentos, Nu Invest"} {...register("newBrokerName")} />
              <datalist id="broker-suggestions">
                {brokerSuggestionsFor(market).map((b) => (
                  <option key={b.name} value={b.name} />
                ))}
              </datalist>
            </Field>
          ) : null}
        </>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Operação" htmlFor="type">
          <Select id="type" {...register("type")}>
            {OPERATION_TYPES.map((t) => (
              <option key={t} value={t}>
                {OPERATION_LABEL[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Data" htmlFor="date" error={errors.date?.message}>
          <Input id="date" type="date" {...register("date")} />
        </Field>
      </div>
      {f.hint ? <p className="-mt-2 text-sm text-muted">{f.hint}</p> : null}
      {byTotal && v.type === "BUY" ? <p className="-mt-2 text-sm text-muted">Renda fixa: deixe a quantidade vazia (vale 1) e informe o valor aplicado em “Preço unitário”.</p> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {f.quantity ? (
          <Field label={f.quantity} htmlFor="quantity" error={errors.quantity?.message}>
            <Input id="quantity" inputMode="decimal" autoComplete="off" placeholder={byTotal ? "1" : "0"} {...register("quantity")} />
          </Field>
        ) : null}
        {f.unitPrice ? (
          <Field label={`${f.unitPrice} (${currency})`} htmlFor="unitPrice" error={errors.unitPrice?.message}>
            <Input id="unitPrice" inputMode="decimal" autoComplete="off" placeholder="0,00" {...register("unitPrice")} />
          </Field>
        ) : null}
        {f.amount ? (
          <Field label={`${f.amount} (${currency})`} htmlFor="amount" error={errors.amount?.message}>
            <Input id="amount" inputMode="decimal" autoComplete="off" placeholder="0,00" {...register("amount")} />
          </Field>
        ) : null}
        {f.factor ? (
          <Field label="Fator" htmlFor="factor" error={errors.factor?.message}>
            <Input id="factor" inputMode="decimal" autoComplete="off" placeholder="2" {...register("factor")} />
          </Field>
        ) : null}
        {f.fees ? (
          <Field label={`Taxas e custos (${currency})`} htmlFor="fees" error={errors.fees?.message}>
            <Input id="fees" inputMode="decimal" autoComplete="off" placeholder="0,00" {...register("fees")} />
          </Field>
        ) : null}
        {f.taxes ? (
          <Field label={`Impostos retidos (${currency})`} htmlFor="taxes" error={errors.taxes?.message}>
            <Input id="taxes" inputMode="decimal" autoComplete="off" placeholder="0,00" {...register("taxes")} />
          </Field>
        ) : null}
      </div>
      {total ? (
        <p className="-mt-1 text-sm text-muted tabular">
          {v.type === "BUY" ? "Total da compra" : "Valor líquido da venda"}: <span className="text-foreground">{formatMoney(total, currency)}</span>
        </p>
      ) : null}

      {needsFx ? (
        <Field label={`Câmbio da data (R$ por 1 ${currency})`} htmlFor="fxRate" error={errors.fxRate?.message} hint="Guardado com a operação para separar variação do ativo e efeito cambial.">
          <div className="flex gap-2">
            <Input id="fxRate" inputMode="decimal" autoComplete="off" placeholder="5,0000" {...register("fxRate", { onChange: () => setFxSource("Manual") })} />
            <Button type="button" variant="outline" onClick={fetchFx} disabled={fxPending}>
              <RefreshCw className={fxPending ? "animate-spin" : ""} />
              PTAX
            </Button>
          </div>
        </Field>
      ) : null}

      {f.cash ? (
        <Field label="Movimentar conta (opcional)" htmlFor="accountId" hint="Debita compras e credita vendas e proventos na conta. Aplicação não conta como despesa.">
          <Select id="accountId" {...register("accountId")}>
            <option value="">Não movimentar conta</option>
            {cashAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.institutionName} · {a.name} ({a.currency})
              </option>
            ))}
          </Select>
        </Field>
      ) : null}

      <Field label="Observações (opcional)" htmlFor="notes">
        <Textarea id="notes" {...register("notes")} />
      </Field>

      <div className="flex justify-end gap-2 border-t border-border pt-5">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Registrando…" : "Registrar operação"}
        </Button>
      </div>
    </form>
  );
}
