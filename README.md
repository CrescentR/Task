# Task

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

```powershell
npm run tauri build
```

## 已实现

- 今天、收集箱、即将到来、全部、已完成与回收站视图
- 任务 CRUD、优先级、日期时间、列表、标签、子任务、提醒与重复任务
- 本地自然语言日期解析与全局快捷添加（`Ctrl + Alt + T`）
- 实时搜索、详情自动保存、Mini 模式、浅色/深色主题
- SQLite WAL、事务、Migration、软删除、分页与 JSON/CSV/Markdown 导出
- 系统托盘、单实例、本地通知、每日自动备份（保留 7 份）

数据目录为 `%APPDATA%/com.task.desktop`。应用不依赖账号、服务端或互联网。
