import { invoke } from "@tauri-apps/api/core";
import type { ImportResult, ImportTaskItem, Overview, QueryInput, Tag, Task, TaskInput, TaskList } from "../types";
import { localDate } from "../utils/naturalDate";

const inTauri = () => "__TAURI_INTERNALS__" in window;
const fallbackKey = "task.web.data";

type WebData = { tasks: Task[]; lists: TaskList[]; tags: Tag[] };
const webData = (): WebData => {
  const data: WebData = JSON.parse(localStorage.getItem(fallbackKey) || '{"tasks":[],"lists":[],"tags":[]}');
  data.tasks = data.tasks.map((task, index) => ({ ...task, sort_order: task.sort_order ?? index }));
  const cutoff = Date.now() - 30 * 86_400_000;
  const tasks = data.tasks.filter(task => !task.deleted_at || new Date(task.deleted_at).getTime() >= cutoff);
  if (tasks.length !== data.tasks.length) {
    data.tasks = tasks;
    localStorage.setItem(fallbackKey, JSON.stringify(data));
  }
  return data;
};
const saveWeb = (data: WebData) => localStorage.setItem(fallbackKey, JSON.stringify(data));
const iso = () => new Date().toISOString();
const addDays = (value: string, days: number) => {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const addMonths = (value: string, months: number) => {
  const date = new Date(`${value}T12:00:00`);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const nextDate = (value: string, recurrence: string) => {
  if (recurrence === "daily") return addDays(value, 1);
  if (recurrence === "weekly") return addDays(value, 7);
  if (recurrence === "monthly") return addMonths(value, 1);
  if (recurrence === "yearly") return addMonths(value, 12);
  if (recurrence === "weekdays") {
    let next = addDays(value, 1);
    while ([0, 6].includes(new Date(`${next}T12:00:00`).getDay())) next = addDays(next, 1);
    return next;
  }
  return null;
};

function matchesView(task: Task, view: string) {
  const today = localDate();
  if (view === "trash") return !!task.deleted_at;
  if (task.deleted_at) return false;
  if (view === "search") return true;
  if (view === "completed") return task.status === "completed";
  if (task.status === "completed") return false;
  if (view === "today") return !!task.due_date && task.due_date <= today;
  if (view === "inbox") return !task.list_id;
  if (view === "upcoming") return !!task.due_date && task.due_date > today && task.due_date <= addDays(today, 30);
  if (view.startsWith("list:")) return task.list_id === view.slice(5);
  if (view.startsWith("tag:")) return task.tags.some((t) => t.id === view.slice(4));
  return true;
}

export const taskApi = {
  async query(input: QueryInput): Promise<Task[]> {
    if (inTauri()) return invoke("query_tasks", { input });
    const q = (input.search || "").toLowerCase();
    return webData().tasks.filter((t) => matchesView(t, input.view) && (!q || `${t.title} ${t.description} ${t.list_name || ""} ${t.tags.map(x => x.name).join(" ")}`.toLowerCase().includes(q))).sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned) || a.priority - b.priority || a.sort_order - b.sort_order || b.created_at.localeCompare(a.created_at)).slice(input.offset || 0, (input.offset || 0) + (input.limit || 50));
  },
  async create(input: TaskInput): Promise<Task> {
    if (inTauri()) return invoke("create_task", { input });
    if (!input.title.trim()) throw new Error("任务标题不能为空");
    const data = webData();
    const id = crypto.randomUUID();
    const task: Task = { id, title: input.title.trim(), description: input.description || "", status: "pending", priority: (input.priority || 4) as Task["priority"], sort_order: 0, list_id: input.list_id || null, list_name: data.lists.find(l => l.id === input.list_id)?.name || null, due_date: input.due_date || null, due_time: input.due_time || null, reminder_minutes: input.reminder_minutes ?? null, recurrence: input.recurrence || null, is_pinned: !!input.is_pinned, completed_at: null, created_at: iso(), updated_at: iso(), deleted_at: null, tags: data.tags.filter(t => input.tag_ids?.includes(t.id)), subtasks: (input.subtasks || []).filter(s => s.title.trim()).map((s, sort_order) => ({ ...s, id: s.id || crypto.randomUUID(), task_id: id, title: s.title.trim(), sort_order })) };
    data.tasks.unshift(task); saveWeb(data); return task;
  },
  async update(id: string, input: TaskInput): Promise<Task> {
    if (inTauri()) return invoke("update_task", { id, input });
    const data = webData(); const i = data.tasks.findIndex(t => t.id === id);
    if (i < 0) throw new Error("任务不存在");
    if (!input.title.trim()) throw new Error("任务标题不能为空");
    data.tasks[i] = { ...data.tasks[i], title: input.title.trim(), description: input.description || "", priority: (input.priority || 4) as Task["priority"], list_id: input.list_id || null, list_name: data.lists.find(l => l.id === input.list_id)?.name || null, due_date: input.due_date || null, due_time: input.due_time || null, reminder_minutes: input.reminder_minutes ?? null, recurrence: input.recurrence || null, is_pinned: !!input.is_pinned, tags: data.tags.filter(t => input.tag_ids?.includes(t.id)), subtasks: (input.subtasks || []).filter(s => s.title.trim()).map((s, sort_order) => ({ ...s, id: s.id || crypto.randomUUID(), task_id: id, title: s.title.trim(), sort_order })), updated_at: iso() };
    saveWeb(data); return data.tasks[i];
  },
  async reorder(orderedIds: string[], draggedId: string, priority: number): Promise<void> {
    if (inTauri()) return invoke("reorder_tasks", { orderedIds, draggedId, priority });
    const data = webData();
    data.tasks.forEach(task => {
      const index = orderedIds.indexOf(task.id);
      if (index >= 0) task.sort_order = index;
      if (task.id === draggedId) task.priority = Math.max(1, Math.min(4, priority)) as Task["priority"];
    });
    saveWeb(data);
  },
  async complete(id: string): Promise<void> {
    if (inTauri()) return invoke("toggle_task", { id });
    const data = webData(); const task = data.tasks.find(item => item.id === id);
    if (!task) throw new Error("任务不存在");
    const completing = task.status !== "completed";
    task.status = completing ? "completed" : "pending"; task.completed_at = completing ? iso() : null; task.updated_at = iso();
    if (completing && task.due_date && task.recurrence) {
      const dueDate = nextDate(task.due_date, task.recurrence);
      if (dueDate) {
        const stamp = iso(); const nextId = crypto.randomUUID();
        data.tasks.unshift({ ...task, id: nextId, status: "pending", due_date: dueDate, completed_at: null, created_at: stamp, updated_at: stamp, tags: task.tags.map(tag => ({ ...tag })), subtasks: task.subtasks.map((subtask, sort_order) => ({ ...subtask, id: crypto.randomUUID(), task_id: nextId, completed: false, sort_order })) });
      }
    }
    saveWeb(data);
  },
  async remove(id: string): Promise<void> { if (inTauri()) return invoke("delete_task", { id }); const d = webData(); const t = d.tasks.find(x => x.id === id); if (!t) throw new Error("任务不存在"); t.deleted_at = iso(); t.updated_at = iso(); saveWeb(d); },
  async restore(id: string): Promise<void> { if (inTauri()) return invoke("restore_task", { id }); const d = webData(); const t = d.tasks.find(x => x.id === id); if (!t) throw new Error("任务不存在"); t.deleted_at = null; t.updated_at = iso(); saveWeb(d); },
  async purge(id: string): Promise<void> { if (inTauri()) return invoke("purge_task", { id }); const d = webData(); d.tasks = d.tasks.filter(x => x.id !== id); saveWeb(d); },
  async lists(): Promise<TaskList[]> { return inTauri() ? invoke("get_lists") : webData().lists; },
  async createList(name: string): Promise<TaskList> { if (inTauri()) return invoke("create_list", { name }); const value = name.trim(); if (!value) throw new Error("列表名称不能为空"); const d = webData(); if (d.lists.some(l => l.name === value)) throw new Error("列表名称已存在"); const l = { id: crypto.randomUUID(), name: value, icon: "list", sort_order: d.lists.length }; d.lists.push(l); saveWeb(d); return l; },
  async deleteList(id: string): Promise<void> { if (inTauri()) return invoke("delete_list", { id }); const d = webData(); d.tasks.forEach(t => { if (t.list_id === id) { t.list_id = null; t.list_name = null; }}); d.lists = d.lists.filter(l => l.id !== id); saveWeb(d); },
  async tags(): Promise<Tag[]> { return inTauri() ? invoke("get_tags") : webData().tags; },
  async createTag(name: string): Promise<Tag> { if (inTauri()) return invoke("create_tag", { name }); const value = name.trim(); if (!value) throw new Error("标签名称不能为空"); const d = webData(); const existing = d.tags.find(t => t.name === value); if (existing) return existing; const t = { id: crypto.randomUUID(), name: value }; d.tags.push(t); saveWeb(d); return t; },
  async overview(): Promise<Overview> { if (inTauri()) return invoke("get_overview"); const d = webData(); const today = localDate(); return { pending_today: d.tasks.filter(t => !t.deleted_at && t.status === "pending" && t.due_date && t.due_date <= today).length, completed_today: d.tasks.filter(t => !t.deleted_at && t.completed_at?.startsWith(today)).length, overdue: d.tasks.filter(t => !t.deleted_at && t.status === "pending" && t.due_date && t.due_date < today).length }; },
  async export(format: "json" | "csv" | "markdown"): Promise<string> {
    if (inTauri()) return invoke("export_tasks", { format });
    const tasks = webData().tasks.filter(t => !t.deleted_at);
    if (format === "json") return JSON.stringify(tasks, null, 2);
    if (format === "markdown") return `# Task\n\n${tasks.map(t => `- [${t.status === "completed" ? "x" : " "}] ${t.title}${t.due_date ? ` (${t.due_date})` : ""}${t.description ? ` — ${t.description.replace(/\n/g, " ")}` : ""}`).join("\n")}\n`;
    const csv = (value: string) => `"${value.replace(/"/g, '""')}"`;
    return `标题,描述,状态,优先级,列表,日期,时间,标签,创建时间\n${tasks.map(t => [csv(t.title), csv(t.description), t.status, t.priority, csv(t.list_name || "收集箱"), t.due_date || "", t.due_time || "", csv(t.tags.map(x => x.name).join(";")), t.created_at].join(",")).join("\n")}\n`;
  },
  async importTasks(items: ImportTaskItem[]): Promise<ImportResult> {
    if (inTauri()) return invoke("import_tasks", { items });
    const data = webData();
    let imported = 0;
    let skipped = 0;
    const errors: string[] = [];
    for (const item of items) {
      const title = item.title.trim();
      if (!title) { skipped++; errors.push("跳过空标题任务"); continue; }
      try {
        let list_id: string | null = null;
        const listName = item.list_name?.trim();
        if (listName && listName !== "收集箱") {
          let list = data.lists.find(l => l.name === listName);
          if (!list) {
            list = { id: crypto.randomUUID(), name: listName, icon: "list", sort_order: data.lists.length };
            data.lists.push(list);
          }
          list_id = list.id;
        }
        const tag_ids: string[] = [];
        for (const name of item.tag_names ?? []) {
          const value = name.trim();
          if (!value) continue;
          let tag = data.tags.find(t => t.name === value);
          if (!tag) { tag = { id: crypto.randomUUID(), name: value }; data.tags.push(tag); }
          tag_ids.push(tag.id);
        }
        const id = crypto.randomUUID();
        const stamp = iso();
        const status = item.status === "completed" ? "completed" : "pending";
        const task: Task = {
          id,
          title,
          description: item.description?.trim() ?? "",
          status,
          priority: Math.max(1, Math.min(4, item.priority ?? 4)) as Task["priority"],
          sort_order: 0,
          list_id,
          list_name: listName && listName !== "收集箱" ? listName : null,
          due_date: item.due_date || null,
          due_time: item.due_time || null,
          reminder_minutes: item.reminder_minutes ?? null,
          recurrence: item.recurrence || null,
          is_pinned: !!item.is_pinned,
          completed_at: status === "completed" ? stamp : null,
          created_at: stamp,
          updated_at: stamp,
          deleted_at: null,
          tags: data.tags.filter(t => tag_ids.includes(t.id)),
          subtasks: (item.subtasks ?? []).filter(s => s.title.trim()).map((s, sort_order) => ({
            id: crypto.randomUUID(),
            task_id: id,
            title: s.title.trim(),
            completed: !!s.completed,
            sort_order
          }))
        };
        data.tasks.unshift(task);
        imported++;
      } catch (error) {
        skipped++;
        errors.push(String(error));
      }
    }
    saveWeb(data);
    return { imported, skipped, errors: errors.slice(0, 8) };
  },
  async setting(key: string): Promise<string | null> { return inTauri() ? invoke("get_setting", { key }) : localStorage.getItem(`setting.${key}`); },
  async setSetting(key: string, value: string): Promise<void> { if (inTauri()) return invoke("set_setting", { key, value }); localStorage.setItem(`setting.${key}`, value); },
  async dataLocation(): Promise<string> { return inTauri() ? invoke("get_data_location") : "浏览器本地存储（仅开发模式）"; },
  async moveDataLocation(path: string): Promise<string> {
    if (!inTauri()) throw new Error("请在桌面应用中更改数据位置");
    return invoke("move_data_location", { path });
  },
  async acknowledgeReminders(ids: string[]): Promise<void> {
    if (inTauri() && ids.length) await invoke("acknowledge_reminders", { ids });
  }
};
