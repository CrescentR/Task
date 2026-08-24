use chrono::Local;
use rusqlite::{Connection, DatabaseName, Result};
use std::{fs, path::Path, time::Duration};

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
    use super::{auto_backup, open};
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
}
