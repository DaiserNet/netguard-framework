param(
    [string]$IdfPath = 'D:\esp\v6.1\esp-idf',
    [string]$ToolsPath = 'D:\Espressif\tools',
    [string]$BuildDir = 'build',
    [string[]]$IdfArgs = @('build')
)
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$env:IDF_PATH = $IdfPath
$env:IDF_TOOLS_PATH = $ToolsPath
$env:IDF_PYTHON_ENV_PATH = Join-Path $ToolsPath 'python\v6.1\venv'
$env:ESP_IDF_VERSION = '6.1'
$env:IDF_VERSION = '6.1.0'
$env:ESP_ROM_ELF_DIR = Join-Path $ToolsPath 'esp-rom-elfs\20241011'
$env:IDF_COMPONENT_CACHE_PATH = Join-Path $project '.cache'
$env:CCACHE_DISABLE = '1'
$env:PATH = (Join-Path $ToolsPath 'cmake\4.0.3\bin') + ';' +
    (Join-Path $ToolsPath 'ninja\1.12.1') + ';' +
    (Join-Path $ToolsPath 'xtensa-esp-elf\esp-15.2.0_20251204\xtensa-esp-elf\bin') + ';' +
    (Join-Path $env:IDF_PYTHON_ENV_PATH 'Scripts') + ';' + $env:PATH
$ngSecrets = @()
Get-ChildItem -LiteralPath $project -Filter 'sdkconfig*' -File | ForEach-Object {
    Get-Content -LiteralPath $_.FullName | ForEach-Object {
        if ($_ -match '^CONFIG_NG_(WIFI|MQTT)_PASSWORD=(.+)$') {
            try { $ngSecret = $matches[2] | ConvertFrom-Json; if ($ngSecret) { $ngSecrets += $ngSecret } } catch {}
        }
    }
}
Push-Location $project
try {
    & (Join-Path $env:IDF_PYTHON_ENV_PATH 'Scripts\python.exe') -u (Join-Path $IdfPath 'tools\idf.py') -B $BuildDir @IdfArgs 2>&1 | ForEach-Object {
        $ngLine = [string]$_
        foreach ($ngSecret in $ngSecrets) { $ngLine = $ngLine.Replace($ngSecret, '[REDACTED]') }
        if ($ngLine -match 'PASSWORD|Using default value from sdkconfig') { $ngLine = '[ESP-IDF configuration diagnostic redacted]' }
        Write-Output $ngLine
    }
    if ($LASTEXITCODE -ne 0) { throw "ESP-IDF exit code $LASTEXITCODE" }
} finally { Pop-Location }
