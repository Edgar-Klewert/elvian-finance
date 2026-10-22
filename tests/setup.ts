// Ambiente de teste: banco separado e segredos descartáveis.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://pfh:devpass@localhost:5432/pfh_test";
process.env.APP_URL ??= "http://localhost:3000";
process.env.ALLOWED_USER_EMAIL = "owner@example.test";
process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef0123456789";
process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.LOG_LEVEL = "silent";
