"use client";

import { useTheme } from "next-themes";
import { Eye, EyeOff, LogOut, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/modules/auth/actions";

const HIDE_KEY = "pfh:hide-values";

export function HeaderControls({ userLabel }: { userLabel: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      const v = localStorage.getItem(HIDE_KEY) === "1";
      setHidden(v);
      document.documentElement.classList.toggle("values-hidden", v);
    } catch {
      /* armazenamento indisponível: segue com valores visíveis */
    }
  }, []);

  function toggleHidden() {
    const v = !hidden;
    setHidden(v);
    document.documentElement.classList.toggle("values-hidden", v);
    try {
      localStorage.setItem(HIDE_KEY, v ? "1" : "0");
    } catch {
      /* ignora */
    }
  }

  const dark = mounted && resolvedTheme === "dark";

  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="icon" onClick={toggleHidden} aria-pressed={hidden} aria-label={hidden ? "Mostrar valores" : "Ocultar valores"} title={hidden ? "Mostrar valores" : "Ocultar valores"}>
        {hidden ? <EyeOff /> : <Eye />}
      </Button>
      <Button variant="ghost" size="icon" onClick={() => setTheme(dark ? "light" : "dark")} aria-label={dark ? "Usar tema claro" : "Usar tema escuro"} title={dark ? "Tema claro" : "Tema escuro"}>
        {dark ? <Sun /> : <Moon />}
      </Button>
      <span className="mx-2 hidden h-6 w-px bg-border sm:block" aria-hidden />
      <span className="hidden max-w-48 truncate text-sm text-muted sm:block">{userLabel}</span>
      <form action={logoutAction}>
        <Button variant="ghost" size="sm" type="submit">
          <LogOut />
          Sair
        </Button>
      </form>
    </div>
  );
}
