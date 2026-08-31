import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  Archive, BellRing, CalendarDays, Check, CheckCircle2, Circle, Clock3, Copy, Download,
  Flag, FolderOpen, GripVertical, HardDrive, History, Inbox, List, LoaderCircle, Maximize2, Menu, Moon,
  PanelRightClose, Pin, Plus, Repeat2, Search, Settings, StickyNote, Sun, Upload,
  Tag as TagIcon, Trash2, Undo2, X, Zap
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { emit, listen } from "@tauri-apps/api/event";
import { taskApi } from "./services/taskApi";
import taskMark from "./assets/task-mark.svg";
import type { Overview, Tag, Task, TaskInput, TaskList, TaskTemplate, ViewKey } from "./types";
import { detectImportFormat, parseImportContent, type ImportFormat } from "./utils/importTasks";
import { duplicateFromTask, loadRecentTemplates, rememberTaskTemplate, templateToInput } from "./utils/taskTemplates";
import { localDate, parseNaturalTask, relativeDate } from "./utils/naturalDate";

const isTauri = () => "__TAURI_INTERNALS__" in window;
const currentLabel = isTauri() ? getCurrentWindow().label : "main";
type DropPosition = "before" | "after";
type ReminderNotice = { id: string; title: string; due_date: string; due_time: string };
const compareTaskOrder = (a: Task, b: Task) => Number(b.is_pinned) - Number(a.is_pinned) || a.priority - b.priority || a.sort_order - b.sort_order || b.created_at.localeCompare(a.created_at);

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
  onAddList: () => void; onDeleteList: (list: TaskList) => void; onSettings: () => void;
}) {
  const nav: Array<[ViewKey, typeof Inbox, string, number?]> = [
    ["inbox", Inbox, "收集箱"], ["today", CalendarDays, "今天", overview.pending_today],
    ["upcoming", Clock3, "即将到来"], ["all", Archive, "全部任务"], ["completed", CheckCircle2, "已完成"]
  ];
  return <aside className="sidebar">
    <div className="brand"><img className="brand-mark" src={taskMark} alt=""/><strong>Task</strong></div>
    <nav className="nav-primary">
      {nav.map(([key, Icon, label, count]) => <button key={key} className={view === key ? "active" : ""} onClick={() => setView(key)}><Icon size={17}/><span>{label}</span>{!!count && <em>{count}</em>}</button>)}
    </nav>
    <div className="side-section">
      <div className="side-label"><span>列表</span><button title="新建列表" onClick={onAddList}><Plus size={14}/></button></div>
      {lists.map((list, i) => <div key={list.id} className={`side-list-row ${view === `list:${list.id}` ? "active" : ""}`}><button className="side-item" onClick={() => setView(`list:${list.id}`)}><span className={`list-dot c${i % 5}`}/><span>{list.name}</span></button><button className="delete-list" title={`删除列表“${list.name}”`} onClick={() => onDeleteList(list)}><X size={13}/></button></div>)}
      {!lists.length && <span className="side-empty">还没有自定义列表</span>}
    </div>
    {!!tags.length && <div className="side-section tags"><div className="side-label"><span>标签</span></div>{tags.map(tag => <button key={tag.id} className={view === `tag:${tag.id}` ? "side-item active" : "side-item"} onClick={() => setView(`tag:${tag.id}`)}><TagIcon size={13}/><span>{tag.name}</span></button>)}</div>}
    <button className={view === "trash" ? "settings-link active" : "settings-link"} onClick={() => setView("trash")}><Trash2 size={16}/><span>回收站</span></button>
    <button className="settings-link" onClick={onSettings}><Settings size={16}/><span>设置</span></button>
  </aside>;
}

function AddTask({ view, lists, mini, inputRef, recentTemplates, onCreated, onReuseTemplate, onTemplatesChange }: {
  view: ViewKey; lists: TaskList[]; mini: boolean; inputRef: { current: HTMLInputElement | null };
  recentTemplates: TaskTemplate[]; onCreated: (t: Task) => void; onReuseTemplate: (template: TaskTemplate) => void; onTemplatesChange: () => void;
}) {
  const initialList = () => view.startsWith("list:") ? view.slice(5) : null;
  const [value, setValue] = useState(""); const [expanded, setExpanded] = useState(false);
  const [date, setDate] = useState<string | null>(view === "today" ? localDate() : null);
  const [priority, setPriority] = useState(4); const [listId, setListId] = useState<string | null>(initialList);
  const [createdTitle, setCreatedTitle] = useState("");
  const createdTimer = useRef<number | null>(null);
  const parsedPreview = useMemo(() => parseNaturalTask(value), [value]);
  useEffect(() => { setDate(view === "today" ? localDate() : null); setListId(initialList()); }, [view]);
  useEffect(() => () => { if (createdTimer.current) window.clearTimeout(createdTimer.current); }, []);
  const submit = async () => {
    if (!value.trim()) return;
    const parsed = parseNaturalTask(value);
    const currentTag = view.startsWith("tag:") ? view.slice(4) : null;
    const input: TaskInput = { ...parsed, due_date: parsed.due_date || date, priority, list_id: listId, tag_ids: currentTag ? [currentTag] : undefined };
    const task = await taskApi.create(input);
    await rememberTaskTemplate(input);
    onTemplatesChange();
    setValue("");
    if (!mini) { setPriority(4); setDate(view === "today" ? localDate() : null); }
    setCreatedTitle(task.title); onCreated(task);
    if (createdTimer.current) window.clearTimeout(createdTimer.current);
    createdTimer.current = window.setTimeout(() => setCreatedTitle(""), 1600);
  };
  return <div className={`add-task ${expanded ? "expanded" : ""}`}>
    <div className="add-main"><Plus size={19}/><input ref={inputRef} value={value} placeholder={mini ? "输入任务，支持自然语言日期…" : "添加任务，按 Enter 创建"} onFocus={() => setExpanded(true)} onChange={e => { setValue(e.target.value); setCreatedTitle(""); }} onKeyDown={e => { if (e.key === "Enter") void submit(); if (e.key === "Escape") { setValue(""); setExpanded(false); } }}/><span className="shortcut">Ctrl N</span></div>
    {(expanded || mini) && <div className={`add-options ${mini ? "mini-create-options" : ""}`}>
      {mini ? <>
        <div className="mini-option-row">
          <button type="button" className={date === localDate() ? "selected" : ""} onClick={() => setDate(date === localDate() ? null : localDate())}><CalendarDays size={13}/>今天</button>
          <button type="button" className={date === dateAfterDays(localDate(), 1) ? "selected" : ""} onClick={() => setDate(date === dateAfterDays(localDate(), 1) ? null : dateAfterDays(localDate(), 1))}>明天</button>
          <input className="date-input" aria-label="日期" type="date" value={date || ""} onChange={e => setDate(e.target.value || null)} />
        </div>
        <div className="mini-option-row">
          <select aria-label="列表" value={listId || ""} onChange={e => setListId(e.target.value || null)}><option value="">收集箱</option>{lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}</select>
          <select aria-label="优先级" value={priority} onChange={e => setPriority(Number(e.target.value))}><option value="4">无优先级</option><option value="3">P3 普通</option><option value="2">P2 较高</option><option value="1">P1 重要</option></select>
          <button type="button" className="mini-submit" disabled={!value.trim()} onClick={() => void submit()}><Plus size={14}/>创建</button>
        </div>
        <div className={`mini-create-feedback ${createdTitle ? "success" : ""}`}>
          {createdTitle ? <><Check size={12}/>已创建“{createdTitle}”</> : value.trim() ? <><Zap size={12}/><span>{parsedPreview.title}</span><em>{relativeDate(parsedPreview.due_date || date) || "无日期"}{parsedPreview.due_time ? ` ${parsedPreview.due_time}` : ""}</em></> : "输入后按 Enter 快速创建"}
        </div>
      </> : <>
        <button className={date === localDate() ? "selected" : ""} onClick={() => setDate(date === localDate() ? null : localDate())}><CalendarDays size={14}/>今天</button>
        <input className="date-input" aria-label="日期" type="date" value={date || ""} onChange={e => setDate(e.target.value || null)} />
        <select aria-label="优先级" value={priority} onChange={e => setPriority(Number(e.target.value))}><option value="4">无优先级</option><option value="3">P3 普通</option><option value="2">P2 较高</option><option value="1">P1 重要</option></select>
        <span className="parse-hint">支持“明天下午三点开会”</span>
      </>}
      {!mini && !!recentTemplates.length && <div className="recent-templates"><span><History size={12}/>最近创建</span><div className="recent-template-list">{recentTemplates.map(template => <button type="button" key={template.id} title={template.description || template.title} onClick={() => onReuseTemplate(template)}>{template.title}</button>)}</div></div>}
    </div>}
  </div>;
}

function ReminderPopup() {
  const [notices, setNotices] = useState<ReminderNotice[]>([]);
  const hasShown = useRef(false);
  const current = notices[0];

  useEffect(() => {
    document.documentElement.classList.add("reminder-window");
    let stop: (() => void) | undefined;
    void listen<ReminderNotice[]>("reminders-due", event => {
      if (!event.payload.length) return;
      hasShown.current = true;
      setNotices(existing => {
        const known = new Set(existing.map(notice => notice.id));
        return [...existing, ...event.payload.filter(notice => !known.has(notice.id))];
      });
      void taskApi.acknowledgeReminders(event.payload.map(notice => notice.id)).catch(error => console.error("Failed to acknowledge reminders", error));
    }).then(unlisten => { stop = unlisten; });
    return () => { stop?.(); document.documentElement.classList.remove("reminder-window"); };
  }, []);

  useEffect(() => {
    if (!current) {
      if (hasShown.current && isTauri()) void getCurrentWindow().hide();
      return;
    }
    const timer = window.setTimeout(() => setNotices(existing => existing.slice(1)), 6500);
    return () => window.clearTimeout(timer);
  }, [current?.id]);

  return <main className="reminder-popup">
    <div className="reminder-accent"/>
    <div className="reminder-icon"><BellRing size={19}/></div>
    <div className="reminder-copy">
      <small>任务提醒</small>
      <strong title={current?.title}>{current?.title || "即将显示提醒"}</strong>
      {current && <time>{relativeDate(current.due_date)} {current.due_time} 到期</time>}
    </div>
    {notices.length > 1 && <em>+{notices.length - 1}</em>}
  </main>;
}

function TaskRow({ task, active, trash, dragging, dropPosition, onSelect, onToggle, onDuplicate, onDelete, onRestore, onPurge, onDragStart, onDragOver, onDrop, onDragEnd }: {
  task: Task; active: boolean; trash: boolean; dragging: boolean; dropPosition: DropPosition | null; onSelect: () => void; onToggle: () => void; onDuplicate: () => void; onDelete: () => void; onRestore: () => void; onPurge: () => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void; onDragOver: (event: DragEvent<HTMLDivElement>) => void; onDrop: (event: DragEvent<HTMLDivElement>) => void; onDragEnd: () => void;
}) {
  const dateClass = task.due_date && task.due_date < localDate() && task.status === "pending" ? "overdue" : "";
  const canDrag = !trash && task.status === "pending";
  return <div className={`task-row ${active ? "active" : ""} ${task.status === "completed" ? "completed" : ""} ${dragging ? "dragging" : ""} ${dropPosition ? `drop-${dropPosition}` : ""}`} onDragOver={canDrag ? onDragOver : undefined} onDrop={canDrag ? onDrop : undefined} onClick={onSelect} tabIndex={0} onKeyDown={e => { if (!trash && e.key === " ") { e.preventDefault(); onToggle(); }}}>
    {canDrag && <span className="drag-handle" draggable title="拖动排序并调整优先级" onClick={e => e.stopPropagation()} onDragStart={onDragStart} onDragEnd={onDragEnd}><GripVertical size={14}/></span>}
    {!trash ? <button className={`check p${task.priority}`} aria-label={task.status === "completed" ? "恢复任务" : "完成任务"} onClick={e => { e.stopPropagation(); onToggle(); }}>{task.status === "completed" ? <Check size={13}/> : <Circle size={16}/>}</button> : <Trash2 className="trash-row-icon" size={16}/>} 
    <div className="task-copy"><div className="task-title">{task.is_pinned && <span className="pin">◆</span>}{task.title}</div><div className="task-meta">
      {task.due_date && <span className={dateClass}><CalendarDays size={12}/>{relativeDate(task.due_date)}{task.due_time && ` ${task.due_time}`}</span>}
      {task.list_name && <span><List size={12}/>{task.list_name}</span>}
      {task.tags.map(t => <span key={t.id}>#{t.name}</span>)}
      {!!task.subtasks.length && <span>{task.subtasks.filter(x => x.completed).length}/{task.subtasks.length}</span>}
    </div></div>
    <div className="row-actions">
      {trash ? <><button title="恢复" onClick={e => { e.stopPropagation(); onRestore(); }}><Undo2 size={15}/></button><button title="永久删除" onClick={e => { e.stopPropagation(); onPurge(); }}><X size={16}/></button></> : <><button title="复制创建" onClick={e => { e.stopPropagation(); onDuplicate(); }}><Copy size={14}/></button><button title="删除" onClick={e => { e.stopPropagation(); onDelete(); }}><Trash2 size={15}/></button></>}
    </div>
  </div>;
}

function StickyTasks({ title, tasks, loading, draggedId, dropTarget, onComplete, onExit, onDragStart, onDragOver, onDrop, onDragEnd }: {
  title: string; tasks: Task[]; loading: boolean; draggedId: string | null; dropTarget: { id: string; position: DropPosition } | null; onComplete: (task: Task) => void; onExit: () => void;
  onDragStart: (task: Task, event: DragEvent<HTMLElement>) => void; onDragOver: (task: Task, event: DragEvent<HTMLDivElement>) => void; onDrop: (task: Task, event: DragEvent<HTMLDivElement>) => void; onDragEnd: () => void;
}) {
  return <main className="sticky-shell">
    <header className="sticky-header" data-tauri-drag-region>
      <div data-tauri-drag-region><StickyNote size={14}/><span data-tauri-drag-region>{title}</span>{!!tasks.length && <em data-tauri-drag-region>{tasks.length}</em>}</div>
      <button type="button" title="返回 Mini 模式" aria-label="返回 Mini 模式" onClick={onExit}><Maximize2 size={14}/></button>
    </header>
    <div className="sticky-tasks">
      {loading ? <div className="sticky-loading"><span/><span/><span/></div> : !tasks.length ? <div className="sticky-empty"><Check size={17}/><span>都完成了</span></div> : tasks.map(task => <div className={`sticky-task ${draggedId === task.id ? "dragging" : ""} ${dropTarget?.id === task.id ? `drop-${dropTarget.position}` : ""}`} key={task.id} onDragOver={event => onDragOver(task, event)} onDrop={event => onDrop(task, event)}>
        <span className="sticky-drag-handle" draggable title="拖动排序并调整优先级" onDragStart={event => onDragStart(task, event)} onDragEnd={onDragEnd}><GripVertical size={12}/></span>
        <button type="button" className={`sticky-check p${task.priority}`} aria-label={`完成任务：${task.title}`} onClick={() => onComplete(task)}><Circle size={16}/></button>
        <span title={task.title}>{task.title}</span>
        {task.due_time && <time>{task.due_time}</time>}
      </div>)}
    </div>
  </main>;
}

const detailInput = (task: Task): TaskInput => ({
  title: task.title,
  description: task.description,
  priority: task.priority,
  list_id: task.list_id,
  due_date: task.due_date,
  due_time: task.due_time,
  reminder_minutes: task.reminder_minutes,
  recurrence: task.recurrence,
  is_pinned: task.is_pinned,
  tag_ids: task.tags.map(tag => tag.id),
  subtasks: task.subtasks
});

function DetailPane({ task, lists, allTags, onClose, onSaved, onDelete, onDuplicate, onCreateTag }: {
  task: Task; lists: TaskList[]; allTags: Tag[]; onClose: () => void; onSaved: (t: Task) => void; onDelete: () => void; onDuplicate: () => void; onCreateTag: (name: string) => Promise<Tag>;
}) {
  const [draft, setDraft] = useState(task);
  const [tagEditorOpen, setTagEditorOpen] = useState(false);
  const [tagName, setTagName] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const ready = useRef(false);
  const saveRevision = useRef(0);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const savedSignature = useRef("");
  const savedStateTimer = useRef<number | null>(null);

  useEffect(() => {
    ready.current = false;
    saveRevision.current += 1;
    setDraft(task);
    setTagEditorOpen(false);
    setTagName("");
    setSaveState("idle");
    savedSignature.current = JSON.stringify(detailInput(task));
    const id = requestAnimationFrame(() => { ready.current = true; });
    return () => cancelAnimationFrame(id);
  }, [task.id]);

  useEffect(() => () => { if (savedStateTimer.current) window.clearTimeout(savedStateTimer.current); }, []);

  useEffect(() => {
    if (!ready.current) return;
    if (!draft.title.trim()) return;
    const input = detailInput(draft);
    const signature = JSON.stringify(input);
    if (signature === savedSignature.current) return;
    const revision = ++saveRevision.current;
    setSaveState("saving");
    const timer = setTimeout(async () => {
      saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
        try {
          const saved = await taskApi.update(draft.id, input);
          if (revision !== saveRevision.current) return;
          savedSignature.current = signature;
          setSaveState("saved");
          onSaved(saved);
          if (savedStateTimer.current) window.clearTimeout(savedStateTimer.current);
          savedStateTimer.current = window.setTimeout(() => setSaveState("idle"), 1200);
        } catch {
          if (revision === saveRevision.current) setSaveState("error");
        }
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [draft.title, draft.description, draft.priority, draft.list_id, draft.due_date, draft.due_time, draft.reminder_minutes, draft.recurrence, draft.is_pinned, draft.tags, draft.subtasks]);
  const patch = <K extends keyof Task>(key: K, value: Task[K]) => setDraft(d => ({ ...d, [key]: value }));
  const addSubtask = () => patch("subtasks", [...draft.subtasks, { id: crypto.randomUUID(), task_id: draft.id, title: "", completed: false, sort_order: draft.subtasks.length }]);
  const matchingTags = allTags.filter(tag => !draft.tags.some(item => item.id === tag.id) && (!tagName.trim() || tag.name.toLowerCase().includes(tagName.trim().toLowerCase()))).slice(0, 5);
  const submitTag = async (value = tagName) => {
    const name = value.trim();
    if (!name || tagBusy) return;
    setTagBusy(true);
    try {
      const existing = allTags.find(tag => tag.name.toLowerCase() === name.toLowerCase());
      const tag = existing || await onCreateTag(name);
      setDraft(current => current.tags.some(item => item.id === tag.id) ? current : { ...current, tags: [...current.tags, tag] });
      setTagName("");
      setTagEditorOpen(false);
    } finally {
      setTagBusy(false);
    }
  };
  return <aside className="detail-pane">
    <div className="detail-toolbar"><button type="button" title="关闭详情" onClick={onClose}><PanelRightClose size={18}/></button><div className="detail-heading"><span>任务详情</span><small className={saveState}>{saveState === "saving" ? <><LoaderCircle size={11}/>保存中</> : saveState === "saved" ? <><Check size={11}/>已保存</> : saveState === "error" ? "保存失败" : ""}</small></div><div><button type="button" title="复制创建" onClick={onDuplicate}><Copy size={16}/></button><button type="button" className={draft.is_pinned ? "active" : ""} aria-label="置顶任务" aria-pressed={draft.is_pinned} title={draft.is_pinned ? "取消置顶" : "置顶"} onClick={() => patch("is_pinned", !draft.is_pinned)}><Pin size={16}/></button><button type="button" title="删除" onClick={onDelete}><Trash2 size={16}/></button></div></div>
    <div className="detail-scroll">
      <input className={`detail-title ${draft.title.trim() ? "" : "invalid"}`} aria-invalid={!draft.title.trim()} value={draft.title} onChange={e => patch("title", e.target.value)} />
      <textarea className="description" rows={5} placeholder="添加描述…" value={draft.description} onChange={e => patch("description", e.target.value)} />
      <div className="field-grid">
        <label><span><CalendarDays size={15}/>日期</span><input type="date" value={draft.due_date || ""} onChange={e => patch("due_date", e.target.value || null)}/></label>
        <label><span><Clock3 size={15}/>时间</span><input type="time" value={draft.due_time || ""} onChange={e => setDraft(current => ({ ...current, due_time: e.target.value || null, due_date: e.target.value && !current.due_date ? localDate() : current.due_date }))}/></label>
        <label><span><Flag size={15}/>优先级</span><select value={draft.priority} onChange={e => patch("priority", Number(e.target.value) as Task["priority"])}><option value="4">P4 无</option><option value="3">P3 普通</option><option value="2">P2 较高</option><option value="1">P1 重要</option></select></label>
        <label><span><List size={15}/>列表</span><select value={draft.list_id || ""} onChange={e => patch("list_id", e.target.value || null)}><option value="">收集箱</option>{lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
        <label><span><Clock3 size={15}/>提醒</span><select value={draft.reminder_minutes ?? ""} onChange={e => setDraft(current => { const reminder = e.target.value === "" ? null : Number(e.target.value); return { ...current, reminder_minutes: reminder, due_date: reminder === null ? current.due_date : current.due_date || localDate(), due_time: reminder === null ? current.due_time : current.due_time || "09:00" }; })}><option value="">不提醒</option><option value="0">准时</option><option value="5">提前 5 分钟</option><option value="15">提前 15 分钟</option><option value="30">提前 30 分钟</option><option value="60">提前 1 小时</option><option value="1440">提前 1 天</option></select></label>
        <label><span><Repeat2 size={15}/>重复</span><select value={draft.recurrence || ""} onChange={e => patch("recurrence", e.target.value || null)}><option value="">不重复</option><option value="daily">每天</option><option value="weekdays">工作日</option><option value="weekly">每周</option><option value="monthly">每月</option><option value="yearly">每年</option></select></label>
      </div>
      <section className="detail-section tag-section"><header><span>标签</span><button type="button" className={tagEditorOpen ? "active" : ""} aria-expanded={tagEditorOpen} onClick={() => setTagEditorOpen(open => !open)}><Plus size={14}/>{tagEditorOpen ? "收起" : "添加"}</button></header>{tagEditorOpen && <div className="tag-editor"><div className="tag-editor-input"><TagIcon size={14}/><input autoFocus value={tagName} placeholder="搜索或创建标签" onChange={e => setTagName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void submitTag(); } if (e.key === "Escape") setTagEditorOpen(false); }}/>{tagName && <button type="button" title="清空" onClick={() => setTagName("")}><X size={13}/></button>}</div><div className="tag-suggestions">{matchingTags.map(tag => <button type="button" key={tag.id} onClick={() => void submitTag(tag.name)}><TagIcon size={12}/><span>{tag.name}</span><Plus size={12}/></button>)}{tagName.trim() && !allTags.some(tag => tag.name.toLowerCase() === tagName.trim().toLowerCase()) && <button type="button" className="create-tag" disabled={tagBusy} onClick={() => void submitTag()}>{tagBusy ? <LoaderCircle size={12}/> : <Plus size={12}/>}创建“{tagName.trim()}”</button>}{!tagName.trim() && !matchingTags.length && <small>输入名称创建第一个标签</small>}</div></div>}<div className="tag-chips">{draft.tags.map(t => <button type="button" key={t.id} title={`移除标签 ${t.name}`} onClick={() => patch("tags", draft.tags.filter(x => x.id !== t.id))}>#{t.name}<X size={11}/></button>)}{!draft.tags.length && !tagEditorOpen && <small>暂无标签</small>}</div></section>
      <section className="detail-section"><header><span>子任务</span><button type="button" onClick={addSubtask}><Plus size={14}/>添加</button></header><div className="subtasks">{draft.subtasks.map((sub, i) => <div key={sub.id}><button type="button" title={sub.completed ? "标记为未完成" : "标记为完成"} onClick={() => patch("subtasks", draft.subtasks.map((x, j) => j === i ? {...x, completed: !x.completed} : x))}>{sub.completed ? <CheckCircle2 size={16}/> : <Circle size={16}/>}</button><input className={sub.completed ? "done" : ""} autoFocus={!sub.title} placeholder="子任务内容" value={sub.title} onChange={e => patch("subtasks", draft.subtasks.map((x, j) => j === i ? {...x, title: e.target.value} : x))}/><button type="button" title="删除子任务" onClick={() => patch("subtasks", draft.subtasks.filter((_, j) => j !== i))}><X size={14}/></button></div>)}</div></section>
      <div className="created-at">创建于 {new Date(draft.created_at).toLocaleString("zh-CN")}</div>
    </div>
  </aside>;
}

function ListEditorDialog({ lists, onClose, onCreate }: {
  lists: TaskList[]; onClose: () => void; onCreate: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();
  const duplicate = lists.some(list => list.name === trimmed);
  const submit = async () => {
    if (!trimmed) { setError("请输入列表名称"); return; }
    if (duplicate) { setError("列表名称已存在"); return; }
    setBusy(true);
    try { await onCreate(trimmed); onClose(); }
    catch (caught) { setError(String(caught).replace(/^Error:\s*/, "")); setBusy(false); }
  };
  return <div className="modal-backdrop center" onMouseDown={onClose}>
    <div className="list-dialog" role="dialog" aria-labelledby="list-editor-title" onMouseDown={e => e.stopPropagation()}>
      <header>
        <div className="list-dialog-icon"><List size={18}/></div>
        <div><h2 id="list-editor-title">新建列表</h2><p>把同一类任务放在一起</p></div>
        <button type="button" title="关闭" onClick={onClose}><X size={16}/></button>
      </header>
      <div className="list-preview">
        <span className={`list-dot c${lists.length % 5}`}/>
        <span className={trimmed ? "" : "placeholder"}>{trimmed || "未命名列表"}</span>
      </div>
      <label>
        <span>名称</span>
        <input autoFocus maxLength={32} value={name} placeholder="例如：工作、购物、学习" aria-invalid={!!error || duplicate} onChange={e => { setName(e.target.value); setError(""); }} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void submit(); } if (e.key === "Escape") onClose(); }}/>
      </label>
      {(error || duplicate) && <small className="list-dialog-error">{error || "这个名称已经用过了"}</small>}
      <footer>
        <button type="button" onClick={onClose}>取消</button>
        <button type="button" className={`primary ${busy ? "busy" : ""}`} disabled={!trimmed || duplicate || busy} onClick={() => void submit()}>{busy ? <LoaderCircle size={14}/> : <Plus size={14}/>}创建</button>
      </footer>
    </div>
  </div>;
}

function ListDeleteDialog({ list, onClose, onConfirm }: { list: TaskList; onClose: () => void; onConfirm: (list: TaskList) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try { await onConfirm(list); }
    catch { setBusy(false); }
  };
  return <div className="modal-backdrop center" onMouseDown={onClose}>
    <div className="list-dialog" role="dialog" aria-labelledby="list-delete-title" onMouseDown={e => e.stopPropagation()}>
      <header>
        <div className="list-dialog-icon danger"><Trash2 size={17}/></div>
        <div><h2 id="list-delete-title">删除列表</h2><p>这个操作不会删除任务</p></div>
        <button type="button" title="关闭" onClick={onClose}><X size={16}/></button>
      </header>
      <p className="list-delete-copy">删除「{list.name}」后，其中的任务会移到收集箱。</p>
      <footer>
        <button type="button" autoFocus onClick={onClose}>取消</button>
        <button type="button" className={`danger ${busy ? "busy" : ""}`} disabled={busy} onClick={() => void submit()}>{busy ? <LoaderCircle size={14}/> : <Trash2 size={14}/>}删除列表</button>
      </footer>
    </div>
  </div>;
}

function SearchDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (t: Task) => void }) {
  const [query, setQuery] = useState(""); const [results, setResults] = useState<Task[]>([]);
  useEffect(() => { if (!open) return; const timer = setTimeout(() => void taskApi.query({ view: "search", search: query, limit: 50 }).then(setResults), 120); return () => clearTimeout(timer); }, [open, query]);
  if (!open) return null;
  return <div className="modal-backdrop" onMouseDown={onClose}><div className="search-dialog" onMouseDown={e => e.stopPropagation()}><div className="search-box"><Search size={20}/><input autoFocus placeholder="搜索任务、描述、列表或标签…" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === "Escape" && onClose()}/><kbd>Esc</kbd></div><div className="search-results">{results.map(t => <button key={t.id} onClick={() => { onPick(t); onClose(); }}><Circle size={15}/><span>{t.title}<small>{t.list_name || "收集箱"}{t.due_date ? ` · ${relativeDate(t.due_date)}` : ""}</small></span></button>)}{query && !results.length && <p>没有找到相关任务</p>}</div></div></div>;
}

function SettingsDialog({ open: visible, onClose, theme, setTheme, onDataMoved }: { open: boolean; onClose: () => void; theme: string; setTheme: (v: string) => void; onDataMoved: () => void }) {
  const [tab, setTab] = useState("外观"); const tabs = ["外观", "快捷键", "数据", "关于"];
  const [dataLocation, setDataLocation] = useState("");
  const [locationState, setLocationState] = useState<"loading" | "idle" | "moving" | "success" | "error">("loading");
  const [locationMessage, setLocationMessage] = useState("");
  const [importState, setImportState] = useState<"idle" | "importing" | "success" | "error">("idle");
  const [importMessage, setImportMessage] = useState("");
  const importInputRef = useRef<HTMLInputElement>(null);
  const pendingImportFormat = useRef<ImportFormat>("json");
  useEffect(() => {
    if (!visible) return;
    setLocationState("loading"); setLocationMessage("");
    setImportState("idle"); setImportMessage("");
    void taskApi.dataLocation().then(path => { setDataLocation(path); setLocationState("idle"); }).catch(error => { setLocationState("error"); setLocationMessage(String(error)); });
  }, [visible]);
  const exportFile = async (format: "json" | "csv" | "markdown") => {
    const content = await taskApi.export(format); const ext = format === "markdown" ? "md" : format;
    if (isTauri()) { const path = await save({ defaultPath: `Task-export.${ext}`, filters: [{ name: format.toUpperCase(), extensions: [ext] }] }); if (path) await writeTextFile(path, content); }
    else { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([content])); a.download = `Task-export.${ext}`; a.click(); }
  };
  const importFromContent = async (content: string, format: ImportFormat) => {
    setImportState("importing"); setImportMessage("");
    try {
      const items = parseImportContent(content, format);
      if (!items.length) throw new Error("文件中没有可导入的任务");
      const result = await taskApi.importTasks(items);
      if (!result.imported) throw new Error(result.errors[0] || "没有任务被导入");
      setImportState("success");
      setImportMessage(`成功导入 ${result.imported} 个任务${result.skipped ? `，跳过 ${result.skipped} 个` : ""}`);
      onDataMoved();
    } catch (error) {
      setImportState("error");
      setImportMessage(String(error).replace(/^Error:\s*/, ""));
    }
  };
  const importFile = async (format: ImportFormat) => {
    if (importState === "importing") return;
    const ext = format === "markdown" ? "md" : format;
    if (isTauri()) {
      const path = await open({
        multiple: false,
        title: "选择要导入的任务文件",
        filters: [{ name: format.toUpperCase(), extensions: format === "markdown" ? ["md", "markdown"] : [ext] }]
      });
      if (!path || Array.isArray(path)) return;
      await importFromContent(await readTextFile(path), format);
      return;
    }
    pendingImportFormat.current = format;
    if (importInputRef.current) {
      importInputRef.current.accept = format === "json" ? ".json,application/json" : format === "csv" ? ".csv,text/csv" : ".md,.markdown,text/markdown";
      importInputRef.current.value = "";
      importInputRef.current.click();
    }
  };
  const handleImportInput = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const format = detectImportFormat(file.name) || pendingImportFormat.current;
    await importFromContent(await file.text(), format);
    event.target.value = "";
  };
  const chooseDataLocation = async () => {
    if (!isTauri() || locationState === "moving") return;
    const selected = await open({ directory: true, multiple: false, title: "选择 Task 数据文件夹" });
    if (!selected || Array.isArray(selected) || selected === dataLocation) return;
    if (!confirm(`将数据库和现有自动备份迁移到：\n${selected}\n\n迁移成功后会删除原位置的数据文件。确定继续吗？`)) return;
    setLocationState("moving"); setLocationMessage("");
    try {
      const actualPath = await taskApi.moveDataLocation(selected);
      setDataLocation(actualPath); setLocationState("success"); setLocationMessage("数据已迁移，后续启动将使用此位置。"); onDataMoved();
    } catch (error) {
      setLocationState("error"); setLocationMessage(String(error));
    }
  };
  if (!visible) return null;
  return <div className="modal-backdrop" onMouseDown={onClose}><div className="settings-dialog" onMouseDown={e => e.stopPropagation()}><aside>{tabs.map(t => <button key={t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{t}</button>)}</aside><section><header><h2>{tab}</h2><button onClick={onClose}><X size={18}/></button></header>
    {tab === "外观" && <div className="settings-group"><h3>主题</h3><div className="theme-options"><button className={theme === "light" ? "active" : ""} onClick={() => setTheme("light")}><Sun/>浅色</button><button className={theme === "dark" ? "active" : ""} onClick={() => setTheme("dark")}><Moon/>深色</button><button className={theme === "system" ? "active" : ""} onClick={() => setTheme("system")}><Settings/>跟随系统</button></div></div>}
    {tab === "快捷键" && <div className="shortcut-list">{[["快速添加","Ctrl + Alt + T"],["切换 Mini 模式","Ctrl + Shift + M"],["新建任务","Ctrl + N"],["搜索","Ctrl + K"],["今天","Ctrl + 1"],["收集箱","Ctrl + 2"],["即将到来","Ctrl + 3"]].map(x => <div key={x[0]}><span>{x[0]}</span><kbd>{x[1]}</kbd></div>)}</div>}
    {tab === "数据" && <div className="data-settings">
      <div className="settings-group"><h3>数据存储位置</h3><p>数据库和自动备份都保存在此文件夹。可以迁移到其他磁盘，Task 会在切换后继续使用新位置。</p><div className="data-location-card"><HardDrive size={18}/><div><span>当前文件夹</span><code title={dataLocation}>{locationState === "loading" ? "正在读取…" : dataLocation}</code></div><button disabled={!isTauri() || locationState === "loading" || locationState === "moving"} onClick={() => void chooseDataLocation()}>{locationState === "moving" ? <LoaderCircle size={14}/> : <FolderOpen size={14}/>} {locationState === "moving" ? "迁移中" : "更改位置"}</button></div>{locationMessage && <div className={`data-location-message ${locationState}`}>{locationState === "success" && <Check size={13}/>}<span>{locationMessage}</span></div>}<small className="data-location-note">首次启动默认使用系统应用数据目录，更新或重装后数据仍会保留；旧版本若数据在安装目录 TaskData 下，启动时会自动迁移。迁移时会先创建并验证完整副本。</small></div>
      <div className="settings-group import-group"><h3>导入任务</h3><p>支持导入 JSON、CSV、Markdown 三种导出格式。导入时会自动创建缺失的列表和标签，并与现有任务合并。</p><div className="export-buttons"><button disabled={importState === "importing"} onClick={() => void importFile("json")}>{importState === "importing" ? <LoaderCircle size={15}/> : <Upload size={15}/>}JSON</button><button disabled={importState === "importing"} onClick={() => void importFile("csv")}>{importState === "importing" ? <LoaderCircle size={15}/> : <Upload size={15}/>}CSV</button><button disabled={importState === "importing"} onClick={() => void importFile("markdown")}>{importState === "importing" ? <LoaderCircle size={15}/> : <Upload size={15}/>}Markdown</button></div>{importMessage && <div className={`data-location-message ${importState}`}>{importState === "success" && <Check size={13}/>}<span>{importMessage}</span></div>}<input ref={importInputRef} type="file" hidden onChange={event => void handleImportInput(event)}/></div>
      <div className="settings-group export-group"><h3>导出任务</h3><p>你也可以随时导出一份独立的可读副本。</p><div className="export-buttons"><button onClick={() => void exportFile("json")}><Download size={15}/>JSON</button><button onClick={() => void exportFile("csv")}><Download size={15}/>CSV</button><button onClick={() => void exportFile("markdown")}><Download size={15}/>Markdown</button></div></div>
    </div>}
    {tab === "关于" && <div className="about"><img className="brand-mark large" src={taskMark} alt=""/><h2>Task</h2><p>Version 0.1.0</p><small>A tiny task manager for desktop.</small></div>}
  </section></div></div>;
}

function MainApp() {
  const [view, setView] = useState<ViewKey>("today"); const [tasks, setTasks] = useState<Task[]>([]);
  const [lists, setLists] = useState<TaskList[]>([]); const [tags, setTags] = useState<Tag[]>([]);
  const [selected, setSelected] = useState<Task | null>(null); const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<Overview>({ pending_today: 0, completed_today: 0, overdue: 0 });
  const [searchOpen, setSearchOpen] = useState(false); const [settingsOpen, setSettingsOpen] = useState(false);
  const [listEditorOpen, setListEditorOpen] = useState(false); const [listToDelete, setListToDelete] = useState<TaskList | null>(null);
  const [recentTemplates, setRecentTemplates] = useState<TaskTemplate[]>([]);
  const [theme, setThemeState] = useState("system"); const [mini, setMini] = useState(false); const [sticky, setSticky] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: DropPosition } | null>(null);
  const addTaskInputRef = useRef<HTMLInputElement>(null);
  const preMiniSize = useRef<LogicalSize | null>(null);
  const preStickySize = useRef<LogicalSize | null>(null);

  const load = useCallback(async () => { setLoading(true); try { const [rows, info] = await Promise.all([taskApi.query({ view, limit: 50 }), taskApi.overview()]); setTasks(rows); setHasMore(rows.length === 50); setOverview(info); } finally { setLoading(false); } }, [view]);
  const changeView = useCallback((next: ViewKey) => { setSelected(null); setView(next); }, []);
  useEffect(() => {
    if (!isTauri()) return;
    let stop: (() => void) | undefined;
    void listen("tasks-changed", () => void load()).then(unlisten => { stop = unlisten; });
    return () => stop?.();
  }, [load]);
  useEffect(() => { void Promise.all([taskApi.lists().then(setLists), taskApi.tags().then(setTags), taskApi.setting("theme").then(v => v && setThemeState(v)), loadRecentTemplates().then(setRecentTemplates)]); }, []);
  const refreshTemplates = useCallback(() => { void loadRecentTemplates().then(setRecentTemplates); }, []);
  const createFromInput = useCallback(async (input: TaskInput) => {
    const created = await taskApi.create(input);
    await rememberTaskTemplate(input);
    refreshTemplates();
    setSelected(created);
    await load();
    return created;
  }, [load, refreshTemplates]);
  const duplicateTask = useCallback(async (task: Task) => { await createFromInput(duplicateFromTask(task)); }, [createFromInput]);
  const reuseTemplate = useCallback(async (template: TaskTemplate) => { await createFromInput(templateToInput(template)); }, [createFromInput]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => { const dark = theme === "dark" || (theme === "system" && media.matches); document.documentElement.dataset.theme = dark ? "dark" : "light"; };
    apply(); media.addEventListener("change", apply); return () => media.removeEventListener("change", apply);
  }, [theme]);
  const setTheme = (v: string) => { setThemeState(v); void taskApi.setSetting("theme", v); };
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { const typing = ["INPUT","TEXTAREA","SELECT"].includes((e.target as HTMLElement).tagName); if (e.ctrlKey && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen(true); } if (e.ctrlKey && e.key.toLowerCase() === "n") { e.preventDefault(); if (view === "completed" || view === "trash") changeView("today"); setTimeout(() => addTaskInputRef.current?.focus(), 0); } if (e.ctrlKey && e.key === "1") changeView("today"); if (e.ctrlKey && e.key === "2") changeView("inbox"); if (e.ctrlKey && e.key === "3") changeView("upcoming"); if (e.key === "Escape") { setSearchOpen(false); setSettingsOpen(false); setListEditorOpen(false); setListToDelete(null); } if (!typing && e.key === "Delete" && selected && view !== "trash") void remove(selected.id); };
    addEventListener("keydown", handler); return () => removeEventListener("keydown", handler);
  }, [changeView, selected, view]);
  const remove = async (id: string) => { await taskApi.remove(id); setSelected(null); await load(); };
  const title = view.startsWith("list:") ? lists.find(l => l.id === view.slice(5))?.name || "列表" : view.startsWith("tag:") ? `#${tags.find(t => t.id === view.slice(4))?.name || "标签"}` : viewMeta[view].title;
  const subtitle = viewMeta[view]?.subtitle || `${tasks.length} 个任务`;
  const toggleMini = async () => {
    const next = !mini;
    if (isTauri()) {
      const window = getCurrentWindow();
      try {
        if (next) {
          const [physicalSize, scaleFactor] = await Promise.all([window.innerSize(), window.scaleFactor()]);
          preMiniSize.current = physicalSize.toLogical(scaleFactor);
          await window.setMinSize(new LogicalSize(360, 360));
          await window.setAlwaysOnTop(true);
          await window.setSize(new LogicalSize(430, 560));
        } else {
          await window.setAlwaysOnTop(false);
          await window.setSize(preMiniSize.current || new LogicalSize(1120, 720));
          await window.setMinSize(new LogicalSize(680, 480));
          preMiniSize.current = null;
        }
      } catch (error) {
        console.error("Failed to resize mini window", error);
      }
    }
    setMini(next);
    if (next) window.setTimeout(() => addTaskInputRef.current?.focus(), 80);
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        void toggleMini();
      }
    };
    addEventListener("keydown", handler);
    return () => removeEventListener("keydown", handler);
  }, [mini]);
  const toggleSticky = async () => {
    const next = !sticky;
    if (next && (view === "completed" || view === "trash")) changeView("today");
    if (isTauri()) {
      const window = getCurrentWindow();
      try {
        if (next) {
          const [physicalSize, scaleFactor] = await Promise.all([window.innerSize(), window.scaleFactor()]);
          preStickySize.current = physicalSize.toLogical(scaleFactor);
          await window.setMinSize(new LogicalSize(240, 140));
          await window.setDecorations(false);
          await window.setAlwaysOnTop(true);
          await window.setSize(new LogicalSize(300, 320));
        } else {
          await window.setDecorations(true);
          await window.setMinSize(new LogicalSize(360, 360));
          await window.setSize(preStickySize.current || new LogicalSize(430, 560));
          preStickySize.current = null;
        }
      } catch (error) {
        console.error("Failed to resize sticky window", error);
      }
    }
    setSticky(next);
  };
  const addList = async (name: string) => { const list = await taskApi.createList(name); setLists(x => [...x, list]); changeView(`list:${list.id}`); };
  const deleteList = async (list: TaskList) => { await taskApi.deleteList(list.id); setLists(x => x.filter(item => item.id !== list.id)); if (view === `list:${list.id}`) changeView("inbox"); setListToDelete(null); await load(); };
  const createTag = async (name: string) => { const tag = await taskApi.createTag(name); setTags(x => x.some(item => item.id === tag.id) ? x : [...x, tag]); return tag; };
  const startTaskDrag = (task: Task, event: DragEvent<HTMLElement>) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/task-id", task.id);
    setDraggedId(task.id); setDropTarget(null);
  };
  const overTaskDrag = (task: Task, event: DragEvent<HTMLDivElement>) => {
    if (!draggedId || draggedId === task.id) return;
    event.preventDefault(); event.dataTransfer.dropEffect = "move";
    const bounds = event.currentTarget.getBoundingClientRect();
    const position: DropPosition = event.clientY >= bounds.top + bounds.height / 2 ? "after" : "before";
    if (dropTarget?.id !== task.id || dropTarget.position !== position) setDropTarget({ id: task.id, position });
  };
  const endTaskDrag = () => { setDraggedId(null); setDropTarget(null); };
  const moveTask = async (target: Task, position: DropPosition) => {
    if (!draggedId || draggedId === target.id) return endTaskDrag();
    const dragged = tasks.find(task => task.id === draggedId);
    if (!dragged) return endTaskDrag();
    const withoutDragged = tasks.filter(task => task.id !== dragged.id);
    const targetIndex = withoutDragged.findIndex(task => task.id === target.id);
    if (targetIndex < 0) return endTaskDrag();
    const insertIndex = targetIndex + (position === "after" ? 1 : 0);
    const beforePriority = withoutDragged[insertIndex - 1]?.priority;
    const afterPriority = withoutDragged[insertIndex]?.priority;
    const nextPriority = insertIndex === 0 ? 1 : insertIndex === withoutDragged.length ? 4 : beforePriority === afterPriority ? beforePriority : Math.round(((beforePriority || 1) + (afterPriority || 4)) / 2);
    const reordered = [...withoutDragged];
    reordered.splice(insertIndex, 0, { ...dragged, priority: nextPriority as Task["priority"] });
    const optimistic = reordered.map((task, sort_order) => ({ ...task, sort_order }));
    const previous = tasks;
    setTasks(optimistic);
    setSelected(current => current?.id === dragged.id ? { ...current, priority: nextPriority as Task["priority"], sort_order: insertIndex } : current);
    endTaskDrag();
    try {
      await taskApi.reorder(optimistic.map(task => task.id), dragged.id, nextPriority);
    } catch (error) {
      setTasks(previous); alert(`调整优先级失败：${String(error)}`);
    }
  };
  const dropTask = (task: Task, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const position = dropTarget?.id === task.id ? dropTarget.position : "before";
    void moveTask(task, position);
  };
  const row = (task: Task) => <TaskRow key={task.id} task={task} active={selected?.id === task.id} trash={view === "trash"} dragging={draggedId === task.id} dropPosition={dropTarget?.id === task.id ? dropTarget.position : null} onDragStart={event => startTaskDrag(task, event)} onDragOver={event => overTaskDrag(task, event)} onDrop={event => dropTask(task, event)} onDragEnd={endTaskDrag} onSelect={() => setSelected(task)} onToggle={async () => { await taskApi.complete(task.id); if (selected?.id === task.id) setSelected(null); await load(); }} onDuplicate={() => void duplicateTask(task)} onDelete={() => void remove(task.id)} onRestore={async () => { await taskApi.restore(task.id); setSelected(null); await load(); }} onPurge={async () => { if (confirm("永久删除后无法恢复，确定继续吗？")) { await taskApi.purge(task.id); setSelected(null); await load(); } }}/>;
  const completeStickyTask = async (task: Task) => { await taskApi.complete(task.id); await load(); };

  if (sticky) return <StickyTasks title={title} tasks={tasks} loading={loading} draggedId={draggedId} dropTarget={dropTarget} onExit={() => void toggleSticky()} onComplete={task => void completeStickyTask(task)} onDragStart={startTaskDrag} onDragOver={overTaskDrag} onDrop={dropTask} onDragEnd={endTaskDrag}/>;
  return <div className={`app ${mini ? "mini" : ""}`}>
    {!mini && <Sidebar view={view} setView={changeView} lists={lists} tags={tags} overview={overview} onAddList={() => setListEditorOpen(true)} onDeleteList={setListToDelete} onSettings={() => setSettingsOpen(true)}/>}
    <main className="main-pane">
      <header className="page-header">
        <div>{mini && <span className="mini-label">Task · </span>}<h1>{title}</h1><p>{subtitle}</p></div>
        <div className="header-actions"><button title="搜索 (Ctrl+K)" onClick={() => setSearchOpen(true)}><Search size={18}/></button>{mini && <button title="便签模式" onClick={() => void toggleSticky()}><StickyNote size={17}/></button>}<button title={mini ? "退出 Mini 模式" : "Mini 模式"} onClick={() => void toggleMini()}><Menu size={18}/></button></div>
      </header>
      {view !== "completed" && view !== "trash" && <AddTask view={view} lists={lists} mini={mini} inputRef={addTaskInputRef} recentTemplates={recentTemplates} onCreated={() => void load()} onReuseTemplate={template => void reuseTemplate(template)} onTemplatesChange={refreshTemplates}/>}
      <div className="task-list">
        {loading ? <div className="loading"><span/><span/><span/></div> : !tasks.length ? <div className="empty"><CheckCircle2 size={34}/><h3>{view === "today" ? "今天没有任务" : "这里还是空的"}</h3><p>{view === "today" ? "享受一下没有待办的感觉。" : "添加一个任务，让事情开始流动。"}</p></div> : <>
          <section><div className="group-title"><span>{view === "today" ? "今天 · 按优先级" : title}</span><em>{tasks.length}</em></div>{tasks.map(row)}</section>
          {hasMore && <button className="load-more" onClick={async () => { const next = await taskApi.query({ view, limit: 50, offset: tasks.length }); setTasks(x => [...x, ...next]); setHasMore(next.length === 50); }}>加载更多</button>}
        </>}
      </div>
      {view === "today" && !mini && <footer className="today-stats"><span><strong>{overview.completed_today}</strong> 今日完成</span><span><strong>{overview.pending_today}</strong> 仍待完成</span></footer>}
    </main>
    {selected && !mini && view !== "trash" && <DetailPane task={selected} lists={lists} allTags={tags} onClose={() => setSelected(null)} onSaved={saved => { const overviewChanged = selected.due_date !== saved.due_date; setSelected(saved); setTasks(rows => (taskMatchesView(saved, view) ? rows.map(task => task.id === saved.id ? saved : task) : rows.filter(task => task.id !== saved.id)).sort(compareTaskOrder)); if (overviewChanged) void taskApi.overview().then(setOverview); }} onDelete={() => void remove(selected.id)} onDuplicate={() => void duplicateTask(selected)} onCreateTag={createTag}/>}
    {listEditorOpen && <ListEditorDialog lists={lists} onClose={() => setListEditorOpen(false)} onCreate={addList}/>}
    {listToDelete && <ListDeleteDialog list={listToDelete} onClose={() => setListToDelete(null)} onConfirm={deleteList}/>}
    <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} onPick={task => { setView(task.status === "completed" ? "completed" : "all"); setSelected(task); }}/>
    <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} theme={theme} setTheme={setTheme} onDataMoved={() => { setSelected(null); void Promise.all([load(), taskApi.lists().then(setLists), taskApi.tags().then(setTags)]); }}/>
  </div>;
}

export default function App() {
  if (currentLabel === "quick") return <QuickAdd/>;
  if (currentLabel === "reminder") return <ReminderPopup/>;
  return <MainApp/>;
}
