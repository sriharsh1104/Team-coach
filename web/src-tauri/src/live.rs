//! Desktop Go Live — screen + system audio via a local `ffmpeg` process.
//! Runs only inside the installed Tauri app on Windows and Linux (not the browser).
//! Supports multi-destination RTMPS (YouTube / Twitch / Kick) via the tee muxer,
//! and optional local MP4 recording in the same encode pass.

use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use tauri::State;

pub struct LiveState {
    pub child: Mutex<Option<Child>>,
    /// True when the active ffmpeg process includes a local recording output.
    pub recording: Mutex<bool>,
    /// True when the active ffmpeg process includes at least one RTMPS destination.
    pub streaming: Mutex<bool>,
}

impl Default for LiveState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
            recording: Mutex::new(false),
            streaming: Mutex::new(false),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveStatus {
    pub streaming: bool,
    pub recording: bool,
    pub ffmpeg_available: bool,
    pub message: Option<String>,
    pub record_path: Option<String>,
}

/// Prefer the ffmpeg sidecar shipped next to the Sacred Esports binary
/// (`bundle.externalBin`), then PATH / common system installs as fallback.
fn resolve_ffmpeg() -> Option<String> {
    let mut candidates: Vec<String> = Vec::new();

    // Tauri copies externalBin next to the app executable (and into
    // target/{debug,release}/ during `tauri dev` / `tauri build`).
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            #[cfg(target_os = "windows")]
            {
                candidates.push(dir.join("ffmpeg.exe").display().to_string());
                candidates.push(dir.join("ffmpeg").display().to_string());
            }
            #[cfg(target_os = "linux")]
            {
                candidates.push(dir.join("ffmpeg").display().to_string());
                // Some Linux layouts nest helpers under the same prefix.
                candidates.push(dir.join("bin").join("ffmpeg").display().to_string());
            }
        }
    }

    candidates.push("ffmpeg".into());

    #[cfg(target_os = "windows")]
    {
        candidates.push(r"C:\ffmpeg\bin\ffmpeg.exe".into());
        if let Ok(pf) = std::env::var("ProgramFiles") {
            candidates.push(format!(r"{pf}\ffmpeg\bin\ffmpeg.exe"));
            candidates.push(format!(r"{pf}\Gyan\ffmpeg\bin\ffmpeg.exe"));
        }
        if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
            candidates.push(format!(r"{pf86}\ffmpeg\bin\ffmpeg.exe"));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            candidates.push(format!(r"{local}\Microsoft\WinGet\Links\ffmpeg.exe"));
        }
    }

    #[cfg(target_os = "linux")]
    {
        candidates.push("/usr/bin/ffmpeg".into());
        candidates.push("/usr/local/bin/ffmpeg".into());
        candidates.push("/snap/bin/ffmpeg".into());
        if let Ok(home) = std::env::var("HOME") {
            candidates.push(format!("{home}/.local/bin/ffmpeg"));
        }
    }

    for bin in candidates {
        let ok = Command::new(&bin)
            .arg("-version")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok {
            return Some(bin);
        }
    }
    None
}

fn ffmpeg_install_hint() -> &'static str {
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        "Bundled ffmpeg missing from this install. Reinstall Sacred Esports from the latest desktop release (ffmpeg ships inside the app)."
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        "Go Live is only supported on Windows and Linux desktop builds."
    }
}

fn child_running(child: &mut Option<Child>) -> bool {
    match child {
        Some(c) => match c.try_wait() {
            Ok(None) => true,
            Ok(Some(_)) => {
                *child = None;
                false
            }
            Err(_) => {
                *child = None;
                false
            }
        },
        None => false,
    }
}

struct EncodeProfile {
    width: u32,
    height: u32,
    bitrate_k: u32,
}

fn even(n: u32) -> u32 {
    let n = n.max(2);
    n - (n % 2)
}

fn parse_wxh(token: &str) -> Option<(u32, u32)> {
    let (w, h) = token.split_once('x')?;
    let w: u32 = w.parse().ok()?;
    let h: u32 = h.parse().ok()?;
    if w < 320 || h < 240 {
        return None;
    }
    Some((even(w), even(h)))
}

/// Primary desktop size. ffmpeg's x11grab/gdigrab default is a small VGA
/// rectangle, which then sits in the middle of a padded 16:9 frame.
fn screen_size() -> (u32, u32) {
    #[cfg(target_os = "linux")]
    if let Some(size) = linux_screen_size() {
        return size;
    }
    #[cfg(target_os = "windows")]
    if let Some(size) = windows_screen_size() {
        return size;
    }
    (1920, 1080)
}

#[cfg(target_os = "linux")]
fn linux_screen_size() -> Option<(u32, u32)> {
    if let Ok(out) = Command::new("xdpyinfo").output() {
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("dimensions:") {
                if let Some(token) = rest.split_whitespace().next() {
                    if let Some(size) = parse_wxh(token) {
                        return Some(size);
                    }
                }
            }
        }
    }
    if let Ok(out) = Command::new("xrandr").arg("--current").output() {
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            if !line.contains(" connected") {
                continue;
            }
            for token in line.split_whitespace() {
                let head = token.split('+').next().unwrap_or(token);
                if let Some(size) = parse_wxh(head) {
                    return Some(size);
                }
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn windows_screen_size() -> Option<(u32, u32)> {
    let out = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Add-Type -AssemblyName System.Windows.Forms; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; '{0}x{1}' -f $b.Width,$b.Height",
        ])
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    parse_wxh(text.trim())
}

fn normalize_quality(quality: &str) -> &'static str {
    match quality {
        "1440" | "2k" | "2K" => "1440",
        "1080" => "1080",
        _ => "720",
    }
}

fn profile_for(quality: &str, bitrate_kbps: Option<u32>) -> EncodeProfile {
    let (width, height, default_k, min_k, max_k) = match normalize_quality(quality) {
        "1440" => (2560, 1440, 14_000, 6_000, 25_000),
        "1080" => (1920, 1080, 8_000, 2_500, 16_000),
        _ => (1280, 720, 4_500, 1_500, 8_000),
    };
    let bitrate_k = bitrate_kbps.unwrap_or(default_k).clamp(min_k, max_k);
    EncodeProfile {
        width,
        height,
        bitrate_k,
    }
}

/// Escape a path/URL for ffmpeg's tee muxer (`| [ ] \`).
fn escape_tee(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for ch in s.chars() {
        match ch {
            '\\' | '|' | '[' | ']' => {
                out.push('\\');
                out.push(ch);
            }
            _ => out.push(ch),
        }
    }
    out
}

fn default_record_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(user) = std::env::var("USERPROFILE") {
            return PathBuf::from(user).join("Videos").join("SacredEsports");
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Ok(home) = std::env::var("HOME") {
            let videos = PathBuf::from(&home).join("Videos").join("SacredEsports");
            if PathBuf::from(&home).join("Videos").is_dir() || videos.parent().is_some() {
                return videos;
            }
            return PathBuf::from(home).join("SacredEsports").join("recordings");
        }
    }
    std::env::temp_dir().join("SacredEsports")
}

fn new_record_path() -> Result<PathBuf, String> {
    let dir = default_record_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create recordings folder: {e}"))?;
    let stamp = chrono_like_stamp();
    Ok(dir.join(format!("sacred-rec-{stamp}.mp4")))
}

fn chrono_like_stamp() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Compact local-ish stamp without pulling chrono crate.
    format!("{secs}")
}

/// Capture + encode args, ending with tee (or single flv) outputs.
fn build_ffmpeg_args(
    quality: &str,
    bitrate_kbps: Option<u32>,
    destinations: &[String],
    record_path: Option<&str>,
) -> Result<Vec<String>, String> {
    let profile = profile_for(quality, bitrate_kbps);
    let (cap_w, cap_h) = screen_size();
    let bitrate = format!("{}k", profile.bitrate_k);
    let bufsize = format!("{}k", profile.bitrate_k.saturating_mul(2));
    // Cover the output frame (center crop). `decrease` + `pad` left the game
    // as a small island in a black 16:9 canvas.
    let vf = format!(
        "scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,crop={w}:{h}",
        w = profile.width,
        h = profile.height,
    );
    let mut args: Vec<String> = Vec::new();

    #[cfg(target_os = "linux")]
    {
        let display = std::env::var("DISPLAY").unwrap_or_else(|_| ":0".into());
        args.extend([
            "-f".into(),
            "x11grab".into(),
            "-framerate".into(),
            "30".into(),
            "-video_size".into(),
            format!("{cap_w}x{cap_h}"),
            "-draw_mouse".into(),
            "1".into(),
            "-i".into(),
            format!("{display}+0,0"),
            "-f".into(),
            "pulse".into(),
            "-i".into(),
            "default".into(),
        ]);
    }

    #[cfg(target_os = "windows")]
    {
        args.extend([
            "-f".into(),
            "gdigrab".into(),
            "-framerate".into(),
            "30".into(),
            "-video_size".into(),
            format!("{cap_w}x{cap_h}"),
            "-offset_x".into(),
            "0".into(),
            "-offset_y".into(),
            "0".into(),
            "-draw_mouse".into(),
            "1".into(),
            "-i".into(),
            "desktop".into(),
            "-f".into(),
            "wasapi".into(),
            "-i".into(),
            "default".into(),
        ]);
    }

    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        return Err("Go Live is only supported on Linux and Windows builds".into());
    }

    args.extend([
        "-c:v".into(),
        "libx264".into(),
        "-preset".into(),
        "veryfast".into(),
        "-tune".into(),
        "zerolatency".into(),
        "-pix_fmt".into(),
        "yuv420p".into(),
        "-b:v".into(),
        bitrate.clone(),
        "-maxrate".into(),
        bitrate,
        "-bufsize".into(),
        bufsize,
        "-g".into(),
        "60".into(),
        "-vf".into(),
        vf,
        "-c:a".into(),
        "aac".into(),
        "-b:a".into(),
        "160k".into(),
        "-ar".into(),
        "44100".into(),
    ]);

    let mut tee_parts: Vec<String> = Vec::new();
    for dest in destinations {
        tee_parts.push(format!(
            "[f=flv:onfail=ignore]{}",
            escape_tee(dest)
        ));
    }
    if let Some(path) = record_path {
        // movflags makes the MP4 playable if ffmpeg is killed mid-record.
        tee_parts.push(format!(
            "[f=mp4:movflags=+faststart]{}",
            escape_tee(path)
        ));
    }

    if tee_parts.is_empty() {
        return Err("No stream destinations or recording path".into());
    }

    if destinations.len() <= 1 && record_path.is_none() {
        // Single RTMPS — avoid tee (slightly more reliable for one URL).
        args.extend(["-f".into(), "flv".into(), destinations[0].clone()]);
    } else {
        args.extend(["-f".into(), "tee".into(), tee_parts.join("|")]);
    }

    Ok(args)
}

fn stop_child(child: &mut Option<Child>) {
    if let Some(mut c) = child.take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}

fn clear_flags(state: &LiveState) {
    if let Ok(mut s) = state.streaming.lock() {
        *s = false;
    }
    if let Ok(mut r) = state.recording.lock() {
        *r = false;
    }
}

#[tauri::command]
pub fn live_status(state: State<'_, LiveState>) -> LiveStatus {
    let mut guard = state.child.lock().unwrap_or_else(|e| e.into_inner());
    let running = child_running(&mut guard);
    if !running {
        clear_flags(&state);
    }
    let streaming = running
        && state
            .streaming
            .lock()
            .map(|g| *g)
            .unwrap_or(false);
    let recording = running
        && state
            .recording
            .lock()
            .map(|g| *g)
            .unwrap_or(false);
    let ffmpeg = resolve_ffmpeg();
    LiveStatus {
        streaming,
        recording,
        ffmpeg_available: ffmpeg.is_some(),
        message: if ffmpeg.is_none() {
            Some(ffmpeg_install_hint().into())
        } else {
            None
        },
        record_path: None,
    }
}

#[tauri::command]
pub fn live_start(
    destinations: Vec<String>,
    quality: String,
    bitrate_kbps: Option<u32>,
    record: bool,
    state: State<'_, LiveState>,
) -> Result<LiveStatus, String> {
    let ffmpeg = resolve_ffmpeg().ok_or_else(|| ffmpeg_install_hint().to_string())?;
    let dests: Vec<String> = destinations
        .into_iter()
        .map(|d| d.trim().to_string())
        .filter(|d| !d.is_empty())
        .collect();
    if dests.is_empty() && !record {
        return Err("Select at least one platform with a stream key, or start recording".into());
    }
    if dests.len() > 3 {
        return Err("At most 3 destinations".into());
    }
    for destination in &dests {
        if destination.to_lowercase().starts_with("srt://") {
            return Err(
                "Desktop Go Live supports RTMP/RTMPS. For Kick, use the RTMPS server URL + key from the creator dashboard."
                    .into(),
            );
        }
    }

    let record_path = if record {
        Some(
            new_record_path()?
                .to_string_lossy()
                .to_string(),
        )
    } else {
        None
    };

    let q = normalize_quality(&quality);
    let args = build_ffmpeg_args(q, bitrate_kbps, &dests, record_path.as_deref())?;

    let mut guard = state.child.lock().unwrap_or_else(|e| e.into_inner());
    if child_running(&mut guard) {
        return Err("Already capturing — End stream / Stop recording first".into());
    }
    stop_child(&mut guard);

    let mut cmd = Command::new(&ffmpeg);
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start ffmpeg ({ffmpeg}): {e}"))?;

    if let Some(stderr) = child.stderr.take() {
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().flatten() {
                if line.contains("Error") || line.contains("error") || line.contains("Connection")
                {
                    eprintln!("[go-live] {line}");
                }
            }
        });
    }

    // Brief settle — if ffmpeg dies immediately, surface a clear error.
    thread::sleep(std::time::Duration::from_millis(800));
    match child.try_wait() {
        Ok(Some(status)) => {
            return Err(format!(
                "ffmpeg exited immediately ({status}). Check mic/screen permissions and the stream URL/key."
            ));
        }
        Ok(None) => {}
        Err(e) => return Err(format!("ffmpeg status check failed: {e}")),
    }

    *guard = Some(child);
    if let Ok(mut s) = state.streaming.lock() {
        *s = !dests.is_empty();
    }
    if let Ok(mut r) = state.recording.lock() {
        *r = record;
    }

    Ok(LiveStatus {
        streaming: !dests.is_empty(),
        recording: record,
        ffmpeg_available: true,
        message: None,
        record_path,
    })
}

#[tauri::command]
pub fn live_stop(state: State<'_, LiveState>) -> Result<(), String> {
    let mut guard = state.child.lock().unwrap_or_else(|e| e.into_inner());
    stop_child(&mut guard);
    clear_flags(&state);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{even, parse_wxh, profile_for};

    #[test]
    fn parses_display_size_and_forces_even_pixels() {
        assert_eq!(parse_wxh("1920x1080"), Some((1920, 1080)));
        assert_eq!(parse_wxh("1366x768"), Some((1366, 768)));
        assert_eq!(even(1365), 1364);
        assert!(parse_wxh("64x64").is_none());
    }

    #[test]
    fn cover_profiles_include_2k_and_clamp_bitrate() {
        let p = profile_for("2k", None);
        assert_eq!((p.width, p.height, p.bitrate_k), (2560, 1440, 14_000));
        let clamped = profile_for("720", Some(100));
        assert_eq!(clamped.bitrate_k, 1_500);
        let hd = profile_for("1080", Some(9000));
        assert_eq!((hd.width, hd.height, hd.bitrate_k), (1920, 1080, 9000));
    }
}
