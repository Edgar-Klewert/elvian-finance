/**
 * Alertas de preço. Disparam quando uma cotação registrada depois da criação do alerta atinge o alvo
 * (atualização automática, botão "Atualizar cotações" ou preço manual). Nunca usam preço estimado.
 */
import { z } from "zod";
import type { Db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { D, Decimal, formatMoney, parseMoneyInput } from "@/lib/money";
import { idString, moneyString, optionalText } from "@/lib/form-schemas";

export const alertInputSchema = z.object({
  assetId: idString,
  direction: z.enum(["ABOVE", "BELOW"]),
  price: moneyString(),
  note: optionalText(200),
});

export const hit = (direction: "ABOVE" | "BELOW", price: Decimal, target: Decimal) => (direction === "ABOVE" ? price.gte(target) : price.lte(target));

async function latestQuote(db: Db | Prisma.TransactionClient, assetId: string) {
  return db.priceQuote.findFirst({ where: { assetId }, orderBy: { asOf: "desc" } });
}

export async function createAlert(db: Db, userId: string, raw: unknown) {
  const i = alertInputSchema.parse(raw);
  const asset = await db.asset.findFirst({ where: { id: i.assetId, userId } });
  if (!asset) throw new AppError("NOT_FOUND", "Ativo não encontrado.", 404);
  const target = parseMoneyInput(i.price)!;
  const q = await latestQuote(db, asset.id);
  if (q && hit(i.direction, D(q.price), target)) {
    throw new AppError(
      "ALREADY_HIT",
      `A cotação atual (${formatMoney(D(q.price), asset.currency)}) já está ${i.direction === "ABOVE" ? "acima" : "abaixo"} de ${formatMoney(target, asset.currency)}.`,
    );
  }
  return db.priceAlert.create({ data: { userId, assetId: asset.id, direction: i.direction, price: new Prisma.Decimal(target.toFixed(10)), note: i.note } });
}

async function ownedAlert(db: Db, userId: string, id: string) {
  const a = await db.priceAlert.findFirst({ where: { id, userId } });
  if (!a) throw new AppError("NOT_FOUND", "Alerta não encontrado.", 404);
  return a;
}

export async function deleteAlert(db: Db, userId: string, id: string) {
  await ownedAlert(db, userId, id);
  await db.priceAlert.delete({ where: { id } });
}

/** Volta a observar o alvo (a partir de agora). */
export async function reactivateAlert(db: Db, userId: string, id: string) {
  const a = await ownedAlert(db, userId, id);
  const q = await latestQuote(db, a.assetId);
  if (q && hit(a.direction, D(q.price), D(a.price))) throw new AppError("ALREADY_HIT", "A cotação atual ainda está além do alvo. Ajuste o preço do alerta.");
  await db.priceAlert.update({ where: { id }, data: { triggeredAt: null, triggeredPrice: null, dismissedAt: null, createdAt: new Date() } });
}

export async function dismissAlert(db: Db, userId: string, id: string) {
  await ownedAlert(db, userId, id);
  await db.priceAlert.update({ where: { id }, data: { dismissedAt: new Date() } });
}

/** Confere os alertas ativos contra a última cotação de cada ativo. Devolve quantos dispararam agora. */
export async function checkAlerts(db: Db, userId: string): Promise<number> {
  const active = await db.priceAlert.findMany({ where: { userId, triggeredAt: null } });
  let fired = 0;
  for (const a of active) {
    const q = await latestQuote(db, a.assetId);
    if (!q || q.asOf < a.createdAt) continue;
    if (hit(a.direction, D(q.price), D(a.price))) {
      await db.priceAlert.update({ where: { id: a.id }, data: { triggeredAt: q.asOf, triggeredPrice: q.price } });
      fired++;
    }
  }
  return fired;
}

export async function listAlerts(db: Db, userId: string) {
  const alerts = await db.priceAlert.findMany({
    where: { userId },
    include: { asset: { select: { id: true, ticker: true, name: true, currency: true } } },
    orderBy: [{ triggeredAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }],
  });
  return Promise.all(
    alerts.map(async (a) => {
      const q = await latestQuote(db, a.assetId);
      return {
        id: a.id,
        asset: a.asset,
        direction: a.direction,
        price: D(a.price),
        note: a.note,
        createdAt: a.createdAt,
        triggeredAt: a.triggeredAt,
        triggeredPrice: a.triggeredPrice ? D(a.triggeredPrice) : null,
        dismissed: !!a.dismissedAt,
        quote: q ? { price: D(q.price), asOf: q.asOf } : null,
      };
    }),
  );
}

/** Alertas disparados e ainda não dispensados (para o Início). */
export async function pendingAlerts(db: Db, userId: string) {
  return (await listAlerts(db, userId)).filter((a) => a.triggeredAt && !a.dismissed);
}
