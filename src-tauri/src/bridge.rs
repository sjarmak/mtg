use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};
use tauri::{State, Url, WebviewWindow, ipc::Channel};

#[derive(Default, Clone)]
pub struct LabBridge {
    next: Arc<AtomicU64>,
    pending: Arc<Mutex<HashMap<u64, tauri::async_runtime::JoinHandle<()>>>>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Reply {
    Response {
        status: u16,
        body: String,
        content_type: String,
    },
    Error {
        message: String,
    },
}

async fn request(url: Url, method: &str, body: Option<String>) -> Result<Reply, String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .no_proxy()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|_| "Could not initialize the lab transport")?;
    let method = reqwest::Method::from_bytes(method.as_bytes()).map_err(|_| "Invalid method")?;
    let mut sending = client
        .request(method, url)
        .header("accept", "application/json");
    if let Some(body) = body {
        sending = sending
            .header("content-type", "application/json")
            .body(body);
    }
    let mut response = sending
        .send()
        .await
        .map_err(|_| "The lab could not be reached; no choice was retried")?;
    let status = response.status().as_u16();
    let content_type = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "The lab response was interrupted; no choice was retried")?
    {
        if bytes.len() + chunk.len() > 16 * 1024 * 1024 {
            return Err("The lab response exceeds the native limit".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = String::from_utf8(bytes).map_err(|_| "The lab did not return UTF-8")?;
    Ok(Reply::Response {
        status,
        body,
        content_type,
    })
}

// Registration is synchronous: cancellation can never overtake registration.
#[tauri::command]
pub fn lab_request(
    window: WebviewWindow,
    bridge: State<'_, LabBridge>,
    method: String,
    path: String,
    body: Option<String>,
    reply: Channel<Reply>,
) -> Result<u64, String> {
    if window.label() != "main" {
        return Err("Only the bundled main window may contact the lab".into());
    }
    let origin = option_env!("TAURI_ENV_MTG_LAB_ORIGIN")
        .ok_or("Remote Forge is not configured in this build")?;
    let url = destination(origin, &method, &path)?;
    if body.as_ref().is_some_and(|body| body.len() > 1024 * 1024)
        || (method != "POST" && body.is_some())
    {
        return Err("Invalid lab request body".into());
    }
    let id = bridge.next.fetch_add(1, Ordering::Relaxed);
    let mut pending = bridge
        .pending
        .lock()
        .map_err(|_| "Lab transport lock failed")?;
    if pending.len() >= 16 {
        return Err("Too many pending lab requests".into());
    }
    let owned = bridge.inner().clone();
    let task = tauri::async_runtime::spawn(async move {
        let result = request(url, &method, body)
            .await
            .unwrap_or_else(|message| Reply::Error { message });
        if let Ok(mut pending) = owned.pending.lock() {
            pending.remove(&id);
        }
        // A closed WebView has nobody to receive the answer.
        let _ = reply.send(result);
    });
    pending.insert(id, task);
    Ok(id)
}

#[tauri::command]
pub fn lab_cancel(
    window: WebviewWindow,
    bridge: State<'_, LabBridge>,
    id: u64,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the bundled main window may cancel lab requests".into());
    }
    if let Some(task) = bridge
        .pending
        .lock()
        .map_err(|_| "Lab transport lock failed")?
        .remove(&id)
    {
        task.abort();
    }
    Ok(())
}

fn token(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 256
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

fn destination(origin: &str, method: &str, path: &str) -> Result<Url, String> {
    let base = Url::parse(origin).map_err(|_| "Invalid lab endpoint")?;
    if base.scheme() != "https"
        || base.host_str().is_none()
        || !base.username().is_empty()
        || base.password().is_some()
        || base.path() != "/"
        || base.query().is_some()
        || base.fragment().is_some()
    {
        return Err("The lab endpoint must be an HTTPS origin without credentials".into());
    }
    if path.contains(['#', '\\']) || !path.starts_with('/') || path.starts_with("//") {
        return Err("Invalid lab path".into());
    }
    let (pathname, query) = path.split_once('?').unwrap_or((path, ""));
    let parts: Vec<_> = pathname.split('/').collect();
    let allowed = match (method, parts.as_slice()) {
        ("GET", ["", "api", "health"]) => query.is_empty(),
        ("GET", ["", "engine-api", "readiness"]) => {
            query.strip_prefix("format=").is_some_and(token)
        }
        ("POST", ["", "engine-api", "sessions"] | ["", "api", "observed"]) => query.is_empty(),
        ("GET", ["", "engine-api", "sessions", capability]) => {
            token(capability) && (query.is_empty() || query == "snapshot=1")
        }
        ("POST" | "DELETE", ["", "engine-api", "sessions", capability]) => {
            token(capability) && query.is_empty()
        }
        ("GET", ["", "api", "observed", capability]) => {
            token(capability)
                && (query.is_empty()
                    || query.strip_prefix("revision=").is_some_and(|revision| {
                        !revision.is_empty() && revision.bytes().all(|c| c.is_ascii_digit())
                    }))
        }
        ("DELETE", ["", "api", "observed", capability]) => token(capability) && query.is_empty(),
        ("GET", ["", "api", "observed", capability, "invite"]) => {
            token(capability) && query.is_empty()
        }
        ("POST", ["", "api", "observed", capability, "deck" | "moves"]) => {
            token(capability) && query.is_empty()
        }
        _ => false,
    };
    if !allowed {
        return Err("The native client does not allow this lab route or method".into());
    }
    base.join(path).map_err(|_| "Invalid lab path".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transport_preserves_http_errors_and_does_not_follow_redirects() {
        use std::{
            io::{Read, Write},
            net::TcpListener,
        };
        for status in [409, 307, 503] {
            let server = TcpListener::bind("127.0.0.1:0").unwrap();
            let address = server.local_addr().unwrap();
            let serving = std::thread::spawn(move || {
                let (mut connection, _) = server.accept().unwrap();
                connection
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut buffer = [0; 8192];
                let count = connection.read(&mut buffer).unwrap();
                assert!(
                    String::from_utf8_lossy(&buffer[..count])
                        .starts_with("POST /engine-api/sessions ")
                );
                connection.write_all(format!("HTTP/1.1 {status} Test\r\nContent-Type: application/json\r\nContent-Length: 12\r\nLocation: https://example.invalid/forbidden\r\nConnection: close\r\n\r\n{{\"ok\":false}}").as_bytes()).unwrap();
            });
            // Loopback exercises the HTTP wire; the public command independently enforces HTTPS.
            let reply = tauri::async_runtime::block_on(request(
                Url::parse(&format!("http://{address}/engine-api/sessions")).unwrap(),
                "POST",
                Some("{}".into()),
            ))
            .unwrap();
            match reply {
                Reply::Response {
                    status: actual,
                    body,
                    content_type,
                } => {
                    assert_eq!(actual, status);
                    assert_eq!(body, "{\"ok\":false}");
                    assert_eq!(content_type, "application/json");
                }
                Reply::Error { message } => panic!("{message}"),
            }
            serving.join().unwrap();
        }
    }

    #[test]
    fn only_explicit_forge_routes_reach_the_configured_https_origin() {
        let origin = "https://lab.example:8444";
        for (method, path) in [
            ("GET", "/api/health"),
            ("GET", "/engine-api/readiness?format=m11"),
            ("POST", "/engine-api/sessions"),
            ("GET", "/engine-api/sessions/token-123?snapshot=1"),
            ("POST", "/engine-api/sessions/token-123"),
            ("DELETE", "/engine-api/sessions/token-123"),
            ("POST", "/api/observed"),
            ("GET", "/api/observed/token-123?revision=42"),
            ("GET", "/api/observed/token-123"),
            ("DELETE", "/api/observed/token-123"),
            ("GET", "/api/observed/token-123/invite"),
            ("POST", "/api/observed/token-123/deck"),
            ("POST", "/api/observed/token-123/moves"),
        ] {
            assert_eq!(
                destination(origin, method, path).unwrap().as_str(),
                format!("{origin}{path}")
            );
        }
        for (method, path) in [
            ("POST", "/api/health"),
            ("GET", "/api/tables"),
            ("GET", "/api/games"),
            ("GET", "/set.json"),
            ("GET", "/engine-api/sessions/../readiness"),
            ("GET", "/api/observed/%2e%2e/invite"),
            ("GET", "/api/observed/a%2fb"),
            ("GET", "/api/observed/a\\b"),
            ("GET", "//evil.example/api/health"),
            ("GET", "https://evil.example/api/health"),
            ("GET", "/api/health#fragment"),
            ("GET", "/api/health?redirect=https://evil.example"),
            ("GET", "/api/observed/token?revision=-1"),
            ("GET", "/api/observed/token?revision=1&revision=2"),
            ("POST", "/api/observed/token/moves?revision=1"),
        ] {
            assert!(
                destination(origin, method, path).is_err(),
                "{method} {path}"
            );
        }
        for invalid in [
            "http://lab.example",
            "https://user@lab.example",
            "https://lab.example/path",
            "https://lab.example?x=1",
            "https://lab.example#x",
        ] {
            assert!(
                destination(invalid, "GET", "/api/health").is_err(),
                "{invalid}"
            );
        }
    }
}
