export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-md bg-brass font-[family-name:var(--font-figure)] text-xl font-semibold text-[#10232a]">P</span>
          <span className="font-semibold">Personal Finance Hub</span>
        </div>
        <div className="max-w-md">
          <p className="font-[family-name:var(--font-figure)] text-[44px] leading-[1.08] font-medium tracking-tight">
            Ativos menos passivos. Tudo num só lugar.
          </p>
          <p className="mt-5 text-sidebar-muted">
            Contas, investimentos no Brasil e no exterior, cartões e dívidas, calculados a partir do que você registra.
          </p>
        </div>
        <LedgerLines />
      </section>
      <section className="flex items-center justify-center px-6 py-12">{children}</section>
    </main>
  );
}

/** Linhas de livro-razão como textura; puramente decorativas. */
function LedgerLines() {
  return (
    <svg aria-hidden className="h-24 w-full text-sidebar-active" viewBox="0 0 400 96" preserveAspectRatio="none">
      {Array.from({ length: 6 }, (_, i) => (
        <line key={i} x1="0" x2="400" y1={8 + i * 16} y2={8 + i * 16} stroke="currentColor" strokeWidth="1" />
      ))}
      <line x1="300" x2="300" y1="0" y2="96" stroke="var(--brass)" strokeOpacity=".45" strokeWidth="1" />
    </svg>
  );
}
