param([switch]$Force)
$ErrorActionPreference = 'Stop'
$edgeRoot = Split-Path -Parent $PSScriptRoot
$utf8 = [Text.UTF8Encoding]::new($false)
foreach ($platform in @('windows','orange')) {
    $inputPath = Join-Path $edgeRoot "config.mqtt.$platform.local.json"
    if (-not (Test-Path -LiteralPath $inputPath)) { throw 'Prepare EDGE-02 local MQTT files first with tools/prepare-lite.ps1.' }
    $destination = Join-Path $edgeRoot "config.presence.$platform.local.json"
    $httpDestination = Join-Path $edgeRoot "config.presence.http.$platform.local.json"
    if (-not $Force -and ((Test-Path -LiteralPath $destination) -or (Test-Path -LiteralPath $httpDestination))) { throw 'Presence files exist; review before using -Force.' }
    $mqttConfig = Get-Content -LiteralPath $inputPath -Raw | ConvertFrom-Json
    $identity = 'state/edge03-node-id'
    $interface = 'Ethernet'
    if ($platform -eq 'orange') { $identity = '/home/fenrir/.local/state/ng-edge/node-id'; $interface = 'end0' }
    $presence = [ordered]@{enabled=$true;nodeId='NG-EDGE-DEV';identityFile=$identity;interfaceName=$interface;
        logicalSegment='laboratorio-b';registerURL='http://192.168.50.10:3000/api/v1/nodes/register'}
    $output = [ordered]@{logLevel='info';logFormat='json';mqtt=$mqttConfig.mqtt;presence=$presence}
    [IO.File]::WriteAllText($destination,($output | ConvertTo-Json -Depth 5),$utf8)
    $http = [ordered]@{logLevel='info';logFormat='json';presence=$presence}
    [IO.File]::WriteAllText($httpDestination,($http | ConvertTo-Json -Depth 5),$utf8)
}
Write-Output 'Prepared local presence configurations. No credentials printed or changed.'
Write-Output 'Lite integration tests override only their HTTP URL with an in-process fixture; normal agent/register-only require the actual Backend endpoint to be available.'
