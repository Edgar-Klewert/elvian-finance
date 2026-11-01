import type { Db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { DEFAULT_CATEGORIES } from "./domain/defaults";
import { categoryInputSchema, categoryRenameSchema } from "./schemas";

export interface CategoryNode {
  id: string;
  name: string;
  kind: "INCOME" | "EXPENSE";
  color: string | null;
  archived: boolean;
  children: { id: string; name: string; archived: boolean }[];
}

/** Cria as categorias padrão na primeira vez (idempotente). */
export async function ensureDefaultCategories(db: Db, userId: string) {
  if ((await db.category.count({ where: { userId } })) > 0) return;
  await db.$transaction(async (tx) => {
    for (const c of DEFAULT_CATEGORIES) {
      const parent = await tx.category.create({ data: { userId, name: c.name, kind: c.kind, color: c.color } });
      if (c.children?.length) {
        await tx.category.createMany({ data: c.children.map((name) => ({ userId, name, kind: c.kind, parentId: parent.id })) });
      }
    }
  });
}

export async function listCategoryTree(db: Db, userId: string, opts: { includeArchived?: boolean } = {}): Promise<CategoryNode[]> {
  await ensureDefaultCategories(db, userId);
  const rows = await db.category.findMany({ where: { userId }, orderBy: { name: "asc" } });
  const visible = (r: { archivedAt: Date | null }) => opts.includeArchived || !r.archivedAt;
  return rows
    .filter((r) => !r.parentId && visible(r))
    .map((p) => ({
      id: p.id,
      name: p.name,
      kind: p.kind,
      color: p.color,
      archived: !!p.archivedAt,
      children: rows.filter((c) => c.parentId === p.id && visible(c)).map((c) => ({ id: c.id, name: c.name, archived: !!c.archivedAt })),
    }))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, "pt-BR"));
}

/**
 * Valida que a categoria pertence ao usuário, está ativa e é do tipo certo
 * (categoria de despesa não pode ir num lançamento de entrada).
 */
export async function assertCategoryUsable(db: Db, userId: string, categoryId: string, kind: "INCOME" | "EXPENSE") {
  const c = await db.category.findFirst({ where: { id: categoryId, userId } });
  if (!c) throw new AppError("NOT_FOUND", "Categoria não encontrada.", 404);
  if (c.kind !== kind) throw new AppError("WRONG_KIND", kind === "INCOME" ? "Escolha uma categoria de receita." : "Escolha uma categoria de despesa.");
  if (c.archivedAt) throw new AppError("ARCHIVED", "Esta categoria está arquivada.");
  return c;
}

export async function createCategory(db: Db, userId: string, raw: unknown) {
  const input = categoryInputSchema.parse(raw);
  if (input.parentId) {
    const parent = await db.category.findFirst({ where: { id: input.parentId, userId } });
    if (!parent) throw new AppError("NOT_FOUND", "Categoria principal não encontrada.", 404);
    if (parent.parentId) throw new AppError("DEPTH", "Subcategorias não podem ter subcategorias.");
    if (parent.kind !== input.kind) throw new AppError("WRONG_KIND", "A subcategoria deve ser do mesmo tipo da categoria principal.");
  }
  const dup = await db.category.findFirst({
    where: { userId, kind: input.kind, parentId: input.parentId, name: { equals: input.name, mode: "insensitive" }, archivedAt: null },
  });
  if (dup) throw new AppError("DUPLICATE", "Já existe uma categoria com esse nome aqui.");
  return db.category.create({ data: { userId, name: input.name, kind: input.kind, parentId: input.parentId, color: input.color } });
}

export async function renameCategory(db: Db, userId: string, raw: unknown) {
  const input = categoryRenameSchema.parse(raw);
  const c = await db.category.findFirst({ where: { id: input.id, userId } });
  if (!c) throw new AppError("NOT_FOUND", "Categoria não encontrada.", 404);
  await db.category.update({ where: { id: c.id }, data: { name: input.name } });
}

/** Arquivar mantém o histórico dos lançamentos; a categoria só some das opções. */
export async function setCategoryArchived(db: Db, userId: string, id: string, archived: boolean) {
  const c = await db.category.findFirst({ where: { id, userId } });
  if (!c) throw new AppError("NOT_FOUND", "Categoria não encontrada.", 404);
  await db.category.updateMany({
    where: { userId, OR: [{ id }, ...(c.parentId ? [] : [{ parentId: id }])] },
    data: { archivedAt: archived ? new Date() : null },
  });
}
