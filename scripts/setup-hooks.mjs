// Liga os hooks do repositório (.githooks) — roda sozinho no `pnpm install`. Fora de um repositório Git, não faz nada.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
if (existsSync(".git") && existsSync(".githooks")) {
  try {
    execFileSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "ignore" });
  } catch {
    /* git indisponível: ignora */
  }
}
