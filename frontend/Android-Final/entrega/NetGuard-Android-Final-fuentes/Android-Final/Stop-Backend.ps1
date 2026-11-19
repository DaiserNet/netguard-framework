$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot 'backend')
try {
    docker compose -p netguard-android-final stop
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron detener los servicios.' }
} finally { Pop-Location }
