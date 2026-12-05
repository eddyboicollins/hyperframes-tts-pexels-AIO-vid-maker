// Desktop notification when a video is done (or failed). No installs:
// Windows: tray balloon via PowerShell (click opens the video), macOS: osascript, Linux: notify-send.
import { spawn } from "node:child_process";

const ps = (s) => String(s).replace(/'/g, "''");

export function notify(title, message, openPath) {
  try {
    if (process.platform === "win32") {
      const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$n = New-Object System.Windows.Forms.NotifyIcon
$n.Icon = [System.Drawing.SystemIcons]::Information
$n.Visible = $true
$n.BalloonTipTitle = '${ps(title)}'
$n.BalloonTipText = '${ps(message)}'
${openPath ? `$n.add_BalloonTipClicked({ Start-Process -FilePath '${ps(openPath)}' })\n$n.add_Click({ Start-Process -FilePath '${ps(openPath)}' })` : ""}
$n.ShowBalloonTip(15000)
$end = (Get-Date).AddSeconds(20)
while ((Get-Date) -lt $end) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 200 }
$n.Dispose()`;
      spawn("powershell", ["-NoProfile", "-WindowStyle", "Hidden", "-ExecutionPolicy", "Bypass", "-Command", script], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      }).unref();
    } else if (process.platform === "darwin") {
      spawn("osascript", ["-e", `display notification "${String(message).replace(/"/g, "'")}" with title "${String(title).replace(/"/g, "'")}"`], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("notify-send", [title, message], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
    }
  } catch {
    /* notifications are a nice-to-have */
  }
}
