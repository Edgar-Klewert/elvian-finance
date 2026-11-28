"use client";

import { useCallback, useEffect, useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Sidebar } from "./sidebar";
import { HeaderControls } from "./header-controls";

import { SIDEBAR_COOKIE } from "./sidebar-cookie";

/**
 * Estrutura das páginas autenticadas. No computador, a barra lateral pode ser recolhida
 * (botão no topo ou Ctrl+B); a escolha fica num cookie, então a página já abre do jeito certo.
 */
export function AppShell({
  initialCollapsed,
  userLabel,
  children,
}: {
  initialCollapsed: boolean;
  userLabel: string;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = useCallback(() => setCollapsed((c) => !c), []);
  useEffect(() => {
    document.cookie = `${SIDEBAR_COOKIE}=${collapsed ? "closed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  }, [collapsed]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  return (
    <div className="flex min-h-dvh">
      <Sidebar collapsed={collapsed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-background/85 px-4 backdrop-blur sm:px-8">
          <button
            type="button"
            onClick={toggle}
            className="hidden size-9 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-foreground lg:grid"
            aria-label={
              collapsed ? "Mostrar menu lateral" : "Esconder menu lateral"
            }
            aria-expanded={!collapsed}
            title={`${collapsed ? "Mostrar" : "Esconder"} menu (Ctrl+B)`}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-5" />
            ) : (
              <PanelLeftClose className="size-5" />
            )}
          </button>
          <span className="lg:hidden" />
          <HeaderControls userLabel={userLabel} />
        </header>
        <main
          id="conteudo"
          className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 sm:px-8 sm:py-10"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
