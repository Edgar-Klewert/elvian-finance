import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireSession } from "@/modules/auth";
import { listCategoryTree } from "@/modules/categories/service";
import { CategoryManager } from "@/modules/categories/ui/category-manager";
import { PageHeader } from "@/components/layout/page-header";

export const metadata: Metadata = { title: "Categorias" };

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ arquivadas?: string }> }) {
  const { user } = await requireSession();
  const showArchived = (await searchParams).arquivadas === "1";
  const tree = await listCategoryTree(db, user.id, { includeArchived: showArchived });
  return (
    <>
      <Link href="/configuracoes" className="mb-2 inline-block text-sm text-muted hover:underline">
        Configurações
      </Link>
      <PageHeader title="Categorias" description="Categorias e subcategorias de receitas e despesas. Arquivar tira a categoria das opções sem apagar o histórico." />
      <div className="grid gap-10 lg:grid-cols-2">
        <section aria-labelledby="cat-exp">
          <h2 id="cat-exp" className="mb-3 font-semibold">
            Despesas
          </h2>
          <CategoryManager tree={tree} kind="EXPENSE" />
        </section>
        <section aria-labelledby="cat-inc">
          <h2 id="cat-inc" className="mb-3 font-semibold">
            Receitas
          </h2>
          <CategoryManager tree={tree} kind="INCOME" />
        </section>
      </div>
      <Link href={showArchived ? "?" : "?arquivadas=1"} className="mt-8 inline-block text-sm text-muted underline-offset-4 hover:underline">
        {showArchived ? "Ocultar arquivadas" : "Mostrar arquivadas"}
      </Link>
    </>
  );
}
