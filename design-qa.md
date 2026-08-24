# Design QA — Task detail pane

- Source visual truth 1: `C:/Users/Admin/AppData/Local/Temp/codex-clipboard-37443954-4064-447b-8b03-a881c33a47b4.png`
- Source visual truth 2: `C:/Users/Admin/AppData/Local/Temp/codex-clipboard-b363454b-58ab-4a50-852b-7a9b6a62ab4a.png`
- Implementation screenshot, detail: `D:/MyCode/Task/design-qa-detail.png`
- Implementation screenshot, tag editor: `D:/MyCode/Task/design-qa-tag-editor.png`
- Focused comparison, detail: `D:/MyCode/Task/design-qa-detail-comparison.png`
- Focused comparison, tag editor: `D:/MyCode/Task/design-qa-tag-comparison.png`
- Viewport: 1120 × 720 CSS px
- Pixel dimensions: sources 349 × 576 px and 682 × 275 px; implementation captures 1120 × 720 px
- Density normalization: browser `deviceScaleFactor` 1; comparisons use native pixels and same-height focused crops
- State: light theme, Today view, selected task “写学习日志”; P1 priority, monthly recurrence, 09:00 time, 30-minute reminder, one tag and one subtask

## Full-view comparison evidence

The full browser capture verifies that the 360 px detail pane remains inside the 720 px application viewport and the main task list remains usable. The detail pane is now independently scrollable instead of increasing the application height. The toolbar, title, description, six metadata rows, tags, subtasks, and created timestamp retain the existing application hierarchy.

## Focused region comparison evidence

The side-by-side detail comparison shows corrected single-row metadata controls, consistent icons, full-width click targets, clearer spacing, and aligned values. The tag comparison shows that the browser-native blocking prompt has been replaced by an inline editor inside the detail pane, with search/create input, existing tag chips, a visible create action, and Escape/collapse behavior.

## Required fidelity surfaces

- Fonts and typography: the existing Inter / Noto Sans SC / Microsoft YaHei stack is preserved. Detail title weight, metadata labels, values, helper copy, and save status use the established hierarchy without wrapping controls onto extra rows.
- Spacing and layout rhythm: pane width is 360–388 px, toolbar is 58 px, metadata rows are 45 px, and internal scroll height is constrained to the remaining viewport. Root and application overflow no longer shift the whole interface when an input receives focus.
- Colors and visual tokens: the existing surface, sidebar, border, hover, active, accent-soft, muted, faint, and danger tokens are reused in light and dark themes.
- Image quality and asset fidelity: this screen has no raster imagery. Flag and repeat glyphs are replaced with matching Lucide icons instead of text-symbol approximations.
- Copy and content: existing task copy is preserved. Reminder copy remains concise, and the inline tag editor uses “搜索或创建标签” and a contextual “创建” action.

## Findings

No actionable P0, P1, or P2 issues remain for the requested detail-pane scope.

## Comparison history

1. Baseline P1 — interaction region escaped the viewport: the detail pane expanded to about 894 px in a 720 px window, while focusing the tag input programmatically scrolled `#root` by 170 px. Lower controls could be outside the visible hit area and the whole interface appeared to jump.
2. Fix: constrained `.app` and `.detail-pane`, added `min-height: 0`, made `.detail-scroll` the only vertical scroll owner, and changed `#root` to `overflow: clip`. Post-fix measurements are pane height 720 px, root scroll 0, and internal detail scroll only.
3. Baseline P2 — malformed metadata grid: priority and recurrence labels contained separate text nodes, producing three grid children and pushing selects onto a second row.
4. Fix: normalized every field to one label span plus one control, increased the value-column click target to 32 px, and used consistent Lucide icons. Post-fix comparison shows all six fields on one aligned row each.
5. Baseline P2 — native tag prompt: adding a tag opened a blocking `tauri.localhost` browser prompt that did not match the application and interrupted interaction.
6. Fix: replaced the prompt with a non-blocking inline tag editor supporting filtering, existing-tag selection, creation, clearing, Enter, Escape, and removal chips. Browser verification confirms no JavaScript dialog opens.
7. Baseline P2 — overlapping auto-saves: successive detail changes could start stale concurrent writes and each save queried overview counts, causing avoidable work and stale completion updates.
8. Fix: detail saves are now debounced, revision-guarded, and serialized. The parent only refreshes overview counts when the due date changes. Rapid P3 → P2 → P1 edits persisted the final P1 value after reload.
9. Interaction verification: priority, recurrence, reminder, pin, tag creation, tag removal surface, subtask creation/editing, detail close, and internal scrolling were exercised. Reminder selection automatically supplies a usable 09:00 time when needed. The browser console reports no errors or warnings.

## Follow-up polish

No P3 polish is required for this scoped fix.

final result: passed
