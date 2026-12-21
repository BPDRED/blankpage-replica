//! Desktop shell for Page. It bundles the built web app (so it opens and works
//! with no internet), and adds a native menu, multiple windows, a tray icon,
//! a global quick-capture shortcut and "start at login".

use std::sync::atomic::{AtomicUsize, Ordering};

use tauri::{
    menu::{CheckMenuItemBuilder, Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder},
    tray::TrayIconBuilder,
    AppHandle, Emitter, EventTarget, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

static WINDOW_COUNT: AtomicUsize = AtomicUsize::new(1);

/// The window that should receive a menu command: the focused one, else the main one.
fn target_window<R: Runtime>(app: &AppHandle<R>) -> Option<WebviewWindow<R>> {
    app.webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false))
        .or_else(|| app.get_webview_window("main"))
        .or_else(|| app.webview_windows().into_values().next())
}

fn send_to_window<R: Runtime>(app: &AppHandle<R>, event: &str, payload: &str) {
    if let Some(w) = target_window(app) {
        let _ = app.emit_to(EventTarget::webview_window(w.label()), event, payload.to_string());
    }
}

fn show_window<R: Runtime>(w: &WebviewWindow<R>) {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
}

fn new_window<R: Runtime>(app: &AppHandle<R>) {
    let n = WINDOW_COUNT.fetch_add(1, Ordering::SeqCst);
    let _ = WebviewWindowBuilder::new(app, format!("window{n}"), WebviewUrl::App("index.html".into()))
        .title("Page")
        .inner_size(1000.0, 760.0)
        .min_inner_size(380.0, 400.0)
        .disable_drag_drop_handler()
        .build();
}

/// Open a fresh page from anywhere (like blank.page's quick capture).
fn quick_capture<R: Runtime>(app: &AppHandle<R>) {
    let w = app
        .get_webview_window("main")
        .or_else(|| app.webview_windows().into_values().next());
    match w {
        Some(w) => {
            show_window(&w);
            let _ = app.emit_to(EventTarget::webview_window(w.label()), "quick-capture", ());
        }
        None => new_window(app),
    }
}

fn build_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let item = |id: &str, label: &str, accel: Option<&str>| {
        let mut b = MenuItemBuilder::with_id(id, label);
        if let Some(a) = accel {
            b = b.accelerator(a);
        }
        b.build(app)
    };

    let app_menu = SubmenuBuilder::new(app, "Page")
        .about(None)
        .separator()
        .item(&item("cmd:settings", "Settings…", Some("CmdOrCtrl+Shift+,"))?)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let file = SubmenuBuilder::new(app, "File")
        .item(&item("cmd:newPage", "New Page", Some("CmdOrCtrl+Shift+O"))?)
        .item(&item("win:new", "New Window", Some("CmdOrCtrl+Shift+N"))?)
        .item(&item("cmd:newFolder", "New Folder", None)?)
        .separator()
        .item(&item("cmd:search", "Find…", Some("CmdOrCtrl+K"))?)
        .item(&item("cmd:history", "Version History", Some("CmdOrCtrl+Shift+H"))?)
        .item(&item("cmd:share", "Share…", Some("CmdOrCtrl+Shift+S"))?)
        .separator()
        .close_window()
        .build()?;

    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&item("cmd:dictate", "Start Dictation", Some("CmdOrCtrl+D"))?)
        .build()?;

    let format = SubmenuBuilder::new(app, "Format")
        .item(&item("fmt:bold", "Bold", None)?)
        .item(&item("fmt:italic", "Italic", None)?)
        .item(&item("fmt:underline", "Underline", None)?)
        .item(&item("fmt:strike", "Strikethrough", None)?)
        .item(&item("fmt:code", "Code", None)?)
        .separator()
        .item(&item("fmt:h1", "Heading 1", None)?)
        .item(&item("fmt:h2", "Heading 2", None)?)
        .item(&item("fmt:h3", "Heading 3", None)?)
        .separator()
        .item(&item("fmt:bullet", "Bulleted List", None)?)
        .item(&item("fmt:numbered", "Numbered List", None)?)
        .item(&item("fmt:checklist", "Checklist", None)?)
        .item(&item("fmt:quote", "Quote", None)?)
        .item(&item("fmt:divider", "Divider", None)?)
        .item(&item("fmt:link", "Link…", None)?)
        .build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&item("cmd:sidebar", "Show Pages", Some("CmdOrCtrl+S"))?)
        .item(&item("cmd:preview", "Preview", Some("CmdOrCtrl+P"))?)
        .item(&item("cmd:markdownMode", "Markdown Mode", Some("CmdOrCtrl+Shift+M"))?)
        .item(&item("cmd:focus", "Focus Mode", Some("CmdOrCtrl+."))?)
        .item(&item("cmd:counter", "Word Counter", Some("CmdOrCtrl+Shift+Y"))?)
        .item(&item("cmd:toolbar", "Formatting Toolbar", Some("CmdOrCtrl+Shift+L"))?)
        .item(&item("cmd:toggleTheme", "Toggle Theme", Some("CmdOrCtrl+Shift+E"))?)
        .separator()
        .fullscreen()
        .build()?;

    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .item(&item("cmd:shortcuts", "Keyboard Shortcuts", Some("CmdOrCtrl+Shift+K"))?)
        .build()?;

    let mut menu = MenuBuilder::new(app);
    if cfg!(target_os = "macos") {
        menu = menu.item(&app_menu);
    }
    menu.items(&[&file, &edit, &format, &view, &window]).build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(desktop)]
    {
        builder = builder
            // A second launch focuses the running app instead.
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                if let Some(w) = app.get_webview_window("main") {
                    show_window(&w);
                }
            }))
            .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, None))
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, _shortcut, event| {
                        if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                            quick_capture(app);
                        }
                    })
                    .build(),
            );
    }

    builder
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .menu(|app| build_menu(app))
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            match id {
                "win:new" => new_window(app),
                _ if id.starts_with("cmd:") || id.starts_with("fmt:") => send_to_window(app, "menu", id),
                _ => {}
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();

            // Global quick capture: Option+Cmd+N on Mac, Ctrl+Alt+N on Windows.
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                if let Err(e) = handle.global_shortcut().register("CmdOrCtrl+Alt+N") {
                    eprintln!("quick capture shortcut not available: {e}");
                }
            }

            // Tray / menu bar icon.
            #[cfg(desktop)]
            {
                use tauri_plugin_autostart::ManagerExt;
                let at_login = handle.autolaunch().is_enabled().unwrap_or(false);
                let tray_menu = MenuBuilder::new(app)
                    .item(&MenuItemBuilder::with_id("tray:new", "New Page").build(app)?)
                    .item(&MenuItemBuilder::with_id("tray:show", "Show Page").build(app)?)
                    .separator()
                    .item(&CheckMenuItemBuilder::with_id("tray:login", "Start at Login").checked(at_login).build(app)?)
                    .separator()
                    .item(&MenuItemBuilder::with_id("tray:quit", "Quit").build(app)?)
                    .build()?;
                let mut tray = TrayIconBuilder::with_id("main")
                    .tooltip("Page")
                    .menu(&tray_menu)
                    .show_menu_on_left_click(true)
                    .on_menu_event(|app, event| match event.id().as_ref() {
                        "tray:new" => quick_capture(app),
                        "tray:show" => {
                            if let Some(w) = app.get_webview_window("main") {
                                show_window(&w);
                            } else {
                                new_window(app);
                            }
                        }
                        "tray:login" => {
                            let al = app.autolaunch();
                            let _ = if al.is_enabled().unwrap_or(false) { al.disable() } else { al.enable() };
                        }
                        "tray:quit" => app.exit(0),
                        _ => {}
                    });
                if let Some(icon) = app.default_window_icon() {
                    tray = tray.icon(icon.clone());
                }
                tray.build(app)?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Page");
}
