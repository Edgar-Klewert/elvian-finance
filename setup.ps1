# Personal Finance Hub - configuração local (Windows / PowerShell)
# Uso:  powershell -ExecutionPolicy Bypass -File .\setup.ps1
# Pode ser rodado de novo com segurança: pula o que já estiver pronto.

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Etapa($t) { Write-Host ""; Write-Host "==> $t" -ForegroundColor Cyan }
function Falha($t) { Write-Host ""; Write-Host "ERRO: $t" -ForegroundColor Red; Read-Host "Pressione Enter para sair"; exit 1 }
function Tem($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

# 1. Node e pnpm
Etapa "Verificando Node.js"
if (-not (Tem "node")) { Falha "Node.js não encontrado. Instale com: winget install OpenJS.NodeJS.LTS  e reabra o terminal." }
Write-Host "Node $(node -v)"

if (-not (Tem "pnpm")) {
  Etapa "Instalando pnpm"
  npm install -g pnpm
  if ($LASTEXITCODE -ne 0) { Falha "Não foi possível instalar o pnpm." }
  $env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")
}
Write-Host "pnpm $(pnpm -v)"

# 2. .env (antes das dependências: o prisma generate lê o .env)
if (Test-Path ".env") {
  Etapa ".env já existe - mantendo o atual"
} else {
  Etapa "Criando .env com segredos gerados"
  $email = Read-Host "Seu e-mail (será o único usuário autorizado)"
  if ($email -notmatch "^[^@\s]+@[^@\s]+\.[^@\s]+$") { Falha "E-mail inválido." }
  $dbPass  = node -e "console.log(require('crypto').randomBytes(18).toString('hex'))"
  $session = node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
  $encKey  = node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  $conteudo = @"
POSTGRES_USER=pfh
POSTGRES_PASSWORD=$dbPass
POSTGRES_DB=pfh
DATABASE_URL="postgresql://pfh:$dbPass@localhost:5432/pfh"
TEST_DATABASE_URL="postgresql://pfh:$dbPass@localhost:5432/pfh_test"
APP_URL="http://localhost:3000"
ALLOWED_USER_EMAIL="$($email.Trim().ToLower())"
SESSION_SECRET="$session"
ENCRYPTION_KEY="$encKey"
LOG_LEVEL=info
"@
  [IO.File]::WriteAllText("$PWD\.env", $conteudo)
  Write-Host ".env criado."
}

# 3. Dependências
Etapa "Instalando dependências (pode levar alguns minutos)"
pnpm install
if ($LASTEXITCODE -ne 0) { Falha "pnpm install falhou. Veja a mensagem acima." }

# 4. Banco (Docker)
Etapa "Subindo o banco PostgreSQL no Docker"
if (-not (Tem "docker")) { Falha "Docker não encontrado. Instale e abra o Docker Desktop, depois rode este script de novo." }
# Comandos externos escrevem avisos no stderr; não devem derrubar o script.
$ErrorActionPreference = "Continue"
$null = docker info 2>&1
if ($LASTEXITCODE -ne 0) { Falha "O Docker Desktop não está rodando. Abra-o, espere ficar 'Engine running' e rode este script de novo. Se ele não iniciar, rode 'wsl --update' e reinicie o computador." }
docker compose -f docker-compose.dev.yml up -d
if ($LASTEXITCODE -ne 0) { Falha "Não foi possível subir o banco." }

Write-Host "Aguardando o banco ficar pronto..."
$pronto = $false
for ($i = 0; $i -lt 30; $i++) {
  $null = docker compose -f docker-compose.dev.yml exec -T db pg_isready -U pfh 2>&1
  if ($LASTEXITCODE -eq 0) { $pronto = $true; break }
  Start-Sleep -Seconds 2
}
if (-not $pronto) { Falha "O banco não respondeu em 60 segundos." }

# 5. Migrations
Etapa "Criando as tabelas"
pnpm db:deploy
if ($LASTEXITCODE -ne 0) { Falha "pnpm db:deploy falhou. Veja a mensagem acima." }

# 6. Usuário
Etapa "Criando seu usuário"
Write-Host "Senha: pelo menos 12 caracteres, maiúsculas e minúsculas, e um número ou símbolo."
pnpm user:create
if ($LASTEXITCODE -eq 2) { Write-Host "O usuário já existia - seguindo." -ForegroundColor Yellow }
elseif ($LASTEXITCODE -ne 0) { Falha "Não foi possível criar o usuário (veja o motivo acima). Rode o script de novo para tentar outra senha." }

# 7. App
Etapa "Iniciando o app em http://localhost:3000  (Ctrl+C para parar)"
pnpm dev
