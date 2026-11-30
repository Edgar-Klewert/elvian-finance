import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentSession } from "@/modules/auth";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { RateLimitError } from "@/lib/errors";
import { backupToJson, exportBackup } from "@/modules/reports/backup";
import { todayIso } from "@/lib/dates";

export const dynamic = "force-dynamic";

/** Backup completo em JSON (sem senha, 2FA nem sessões). Registrado na auditoria. */
export async function GET() {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    await consumeRateLimit(db, `export:${session.user.id}`, RATE_LIMITS.import);
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message }, { status: 429 });
    throw e;
  }
  const backup = await exportBackup(db, session.user.id);
  await db.auditLog.create({ data: { userId: session.user.id, action: "export.backup", entity: "User", entityId: session.user.id } });
  return new NextResponse(backupToJson(backup), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="backup-finance-hub-${todayIso()}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
