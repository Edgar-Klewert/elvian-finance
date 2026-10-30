/**
 * Cria o único usuário desta instalação (ou redefine a senha com --reset-password).
 *
 *   pnpm user:create
 *   pnpm user:create --reset-password
 *
 * A senha é lida do terminal sem eco. Também aceita PFH_PASSWORD no ambiente (útil em Docker).
 */
import "dotenv/config";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { db } from "../src/lib/db";
import { env } from "../src/lib/env";
import { AppError } from "../src/lib/errors";
import { passwordSchema } from "../src/modules/auth/domain/policy";
import { createOwner, resetOwnerPassword } from "../src/modules/auth/service";

function ask(question: string, hidden = false): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    });
    muted = hidden;
  });
}

async function readPassword(): Promise<string> {
  if (process.env.PFH_PASSWORD) return process.env.PFH_PASSWORD;
  const p1 = await ask("Senha: ", true);
  const p2 = await ask("Repita a senha: ", true);
  if (p1 !== p2) throw new Error("As senhas não conferem.");
  return p1;
}

async function main() {
  const { ALLOWED_USER_EMAIL } = env();
  const reset = process.argv.includes("--reset-password");
  console.log(`Usuário autorizado: ${ALLOWED_USER_EMAIL}`);

  const password = await readPassword();
  const check = passwordSchema.safeParse(password);
  if (!check.success) throw new Error(check.error.issues.map((i) => i.message).join("; "));

  if (reset) {
    await resetOwnerPassword(db, ALLOWED_USER_EMAIL, password);
    console.log("Senha redefinida. Todas as sessões foram encerradas.");
  } else {
    const name = process.env.PFH_NAME ?? (await ask("Nome (opcional): "));
    await createOwner(db, { email: ALLOWED_USER_EMAIL, name: name || undefined, password }, ALLOWED_USER_EMAIL);
    console.log("Usuário criado. Entre em", env().APP_URL + "/login");
  }
}

main()
  .catch((e) => {
    console.error("Erro:", e instanceof Error ? e.message : e);
    // 2 = o usuário já existe (o setup trata como sucesso); 1 = qualquer outra falha
    process.exitCode = e instanceof AppError && e.code === "EXISTS" ? 2 : 1;
  })
  .finally(() => db.$disconnect());
