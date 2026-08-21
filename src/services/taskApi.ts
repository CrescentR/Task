import { invoke } from "@tauri-apps/api/core";
import type { Overview, QueryInput, Tag, Task, TaskInput, TaskList } from "../types";

const inTauri = () => "__TAURI_INTERNALS__" in window;
const fallbackKey = "task.web.data";

type WebData = { tasks: Task[]; lists: TaskList[]; tags: Tag[] };
const webData = (): WebData => JSON.parse(localStorage.getItem(fallbackKey) || '{"tasks":[],"lists":[],"tags":[]}');
const saveWeb = (data: WebData) => localStorage.setItem(fallbackKey, JSON.stringify(data));
const iso = () => new Date().toISOString();

function matchesView(task: Task, view: string) {
  const today = new Date().toISOString().slice(0, 10);
  if (view === "trash") return !!task.deleted_at;
  if (task.deleted_at) return false;
  if (view === "completed") return task.status === "completed";
  if (task.status === "completed") return false;
  if (view === "today") return !!task.due_date && task.due_date <= today;
  if (view === "inbox") return !task.list_id;
  if (view === "upcoming") return !!task.due_date && task.due_date > today;
  if (view.startsWith("list:")) return task.list_id === view.slice(5);
  if (view.startsWith("tag:")) return task.tags.some((t) => t.id === view.slice(4));
  return true;
}

export const taskApi = {
  async query(input: QueryInput): Promise<Task[]> {
    if (inTauri()) return invoke("query_tasks", { input });
    const q = (input.search || "").toLowerCase();
    return webData().tasks.filter((t) => matchesView(t, input.view) && (!q || `${t.title} ${t.description} ${t.list_name || ""} ${t.tags.map(x => x.name).join(" ")}`.toLowerCase().includes(q))).slice(input.offset || 0, (input.offset || 0) + (input.limit || 50));
  },
  async create(input: TaskInput): Promise<Task> {
    if (inTauri()) return invoke("create_task", { input });
    const data = webData();
    const task: Task = { id: crypto.randomUUID(), title: input.title, description: input.description || "", status: "pending", priority: (input.priority || 4) as Task["priority"], list_id: input.list_id || null, list_name: data.lists.find(l => l.id === input.list_id)?.name || null, due_date: input.due_date || null, due_time: input.due_time || null, reminder_minutes: input.reminder_minutes ?? null, recurrence: input.recurrence || null, is_pinned: !!input.is_pinned, completed_at: null, created_at: iso(), updated_at: iso(), deleted_at: null, tags: data.tags.filter(t => input.tag_ids?.includes(t.id)), subtasks: [] };
    data.tasks.unshift(task); saveWeb(data); return task;
  },
  async update(id: string, input: TaskInput): Promise<Task> {
    if (inTauri()) return invoke("update_task", { id, input });
    const data = webData(); const i = data.tasks.findIndex(t => t.id === id);
    data.tasks[i] = { ...data.tasks[i], ...input, priority: (input.priority || 4) as Task["priority"], list_name: data.lists.find(l => l.id === input.list_id)?.name || null, tags: data.tags.filter(t => input.tag_ids?.includes(t.id)), updated_at: iso() } as Task;
    saveWeb(data); return data.tasks[i];
  },
  async complete(id: string): Promise<void> { if (inTauri()) return invoke("toggle_task", { id }); const d = webData(); const t = d.tasks.find(x => x.id === id)!; t.status = t.status === "completed" ? "pending" : "completed"; t.completed_at = t.status === "completed" ? iso() : null; saveWeb(d); },
  async remove(id: string): Promise<void> { if (inTauri()) return invoke("delete_task", { id }); const d = webData(); d.tasks.find(x => x.id === id)!.deleted_at = iso(); saveWeb(d); },
  async restore(id: string): Promise<void> { if (inTauri()) return invoke("restore_task", { id }); const d = webData(); d.tasks.find(x => x.id === id)!.deleted_at = null; saveWeb(d); },
  async purge(id: string): Promise<void> { if (inTauri()) return invoke("purge_task", { id }); const d = webData(); d.tasks = d.tasks.filter(x => x.id !== id); saveWeb(d); },
  async lists(): Promise<TaskList[]> { return inTauri() ? invoke("get_lists") : webData().lists; },
  async createList(name: string): Promise<TaskList> { if (inTauri()) return invoke("create_list", { name }); const d = webData(); const l = { id: crypto.randomUUID(), name, icon: "list", sort_order: d.lists.length }; d.lists.push(l); saveWeb(d); return l; },
  async deleteList(id: string): Promise<void> { if (inTauri()) return invoke("delete_list", { id }); const d = webData(); d.tasks.forEach(t => { if (t.list_id === id) { t.list_id = null; t.list_name = null; }}); d.lists = d.lists.filter(l => l.id !== id); saveWeb(d); },
  async tags(): Promise<Tag[]> { return inTauri() ? invoke("get_tags") : webData().tags; },
  async createTag(name: string): Promise<Tag> { if (inTauri()) return invoke("create_tag", { name }); const d = webData(); const t = { id: crypto.randomUUID(), name }; d.tags.push(t); saveWeb(d); return t; },
  async overview(): Promise<Overview> { if (inTauri()) return invoke("get_overview"); const d = webData(); const today = new Date().toISOString().slice(0,10); return { pending_today: d.tasks.filter(t => !t.deleted_at && t.status === "pending" && t.due_date && t.due_date <= today).length, completed_today: d.tasks.filter(t => t.completed_at?.startsWith(today)).length, overdue: d.tasks.filter(t => t.status === "pending" && t.due_date && t.due_date < today).length }; },
  async export(format: "json" | "csv" | "markdown"): Promise<string> { return inTauri() ? invoke("export_tasks", { format }) : JSON.stringify(webData().tasks, null, 2); },
  async setting(key: string): Promise<string | null> { return inTauri() ? invoke("get_setting", { key }) : localStorage.getItem(`setting.${key}`); },
  async setSetting(key: string, value: string): Promise<void> { if (inTauri()) return invoke("set_setting", { key, value }); localStorage.setItem(`setting.${key}`, value); }
};
