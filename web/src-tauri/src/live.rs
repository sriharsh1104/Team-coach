//! Desktop Go Live — screen + system audio via a local `ffmpeg` process.
//! Runs only inside the installed Tauri app (not the browser).

use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use tauri::State;

pub struct LiveState {
    pub child: Mutex<Option<Child>>,
}

impl Default for LiveState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveStatus {
    pub streaming: bool,
    pub ffmpeg_available: bool,
    pub message: Option<String>,
}

fn ffmpeg_ok() -> bool {
    Command::new("ffmpeg")
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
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

fn bitrate_for(quality: &str) -> &'static str {
    if quality == "1080" {
        "5500k"
    } else {
        "3000k"
    }
}

fn scale_for(quality: &str) -> &'static str {
    if quality == "1080" {
        "1920:1080"
    } else {
        "1280:720"
    }
}

/// Platform capture + encode args before the output URL(s).
fn build_ffmpeg_args(quality: &str, destination: &str) -> Result<Vec<String>, String> {
    let bitrate = bitrate_for(quality);
    let scale = scale_for(quality);
    let mut args: Vec<String> = Vec::new();

    #[cfg(target_os = "linux")]
    {
        let display = std::env::var("DISPLAY").unwrap_or_else(|_| ":0".into());
        // x11grab works on X11; on pure Wayland users may need XWayland or OBS.
        args.extend([
            "-f".into(),
            "x11grab".into(),
            "-framerate".into(),
            "30".into(),
            "-i".into(),
            display,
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
        "-pix_fmt".into(),
        "yuv420p".into(),
        "-b:v".into(),
        bitrate.into(),
        "-maxrate".into(),
        bitrate.into(),
        "-bufsize".into(),
        format!("{}k", if quality == "1080" { 11000 } else { 6000 }),
        "-g".into(),
        "60".into(),
        "-vf".into(),
        format!("scale={scale}:force_original_aspect_ratio=decrease,pad={scale}:(ow-iw)/2:(oh-ih)/2"),
        "-c:a".into(),
        "aac".into(),
        "-b:a".into(),
        "160k".into(),
        "-ar".into(),
        "44100".into(),
        "-f".into(),
        "flv".into(),
        destination.into(),
    ]);

    Ok(args)
}

fn stop_child(child: &mut Option<Child>) {
    if let Some(mut c) = child.take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}

#[tauri::command]
pub fn live_status(state: State<'_, LiveState>) -> LiveStatus {
    let mut guard = state.child.lock().unwrap_or_else(|e| e.into_inner());
    let streaming = child_running(&mut guard);
    LiveStatus {
        streaming,
        ffmpeg_available: ffmpeg_ok(),
        message: if !ffmpeg_ok() {
            Some(
                "Install ffmpeg and ensure it is on PATH (e.g. apt install ffmpeg / winget install ffmpeg)"
                    .into(),
            )
        } else {
            None
        },
    }
}

#[tauri::command]
pub fn live_start(
    destinations: Vec<String>,
    quality: String,
    state: State<'_, LiveState>,
) -> Result<(), String> {
    if !ffmpeg_ok() {
        return Err(
            "ffmpeg not found. Install it and restart Sacred Esports (apt install ffmpeg / winget install FFmpeg)."
                .into(),
        );
    }
    let dests: Vec<String> = destinations
        .into_iter()
        .map(|d| d.trim().to_string())
        .filter(|d| !d.is_empty())
        .collect();
    if dests.is_empty() {
        return Err("No stream destinations".into());
    }
    if dests.len() > 3 {
        return Err("At most 3 destinations".into());
    }
    // Desktop v1: one ffmpeg process → first destination (reliable RTMPS).
    // Multi-dest can be added later with tee / parallel processes.
    let destination = dests[0].clone();
    if destination.to_lowercase().starts_with("srt://") {
        return Err(
            "Desktop Go Live v1 supports RTMP/RTMPS. For Kick, use the RTMPS server URL + key from the creator dashboard."
                .into(),
        );
    }

    let q = if quality == "1080" { "1080" } else { "720" };
    let args = build_ffmpeg_args(q, &destination)?;

    let mut guard = state.child.lock().unwrap_or_else(|e| e.into_inner());
    if child_running(&mut guard) {
        return Err("Already live — End stream first".into());
    }
    stop_child(&mut guard);

    let mut cmd = Command::new("ffmpeg");
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start ffmpeg: {e}"))?;

    if let Some(stderr) = child.stderr.take() {
        thread::spawn(move || {
            let reader = BufReader::new(stderr);
            for line in reader.lines().flatten() {
                // Keep a short trail in logs for debugging failed ingest.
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
    Ok(())
}

#[tauri::command]
pub fn live_stop(state: State<'_, LiveState>) -> Result<(), String> {
    let mut guard = state.child.lock().unwrap_or_else(|e| e.into_inner());
    stop_child(&mut guard);
    Ok(())
}
