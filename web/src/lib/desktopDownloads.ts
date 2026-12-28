const RELEASES_LATEST =
  'https://github.com/sriharsh1104/Team-coach/releases/latest/download';

export const DESKTOP_LINUX_DEB_URL =
  import.meta.env.VITE_DESKTOP_LINUX_URL?.trim() ||
  `${RELEASES_LATEST}/sacred-esports-linux-x64.deb`;

export const DESKTOP_LINUX_APPIMAGE_URL =
  import.meta.env.VITE_DESKTOP_LINUX_APPIMAGE_URL?.trim() ||
  `${RELEASES_LATEST}/sacred-esports-linux-x64.AppImage`;

export const DESKTOP_WINDOWS_URL =
  import.meta.env.VITE_DESKTOP_WINDOWS_URL?.trim() ||
  `${RELEASES_LATEST}/sacred-esports-windows-x64-setup.exe`;

const ANDROID_APK_GITHUB =
  'https://github.com/sriharsh1104/Team-coach/releases/download/mobile-latest/SacredTeamCoach.apk';

function resolveAndroidApkUrl(raw: string | undefined): string {
  const value = raw?.trim() || '';
  // Older deploys pointed the button at public/downloads/, but that folder
  // never ships the APK. Vercel then rewrites the path to index.html.
  if (!value || /(^|\/)downloads\/sacred-esports\.apk$/i.test(value)) {
    return ANDROID_APK_GITHUB;
  }
  return value;
}

export const ANDROID_APK_URL = resolveAndroidApkUrl(import.meta.env.VITE_APK_URL);

export const LINUX_DEB_INSTALL_CMD = `curl -L -o /tmp/sacred-esports-linux-x64.deb "${DESKTOP_LINUX_DEB_URL}"
sudo apt install -y /tmp/sacred-esports-linux-x64.deb`;

export const LINUX_DEB_UPDATE_CMD = `pkill -x sacred-esports >/dev/null 2>&1 || true
curl -L -o /tmp/sacred-esports-linux-x64.deb "${DESKTOP_LINUX_DEB_URL}"
sudo apt install -y --reinstall /tmp/sacred-esports-linux-x64.deb`;

export const LINUX_DEB_UNINSTALL_CMD = `pkill -x sacred-esports >/dev/null 2>&1 || true
sudo apt remove -y sacred-esports`;

export const LINUX_APPIMAGE_INSTALL_CMD = `mkdir -p ~/Applications
curl -L -o ~/Applications/sacred-esports-linux-x64.AppImage "${DESKTOP_LINUX_APPIMAGE_URL}"
chmod +x ~/Applications/sacred-esports-linux-x64.AppImage
~/Applications/sacred-esports-linux-x64.AppImage`;

export const LINUX_APPIMAGE_UPDATE_CMD = `pkill -x sacred-esports >/dev/null 2>&1 || true
mkdir -p ~/Applications
curl -L -o ~/Applications/sacred-esports-linux-x64.AppImage "${DESKTOP_LINUX_APPIMAGE_URL}"
chmod +x ~/Applications/sacred-esports-linux-x64.AppImage
~/Applications/sacred-esports-linux-x64.AppImage`;

export const LINUX_APPIMAGE_UNINSTALL_CMD = `pkill -x sacred-esports >/dev/null 2>&1 || true
rm -f ~/Applications/sacred-esports-linux-x64.AppImage`;

export const WINDOWS_INSTALL_CMD = `Invoke-WebRequest -Uri "${DESKTOP_WINDOWS_URL}" -OutFile "$env:TEMP\\sacred-esports-windows-x64-setup.exe"
Start-Process "$env:TEMP\\sacred-esports-windows-x64-setup.exe"`;

export const WINDOWS_UPDATE_CMD = `Get-Process -Name "sacred-esports","Sacred Esports" -ErrorAction SilentlyContinue | Stop-Process -Force
Invoke-WebRequest -Uri "${DESKTOP_WINDOWS_URL}" -OutFile "$env:TEMP\\sacred-esports-windows-x64-setup.exe"
Start-Process "$env:TEMP\\sacred-esports-windows-x64-setup.exe" -ArgumentList "/S" -Wait`;

export const WINDOWS_UNINSTALL_CMD = `Get-Process -Name "sacred-esports","Sacred Esports" -ErrorAction SilentlyContinue | Stop-Process -Force
$uninst = @(
  "$env:LOCALAPPDATA\\Sacred Esports\\uninstall.exe",
  "$env:LOCALAPPDATA\\Programs\\Sacred Esports\\uninstall.exe",
  "$env:ProgramFiles\\Sacred Esports\\uninstall.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $uninst) { throw "Sacred Esports uninstaller was not found." }
Start-Process $uninst -ArgumentList "/S" -Wait`;
