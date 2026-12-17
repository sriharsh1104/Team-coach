# Bundled ffmpeg (Tauri externalBin)

Go Live ships a static `ffmpeg` next to the Sacred Esports executable so
users do **not** need a system install.

```bash
# From web/
npm run desktop:ffmpeg
```

Creates (gitignored):

- Linux: `ffmpeg-x86_64-unknown-linux-gnu`
- Windows: `ffmpeg-x86_64-pc-windows-msvc.exe`

`tauri.conf.json` → `bundle.externalBin: ["binaries/ffmpeg"]` copies the
matching triple into the installer.
