"use client";

import { useRef, useEffect } from "react";
import { FormMessage } from "./form-message";

/** Mensagem de erro do servidor que rola para a vista em formulários longos. */
export function ServerError({ message }: { message: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [message]);
  return <div ref={ref}>{message ? <FormMessage tone="error">{message}</FormMessage> : null}</div>;
}

export type ActionLike = { ok: true; message?: string; data?: unknown } | { ok: false; error: string; fieldErrors?: Record<string, string[]> };
