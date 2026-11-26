#Requires -Version 7.0
param(
    [string]$Sdk = $env:ANDROID_HOME,
    [string]$Jdk = $env:JAVA_HOME,
    [string]$PlatformJar,
    [string]$BuildToolsVersion = '35.0.0',
    [string]$ZxingJar = (Join-Path $PSScriptRoot '.deps/zxing-core-3.5.3.jar'),
    [ValidateRange(1, 2100000000)][int]$VersionCode = 7,
    [ValidatePattern('^[0-9]+(\.[0-9]+)*$')][string]$VersionName = '1.5.0'
)
$ErrorActionPreference = 'Stop'
if (!$Sdk) { $Sdk = Join-Path $env:LOCALAPPDATA 'Packages/OpenAI.Codex_2p2nqsd0c76g0/LocalCache/Local/Android/Sdk' }
if (!$Jdk) { $Jdk = Join-Path $env:LOCALAPPDATA 'Programs/Eclipse Adoptium/jdk-17.0.19+10' }
if (!$PlatformJar) {
    $PlatformJar = Join-Path $Sdk 'platforms/android-36/android.jar'
    if (!(Test-Path -LiteralPath $PlatformJar)) { $PlatformJar = Join-Path $PSScriptRoot '.deps/android-36/android.jar' }
}
$sdkTools = Join-Path $Sdk "build-tools/$BuildToolsVersion"
foreach ($inputPath in @($PlatformJar, $ZxingJar, "$Jdk/bin/javac.exe", "$sdkTools/aapt2.exe", "$sdkTools/d8.bat")) {
    if (!(Test-Path -LiteralPath $inputPath)) { throw "빌드 도구 또는 입력 파일이 없습니다. $inputPath" }
}
$env:JAVA_HOME = $Jdk
$staging = Join-Path $PSScriptRoot ('.build/' + [guid]::NewGuid().ToString('N'))
$signing = Join-Path $PSScriptRoot '.signing'
New-Item -ItemType Directory -Force -Path "$staging/classes","$staging/gen","$staging/dex",$signing | Out-Null

function Invoke-BuildTool([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE" }
}

# Java와 QR 디코더를 묶어 모든 CPU 형식에서 설치되는 단일 APK를 만든다.
# UTF-8을 명시해 앱 문구와 소스의 한국어 주석도 Windows 코드 페이지 영향을 받지 않는다.
Invoke-BuildTool "$sdkTools/aapt2.exe" @('compile', '--dir', "$PSScriptRoot/res", '-o', "$staging/res.zip")
Invoke-BuildTool "$sdkTools/aapt2.exe" @('link', '-o', "$staging/unsigned.apk", '-I', $PlatformJar,
    '--manifest', "$PSScriptRoot/AndroidManifest.xml", '--min-sdk-version', '28', '--target-sdk-version', '36',
    '--version-code', "$VersionCode", '--version-name', $VersionName, '--java', "$staging/gen",
    '-A', "$PSScriptRoot/assets", "$staging/res.zip")
$sources = @(Get-ChildItem -LiteralPath "$PSScriptRoot/src","$staging/gen" -Filter '*.java' -Recurse | ForEach-Object FullName)
Invoke-BuildTool "$Jdk/bin/javac.exe" (@('-encoding', 'UTF-8', '--release', '8',
    '-classpath', "$PlatformJar;$ZxingJar", '-d', "$staging/classes") + $sources)
Invoke-BuildTool "$Jdk/bin/jar.exe" @('cf', "$staging/app.jar", '-C', "$staging/classes", '.')
Invoke-BuildTool "$sdkTools/d8.bat" @('--release', '--min-api', '28', '--lib', $PlatformJar,
    '--output', "$staging/dex", "$staging/app.jar", $ZxingJar)
Push-Location -LiteralPath "$staging/dex"
try { Invoke-BuildTool "$sdkTools/aapt.exe" @('add', "$staging/unsigned.apk", 'classes.dex') }
finally { Pop-Location }

# 이미 배포한 APK는 같은 키가 있어야 업데이트된다. 비밀번호는 로그·APK·명령행
# 인자에 넣지 않고, 별도의 로컬 파일에서 서명 도구만 읽도록 한다.
$key = Join-Path $signing 'workshop-sms.p12'
$secret = Join-Path $signing 'workshop-sms.password'
if (!(Test-Path -LiteralPath $secret)) {
    if (Test-Path -LiteralPath $key) { throw '기존 APK 서명 키의 비밀번호 파일을 복구해 주세요.' }
    [IO.File]::WriteAllText($secret, [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)))
}
if (!(Test-Path -LiteralPath $key)) {
    Invoke-BuildTool "$Jdk/bin/keytool.exe" @('-genkeypair', '-storetype', 'PKCS12', '-keystore', $key,
        '-alias', 'workshop-sms', '-storepass:file', $secret, '-keyalg', 'RSA', '-keysize', '3072',
        '-validity', '10000', '-dname', 'CN=Workshop Desk SMS Release')
}
Invoke-BuildTool "$sdkTools/zipalign.exe" @('-f', '4', "$staging/unsigned.apk", "$staging/aligned.apk")
Invoke-BuildTool "$sdkTools/apksigner.bat" @('sign', '--ks', $key, '--ks-key-alias', 'workshop-sms',
    '--ks-pass', "file:$secret", '--v2-signing-enabled', 'true', '--v4-signing-enabled', 'false',
    '--out', "$staging/signed.apk", "$staging/aligned.apk")
Invoke-BuildTool "$sdkTools/apksigner.bat" @('verify', '--verbose', "$staging/signed.apk")
$apk = Join-Path $PSScriptRoot "WorkshopDesk-SMS-$VersionName.apk"
Copy-Item -LiteralPath "$staging/signed.apk" -Destination $apk -Force
Get-Item -LiteralPath $apk | Select-Object FullName,Length
Get-FileHash -LiteralPath $apk -Algorithm SHA256
