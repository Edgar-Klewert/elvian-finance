"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { runAction } from "@/lib/action";
import { AppError } from "@/lib/errors";
import { isIsoDate } from "@/lib/dates";
import { consumeRateLimit } from "@/lib/rate-limit";
import * as svc from "./service";
import * as alerts from "./alerts";
import * as allocation from "./allocation";

const refresh = () => {
  revalidatePath("/investimentos", "layout");
  revalidatePath("/contas", "layout");
  revalidatePath("/movimentacoes");
  revalidatePath("/receitas-despesas");
  revalidatePath("/dashboard");
};

export async function recordOperationAction(input: unknown) {
  const r = await runAction("investment.record", (userId) => svc.recordOperation(db, userId, input), "Operação registrada.");
  if (r.ok) refresh();
  return r;
}

export async function deleteOperationAction(id: string) {
  const r = await runAction("investment.delete", (userId) => svc.deleteOperation(db, userId, String(id)), "Operação excluída.");
  if (r.ok) refresh();
  return r;
}

export async function setManualPriceAction(input: unknown) {
  const r = await runAction(
    "investment.price",
    async (userId) => {
      const out = await svc.setManualPrice(db, userId, input);
      await alerts.checkAlerts(db, userId);
      return out;
    },
    "Preço atualizado.",
  );
  if (r.ok) refresh();
  return r;
}

export async function refreshQuotesAction(market: "BR" | "INTL") {
  const r = await runAction("investment.refresh", async (userId) => {
    // Limite próprio para respeitar as cotas gratuitas dos provedores
    await consumeRateLimit(db, `quotes:${userId}`, { limit: 6, windowSeconds: 10 * 60 });
    const out = await svc.refreshQuotes(db, userId, market === "INTL" ? "INTL" : "BR");
    await alerts.checkAlerts(db, userId);
    return out;
  });
  if (r.ok) refresh();
  return r;
}

/** Busca o câmbio (PTAX) de uma data para preencher o formulário. */
export async function fetchFxAction(base: string, date: string) {
  return runAction("investment.fx", async () => {
    if (!/^[A-Z]{3}$/.test(base) || !isIsoDate(date)) throw new AppError("INVALID", "Moeda ou data inválida.");
    const fx = await svc.getFxForDate(db, base, date);
    if (!fx) throw new AppError("FX_UNAVAILABLE", "Não foi possível obter o câmbio dessa data. Informe manualmente.");
    return { rate: fx.rate.toFixed(4).replace(".", ","), date: fx.date, source: fx.source };
  });
}

export async function addNoteAction(input: unknown) {
  const r = await runAction("investment.note", async (userId) => (await svc.addNote(db, userId, input)).id, "Nota salva.");
  if (r.ok) revalidatePath("/investimentos", "layout");
  return r;
}

export async function deleteNoteAction(id: string) {
  const r = await runAction("investment.note.delete", (userId) => svc.deleteNote(db, userId, String(id)), "Nota excluída.");
  if (r.ok) revalidatePath("/investimentos", "layout");
  return r;
}

export async function createBrokerAction(input: unknown) {
  const r = await runAction("investment.broker", async (userId) => (await svc.createBroker(db, userId, input)).id, "Corretora cadastrada.");
  if (r.ok) refresh();
  return r;
}

export async function renameBrokerAction(id: string, input: unknown) {
  const r = await runAction("investment.broker.rename", (userId) => svc.renameBroker(db, userId, String(id), input), "Corretora renomeada.");
  if (r.ok) refresh();
  return r;
}

const refreshAlerts = () => {
  revalidatePath("/investimentos/alertas");
  revalidatePath("/dashboard");
};

export async function createAlertAction(input: unknown) {
  const r = await runAction("alert.create", async (userId) => (await alerts.createAlert(db, userId, input)).id, "Alerta criado.");
  if (r.ok) refreshAlerts();
  return r;
}

export async function deleteAlertAction(id: string) {
  const r = await runAction("alert.delete", (userId) => alerts.deleteAlert(db, userId, String(id)), "Alerta excluído.");
  if (r.ok) refreshAlerts();
  return r;
}

export async function reactivateAlertAction(id: string) {
  const r = await runAction("alert.reactivate", (userId) => alerts.reactivateAlert(db, userId, String(id)), "Alerta reativado.");
  if (r.ok) refreshAlerts();
  return r;
}

export async function dismissAlertAction(id: string) {
  const r = await runAction("alert.dismiss", (userId) => alerts.dismissAlert(db, userId, String(id)));
  if (r.ok) refreshAlerts();
  return r;
}

export async function setAllocationTargetsAction(input: unknown) {
  const r = await runAction("allocation.targets", (userId) => allocation.setTargets(db, userId, input), "Metas salvas.");
  if (r.ok) revalidatePath("/investimentos/alocacao");
  return r;
}
