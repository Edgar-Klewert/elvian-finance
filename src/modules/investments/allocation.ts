import { z } from "zod";
import type { Db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors";
import { D, Decimal, parseMoneyInput } from "@/lib/money";
import { getPortfolio } from "./service";
import { ALLOCATION_CLASSES, buildAllocation, classOf, validateTargets, type AllocationClass } from "./domain/allocation";

const pctString = z
  .string()
  .trim()
  .max(10)
  .transform((v) => (v ? v.replace("%", "").trim() : ""))
  .refine((v) => v === "" || (parseMoneyInput(v) !== null && !parseMoneyInput(v)!.isNegative()), "Percentual inválido");

export const targetsSchema = z.object(Object.fromEntries(ALLOCATION_CLASSES.map((c) => [c.key, pctString.optional().default("")])) as Record<AllocationClass, z.ZodDefault<z.ZodOptional<typeof pctString>>>);

export async function getAllocation(db: Db, userId: string, contribution?: Decimal | null) {
  const [br, intl, targets] = await Promise.all([getPortfolio(db, userId, { market: "BR" }), getPortfolio(db, userId, { market: "INTL" }), db.allocationTarget.findMany({ where: { userId } })]);
  const values: Partial<Record<AllocationClass, Decimal>> = {};
  for (const r of [...br.rows, ...intl.rows]) {
    const k = classOf(r.asset.category);
    values[k] = (values[k] ?? new Decimal(0)).plus(r.valueBRL);
  }
  const t = Object.fromEntries(targets.map((x) => [x.classKey, D(x.targetPct)])) as Partial<Record<AllocationClass, Decimal>>;
  const rows = buildAllocation(values, t, contribution);
  const total = rows.reduce((a, r) => a.plus(r.value), new Decimal(0));
  return { rows, total, hasTargets: targets.some((x) => D(x.targetPct).gt(0)), positionsAtCost: br.totals.positionsAtCost + intl.totals.positionsAtCost };
}

export async function setTargets(db: Db, userId: string, raw: unknown) {
  const i = targetsSchema.parse(raw);
  const parsed = Object.fromEntries(ALLOCATION_CLASSES.map((c) => [c.key, i[c.key] ? parseMoneyInput(i[c.key]!)! : new Decimal(0)])) as Record<AllocationClass, Decimal>;
  const problem = validateTargets(parsed);
  if (problem) throw new AppError("TARGETS", problem);
  await db.$transaction(async (tx) => {
    await tx.allocationTarget.deleteMany({ where: { userId } });
    const rows = ALLOCATION_CLASSES.filter((c) => parsed[c.key].gt(0)).map((c) => ({ userId, classKey: c.key, targetPct: new Prisma.Decimal(parsed[c.key].toFixed(4)) }));
    if (rows.length) await tx.allocationTarget.createMany({ data: rows });
    await tx.auditLog.create({ data: { userId, action: "allocation.targets", entity: "AllocationTarget", entityId: userId } });
  });
}
