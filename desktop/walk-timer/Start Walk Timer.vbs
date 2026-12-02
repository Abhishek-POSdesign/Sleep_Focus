' Starts the NightShift Walk Timer in the tray with no console window.
' Double-click this file. Running it again while the timer is open does nothing.
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell.exe -NoProfile -STA -WindowStyle Hidden -File """ & here & "\WalkTimer.ps1""", 0, False
