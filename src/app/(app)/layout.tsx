import { cookies } from "next/headers";
import { requireSession } from "@/modules/auth";
import { AppShell } from "@/components/layout/app-shell";
import { SIDEBAR_COOKIE } from "@/components/layout/sidebar-cookie";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const collapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === "closed";
  return (
    <AppShell initialCollapsed={collapsed} userLabel={session.user.name ?? session.user.email}>
      {children}
    </AppShell>
  );
}
