<#
.SYNOPSIS
    Start the NAVICANE local development stack (PostgreSQL, Redis, FastAPI, Celery worker, Vite frontend).
#>
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RepoRoot "backend"
$VenvPython = Join-Path $BackendDir ".venv\Scripts\python.exe"
$PidFile = Join-Path $RepoRoot "navicane-dev-pids.log"

if (-not (Test-Path $VenvPython)) {
    Write-Error "Backend virtual environment not found at $VenvPython. Create it and install requirements.txt first."
}
if (-not (Test-Path (Join-Path $BackendDir ".env"))) {
    Write-Error "Missing backend/.env. Copy backend/.env.example to backend/.env and configure AUTH_SECRET_KEY."
}

$NodeBin = "C:\Program Files\nodejs"
if (Test-Path $NodeBin) {
    $env:PATH = "$NodeBin;$env:PATH"
}
$NpmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $NpmCmd) {
    Write-Error "npm.cmd not found. Ensure Node.js is installed and on PATH."
}

function Test-LocalPort([int]$Port) {
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $async = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $ok = $async.AsyncWaitHandle.WaitOne(1500, $false)
        if ($ok -and $client.Connected) { $client.Close(); return $true }
        $client.Close()
        return $false
    } catch {
        return $false
    }
}

# 1. Start PostgreSQL & Redis via Docker Compose if Docker is available, otherwise start local portable Tools or verify ports
$DockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if ($DockerCmd) {
    Write-Host "[1/5] Starting PostgreSQL & Redis containers via Docker Compose..." -ForegroundColor Cyan
    Push-Location $RepoRoot
    try {
        & docker compose up -d postgres redis
        if ($LASTEXITCODE -ne 0) { throw "docker compose up failed." }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[1/5] Docker not found; checking local PostgreSQL (5432) and Redis (6379)..." -ForegroundColor Yellow
    $PgBin = Join-Path $env:USERPROFILE "Tools\pgsql\bin"
    $PgData = Join-Path $env:USERPROFILE "Tools\pgdata"
    $PgLog = Join-Path $env:USERPROFILE "Tools\pg.log"
    if ((Test-Path (Join-Path $PgBin "pg_ctl.exe")) -and (Test-Path $PgData) -and (-not (Test-LocalPort 5432))) {
        Write-Host "      Starting local PostgreSQL 16 from $PgBin..." -ForegroundColor Cyan
        & (Join-Path $PgBin "pg_ctl.exe") -D $PgData -l $PgLog -o "-h 127.0.0.1 -p 5432" start | Out-Null
    }
    $RedisExe = Join-Path $env:USERPROFILE "Tools\redis\redis-server.exe"
    if ((Test-Path $RedisExe) -and (-not (Test-LocalPort 6379))) {
        Write-Host "      Starting local Redis from $RedisExe..." -ForegroundColor Cyan
        Start-Process -FilePath $RedisExe -ArgumentList "--bind","127.0.0.1","--port","6379" -WorkingDirectory (Split-Path $RedisExe) -WindowStyle Hidden | Out-Null
    }
}

$deadline = (Get-Date).AddSeconds(45)
while (((-not (Test-LocalPort 5432)) -or (-not (Test-LocalPort 6379))) -and ((Get-Date) -lt $deadline)) {
    Start-Sleep -Seconds 1
}

if (-not (Test-LocalPort 5432)) {
    Write-Error "PostgreSQL is not reachable on 127.0.0.1:5432. Start Docker Desktop (`docker compose up -d postgres redis`) or local PostgreSQL 16."
}
if (-not (Test-LocalPort 6379)) {
    Write-Error "Redis is not reachable on 127.0.0.1:6379. Start Docker Desktop (`docker compose up -d postgres redis`) or local Redis."
}
Write-Host "      PostgreSQL (5432) and Redis (6379) are reachable." -ForegroundColor Green

# 2. Run Alembic migrations
Write-Host "[2/5] Applying Alembic database migrations..." -ForegroundColor Cyan
Push-Location $BackendDir
try {
    & $VenvPython -m alembic upgrade head
    if ($LASTEXITCODE -ne 0) { throw "alembic upgrade head failed." }
} finally {
    Pop-Location
}

$started = @()
if (Test-Path $PidFile) {
    Write-Warning "Found existing $PidFile. Run .\dev-stop.ps1 first if previous services are still running."
}

# 3. Start FastAPI backend
if (Test-LocalPort 8000) {
    Write-Host "[3/5] Backend port 8000 is already listening; skipping duplicate start." -ForegroundColor Yellow
} else {
    Write-Host "[3/5] Starting FastAPI backend on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
    $p = Start-Process -FilePath $VenvPython -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" -WorkingDirectory $BackendDir -PassThru
    $started += "backend:$($p.Id)"
}

# 4. Start Celery worker
Write-Host "[4/5] Starting Celery worker (--pool=solo)..." -ForegroundColor Cyan
$cw = Start-Process -FilePath $VenvPython -ArgumentList "-m", "celery", "-A", "app.jobs.celery_app", "worker", "--loglevel=info", "--pool=solo" -WorkingDirectory $BackendDir -PassThru
$started += "celery:$($cw.Id)"

# 5. Start Vite frontend
if (Test-LocalPort 5173) {
    Write-Host "[5/5] Frontend port 5173 is already listening; skipping duplicate start." -ForegroundColor Yellow
} else {
    Write-Host "[5/5] Starting Vite frontend on http://127.0.0.1:5173 ..." -ForegroundColor Cyan
    $fe = Start-Process -FilePath $NpmCmd.Source -ArgumentList "run", "dev", "--", "--host", "127.0.0.1", "--port", "5173" -WorkingDirectory $RepoRoot -PassThru
    $started += "frontend:$($fe.Id)"
}

if ($started.Count -gt 0) {
    $started | Set-Content -Path $PidFile -Encoding UTF8
}

Write-Host ""
Write-Host "NAVICANE local development stack started:" -ForegroundColor Green
Write-Host "  Frontend:     http://127.0.0.1:5173"
Write-Host "  Backend API:  http://127.0.0.1:8000"
Write-Host "  Health Check: http://127.0.0.1:8000/api/v1/health"
Write-Host "  Swagger Docs: http://127.0.0.1:8000/docs"
Write-Host ""
Write-Host "To stop started processes safely: .\dev-stop.ps1" -ForegroundColor Cyan
