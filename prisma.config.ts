import "dotenv/config";
import { defineConfig } from "prisma/config";

// DATABASE_URL é opcional aqui para que `prisma generate` (rodado no pnpm install)
// funcione antes de o .env existir. Comandos de migration falham com mensagem clara sem ele.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed/index.ts",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? "",
  },
});
