mod commands;
mod database;
mod models;

use rusqlite::Connection;
use std::{path::PathBuf, sync::Mutex, time::Duration};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::NotificationExt;

pub struct Db(pub Mutex<Connection>);

fn show(app: &tauri::AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn reminder_worker(app: tauri::AppHandle, path: PathBuf) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(30));
        let Ok(conn) = Connection::open(&path) else {
            continue;
        };
        let mut due: Vec<(String, String)> = vec![];
        if let Ok(mut stmt) = conn.prepare("SELECT id,title FROM tasks WHERE deleted_at IS NULL AND status='pending' AND due_date IS NOT NULL AND due_time IS NOT NULL AND reminder_minutes IS NOT NULL AND notified_at IS NULL AND datetime(due_date||' '||due_time, '-'||reminder_minutes||' minutes')<=datetime('now','localtime')") {
            if let Ok(rows) = stmt.query_map([], |r| Ok((r.get(0)?,r.get(1)?))) { due = rows.filter_map(Result::ok).collect(); }
        }
        for (id, title) in due {
            let _ = app
                .notification()
                .builder()
                .title("Task")
                .body(&title)
                .show();
            let _ = conn.execute(
                "UPDATE tasks SET notified_at=datetime('now','localtime') WHERE id=?",
                [id],
            );
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show(app, "main")
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state == ShortcutState::Pressed
                        && shortcut.matches(
                            tauri_plugin_global_shortcut::Modifiers::CONTROL
                                | tauri_plugin_global_shortcut::Modifiers::ALT,
                            tauri_plugin_global_shortcut::Code::KeyT,
                        )
                    {
                        show(app, "quick");
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let db_path = data_dir.join("task.db");
            let conn = database::open(&db_path)?;
            let _ = database::auto_backup(&conn, &data_dir);
            app.manage(Db(Mutex::new(conn)));
            let open = MenuItem::with_id(app, "open", "打开 Task", true, None::<&str>)?;
            let quick = MenuItem::with_id(app, "quick", "快速添加", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quick, &quit])?;
            let mut tray = TrayIconBuilder::with_id("task-tray")
                .menu(&menu)
                .tooltip("Task")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show(app, "main"),
                    "quick" => show(app, "quick"),
                    "quit" => app.exit(0),
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            if let Some(window) = app.get_webview_window("main") {
                let w = window.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = w.hide();
                    }
                });
            }
            app.global_shortcut().register("Ctrl+Alt+T")?;
            reminder_worker(app.handle().clone(), db_path);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::query_tasks,
            commands::create_task,
            commands::update_task,
            commands::toggle_task,
            commands::delete_task,
            commands::restore_task,
            commands::purge_task,
            commands::get_lists,
            commands::create_list,
            commands::delete_list,
            commands::get_tags,
            commands::create_tag,
            commands::get_overview,
            commands::get_setting,
            commands::set_setting,
            commands::export_tasks
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Task");
}
