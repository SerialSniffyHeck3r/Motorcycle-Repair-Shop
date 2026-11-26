#Requires -Version 5.1
param(
    [Parameter(Mandatory)][string]$Address,
    [ValidateRange(1024,65535)][int]$Port = 8175,
    [string]$DataDir,
    [switch]$Renew
)
$ErrorActionPreference = 'Stop'
if (!$DataDir) { $DataDir = Join-Path $PSScriptRoot 'data' }
$ip = [Net.IPAddress]::Parse($Address)
if ($ip.ToString() -ne $Address -or $Address -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|127\.0\.0\.1$)') {
    throw 'PC의 사설 IPv4 주소를 입력해 주세요. 127.0.0.1은 로컬 테스트 전용입니다.'
}
$localAddresses = [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
    ForEach-Object { $_.GetIPProperties().UnicastAddresses } | ForEach-Object { $_.Address.ToString() }
if ($Address -notin $localAddresses) { throw '이 PC에 설정된 IPv4 주소를 입력해 주세요.' }

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
$config = Join-Path $DataDir 'phone-bridge.json'
if ((Test-Path -LiteralPath $config) -and !$Renew) {
    throw '매장폰 HTTPS 설정이 이미 있습니다. 주소 변경 또는 인증서 갱신은 -Renew로 실행해 주세요.'
}

# 이 인증서는 해당 장부의 HTTPS 리스너만 사용한다. Windows/Android의 시스템
# 신뢰 목록에 등록하지 않고, APK에 QR의 지문으로 이 PC 인증서만 고정한다.
$key = [Security.Cryptography.RSA]::Create(3072)
$cert = $null
try {
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        'CN=Workshop Desk SMS', $key, [Security.Cryptography.HashAlgorithmName]::SHA256,
        [Security.Cryptography.RSASignaturePadding]::Pkcs1
    )
    $san = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $san.AddIpAddress($ip)
    $request.CertificateExtensions.Add($san.Build())
    $uses = [Security.Cryptography.OidCollection]::new()
    [void]$uses.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($uses, $false))
    $cert = $request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5), [DateTimeOffset]::UtcNow.AddYears(2))
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        $bytes = New-Object byte[] 32
        $random.GetBytes($bytes)
        $password = [BitConverter]::ToString($bytes).Replace('-', '')
    } finally { $random.Dispose() }
    $name = 'phone-' + $cert.Thumbprint.Substring(0,12).ToLowerInvariant()
    [IO.File]::WriteAllBytes((Join-Path $DataDir "$name.cer"), $cert.Export('Cert'))
    [IO.File]::WriteAllBytes((Join-Path $DataDir "$name.pfx"), $cert.Export('Pfx', $password))
    $settings = @{address=$Address; port=$Port; certificate="$name.cer"; pfx="$name.pfx"; passphrase=$password}
    $settings | ConvertTo-Json | Set-Content -LiteralPath "$config.tmp" -Encoding utf8
    Move-Item -LiteralPath "$config.tmp" -Destination $config -Force
    Write-Output "HTTPS 연결 준비 완료 https://${Address}:$Port"
    Write-Output '정비 데스크의 매장폰 문자 메뉴에서 연결 QR을 열어 주세요.'
} finally {
    if ($cert) { $cert.Dispose() }
    $key.Dispose()
}
