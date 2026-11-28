#!/usr/bin/env node
/**
 * Verificação de segurança antes de commit/push: impede que segredos e dados pessoais
 * cheguem ao repositório.
 *
 *   node scripts/check-seguranca.mjs            # todos os arquivos versionados
 *   node scripts/check-seguranca.mjs --staged   # só o que está no commit (usado no pre-commit)
 *
 * Procura:
 *  - arquivos que nunca devem ser versionados (.env, private/, PDFs, planilhas, backups…);
 *  - os valores reais do seu .env (tokens, chaves, senhas, URL do banco);
 *  - os termos pessoais listados em private/identificadores.txt (um por linha: nome, e-mail,
 *    CPF, número de conta, finais de cartão…). Esse arquivo também fica fora do Git;
 *  - padrões comuns: chave privada, CPF, número de cartão válido, chaves de API em URLs.
 * Nunca imprime o valor encontrado inteiro.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const staged = process.argv.includes("--staged");
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const files = (staged ? git("diff", "--cached", "--name-only", "--diff-filter=ACMR") : git("ls-files")).split("\n").filter(Boolean);
const read = (f) => {
  try {
    return staged ? git("show", `:${f}`) : readFileSync(f, "utf8");
  } catch {
    return "";
  }
};

const FORBIDDEN_PATH = [/(^|\/)\.env$/, /(^|\/)\.env\.(?!example$)[^/]+$/, /^private\//, /^backups\//, /\.(pdf|ofx|qfx|xlsx?|zip|dump|backup|bak|age|sqlite3?|db|pem|key|p12|pfx)$/i, /(?<!\.example)\.csv$/i];
const SKIP_CONTENT = [/^pnpm-lock\.yaml$/, /\.(png|jpe?g|gif|webp|ico|woff2?|ttf)$/i, /^scripts\/check-seguranca\.mjs$/];

// Valores reais do .env (só os sensíveis e longos o bastante para não dar falso positivo)
const secrets = [];
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"#\r\n]*)"?\s*$/);
    if (!m) continue;
    const [, key, value] = m;
    if (!/(TOKEN|KEY|SECRET|PASSWORD|DATABASE_URL|EMAIL)/.test(key)) continue;
    // Da URL do banco, o segredo é a senha.
    const secret = key.includes("DATABASE_URL") ? (value.match(/^[a-z]+:\/\/[^:]+:([^@]+)@/)?.[1] ?? "") : value;
    if (secret.length < 8 || /troque|exemplo|example|changeme|^voce@/i.test(secret)) continue;
    secrets.push({ label: `valor de ${key} do .env`, value: secret });
  }
}
// Termos pessoais (fora do Git)
if (existsSync("private/identificadores.txt")) {
  for (const raw of readFileSync("private/identificadores.txt", "utf8").split(/\r?\n/)) {
    const v = raw.trim();
    if (v.length >= 4 && !v.startsWith("#")) secrets.push({ label: "termo pessoal (private/identificadores.txt)", value: v, ci: true });
  }
}

// Números de cartão de teste publicados pelas bandeiras (não são dados reais).
const TEST_CARDS = new Set(["4111111111111111", "4242424242424242", "5555555555554444", "5105105105105100", "378282246310005", "6011111111111117"]);
const luhn = (digits) => {
  let s = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    s += d;
  }
  return s % 10 === 0;
};
const PATTERNS = [
  { label: "chave privada", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: "CPF", re: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/ },
  { label: "chave de API em URL", re: /[?&](api_?key|token|access_token)=[A-Za-z0-9_\-]{16,}/i },
  { label: "token Bearer", re: /Bearer\s+[A-Za-z0-9._\-]{24,}/ },
  { label: "chave AWS", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "número de cartão", re: /\b(?:\d[ -]?){15,18}\d\b/, check: (m) => luhn(m.replace(/\D/g, "")) && !/^(\d)\1+$/.test(m.replace(/\D/g, "")) && !TEST_CARDS.has(m.replace(/\D/g, "")) },
];

const mask = (v) => (v.length <= 6 ? "***" : `${v.slice(0, 3)}…${v.slice(-2)}`);
const problems = [];
for (const f of files) {
  if (FORBIDDEN_PATH.some((re) => re.test(f))) problems.push(`${f}: este tipo de arquivo não deve ser versionado`);
  if (SKIP_CONTENT.some((re) => re.test(f))) continue;
  const text = read(f);
  if (!text || text.includes("\u0000")) continue;
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    for (const s of secrets) {
      if (s.ci ? line.toLowerCase().includes(s.value.toLowerCase()) : line.includes(s.value)) problems.push(`${f}:${i + 1}: ${s.label} (${mask(s.value)})`);
    }
    for (const p of PATTERNS) {
      const m = line.match(p.re);
      if (m && (!p.check || p.check(m[0])) && !/\[DEMO\]|exemplo|example|fictíci/i.test(line)) problems.push(`${f}:${i + 1}: possível ${p.label} (${mask(m[0])})`);
    }
  });
}

if (problems.length) {
  console.error("\n✖ Verificação de segurança: encontrei dados que não devem ir para o Git.\n");
  for (const p of problems.slice(0, 50)) console.error("  - " + p);
  if (problems.length > 50) console.error(`  … e mais ${problems.length - 50}.`);
  console.error("\nRemova do commit (git restore --staged <arquivo>) ou mova para private/. Nada foi enviado.\n");
  process.exit(1);
}
console.log(`✔ Verificação de segurança: ${files.length} arquivo(s) conferido(s), nenhum segredo ou dado pessoal encontrado.`);
