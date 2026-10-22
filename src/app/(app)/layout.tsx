import { requireSession } from "@/modules/auth";
import { Sidebar } from "@/components/layout/sidebar";
import { HeaderControls } from "@/components/layout/header-controls";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  return (
    <div className="flex min-h-dvh">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-end border-b border-border bg-background/85 px-4 backdrop-blur sm:px-8">
          <HeaderControls userLabel={session.user.name ?? session.user.email} />
        </header>
        <main id="conteudo" className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 sm:px-8 sm:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
