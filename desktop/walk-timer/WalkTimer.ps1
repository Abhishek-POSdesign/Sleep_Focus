<#
NightShift Walk Timer
A silent Windows tray reminder to stand up and walk.

Manual by design: nothing counts as a walk unless you click "Taking a walk",
and the next sitting period only starts when you click "Back, restart".
Every action is written to a CSV log so your real pattern shows over time.

Start it with "Start Walk Timer.vbs" (no console window).
  -Test      fast timings to try it out: sit 1 min, reminders after 20 s
  -SelfTest  scripted run that clicks through every state, writes a log and
             icon images to %TEMP%\NightShiftWalkTimer-selftest, then quits
#>
[CmdletBinding()]
param(
    [switch]$Test,
    [switch]$SelfTest
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace NightShiftWalk -Name Native -MemberDefinition '[DllImport("user32.dll")] public static extern bool DestroyIcon(System.IntPtr handle);'

# ---------- One copy only ----------
$createdNew = $false
$Mutex = New-Object System.Threading.Mutex($true, 'Local\NightShiftWalkTimer', [ref]$createdNew)
if (-not $createdNew -and -not $SelfTest) { return }

# ---------- Folders and settings ----------
$AppDir = Join-Path $env:APPDATA 'NightShiftWalkTimer'
if ($Test) { $AppDir = Join-Path $AppDir 'test' }
if ($SelfTest) {
    $AppDir = Join-Path $env:TEMP 'NightShiftWalkTimer-selftest'
    if (Test-Path -LiteralPath $AppDir) { Remove-Item -LiteralPath $AppDir -Recurse -Force }
}
[void][IO.Directory]::CreateDirectory($AppDir)
$SettingsPath = Join-Path $AppDir 'settings.json'
$ErrFile = Join-Path $AppDir 'errors.log'
$NotesFile = Join-Path $AppDir 'selftest-notes.txt'

$Settings = [ordered]@{ SitMinutes = 30; Chime = $true; LogFolder = '' }
if (-not $SelfTest -and (Test-Path -LiteralPath $SettingsPath)) {
    try {
        $saved = Get-Content -Raw -LiteralPath $SettingsPath | ConvertFrom-Json
        foreach ($k in @($Settings.Keys)) {
            if ($saved.PSObject.Properties.Name -contains $k) { $Settings[$k] = $saved.$k }
        }
    } catch { }
}
function Save-Settings {
    if ($SelfTest) { return }
    try { ($Settings | ConvertTo-Json) | Set-Content -LiteralPath $SettingsPath -Encoding UTF8 } catch { }
}

$LogFolder = $AppDir
if (-not $Test -and -not $SelfTest -and $Settings.LogFolder) { $LogFolder = [string]$Settings.LogFolder }
try { [void][IO.Directory]::CreateDirectory($LogFolder) } catch { $LogFolder = $AppDir }
$LogFile = Join-Path $LogFolder 'walk-log.csv'

# ---------- Timings (seconds) ----------
if ($SelfTest)  { $T = @{ RemindAgain = 4;   WalkChime = 4;   Snooze = 3 } }
elseif ($Test)  { $T = @{ RemindAgain = 20;  WalkChime = 20;  Snooze = 20 } }
else            { $T = @{ RemindAgain = 600; WalkChime = 300; Snooze = 600 } }
function Get-SitSeconds {
    if ($SelfTest) { return 6 }
    if ($Test) { return 60 }
    return [int]$Settings.SitMinutes * 60
}

# ---------- State ----------
$script:State = 'Idle'          # Idle -> Sitting -> WalkDue -> Walking -> Sitting ...
$script:Since = Get-Date        # when the current state began
$script:DueAt = $null
$script:RemindedAgain = $false
$script:WalkChimed = $false
$script:Walks = 0
$script:Skips = 0
$script:Pending = New-Object System.Collections.ArrayList
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Inv = [Globalization.CultureInfo]::InvariantCulture

# ---------- Log ----------
function Write-Err([string]$Text) {
    try { [IO.File]::AppendAllText($ErrFile, "$((Get-Date).ToString('yyyy-MM-dd HH:mm:ss')) $Text`r`n", $Utf8) } catch { }
}
function Save-PendingLog {
    if ($script:Pending.Count -eq 0) { return }
    try {
        if (-not (Test-Path -LiteralPath $LogFile)) {
            [IO.File]::WriteAllText($LogFile, "timestamp,event,sit_minutes_setting,minutes_in_state,note`r`n", $Utf8)
        }
        [IO.File]::AppendAllText($LogFile, (($script:Pending -join "`r`n") + "`r`n"), $Utf8)
        $script:Pending.Clear()
    } catch {
        # The file is open elsewhere (for example in Excel). Keep the lines and retry on the next tick.
    }
}
function Write-WalkLog([string]$Name, [string]$Note = '') {
    $now = Get-Date
    $mins = [math]::Round(($now - $script:Since).TotalMinutes, 1).ToString($Inv)
    $sit = [math]::Round((Get-SitSeconds) / 60, 2).ToString($Inv)
    [void]$script:Pending.Add(('{0},{1},{2},{3},{4}' -f $now.ToString('yyyy-MM-dd HH:mm:ss'), $Name, $sit, $mins, $Note))
    if ($Name -eq 'walk_started') { $script:Walks++ }
    if ($Name -eq 'skipped') { $script:Skips++ }
    Save-PendingLog
}

# "Today" runs from noon to noon, so one night-shift work session counts as one day.
function Get-DayStart {
    $n = Get-Date
    $d = $n.Date.AddHours(12)
    if ($n -lt $d) { $d = $d.AddDays(-1) }
    return $d
}
function Update-Tally {
    $script:Walks = 0; $script:Skips = 0
    $script:TallyDay = Get-DayStart
    if (-not (Test-Path -LiteralPath $LogFile)) { return }
    try { $lines = [IO.File]::ReadAllLines($LogFile) } catch { return }
    foreach ($l in $lines) {
        $p = $l.Split(',')
        if ($p.Count -lt 2) { continue }
        $t = [datetime]::MinValue
        if (-not [datetime]::TryParseExact($p[0], 'yyyy-MM-dd HH:mm:ss', $Inv, [Globalization.DateTimeStyles]::None, [ref]$t)) { continue }
        if ($t -lt $script:TallyDay) { continue }
        if ($p[1] -eq 'walk_started') { $script:Walks++ }
        elseif ($p[1] -eq 'skipped') { $script:Skips++ }
    }
}

# ---------- Chimes ----------
function New-ChimeWav([string]$Path, [double[]]$Freqs) {
    $rate = 22050; $noteSec = 0.4; $per = [int]($rate * $noteSec); $total = $per * $Freqs.Count
    $ms = New-Object IO.MemoryStream
    $bw = New-Object IO.BinaryWriter($ms)
    $ascii = [Text.Encoding]::ASCII
    $bw.Write($ascii.GetBytes('RIFF')); $bw.Write([int](36 + $total * 2)); $bw.Write($ascii.GetBytes('WAVEfmt '))
    $bw.Write([int]16); $bw.Write([int16]1); $bw.Write([int16]1); $bw.Write([int]$rate); $bw.Write([int]($rate * 2))
    $bw.Write([int16]2); $bw.Write([int16]16); $bw.Write($ascii.GetBytes('data')); $bw.Write([int]($total * 2))
    foreach ($f in $Freqs) {
        for ($i = 0; $i -lt $per; $i++) {
            $t = $i / $rate
            $env = [math]::Exp(-5 * $t / $noteSec) * [math]::Min(1.0, $i / 300)
            $bw.Write([int16][math]::Round(0.2 * $env * [math]::Sin(2 * [math]::PI * $f * $t) * 32767))
        }
    }
    $bw.Flush()
    [IO.File]::WriteAllBytes($Path, $ms.ToArray())
    $bw.Dispose()
}
$ChimeDir = Join-Path $env:APPDATA 'NightShiftWalkTimer'
[void][IO.Directory]::CreateDirectory($ChimeDir)
$Chimes = @{ due = (Join-Path $ChimeDir 'chime-due.wav'); walk = (Join-Path $ChimeDir 'chime-walk.wav') }
if (-not $SelfTest) {
    try {
        if (-not (Test-Path -LiteralPath $Chimes.due)) { New-ChimeWav $Chimes.due @(659.25, 880) }
        if (-not (Test-Path -LiteralPath $Chimes.walk)) { New-ChimeWav $Chimes.walk @(880) }
    } catch { Write-Err "chime: $_" }
}
$script:Player = $null
function Play-Chime([string]$Which) {
    if ($SelfTest) { Add-Content -LiteralPath $NotesFile "chime $Which"; return }
    if (-not $Settings.Chime) { return }
    try { $script:Player = New-Object System.Media.SoundPlayer $Chimes[$Which]; $script:Player.Play() } catch { Write-Err "play: $_" }
}

# ---------- Tray icon ----------
$Tray = New-Object System.Windows.Forms.NotifyIcon
$script:IconKey = ''
$script:IconHandle = [IntPtr]::Zero
# A kitchen-timer alarm clock, drawn for a dark taskbar:
#   sit  - white clock; the white part of the dark face is the time left, shrinking toward the walk
#   due  - yellow clock with ringing marks and yellow hands
#   walk - white clock; a yellow part grows over the face as the walk goes on (full at 5 min)
#   idle - grey clock with pause bars
function Set-TrayIcon([string]$Style, [double]$Frac) {
    $step = [int][math]::Round([math]::Max(0.0, [math]::Min(1.0, $Frac)) * 48)
    $key = "$Style|$step"
    if ($key -eq $script:IconKey) { return }
    $script:IconKey = $key
    $ink = [Drawing.Color]::FromArgb(20, 20, 20)
    $yellow = [Drawing.Color]::FromArgb(255, 230, 0)
    $light = [Drawing.Color]::FromArgb(242, 242, 242)
    $grey = [Drawing.Color]::FromArgb(140, 140, 140)
    $bodyCol = switch ($Style) { 'due' { $yellow } 'idle' { $grey } default { $light } }
    $bmp = New-Object Drawing.Bitmap 32, 32
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $body = New-Object Drawing.SolidBrush $bodyCol
    $legs = New-Object Drawing.Pen($bodyCol, 2.5)
    $face = New-Object Drawing.SolidBrush $ink
    # bells, legs, body, face
    $g.FillPie($body, 1, 2, 12, 12, 180, 90)
    $g.FillPie($body, 19, 2, 12, 12, 270, 90)
    $g.DrawLine($legs, 9, 27, 6, 31)
    $g.DrawLine($legs, 23, 27, 26, 31)
    $g.FillEllipse($body, 4, 6, 24, 24)
    $g.FillEllipse($face, 7, 9, 18, 18)
    $sweep = [single](360 * $step / 48)
    switch ($Style) {
        'sit' {
            if ($sweep -gt 0) { $p = New-Object Drawing.SolidBrush $light; $g.FillPie($p, [single]8.5, [single]10.5, [single]15, [single]15, [single]-90, $sweep); $p.Dispose() }
        }
        'walk' {
            if ($sweep -gt 0) { $p = New-Object Drawing.SolidBrush $yellow; $g.FillPie($p, [single]8.5, [single]10.5, [single]15, [single]15, [single]-90, $sweep); $p.Dispose() }
        }
        'due' {
            $ring = New-Object Drawing.Pen($yellow, 1.6)
            $g.DrawArc($ring, 0, 0, 10, 10, 200, 50)
            $g.DrawArc($ring, 22, 0, 10, 10, 290, 50)
            $hands = New-Object Drawing.Pen($yellow, 2.4)
            $g.DrawLine($hands, 16, 18, 16, 12)
            $g.DrawLine($hands, 16, 18, 20.5, 18)
            $ring.Dispose(); $hands.Dispose()
        }
        default {
            $bars = New-Object Drawing.SolidBrush $grey
            $g.FillRectangle($bars, [single]12.5, [single]13, [single]2.6, [single]10)
            $g.FillRectangle($bars, [single]17, [single]13, [single]2.6, [single]10)
            $bars.Dispose()
        }
    }
    if ($SelfTest) { $bmp.Save((Join-Path $AppDir "icon-$Style-$step.png"), [Drawing.Imaging.ImageFormat]::Png) }
    $h = $bmp.GetHicon()
    $old = $script:IconHandle
    $Tray.Icon = [Drawing.Icon]::FromHandle($h)
    $script:IconHandle = $h
    if ($old -ne [IntPtr]::Zero) { [void][NightShiftWalk.Native]::DestroyIcon($old) }
    $body.Dispose(); $legs.Dispose(); $face.Dispose(); $g.Dispose(); $bmp.Dispose()
}
function Show-Note([string]$Title, [string]$Text) {
    if ($SelfTest) { Add-Content -LiteralPath $NotesFile "note $Title"; return }
    $Tray.ShowBalloonTip(8000, $Title, $Text, [System.Windows.Forms.ToolTipIcon]::Info)
}
function Update-Tray {
    $now = Get-Date
    $secs = ($now - $script:Since).TotalSeconds
    $tally = "today $($script:Walks) walks"
    if ($script:Skips) { $tally += ", $($script:Skips) skipped" }
    switch ($script:State) {
        'Sitting' {
            $left = [math]::Max(0.0, ($script:DueAt - $now).TotalSeconds)
            $m = [int][math]::Max(1.0, [math]::Ceiling($left / 60))
            $total = [math]::Max(1.0, ($script:DueAt - $script:Since).TotalSeconds)
            $frac = $left / $total; $style = 'sit'; $tip = "Walk in $m min - $tally"
        }
        'WalkDue' {
            $m = [int][math]::Floor($secs / 60)
            $frac = 1; $style = 'due'; $tip = "Time to walk ($m min overdue) - click when you go"
        }
        'Walking' {
            $m = [int][math]::Floor($secs / 60)
            $frac = $secs / $T.WalkChime; $style = 'walk'; $tip = "Walking $m min - click when you're back"
        }
        default { $frac = 0; $style = 'idle'; $tip = "Walk timer paused - click to start - $tally" }
    }
    if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 63) }
    $Tray.Text = $tip
    Set-TrayIcon $style $frac
}
function Set-State([string]$New) {
    $script:State = $New
    $script:Since = Get-Date
    $script:RemindedAgain = $false
    $script:WalkChimed = $false
    Update-Tray
}

# ---------- Actions ----------
function Invoke-Start {
    if ($script:State -ne 'Idle') { return }
    Write-WalkLog 'start'
    $script:DueAt = (Get-Date).AddSeconds((Get-SitSeconds))
    Set-State 'Sitting'
}
function Invoke-Walk {
    if ($script:State -notin @('Sitting', 'WalkDue')) { return }
    $note = if ($script:State -eq 'Sitting') { 'early' } else { '' }
    Write-WalkLog 'walk_started' $note
    Set-State 'Walking'
}
function Invoke-Back {
    if ($script:State -ne 'Walking') { return }
    Write-WalkLog 'walk_back'
    $script:DueAt = (Get-Date).AddSeconds((Get-SitSeconds))
    Set-State 'Sitting'
}
function Invoke-Pause {
    if ($script:State -eq 'Idle') { return }
    Write-WalkLog 'paused' $script:State.ToLower()
    Set-State 'Idle'
}
function Invoke-Skip {
    if ($script:State -ne 'WalkDue') { return }
    Write-WalkLog 'skipped'
    $script:DueAt = (Get-Date).AddSeconds((Get-SitSeconds))
    Set-State 'Sitting'
}
function Invoke-Snooze {
    if ($script:State -ne 'WalkDue') { return }
    Write-WalkLog 'snoozed'
    $script:DueAt = (Get-Date).AddSeconds($T.Snooze)
    Set-State 'Sitting'
}
function Invoke-Quit {
    try { Write-WalkLog 'quit' $script:State.ToLower() } catch { }
    $Timer.Stop()
    $Tray.Visible = $false
    $Tray.Dispose()
    if ($script:IconHandle -ne [IntPtr]::Zero) { [void][NightShiftWalk.Native]::DestroyIcon($script:IconHandle) }
    $Ctx.ExitThread()
}

# ---------- Start with Windows ----------
$StartupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'NightShift Walk Timer.lnk'
function Switch-Startup {
    try {
        if (Test-Path -LiteralPath $StartupLnk) { Remove-Item -LiteralPath $StartupLnk; return }
        $ws = New-Object -ComObject WScript.Shell
        $sc = $ws.CreateShortcut($StartupLnk)
        $sc.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
        $sc.Arguments = '"' + (Join-Path $PSScriptRoot 'Start Walk Timer.vbs') + '"'
        $sc.WorkingDirectory = $PSScriptRoot
        $sc.Description = 'NightShift Walk Timer'
        $sc.Save()
    } catch { Write-Err "startup: $_" }
}

# ---------- Menu ----------
$Menu = New-Object System.Windows.Forms.ContextMenuStrip
function Add-MenuItem([string]$Text, [scriptblock]$Action) {
    $i = New-Object System.Windows.Forms.ToolStripMenuItem $Text
    $i.add_Click($Action)
    [void]$Menu.Items.Add($i)
    return $i
}
$miStart  = Add-MenuItem 'Start' { Invoke-Start }
$miWalk   = Add-MenuItem 'Taking a walk' { Invoke-Walk }
$miBack   = Add-MenuItem 'Back, restart' { Invoke-Back }
$miPause  = Add-MenuItem 'Pause' { Invoke-Pause }
$miSkip   = Add-MenuItem 'Skip this walk' { Invoke-Skip }
$miSnooze = Add-MenuItem 'Snooze 10 min' { Invoke-Snooze }
[void]$Menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$miSit = New-Object System.Windows.Forms.ToolStripMenuItem 'Sit time'
foreach ($m in 30, 45, 60) {
    $label = if ($m -eq 30) { '30 min (recommended)' } else { "$m min" }
    $sub = New-Object System.Windows.Forms.ToolStripMenuItem $label
    $sub.Tag = $m
    $sub.add_Click({ param($s, $e) $Settings.SitMinutes = [int]$s.Tag; Save-Settings })
    [void]$miSit.DropDownItems.Add($sub)
}
[void]$Menu.Items.Add($miSit)
$miChime = Add-MenuItem 'Chime' { $Settings.Chime = -not [bool]$Settings.Chime; Save-Settings }
$miLog = Add-MenuItem 'Open walk log' {
    if (Test-Path -LiteralPath $LogFile) { Start-Process explorer.exe "/select,`"$LogFile`"" }
    else { Start-Process explorer.exe "`"$LogFolder`"" }
}
$miStartup = Add-MenuItem 'Start with Windows' { Switch-Startup }
[void]$Menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$miQuit = Add-MenuItem 'Quit' { Invoke-Quit }
$Menu.add_Opening({
    $st = $script:State
    $miStart.Enabled  = ($st -eq 'Idle')
    $miWalk.Enabled   = ($st -in @('Sitting', 'WalkDue'))
    $miBack.Enabled   = ($st -eq 'Walking')
    $miPause.Enabled  = ($st -ne 'Idle')
    $miSkip.Enabled   = ($st -eq 'WalkDue')
    $miSnooze.Enabled = ($st -eq 'WalkDue')
    foreach ($s in $miSit.DropDownItems) { $s.Checked = ([int]$s.Tag -eq [int]$Settings.SitMinutes) }
    $miChime.Checked = [bool]$Settings.Chime
    $miStartup.Checked = (Test-Path -LiteralPath $StartupLnk)
})
$Tray.ContextMenuStrip = $Menu
$Tray.add_MouseClick({
    param($s, $e)
    if ($e.Button -ne [System.Windows.Forms.MouseButtons]::Left) { return }
    switch ($script:State) {
        'Idle'    { Invoke-Start }
        'WalkDue' { Invoke-Walk }
        'Walking' { Invoke-Back }
        'Sitting' {
            $m = [int][math]::Ceiling([math]::Max(0.0, ($script:DueAt - (Get-Date)).TotalSeconds) / 60)
            Show-Note 'Walk timer' "Next walk in $m min. Right-click for more."
        }
    }
})

# ---------- The clock ----------
# Every tick compares the real clock with the due time, so sleep, hibernate
# or a busy PC never make it drift; a late wake-up gives one reminder, not several.
function Invoke-Tick {
    try {
        if ($SelfTest) {
            $el = ((Get-Date) - $script:T0).TotalSeconds
            while ($script:Plan.Count -gt 0 -and $el -ge $script:Plan[0].At) {
                $step = $script:Plan[0]; $script:Plan.RemoveAt(0); & $step.Do
                if ($script:Quitting) { return }
            }
        }
        $now = Get-Date
        $secs = ($now - $script:Since).TotalSeconds
        switch ($script:State) {
            'Sitting' {
                if ($now -ge $script:DueAt) {
                    Write-WalkLog 'walk_due'
                    Set-State 'WalkDue'
                    Play-Chime 'due'
                    Show-Note 'Time to stand up and walk' 'Click the walk icon when you go. It waits for you.'
                }
            }
            'WalkDue' {
                if (-not $script:RemindedAgain -and $secs -ge $T.RemindAgain) {
                    $script:RemindedAgain = $true
                    Play-Chime 'due'
                    Show-Note 'Walk still due' "$([int]($secs / 60)) min overdue. Click the icon when you go."
                }
            }
            'Walking' {
                if (-not $script:WalkChimed -and $secs -ge $T.WalkChime) {
                    $script:WalkChimed = $true
                    Play-Chime 'walk'
                }
            }
        }
        if ((Get-DayStart) -ne $script:TallyDay) { Update-Tally }
        Save-PendingLog
        Update-Tray
    } catch { Write-Err "tick: $_" }
}

$Timer = New-Object System.Windows.Forms.Timer
# Every 5 s is plenty for a minutes display and keeps CPU near zero; the tests tick faster.
$Timer.Interval = if ($SelfTest) { 250 } elseif ($Test) { 1000 } else { 5000 }
$Timer.add_Tick({ Invoke-Tick })

if ($SelfTest) {
    # Click through every state: due, reminder, walk, back, snooze, skip, early walk, pause, quit.
    $script:Quitting = $false
    $script:T0 = Get-Date
    $script:Plan = New-Object System.Collections.ArrayList
    foreach ($s in @(
        @{ At = 0;  Do = { Invoke-Start } },
        @{ At = 12; Do = { Invoke-Walk } },
        @{ At = 17; Do = { Invoke-Back } },
        @{ At = 24; Do = { Invoke-Snooze } },
        @{ At = 28; Do = { Invoke-Skip } },
        @{ At = 29; Do = { Invoke-Walk } },
        @{ At = 30; Do = { Invoke-Back } },
        @{ At = 31; Do = { Invoke-Pause } },
        @{ At = 32; Do = { $script:Quitting = $true; Invoke-Quit } }
    )) { [void]$script:Plan.Add([pscustomobject]$s) }
}

Update-Tally
Update-Tray
$Tray.Visible = $true
$Timer.Start()
[System.Windows.Forms.Application]::EnableVisualStyles()
$Ctx = New-Object System.Windows.Forms.ApplicationContext
try { [System.Windows.Forms.Application]::Run($Ctx) }
finally {
    if ($createdNew) { try { $Mutex.ReleaseMutex() } catch { } }
    $Mutex.Dispose()
}
