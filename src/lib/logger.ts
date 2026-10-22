import pino from "pino";

/**
 * Logger com redação: campos com valores financeiros ou segredos
 * nunca chegam aos logs, mesmo se passados por engano.
 */
export const REDACTED_KEYS = [
  "password", "newPassword", "currentPassword", "passwordHash", "token", "sessionToken",
  "totp", "code", "secret", "totpSecretEnc", "recoveryCodes",
  "amount", "balance", "price", "quantity", "value", "total", "limit",
  "accountNumber", "agency", "cookie", "authorization",
];

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: {
    paths: [...REDACTED_KEYS, ...REDACTED_KEYS.map((k) => `*.${k}`), "req.headers.cookie", "req.headers.authorization"],
    censor: "[redacted]",
  },
  base: undefined,
});
