mod commands;
mod database;
mod models;

use rusqlite::Connection;
use serde::Serialize;
use std::{path::PathBuf, sync::Mutex, time::Duration};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager, PhysicalPosition, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub struct Db(pub Mutex<Connection>);
pub struct DataLocation(pub Mutex<PathBuf>, pub PathBuf);

#[derive(Debug, Clone, PartialEq, Serialize)]
struct DueReminder {
    id: String,
    title: String,
    due_date: String,
    due_time: String,
}

fn show(app: &tauri::AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn due_reminders(conn: &Connection) -> rusqlite::Result<Vec<DueReminder>> {
    let mut stmt = conn.prepare(
        "SELECT id,title,due_date,due_time
         FROM tasks
         WHERE deleted_at IS NULL
           AND status='pending'
           AND due_date IS NOT NULL
           AND due_time IS NOT NULL
           AND reminder_minutes IS NOT NULL
           AND notified_at IS NULL
           AND datetime(due_date||' '||due_time)
               <= datetime('now','localtime','+'||reminder_minutes||' minutes')
         ORDER BY datetime(due_date||' '||due_time) ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(DueReminder {
            id: row.get(0)?,
            title: row.get(1)?,
            due_date: row.get(2)?,
            due_time: row.get(3)?,
        })
    })?;
    rows.collect()
}

fn place_reminder_window(window: &tauri::WebviewWindow) {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    let (Some(monitor), Ok(window_size)) = (monitor, window.outer_size()) else {
        return;
    };
    let monitor_position = monitor.position();
    let monitor_size = monitor.size();
    let side_margin = (18.0 * monitor.scale_factor()).round() as i32;
    // Keep the popup above the Windows taskbar instead of at the absolute screen edge.
    let bottom_margin = (64.0 * monitor.scale_factor()).round() as i32;
    let x = monitor_position.x
        + i32::try_from(monitor_size.width.saturating_sub(window_size.width)).unwrap_or(0)
        - side_margin;
    let y = monitor_position.y
        + i32::try_from(monitor_size.height.saturating_sub(window_size.height)).unwrap_or(0)
        - bottom_margin;
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

fn reminder_worker(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        // Let the hidden reminder webview finish registering its event listener first.
        std::thread::sleep(Duration::from_secs(2));
        loop {
            let due = {
                let db = app.state::<Db>();
                db.0.lock()
                    .ok()
                    .and_then(|conn| due_reminders(&conn).ok())
                    .unwrap_or_default()
            };
            if !due.is_empty() {
                if let Some(window) = app.get_webview_window("reminder") {
                    place_reminder_window(&window);
                    let _ = window.show();
                    let _ = app.emit_to("reminder", "reminders-due", &due);
                }
            }
            std::thread::sleep(Duration::from_secs(10));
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
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let legacy_dir = app.path().app_data_dir()?;
            let install_data_dir = std::env::current_exe()?
                .parent()
                .map(|path| path.join("TaskData"))
                .ok_or_else(|| std::io::Error::other("无法确定 Task 安装目录"))?;
            let install_has_data = database::has_location_config(&install_data_dir)
                || install_data_dir.join("task.db").is_file()
                || install_data_dir.join("backups").is_dir();
            let legacy_has_config = database::has_location_config(&legacy_dir);
            let legacy_has_database = legacy_dir.join("task.db").is_file();
            let install_is_writable = database::is_writable_directory(&install_data_dir);

            let (data_dir, config_dir, conn) = if legacy_has_config {
                let data_dir = database::configured_data_dir(&legacy_dir)
                    .map_err(|error| std::io::Error::other(error.to_string()))?;
                let conn = database::open(&data_dir.join("task.db"))?;
                (data_dir, legacy_dir, conn)
            } else if install_has_data {
                let data_dir = database::configured_data_dir(&install_data_dir)
                    .map_err(|error| std::io::Error::other(error.to_string()))?;
                let conn = database::open(&data_dir.join("task.db"))?;
                (data_dir, install_data_dir.clone(), conn)
            } else if legacy_has_database && install_is_writable {
                let old_conn = database::open(&legacy_dir.join("task.db"))?;
                match database::relocate(
                    &old_conn,
                    &legacy_dir,
                    &install_data_dir,
                    &install_data_dir,
                ) {
                    Ok((new_conn, data_dir)) => {
                        drop(old_conn);
                        database::cleanup_old_storage(&legacy_dir, &data_dir);
                        (data_dir, install_data_dir.clone(), new_conn)
                    }
                    Err(_) => (legacy_dir.clone(), legacy_dir, old_conn),
                }
            } else if legacy_has_database {
                let conn = database::open(&legacy_dir.join("task.db"))?;
                (legacy_dir.clone(), legacy_dir, conn)
            } else if install_is_writable {
                let conn = database::open(&install_data_dir.join("task.db"))?;
                (install_data_dir.clone(), install_data_dir.clone(), conn)
            } else {
                std::fs::create_dir_all(&legacy_dir)?;
                let conn = database::open(&legacy_dir.join("task.db"))?;
                (legacy_dir.clone(), legacy_dir, conn)
            };
            let _ = database::auto_backup(&conn, &data_dir);
            app.manage(Db(Mutex::new(conn)));
            app.manage(DataLocation(Mutex::new(data_dir), config_dir));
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
            reminder_worker(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::query_tasks,
            commands::create_task,
            commands::update_task,
            commands::reorder_tasks,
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
            commands::get_data_location,
            commands::move_data_location,
            commands::acknowledge_reminders,
            commands::export_tasks,
            commands::import_tasks
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Task");
}

#[cfg(test)]
mod reminder_tests {
    use super::*;

    fn reminder_connection() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE tasks (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                due_date TEXT,
                due_time TEXT,
                reminder_minutes INTEGER,
                notified_at TEXT,
                deleted_at TEXT
            );",
        )
        .unwrap();
        conn
    }

    #[test]
    fn due_reminders_only_returns_unacknowledged_due_tasks() {
        let conn = reminder_connection();
        conn.execute_batch(
            "INSERT INTO tasks(id,title,due_date,due_time,reminder_minutes)
             VALUES ('due','现在提醒',date('now','localtime'),strftime('%H:%M','now','localtime','+5 minutes'),10);
             INSERT INTO tasks(id,title,due_date,due_time,reminder_minutes)
             VALUES ('future','稍后提醒',date('now','localtime'),strftime('%H:%M','now','localtime','+30 minutes'),10);
             INSERT INTO tasks(id,title,due_date,due_time,reminder_minutes,notified_at)
             VALUES ('seen','已经提醒',date('now','localtime'),strftime('%H:%M','now','localtime'),0,datetime('now','localtime'));",
        )
        .unwrap();

        let reminders = due_reminders(&conn).unwrap();

        assert_eq!(reminders.len(), 1);
        assert_eq!(reminders[0].id, "due");
        assert_eq!(reminders[0].title, "现在提醒");
    }
}
