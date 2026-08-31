import type { ImportTaskItem } from "../types";

export type ImportFormat = "json" | "csv" | "markdown";

function parseCsvRows(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || (ch === "\r" && content[i + 1] === "\n")) {
      row.push(cell); cell = "";
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
      if (ch === "\r") i++;
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    if (row.some(value => value.trim())) rows.push(row);
  }
  return rows;
}

function parseJsonImport(content: string): ImportTaskItem[] {
  const data = JSON.parse(content) as unknown;
  if (!Array.isArray(data)) throw new Error("JSON 文件应包含任务数组");
  return data.map(item => {
    const row = item as Record<string, unknown>;
    return {
      title: String(row.title ?? ""),
      description: String(row.description ?? ""),
      status: row.status === "completed" ? "completed" : "pending",
      priority: Number(row.priority ?? 4),
      list_name: row.list_name ? String(row.list_name) : null,
      due_date: row.due_date ? String(row.due_date) : null,
      due_time: row.due_time ? String(row.due_time) : null,
      reminder_minutes: row.reminder_minutes == null ? null : Number(row.reminder_minutes),
      recurrence: row.recurrence ? String(row.recurrence) : null,
      is_pinned: !!row.is_pinned,
      tag_names: Array.isArray(row.tags) ? row.tags.map(tag => String((tag as { name?: string }).name ?? "")).filter(Boolean) : [],
      subtasks: Array.isArray(row.subtasks)
        ? row.subtasks.map(sub => ({
            title: String((sub as { title?: string }).title ?? ""),
            completed: !!(sub as { completed?: boolean }).completed
          })).filter(sub => sub.title.trim())
        : []
    } satisfies ImportTaskItem;
  });
}

function parseCsvImport(content: string): ImportTaskItem[] {
  const rows = parseCsvRows(content.trim());
  if (rows.length < 2) return [];
  const header = rows[0];
  const index = (names: string[]) => header.findIndex(cell => names.includes(cell.trim()));
  const titleIdx = index(["标题", "title", "Title"]);
  const descIdx = index(["描述", "description", "Description"]);
  const statusIdx = index(["状态", "status", "Status"]);
  const priorityIdx = index(["优先级", "priority", "Priority"]);
  const listIdx = index(["列表", "list", "List"]);
  const dateIdx = index(["日期", "due_date", "Due Date"]);
  const timeIdx = index(["时间", "due_time", "Due Time"]);
  const tagsIdx = index(["标签", "tags", "Tags"]);
  if (titleIdx < 0) throw new Error("CSV 缺少“标题”列");
  return rows.slice(1).map(cols => ({
    title: cols[titleIdx]?.trim() ?? "",
    description: descIdx >= 0 ? cols[descIdx]?.trim() ?? "" : "",
    status: statusIdx >= 0 && cols[statusIdx]?.trim() === "completed" ? "completed" : "pending",
    priority: priorityIdx >= 0 ? Number(cols[priorityIdx] || 4) : 4,
    list_name: listIdx >= 0 ? cols[listIdx]?.trim() || null : null,
    due_date: dateIdx >= 0 ? cols[dateIdx]?.trim() || null : null,
    due_time: timeIdx >= 0 ? cols[timeIdx]?.trim() || null : null,
    tag_names: tagsIdx >= 0 ? cols[tagsIdx]?.split(";").map(tag => tag.trim()).filter(Boolean) ?? [] : []
  }));
}

function parseMarkdownImport(content: string): ImportTaskItem[] {
  const items: ImportTaskItem[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("- [")) continue;
    const match = line.match(/^- \[([ xX])\]\s+(.+)$/);
    if (!match) continue;
    const completed = match[1].toLowerCase() === "x";
    let rest = match[2].trim();
    let description = "";
    const descSplit = rest.split(/\s+[—-]\s+/);
    if (descSplit.length > 1) {
      description = descSplit.slice(1).join(" — ").trim();
      rest = descSplit[0].trim();
    }
    let due_date: string | null = null;
    const dateMatch = rest.match(/\((\d{4}-\d{2}-\d{2})\)\s*$/);
    if (dateMatch) {
      due_date = dateMatch[1];
      rest = rest.slice(0, dateMatch.index).trim();
    }
    if (!rest) continue;
    items.push({ title: rest, description, status: completed ? "completed" : "pending", due_date });
  }
  return items;
}

export function parseImportContent(content: string, format: ImportFormat): ImportTaskItem[] {
  const trimmed = content.trim();
  if (!trimmed) throw new Error("文件内容为空");
  let items: ImportTaskItem[];
  if (format === "json") items = parseJsonImport(trimmed);
  else if (format === "csv") items = parseCsvImport(trimmed);
  else items = parseMarkdownImport(trimmed);
  return items.filter(item => item.title.trim());
}

export function detectImportFormat(filename: string): ImportFormat | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".csv")) return "csv";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  return null;
}
