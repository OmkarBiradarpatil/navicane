<#
.SYNOPSIS
    Safely stop NAVICANE local development processes started by dev-start.ps1.
#>
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$PidFile = Join-Path $RepoRoot "navicane-dev-pids.log"

if (-not (Test-Path $PidFile)) {
    Write-Host "No $PidFile found. Nothing to stop." -ForegroundColor Yellow
    exit 0
}

$entries = Get-Content -Path $PidFile
foreach ($entry in $entries) {
    if ($entry -match '^([^:]+):(\d+)$') {
        $name = $Matches[1]
        $procId = [int]$Matches[2]
        $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
        if ($proc) {
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
            Write-Host "Stopped $name (PID $procId)." -ForegroundColor Green
        } else {
            Write-Host "$name (PID $procId) already exited." -ForegroundColor DarkGray
        }
    }
}

Remove-Item -Path $PidFile -Force -ErrorAction SilentlyContinue
Write-Host "Cleaned up $PidFile. (Local PostgreSQL/Redis in $env:USERPROFILE\Tools can be left running or stopped manually with pg_ctl stop / Stop-Process.)" -ForegroundColor Cyan
