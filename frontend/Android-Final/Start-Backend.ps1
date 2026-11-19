param([switch]$WithMqtt, [switch]$SkipInstall)
$ErrorActionPreference = 'Stop'
$previousMqttEnabled = $env:MQTT_ENABLED
Push-Location (Join-Path $PSScriptRoot 'backend')
function Invoke-Checked([string]$Program, [string[]]$CommandArguments) {
    & $Program @CommandArguments
    if ($LASTEXITCODE -ne 0) { throw "Falló $Program (código $LASTEXITCODE)." }
}
try {
    Invoke-Checked -Program 'node' -CommandArguments @('scripts/prepare-android.cjs')
    if (-not $SkipInstall) { Invoke-Checked -Program 'npm.cmd' -CommandArguments @('ci', '--no-audit', '--no-fund') }
    if ($WithMqtt) {
        # The existing PKI setup requires OpenSSL on PATH.
        Invoke-Checked -Program 'npm.cmd' -CommandArguments @('run', 'mqtt:setup')
        $env:MQTT_ENABLED = 'true'
        Invoke-Checked -Program 'docker' -CommandArguments @('compose', '-p', 'netguard-android-final', 'up', '-d', '--wait')
    } else {
        $env:MQTT_ENABLED = 'false'
        Invoke-Checked -Program 'docker' -CommandArguments @('compose', '-p', 'netguard-android-final', 'up', '-d', '--wait', 'postgres')
    }
    Invoke-Checked -Program 'npm.cmd' -CommandArguments @('run', 'prisma:migrate:deploy')
    Invoke-Checked -Program 'npm.cmd' -CommandArguments @('run', 'build')
    Invoke-Checked -Program 'npm.cmd' -CommandArguments @('run', 'seed:admin')
    Write-Host 'Backend: http://localhost:3000/api/v1. En Android usa Configurar servidor.'
    Write-Host 'Credenciales del operador: backend/.env. Ctrl+C detiene la API; PostgreSQL conserva sus datos.'
    if (-not $WithMqtt) { Write-Host 'MQTT desactivado: usa -WithMqtt para enviar pruebas a sondas reales.' }
    Invoke-Checked -Program 'npm.cmd' -CommandArguments @('run', 'start:prod')
} finally {
    if ($null -eq $previousMqttEnabled) { Remove-Item Env:MQTT_ENABLED -ErrorAction SilentlyContinue }
    else { $env:MQTT_ENABLED = $previousMqttEnabled }
    Pop-Location
}
