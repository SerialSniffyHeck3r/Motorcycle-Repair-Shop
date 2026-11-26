#Requires -Version 5.1
param(
    [Parameter(Mandatory)][ValidateSet('pc','phone')][string]$Mode,
    [AllowEmptyString()][string]$Device
)

$ErrorActionPreference = 'Stop'

function Restart-Desk {
    # 배치 재실행도 스케줄러를 통해 같은 호스트를 교체한다. 노드만 따로 끄면
    # 스케줄러가 이전 상태를 복구하는 순간 새 인스턴스와 경쟁할 수 있다.
    & (Join-Path $PSScriptRoot 'host-workshop.ps1') -Action Restart -View Pair
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}

function Find-Adb {
    $paths = @(
        $env:WORKSHOP_ADB,
        $(if ($env:ANDROID_HOME) { Join-Path $env:ANDROID_HOME 'platform-tools/adb.exe' }),
        $(if ($env:ANDROID_SDK_ROOT) { Join-Path $env:ANDROID_SDK_ROOT 'platform-tools/adb.exe' }),
        (Join-Path $env:LOCALAPPDATA 'Android/Sdk/platform-tools/adb.exe'),
        (Join-Path $env:LOCALAPPDATA 'Packages/OpenAI.Codex_2p2nqsd0c76g0/LocalCache/Local/Android/Sdk/platform-tools/adb.exe')
    )
    foreach ($path in $paths) {
        if ($path -and (Test-Path -LiteralPath $path -PathType Leaf)) { return $path }
    }
    $tool = Get-Command adb.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($tool) { return $tool.Source }
    throw 'ADB를 찾지 못했습니다. Android Platform Tools의 adb.exe 경로를 WORKSHOP_ADB에 지정해 주세요.'
}

function Restart-ShopPhone([string]$Target) {
    $adb = Find-Adb
    $package = 'kr.workshopdesk.sms'
    # USB로 연결된 다른 기기에는 손대지 않는다. 무선 기기가 여럿일 때나
    # 포트가 바뀌었을 때는 무선 디버깅 화면의 IP:포트를 직접 받을 수 있다.
    $connected = @(
        foreach ($line in (& $adb devices)) {
            if ($line -notmatch '^(\S+)\s+device\s*$') { continue }
            $serial = $Matches[1]
            if ($serial -match '^(?:[0-9.]+:\d+|\[[0-9a-f:]+\]:\d+|adb-[^\s]+_adb-tls-connect\._tcp\.?)$') { $serial }
        }
    )
    if (!$Target -and $connected.Count -eq 1) { $Target = $connected[0] }
    if (!$Target) {
        if ($connected.Count -gt 1) { Write-Host ($connected -join '  ') }
        $Target = Read-Host '무선 디버깅 화면의 IP:포트'
    }
    if ($Target -notin $connected) {
        if ($Target -notmatch '^(?:[0-9.]+|\[[0-9a-f:]+\]):\d+$') { throw '무선 ADB에 연결된 기기 주소를 입력해 주세요.' }
        & $adb connect $Target
    }
    if ((& $adb -s $Target get-state) -ne 'device') { throw '갤럭시의 무선 ADB 연결을 확인해 주세요.' }
    if (!((& $adb -s $Target shell pm path $package) -match '^package:')) {
        throw '이 기기에서 정비 데스크 문자 앱을 찾지 못했습니다.'
    }
    # 설치 파일이나 앱 저장 데이터에는 손대지 않는다. 지정한 패키지의
    # 프로세스를 종료한 뒤 같은 기기에서 메인 Activity만 다시 연다.
    & $adb -s $Target shell am force-stop $package
    if ($LASTEXITCODE) { throw '정비 데스크 문자 앱을 종료하지 못했습니다.' }
    $launch = & $adb -s $Target shell am start -W -n "$package/.MainActivity"
    $result = $LASTEXITCODE
    $launch | Write-Host
    if ($result -or !($launch -match '^Status:\s+ok\s*$')) {
        throw '정비 데스크 문자 앱을 실행하지 못했습니다.'
    }
}

try {
    if ($Mode -eq 'pc') { Restart-Desk } else { Restart-ShopPhone $Device }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
