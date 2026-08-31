import { taskApi } from "../services/taskApi";
import type { Task, TaskInput, TaskTemplate } from "../types";
import { localDate } from "./naturalDate";

const TEMPLATE_KEY = "recent_task_templates";
const MAX_TEMPLATES = 12;

function templateSignature(input: TaskInput) {
  return JSON.stringify({
    title: input.title.trim(),
    description: input.description?.trim() ?? "",
    priority: input.priority ?? 4,
    list_id: input.list_id ?? null,
    due_date: input.due_date ?? null,
    due_time: input.due_time ?? null,
    reminder_minutes: input.reminder_minutes ?? null,
    recurrence: input.recurrence ?? null,
    tag_ids: [...(input.tag_ids ?? [])].sort(),
    subtasks: (input.subtasks ?? []).map(sub => sub.title.trim()).filter(Boolean)
  });
}

export function duplicateFromTask(task: Task): TaskInput {
  const today = localDate();
  return {
    title: task.title,
    description: task.description,
    priority: task.priority,
    list_id: task.list_id,
    due_date: task.due_date && task.due_date >= today ? task.due_date : null,
    due_time: task.due_time,
    reminder_minutes: task.reminder_minutes,
    recurrence: task.recurrence,
    is_pinned: false,
    tag_ids: task.tags.map(tag => tag.id),
    subtasks: task.subtasks.filter(sub => sub.title.trim()).map((sub, sort_order) => ({
      id: crypto.randomUUID(),
      title: sub.title.trim(),
      completed: false,
      sort_order
    }))
  };
}

export function templateToInput(template: TaskTemplate): TaskInput {
  const today = localDate();
  return {
    title: template.title,
    description: template.description,
    priority: template.priority,
    list_id: template.list_id,
    due_date: template.due_date && template.due_date >= today ? template.due_date : null,
    due_time: template.due_time,
    reminder_minutes: template.reminder_minutes,
    recurrence: template.recurrence,
    is_pinned: false,
    tag_ids: [...template.tag_ids],
    subtasks: template.subtasks.map((sub, sort_order) => ({
      id: crypto.randomUUID(),
      title: sub.title,
      completed: false,
      sort_order
    }))
  };
}

export function inputToTemplate(input: TaskInput): TaskTemplate {
  return {
    id: crypto.randomUUID(),
    title: input.title.trim(),
    description: input.description?.trim() ?? "",
    priority: input.priority ?? 4,
    list_id: input.list_id ?? null,
    due_date: input.due_date ?? null,
    due_time: input.due_time ?? null,
    reminder_minutes: input.reminder_minutes ?? null,
    recurrence: input.recurrence ?? null,
    tag_ids: [...(input.tag_ids ?? [])],
    subtasks: (input.subtasks ?? []).filter(sub => sub.title.trim()).map(sub => ({ title: sub.title.trim() })),
    used_at: new Date().toISOString()
  };
}

export async function loadRecentTemplates(): Promise<TaskTemplate[]> {
  const raw = await taskApi.setting(TEMPLATE_KEY);
  if (!raw) return [];
  try {
    const items = JSON.parse(raw) as TaskTemplate[];
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

export async function rememberTaskTemplate(input: TaskInput): Promise<void> {
  const title = input.title.trim();
  if (!title) return;
  const signature = templateSignature(input);
  const template = inputToTemplate(input);
  const existing = await loadRecentTemplates();
  const filtered = existing.filter(item => templateSignature(templateToInput(item)) !== signature);
  const next = [template, ...filtered].slice(0, MAX_TEMPLATES);
  await taskApi.setSetting(TEMPLATE_KEY, JSON.stringify(next));
}
