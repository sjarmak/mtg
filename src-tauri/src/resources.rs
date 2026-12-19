use std::{
    borrow::Cow,
    collections::HashSet,
    fs,
    path::{Component, Path, PathBuf},
};
use tauri::http::{HeaderValue, Request, Response, StatusCode, header::CONTENT_TYPE};

fn content_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("json") => "application/json",
        Some("woff2") => "font/woff2",
        Some("css") => "text/css",
        Some("js") => "application/javascript",
        _ => "application/octet-stream",
    }
}

fn safe_relative_path(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim_start_matches('/');
    if trimmed.is_empty() || trimmed.contains('\\') {
        return None;
    }
    let mut rel = PathBuf::new();
    for component in Path::new(trimmed).components() {
        match component {
            Component::Normal(part) => rel.push(part),
            _ => return None,
        }
    }
    if rel.as_os_str().is_empty() {
        None
    } else {
        Some(rel)
    }
}

pub fn resolve_disk_root(resource_dir: PathBuf) -> PathBuf {
    if resource_dir.file_name().and_then(|name| name.to_str()) == Some("assets") {
        resource_dir
    } else {
        resource_dir.join("assets")
    }
}

pub fn resource_handler(
    paths: HashSet<String>,
    disk_root: Option<PathBuf>,
) -> impl Fn(Request<Vec<u8>>, &mut Response<Cow<'static, [u8]>>) + Send + Sync + 'static {
    move |request, response| {
        let path = match request.uri().path() {
            "/" => "/index.html",
            path => path,
        };
        if paths.contains(path) {
            return;
        }
        if let Some(root) = &disk_root {
            if let Some(rel) = safe_relative_path(path) {
                let candidate = root.join(&rel);
                if candidate.is_file() {
                    if let Ok(bytes) = fs::read(&candidate) {
                        *response.status_mut() = StatusCode::OK;
                        response.headers_mut().clear();
                        response.headers_mut().insert(
                            CONTENT_TYPE,
                            HeaderValue::from_static(content_type_for(&candidate)),
                        );
                        *response.body_mut() = Cow::Owned(bytes);
                        return;
                    }
                }
            }
        }
        // Routes use fragments. A missing file is absence, never the SPA entry point.
        *response.status_mut() = StatusCode::NOT_FOUND;
        response.headers_mut().clear();
        *response.body_mut() = Cow::Borrowed(b"");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};
    use tauri::http::{Request, Response, StatusCode};

    #[test]
    fn bundled_files_load_but_missing_data_and_apis_return_not_found() {
        let paths = ["/index.html", "/set.json", "/assets/client.js"]
            .into_iter()
            .map(String::from)
            .collect();
        let handler = resource_handler(paths, None);
        for (path, expected) in [
            ("/", StatusCode::OK),
            ("/index.html", StatusCode::OK),
            ("/set.json", StatusCode::OK),
            ("/assets/client.js", StatusCode::OK),
            ("/assets/client.js?v=current", StatusCode::OK),
            ("/precons.json", StatusCode::NOT_FOUND),
            ("/api/health", StatusCode::NOT_FOUND),
            ("/engine-api/health", StatusCode::NOT_FOUND),
        ] {
            let request = Request::builder().uri(path).body(Vec::new()).unwrap();
            let mut response = Response::new(std::borrow::Cow::Borrowed(&b"fallback"[..]));
            handler(request, &mut response);
            assert_eq!(response.status(), expected, "{path}");
            if expected == StatusCode::NOT_FOUND {
                assert!(
                    response.body().is_empty(),
                    "{path} must not return SPA HTML"
                );
            } else {
                assert_eq!(response.body().as_ref(), b"fallback", "{path}");
            }
        }
    }

    #[test]
    fn disk_backed_resources_load_safely_and_reject_traversal() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("mtg-res-test-{unique}"));
        let art_dir = root.join("sets/momir/art");
        let formats_dir = root.join("formats/m11");
        fs::create_dir_all(&art_dir).unwrap();
        fs::create_dir_all(&formats_dir).unwrap();
        fs::write(art_dir.join("test.jpg"), b"jpeg-bytes").unwrap();
        fs::write(formats_dir.join("cat.json"), br#"{"ok":true}"#).unwrap();

        let paths = ["/index.html"].into_iter().map(String::from).collect();
        let handler = resource_handler(paths, Some(root.clone()));

        let jpg_req = Request::builder()
            .uri("/sets/momir/art/test.jpg")
            .body(Vec::new())
            .unwrap();
        let mut jpg_res = Response::new(Cow::Borrowed(&b""[..]));
        handler(jpg_req, &mut jpg_res);
        assert_eq!(jpg_res.status(), StatusCode::OK);
        assert_eq!(jpg_res.headers().get(CONTENT_TYPE).unwrap(), "image/jpeg");
        assert_eq!(jpg_res.body().as_ref(), b"jpeg-bytes");

        let json_req = Request::builder()
            .uri("/formats/m11/cat.json")
            .body(Vec::new())
            .unwrap();
        let mut json_res = Response::new(Cow::Borrowed(&b""[..]));
        handler(json_req, &mut json_res);
        assert_eq!(json_res.status(), StatusCode::OK);
        assert_eq!(
            json_res.headers().get(CONTENT_TYPE).unwrap(),
            "application/json"
        );
        assert_eq!(json_res.body().as_ref(), br#"{"ok":true}"#);

        for bad in ["/../secret", "/sets/../../etc/passwd", "/missing.jpg"] {
            let req = Request::builder().uri(bad).body(Vec::new()).unwrap();
            let mut res = Response::new(Cow::Borrowed(&b"fallback"[..]));
            handler(req, &mut res);
            assert_eq!(res.status(), StatusCode::NOT_FOUND, "{bad}");
            assert!(res.body().is_empty(), "{bad}");
        }

        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn resolve_disk_root_handles_ios_and_desktop_resource_dirs() {
        assert_eq!(
            resolve_disk_root(PathBuf::from("/app/MTG Lab.app/assets")),
            PathBuf::from("/app/MTG Lab.app/assets")
        );
        assert_eq!(
            resolve_disk_root(PathBuf::from("/app/MTG Lab.app/Contents/Resources")),
            PathBuf::from("/app/MTG Lab.app/Contents/Resources/assets")
        );
    }
}
