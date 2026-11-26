#Requires -Version 5.1
param(
    [ValidateSet('Start','Stop','Restart','Worker','AllowLan')][string]$Action = 'Start',
    [ValidateSet('Desk','Pair','None')][string]$View = 'Desk',
    [ValidateRange(1,65535)][int]$Port = 8173,
    [string]$DataPath,
    [string]$PhoneConfig,
    [string]$NodePath
)

$ErrorActionPreference = 'Stop'
if (!$PSBoundParameters.ContainsKey('Port') -and $env:WORKSHOP_PORT) { $Port = [int]$env:WORKSHOP_PORT }
if ($Port -lt 1 -or $Port -gt 65535) { throw '매장 호스트 포트를 확인해 주세요.' }
if (!$DataPath) { $DataPath = if ($env:WORKSHOP_DATA_DIR) { $env:WORKSHOP_DATA_DIR } else { Join-Path $PSScriptRoot 'data' } }
if (!$PhoneConfig) { $PhoneConfig = $env:WORKSHOP_PHONE_CONFIG }
$DataPath = [IO.Path]::GetFullPath($DataPath)
if ($PhoneConfig) { $PhoneConfig = [IO.Path]::GetFullPath($PhoneConfig) }
$entry = Join-Path $PSScriptRoot 'server.mjs'
$user = [Security.Principal.WindowsIdentity]::GetCurrent()
$hash = [Security.Cryptography.SHA256]::Create()
try {
    $key = "$($PSScriptRoot.ToLowerInvariant())|$Port|$($user.User.Value)"
    $suffix = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($key))).Replace('-', '').Substring(0,16)
} finally { $hash.Dispose() }
$taskName = "WorkshopDeskHost-$suffix"
$origin = "http://127.0.0.1:$Port"

function Resolve-Node {
    if ($NodePath) { return (Get-Item -LiteralPath $NodePath).FullName }
    $command = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (!$command) { throw 'Node.js 24 이상을 설치해 주세요.' }
    return $command.Source
}

function Read-Health {
    try { return Invoke-RestMethod "$origin/api/health" -TimeoutSec 1 }
    catch { return $null }
}

function Find-Listener {
    $pattern = '^\s*TCP\s+127\.0\.0\.1:' + $Port + '\s+0\.0\.0\.0:0\s+\S+\s+(\d+)\s*$'
    foreach ($line in (& netstat.exe -ano -p TCP)) {
        if ($line -match $pattern) { return [int]$Matches[1] }
    }
}

# Windows 로그인 작업과 이전 실행 창이 동시에 실제 장부를 잡지 않게 한다.
# 다른 앱이 같은 포트를 쓰면 이름이 node여도 해당 앱의 PID에는 손대지 않는다.
function Get-OwnedListener {
    $listener = Find-Listener
    if (!$listener) { return }
    $process = Get-Process -Id $listener -ErrorAction Stop
    try {
        $details = Get-CimInstance Win32_Process -Filter "ProcessId = $listener"
        $file = [regex]::Escape($entry)
        $command = '(?:^|\s)(?:"{0}"|{0})(?:\s|$)' -f $file
        if ($process.ProcessName -ne 'node' -or $details.CommandLine -notmatch $command -or
            $details.CommandLine -match '(?:^|\s)--demo(?:\s|$)' -or $process.HasExited -or (Find-Listener) -ne $listener) {
            throw "$Port 포트를 사용하는 프로그램이 이 폴더의 매장 호스트와 다릅니다."
        }
        return $process
    } catch {
        $process.Dispose()
        throw
    }
}

function Stop-OwnedListener {
    $process = Get-OwnedListener
    if (!$process) { return }
    try {
        Stop-Process -InputObject $process
        if (!$process.WaitForExit(8000)) { throw '매장 호스트가 아직 종료되지 않았습니다.' }
    } finally { $process.Dispose() }
}

function Stop-HostTask {
    Stop-ScheduledTask -TaskName $taskName
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        if ((Get-ScheduledTask -TaskName $taskName).State -ne 'Running') { return }
        Start-Sleep -Milliseconds 200
    }
    throw '백그라운드 작업이 아직 종료되지 않았습니다.'
}

function Open-WorkshopView {
    if ($View -eq 'None') { return }
    $address = if ($View -eq 'Pair') { "$origin/pair-phone" } else { $origin }
    Start-Process -FilePath $address
}

function Start-HostWorker {
    # 등록 직후 터미널이 닫혀도 스케줄러가 이 작업을 소유한다. Node에는
    # 창 열기 인자를 넘기지 않아 로그인이나 장애 복구 때 브라우저가 뜨지 않는다.
    $node = Resolve-Node
    New-Item -ItemType Directory -Force -Path $DataPath | Out-Null
    $env:WORKSHOP_PORT = "$Port"
    $env:WORKSHOP_DATA_DIR = $DataPath
    if ($PhoneConfig) { $env:WORKSHOP_PHONE_CONFIG = $PhoneConfig }
    else { Remove-Item Env:WORKSHOP_PHONE_CONFIG -ErrorAction SilentlyContinue }
    $env:WORKSHOP_MANAGED_HOST = $taskName
    $nodeArgs = @()
    $smsEnv = Join-Path $PSScriptRoot 'sms.local.env'
    if (Test-Path -LiteralPath $smsEnv -PathType Leaf) { $nodeArgs += ('--env-file="{0}"' -f $smsEnv) }
    $nodeArgs += ('"{0}"' -f $entry)
    $workerOptions = @{
        FilePath=$node; ArgumentList=$nodeArgs; WorkingDirectory=$PSScriptRoot; WindowStyle='Hidden'; PassThru=$true
        RedirectStandardOutput=(Join-Path $DataPath 'host.log'); RedirectStandardError=(Join-Path $DataPath 'host-errors.log')
    }
    $delay = 1
    while ($true) {
        $started = [DateTimeOffset]::UtcNow
        $worker = Start-Process @workerOptions
        try { $worker.WaitForExit() }
        finally { $worker.Dispose() }
        # 스케줄러는 이 감시 작업을 Windows 로그인 때 시작한다. Node만
        # 종료되면 이 작업에서 다시 띄우고, 반복 실패 시 최대 30초까지 쉰다.
        if (([DateTimeOffset]::UtcNow - $started).TotalSeconds -ge 30) { $delay = 1 }
        Start-Sleep -Seconds $delay
        $delay = [Math]::Min(30, $delay * 2)
    }
}

function Configure-LanRule {
    $file = if ($PhoneConfig) { $PhoneConfig } else { Join-Path $DataPath 'phone-bridge.json' }
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw '페어링 화면에서 PC 연결 주소부터 설정해 주세요.' }
    $config = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    $address = [string]$config.address
    $bridgePort = if ($config.port) { [int]$config.port } else { 8175 }
    $networks = [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()
    $found = $networks | ForEach-Object { $_.GetIPProperties().UnicastAddresses } |
        Where-Object { $_.Address.ToString() -eq $address } | Select-Object -First 1
    if (!$found -or $address -notmatch '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' -or $bridgePort -lt 1024 -or $bridgePort -gt 65535) {
        throw '페어링 화면에서 매장 네트워크의 PC 주소와 포트를 확인해 주세요.'
    }
    # HTTPS 페어링 포트만 허용한다. 로컬 장부의 8173이나 일반 Node 포트를
    # 열지 않으며, 매장 서브넷과 이 호스트의 NIC 주소로 제한한다.
    $rule = "WorkshopDeskBridge-$suffix"
    $settings = @{ Direction='Inbound'; Action='Allow'; Enabled='True'; Profile='Any'; Protocol='TCP';
        LocalAddress=$address; LocalPort=$bridgePort; RemoteAddress='LocalSubnet'; Program=(Resolve-Node) }
    if (Get-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue) {
        Set-NetFirewallRule -Name $rule @settings | Out-Null
    } else {
        New-NetFirewallRule -Name $rule -DisplayName '정비 데스크 매장폰 HTTPS' @settings | Out-Null
    }
    Write-Host ('매장 내 기기에서 {0}:{1} 접속을 허용했습니다.' -f $address, $bridgePort)
}

try {
    if ($Action -eq 'Worker') { Start-HostWorker }
    if ($Action -eq 'AllowLan') { Configure-LanRule; exit 0 }
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($Action -eq 'Stop') {
        if ($task) {
            Disable-ScheduledTask -TaskName $taskName | Out-Null
            if ($task.State -eq 'Running') { Stop-HostTask }
        }
        Stop-OwnedListener
        Write-Host '매장 호스트와 로그인 자동 시작을 중지했습니다.'
        exit 0
    }
    $status = Read-Health
    if ($Action -eq 'Start' -and $task.State -eq 'Running' -and $status.backgroundHost -eq $taskName) {
        Open-WorkshopView
        exit 0
    }
    $node = Resolve-Node
    $workerArgs = '-NoProfile -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "{0}" -Action Worker -Port {1} -DataPath "{2}" -NodePath "{3}"' -f
        $PSCommandPath, $Port, $DataPath, $node
    if ($PhoneConfig) { $workerArgs += (' -PhoneConfig "{0}"' -f $PhoneConfig) }
    if ($task -and $task.Actions[0].Arguments -ne $workerArgs) {
        throw '이미 등록된 호스트와 장부 경로가 다릅니다. 현재 호스트 설정과 실행 경로를 확인해 주세요.'
    }
    if (!$task) {
        $previous = Get-OwnedListener
        if ($previous) { $previous.Dispose() }
        $powershell = (Get-Command powershell.exe -CommandType Application).Source
        $serviceAction = New-ScheduledTaskAction -Execute $powershell -Argument $workerArgs -WorkingDirectory $PSScriptRoot
        $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user.Name
        $principal = New-ScheduledTaskPrincipal -UserId $user.Name -LogonType Interactive -RunLevel Limited
        $opts = @{ExecutionTimeLimit=[TimeSpan]::Zero; MultipleInstances='IgnoreNew'; StartWhenAvailable=$true
            AllowStartIfOnBatteries=$true; DontStopIfGoingOnBatteries=$true; RestartCount=8; RestartInterval=(New-TimeSpan -Minutes 1)}
        $settings = New-ScheduledTaskSettingsSet @opts
        $spec = @{ TaskName=$taskName; Action=$serviceAction; Trigger=$trigger; Principal=$principal; Settings=$settings
            Description='정비 데스크를 창 없이 실행하고 Windows 로그인 시 다시 시작합니다.' }
        $task = Register-ScheduledTask @spec
    }
    if ($task.State -eq 'Running') {
        if ($Action -eq 'Restart') { Stop-HostTask }
    } else {
        # 첫 전환에만 이전 창의 서버를 교체한다. 등록이 실패하면 이전 서버는 살아 있다.
        Stop-OwnedListener
    }
    if ($Action -eq 'Restart') { Stop-OwnedListener }
    if ($task.State -eq 'Disabled') { Enable-ScheduledTask -TaskName $taskName | Out-Null }
    Start-ScheduledTask -TaskName $taskName
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        $status = Read-Health
        if ($status.app -eq 'pit-desk' -and $status.backgroundHost -eq $taskName) {
            Write-Host '매장 호스트가 백그라운드에서 실행 중입니다.'
            Open-WorkshopView
            exit 0
        }
        Start-Sleep -Milliseconds 250
    }
    throw "매장 호스트 응답이 없습니다. $DataPath\host-errors.log에서 실행 상태를 확인해 주세요."
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
