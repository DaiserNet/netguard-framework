param([string]$ConfigPath)
$ErrorActionPreference='Stop'
$edgeRoot=Split-Path -Parent $PSScriptRoot
if (-not $ConfigPath) { $ConfigPath=Join-Path $edgeRoot 'config.presence.windows.local.json' }
$ConfigPath=(Resolve-Path -LiteralPath $ConfigPath).Path
$peerExe=Join-Path $edgeRoot 'bin/lite-peer-windows-amd64.exe'
$testExe=Join-Path $edgeRoot 'bin/presence-tests-windows-amd64.exe'
foreach ($path in @($peerExe,$testExe)) { if (-not (Test-Path -LiteralPath $path)) { throw 'Run tools/check.ps1 before Lite integration.' } }
$output=Join-Path $edgeRoot 'evidence/edge03'
New-Item -ItemType Directory -Path $output -Force | Out-Null
$peerOut=Join-Path $output 'presence-peer.txt'
$peerErr=Join-Path $output 'presence-peer.stderr'
$testOut=Join-Path $output 'presence-integration.txt'
$testErr=Join-Path $output 'presence-integration.stderr'
$exitOut=Join-Path $output 'presence-exit.txt'
$previous=[Environment]::GetEnvironmentVariable('NG_EDGE_PRESENCE_LITE_CONFIG','Process')
$peerProcess=$null
try {
    $env:NG_EDGE_PRESENCE_LITE_CONFIG=$ConfigPath
    $peerProcess=Start-Process -FilePath $peerExe -ArgumentList @('--mode','listen-heartbeats','--count','3','--timeout','60s') -WindowStyle Hidden -RedirectStandardOutput $peerOut -RedirectStandardError $peerErr -PassThru
    # Windows PowerShell 5.1/.NET Framework can return a null ExitCode for a
    # redirected Start-Process after it exits. Keep its native handle open
    # before polling/waiting so the actual exit status remains available.
    $null=$peerProcess.Handle
    $ready=$false
    for ($i=0;$i -lt 100;$i++) {
        if ((Test-Path $peerOut) -and (Select-String -LiteralPath $peerOut -Pattern 'PEER_READY' -Quiet)) { $ready=$true;break }
        if ($peerProcess.HasExited) { break }
        Start-Sleep -Milliseconds 100
    }
    if (-not $ready) { throw 'Peer was not ready; see evidence/edge03/presence-peer.stderr.' }
    & $testExe '-test.v' '-test.timeout=45s' '-test.run=^TestPresenceEMQXLite$' > $testOut 2> $testErr
    $testExit=$LASTEXITCODE
    if (-not $peerProcess.WaitForExit(15000)) { throw 'Peer did not observe three heartbeats.' }
    $peerProcess.WaitForExit()
    $peerExit=$peerProcess.ExitCode
    $peerExitText=if ($null -eq $peerExit) { '<unavailable>' } else { [string]$peerExit }
    $exitSummary="PowerShell=$($PSVersionTable.PSVersion) test_exit=$testExit peer_exit=$peerExitText"
    $exitSummary | Set-Content -LiteralPath $exitOut
    Write-Output $exitSummary
    if ($null -eq $peerExit) { throw 'Observer exit code unavailable; no successful result inferred.' }
    if ($testExit -ne 0 -or $peerExit -ne 0) { throw "Presence integration or observer failed: test_exit=$testExit peer_exit=$peerExit. See evidence/edge03/presence-*." }
    if (-not (Select-String -LiteralPath $testOut -Pattern '--- PASS: TestPresenceEMQXLite' -SimpleMatch -Quiet)) { throw 'Presence test was skipped or did not pass.' }
    $samples=@(Get-Content $peerOut | Where-Object { $_.StartsWith('{') } | ForEach-Object { $_ | ConvertFrom-Json })
    if ($samples.Count -ne 3) { throw 'Wrong heartbeat count.' }
    for ($i=1;$i -lt $samples.Count;$i++) { if ($samples[$i].uptimeMs-$samples[$i-1].uptimeMs -lt 3900) { throw 'Heartbeat uptime cadence incorrect.' } }
    Get-Content $testOut,$peerOut
    Write-Output 'PRESENCE_LITE_CHECK=PASS (HTTP fixture + real EMQX; not Backend/DB integration)'
}
catch {
    Get-Content -LiteralPath $testOut,$testErr,$peerOut,$peerErr -ErrorAction SilentlyContinue
    throw
}
finally {
    if ($peerProcess -and -not $peerProcess.HasExited) { Stop-Process -Id $peerProcess.Id -ErrorAction SilentlyContinue }
    if ($peerProcess) { $peerProcess.Dispose() }
    [Environment]::SetEnvironmentVariable('NG_EDGE_PRESENCE_LITE_CONFIG',$previous,'Process')
}
