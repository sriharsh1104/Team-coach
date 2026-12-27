//! Desktop Go Live — screen + system audio via a local `ffmpeg` process.
//! Runs only inside the installed Tauri app on Windows and Linux (not the browser).
//! Supports multi-destination RTMPS (YouTube / Twitch / Kick) via the tee muxer,
//! and optional local MP4 recording in the same encode pass.

use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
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
                // `tauri dev` keeps the target-triple sidecar name.
                candidates.push(
                    dir.join("ffmpeg-x86_64-unknown-linux-gnu")
                        .display()
                        .to_string(),
                );
                // Some Linux layouts nest helpers under the same prefix.
                candidates.push(dir.join("bin").join("ffmpeg").display().to_string());
                // Debug/release live in src-tauri/target/{debug,release}.
                candidates.push(
                    dir.join("..")
                        .join("..")
                        .join("binaries")
                        .join("ffmpeg-x86_64-unknown-linux-gnu")
                        .display()
                        .to_string(),
                );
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

/// Bundled static ffmpeg cannot load the OS CA store, so RTMPS exits 251
/// (`certificate verify failed`) before a single frame is sent. YouTube and
/// Twitch still accept plain RTMP; rewrite those URLs. Kick stays on RTMPS
/// and uses `-tls_verify 0` so the handshake can finish.
fn rewrite_destination(url: &str) -> String {
    let trimmed = url.trim();
    let lower = trimmed.to_ascii_lowercase();
    let youtube = lower.contains("rtmp.youtube") || lower.contains("youtube.com");
    let twitch = lower.contains("twitch.tv");
    if (youtube || twitch) && lower.starts_with("rtmps://") {
        let rest = &trimmed["rtmps://".len()..];
        let rest = rest.replacen(":443/", "/", 1);
        return format!("rtmp://{rest}");
    }
    trimmed.to_string()
}

fn destinations_need_rtmps(destinations: &[String]) -> bool {
    destinations
        .iter()
        .any(|dest| dest.to_ascii_lowercase().starts_with("rtmps://"))
}

fn friendly_ffmpeg_error(detail: &str, status: &str) -> String {
    let lower = detail.to_ascii_lowercase();
    if lower.contains("certificate verify failed") {
        return "Could not open a secure RTMPS connection (TLS certificate check failed). Try again — YouTube/Twitch now use RTMP.".into();
    }
    if lower.contains("connection refused") || lower.contains("failed to connect") {
        return "Could not reach the stream server. Check the Stream URL and your internet.".into();
    }
    if lower.contains("error opening output") || lower.contains("input/output error") {
        return "The stream server rejected the connection. Check the Stream URL and stream key, then start the YouTube/Twitch/Kick stream from the platform dashboard if needed.".into();
    }
    if lower.contains("x11grab") || lower.contains("cannot open display") {
        return "Screen capture failed. On Linux use an X11 session (or XWayland) and try again.".into();
    }
    if !detail.is_empty() {
        return format!("ffmpeg exited immediately: {detail}");
    }
    format!("ffmpeg exited immediately ({status}). Check screen capture and the stream URL/key.")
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

fn ffmpeg_devices(bin: &str) -> String {
    Command::new(bin)
        .args(["-hide_banner", "-devices"])
        .output()
        .ok()
        .map(|out| {
            let mut text = String::from_utf8_lossy(&out.stdout).into_owned();
            text.push_str(&String::from_utf8_lossy(&out.stderr));
            text
        })
        .unwrap_or_default()
}

fn device_listed(devices: &str, name: &str) -> bool {
    devices.lines().any(|line| {
        line.split_whitespace()
            .any(|token| token.eq_ignore_ascii_case(name))
    })
}

fn silent_audio_args() -> Vec<String> {
    vec![
        "-f".into(),
        "lavfi".into(),
        "-i".into(),
        "anullsrc=channel_layout=stereo:sample_rate=44100".into(),
    ]
}

fn audio_device_opens(ffmpeg: &str, format: &str, device: &str) -> bool {
    let mut child = match Command::new(ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            format,
            "-i",
            device,
            "-t",
            "0.3",
            "-f",
            "null",
            "-",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(c) => c,
        Err(_) => return false,
    };
    let start = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) => {
                if start.elapsed() > std::time::Duration::from_millis(1200) {
                    let _ = child.kill();
                    let _ = child.wait();
                    // A hung capture device would stall the real stream too.
                    return false;
                }
                thread::sleep(std::time::Duration::from_millis(40));
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
        }
    }
}

fn is_video_capture_failure(err: &str) -> bool {
    let lower = err.to_ascii_lowercase();
    lower.contains("x11grab")
        || lower.contains("gdigrab")
        || lower.contains("cannot open display")
        || lower.contains("unable to capture")
        || lower.contains("screen capture failed")
}

fn is_audio_capture_failure(err: &str) -> bool {
    let lower = err.to_ascii_lowercase();
    lower.contains("pulse")
        || lower.contains("alsa")
        || lower.contains("wasapi")
        || lower.contains("openal")
        || lower.contains("audio")
        || lower.contains("no such device")
        || lower.contains("unknown input format")
        || lower.contains("error opening input")
}

fn pulse_input(device: &str) -> Vec<String> {
    vec!["-f".into(), "pulse".into(), "-i".into(), device.into()]
}

/// Bundled static ffmpeg often ships without Pulse/PipeWire. Prefer desktop
/// monitor audio, then the default input, then silent AAC so YouTube still
/// gets a stream.
fn audio_input_plans(ffmpeg: &str) -> Vec<Vec<String>> {
    let devices = ffmpeg_devices(ffmpeg);
    let mut plans: Vec<Vec<String>> = Vec::new();

    #[cfg(target_os = "linux")]
    {
        if device_listed(&devices, "pulse") {
            // Pulse "default" is the microphone. Go Live needs game/system
            // audio, which Pulse exposes as default.monitor.
            if audio_device_opens(ffmpeg, "pulse", "default.monitor") {
                plans.push(pulse_input("default.monitor"));
            }
            if audio_device_opens(ffmpeg, "pulse", "default") {
                plans.push(pulse_input("default"));
            }
        }
        if device_listed(&devices, "alsa") && audio_device_opens(ffmpeg, "alsa", "default") {
            plans.push(vec![
                "-f".into(),
                "alsa".into(),
                "-i".into(),
                "default".into(),
            ]);
        }
    }

    #[cfg(target_os = "windows")]
    {
        if device_listed(&devices, "wasapi") && audio_device_opens(ffmpeg, "wasapi", "default") {
            plans.push(vec![
                "-f".into(),
                "wasapi".into(),
                "-i".into(),
                "default".into(),
            ]);
        }
    }

    plans.push(silent_audio_args());
    plans
}

/// Capture + encode args, ending with tee (or single flv) outputs.
fn build_ffmpeg_args(
    quality: &str,
    bitrate_kbps: Option<u32>,
    destinations: &[String],
    record_path: Option<&str>,
    audio_input: &[String],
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
        ]);
        args.extend(audio_input.iter().cloned());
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
        ]);
        args.extend(audio_input.iter().cloned());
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
        "-ac".into(),
        "2".into(),
        "-map".into(),
        "0:v:0".into(),
        "-map".into(),
        "1:a:0".into(),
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

    if destinations_need_rtmps(destinations) {
        // Static ffmpeg cannot verify platform TLS certificates; without this
        // every RTMPS publish dies immediately with exit 251.
        args.extend(["-tls_verify".into(), "0".into()]);
    }

    if destinations.len() <= 1 && record_path.is_none() {
        // Single RTMP — avoid tee (slightly more reliable for one URL).
        args.extend(["-f".into(), "flv".into(), destinations[0].clone()]);
    } else {
        args.extend(["-f".into(), "tee".into(), tee_parts.join("|")]);
    }

    Ok(args)
}

fn spawn_and_settle(ffmpeg: &str, args: &[String]) -> Result<Child, String> {
    let mut cmd = Command::new(ffmpeg);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start ffmpeg ({ffmpeg}): {e}"))?;

    let log = Arc::new(Mutex::new(String::new()));
    if let Some(stderr) = child.stderr.take() {
        let sink = Arc::clone(&log);
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().flatten() {
                if line.contains("Error")
                    || line.contains("error")
                    || line.contains("Connection")
                    || line.contains("Unknown input format")
                    || line.contains("No such device")
                    || line.contains("certificate")
                    || line.contains("rtmp")
                    || line.contains("tls")
                    || line.contains("pulse")
                    || line.contains("alsa")
                    || line.contains("wasapi")
                    || line.contains("Failed")
                {
                    eprintln!("[go-live] {line}");
                }
                if let Ok(mut buf) = sink.lock() {
                    if buf.len() < 4000 {
                        if !buf.is_empty() {
                            buf.push('\n');
                        }
                        buf.push_str(&line);
                    }
                }
            }
        });
    }

    // Brief settle — if ffmpeg dies immediately, surface a clear error.
    thread::sleep(std::time::Duration::from_millis(1800));
    match child.try_wait() {
        Ok(Some(status)) => {
            thread::sleep(std::time::Duration::from_millis(80));
            let detail = log
                .lock()
                .ok()
                .map(|buf| {
                    buf.lines()
                        .rev()
                        .find(|line| {
                            let lower = line.to_ascii_lowercase();
                            lower.contains("error")
                                || lower.contains("unknown input")
                                || lower.contains("no such")
                                || lower.contains("failed")
                                || lower.contains("certificate")
                        })
                        .unwrap_or("")
                        .to_string()
                })
                .unwrap_or_default();
            Err(friendly_ffmpeg_error(&detail, &status.to_string()))
        }
        Ok(None) => Ok(child),
        Err(e) => Err(format!("ffmpeg status check failed: {e}")),
    }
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
        .map(|d| rewrite_destination(&d))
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
    let audio_plans = audio_input_plans(&ffmpeg);

    let mut guard = state.child.lock().unwrap_or_else(|e| e.into_inner());
    if child_running(&mut guard) {
        return Err("Already capturing — End stream / Stop recording first".into());
    }
    stop_child(&mut guard);

    let mut last_error = String::from("ffmpeg could not start capture");
    let mut started: Option<Child> = None;
    for (index, audio_input) in audio_plans.iter().enumerate() {
        let args = build_ffmpeg_args(
            q,
            bitrate_kbps,
            &dests,
            record_path.as_deref(),
            audio_input,
        )?;
        match spawn_and_settle(&ffmpeg, &args) {
            Ok(child) => {
                started = Some(child);
                break;
            }
            Err(err) => {
                last_error = err;
                if is_video_capture_failure(&last_error) {
                    break;
                }
                // A bad stream key / RTMP reject is not an audio problem —
                // retrying silent capture would just delay the real error.
                if !is_audio_capture_failure(&last_error) {
                    break;
                }
                let more = index + 1 < audio_plans.len();
                if more {
                    eprintln!("[go-live] audio capture failed, trying fallback: {last_error}");
                }
            }
        }
    }
    let child = started.ok_or(last_error)?;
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

    #[test]
    fn silent_audio_is_always_a_fallback_plan() {
        let silent = super::silent_audio_args();
        assert_eq!(silent[1], "lavfi");
        assert!(silent[3].contains("anullsrc"));
        assert!(super::device_listed(" D  x11grab\n D  alsa\n", "alsa"));
        assert!(!super::device_listed(" D  x11grab\n D  alsa\n", "pulse"));
        assert!(super::is_audio_capture_failure(
            "ffmpeg exited immediately: [pulse @ 0x1] No such device"
        ));
        assert!(!super::is_audio_capture_failure(
            "The stream server rejected the connection. Check the Stream URL and stream key"
        ));
        assert!(super::is_video_capture_failure(
            "Screen capture failed. On Linux use an X11 session (or XWayland) and try again."
        ));
    }

    #[test]
    fn rewrites_youtube_and_twitch_rtmps_to_rtmp() {
        assert_eq!(
            super::rewrite_destination("rtmps://a.rtmp.youtube.com:443/live2/abc"),
            "rtmp://a.rtmp.youtube.com/live2/abc"
        );
        assert_eq!(
            super::rewrite_destination("rtmps://live.twitch.tv/app/xyz"),
            "rtmp://live.twitch.tv/app/xyz"
        );
        assert_eq!(
            super::rewrite_destination(
                "rtmps://fa723fc1b171.global-contribute.live-video.net:443/app/kick"
            ),
            "rtmps://fa723fc1b171.global-contribute.live-video.net:443/app/kick"
        );
    }
}
