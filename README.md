# Task

Task 是一个本地优先的桌面任务管理器，使用 React、TypeScript、Tauri 和 SQLite 构建。任务数据保存在本机，不依赖在线账户。

## 功能

- 今天、收集箱、未来 30 天、全部任务、已完成和回收站视图
- 自定义列表、标签、子任务、优先级和置顶
- 日期、时间、提前提醒以及每天/工作日/每周/每月/每年重复
- 中文自然语言快速录入，例如“明天下午三点开会”
- 全局快捷键 `Ctrl+Alt+T` 打开快速添加窗口
- `Ctrl+Shift+M` 切换始终置顶的待办小窗，可快速查看、添加和完成今日待办
- 标题、描述、列表和标签搜索（包括已完成任务）
- 浅色、深色及跟随系统主题
- JSON、CSV 和 Markdown 导出
- SQLite 每日自动备份，保留最近 7 份；回收站内容保留 30 天
- 浏览器开发模式使用 `localStorage`，便于调试 UI

## 开发

需要 Node.js、npm、Rust，以及 Tauri 在当前平台要求的系统依赖。

```powershell
npm ci
npm run dev
```

启动桌面应用：

```powershell
npm run tauri dev
```

## 验证与构建

```powershell
npm run build
Set-Location src-tauri
cargo test
cargo clippy --all-targets -- -D warnings
```

生成桌面安装包：

```powershell
npm run tauri build
```

应用数据库位于 Tauri 的应用数据目录，文件名为 `task.db`；自动备份位于同目录的 `backups` 文件夹。
