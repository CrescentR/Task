use crate::models::{Overview, QueryInput, Subtask, Tag, Task, TaskInput, TaskList};
use crate::Db;
use chrono::{Datelike, Duration, Local, NaiveDate};
use rusqlite::{params, params_from_iter, types::Value, Connection, OptionalExtension, Row};
use tauri::State;
use uuid::Uuid;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}
fn new_uuid() -> String {
    Uuid::new_v4().to_string()
}
fn now() -> String {
    Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

fn map_task(row: &Row<'_>) -> rusqlite::Result<Task> {
    Ok(Task {
        id: row.get(0)?,
        title: row.get(1)?,
        description: row.get(2)?,
        status: row.get(3)?,
        priority: row.get(4)?,
        list_id: row.get(5)?,
        list_name: row.get(6)?,
        due_date: row.get(7)?,
        due_time: row.get(8)?,
        reminder_minutes: row.get(9)?,
        recurrence: row.get(10)?,
        is_pinned: row.get::<_, i64>(11)? != 0,
        completed_at: row.get(12)?,
        created_at: row.get(13)?,
        updated_at: row.get(14)?,
        deleted_at: row.get(15)?,
        tags: vec![],
        subtasks: vec![],
    })
}

const SELECT: &str = "SELECT t.id,t.title,t.description,t.status,t.priority,t.list_id,l.name,t.due_date,t.due_time,t.reminder_minutes,t.recurrence,t.is_pinned,t.completed_at,t.created_at,t.updated_at,t.deleted_at FROM tasks t LEFT JOIN task_lists l ON l.id=t.list_id";

fn hydrate(conn: &Connection, task: &mut Task) -> rusqlite::Result<()> {
    let mut tag_stmt = conn.prepare("SELECT g.id,g.name FROM tags g JOIN task_tags x ON x.tag_id=g.id WHERE x.task_id=? ORDER BY g.name")?;
    task.tags = tag_stmt
        .query_map([&task.id], |r| {
            Ok(Tag {
                id: r.get(0)?,
                name: r.get(1)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    let mut sub_stmt = conn.prepare("SELECT id,task_id,title,completed,sort_order FROM subtasks WHERE task_id=? ORDER BY sort_order")?;
    task.subtasks = sub_stmt
        .query_map([&task.id], |r| {
            Ok(Subtask {
                id: r.get(0)?,
                task_id: r.get(1)?,
                title: r.get(2)?,
                completed: r.get::<_, i64>(3)? != 0,
                sort_order: r.get(4)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(())
}

fn fetch_one(conn: &Connection, task_id: &str) -> rusqlite::Result<Task> {
    let mut task = conn.query_row(&format!("{SELECT} WHERE t.id=?"), [task_id], map_task)?;
    hydrate(conn, &mut task)?;
    Ok(task)
}

fn query_inner(conn: &Connection, input: &QueryInput) -> rusqlite::Result<Vec<Task>> {
    let mut values: Vec<Value> = vec![];
    let condition = match input.view.as_str() {
        "trash" => "t.deleted_at IS NOT NULL".to_string(),
        "completed" => "t.deleted_at IS NULL AND t.status='completed'".to_string(),
        "today" => "t.deleted_at IS NULL AND t.status='pending' AND t.due_date IS NOT NULL AND t.due_date<=date('now','localtime')".to_string(),
        "inbox" => "t.deleted_at IS NULL AND t.status='pending' AND t.list_id IS NULL".to_string(),
        "upcoming" => "t.deleted_at IS NULL AND t.status='pending' AND t.due_date>date('now','localtime') AND t.due_date<=date('now','localtime','+30 day')".to_string(),
        "search" => "t.deleted_at IS NULL".to_string(),
        "export" => "t.deleted_at IS NULL".to_string(),
        v if v.starts_with("list:") => { values.push(Value::Text(v[5..].to_string())); "t.deleted_at IS NULL AND t.status='pending' AND t.list_id=?".to_string() },
        v if v.starts_with("tag:") => { values.push(Value::Text(v[4..].to_string())); "t.deleted_at IS NULL AND t.status='pending' AND EXISTS(SELECT 1 FROM task_tags tt WHERE tt.task_id=t.id AND tt.tag_id=?)".to_string() },
        _ => "t.deleted_at IS NULL AND t.status='pending'".to_string(),
    };
    let mut sql = format!("{SELECT} WHERE {condition}");
    if !input.search.trim().is_empty() {
        sql.push_str(" AND (lower(t.title) LIKE ? OR lower(t.description) LIKE ? OR lower(COALESCE(l.name,'')) LIKE ? OR EXISTS(SELECT 1 FROM task_tags tx JOIN tags tg ON tg.id=tx.tag_id WHERE tx.task_id=t.id AND lower(tg.name) LIKE ?))");
        let q = Value::Text(format!("%{}%", input.search.to_lowercase()));
        values.extend([q.clone(), q.clone(), q.clone(), q]);
    }
    sql.push_str(" ORDER BY t.is_pinned DESC, CASE WHEN t.status='pending' AND t.due_date<date('now','localtime') THEN 0 ELSE 1 END, CASE WHEN t.due_time IS NULL THEN 1 ELSE 0 END, t.due_date, t.due_time, t.priority, t.created_at DESC LIMIT ? OFFSET ?");
    values.push(Value::Integer(if input.view == "export" {
        input.limit.clamp(1, 100_000)
    } else {
        input.limit.clamp(1, 200)
    }));
    values.push(Value::Integer(input.offset.max(0)));
    let mut stmt = conn.prepare(&sql)?;
    let mut tasks: Vec<Task> = stmt
        .query_map(params_from_iter(values), map_task)?
        .collect::<Result<_, _>>()?;
    drop(stmt);
    for task in &mut tasks {
        hydrate(conn, task)?;
    }
    Ok(tasks)
}

#[tauri::command]
pub fn query_tasks(db: State<Db>, input: QueryInput) -> Result<Vec<Task>, String> {
    let conn = db.0.lock().map_err(err)?;
    query_inner(&conn, &input).map_err(err)
}

#[tauri::command]
pub fn create_task(db: State<Db>, input: TaskInput) -> Result<Task, String> {
    if input.title.trim().is_empty() {
        return Err("任务标题不能为空".into());
    }
    let mut conn = db.0.lock().map_err(err)?;
    let tx = conn.transaction().map_err(err)?;
    let task_id = new_uuid();
    let stamp = now();
    tx.execute("INSERT INTO tasks(id,title,description,priority,list_id,due_date,due_time,reminder_minutes,recurrence,is_pinned,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        params![task_id,input.title.trim(),input.description,input.priority.clamp(1,4),input.list_id,input.due_date,input.due_time,input.reminder_minutes,input.recurrence,input.is_pinned as i64,stamp,stamp]).map_err(err)?;
    write_relations(&tx, &task_id, &input).map_err(err)?;
    tx.commit().map_err(err)?;
    fetch_one(&conn, &task_id).map_err(err)
}

fn write_relations(conn: &Connection, task_id: &str, input: &TaskInput) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM task_tags WHERE task_id=?", [task_id])?;
    for tag in &input.tag_ids {
        conn.execute(
            "INSERT OR IGNORE INTO task_tags(task_id,tag_id) VALUES(?,?)",
            params![task_id, tag],
        )?;
    }
    conn.execute("DELETE FROM subtasks WHERE task_id=?", [task_id])?;
    for (index, sub) in input
        .subtasks
        .iter()
        .filter(|s| !s.title.trim().is_empty())
        .enumerate()
    {
        conn.execute(
            "INSERT INTO subtasks(id,task_id,title,completed,sort_order) VALUES(?,?,?,?,?)",
            params![
                if sub.id.is_empty() {
                    new_uuid()
                } else {
                    sub.id.clone()
                },
                task_id,
                sub.title.trim(),
                sub.completed as i64,
                index as i64
            ],
        )?;
    }
    Ok(())
}

#[tauri::command]
pub fn update_task(db: State<Db>, id: String, input: TaskInput) -> Result<Task, String> {
    if input.title.trim().is_empty() {
        return Err("任务标题不能为空".into());
    }
    let mut conn = db.0.lock().map_err(err)?;
    let tx = conn.transaction().map_err(err)?;
    tx.execute("UPDATE tasks SET title=?,description=?,priority=?,list_id=?,due_date=?,due_time=?,reminder_minutes=?,recurrence=?,is_pinned=?,notified_at=NULL,updated_at=? WHERE id=?",
        params![input.title.trim(),input.description,input.priority.clamp(1,4),input.list_id,input.due_date,input.due_time,input.reminder_minutes,input.recurrence,input.is_pinned as i64,now(),id]).map_err(err)?;
    write_relations(&tx, &id, &input).map_err(err)?;
    tx.commit().map_err(err)?;
    fetch_one(&conn, &id).map_err(err)
}

fn next_date(date: &str, recurrence: &str) -> Option<String> {
    let d = NaiveDate::parse_from_str(date, "%Y-%m-%d").ok()?;
    let n = match recurrence {
        "daily" => d + Duration::days(1),
        "weekdays" => {
            let mut x = d + Duration::days(1);
            while x.weekday().number_from_monday() > 5 {
                x += Duration::days(1);
            }
            x
        }
        "weekly" => d + Duration::days(7),
        "monthly" => add_months_clamped(d, 1)?,
        "yearly" => add_months_clamped(d, 12)?,
        _ => return None,
    };
    Some(n.format("%Y-%m-%d").to_string())
}

fn add_months_clamped(date: NaiveDate, months: u32) -> Option<NaiveDate> {
    let month_index = date.month0().checked_add(months)?;
    let year = date.year().checked_add((month_index / 12) as i32)?;
    let month = month_index % 12 + 1;
    let next_month = if month == 12 {
        NaiveDate::from_ymd_opt(year.checked_add(1)?, 1, 1)?
    } else {
        NaiveDate::from_ymd_opt(year, month + 1, 1)?
    };
    let last_day = next_month.pred_opt()?.day();
    NaiveDate::from_ymd_opt(year, month, date.day().min(last_day))
}

#[tauri::command]
pub fn toggle_task(db: State<Db>, id: String) -> Result<(), String> {
    let mut conn = db.0.lock().map_err(err)?;
    let tx = conn.transaction().map_err(err)?;
    let current: (String, Option<String>, Option<String>) = tx
        .query_row(
            "SELECT status,due_date,recurrence FROM tasks WHERE id=?",
            [&id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(err)?;
    if current.0 == "completed" {
        tx.execute(
            "UPDATE tasks SET status='pending',completed_at=NULL,updated_at=? WHERE id=?",
            params![now(), id],
        )
        .map_err(err)?;
    } else {
        tx.execute(
            "UPDATE tasks SET status='completed',completed_at=?,updated_at=? WHERE id=?",
            params![now(), now(), id],
        )
        .map_err(err)?;
        if let (Some(date), Some(rule)) = (current.1, current.2) {
            if let Some(next) = next_date(&date, &rule) {
                let new_id = new_uuid();
                tx.execute("INSERT INTO tasks(id,title,description,status,priority,list_id,due_date,due_time,reminder_minutes,is_pinned,recurrence,created_at,updated_at) SELECT ?,title,description,'pending',priority,list_id,?,due_time,reminder_minutes,is_pinned,recurrence,?,? FROM tasks WHERE id=?",params![new_id,next,now(),now(),id]).map_err(err)?;
                tx.execute("INSERT INTO task_tags(task_id,tag_id) SELECT ?,tag_id FROM task_tags WHERE task_id=?",params![new_id,id]).map_err(err)?;
                tx.execute("INSERT INTO subtasks(id,task_id,title,completed,sort_order) SELECT lower(hex(randomblob(16))),?,title,0,sort_order FROM subtasks WHERE task_id=?",params![new_id,id]).map_err(err)?;
            }
        }
    }
    tx.commit().map_err(err)
}

#[tauri::command]
pub fn delete_task(db: State<Db>, id: String) -> Result<(), String> {
    db.0.lock()
        .map_err(err)?
        .execute(
            "UPDATE tasks SET deleted_at=?,updated_at=? WHERE id=?",
            params![now(), now(), id],
        )
        .map(|_| ())
        .map_err(err)
}
#[tauri::command]
pub fn restore_task(db: State<Db>, id: String) -> Result<(), String> {
    db.0.lock()
        .map_err(err)?
        .execute(
            "UPDATE tasks SET deleted_at=NULL,updated_at=? WHERE id=?",
            params![now(), id],
        )
        .map(|_| ())
        .map_err(err)
}
#[tauri::command]
pub fn purge_task(db: State<Db>, id: String) -> Result<(), String> {
    db.0.lock()
        .map_err(err)?
        .execute("DELETE FROM tasks WHERE id=?", [id])
        .map(|_| ())
        .map_err(err)
}

#[tauri::command]
pub fn get_lists(db: State<Db>) -> Result<Vec<TaskList>, String> {
    let conn = db.0.lock().map_err(err)?;
    let mut s = conn
        .prepare("SELECT id,name,icon,sort_order FROM task_lists ORDER BY sort_order,name")
        .map_err(err)?;
    let rows = s
        .query_map([], |r| {
            Ok(TaskList {
                id: r.get(0)?,
                name: r.get(1)?,
                icon: r.get(2)?,
                sort_order: r.get(3)?,
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err);
    rows
}
#[tauri::command]
pub fn create_list(db: State<Db>, name: String) -> Result<TaskList, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("列表名称不能为空".into());
    }
    let conn = db.0.lock().map_err(err)?;
    let sort_order = conn
        .query_row(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM task_lists",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    let list = TaskList {
        id: new_uuid(),
        name: name.to_string(),
        icon: "list".into(),
        sort_order,
    };
    conn.execute(
        "INSERT INTO task_lists(id,name,icon,sort_order) VALUES(?,?,?,?)",
        params![list.id, list.name, list.icon, list.sort_order],
    )
    .map_err(err)?;
    Ok(list)
}
#[tauri::command]
pub fn delete_list(db: State<Db>, id: String) -> Result<(), String> {
    let mut c = db.0.lock().map_err(err)?;
    let tx = c.transaction().map_err(err)?;
    tx.execute("UPDATE tasks SET list_id=NULL WHERE list_id=?", [&id])
        .map_err(err)?;
    tx.execute("DELETE FROM task_lists WHERE id=?", [&id])
        .map_err(err)?;
    tx.commit().map_err(err)
}
#[tauri::command]
pub fn get_tags(db: State<Db>) -> Result<Vec<Tag>, String> {
    let conn = db.0.lock().map_err(err)?;
    let mut s = conn
        .prepare("SELECT id,name FROM tags ORDER BY name")
        .map_err(err)?;
    let rows = s
        .query_map([], |r| {
            Ok(Tag {
                id: r.get(0)?,
                name: r.get(1)?,
            })
        })
        .map_err(err)?
        .collect::<Result<_, _>>()
        .map_err(err);
    rows
}
#[tauri::command]
pub fn create_tag(db: State<Db>, name: String) -> Result<Tag, String> {
    let conn = db.0.lock().map_err(err)?;
    let name = name.trim();
    if name.is_empty() {
        return Err("标签名称不能为空".into());
    }
    if let Some(tag) = conn
        .query_row("SELECT id,name FROM tags WHERE name=?", [name], |r| {
            Ok(Tag {
                id: r.get(0)?,
                name: r.get(1)?,
            })
        })
        .optional()
        .map_err(err)?
    {
        return Ok(tag);
    }
    let tag = Tag {
        id: new_uuid(),
        name: name.to_string(),
    };
    conn.execute(
        "INSERT INTO tags(id,name) VALUES(?,?)",
        params![tag.id, tag.name],
    )
    .map_err(err)?;
    Ok(tag)
}

#[cfg(test)]
mod tests {
    use super::next_date;

    #[test]
    fn monthly_recurrence_clamps_to_end_of_month() {
        assert_eq!(
            next_date("2025-01-31", "monthly").as_deref(),
            Some("2025-02-28")
        );
        assert_eq!(
            next_date("2024-01-31", "monthly").as_deref(),
            Some("2024-02-29")
        );
    }

    #[test]
    fn yearly_recurrence_clamps_leap_day() {
        assert_eq!(
            next_date("2024-02-29", "yearly").as_deref(),
            Some("2025-02-28")
        );
    }

    #[test]
    fn weekday_recurrence_skips_weekend() {
        assert_eq!(
            next_date("2026-08-21", "weekdays").as_deref(),
            Some("2026-08-24")
        );
    }
}

#[tauri::command]
pub fn get_overview(db: State<Db>) -> Result<Overview, String> {
    let conn = db.0.lock().map_err(err)?;
    let one = |sql| conn.query_row(sql, [], |r| r.get(0)).map_err(err);
    Ok(Overview{pending_today:one("SELECT count(*) FROM tasks WHERE deleted_at IS NULL AND status='pending' AND due_date<=date('now','localtime')")?,completed_today:one("SELECT count(*) FROM tasks WHERE deleted_at IS NULL AND status='completed' AND date(completed_at)=date('now','localtime')")?,overdue:one("SELECT count(*) FROM tasks WHERE deleted_at IS NULL AND status='pending' AND due_date<date('now','localtime')")?})
}
#[tauri::command]
pub fn get_setting(db: State<Db>, key: String) -> Result<Option<String>, String> {
    db.0.lock()
        .map_err(err)?
        .query_row("SELECT value FROM settings WHERE key=?", [key], |r| {
            r.get(0)
        })
        .optional()
        .map_err(err)
}
#[tauri::command]
pub fn set_setting(db: State<Db>, key: String, value: String) -> Result<(), String> {
    db.0.lock().map_err(err)?.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",params![key,value]).map(|_|()).map_err(err)
}

fn csv(value: &str) -> String {
    format!("\"{}\"", value.replace('"', "\"\""))
}
#[tauri::command]
pub fn export_tasks(db: State<Db>, format: String) -> Result<String, String> {
    let input = QueryInput {
        view: "export".into(),
        search: "".into(),
        limit: 100_000,
        offset: 0,
    };
    let conn = db.0.lock().map_err(err)?;
    let tasks = query_inner(&conn, &input).map_err(err)?;
    match format.as_str() {
        "json" => serde_json::to_string_pretty(&tasks).map_err(err),
        "csv" => {
            let mut out = "标题,描述,状态,优先级,列表,日期,时间,标签,创建时间\n".to_string();
            for t in tasks {
                out.push_str(&format!(
                    "{},{},{},{},{},{},{},{},{}\n",
                    csv(&t.title),
                    csv(&t.description),
                    t.status,
                    t.priority,
                    csv(t.list_name.as_deref().unwrap_or("收集箱")),
                    t.due_date.unwrap_or_default(),
                    t.due_time.unwrap_or_default(),
                    csv(&t
                        .tags
                        .iter()
                        .map(|x| x.name.clone())
                        .collect::<Vec<_>>()
                        .join(";")),
                    t.created_at
                ));
            }
            Ok(out)
        }
        "markdown" => {
            let mut out = "# Task\n\n".to_string();
            for t in tasks {
                out.push_str(&format!(
                    "- [{}] {}{}{}\n",
                    if t.status == "completed" { "x" } else { " " },
                    t.title,
                    t.due_date.map(|d| format!(" ({})", d)).unwrap_or_default(),
                    t.description
                        .is_empty()
                        .then(String::new)
                        .unwrap_or_else(|| format!(" — {}", t.description.replace('\n', " ")))
                ));
            }
            Ok(out)
        }
        _ => Err("不支持的导出格式".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::next_date;

    #[test]
    fn recurrence_dates_are_calculated_locally() {
        assert_eq!(
            next_date("2026-08-21", "daily").as_deref(),
            Some("2026-08-22")
        );
        assert_eq!(
            next_date("2026-08-21", "weekdays").as_deref(),
            Some("2026-08-24")
        );
        assert_eq!(
            next_date("2026-08-21", "weekly").as_deref(),
            Some("2026-08-28")
        );
        assert_eq!(
            next_date("2026-01-31", "monthly").as_deref(),
            Some("2026-02-28")
        );
        assert_eq!(
            next_date("2024-02-29", "yearly").as_deref(),
            Some("2025-02-28")
        );
    }
}
