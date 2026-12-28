//! Desktop Google sign-in.
//!
//! Google Identity Services rejects the Tauri custom origins
//! (`tauri://localhost`, `http://tauri.localhost`). The app therefore opens
//! the system browser on an already-authorized https origin, then receives
//! the Google ID token on a one-shot loopback listener.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::State;

const AUTH_TIMEOUT: Duration = Duration::from_secs(180);
const MAX_BODY: usize = 16 * 1024;
const MAX_HEADER: usize = 8 * 1024;

const ALLOWED_ORIGINS: &[&str] = &[
    "https://www.sacredesports.com",
    "https://sacredesports.com",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
];

pub struct GoogleAuthState {
    inner: Mutex<Option<LiveSession>>,
}

impl Default for GoogleAuthState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(None),
        }
    }
}

struct LiveSession {
    cancel: Arc<AtomicBool>,
    port: u16,
    token_rx: Arc<Mutex<Receiver<Result<String, String>>>>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAuthStart {
    pub port: u16,
}

#[tauri::command]
pub fn google_auth_start(
    state: String,
    auth: State<'_, GoogleAuthState>,
) -> Result<GoogleAuthStart, String> {
    let state = normalize_state(&state)?;
    cancel_locked(&auth)?;

    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener
        .set_nonblocking(true)
        .map_err(|e| e.to_string())?;

    let cancel = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel();
    let cancel_thread = cancel.clone();
    thread::Builder::new()
        .name("google-auth-loopback".into())
        .spawn(move || {
            let result = listen_for_token(listener, &state, &cancel_thread);
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;

    *auth.inner.lock().map_err(|e| e.to_string())? = Some(LiveSession {
        cancel,
        port,
        token_rx: Arc::new(Mutex::new(rx)),
    });

    Ok(GoogleAuthStart { port })
}

#[tauri::command]
pub async fn google_auth_wait(auth: State<'_, GoogleAuthState>) -> Result<String, String> {
    let token_rx = {
        let guard = auth.inner.lock().map_err(|e| e.to_string())?;
        let session = guard
            .as_ref()
            .ok_or_else(|| "Google sign-in was not started".to_string())?;
        session.token_rx.clone()
    };

    let received = tauri::async_runtime::spawn_blocking(move || {
        token_rx
            .lock()
            .map_err(|e| e.to_string())?
            .recv_timeout(AUTH_TIMEOUT)
            .map_err(|err| match err {
                RecvTimeoutError::Timeout => {
                    "Google sign-in timed out. Try again.".to_string()
                }
                RecvTimeoutError::Disconnected => {
                    "Google sign-in was cancelled".to_string()
                }
            })
    })
    .await
    .map_err(|e| e.to_string())?;

    let outcome = received.and_then(|inner| inner);
    let _ = google_auth_cancel(auth);
    outcome
}

#[tauri::command]
pub fn google_auth_cancel(auth: State<'_, GoogleAuthState>) -> Result<(), String> {
    cancel_locked(&auth)
}

fn cancel_locked(auth: &GoogleAuthState) -> Result<(), String> {
    let mut guard = auth.inner.lock().map_err(|e| e.to_string())?;
    if let Some(session) = guard.take() {
        session.cancel.store(true, Ordering::SeqCst);
        let _ = TcpStream::connect(("127.0.0.1", session.port));
    }
    Ok(())
}

fn normalize_state(state: &str) -> Result<String, String> {
    let trimmed = state.trim();
    if trimmed.len() < 32 || trimmed.len() > 128 {
        return Err("Invalid Google sign-in state".into());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid Google sign-in state".into());
    }
    Ok(trimmed.to_string())
}

fn listen_for_token(
    listener: TcpListener,
    expected_state: &str,
    cancel: &AtomicBool,
) -> Result<String, String> {
    let deadline = Instant::now() + AUTH_TIMEOUT;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err("Google sign-in was cancelled".into());
        }
        if Instant::now() >= deadline {
            return Err("Google sign-in timed out. Try again.".into());
        }

        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(8)));
                let _ = stream.set_write_timeout(Some(Duration::from_secs(8)));
                match handle_connection(&mut stream, expected_state) {
                    Ok(Some(token)) => return Ok(token),
                    Ok(None) => {}
                    Err(_) => {}
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(50));
            }
            Err(_) => thread::sleep(Duration::from_millis(50)),
        }
    }
}

fn handle_connection(
    stream: &mut TcpStream,
    expected_state: &str,
) -> Result<Option<String>, String> {
    let request = read_http_request(stream)?;
    if request.method == "OPTIONS" {
        write_response(stream, 204, "No Content", "", request.origin.as_deref())?;
        return Ok(None);
    }

    let origin = request.origin.as_deref();

    if request.method == "GET" {
        write_html(
            stream,
            200,
            "Sacred Esports",
            "<p>Return to the Sacred Esports app and tap Continue with Google.</p>",
            origin,
        )?;
        return Ok(None);
    }

    if request.method != "POST" || request.path != "/google-callback" {
        write_html(
            stream,
            404,
            "Not found",
            "<p>Unknown Google sign-in callback.</p>",
            origin,
        )?;
        return Ok(None);
    }

    if let Some(origin) = origin {
        if !origin_allowed(origin) {
            write_html(
                stream,
                403,
                "Blocked",
                "<p>This Google sign-in callback only accepts Sacred Esports.</p>",
                Some(origin),
            )?;
            return Ok(None);
        }
    }

    let fields = parse_callback_fields(&request)?;
    let state = fields
        .get("state")
        .map(String::as_str)
        .unwrap_or("")
        .trim();
    let id_token = fields
        .get("idToken")
        .or_else(|| fields.get("id_token"))
        .map(String::as_str)
        .unwrap_or("")
        .trim();

    if state != expected_state {
        write_html(
            stream,
            400,
            "Sign-in failed",
            "<p>This Google sign-in session expired. Return to the app and try again.</p>",
            origin,
        )?;
        return Ok(None);
    }
    if id_token.is_empty() || id_token.len() > 8192 || id_token.split('.').count() != 3 {
        write_html(
            stream,
            400,
            "Sign-in failed",
            "<p>Google did not return a valid sign-in token.</p>",
            origin,
        )?;
        return Ok(None);
    }

    write_html(
        stream,
        200,
        "Signed in",
        "<p>Google sign-in finished. You can close this tab and return to Sacred Esports.</p>",
        origin,
    )?;
    Ok(Some(id_token.to_string()))
}

struct HttpRequest {
    method: String,
    path: String,
    origin: Option<String>,
    content_type: String,
    body: Vec<u8>,
}

fn read_http_request(stream: &mut TcpStream) -> Result<HttpRequest, String> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 1024];
    loop {
        let n = stream.read(&mut tmp).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&tmp[..n]);
        if buf.len() > MAX_HEADER + MAX_BODY {
            return Err("Request too large".into());
        }
        if let Some(header_end) = find_header_end(&buf) {
            let headers = std::str::from_utf8(&buf[..header_end]).map_err(|e| e.to_string())?;
            let content_length = content_length(headers).unwrap_or(0);
            if content_length > MAX_BODY {
                return Err("Request too large".into());
            }
            let body_start = header_end + 4;
            while buf.len() < body_start + content_length {
                let n = stream.read(&mut tmp).map_err(|e| e.to_string())?;
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&tmp[..n]);
                if buf.len() > MAX_HEADER + MAX_BODY {
                    return Err("Request too large".into());
                }
            }
            return parse_http_request(&buf);
        }
    }
    parse_http_request(&buf)
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

fn parse_http_request(buf: &[u8]) -> Result<HttpRequest, String> {
    let header_end = find_header_end(buf).ok_or_else(|| "Incomplete request".to_string())?;
    let headers = std::str::from_utf8(&buf[..header_end]).map_err(|e| e.to_string())?;
    let mut lines = headers.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_uppercase();
    let raw_path = parts.next().unwrap_or("/");
    let path = raw_path.split('?').next().unwrap_or("/").to_string();

    let mut origin = None;
    let mut content_type = String::new();
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let name = name.trim().to_ascii_lowercase();
        let value = value.trim();
        if name == "origin" {
            origin = Some(value.to_string());
        } else if name == "content-type" {
            content_type = value.to_ascii_lowercase();
        }
    }

    let content_length = content_length(headers).unwrap_or(0);
    let body_start = header_end + 4;
    let body = buf
        .get(body_start..body_start + content_length)
        .unwrap_or(&[])
        .to_vec();

    Ok(HttpRequest {
        method,
        path,
        origin,
        content_type,
        body,
    })
}

fn content_length(headers: &str) -> Option<usize> {
    for line in headers.split("\r\n") {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        if name.trim().eq_ignore_ascii_case("content-length") {
            return value.trim().parse().ok();
        }
    }
    None
}

fn parse_callback_fields(
    request: &HttpRequest,
) -> Result<std::collections::HashMap<String, String>, String> {
    let body = std::str::from_utf8(&request.body).map_err(|e| e.to_string())?;
    if request.content_type.contains("application/json") {
        let value: serde_json::Value =
            serde_json::from_str(body).map_err(|_| "Invalid JSON body".to_string())?;
        let mut map = std::collections::HashMap::new();
        if let Some(obj) = value.as_object() {
            for (k, v) in obj {
                if let Some(s) = v.as_str() {
                    map.insert(k.clone(), s.to_string());
                }
            }
        }
        return Ok(map);
    }
    Ok(parse_form(body))
}

fn parse_form(body: &str) -> std::collections::HashMap<String, String> {
    let mut map = std::collections::HashMap::new();
    for pair in body.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        map.insert(url_decode(k), url_decode(v));
    }
    map
}

fn url_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hex = &input[i + 1..i + 3];
                if let Ok(v) = u8::from_str_radix(hex, 16) {
                    out.push(v);
                    i += 3;
                } else {
                    out.push(bytes[i]);
                    i += 1;
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn origin_allowed(origin: &str) -> bool {
    ALLOWED_ORIGINS.iter().any(|allowed| *allowed == origin)
}

fn cors_headers(origin: Option<&str>) -> String {
    let allow = origin.filter(|o| origin_allowed(o)).unwrap_or(ALLOWED_ORIGINS[0]);
    format!(
        "Access-Control-Allow-Origin: {allow}\r\n\
         Access-Control-Allow-Methods: POST, GET, OPTIONS\r\n\
         Access-Control-Allow-Headers: Content-Type\r\n\
         Access-Control-Allow-Private-Network: true\r\n\
         Vary: Origin\r\n"
    )
}

fn write_html(
    stream: &mut TcpStream,
    status: u16,
    title: &str,
    body: &str,
    origin: Option<&str>,
) -> Result<(), String> {
    let html = format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"/>\
         <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"/>\
         <title>{title}</title>\
         <style>body{{font-family:sans-serif;background:#0a0a0c;color:#f2f3f5;\
         display:grid;place-items:center;min-height:100vh;margin:0}}\
         main{{max-width:28rem;padding:2rem;text-align:center}}</style></head>\
         <body><main><h1>{title}</h1>{body}</main></body></html>"
    );
    write_response(stream, status, reason(status), &html, origin)
}

fn write_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &str,
    body: &str,
    origin: Option<&str>,
) -> Result<(), String> {
    let content_type = if body.is_empty() {
        "text/plain; charset=utf-8"
    } else if body.starts_with("<!doctype html>") {
        "text/html; charset=utf-8"
    } else {
        "text/plain; charset=utf-8"
    };
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: {content_type}\r\n\
         Content-Length: {}\r\n\
         Connection: close\r\n\
         {}\
         \r\n\
         {body}",
        body.len(),
        cors_headers(origin),
    );
    stream
        .write_all(response.as_bytes())
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        _ => "Error",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_form_and_json_callbacks() {
        let form = parse_form("state=abc123&idToken=aaa.bbb.ccc");
        assert_eq!(form.get("state").map(String::as_str), Some("abc123"));
        assert_eq!(form.get("idToken").map(String::as_str), Some("aaa.bbb.ccc"));

        let req = HttpRequest {
            method: "POST".into(),
            path: "/google-callback".into(),
            origin: None,
            content_type: "application/json".into(),
            body: br#"{"state":"xyz","idToken":"a.b.c"}"#.to_vec(),
        };
        let json = parse_callback_fields(&req).unwrap();
        assert_eq!(json.get("idToken").map(String::as_str), Some("a.b.c"));
    }

    #[test]
    fn rejects_short_state() {
        assert!(normalize_state("short").is_err());
        assert!(normalize_state("abcdefghijklmnopqrstuvwxyz123456").is_ok());
    }

    #[test]
    fn loopback_accepts_matching_json_callback() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let state = "abcdefghijklmnopqrstuvwxyz123456";
        let handle = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            handle_connection(&mut stream, state).unwrap()
        });

        let mut client = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let body = r#"{"state":"abcdefghijklmnopqrstuvwxyz123456","idToken":"aaa.bbb.ccc"}"#;
        let req = format!(
            "POST /google-callback HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: http://localhost:5173\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}",
            body.len(),
            body
        );
        client.write_all(req.as_bytes()).unwrap();
        let mut response = String::new();
        client.read_to_string(&mut response).unwrap();
        assert!(response.contains("200 OK"));
        assert_eq!(handle.join().unwrap().as_deref(), Some("aaa.bbb.ccc"));
    }
}
