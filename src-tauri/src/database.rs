use chrono::Local;
use rusqlite::{Connection, DatabaseName, Result};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, OpenOptions},
    path::{Path, PathBuf},
    time::Duration,
};
use uuid::Uuid;

const LOCATION_FILE: &str = "data-location.json";

#[derive(Serialize, Deserialize)]
struct StorageConfig {
    data_dir: PathBuf,
}

pub fn has_location_config(config_dir: &Path) -> bool {
    config_dir.join(LOCATION_FILE).is_file()
}

pub fn is_writable_directory(dir: &Path) -> bool {
    let existed = dir.exists();
    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(format!(".task-write-test-{}", Uuid::new_v4()));
    let writable = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
        .is_ok();
    let _ = fs::remove_file(probe);
    if !existed {
        let _ = fs::remove_dir(dir);
    }
    writable
}

pub fn configured_data_dir(
    config_dir: &Path,
) -> std::result::Result<PathBuf, Box<dyn std::error::Error>> {
    let config_path = config_dir.join(LOCATION_FILE);
    if !config_path.exists() {
        return Ok(config_dir.to_path_buf());
    }
    let config: StorageConfig = serde_json::from_slice(&fs::read(config_path)?)?;
    if !config.data_dir.is_absolute() {
        return Err("数据目录配置必须使用绝对路径".into());
    }
    Ok(config.data_dir)
}

pub fn persist_data_dir(
    config_dir: &Path,
    data_dir: &Path,
) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let config = StorageConfig {
        data_dir: data_dir.to_path_buf(),
    };
    fs::write(
        config_dir.join(LOCATION_FILE),
        serde_json::to_vec_pretty(&config)?,
    )?;
    Ok(())
}

fn remove_database_files(dir: &Path) {
    for name in ["task.db", "task.db-wal", "task.db-shm"] {
        let _ = fs::remove_file(dir.join(name));
    }
}

fn remove_created_storage(dir: &Path) {
    remove_database_files(dir);
    let _ = fs::remove_dir_all(dir.join("backups"));
}

fn copy_backup_history(
    current_dir: &Path,
    target_dir: &Path,
) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let source = current_dir.join("backups");
    if !source.is_dir() {
        return Ok(());
    }
    let target = target_dir.join("backups");
    fs::create_dir_all(&target)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        if entry.path().extension().and_then(|value| value.to_str()) == Some("db") {
            fs::copy(entry.path(), target.join(entry.file_name()))?;
        }
    }
    Ok(())
}

pub fn relocate(
    conn: &Connection,
    current_dir: &Path,
    target_dir: &Path,
    config_dir: &Path,
) -> std::result::Result<(Connection, PathBuf), Box<dyn std::error::Error>> {
    if !target_dir.is_absolute() {
        return Err("请选择完整的数据文件夹路径".into());
    }
    fs::create_dir_all(target_dir)?;
    let target_dir = target_dir.canonicalize()?;
    let target_db = target_dir.join("task.db");
    if target_db.exists() || target_dir.join("backups").exists() {
        return Err("所选文件夹中已经存在 Task 数据或备份，请选择其他文件夹".into());
    }

    let temp_db = target_dir.join(format!(".task-migration-{}.db", Uuid::new_v4()));
    if let Err(error) = conn.backup(DatabaseName::Main, &temp_db, None) {
        let _ = fs::remove_file(&temp_db);
        return Err(error.into());
    }
    if let Err(error) = fs::rename(&temp_db, &target_db) {
        let _ = fs::remove_file(&temp_db);
        return Err(error.into());
    }

    let new_conn = match open(&target_db) {
        Ok(connection) => connection,
        Err(error) => {
            remove_created_storage(&target_dir);
            return Err(error.into());
        }
    };
    if let Err(error) = copy_backup_history(current_dir, &target_dir) {
        drop(new_conn);
        remove_created_storage(&target_dir);
        return Err(error);
    }
    if let Err(error) = auto_backup(&new_conn, &target_dir) {
        drop(new_conn);
        remove_created_storage(&target_dir);
        return Err(error);
    }
    if let Err(error) = persist_data_dir(config_dir, &target_dir) {
        drop(new_conn);
        remove_created_storage(&target_dir);
        return Err(error);
    }
    Ok((new_conn, target_dir))
}

pub fn cleanup_old_storage(old_dir: &Path, new_dir: &Path) {
    if old_dir == new_dir {
        return;
    }
    remove_database_files(old_dir);
    let backups = old_dir.join("backups");
    if backups.is_dir() {
        let _ = fs::remove_dir_all(backups);
    }
}

fn install_has_legacy_data(install_dir: &Path) -> bool {
    has_location_config(install_dir)
        || install_dir.join("task.db").is_file()
        || install_dir.join("backups").is_dir()
}

fn is_same_or_under(child: &Path, parent: &Path) -> bool {
    match (child.canonicalize(), parent.canonicalize()) {
        (Ok(child), Ok(parent)) => child == parent || child.starts_with(&parent),
        _ => child.starts_with(parent),
    }
}

fn recover_from_install_dir(
    install_dir: &Path,
    app_data_dir: &Path,
    config_dir: &Path,
) -> std::result::Result<(PathBuf, Connection), Box<dyn std::error::Error>> {
    if has_location_config(install_dir) {
        let legacy_data_dir = configured_data_dir(install_dir)?;
        if legacy_data_dir.join("task.db").is_file() {
            if is_same_or_under(&legacy_data_dir, install_dir) {
                let old_conn = open(&legacy_data_dir.join("task.db"))?;
                let result = relocate(&old_conn, &legacy_data_dir, app_data_dir, config_dir);
                drop(old_conn);
                let (conn, data_dir) = result?;
                cleanup_old_storage(&legacy_data_dir, &data_dir);
                return Ok((data_dir, conn));
            }
            persist_data_dir(config_dir, &legacy_data_dir)?;
            let conn = open(&legacy_data_dir.join("task.db"))?;
            return Ok((legacy_data_dir, conn));
        }
    }

    if install_dir.join("task.db").is_file() {
        let old_conn = open(&install_dir.join("task.db"))?;
        let result = relocate(&old_conn, install_dir, app_data_dir, config_dir);
        drop(old_conn);
        let (conn, data_dir) = result?;
        cleanup_old_storage(install_dir, &data_dir);
        return Ok((data_dir, conn));
    }

    Err("install directory has no recoverable database".into())
}

/// Resolve database location on startup. Config is always stored in `app_data_dir`
/// so it survives application updates; legacy install-directory data is migrated once.
pub fn resolve_storage(
    app_data_dir: &Path,
    install_data_dir: Option<&Path>,
) -> std::result::Result<(PathBuf, PathBuf, Connection), Box<dyn std::error::Error>> {
    fs::create_dir_all(app_data_dir)?;
    let config_dir = app_data_dir.to_path_buf();

    if has_location_config(&config_dir) {
        let data_dir = configured_data_dir(&config_dir)?;
        let conn = open(&data_dir.join("task.db"))?;
        return Ok((data_dir, config_dir, conn));
    }

    if let Some(install_dir) = install_data_dir {
        if install_has_legacy_data(install_dir) {
            match recover_from_install_dir(install_dir, app_data_dir, &config_dir) {
                Ok((data_dir, conn)) => return Ok((data_dir, config_dir, conn)),
                Err(error) => eprintln!("Failed to recover install data: {error}"),
            }
        }
    }

    if app_data_dir.join("task.db").is_file() {
        let conn = open(&app_data_dir.join("task.db"))?;
        return Ok((app_data_dir.to_path_buf(), config_dir, conn));
    }

    let conn = open(&app_data_dir.join("task.db"))?;
    Ok((app_data_dir.to_path_buf(), config_dir, conn))
}

pub fn open(path: &Path) -> Result<Connection> {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;",
    )?;
    migrate(&conn)?;
    conn.execute(
        "DELETE FROM tasks WHERE deleted_at IS NOT NULL AND datetime(deleted_at) < datetime('now','localtime','-30 days')",
        [],
    )?;
    Ok(conn)
}

pub fn auto_backup(
    conn: &Connection,
    app_dir: &Path,
) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let dir = app_dir.join("backups");
    fs::create_dir_all(&dir)?;
    let mut backups: Vec<_> = fs::read_dir(&dir)?
        .filter_map(std::result::Result::ok)
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("db"))
        .collect();
    backups.sort_by_key(|e| e.metadata().and_then(|m| m.modified()).ok());
    if backups
        .last()
        .and_then(|e| e.metadata().ok())
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age < Duration::from_secs(86_400))
    {
        return Ok(());
    }
    let target = dir.join(format!(
        "task-{}.db",
        Local::now().format("%Y-%m-%d-%H%M%S")
    ));
    conn.backup(DatabaseName::Main, &target, None)?;
    let newest = fs::read_dir(&dir)?
        .filter_map(std::result::Result::ok)
        .find(|e| e.path() == target)
        .ok_or("backup file missing")?;
    backups.push(newest);
    backups.sort_by_key(|e| e.metadata().and_then(|m| m.modified()).ok());
    let remove_count = backups.len().saturating_sub(7);
    for old in backups.into_iter().take(remove_count) {
        let _ = fs::remove_file(old.path());
    }
    Ok(())
}

fn migrate(conn: &Connection) -> Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version < 1 {
        conn.execute_batch(r#"
            BEGIN;
            CREATE TABLE IF NOT EXISTS task_lists (
                id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, icon TEXT NOT NULL DEFAULT 'list', sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );
            CREATE TABLE IF NOT EXISTS tags (
                id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
                priority INTEGER NOT NULL DEFAULT 4, list_id TEXT REFERENCES task_lists(id) ON DELETE SET NULL,
                start_date TEXT, due_date TEXT, due_time TEXT, reminder_minutes INTEGER, notified_at TEXT,
                is_pinned INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, recurrence TEXT,
                completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
            );
            CREATE TABLE IF NOT EXISTS task_tags (
                task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY(task_id, tag_id)
            );
            CREATE TABLE IF NOT EXISTS subtasks (
                id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                title TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS idx_tasks_status_due ON tasks(status, due_date, deleted_at);
            CREATE INDEX IF NOT EXISTS idx_tasks_list ON tasks(list_id, status, deleted_at);
            CREATE INDEX IF NOT EXISTS idx_tasks_updated ON tasks(updated_at DESC);
            PRAGMA user_version=1;
            COMMIT;
        "#)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        auto_backup, cleanup_old_storage, configured_data_dir, is_writable_directory, open,
        relocate, resolve_storage,
    };
    use std::fs;
    use uuid::Uuid;

    #[test]
    fn migration_and_daily_backup_are_idempotent() {
        let root = std::env::temp_dir().join(format!("task-test-{}", Uuid::new_v4()));
        let db_path = root.join("task.db");
        let conn = open(&db_path).expect("database should open");
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 1);
        auto_backup(&conn, &root).expect("first backup should succeed");
        auto_backup(&conn, &root).expect("same-day backup should be skipped safely");
        let count = fs::read_dir(root.join("backups")).unwrap().count();
        assert_eq!(count, 1);
        drop(conn);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn database_can_be_relocated_and_reopened_from_persisted_location() {
        let root = std::env::temp_dir().join(format!("task-location-test-{}", Uuid::new_v4()));
        let config_dir = root.join("config");
        let old_dir = root.join("old");
        let new_dir = root.join("new");
        fs::create_dir_all(&config_dir).unwrap();
        let old_db = old_dir.join("task.db");
        let conn = open(&old_db).unwrap();
        conn.execute("INSERT INTO settings(key,value) VALUES('test','kept')", [])
            .unwrap();

        auto_backup(&conn, &old_dir).unwrap();
        let (new_conn, actual_dir) = relocate(&conn, &old_dir, &new_dir, &config_dir).unwrap();
        let value: String = new_conn
            .query_row("SELECT value FROM settings WHERE key='test'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(value, "kept");
        assert_eq!(configured_data_dir(&config_dir).unwrap(), actual_dir);
        assert_eq!(fs::read_dir(actual_dir.join("backups")).unwrap().count(), 1);

        drop(conn);
        drop(new_conn);
        let reopened_dir = configured_data_dir(&config_dir).unwrap();
        let reopened = open(&reopened_dir.join("task.db")).unwrap();
        let reopened_value: String = reopened
            .query_row("SELECT value FROM settings WHERE key='test'", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(reopened_value, "kept");
        drop(reopened);
        cleanup_old_storage(&old_dir, &actual_dir);
        assert!(!old_db.exists());
        assert!(!old_dir.join("backups").exists());
        assert!(actual_dir.join("task.db").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn resolve_storage_migrates_legacy_install_data_to_app_data() {
        let root = std::env::temp_dir().join(format!("task-resolve-test-{}", Uuid::new_v4()));
        let app_data_dir = root.join("app-data");
        let install_dir = root.join("install").join("TaskData");
        fs::create_dir_all(&install_dir).unwrap();
        let conn = open(&install_dir.join("task.db")).unwrap();
        conn.execute(
            "INSERT INTO task_lists(id,name,icon,sort_order) VALUES('list-1','工作','list',0)",
            [],
        )
        .unwrap();
        drop(conn);

        let (_, config_dir, reopened) =
            resolve_storage(&app_data_dir, Some(&install_dir)).expect("storage should resolve");
        let name: String = reopened
            .query_row(
                "SELECT name FROM task_lists WHERE id='list-1'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(name, "工作");
        assert_eq!(config_dir, app_data_dir);
        assert!(app_data_dir.join("task.db").is_file());
        assert!(!install_dir.join("task.db").exists());
        drop(reopened);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn writable_directory_probe_leaves_no_files_behind() {
        let root = std::env::temp_dir().join(format!("task-write-test-{}", Uuid::new_v4()));
        assert!(is_writable_directory(&root));
        assert!(!root.exists());
    }
}
