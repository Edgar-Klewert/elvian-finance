import type { Db } from "@/lib/db";

/** Único ponto de acesso a dados do módulo de autenticação. */
export function authRepository(db: Db) {
  return {
    findUserByEmail: (email: string) => db.user.findUnique({ where: { email } }),
    findUserById: (id: string) => db.user.findUnique({ where: { id } }),
    countUsers: () => db.user.count(),

    findSession: (id: string) =>
      db.session.findUnique({
        where: { id },
        include: { user: { select: { id: true, email: true, name: true, passwordVersion: true, totpEnabledAt: true } } },
      }),
    createSession: (data: {
      id: string;
      userId: string;
      passwordVersion: number;
      pendingTotp: boolean;
      userAgent: string | null;
      ipHash: string | null;
      expiresAt: Date;
      idleExpiresAt: Date;
      lastUsedAt: Date;
    }) => db.session.create({ data }),
    touchSession: (id: string, data: { idleExpiresAt: Date; lastUsedAt: Date }) =>
      db.session.update({ where: { id }, data }),
    deleteSession: (id: string) => db.session.deleteMany({ where: { id } }),
    deleteSessionOfUser: (userId: string, id: string) => db.session.deleteMany({ where: { id, userId } }),
    deleteOtherSessions: (userId: string, keepId: string) =>
      db.session.deleteMany({ where: { userId, NOT: { id: keepId } } }),
    deleteAllSessions: (userId: string) => db.session.deleteMany({ where: { userId } }),
    listSessions: (userId: string, now: Date) =>
      db.session.findMany({
        where: { userId, pendingTotp: false, expiresAt: { gt: now }, idleExpiresAt: { gt: now } },
        orderBy: { lastUsedAt: "desc" },
        select: { id: true, userAgent: true, ipHash: true, createdAt: true, lastUsedAt: true, expiresAt: true },
      }),
    purgeExpiredSessions: (now: Date) =>
      db.session.deleteMany({ where: { OR: [{ expiresAt: { lte: now } }, { idleExpiresAt: { lte: now } }] } }),

    audit: (entry: { userId?: string | null; action: string; entity?: string; entityId?: string; ipHash?: string | null; metadata?: object }) =>
      db.auditLog.create({ data: { ...entry, metadata: entry.metadata ?? undefined } }),
  };
}

export type AuthRepository = ReturnType<typeof authRepository>;
