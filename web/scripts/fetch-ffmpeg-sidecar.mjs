#!/usr/bin/env node
/**
 * Downloads a static ffmpeg binary into src-tauri/binaries/ with the
 * platform triple Tauri expects for `bundle.externalBin`.
 *
 *   Linux:   binaries/ffmpeg-x86_64-unknown-linux-gnu
 *   Windows: binaries/ffmpeg-x86_64-pc-windows-msvc.exe
 *
 * Runs before `tauri build` / `tauri dev` so Go Live ships with ffmpeg —
 * users do not need winget/apt.
 *
 * Prefer BtbN GitHub release CDN (fast in CI); fall back to johnvansickle /
 * gyan.dev if needed.
 */
import { createWriteStream, existsSync, mkdirSync, chmodSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const BIN_DIR = join(ROOT, 'src-tauri', 'binaries');

const LINUX_URLS = [
  'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz',
  'https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz',
];
const WINDOWS_URLS = [
  'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
  'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
];

function detectTarget() {
  const forced = process.env.FFMPEG_TARGET?.trim();
  if (forced) return forced;
  if (process.platform === 'linux' && process.arch === 'x64') {
    return 'x86_64-unknown-linux-gnu';
  }
  if (process.platform === 'win32' && process.arch === 'x64') {
    return 'x86_64-pc-windows-msvc';
  }
  throw new Error(
    `Unsupported host for ffmpeg sidecar (${process.platform}/${process.arch}). Set FFMPEG_TARGET.`,
  );
}

function destPath(target) {
  const win = target.includes('windows');
  return join(BIN_DIR, win ? `ffmpeg-${target}.exe` : `ffmpeg-${target}`);
}

async function download(url, outPath) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status}`);
  }
  await pipeline(res.body, createWriteStream(outPath));
}

function findNamed(root, name) {
  const out = execFileSync(
    process.platform === 'win32' ? 'powershell.exe' : 'find',
    process.platform === 'win32'
      ? [
          '-NoProfile',
          '-Command',
          `Get-ChildItem -Path '${root.replace(/'/g, "''")}' -Recurse -Filter '${name}' | Select-Object -First 1 -ExpandProperty FullName`,
        ]
      : [root, '-type', 'f', '-name', name],
    { encoding: 'utf8' },
  )
    .trim()
    .split(/\r?\n/)
    .filter(Boolean);
  return out[0] ?? null;
}

function extractLinux(archive, dest) {
  const work = join(tmpdir(), `ses-ffmpeg-${process.pid}`);
  mkdirSync(work, { recursive: true });
  // Validate it's a real xz tarball (throttled hosts sometimes return HTML 200).
  execFileSync('tar', ['-tJf', archive], { stdio: 'ignore' });
  execFileSync('tar', ['-xJf', archive, '-C', work], { stdio: 'inherit' });
  const bin = findNamed(work, 'ffmpeg');
  if (!bin) throw new Error('ffmpeg binary not found in Linux archive');
  execFileSync('cp', [bin, dest], { stdio: 'inherit' });
  chmodSync(dest, 0o755);
}

function extractWindows(archive, dest) {
  const work = join(tmpdir(), `ses-ffmpeg-win-${process.pid}`);
  mkdirSync(work, { recursive: true });
  try {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -LiteralPath '${archive.replace(/'/g, "''")}' -DestinationPath '${work.replace(/'/g, "''")}' -Force`,
      ],
      { stdio: 'inherit' },
    );
  } catch {
    execFileSync('unzip', ['-o', archive, '-d', work], { stdio: 'inherit' });
  }
  const bin = findNamed(work, 'ffmpeg.exe');
  if (!bin) throw new Error('ffmpeg.exe not found in Windows archive');
  if (process.platform === 'win32') {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Copy-Item -LiteralPath '${bin.replace(/'/g, "''")}' -Destination '${dest.replace(/'/g, "''")}' -Force`,
      ],
      { stdio: 'inherit' },
    );
  } else {
    execFileSync('cp', [bin, dest], { stdio: 'inherit' });
  }
}

async function fetchFirstWorking(urls, archive, isWin, dest) {
  let lastErr = null;
  for (const url of urls) {
    try {
      console.log(`[ffmpeg-sidecar] downloading ${url}`);
      await download(url, archive);
      if (isWin) extractWindows(archive, dest);
      else extractLinux(archive, dest);
      return url;
    } catch (err) {
      lastErr = err;
      console.warn(`[ffmpeg-sidecar] failed ${url}: ${err.message || err}`);
      try {
        unlinkSync(archive);
      } catch {
        /* ignore */
      }
    }
  }
  throw lastErr ?? new Error('No ffmpeg download sources succeeded');
}

async function main() {
  mkdirSync(BIN_DIR, { recursive: true });
  const target = detectTarget();
  const dest = destPath(target);
  if (existsSync(dest) && !process.env.FFMPEG_FORCE) {
    console.log(`[ffmpeg-sidecar] already present: ${dest}`);
    return;
  }

  const isWin = target.includes('windows');
  const archive = join(
    tmpdir(),
    isWin ? `ses-ffmpeg-${process.pid}.zip` : `ses-ffmpeg-${process.pid}.tar.xz`,
  );

  console.log(`[ffmpeg-sidecar] extracting → ${dest}`);
  await fetchFirstWorking(
    isWin ? WINDOWS_URLS : LINUX_URLS,
    archive,
    isWin,
    dest,
  );

  try {
    execFileSync(dest, ['-version'], { stdio: 'ignore' });
  } catch (err) {
    throw new Error(`Bundled ffmpeg failed -version: ${err}`);
  }
  console.log(`[ffmpeg-sidecar] ready (${target})`);
}

main().catch((err) => {
  console.error('[ffmpeg-sidecar]', err);
  process.exit(1);
});
