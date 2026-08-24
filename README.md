# Task

<<<<<<< HEAD
轻量、离线、本地优先的 Windows 桌面 Todo 工具。技术栈为 Tauri 2、React、TypeScript 与 SQLite。

## 开发启动

```powershell
npm install
npm run tauri dev
```

如果机器的可用内存或分页文件较小，可限制 Rust 为单作业编译：

```powershell
$env:CARGO_BUILD_JOBS='1'
npm run tauri dev
```

## 构建安装包
=======
Task 是一个本地优先的桌面任务管理器，使用 React、TypeScript、Tauri 和 SQLite 构建。任务数据保存在本机，不依赖在线账户。

## 功能

- 今天、收集箱、未来 30 天、全部任务、已完成和回收站视图
- 自定义列表、标签、子任务、优先级和置顶
- 日期、时间、提前提醒以及每天/工作日/每周/每月/每年重复
- 中文自然语言快速录入，例如“明天下午三点开会”
- 全局快捷键 `Ctrl+Alt+T` 打开快速添加窗口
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
>>>>>>> 8416ad4ad1a37964fc39f6b3313d32043b72c7f6

```powershell
npm run tauri build
```

<<<<<<< HEAD
## 已实现

- 今天、收集箱、即将到来、全部、已完成与回收站视图
- 任务 CRUD、优先级、日期时间、列表、标签、子任务、提醒与重复任务
- 本地自然语言日期解析与全局快捷添加（`Ctrl + Alt + T`）
- 实时搜索、详情自动保存、Mini 模式、浅色/深色主题
- SQLite WAL、事务、Migration、软删除、分页与 JSON/CSV/Markdown 导出
- 系统托盘、单实例、本地通知、每日自动备份（保留 7 份）

数据目录为 `%APPDATA%/com.task.desktop`。应用不依赖账号、服务端或互联网。
=======
应用数据库位于 Tauri 的应用数据目录，文件名为 `task.db`；自动备份位于同目录的 `backups` 文件夹。
>>>>>>> 8416ad4ad1a37964fc39f6b3313d32043b72c7f6
