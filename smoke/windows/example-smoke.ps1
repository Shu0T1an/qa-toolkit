#Requires -Version 5.1
<#
.SYNOPSIS
    End-to-end example smoke test for the QaSmoke module.

.DESCRIPTION
    Starts a real (fake) application process with an isolated LOCALAPPDATA,
    creates a WinForms "original window", sends a key combination to it, and
    asserts that the window is still visible with a plausible rectangle and that
    focus came back to it. Clipboard helpers are verified as well.

    The default hotkey is Ctrl+Shift+F9 so the example stays deterministic even
    when a real paste utility on the machine already owns Ctrl+Shift+V. Pass
    -Hotkey 'Ctrl+Shift+V' to exercise an application's actual shortcut.

    Runs unchanged under Windows PowerShell 5.1 and PowerShell 7+ (pwsh).
    Exit code 0 means every check passed; 1 means at least one failed.

.PARAMETER ExePath
    Executable to use as the "application under test". Defaults to the current
    PowerShell host, which keeps the example dependency-free.

.PARAMETER OutputDirectory
    Folder for the transcript and JSON result. Defaults to $env:QA_SMOKE_ARTIFACTS
    when set, otherwise a local "artifacts" folder next to this script.

.PARAMETER TimeoutSeconds
    Timeout for window/clipboard waits. Defaults to 20 seconds.

.EXAMPLE
    pwsh -NoProfile -File ./smoke/windows/example-smoke.ps1

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File ./smoke/windows/example-smoke.ps1 -ExePath 'C:\Program Files\Demo\demo.exe'
#>
[CmdletBinding()]
param(
    [string]$ExePath,

    [string]$OutputDirectory,

    [string]$Hotkey = 'Ctrl+Shift+F9',

    [int]$TimeoutSeconds = 20
)

$ErrorActionPreference = 'Stop'

$checkCount = 0

function Assert-True {
    param(
        [Parameter(Mandatory = $true)]
        [bool]$Condition,

        [Parameter(Mandatory = $true)]
        [string]$Message
    )

    $script:checkCount = $script:checkCount + 1
    if (-not $Condition) {
        throw "FAIL  $Message"
    }
    Write-Host "PASS  $Message" -ForegroundColor Green
}

function Write-Section {
    param([Parameter(Mandatory = $true)][string]$Name)
    Write-Host ''
    Write-Host "--- $Name" -ForegroundColor Cyan
}

$modulePath = Join-Path $PSScriptRoot 'QaSmoke.psm1'
Import-Module $modulePath -Force

if (-not $OutputDirectory) {
    if ($env:QA_SMOKE_ARTIFACTS) {
        $OutputDirectory = $env:QA_SMOKE_ARTIFACTS
    }
    else {
        $OutputDirectory = Join-Path $PSScriptRoot 'artifacts'
    }
}
if (-not (Test-Path -LiteralPath $OutputDirectory)) {
    New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
}
$resultPath = Join-Path $OutputDirectory 'smoke-result.json'
$transcriptPath = Join-Path $OutputDirectory 'smoke-transcript.txt'

$transcriptStarted = $false
try {
    Start-Transcript -Path $transcriptPath -Force | Out-Null
    $transcriptStarted = $true
}
catch {
    Write-Warning "Could not start a transcript: $($_.Exception.Message)"
}

$app = $null
$target = $null

try {
    Write-Host "qa-toolkit Windows smoke example (PowerShell $($PSVersionTable.PSVersion))" -ForegroundColor White

    Write-Section 'Application under test'
    if (-not $ExePath) {
        $ExePath = (Get-Process -Id $PID).Path
    }
    $app = Start-AppUnderTest -ExePath $ExePath -Arguments @(
        '-NoProfile'
        '-Command'
        'Start-Sleep -Seconds 60'
    )
    Assert-True ($null -ne $app.Process) 'application process started'
    Assert-True (-not $app.Process.HasExited) 'application process is still running'
    Assert-True ($app.IsolatedLocalAppData) 'LOCALAPPDATA isolation is enabled'
    Assert-True (Test-Path -LiteralPath $app.LocalAppData) 'isolated LOCALAPPDATA folder exists'
    Assert-True ($app.LocalAppData -ne $env:LOCALAPPDATA) 'isolated LOCALAPPDATA differs from the real profile'
    Write-Host "      app id: $($app.Id)"
    Write-Host "      isolated LOCALAPPDATA: $($app.LocalAppData)"

    Write-Section 'Fake original window'
    $titleSuffix = [guid]::NewGuid().ToString('N').Substring(0, 8)
    $target = New-TargetWindow -Title "qa-smoke-target-$titleSuffix" -Text 'paste here' -Width 460 -Height 220
    Assert-True (Wait-WindowVisible -Title $target.Title -TimeoutSeconds $TimeoutSeconds) 'target window became visible'
    $rect = Get-WindowRect -Title $target.Title
    Assert-True ($rect.Width -ge 200) "target window width is plausible ($($rect.Width)px)"
    Assert-True ($rect.Height -ge 100) "target window height is plausible ($($rect.Height)px)"
    Assert-True ([bool]$rect.Visible) 'Get-WindowRect reports the window as visible'
    Write-Host "      window rect: $($rect.Left),$($rect.Top) $($rect.Width)x$($rect.Height)"

    Write-Section 'Hotkey and focus'
    Send-Hotkey -Keys $Hotkey -WindowTitle $target.Title -RequireForeground
    $foreground = Get-ForegroundWindowTitle
    Assert-True ($foreground -eq $target.Title) "foreground title returned to the original window ('$foreground')"
    $rectAfter = Get-WindowRect -Title $target.Title
    Assert-True (($rectAfter.Width -eq $rect.Width) -and ($rectAfter.Height -eq $rect.Height)) 'window rectangle is unchanged after the hotkey'

    Write-Section 'Clipboard'
    $payload = 'qa-toolkit-smoke-' + [guid]::NewGuid().ToString('N')
    Set-ClipboardText -Text $payload
    Assert-True (Wait-ClipboardText -Text $payload -TimeoutSeconds $TimeoutSeconds) 'clipboard contains the payload'
    Assert-True ((Get-ClipboardText) -eq $payload) 'clipboard round-trips the payload'

    $result = [pscustomobject]@{
        status       = 'PASS'
        checks       = $checkCount
        powershell   = $PSVersionTable.PSVersion.ToString()
        appExe       = $app.ExePath
        appId        = $app.Id
        localAppData = $app.LocalAppData
        windowTitle  = $target.Title
        windowRect   = [pscustomobject]@{
            left   = $rect.Left
            top    = $rect.Top
            width  = $rect.Width
            height = $rect.Height
        }
        finishedAt   = (Get-Date).ToString('o')
    }
    $result | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $resultPath -Encoding UTF8

    Write-Host ''
    Write-Host "PASS  example-smoke finished with $checkCount checks" -ForegroundColor Green
    Write-Host "      result: $resultPath" -ForegroundColor DarkGray
    exit 0
}
catch {
    Write-Host ''
    Write-Host "FAIL  $($_.Exception.Message)" -ForegroundColor Red
    [pscustomobject]@{
        status     = 'FAIL'
        checks     = $checkCount
        powershell = $PSVersionTable.PSVersion.ToString()
        error      = $_.Exception.Message
        finishedAt = (Get-Date).ToString('o')
    } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $resultPath -Encoding UTF8
    exit 1
}
finally {
    if ($target) {
        try { Stop-TargetWindow -Window $target } catch { Write-Warning "Target window cleanup failed: $($_.Exception.Message)" }
    }
    if ($app) {
        try { Stop-AppUnderTest -App $app } catch { Write-Warning "App cleanup failed: $($_.Exception.Message)" }
    }
    if ($transcriptStarted) {
        try { Stop-Transcript | Out-Null } catch { }
    }
}
