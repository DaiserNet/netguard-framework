param([string]$LabPath, [switch]$Force)

$ErrorActionPreference = 'Stop'
$edgeRoot = Split-Path -Parent $PSScriptRoot
if (-not $LabPath) {
    $repoRoot = Split-Path -Parent (Split-Path -Parent $edgeRoot)
    $LabPath = Join-Path (Split-Path -Parent $repoRoot) 'netguard-test-lab-lite'
}
$lines = [IO.File]::ReadAllLines((Join-Path $LabPath '.env'))
function Read-LabValue([string]$Name) {
    $found = @($lines | Where-Object { $_.StartsWith($Name + '=') })
    if ($found.Count -ne 1) { throw "Missing or duplicated lab key: $Name" }
    return $found[0].Substring($Name.Length + 1)
}
$bindIP = Read-LabValue 'MQTT_BIND_IP'
if ($bindIP -ne '192.168.50.10') { throw 'Lab bind IP changed; inspect the Ethernet IP and lab configuration before preparing files.' }
if ((Read-LabValue 'PHYSICAL_EDGE_USERNAME') -ne 'ng-edge-dev') { throw 'Unexpected physical Edge username.' }
$password = Read-LabValue 'PHYSICAL_EDGE_PASSWORD'
if ([string]::IsNullOrEmpty($password)) { throw 'Missing physical Edge password.' }

$outputs = @('config.mqtt.windows.local.json','config.mqtt.orange.local.json',
    'config.mqtt.bad-ca.local.json','config.mqtt.bad-password.local.json',
    'secrets/mqtt-password.txt','secrets/wrong-password.txt','certs/ca.crt','certs/wrong-ca.crt')
if (-not $Force) {
    foreach ($relative in $outputs) {
        if (Test-Path -LiteralPath (Join-Path $edgeRoot $relative)) { throw 'Generated files already exist. Review them before rerunning with -Force.' }
    }
}
$secretDir = Join-Path $edgeRoot 'secrets'
New-Item -ItemType Directory -Path $secretDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $edgeRoot 'certs') -Force | Out-Null
# Protect the new local secrets directory on NTFS; do not change lab .env ACLs.
$acl = Get-Acl -LiteralPath $secretDir
$acl.SetAccessRuleProtection($true, $false)
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$inheritance = [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', $inheritance, 'None', 'Allow'))
$system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($system, 'FullControl', $inheritance, 'None', 'Allow'))
Set-Acl -LiteralPath $secretDir -AclObject $acl
$utf8 = [Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText((Join-Path $secretDir 'mqtt-password.txt'), $password, $utf8)
[IO.File]::WriteAllText((Join-Path $secretDir 'wrong-password.txt'), 'deliberately-invalid-edge02-test-password', $utf8)
$password = $null
Copy-Item -LiteralPath (Join-Path $LabPath '.secrets/certs/ca.crt') -Destination (Join-Path $edgeRoot 'certs/ca.crt') -Force

# Generate only a public, unrelated CA for the negative test. The private key
# exists in memory and is disposed; no Windows certificate store is modified.
$rsa = [Security.Cryptography.RSA]::Create(2048)
try {
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=NG-Edge-02-wrong-test-CA', $rsa,
        [Security.Cryptography.HashAlgorithmName]::SHA256,
        [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true,$false,0,$true))
    $certificate = $request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5), [DateTimeOffset]::UtcNow.AddDays(1))
    try {
        $base64 = [Convert]::ToBase64String($certificate.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert), [Base64FormattingOptions]::InsertLineBreaks)
        [IO.File]::WriteAllText((Join-Path $edgeRoot 'certs/wrong-ca.crt'), "-----BEGIN CERTIFICATE-----`n$base64`n-----END CERTIFICATE-----`n", $utf8)
    } finally { $certificate.Dispose() }
} finally { $rsa.Dispose() }

foreach ($variant in @('windows','orange','bad-ca','bad-password')) {
    $mqtt = [ordered]@{enabled=$true;profile='lite';brokerURL="tls://${bindIP}:8883";
        nodeId='NG-EDGE-DEV';clientId='ng-edge-dev-windows';username='ng-edge-dev';
        passwordFile='secrets/mqtt-password.txt';caFile='certs/ca.crt'}
    if ($variant -eq 'orange') { $mqtt.clientId = 'ng-edge-dev-orange-pi' }
    if ($variant -eq 'bad-ca') { $mqtt.caFile = 'certs/wrong-ca.crt' }
    if ($variant -eq 'bad-password') { $mqtt.passwordFile = 'secrets/wrong-password.txt' }
    $config = [ordered]@{logLevel='info';logFormat='json';mqtt=$mqtt}
    [IO.File]::WriteAllText((Join-Path $edgeRoot "config.mqtt.$variant.local.json"), ($config | ConvertTo-Json -Depth 4), $utf8)
}
Write-Output 'Prepared four local configurations, a protected password file and public CAs. No credentials printed.'
Write-Output 'These files are ignored by Git. On Orange Pi set chmod 700 secrets and chmod 600 secrets/*.txt.'
