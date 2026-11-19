param([string]$GoExecutable = 'go')

$ErrorActionPreference = 'Stop'
$goCommand = (Get-Command $GoExecutable -ErrorAction Stop).Source
$edgeRoot = Split-Path -Parent $PSScriptRoot
$envNames = @('GOOS', 'GOARCH', 'GOARM64', 'CGO_ENABLED', 'GOTOOLCHAIN',
    'GOCACHE', 'GOMODCACHE', 'GOWORK', 'GOFLAGS', 'GOPROXY', 'GOSUMDB', 'GOTELEMETRY')
$previous = @{}
foreach ($name in $envNames) {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

function Invoke-EdgeGo {
    param([string[]]$Arguments)
    & $goCommand @Arguments
    if ($LASTEXITCODE -ne 0) { throw "go $Arguments failed: exit $LASTEXITCODE" }
}

Push-Location $edgeRoot
try {
    $env:GOTOOLCHAIN = 'local'
    $env:GOWORK = 'off'
    $env:GOFLAGS = ''
    $env:GOPROXY = 'off'
    $env:GOSUMDB = 'off'
    $env:GOTELEMETRY = 'off'
    $env:CGO_ENABLED = '0'
    $env:GOCACHE = Join-Path $edgeRoot '.cache/build'
    $env:GOMODCACHE = Join-Path $edgeRoot '.cache/mod'
    $env:GOOS = 'windows'
    $env:GOARCH = 'amd64'
    $env:GOARM64 = 'v8.0'

    $goVersion = & $goCommand env GOVERSION
    if ($LASTEXITCODE -ne 0 -or $goVersion -ne 'go1.27.4') {
        throw 'Use the pinned Go 1.27.4 toolchain; automatic downloads are disabled.'
    }
    Invoke-EdgeGo -Arguments @('version')
    Invoke-EdgeGo -Arguments @('test', '-count=1', './...')
    Invoke-EdgeGo -Arguments @('build', './...')
    Invoke-EdgeGo -Arguments @('vet', './...')
    New-Item -ItemType Directory -Path 'bin' -Force | Out-Null
    Invoke-EdgeGo -Arguments @('build', '-trimpath', '-buildvcs=false', '-o', 'bin/ng-edge-windows-amd64.exe', '.')

    $env:GOOS = 'linux'
    $env:GOARCH = 'arm64'
    Invoke-EdgeGo -Arguments @('build', './...')
    Invoke-EdgeGo -Arguments @('vet', './...')
    Invoke-EdgeGo -Arguments @('build', '-trimpath', '-buildvcs=false', '-o', 'bin/ng-edge-linux-arm64', '.')
    Invoke-EdgeGo -Arguments @('version', '-m', 'bin/ng-edge-linux-arm64')

    $hash = (Get-FileHash -LiteralPath 'bin/ng-edge-linux-arm64' -Algorithm SHA256).Hash.ToLowerInvariant()
    $sumPath = Join-Path $edgeRoot 'bin/SHA256SUMS'
    [IO.File]::WriteAllText($sumPath, "$hash  ng-edge-linux-arm64`n", [Text.UTF8Encoding]::new($false))
    Write-Output "ARM64 SHA256: $hash"
    Write-Output 'Checks passed. Physical Orange Pi execution is still required.'
}
finally {
    foreach ($name in $envNames) {
        [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process')
    }
    Pop-Location
}
