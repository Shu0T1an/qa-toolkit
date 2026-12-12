#Requires -Version 5.1
<#
.SYNOPSIS
    Project-agnostic Windows smoke-test helpers for qa-toolkit.

.DESCRIPTION
    Provides process/window/clipboard/hotkey primitives used by desktop app smoke
    tests (Tauri, Electron, WPF, WinForms, ...). Works with Windows PowerShell 5.1
    and PowerShell 7+ (pwsh). All Win32 access lives behind a small Add-Type
    shim so no external modules are required.

.NOTES
    The module never hardcodes an application path, window title or port.
    Paths are always composed with Join-Path.
#>

$script:QaSmokeNativeSource = @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

namespace QaSmoke
{
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public static class Native
    {
        public const uint WM_CLOSE = 0x0010;
        public const int SW_RESTORE = 9;

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern IntPtr FindWindowW(string lpClassName, string lpWindowName);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern int GetWindowTextW(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        public static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool PostMessageW(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

        [DllImport("user32.dll")]
        public static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr lpdwProcessId);

        [DllImport("kernel32.dll")]
        public static extern uint GetCurrentThreadId();

        [DllImport("user32.dll")]
        public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        public static string GetWindowTitle(IntPtr hWnd)
        {
            StringBuilder builder = new StringBuilder(1024);
            GetWindowTextW(hWnd, builder, builder.Capacity);
            return builder.ToString();
        }

        /// <summary>
        /// Exact-title search. PowerShell marshals $null strings as "", which
        /// FindWindowW treats as an empty class name, so call it from C#.
        /// </summary>
        public static IntPtr FindWindowByTitle(string title)
        {
            return FindWindowW(null, title);
        }

        /// <summary>
        /// Best-effort foreground activation. Windows normally refuses
        /// SetForegroundWindow from a non-foreground process, so temporarily
        /// attach to the foreground thread's input queue first.
        /// </summary>
        public static bool ForceForeground(IntPtr hWnd)
        {
            if (hWnd == IntPtr.Zero) return false;

            IntPtr foreground = GetForegroundWindow();
            uint foregroundThread = GetWindowThreadProcessId(foreground, IntPtr.Zero);
            uint currentThread = GetCurrentThreadId();
            bool attached = false;

            if (foregroundThread != 0 && foregroundThread != currentThread)
            {
                attached = AttachThreadInput(foregroundThread, currentThread, true);
            }

            try
            {
                ShowWindow(hWnd, SW_RESTORE);
                BringWindowToTop(hWnd);
                return SetForegroundWindow(hWnd);
            }
            finally
            {
                if (attached)
                {
                    AttachThreadInput(foregroundThread, currentThread, false);
                }
            }
        }
    }

    public static class Clipboard
    {
        private const uint CF_UNICODETEXT = 13;
        private const uint GMEM_MOVEABLE = 0x0002;

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool OpenClipboard(IntPtr hWndNewOwner);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool CloseClipboard();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool EmptyClipboard();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SetClipboardData(uint uFormat, IntPtr hMem);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr GetClipboardData(uint uFormat);

        [DllImport("user32.dll")]
        private static extern bool IsClipboardFormatAvailable(uint format);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GlobalLock(IntPtr hMem);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GlobalUnlock(IntPtr hMem);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr GlobalFree(IntPtr hMem);

        private static void OpenWithRetry()
        {
            Exception last = null;
            for (int attempt = 0; attempt < 40; attempt++)
            {
                if (OpenClipboard(IntPtr.Zero)) return;
                last = new Win32Exception(Marshal.GetLastWin32Error());
                System.Threading.Thread.Sleep(50);
            }
            throw new InvalidOperationException("Could not open the clipboard; another process is holding it.", last);
        }

        public static void SetText(string text)
        {
            if (text == null) text = String.Empty;

            OpenWithRetry();
            IntPtr handle = IntPtr.Zero;
            try
            {
                if (!EmptyClipboard())
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "EmptyClipboard failed.");
                }

                byte[] bytes = Encoding.Unicode.GetBytes(text + "\0");
                handle = GlobalAlloc(GMEM_MOVEABLE, (UIntPtr)(uint)bytes.Length);
                if (handle == IntPtr.Zero)
                {
                    throw new OutOfMemoryException("GlobalAlloc failed for the clipboard buffer.");
                }

                IntPtr target = GlobalLock(handle);
                if (target == IntPtr.Zero)
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "GlobalLock failed.");
                }

                try
                {
                    Marshal.Copy(bytes, 0, target, bytes.Length);
                }
                finally
                {
                    GlobalUnlock(handle);
                }

                if (SetClipboardData(CF_UNICODETEXT, handle) == IntPtr.Zero)
                {
                    throw new Win32Exception(Marshal.GetLastWin32Error(), "SetClipboardData failed.");
                }

                // Ownership of the memory has been transferred to the clipboard.
                handle = IntPtr.Zero;
            }
            finally
            {
                if (handle != IntPtr.Zero) GlobalFree(handle);
                CloseClipboard();
            }
        }

        public static string GetText()
        {
            if (!IsClipboardFormatAvailable(CF_UNICODETEXT)) return null;

            OpenWithRetry();
            IntPtr handle = IntPtr.Zero;
            IntPtr pointer = IntPtr.Zero;
            try
            {
                handle = GetClipboardData(CF_UNICODETEXT);
                if (handle == IntPtr.Zero) return null;

                pointer = GlobalLock(handle);
                if (pointer == IntPtr.Zero) return null;

                try
                {
                    return Marshal.PtrToStringUni(pointer);
                }
                finally
                {
                    GlobalUnlock(handle);
                }
            }
            finally
            {
                CloseClipboard();
            }
        }
    }
}
'@

$script:QaSmokeNativeInitialized = $false

function Initialize-QaSmokeNative {
    <#
    .SYNOPSIS
        Compiles the Win32 helper assembly on first use.
    .DESCRIPTION
        Idempotent. Safe to call from every public function; the type check keeps
        repeated imports cheap.
    #>
    if ($script:QaSmokeNativeInitialized) { return }
    if (-not ('QaSmoke.Native' -as [type])) {
        Add-Type -TypeDefinition $script:QaSmokeNativeSource -Language CSharp
    }
    $script:QaSmokeNativeInitialized = $true
}

function Resolve-QaWindowHandle {
    <#
    .SYNOPSIS
        Resolves a window handle from an explicit handle or an exact window title.
    .PARAMETER Title
        Exact window title (FindWindowW semantics).
    .PARAMETER Handle
        Explicit HWND. Wins over Title when non-zero.
    #>
    param(
        [string]$Title,
        [IntPtr]$Handle = [IntPtr]::Zero
    )

    Initialize-QaSmokeNative
    if ($Handle -ne [IntPtr]::Zero) { return $Handle }
    if ([string]::IsNullOrEmpty($Title)) {
        throw 'Provide either -Title or -Handle to identify the window.'
    }

    $found = [QaSmoke.Native]::FindWindowByTitle($Title)
    if ($found -eq [IntPtr]::Zero) {
        throw "Window with title '$Title' was not found."
    }
    return $found
}

function ConvertTo-QaArgumentString {
    <#
    .SYNOPSIS
        Joins an argument array into a ProcessStartInfo.Arguments string.
    .DESCRIPTION
        Quotes arguments that contain whitespace or double quotes. Internal helper.
    .PARAMETER Arguments
        Argument list to join.
    #>
    param([string[]]$Arguments)

    if (-not $Arguments -or $Arguments.Count -eq 0) { return '' }
    $parts = foreach ($argument in $Arguments) {
        if ($null -eq $argument) {
            '""'
        }
        elseif ($argument -match '[\s"]') {
            '"' + ($argument -replace '"', '\"') + '"'
        }
        else {
            $argument
        }
    }
    return ($parts -join ' ')
}

function Start-AppUnderTest {
    <#
    .SYNOPSIS
        Starts the application under test with an isolated LOCALAPPDATA folder.

    .DESCRIPTION
        Launches an executable with a private LOCALAPPDATA so the smoke run never
        touches the developer's real application state. The isolated folder is
        created under $env:QA_SMOKE_ARTIFACTS when set, otherwise under the system
        temp directory, and is returned for debugging.

    .PARAMETER ExePath
        Path to the application executable.

    .PARAMETER Arguments
        Optional argument list passed to the executable.

    .PARAMETER WorkingDirectory
        Working directory for the process. Defaults to the executable's folder.

    .PARAMETER LocalAppDataPath
        Use a specific isolated LOCALAPPDATA folder instead of a random one.

    .PARAMETER NoIsolation
        Do not isolate LOCALAPPDATA (the child inherits the current environment).

    .PARAMETER WaitForWindowTitle
        Optional exact window title to wait for before returning.

    .PARAMETER TimeoutSeconds
        Timeout for -WaitForWindowTitle. Defaults to 15 seconds.

    .EXAMPLE
        $app = Start-AppUnderTest -ExePath 'C:\Program Files\Demo\demo.exe'
        ...
        Stop-AppUnderTest -App $app

    .OUTPUTS
        PSCustomObject with Process, Id, ExePath, LocalAppData and IsolatedLocalAppData.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, Position = 0)]
        [string]$ExePath,

        [string[]]$Arguments = @(),

        [string]$WorkingDirectory,

        [string]$LocalAppDataPath,

        [switch]$NoIsolation,

        [string]$WaitForWindowTitle,

        [int]$TimeoutSeconds = 15
    )

    Initialize-QaSmokeNative

    $resolvedExe = (Resolve-Path -LiteralPath $ExePath -ErrorAction Stop).ProviderPath
    if (-not $WorkingDirectory) {
        $WorkingDirectory = Split-Path -Parent $resolvedExe
    }

    $isolated = $false
    if (-not $NoIsolation) {
        if (-not $LocalAppDataPath) {
            if ($env:QA_SMOKE_ARTIFACTS) {
                $root = $env:QA_SMOKE_ARTIFACTS
            }
            else {
                $root = [System.IO.Path]::GetTempPath()
            }
            $folderName = 'qa-smoke-appdata-' + [guid]::NewGuid().ToString('N')
            $LocalAppDataPath = Join-Path $root $folderName
        }
        if (-not (Test-Path -LiteralPath $LocalAppDataPath)) {
            New-Item -ItemType Directory -Path $LocalAppDataPath -Force | Out-Null
        }
        $isolated = $true
    }

    $startInfo = New-Object System.Diagnostics.ProcessStartInfo
    $startInfo.FileName = $resolvedExe
    $startInfo.Arguments = ConvertTo-QaArgumentString -Arguments $Arguments
    $startInfo.WorkingDirectory = $WorkingDirectory
    $startInfo.UseShellExecute = $false
    if ($isolated) {
        $startInfo.EnvironmentVariables['LOCALAPPDATA'] = $LocalAppDataPath
    }

    $process = [System.Diagnostics.Process]::Start($startInfo)
    if (-not $process) {
        throw "Failed to start '$resolvedExe'."
    }

    $app = [pscustomobject]@{
        PSTypeName           = 'QaSmoke.AppUnderTest'
        ExePath              = $resolvedExe
        Arguments            = @($Arguments)
        WorkingDirectory     = $WorkingDirectory
        Process              = $process
        Id                   = $process.Id
        LocalAppData         = $LocalAppDataPath
        IsolatedLocalAppData = $isolated
        StartedAt            = Get-Date
    }

    if ($WaitForWindowTitle) {
        if (-not (Wait-WindowVisible -Title $WaitForWindowTitle -TimeoutSeconds $TimeoutSeconds)) {
            throw "Application started but window '$WaitForWindowTitle' never became visible."
        }
    }

    return $app
}

function Stop-AppUnderTest {
    <#
    .SYNOPSIS
        Stops an application started with Start-AppUnderTest.

    .DESCRIPTION
        Kills the process if it is still running and removes the isolated
        LOCALAPPDATA folder unless -KeepLocalAppData is specified.

    .PARAMETER App
        Object returned by Start-AppUnderTest.

    .PARAMETER KeepLocalAppData
        Keep the isolated LOCALAPPDATA folder for post-mortem inspection.

    .PARAMETER TimeoutSeconds
        How long to wait for a graceful exit after Kill(). Defaults to 5 seconds.

    .EXAMPLE
        Stop-AppUnderTest -App $app
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, ValueFromPipeline = $true)]
        $App,

        [switch]$KeepLocalAppData,

        [int]$TimeoutSeconds = 5
    )

    process {
        if ($null -eq $App) { return }

        if ($App.Process -and -not $App.Process.HasExited) {
            try {
                $App.Process.Kill()
                [void]$App.Process.WaitForExit($TimeoutSeconds * 1000)
            }
            catch {
                Write-Warning "Failed to stop process $($App.Id): $($_.Exception.Message)"
            }
        }

        if (-not $KeepLocalAppData -and $App.IsolatedLocalAppData -and $App.LocalAppData) {
            if (Test-Path -LiteralPath $App.LocalAppData) {
                Remove-Item -LiteralPath $App.LocalAppData -Recurse -Force -ErrorAction SilentlyContinue
            }
        }
    }
}

function New-TargetWindow {
    <#
    .SYNOPSIS
        Creates a real WinForms window that acts as the "original" app window.

    .DESCRIPTION
        Spawns a small text-box window on a dedicated STA runspace with a normal
        message loop, so window discovery, hotkeys and focus checks behave like a
        real application. Use it as the drop target for a global-hotkey smoke test.

    .PARAMETER Title
        Exact window title. Use a unique value (for example a GUID suffix) so
        FindWindowW cannot match an unrelated window.

    .PARAMETER Text
        Initial content of the text box.

    .PARAMETER Width
        Window width in pixels. Defaults to 420.

    .PARAMETER Height
        Window height in pixels. Defaults to 200.

    .PARAMETER TimeoutSeconds
        How long to wait for the window to be created. Defaults to 15 seconds.

    .EXAMPLE
        $target = New-TargetWindow -Title 'QA target 42' -Text 'paste here'
        Wait-WindowVisible -Title $target.Title -ThrowIfTimeout | Out-Null
        Stop-TargetWindow -Window $target

    .OUTPUTS
        PSCustomObject with Title, Handle, Width, Height and the background runspace.
    #>
    [CmdletBinding()]
    param(
        [string]$Title = 'qa-smoke target',

        [string]$Text = 'qa-smoke target window',

        [int]$Width = 420,

        [int]$Height = 200,

        [int]$TimeoutSeconds = 15
    )

    Initialize-QaSmokeNative

    $state = [hashtable]::Synchronized(@{
            Ready  = $false
            Closed = $false
            Error  = $null
            Handle = [IntPtr]::Zero
        })

    $windowScript = @'
param($State, $Title, $Text, $Width, $Height)

try {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing

    $form = New-Object System.Windows.Forms.Form
    $form.Text = $Title
    $form.Width = $Width
    $form.Height = $Height
    $form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen

    $textBox = New-Object System.Windows.Forms.TextBox
    $textBox.Multiline = $true
    $textBox.Dock = [System.Windows.Forms.DockStyle]::Fill
    $textBox.Text = $Text
    $textBox.Name = 'QaSmokeTargetText'
    $null = $form.Controls.Add($textBox)

    $form.Add_FormClosed({
            $State.Closed = $true
        })

    $form.Show()
    $State.Handle = $form.Handle
    $State.Ready = $true
    [System.Windows.Forms.Application]::Run($form)
}
catch {
    $State.Error = $_.Exception.ToString()
    $State.Ready = $true
}
'@

    $runspace = [runspacefactory]::CreateRunspace()
    try {
        $runspace.ApartmentState = [System.Threading.ApartmentState]::STA
        $runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    }
    catch {
        Write-Verbose "Could not configure an STA runspace, continuing with the default: $($_.Exception.Message)"
    }
    $runspace.Open()

    $powerShell = [powershell]::Create()
    $powerShell.Runspace = $runspace
    [void]$powerShell.AddScript($windowScript).AddArgument($state).AddArgument($Title).AddArgument($Text).AddArgument($Width).AddArgument($Height)
    $asyncResult = $powerShell.BeginInvoke()

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while (-not $state.Ready -and (Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 50
    }

    if ($state.Error) {
        try { $powerShell.Dispose() } catch { }
        try { $runspace.Dispose() } catch { }
        throw "New-TargetWindow failed: $($state.Error)"
    }
    if (-not $state.Ready) {
        try { $powerShell.Dispose() } catch { }
        try { $runspace.Dispose() } catch { }
        throw "New-TargetWindow timed out after $TimeoutSeconds seconds."
    }

    return [pscustomobject]@{
        PSTypeName  = 'QaSmoke.TargetWindow'
        Title       = $Title
        Text        = $Text
        Width       = $Width
        Height      = $Height
        Handle      = $state.Handle
        State       = $state
        Runspace    = $runspace
        PowerShell  = $powerShell
        AsyncResult = $asyncResult
    }
}

function Stop-TargetWindow {
    <#
    .SYNOPSIS
        Closes a window created with New-TargetWindow and releases its runspace.

    .PARAMETER Window
        Object returned by New-TargetWindow.

    .PARAMETER TimeoutSeconds
        How long to wait for the window to close. Defaults to 5 seconds.

    .EXAMPLE
        Stop-TargetWindow -Window $target
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, ValueFromPipeline = $true)]
        $Window,

        [int]$TimeoutSeconds = 5
    )

    process {
        if ($null -eq $Window) { return }
        Initialize-QaSmokeNative

        $handle = [IntPtr]$Window.Handle
        if ($handle -ne [IntPtr]::Zero -and [QaSmoke.Native]::IsWindow($handle)) {
            [void][QaSmoke.Native]::PostMessageW($handle, [QaSmoke.Native]::WM_CLOSE, [IntPtr]::Zero, [IntPtr]::Zero)
            $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
            while ((Get-Date) -lt $deadline -and [QaSmoke.Native]::IsWindow($handle)) {
                Start-Sleep -Milliseconds 50
            }
        }

        if ($Window.PowerShell -and $Window.AsyncResult) {
            try {
                [void]$Window.PowerShell.EndInvoke($Window.AsyncResult)
            }
            catch {
                Write-Verbose "Target window runspace ended with an error: $($_.Exception.Message)"
            }
            try { $Window.PowerShell.Dispose() } catch { }
        }
        if ($Window.Runspace) {
            try { $Window.Runspace.Dispose() } catch { }
        }
    }
}

function Send-Hotkey {
    <#
    .SYNOPSIS
        Sends a key combination to the foreground window via keybd_event.

    .DESCRIPTION
        Accepts human-readable combinations such as 'Ctrl+Shift+V', 'Alt+F4' or
        'Ctrl+Shift+Space'. Modifiers are pressed in order, held, then released in
        reverse order. Optionally activates a target window first (SetForegroundWindow
        with an AttachThreadInput fallback) so the hotkey lands where expected.

    .PARAMETER Keys
        Key combination, e.g. 'Ctrl+Shift+V'.

    .PARAMETER WindowTitle
        Optional exact window title to activate before sending the keys.

    .PARAMETER Handle
        Optional HWND to activate before sending the keys.

    .PARAMETER DelayMilliseconds
        Delay between key down and key up (and between modifiers). Defaults to 60.

    .PARAMETER SkipActivate
        Do not activate a window; send to whatever is currently foreground.

    .PARAMETER RequireForeground
        Fail if the requested window could not be brought to the foreground.

    .EXAMPLE
        Send-Hotkey -Keys 'Ctrl+Shift+V' -WindowTitle 'QA target 42'

    .EXAMPLE
        Send-Hotkey -Keys 'Alt+F4'
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, Position = 0)]
        [string]$Keys,

        [string]$WindowTitle,

        [IntPtr]$Handle = [IntPtr]::Zero,

        [int]$DelayMilliseconds = 60,

        [switch]$SkipActivate,

        [switch]$RequireForeground
    )

    Initialize-QaSmokeNative

    $virtualKeys = @{
        'ctrl'      = 0x11
        'control'   = 0x11
        'shift'     = 0x10
        'alt'       = 0x12
        'win'       = 0x5B
        'meta'      = 0x5B
        'enter'     = 0x0D
        'return'    = 0x0D
        'esc'       = 0x1B
        'escape'    = 0x1B
        'tab'       = 0x09
        'space'     = 0x20
        'backspace' = 0x08
        'delete'    = 0x2E
        'insert'    = 0x2D
        'home'      = 0x24
        'end'       = 0x23
        'pageup'    = 0x21
        'pagedown'  = 0x22
        'up'        = 0x26
        'down'      = 0x28
        'left'      = 0x25
        'right'     = 0x27
        'plus'      = 0xBB
        'minus'     = 0xBD
    }

    $parts = @($Keys -split '\+' | Where-Object { $_ -ne '' })
    if ($parts.Count -eq 0) {
        throw "Send-Hotkey: '$Keys' does not contain any key."
    }

    $codes = @()
    foreach ($part in $parts) {
        $name = $part.Trim().ToLowerInvariant()
        if ($virtualKeys.ContainsKey($name)) {
            $codes += [byte]$virtualKeys[$name]
        }
        elseif ($name -match '^f([1-9]|1[0-9]|2[0-4])$') {
            $codes += [byte](0x70 + [int]$Matches[1] - 1)
        }
        elseif ($name -match '^[a-z]$') {
            $codes += [byte]([int][char]$name.ToUpperInvariant())
        }
        elseif ($name -match '^[0-9]$') {
            $codes += [byte](0x30 + [int]$name)
        }
        else {
            throw "Send-Hotkey: unknown key '$part' in '$Keys'."
        }
    }

    if (-not $SkipActivate) {
        $target = [IntPtr]::Zero
        if ($Handle -ne [IntPtr]::Zero) {
            $target = $Handle
        }
        elseif ($WindowTitle) {
            $target = [QaSmoke.Native]::FindWindowByTitle($WindowTitle)
            if ($target -eq [IntPtr]::Zero) {
                throw "Send-Hotkey: window '$WindowTitle' was not found."
            }
        }

        if ($target -ne [IntPtr]::Zero) {
            [void][QaSmoke.Native]::ForceForeground($target)
            Start-Sleep -Milliseconds 150
            if ($RequireForeground) {
                $foreground = [QaSmoke.Native]::GetForegroundWindow()
                if ($foreground -ne $target) {
                    throw "Send-Hotkey: window '$WindowTitle' could not be activated (foreground is '$([QaSmoke.Native]::GetWindowTitle($foreground))')."
                }
            }
        }
    }

    $keyUpFlag = 0x0002
    $modifierCount = $codes.Count - 1
    $mainKey = $codes[$codes.Count - 1]

    for ($index = 0; $index -lt $modifierCount; $index++) {
        [QaSmoke.Native]::keybd_event($codes[$index], [byte]0, [uint32]0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds $DelayMilliseconds
    }

    [QaSmoke.Native]::keybd_event($mainKey, [byte]0, [uint32]0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds $DelayMilliseconds
    [QaSmoke.Native]::keybd_event($mainKey, [byte]0, [uint32]$keyUpFlag, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds $DelayMilliseconds

    for ($index = $modifierCount - 1; $index -ge 0; $index--) {
        [QaSmoke.Native]::keybd_event($codes[$index], [byte]0, [uint32]$keyUpFlag, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds $DelayMilliseconds
    }
}

function Get-WindowRect {
    <#
    .SYNOPSIS
        Returns the screen rectangle of a window.

    .DESCRIPTION
        Uses FindWindowW + GetWindowRect. Fails when the window does not exist.

    .PARAMETER Title
        Exact window title.

    .PARAMETER Handle
        Explicit HWND. Wins over Title when non-zero.

    .EXAMPLE
        $rect = Get-WindowRect -Title 'QA target 42'
        if ($rect.Width -lt 100) { throw 'window is too small' }

    .OUTPUTS
        PSCustomObject with Title, Handle, Left, Top, Right, Bottom, Width, Height, Visible.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Position = 0)]
        [string]$Title,

        [IntPtr]$Handle = [IntPtr]::Zero
    )

    Initialize-QaSmokeNative

    $window = Resolve-QaWindowHandle -Title $Title -Handle $Handle
    $rect = New-Object QaSmoke.RECT
    if (-not [QaSmoke.Native]::GetWindowRect($window, [ref]$rect)) {
        throw "GetWindowRect failed for window '$Title'."
    }

    return [pscustomobject]@{
        PSTypeName = 'QaSmoke.WindowRect'
        Title      = [QaSmoke.Native]::GetWindowTitle($window)
        Handle     = $window
        Left       = $rect.Left
        Top        = $rect.Top
        Right      = $rect.Right
        Bottom     = $rect.Bottom
        Width      = $rect.Right - $rect.Left
        Height     = $rect.Bottom - $rect.Top
        Visible    = [QaSmoke.Native]::IsWindowVisible($window)
    }
}

function Wait-WindowVisible {
    <#
    .SYNOPSIS
        Waits until a window exists and IsWindowVisible reports true.

    .PARAMETER Title
        Exact window title.

    .PARAMETER Handle
        Explicit HWND. Wins over Title when non-zero.

    .PARAMETER TimeoutSeconds
        Maximum wait. Defaults to 10 seconds.

    .PARAMETER PollMilliseconds
        Poll interval. Defaults to 100 ms.

    .PARAMETER ThrowIfTimeout
        Throw instead of returning $false when the window never appears.

    .EXAMPLE
        Wait-WindowVisible -Title 'QA target 42' -ThrowIfTimeout | Out-Null

    .OUTPUTS
        System.Boolean
    #>
    [CmdletBinding()]
    param(
        [Parameter(Position = 0)]
        [string]$Title,

        [IntPtr]$Handle = [IntPtr]::Zero,

        [int]$TimeoutSeconds = 10,

        [int]$PollMilliseconds = 100,

        [switch]$ThrowIfTimeout
    )

    Initialize-QaSmokeNative

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $visible = $false
    $window = [IntPtr]::Zero

    while ((Get-Date) -lt $deadline) {
        if ($Handle -ne [IntPtr]::Zero) {
            $window = $Handle
        }
        elseif ($Title) {
            $window = [QaSmoke.Native]::FindWindowByTitle($Title)
        }

        if ($window -ne [IntPtr]::Zero -and [QaSmoke.Native]::IsWindowVisible($window)) {
            $visible = $true
            break
        }
        Start-Sleep -Milliseconds $PollMilliseconds
    }

    if (-not $visible -and $ThrowIfTimeout) {
        throw "Window '$Title' did not become visible within $TimeoutSeconds seconds."
    }
    return $visible
}

function Get-ForegroundWindowTitle {
    <#
    .SYNOPSIS
        Returns the title of the current foreground window.

    .DESCRIPTION
        Useful to prove focus returned to the original window after a global
        hotkey or paste operation.

    .EXAMPLE
        $foreground = Get-ForegroundWindowTitle
        if ($foreground -ne $target.Title) { throw "focus is on '$foreground'" }

    .OUTPUTS
        System.String
    #>
    [CmdletBinding()]
    param()

    Initialize-QaSmokeNative
    $window = [QaSmoke.Native]::GetForegroundWindow()
    if ($window -eq [IntPtr]::Zero) { return '' }
    return [QaSmoke.Native]::GetWindowTitle($window)
}

function Set-ClipboardText {
    <#
    .SYNOPSIS
        Puts Unicode text on the Windows clipboard.

    .DESCRIPTION
        Uses the Win32 clipboard API directly (not System.Windows.Forms), so it
        works from both Windows PowerShell 5.1 and pwsh 7 regardless of apartment
        state. Retries while another process holds the clipboard.

    .PARAMETER Text
        Text to place on the clipboard. Empty strings are allowed.

    .EXAMPLE
        Set-ClipboardText -Text 'hello from qa-toolkit'

    .EXAMPLE
        'piped text' | Set-ClipboardText
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, ValueFromPipeline = $true, Position = 0)]
        [AllowEmptyString()]
        [string]$Text
    )

    process {
        Initialize-QaSmokeNative
        [QaSmoke.Clipboard]::SetText($Text)
    }
}

function Get-ClipboardText {
    <#
    .SYNOPSIS
        Reads Unicode text from the Windows clipboard.

    .DESCRIPTION
        Returns $null when no text format is available. Never throws for an empty
        clipboard; does throw when the clipboard cannot be opened at all.

    .EXAMPLE
        $current = Get-ClipboardText

    .OUTPUTS
        System.String or $null
    #>
    [CmdletBinding()]
    param()

    Initialize-QaSmokeNative
    return [QaSmoke.Clipboard]::GetText()
}

function Wait-ClipboardText {
    <#
    .SYNOPSIS
        Waits until the clipboard text equals the expected value.

    .DESCRIPTION
        Polls Get-ClipboardText until it matches exactly (case-sensitive).

    .PARAMETER Text
        Expected clipboard text.

    .PARAMETER TimeoutSeconds
        Maximum wait. Defaults to 10 seconds.

    .PARAMETER PollMilliseconds
        Poll interval. Defaults to 100 ms.

    .PARAMETER ThrowIfTimeout
        Throw instead of returning $false when the text never matches.

    .EXAMPLE
        Wait-ClipboardText -Text 'hello from qa-toolkit' -ThrowIfTimeout | Out-Null

    .OUTPUTS
        System.Boolean
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true, Position = 0)]
        [AllowEmptyString()]
        [string]$Text,

        [int]$TimeoutSeconds = 10,

        [int]$PollMilliseconds = 100,

        [switch]$ThrowIfTimeout
    )

    Initialize-QaSmokeNative

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $matched = $false
    $lastValue = $null

    while ((Get-Date) -lt $deadline) {
        $lastValue = [QaSmoke.Clipboard]::GetText()
        if ([string]::Equals($lastValue, $Text, [System.StringComparison]::Ordinal)) {
            $matched = $true
            break
        }
        Start-Sleep -Milliseconds $PollMilliseconds
    }

    if (-not $matched -and $ThrowIfTimeout) {
        throw "Clipboard text did not become '$Text' within $TimeoutSeconds seconds (last value: '$lastValue')."
    }
    return $matched
}

Export-ModuleMember -Function @(
    'Start-AppUnderTest'
    'Stop-AppUnderTest'
    'New-TargetWindow'
    'Stop-TargetWindow'
    'Send-Hotkey'
    'Get-WindowRect'
    'Wait-WindowVisible'
    'Get-ForegroundWindowTitle'
    'Set-ClipboardText'
    'Get-ClipboardText'
    'Wait-ClipboardText'
)
