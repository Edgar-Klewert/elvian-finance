import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function Pagination({ page, pages, basePath, params }: { page: number; pages: number; basePath: string; params: Record<string, string | undefined> }) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
    q.set("page", String(p));
    return `${basePath}?${q.toString()}`;
  };
  return (
    <nav aria-label="Paginação" className="mt-4 flex items-center justify-end gap-2 text-sm">
      {page > 1 ? (
        <Link href={href(page - 1)} className="flex h-9 items-center gap-1 rounded-md border border-border px-3 hover:bg-surface-2">
          <ChevronLeft className="size-4" /> Anterior
        </Link>
      ) : null}
      <span className="px-2 text-muted tabular">
        Página {page} de {pages}
      </span>
      {page < pages ? (
        <Link href={href(page + 1)} className="flex h-9 items-center gap-1 rounded-md border border-border px-3 hover:bg-surface-2">
          Próxima <ChevronRight className="size-4" />
        </Link>
      ) : null}
    </nav>
  );
}
