# NightShift Walk Timer (Windows tray)

A silent tray icon that reminds you to stand up and walk. There is no window and no music, and nothing to install: it uses PowerShell and Windows Forms, which ship with Windows 10 and 11.

**Why 30 minutes:** a 2023 Columbia University study (Duran et al., *Medicine & Science in Sports & Exercise*) found that 5 minutes of light walking every 30 minutes was the best of the doses tested for breaking up long sitting. You can pick 45 or 60 minutes instead.

## Start it
Double-click **`Start Walk Timer.vbs`**. A grey **Go** icon appears in the tray.

Windows 11 puts new icons under the **^** arrow at first. Drag the icon onto the taskbar once to keep it visible.

## Use it
It's manual on purpose. Nothing counts as a walk unless you say so.

| Icon | Meaning | Left-click does |
|---|---|---|
| Grey **Go** | Paused or not started | Start |
| Dark circle with a number | Sitting: minutes until the next walk | Shows the time left |
| Yellow **!** or a number | Walk due: minutes overdue | Taking a walk |
| Dark circle, yellow ring, **W** or a number | Walking: minutes walked | Back, restart |

- When a walk is due you get one soft chime and one Windows notification, then one gentle reminder 10 minutes later if you haven't clicked. After that it stays quiet.
- During a walk, one soft chime at 5 minutes. It doesn't restart on its own: click **Back, restart** when you're back, or **Pause**.
- Right-click for the menu:
  - Start, Taking a walk, Back, restart, Pause
  - Skip this walk, Snooze 10 min
  - Sit time: 30, 45 or 60 minutes
  - Chime on or off
  - Open walk log
  - Start with Windows
  - Quit
- Hover over the icon for the next walk and today's tally. "Today" runs from noon to noon, so a night shift counts as one day.
- If Windows Focus or Do-not-disturb is on, the notification is held back, but the chime and the yellow icon still work.

## The walk log
One CSV line per action:
```
timestamp,event,sit_minutes_setting,minutes_in_state,note
```
- **Events:** `start`, `walk_due`, `walk_started`, `walk_back`, `paused`, `skipped`, `snoozed`, `quit`.
- **`minutes_in_state`** is the time spent in the previous step. On `walk_started` it's how late the walk was. On `walk_back` it's how long the walk lasted.
- **Where it's saved:** `%APPDATA%\NightShiftWalkTimer\walk-log.csv` by default. To save it somewhere else, set `"LogFolder"` in `%APPDATA%\NightShiftWalkTimer\settings.json`.
- If the log is open in Excel, new lines wait and are written once it's closed.

## Start with Windows
Tick **Start with Windows** in the menu. It adds a shortcut to your Startup folder pointing at this folder's `Start Walk Timer.vbs`, and unticking removes it. Turn it on from the copy of the folder you'll keep.

## Try it fast
```powershell
powershell -NoProfile -STA -File .\WalkTimer.ps1 -Test
```
The sit time is 1 minute, and the reminder and walk chimes come after 20 seconds. The test log goes to `%APPDATA%\NightShiftWalkTimer\test\`.

`-SelfTest` clicks through every state by itself in about 32 seconds. It writes a log and icon images to `%TEMP%\NightShiftWalkTimer-selftest\`, then quits.

## Stop it
Right-click the icon, then **Quit**.
