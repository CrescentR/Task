import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, CalendarDays, Check, CheckCircle2, Circle, Clock3, Download,
  Inbox, List, Menu, Moon, PanelRightClose, Pin, Plus, Search, Settings,
  Sun, Tag as TagIcon, Trash2, Undo2, X, Zap
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { emit, listen } from "@tauri-apps/api/event";
import { taskApi } from "./services/taskApi";
import type { Overview, Tag, Task, TaskInput, TaskList, ViewKey } from "./types";
import { localDate, parseNaturalTask, relativeDate } from "./utils/naturalDate";

const isTauri = () => "__TAURI_INTERNALS__" in window;
const currentLabel = isTauri() ? getCurrentWindow().label : "main";

const viewMeta: Record<string, { title: string; subtitle: string }> = {
  today: { title: "今天", subtitle: new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" }).format(new Date()) },
  inbox: { title: "收集箱", subtitle: "快速记录，稍后安排" },
  upcoming: { title: "即将到来", subtitle: "未来 30 天" },
  all: { title: "全部任务", subtitle: "所有未完成任务" },
  completed: { title: "已完成", subtitle: "做过的每件小事" },
  trash: { title: "回收站", subtitle: "删除的任务保留 30 天" }
};

const dateAfterDays = (value: string, days: number) => {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

function taskMatchesView(task: Task, view: ViewKey) {
  if (view === "trash") return !!task.deleted_at;
  if (task.deleted_at) return false;
  if (view === "completed") return task.status === "completed";
  if (task.status === "completed") return false;
  const today = localDate();
  if (view === "today") return !!task.due_date && task.due_date <= today;
  if (view === "inbox") return !task.list_id;
  if (view === "upcoming") return !!task.due_date && task.due_date > today && task.due_date <= dateAfterDays(today, 30);
  if (view.startsWith("list:")) return task.list_id === view.slice(5);
  if (view.startsWith("tag:")) return task.tags.some(tag => tag.id === view.slice(4));
  return true;
}

function QuickAdd() {
  const [value, setValue] = useState("");
  const [done, setDone] = useState(false);
  const submit = async () => {
    if (!value.trim()) return;
    const parsed = parseNaturalTask(value);
    await taskApi.create(parsed);
    if (isTauri()) await emit("tasks-changed");
    setDone(true); setValue("");
    setTimeout(async () => { setDone(false); if (isTauri()) await getCurrentWindow().hide(); }, 650);
  };
  return <main className="quick-shell" data-tauri-drag-region>
    <div className="quick-brand"><Zap size={15} /> Task</div>
    <div className="quick-input-wrap">
      {done ? <Check className="success" size={20} /> : <Plus size={20} />}
      <input autoFocus value={value} placeholder={done ? "已添加" : "添加任务…  例如：明天下午三点开会"} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void submit(); if (e.key === "Escape" && isTauri()) void getCurrentWindow().hide(); }} />
      <kbd>Enter</kbd>
    </div>
  </main>;
}

function Sidebar({ view, setView, lists, tags, overview, onAddList, onDeleteList, onSettings }: {
  view: ViewKey; setView: (v: ViewKey) => void; lists: TaskList[]; tags: Tag[]; overview: Overview;
<<<<<<< HEAD
  onAddList: () => void; onDeleteList: (id: string) => void; onSettings: () => void;
=======
  onAddList: () => void; onDeleteList: (list: TaskList) => void; onSettings: () => void;
>>>>>>> 8416ad4ad1a37964fc39f6b3313d32043b72c7f6
}) {
  const nav: Array<[ViewKey, typeof Inbox, string, number?]> = [
    ["inbox", Inbox, "收集箱"], ["today", CalendarDays, "今天", overview.pending_today],
    ["upcoming", Clock3, "即将到来"], ["all", Archive, "全部任务"], ["completed", CheckCircle2, "已完成"]
  ];
  return <aside className="sidebar">
    <div className="brand"><span className="brand-mark">T</span><strong>Task</strong></div>
    <nav className="nav-primary">
      {nav.map(([key, Icon, label, count]) => <button key={key} className={view === key ? "active" : ""} onClick={() => setView(key)}><Icon size={17}/><span>{label}</span>{!!count && <em>{count}</em>}</button>)}
    </nav>
    <div className="side-section">
      <div className="side-label"><span>列表</span><button title="新建列表" onClick={onAddList}><Plus size={14}/></button></div>
<<<<<<< HEAD
      {lists.map((list, i) => <button key={list.id} title="右键删除列表" className={`side-item ${view === `list:${list.id}` ? "active" : ""}`} onClick={() => setView(`list:${list.id}`)} onContextMenu={e => { e.preventDefault(); onDeleteList(list.id); }}><span className={`list-dot c${i % 5}`}/><span>{list.name}</span></button>)}
=======
      {lists.map((list, i) => <div key={list.id} className={`side-list-row ${view === `list:${list.id}` ? "active" : ""}`}><button className="side-item" onClick={() => setView(`list:${list.id}`)}><span className={`list-dot c${i % 5}`}/><span>{list.name}</span></button><button className="delete-list" title={`删除列表“${list.name}”`} onClick={() => onDeleteList(list)}><X size={13}/></button></div>)}
>>>>>>> 8416ad4ad1a37964fc39f6b3313d32043b72c7f6
      {!lists.length && <span className="side-empty">还没有自定义列表</span>}
    </div>
    {!!tags.length && <div className="side-section tags"><div className="side-label"><span>标签</span></div>{tags.map(tag => <button key={tag.id} className={view === `tag:${tag.id}` ? "side-item active" : "side-item"} onClick={() => setView(`tag:${tag.id}`)}><TagIcon size={13}/><span>{tag.name}</span></button>)}</div>}
    <button className={view === "trash" ? "settings-link active" : "settings-link"} onClick={() => setView("trash")}><Trash2 size={16}/><span>回收站</span></button>
    <button className="settings-link" onClick={onSettings}><Settings size={16}/><span>设置</span></button>
  </aside>;
}

function AddTask({ view, inputRef, onCreated }: { view: ViewKey; inputRef: { current: HTMLInputElement | null }; onCreated: (t: Task) => void }) {
  const [value, setValue] = useState(""); const [expanded, setExpanded] = useState(false);
  const [date, setDate] = useState<string | null>(view === "today" ? localDate() : null);
  const [priority, setPriority] = useState(4);
  useEffect(() => setDate(view === "today" ? localDate() : null), [view]);
  const submit = async () => {
    if (!value.trim()) return;
    const parsed = parseNaturalTask(value);
    const currentList = view.startsWith("list:") ? view.slice(5) : null;
    const currentTag = view.startsWith("tag:") ? view.slice(4) : null;
    const task = await taskApi.create({ ...parsed, due_date: parsed.due_date || date, priority, list_id: currentList, tag_ids: currentTag ? [currentTag] : undefined });
    setValue(""); setPriority(4); setDate(view === "today" ? localDate() : null); onCreated(task);
  };
  return <div className={`add-task ${expanded ? "expanded" : ""}`}>
<<<<<<< HEAD
    <div className="add-main"><Plus size={19}/><input id="quick-add-input" value={value} placeholder="添加任务，按 Enter 创建" onFocus={() => setExpanded(true)} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void submit(); if (e.key === "Escape") { setValue(""); setExpanded(false); } }}/><span className="shortcut">Ctrl N</span></div>
=======
    <div className="add-main"><Plus size={19}/><input ref={inputRef} value={value} placeholder="添加任务，按 Enter 创建" onFocus={() => setExpanded(true)} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void submit(); if (e.key === "Escape") { setValue(""); setExpanded(false); } }}/><span className="shortcut">Ctrl N</span></div>
>>>>>>> 8416ad4ad1a37964fc39f6b3313d32043b72c7f6
    {expanded && <div className="add-options">
      <button className={date === localDate() ? "selected" : ""} onClick={() => setDate(date === localDate() ? null : localDate())}><CalendarDays size={14}/>今天</button>
      <input aria-label="日期" type="date" value={date || ""} onChange={e => setDate(e.target.value || null)} />
      <select aria-label="优先级" value={priority} onChange={e => setPriority(Number(e.target.value))}><option value="4">无优先级</option><option value="3">P3 普通</option><option value="2">P2 较高</option><option value="1">P1 重要</option></select>
      <span className="parse-hint">支持“明天下午三点开会”</span>
    </div>}
  </div>;
}

function TaskRow({ task, active, trash, onSelect, onToggle, onDelete, onRestore, onPurge }: {
  task: Task; active: boolean; trash: boolean; onSelect: () => void; onToggle: () => void; onDelete: () => void; onRestore: () => void; onPurge: () => void;
}) {
  const dateClass = task.due_date && task.due_date < localDate() && task.status === "pending" ? "overdue" : "";
  return <div className={`task-row ${active ? "active" : ""} ${task.status === "completed" ? "completed" : ""}`} onClick={onSelect} tabIndex={0} onKeyDown={e => { if (!trash && e.key === " ") { e.preventDefault(); onToggle(); }}}>
    {!trash ? <button className={`check p${task.priority}`} aria-label={task.status === "completed" ? "恢复任务" : "完成任务"} onClick={e => { e.stopPropagation(); onToggle(); }}>{task.status === "completed" ? <Check size={13}/> : <Circle size={16}/>}</button> : <Trash2 className="trash-row-icon" size={16}/>} 
    <div className="task-copy"><div className="task-title">{task.is_pinned && <span className="pin">◆</span>}{task.title}</div><div className="task-meta">
      {task.due_date && <span className={dateClass}><CalendarDays size={12}/>{relativeDate(task.due_date)}{task.due_time && ` ${task.due_time}`}</span>}
      {task.list_name && <span><List size={12}/>{task.list_name}</span>}
      {task.tags.map(t => <span key={t.id}>#{t.name}</span>)}
      {!!task.subtasks.length && <span>{task.subtasks.filter(x => x.completed).length}/{task.subtasks.length}</span>}
    </div></div>
    <div className="row-actions">
      {trash ? <><button title="恢复" onClick={e => { e.stopPropagation(); onRestore(); }}><Undo2 size={15}/></button><button title="永久删除" onClick={e => { e.stopPropagation(); onPurge(); }}><X size={16}/></button></> : <button title="删除" onClick={e => { e.stopPropagation(); onDelete(); }}><Trash2 size={15}/></button>}
    </div>
  </div>;
}

function DetailPane({ task, lists, allTags, onClose, onSaved, onDelete, onCreateTag }: {
  task: Task; lists: TaskList[]; allTags: Tag[]; onClose: () => void; onSaved: (t: Task) => void; onDelete: () => void; onCreateTag: (name: string) => Promise<Tag>;
}) {
  const [draft, setDraft] = useState(task); const ready = useRef(false);
  useEffect(() => { ready.current = false; setDraft(task); const id = requestAnimationFrame(() => { ready.current = true; }); return () => cancelAnimationFrame(id); }, [task.id]);
  useEffect(() => {
    if (!ready.current) return;
    if (!draft.title.trim()) return;
    const timer = setTimeout(async () => {
      const input: TaskInput = { title: draft.title, description: draft.description, priority: draft.priority, list_id: draft.list_id, due_date: draft.due_date, due_time: draft.due_time, reminder_minutes: draft.reminder_minutes, recurrence: draft.recurrence, is_pinned: draft.is_pinned, tag_ids: draft.tags.map(t => t.id), subtasks: draft.subtasks };
      const saved = await taskApi.update(draft.id, input); onSaved(saved);
    }, 450);
    return () => clearTimeout(timer);
  }, [draft.title, draft.description, draft.priority, draft.list_id, draft.due_date, draft.due_time, draft.reminder_minutes, draft.recurrence, draft.is_pinned, draft.tags, draft.subtasks]);
  const patch = <K extends keyof Task>(key: K, value: Task[K]) => setDraft(d => ({ ...d, [key]: value }));
  const addSubtask = () => patch("subtasks", [...draft.subtasks, { id: crypto.randomUUID(), task_id: draft.id, title: "", completed: false, sort_order: draft.subtasks.length }]);
  const addTag = async () => { const name = prompt("标签名称"); if (!name?.trim()) return; const existing = allTags.find(t => t.name === name.trim()); const tag = existing || await onCreateTag(name.trim()); if (!draft.tags.some(t => t.id === tag.id)) patch("tags", [...draft.tags, tag]); };
  return <aside className="detail-pane">
    <div className="detail-toolbar"><button onClick={onClose}><PanelRightClose size={18}/></button><span>任务详情</span><div><button className={draft.is_pinned ? "active" : ""} title={draft.is_pinned ? "取消置顶" : "置顶"} onClick={() => patch("is_pinned", !draft.is_pinned)}><Pin size={16}/></button><button title="删除" onClick={onDelete}><Trash2 size={16}/></button></div></div>
    <div className="detail-scroll">
      <input className={`detail-title ${draft.title.trim() ? "" : "invalid"}`} aria-invalid={!draft.title.trim()} value={draft.title} onChange={e => patch("title", e.target.value)} />
      <textarea className="description" rows={5} placeholder="添加描述…" value={draft.description} onChange={e => patch("description", e.target.value)} />
      <div className="field-grid">
        <label><span><CalendarDays size={15}/>日期</span><input type="date" value={draft.due_date || ""} onChange={e => patch("due_date", e.target.value || null)}/></label>
        <label><span><Clock3 size={15}/>时间</span><input type="time" value={draft.due_time || ""} disabled={!draft.due_date} onChange={e => patch("due_time", e.target.value || null)}/></label>
        <label><span>!</span>优先级<select value={draft.priority} onChange={e => patch("priority", Number(e.target.value) as Task["priority"])}><option value="4">P4 无</option><option value="3">P3 普通</option><option value="2">P2 较高</option><option value="1">P1 重要</option></select></label>
        <label><span><List size={15}/>列表</span><select value={draft.list_id || ""} onChange={e => patch("list_id", e.target.value || null)}><option value="">收集箱</option>{lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label><span><Clock3 size={15}/>提醒</span><select value={draft.reminder_minutes ?? ""} disabled={!draft.due_date || !draft.due_time} onChange={e => patch("reminder_minutes", e.target.value === "" ? null : Number(e.target.value))}><option value="">不提醒</option><option value="0">准时</option><option value="5">提前 5 分钟</option><option value="15">提前 15 分钟</option><option value="30">提前 30 分钟</option><option value="60">提前 1 小时</option><option value="1440">提前 1 天</option></select></label>
        <label><span>↻</span>重复<select value={draft.recurrence || ""} onChange={e => patch("recurrence", e.target.value || null)}><option value="">不重复</option><option value="daily">每天</option><option value="weekdays">工作日</option><option value="weekly">每周</option><option value="monthly">每月</option><option value="yearly">每年</option></select></label>
      </div>
      <section className="detail-section"><header><span>标签</span><button onClick={addTag}><Plus size={14}/>添加</button></header><div className="tag-chips">{draft.tags.map(t => <button key={t.id} onClick={() => patch("tags", draft.tags.filter(x => x.id !== t.id))}>#{t.name}<X size={11}/></button>)}{!draft.tags.length && <small>暂无标签</small>}</div></section>
      <section className="detail-section"><header><span>子任务</span><button onClick={addSubtask}><Plus size={14}/>添加</button></header><div className="subtasks">{draft.subtasks.map((sub, i) => <div key={sub.id}><button onClick={() => patch("subtasks", draft.subtasks.map((x, j) => j === i ? {...x, completed: !x.completed} : x))}>{sub.completed ? <CheckCircle2 size={16}/> : <Circle size={16}/>}</button><input className={sub.completed ? "done" : ""} autoFocus={!sub.title} placeholder="子任务内容" value={sub.title} onChange={e => patch("subtasks", draft.subtasks.map((x, j) => j === i ? {...x, title: e.target.value} : x))}/><button onClick={() => patch("subtasks", draft.subtasks.filter((_, j) => j !== i))}><X size={14}/></button></div>)}</div></section>
      <div className="created-at">创建于 {new Date(draft.created_at).toLocaleString("zh-CN")}</div>
    </div>
  </aside>;
}

function SearchDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (t: Task) => void }) {
  const [query, setQuery] = useState(""); const [results, setResults] = useState<Task[]>([]);
  useEffect(() => { if (!open) return; const timer = setTimeout(() => void taskApi.query({ view: "search", search: query, limit: 50 }).then(setResults), 120); return () => clearTimeout(timer); }, [open, query]);
  if (!open) return null;
  return <div className="modal-backdrop" onMouseDown={onClose}><div className="search-dialog" onMouseDown={e => e.stopPropagation()}><div className="search-box"><Search size={20}/><input autoFocus placeholder="搜索任务、描述、列表或标签…" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === "Escape" && onClose()}/><kbd>Esc</kbd></div><div className="search-results">{results.map(t => <button key={t.id} onClick={() => { onPick(t); onClose(); }}><Circle size={15}/><span>{t.title}<small>{t.list_name || "收集箱"}{t.due_date ? ` · ${relativeDate(t.due_date)}` : ""}</small></span></button>)}{query && !results.length && <p>没有找到相关任务</p>}</div></div></div>;
}

function SettingsDialog({ open, onClose, theme, setTheme }: { open: boolean; onClose: () => void; theme: string; setTheme: (v: string) => void }) {
  const [tab, setTab] = useState("外观"); const tabs = ["外观", "快捷键", "数据", "关于"];
  const exportFile = async (format: "json" | "csv" | "markdown") => {
    const content = await taskApi.export(format); const ext = format === "markdown" ? "md" : format;
    if (isTauri()) { const path = await save({ defaultPath: `Task-export.${ext}`, filters: [{ name: format.toUpperCase(), extensions: [ext] }] }); if (path) await writeTextFile(path, content); }
    else { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([content])); a.download = `Task-export.${ext}`; a.click(); }
  };
  if (!open) return null;
  return <div className="modal-backdrop" onMouseDown={onClose}><div className="settings-dialog" onMouseDown={e => e.stopPropagation()}><aside>{tabs.map(t => <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t}</button>)}</aside><section><header><h2>{tab}</h2><button onClick={onClose}><X size={18}/></button></header>
    {tab === "外观" && <div className="settings-group"><h3>主题</h3><div className="theme-options"><button className={theme === "light" ? "active" : ""} onClick={() => setTheme("light")}><Sun/>浅色</button><button className={theme === "dark" ? "active" : ""} onClick={() => setTheme("dark")}><Moon/>深色</button><button className={theme === "system" ? "active" : ""} onClick={() => setTheme("system")}><Settings/>跟随系统</button></div></div>}
    {tab === "快捷键" && <div className="shortcut-list">{[["快速添加","Ctrl + Alt + T"],["新建任务","Ctrl + N"],["搜索","Ctrl + K"],["今天","Ctrl + 1"],["收集箱","Ctrl + 2"],["即将到来","Ctrl + 3"]].map(x => <div key={x[0]}><span>{x[0]}</span><kbd>{x[1]}</kbd></div>)}</div>}
    {tab === "数据" && <div className="settings-group"><h3>导出任务</h3><p>数据完全保存在本机。你可以随时导出一份可读副本。</p><div className="export-buttons"><button onClick={() => void exportFile("json")}><Download size={15}/>JSON</button><button onClick={() => void exportFile("csv")}><Download size={15}/>CSV</button><button onClick={() => void exportFile("markdown")}><Download size={15}/>Markdown</button></div></div>}
    {tab === "关于" && <div className="about"><span className="brand-mark large">T</span><h2>Task</h2><p>Version 0.1.0</p><small>A tiny task manager for desktop.</small></div>}
  </section></div></div>;
}

export default function App() {
  const [view, setView] = useState<ViewKey>("today"); const [tasks, setTasks] = useState<Task[]>([]);
  const [lists, setLists] = useState<TaskList[]>([]); const [tags, setTags] = useState<Tag[]>([]);
  const [selected, setSelected] = useState<Task | null>(null); const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<Overview>({ pending_today: 0, completed_today: 0, overdue: 0 });
  const [searchOpen, setSearchOpen] = useState(false); const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setThemeState] = useState("system"); const [mini, setMini] = useState(false);
<<<<<<< HEAD
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(async () => { setLoading(true); const [rows, info] = await Promise.all([taskApi.query({ view, limit: 50 }), taskApi.overview()]); setTasks(rows); setHasMore(rows.length === 50); setOverview(info); setLoading(false); }, [view]);
=======
  const addTaskInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => { setLoading(true); try { const [rows, info] = await Promise.all([taskApi.query({ view, limit: 50 }), taskApi.overview()]); setTasks(rows); setOverview(info); } finally { setLoading(false); } }, [view]);
  const changeView = useCallback((next: ViewKey) => { setSelected(null); setView(next); }, []);
  useEffect(() => {
    if (!isTauri()) return;
    let stop: (() => void) | undefined;
    void listen("tasks-changed", () => void load()).then(unlisten => { stop = unlisten; });
    return () => stop?.();
  }, [load]);
>>>>>>> 8416ad4ad1a37964fc39f6b3313d32043b72c7f6
  useEffect(() => { void Promise.all([taskApi.lists().then(setLists), taskApi.tags().then(setTags), taskApi.setting("theme").then(v => v && setThemeState(v))]); }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => { const dark = theme === "dark" || (theme === "system" && media.matches); document.documentElement.dataset.theme = dark ? "dark" : "light"; };
    apply(); media.addEventListener("change", apply); return () => media.removeEventListener("change", apply);
  }, [theme]);
  const setTheme = (v: string) => { setThemeState(v); void taskApi.setSetting("theme", v); };
  useEffect(() => {
<<<<<<< HEAD
    const handler = (e: KeyboardEvent) => { const typing = ["INPUT","TEXTAREA","SELECT"].includes((e.target as HTMLElement).tagName); if (e.ctrlKey && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen(true); } if (e.ctrlKey && e.key.toLowerCase() === "n") { e.preventDefault(); document.getElementById("quick-add-input")?.focus(); } if (e.ctrlKey && e.key === "1") setView("today"); if (e.ctrlKey && e.key === "2") setView("inbox"); if (e.ctrlKey && e.key === "3") setView("upcoming"); if (e.key === "Escape") { setSearchOpen(false); setSettingsOpen(false); setSelected(null); } if (!typing && e.key === " " && selected) { e.preventDefault(); void taskApi.complete(selected.id).then(load); } if (!typing && e.key === "Delete" && selected) void remove(selected.id); };
=======
    const handler = (e: KeyboardEvent) => { const typing = ["INPUT","TEXTAREA","SELECT"].includes((e.target as HTMLElement).tagName); if (e.ctrlKey && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen(true); } if (e.ctrlKey && e.key.toLowerCase() === "n") { e.preventDefault(); if (view === "completed" || view === "trash") changeView("today"); setTimeout(() => addTaskInputRef.current?.focus(), 0); } if (e.ctrlKey && e.key === "1") changeView("today"); if (e.ctrlKey && e.key === "2") changeView("inbox"); if (e.ctrlKey && e.key === "3") changeView("upcoming"); if (e.key === "Escape") { setSearchOpen(false); setSettingsOpen(false); } if (!typing && e.key === "Delete" && selected && view !== "trash") void remove(selected.id); };
>>>>>>> 8416ad4ad1a37964fc39f6b3313d32043b72c7f6
    addEventListener("keydown", handler); return () => removeEventListener("keydown", handler);
  }, [changeView, selected, view]);
  const remove = async (id: string) => { await taskApi.remove(id); setSelected(null); await load(); };
  const title = view.startsWith("list:") ? lists.find(l => l.id === view.slice(5))?.name || "列表" : view.startsWith("tag:") ? `#${tags.find(t => t.id === view.slice(4))?.name || "标签"}` : viewMeta[view].title;
  const subtitle = viewMeta[view]?.subtitle || `${tasks.length} 个任务`;
  const overdue = view === "today" ? tasks.filter(t => t.due_date && t.due_date < localDate()) : [];
  const regular = view === "today" ? tasks.filter(t => !t.due_date || t.due_date >= localDate()) : tasks;
  const toggleMini = async () => { const next = !mini; setMini(next); if (isTauri()) { const w = getCurrentWindow(); await w.setAlwaysOnTop(next); await w.setSize(new LogicalSize(next ? 430 : 1120, next ? 560 : 720)); }};
<<<<<<< HEAD
  const addList = async () => { const name = prompt("新列表名称"); if (!name?.trim()) return; const list = await taskApi.createList(name.trim()); setLists(x => [...x, list]); };
  const deleteList = async (id: string) => { if (!confirm("删除列表后，其中任务将移动至收集箱。确定删除吗？")) return; await taskApi.deleteList(id); setLists(x => x.filter(l => l.id !== id)); if (view === `list:${id}`) setView("inbox"); };
  const createTag = async (name: string) => { const tag = await taskApi.createTag(name); setTags(x => [...x, tag]); return tag; };
  const row = (task: Task) => <TaskRow key={task.id} task={task} active={selected?.id === task.id} trash={view === "trash"} onSelect={() => setSelected(task)} onToggle={async () => { await taskApi.complete(task.id); await load(); }} onDelete={() => void remove(task.id)} onRestore={async () => { await taskApi.restore(task.id); await load(); }} onPurge={async () => { if (confirm("永久删除后无法恢复，确定继续吗？")) { await taskApi.purge(task.id); await load(); } }}/>;

  if (currentLabel === "quick") return <QuickAdd/>;
  return <div className={`app ${mini ? "mini" : ""}`}>
    {!mini && <Sidebar view={view} setView={setView} lists={lists} tags={tags} overview={overview} onAddList={() => void addList()} onDeleteList={id => void deleteList(id)} onSettings={() => setSettingsOpen(true)}/>} 
=======
  const addList = async () => { const name = prompt("新列表名称"); if (!name?.trim()) return; try { const list = await taskApi.createList(name.trim()); setLists(x => [...x, list]); } catch (error) { alert(String(error)); } };
  const deleteList = async (list: TaskList) => { if (!confirm(`删除列表“${list.name}”？其中的任务会移至收集箱。`)) return; await taskApi.deleteList(list.id); setLists(x => x.filter(item => item.id !== list.id)); if (view === `list:${list.id}`) changeView("inbox"); await load(); };
  const createTag = async (name: string) => { const tag = await taskApi.createTag(name); setTags(x => x.some(item => item.id === tag.id) ? x : [...x, tag]); return tag; };
  const row = (task: Task) => <TaskRow key={task.id} task={task} active={selected?.id === task.id} trash={view === "trash"} onSelect={() => setSelected(task)} onToggle={async () => { await taskApi.complete(task.id); if (selected?.id === task.id) setSelected(null); await load(); }} onDelete={() => void remove(task.id)} onRestore={async () => { await taskApi.restore(task.id); setSelected(null); await load(); }} onPurge={async () => { if (confirm("永久删除后无法恢复，确定继续吗？")) { await taskApi.purge(task.id); setSelected(null); await load(); } }}/>;

  if (currentLabel === "quick") return <QuickAdd/>;
  return <div className={`app ${mini ? "mini" : ""}`}>
    {!mini && <Sidebar view={view} setView={changeView} lists={lists} tags={tags} overview={overview} onAddList={() => void addList()} onDeleteList={list => void deleteList(list)} onSettings={() => setSettingsOpen(true)}/>}
>>>>>>> 8416ad4ad1a37964fc39f6b3313d32043b72c7f6
    <main className="main-pane">
      <header className="page-header">
        <div>{mini && <span className="mini-label">Task · </span>}<h1>{title}</h1><p>{subtitle}</p></div>
        <div className="header-actions"><button title="搜索 (Ctrl+K)" onClick={() => setSearchOpen(true)}><Search size={18}/></button><button title={mini ? "退出 Mini 模式" : "Mini 模式"} onClick={() => void toggleMini()}><Menu size={18}/></button></div>
      </header>
      {view !== "completed" && view !== "trash" && <AddTask view={view} inputRef={addTaskInputRef} onCreated={() => void load()}/>}
      <div className="task-list">
        {loading ? <div className="loading"><span/><span/><span/></div> : !tasks.length ? <div className="empty"><CheckCircle2 size={34}/><h3>{view === "today" ? "今天没有任务" : "这里还是空的"}</h3><p>{view === "today" ? "享受一下没有待办的感觉。" : "添加一个任务，让事情开始流动。"}</p></div> : <>
          {!!overdue.length && <section><div className="group-title danger"><span>已过期</span><em>{overdue.length}</em></div>{overdue.map(row)}</section>}
          {!!regular.length && <section><div className="group-title"><span>{view === "today" ? "今天" : title}</span><em>{regular.length}</em></div>{regular.map(row)}</section>}
          {hasMore && <button className="load-more" onClick={async () => { const next = await taskApi.query({ view, limit: 50, offset: tasks.length }); setTasks(x => [...x, ...next]); setHasMore(next.length === 50); }}>加载更多</button>}
        </>}
      </div>
      {view === "today" && !mini && <footer className="today-stats"><span><strong>{overview.completed_today}</strong> 今日完成</span><span><strong>{overview.pending_today}</strong> 仍待完成</span></footer>}
    </main>
    {selected && !mini && view !== "trash" && <DetailPane task={selected} lists={lists} allTags={tags} onClose={() => setSelected(null)} onSaved={saved => { setSelected(saved); setTasks(rows => (taskMatchesView(saved, view) ? rows.map(task => task.id === saved.id ? saved : task) : rows.filter(task => task.id !== saved.id)).sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned))); void taskApi.overview().then(setOverview); }} onDelete={() => void remove(selected.id)} onCreateTag={createTag}/>}
    <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} onPick={task => { setView(task.status === "completed" ? "completed" : "all"); setSelected(task); }}/>
    <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} theme={theme} setTheme={setTheme}/>
  </div>;
}
