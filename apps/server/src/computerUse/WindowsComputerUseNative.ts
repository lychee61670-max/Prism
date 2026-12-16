// C# helper compiled once per PowerShell session (Add-Type).
// Must stay C# 5 compatible: Windows PowerShell 5.1 compiles with the .NET Framework compiler.
export const WINDOWS_NATIVE_SOURCE = String.raw`
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading;

namespace RelayComputerUse {
  public static class Native {
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
    [StructLayout(LayoutKind.Sequential)] struct HARDWAREINPUT { public uint uMsg; public ushort wParamL; public ushort wParamH; }
    [StructLayout(LayoutKind.Explicit)] struct InputUnion { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; [FieldOffset(0)] public HARDWAREINPUT hi; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public InputUnion u; }

    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint attach, uint attachTo, bool doAttach);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();

    const uint INPUT_MOUSE = 0;
    const uint INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_EXTENDEDKEY = 0x1;
    const uint KEYEVENTF_KEYUP = 0x2;
    const uint KEYEVENTF_UNICODE = 0x4;
    const uint MOUSEEVENTF_MOVE = 0x1;
    const uint MOUSEEVENTF_LEFTDOWN = 0x2;
    const uint MOUSEEVENTF_LEFTUP = 0x4;
    const uint MOUSEEVENTF_RIGHTDOWN = 0x8;
    const uint MOUSEEVENTF_RIGHTUP = 0x10;
    const uint MOUSEEVENTF_WHEEL = 0x800;
    const uint MOUSEEVENTF_HWHEEL = 0x1000;
    const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
    const uint MOUSEEVENTF_ABSOLUTE = 0x8000;
    const int WHEEL_DELTA = 120;

    public static void Init() {
      try {
        // Per-monitor DPI awareness v2 so coordinates and captures use physical pixels.
        if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return;
      } catch (EntryPointNotFoundException) { }
      SetProcessDPIAware();
    }

    static int ScreenLeft() { return GetSystemMetrics(76); }
    static int ScreenTop() { return GetSystemMetrics(77); }
    public static int ScreenWidth() { return GetSystemMetrics(78); }
    public static int ScreenHeight() { return GetSystemMetrics(79); }

    public static int[] Cursor() {
      POINT point;
      GetCursorPos(out point);
      return new int[] { point.X - ScreenLeft(), point.Y - ScreenTop() };
    }

    /** False when the session is locked or has no interactive desktop, so input cannot be delivered. */
    public static bool InputDesktopAvailable() {
      IntPtr desktop = OpenInputDesktop(0, false, 0x0100);
      if (desktop == IntPtr.Zero) return false;
      CloseDesktop(desktop);
      return true;
    }

    static string AppName(Process process) {
      if (string.Equals(process.ProcessName, "ApplicationFrameHost", StringComparison.OrdinalIgnoreCase)) {
        string title = process.MainWindowTitle;
        if (!string.IsNullOrEmpty(title)) return title;
      }
      try {
        string description = process.MainModule.FileVersionInfo.FileDescription;
        if (!string.IsNullOrEmpty(description) && description.Trim().Length > 0) return description.Trim();
      } catch { }
      return process.ProcessName;
    }

    public static string FrontmostApp() {
      IntPtr hwnd = GetForegroundWindow();
      if (hwnd == IntPtr.Zero) return null;
      uint pid;
      GetWindowThreadProcessId(hwnd, out pid);
      if (pid == 0) return null;
      try {
        using (Process process = Process.GetProcessById((int)pid)) return AppName(process);
      } catch { return null; }
    }

    public static string[] RunningApps() {
      List<string> names = new List<string>();
      HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
      foreach (Process process in Process.GetProcesses()) {
        try {
          if (process.MainWindowHandle != IntPtr.Zero && !string.IsNullOrEmpty(process.MainWindowTitle)) {
            string name = AppName(process);
            if (seen.Add(name)) names.Add(name);
          }
        } catch { } finally { process.Dispose(); }
      }
      return names.ToArray();
    }

    public static int[] Capture(string path, int x, int y, int width, int height, int maxDimension) {
      if (width <= 0 || height <= 0) { x = 0; y = 0; width = ScreenWidth(); height = ScreenHeight(); }
      using (Bitmap bitmap = new Bitmap(width, height, PixelFormat.Format24bppRgb)) {
        using (Graphics graphics = Graphics.FromImage(bitmap)) {
          graphics.CopyFromScreen(x + ScreenLeft(), y + ScreenTop(), 0, 0, new Size(width, height), CopyPixelOperation.SourceCopy);
        }
        int longest = Math.Max(width, height);
        if (longest <= maxDimension) {
          bitmap.Save(path, ImageFormat.Png);
          return new int[] { width, height };
        }
        double scale = (double)maxDimension / longest;
        int scaledWidth = Math.Max(1, (int)Math.Round(width * scale));
        int scaledHeight = Math.Max(1, (int)Math.Round(height * scale));
        using (Bitmap scaled = new Bitmap(scaledWidth, scaledHeight, PixelFormat.Format24bppRgb)) {
          using (Graphics graphics = Graphics.FromImage(scaled)) {
            graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
            graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
            graphics.DrawImage(bitmap, 0, 0, scaledWidth, scaledHeight);
          }
          scaled.Save(path, ImageFormat.Png);
        }
        return new int[] { scaledWidth, scaledHeight };
      }
    }

    static INPUT MouseInput(uint flags, int dx, int dy, uint data) {
      INPUT input = new INPUT();
      input.type = INPUT_MOUSE;
      input.u.mi.dx = dx;
      input.u.mi.dy = dy;
      input.u.mi.mouseData = data;
      input.u.mi.dwFlags = flags;
      return input;
    }

    static INPUT KeyInput(ushort vk, ushort scan, uint flags) {
      INPUT input = new INPUT();
      input.type = INPUT_KEYBOARD;
      input.u.ki.wVk = vk;
      input.u.ki.wScan = scan;
      input.u.ki.dwFlags = flags;
      return input;
    }

    static bool Send(params INPUT[] inputs) {
      return SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT))) == inputs.Length;
    }

    static bool IsExtendedKey(ushort vk) {
      return (vk >= 0x21 && vk <= 0x28) || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C || vk == 0x6F || vk == 0x90;
    }

    static bool Key(ushort vk, bool up) {
      uint flags = up ? KEYEVENTF_KEYUP : 0;
      if (IsExtendedKey(vk)) flags |= KEYEVENTF_EXTENDEDKEY;
      return Send(KeyInput(vk, (ushort)MapVirtualKey(vk, 0), flags));
    }

    static ushort ModifierKey(string modifier) {
      switch (modifier) {
        case "cmd": return 0x5B;
        case "shift": return 0x10;
        case "alt": return 0x12;
        case "ctrl": return 0x11;
        default: return 0;
      }
    }

    static bool Modifiers(string[] modifiers, bool up) {
      bool ok = true;
      if (modifiers == null) return ok;
      for (int i = 0; i < modifiers.Length; i++) {
        ushort vk = ModifierKey(modifiers[up ? modifiers.Length - 1 - i : i]);
        if (vk != 0) ok &= Key(vk, up);
      }
      return ok;
    }

    static bool MoveTo(int x, int y) {
      int nx = (int)((x + 0.5) * 65536 / Math.Max(1, ScreenWidth()));
      int ny = (int)((y + 0.5) * 65536 / Math.Max(1, ScreenHeight()));
      return Send(MouseInput(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, nx, ny, 0));
    }

    static bool Button(uint down, uint up) {
      if (!Send(MouseInput(down, 0, 0, 0))) return false;
      Thread.Sleep(20);
      return Send(MouseInput(up, 0, 0, 0));
    }

    // Reads the user's lines/chars per wheel notch from the registry; SystemParametersInformation
    // is not exported by user32 on every Windows SKU.
    static int WheelAmount(int lines, string setting) {
      int linesPerNotch = 3;
      try {
        object value = Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Control Panel\Desktop", setting, "3");
        int parsed;
        if (value != null && int.TryParse(value.ToString(), out parsed) && parsed > 0 && parsed <= 100) linesPerNotch = parsed;
      } catch { }
      return (int)Math.Round(lines * (double)WHEEL_DELTA / linesPerNotch);
    }

    public static bool Mouse(string action, int x, int y, int toX, int toY, int deltaX, int deltaY, bool moveBeforeScroll, string[] modifiers) {
      bool ok = Modifiers(modifiers, false);
      try {
        switch (action) {
          case "move":
            ok &= MoveTo(x, y);
            break;
          case "click":
            ok &= MoveTo(x, y) && Button(MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP);
            break;
          case "double_click":
            ok &= MoveTo(x, y) && Button(MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP);
            Thread.Sleep(40);
            ok &= Button(MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP);
            break;
          case "right_click":
            ok &= MoveTo(x, y) && Button(MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP);
            break;
          case "drag":
            ok &= MoveTo(x, y) && Send(MouseInput(MOUSEEVENTF_LEFTDOWN, 0, 0, 0));
            for (int i = 1; i <= 10; i++) {
              Thread.Sleep(15);
              ok &= MoveTo(x + (toX - x) * i / 10, y + (toY - y) * i / 10);
            }
            Thread.Sleep(20);
            ok &= Send(MouseInput(MOUSEEVENTF_LEFTUP, 0, 0, 0));
            break;
          case "scroll":
            if (moveBeforeScroll) { ok &= MoveTo(x, y); Thread.Sleep(10); }
            if (deltaY != 0) ok &= Send(MouseInput(MOUSEEVENTF_WHEEL, 0, 0, unchecked((uint)WheelAmount(deltaY, "WheelScrollLines"))));
            if (deltaX != 0) ok &= Send(MouseInput(MOUSEEVENTF_HWHEEL, 0, 0, unchecked((uint)WheelAmount(deltaX, "WheelScrollChars"))));
            break;
          default:
            return false;
        }
      } finally {
        Modifiers(modifiers, true);
      }
      return ok;
    }

    public static bool KeyPress(int vk, string[] modifiers) {
      bool ok = Modifiers(modifiers, false);
      try {
        ok &= Key((ushort)vk, false);
        Thread.Sleep(20);
        ok &= Key((ushort)vk, true);
      } finally {
        Modifiers(modifiers, true);
      }
      return ok;
    }

    /** Types text as Unicode key events so CJK and emoji work without touching the clipboard. */
    public static bool TypeText(string text) {
      for (int i = 0; i < text.Length; i++) {
        char c = text[i];
        bool ok;
        if (c == '\r' && i + 1 < text.Length && text[i + 1] == '\n') continue;
        if (c == '\r' || c == '\n') ok = Key(0x0D, false) && Key(0x0D, true);
        else if (c == '\t') ok = Key(0x09, false) && Key(0x09, true);
        else ok = Send(KeyInput(0, c, KEYEVENTF_UNICODE), KeyInput(0, c, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP));
        if (!ok) return false;
        if (i % 64 == 63) Thread.Sleep(5);
      }
      return true;
    }

    static void Focus(IntPtr hwnd) {
      if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
      uint ignored;
      uint foregroundThread = GetWindowThreadProcessId(GetForegroundWindow(), out ignored);
      uint currentThread = GetCurrentThreadId();
      bool attached = foregroundThread != 0 && foregroundThread != currentThread && AttachThreadInput(currentThread, foregroundThread, true);
      try {
        BringWindowToTop(hwnd);
        SetForegroundWindow(hwnd);
      } finally {
        if (attached) AttachThreadInput(currentThread, foregroundThread, false);
      }
    }

    /** Focuses a running app by process name ("notepad", "chrome.exe") or display name ("Google Chrome"). */
    public static bool Activate(string name) {
      string processName = name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? name.Substring(0, name.Length - 4) : name;
      foreach (Process process in Process.GetProcesses()) {
        try {
          if (process.MainWindowHandle == IntPtr.Zero) continue;
          if (string.Equals(process.ProcessName, processName, StringComparison.OrdinalIgnoreCase) ||
              string.Equals(AppName(process), name, StringComparison.OrdinalIgnoreCase)) {
            Focus(process.MainWindowHandle);
            return true;
          }
        } catch { } finally { process.Dispose(); }
      }
      return false;
    }
  }
}
`;

// Newline-delimited base64 JSON requests and JSON responses on stdin/stdout.
export const WINDOWS_SCRIPT_SOURCE = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

Add-Type -AssemblyName System.Windows.Forms
$source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'native.cs'))
$originalTemp = $env:TEMP
$originalTmp = $env:TMP
try {
  $env:TEMP = $PSScriptRoot
  $env:TMP = $PSScriptRoot
  Add-Type -TypeDefinition $source -ReferencedAssemblies System.Drawing
} finally {
  $env:TEMP = $originalTemp
  $env:TMP = $originalTmp
}
$N = [RelayComputerUse.Native]
$N::Init()

function Write-Result($value) {
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $value -Compress -Depth 5))
}

function Capture-Desktop($Payload) {
  $screens = [System.Windows.Forms.Screen]::AllScreens
  if (-not $screens -or $screens.Length -eq 0) {
    throw 'No displays available on interactive desktop.'
  }
  if ($null -ne $Payload.display) {
    $idx = [int]$Payload.display
    if ($idx -lt 1 -or $idx -gt $screens.Length) {
      throw "Display $idx is out of range (1..$($screens.Length))."
    }
    $screen = $screens[$idx - 1]
  } else {
    $screen = [System.Windows.Forms.Screen]::PrimaryScreen
    if (-not $screen) { $screen = $screens[0] }
  }
  $bounds = $screen.Bounds
  $rawBmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
  $outputBmp = $null
  try {
    $gfx = [System.Drawing.Graphics]::FromImage($rawBmp)
    try {
      $gfx.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    } finally {
      $gfx.Dispose()
    }
    $rawBmp.Save($Payload.rawPngPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $rawBytes = (Get-Item -LiteralPath $Payload.rawPngPath).Length
    $outWidth = $bounds.Width
    $outHeight = $bounds.Height
    $needsResize = $bounds.Width -gt $Payload.maxWidth
    if ($needsResize -or ($rawBytes -gt $Payload.jpegThreshold)) {
      $sourceBmp = $rawBmp
      if ($needsResize) {
        $outWidth = [int]$Payload.maxWidth
        $outHeight = [Math]::Max(1, [int][Math]::Round($bounds.Height * ($outWidth / [double]$bounds.Width)))
        $outputBmp = New-Object System.Drawing.Bitmap($outWidth, $outHeight)
        $resizeGfx = [System.Drawing.Graphics]::FromImage($outputBmp)
        try {
          $resizeGfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
          $resizeGfx.DrawImage($rawBmp, 0, 0, $outWidth, $outHeight)
        } finally {
          $resizeGfx.Dispose()
        }
        $sourceBmp = $outputBmp
      }
      $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
      if ($codec) {
        $encoderParams = New-Object System.Drawing.Imaging.EncoderParameters(1)
        $encoderParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]85)
        try {
          $sourceBmp.Save($Payload.optimizedJpgPath, $codec, $encoderParams)
        } finally {
          $encoderParams.Dispose()
        }
        return @{ ok = $true; mimeType = 'image/jpeg'; width = $outWidth; height = $outHeight }
      }
    }
    return @{ ok = $true; mimeType = 'image/png'; width = $bounds.Width; height = $bounds.Height }
  } finally {
    if ($outputBmp) { $outputBmp.Dispose() }
    $rawBmp.Dispose()
  }
}

function Invoke-Operation($Payload) {
  $modifiers = [string[]]@($Payload.modifiers | Where-Object { $_ })

  switch ([string]$Payload.op) {
    'info' {
      $cursor = $N::Cursor()
      $apps = @()
      if ($Payload.includeApps) { $apps = $N::RunningApps() }
      $result = [ordered]@{
        ok = $true
        screenWidth = $N::ScreenWidth()
        screenHeight = $N::ScreenHeight()
        cursorX = $cursor[0]
        cursorY = $cursor[1]
        frontmostApp = $N::FrontmostApp()
        accessibilityTrusted = $N::InputDesktopAvailable()
        runningApps = @($apps)
      }
    }
    'screenshot' {
      $dims = $N::Capture([string]$Payload.path, [int]$Payload.x, [int]$Payload.y, [int]$Payload.width, [int]$Payload.height, [int]$Payload.maxDimension)
      $result = [ordered]@{ ok = $true; imageWidth = $dims[0]; imageHeight = $dims[1] }
    }
    'desktopScreenshot' {
      $result = Capture-Desktop $Payload
    }
    'mouse' {
      $ok = $N::Mouse([string]$Payload.action, [int]$Payload.x, [int]$Payload.y, [int]$Payload.toX, [int]$Payload.toY, [int]$Payload.deltaX, [int]$Payload.deltaY, [bool]$Payload.moveBeforeScroll, $modifiers)
      $result = [ordered]@{ ok = $ok }
    }
    'key' {
      $result = [ordered]@{ ok = $N::KeyPress([int]$Payload.vk, $modifiers) }
    }
    'type' {
      $result = [ordered]@{ ok = $N::TypeText([string]$Payload.text) }
    }
    'activate' {
      $name = [string]$Payload.appName
      $launched = $false
      if (-not $N::Activate($name)) {
        $launched = $true
        $startApp = $null
        if (Get-Command Get-StartApps -ErrorAction SilentlyContinue) {
          $startApp = Get-StartApps | Where-Object { $_.Name -eq $name } | Select-Object -First 1
        }
        if ($startApp) {
          Start-Process -FilePath 'explorer.exe' -ArgumentList ('shell:AppsFolder\' + $startApp.AppID)
        } else {
          Start-Process -FilePath $name
        }
      }
      $result = [ordered]@{ ok = $true; launched = $launched }
    }
    'open' {
      Start-Process -- ([string]$Payload.url)
      $result = [ordered]@{ ok = $true }
    }
    default {
      $result = [ordered]@{ ok = $false; code = 'invalid_input'; message = ('Unknown operation ' + [string]$Payload.op) }
    }
  }
  return $result
}

while ($null -ne ($frame = [Console]::In.ReadLine())) {
  try {
    $payload = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($frame)) | ConvertFrom-Json
    Write-Result (Invoke-Operation $payload)
  } catch {
    Write-Result ([ordered]@{ ok = $false; code = 'execution_failed'; message = $_.Exception.Message })
  }
}
`;
