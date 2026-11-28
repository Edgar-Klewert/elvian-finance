"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAVIGATION, type NavItem } from "./navigation";

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <ul className="grid gap-0.5">
      {NAVIGATION.map((item) => (
        <NavEntry key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
      ))}
    </ul>
  );
}

function NavEntry({ item, pathname, onNavigate, nested }: { item: NavItem; pathname: string; onNavigate?: () => void; nested?: boolean }) {
  const active = isActive(pathname, item.href);
  const exact = pathname === item.href;
  const Icon = item.icon;
  return (
    <li>
      <Link
        href={item.children ? item.children[0]!.href : item.href}
        onClick={onNavigate}
        aria-current={exact || (active && !item.children) ? "page" : undefined}
        className={cn(
          "group flex items-center gap-3 rounded-md px-3 text-[14px] text-sidebar-foreground/85 transition-colors hover:bg-sidebar-active hover:text-sidebar-foreground",
          nested ? "h-8 pl-10 text-[13.5px]" : "h-9",
          active && !item.children && "bg-sidebar-active text-sidebar-foreground",
          active && item.children && "text-sidebar-foreground",
        )}
      >
        {!nested ? (
          <Icon className={cn("size-[17px] shrink-0 text-sidebar-muted group-hover:text-sidebar-foreground", active && "text-brass")} aria-hidden />
        ) : null}
        <span className="truncate">{item.label}</span>
        {active && !item.children ? <span className="ml-auto h-4 w-0.5 rounded-full bg-brass" aria-hidden /> : null}
      </Link>
      {item.children && active ? (
        <ul className="mt-0.5 grid gap-0.5">
          {item.children.map((c) => (
            <NavEntry key={c.href} item={c} pathname={pathname} onNavigate={onNavigate} nested />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Brand() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5 px-3">
      <span className="grid size-8 place-items-center rounded-md bg-brass font-[family-name:var(--font-figure)] text-lg font-semibold text-[#10232a]">
        P
      </span>
      <span className="leading-tight">
        <span className="block text-[14px] font-semibold text-sidebar-foreground">Personal Finance Hub</span>
        <span className="block text-xs text-sidebar-muted">Uso pessoal</span>
      </span>
    </Link>
  );
}

export function Sidebar({ collapsed = false }: { collapsed?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <aside className={cn("sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 overflow-y-auto bg-sidebar py-5 pr-3 pl-3", collapsed ? "lg:hidden" : "lg:flex")} aria-hidden={collapsed || undefined}>
        <Brand />
        <nav aria-label="Principal">
          <NavLinks pathname={pathname} />
        </nav>
      </aside>

      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed top-3 left-3 z-30 grid size-10 place-items-center rounded-md border border-border bg-surface lg:hidden"
        aria-label="Abrir menu"
        aria-expanded={open}
      >
        <Menu className="size-5" />
      </button>

      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-black/50" aria-label="Fechar menu" onClick={() => setOpen(false)} />
          <aside className="relative flex h-full w-72 flex-col gap-6 overflow-y-auto bg-sidebar px-3 py-5">
            <div className="flex items-center justify-between">
              <Brand />
              <button type="button" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-md text-sidebar-foreground" aria-label="Fechar menu">
                <X className="size-5" />
              </button>
            </div>
            <nav aria-label="Principal">
              <NavLinks pathname={pathname} onNavigate={() => setOpen(false)} />
            </nav>
          </aside>
        </div>
      ) : null}
    </>
  );
}
