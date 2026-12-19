#[cfg(all(not(feature = "external"), not(target_os = "android")))]
mod bridge;
mod resources;
use tauri::Manager;

#[tauri::command]
async fn camera_edge(window: tauri::WebviewWindow) -> Option<&'static str> {
    #[cfg(target_os = "ios")]
    {
        use objc2::{msg_send, runtime::AnyObject};
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        if window
            .with_webview(move |platform| {
                let edge = unsafe {
                    let view = platform.inner().cast::<AnyObject>();
                    let ui_window: *mut AnyObject = if view.is_null() {
                        std::ptr::null_mut()
                    } else {
                        msg_send![view, window]
                    };
                    let scene: *mut AnyObject = if ui_window.is_null() {
                        std::ptr::null_mut()
                    } else {
                        msg_send![ui_window, windowScene]
                    };
                    if scene.is_null() {
                        None
                    } else {
                        let orientation: isize = msg_send![scene, interfaceOrientation];
                        match orientation {
                            3 => Some("left"),
                            4 => Some("right"),
                            _ => None,
                        }
                    }
                };
                let _ = tx.send(edge);
            })
            .is_ok()
        {
            return rx.recv().ok().flatten();
        }
        None
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = window;
        None
    }
}

#[tauri::command]
fn haptic_impact(window: tauri::WebviewWindow, style: String) {
    #[cfg(target_os = "ios")]
    {
        use objc2::{
            msg_send,
            runtime::{AnyClass, AnyObject},
        };
        let _ = window.with_webview(move |_platform| unsafe {
            if style == "selection" {
                if let Some(cls) = AnyClass::get(c"UISelectionFeedbackGenerator") {
                    let alloc: *mut AnyObject = msg_send![cls, alloc];
                    let feedback: *mut AnyObject = msg_send![alloc, init];
                    if !feedback.is_null() {
                        let _: () = msg_send![feedback, prepare];
                        let _: () = msg_send![feedback, selectionChanged];
                        let _: () = msg_send![feedback, release];
                    }
                }
            } else if let Some(cls) = AnyClass::get(c"UIImpactFeedbackGenerator") {
                let impact_style: isize = match style.as_str() {
                    "medium" => 1,
                    "heavy" => 2,
                    _ => 0,
                };
                let alloc: *mut AnyObject = msg_send![cls, alloc];
                let feedback: *mut AnyObject = msg_send![alloc, initWithStyle: impact_style];
                if !feedback.is_null() {
                    let _: () = msg_send![feedback, prepare];
                    let _: () = msg_send![feedback, impactOccurred];
                    let _: () = msg_send![feedback, release];
                }
            }
        });
    }
    #[cfg(not(target_os = "ios"))]
    {
        let _ = (window, style);
    }
}

#[cfg(all(not(feature = "external"), not(target_os = "android")))]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let paths = context
        .assets()
        .iter()
        .map(|(path, _)| path.into_owned())
        .collect();
    tauri::Builder::default()
        .manage(bridge::LabBridge::default())
        .invoke_handler(tauri::generate_handler![
            bridge::lab_request,
            bridge::lab_cancel,
            camera_edge,
            haptic_impact
        ])
        .setup(move |app| {
            let disk_root = app
                .path()
                .resource_dir()
                .ok()
                .map(resources::resolve_disk_root);
            tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
                .on_web_resource_request(resources::resource_handler(paths, disk_root))
                .build()?;
            Ok(())
        })
        .run(context)
        .expect("MTG Lab could not start");
}

/// External and Android builds: native kernel only. The Forge bridge is compiled out,
/// so there is no adapter, no remote origin and no network command for the web client to call.
#[cfg(any(feature = "external", target_os = "android"))]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let paths = context
        .assets()
        .iter()
        .map(|(path, _)| path.into_owned())
        .collect();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![camera_edge, haptic_impact])
        .setup(move |app| {
            let disk_root = app
                .path()
                .resource_dir()
                .ok()
                .map(resources::resolve_disk_root);
            tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
                .on_web_resource_request(resources::resource_handler(paths, disk_root))
                .build()?;
            Ok(())
        })
        .run(context)
        .expect("MTG Lab could not start");
}
