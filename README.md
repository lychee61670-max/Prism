<div align="center">
  <a href="./assets/prod/logo.svg">
    <img src="./assets/prod/t3-black-web-icon-192x192.png" width="88" height="88" alt="Prism" />
  </a>

  <h1>Prism</h1>

  <p><strong>面向零基础新手与全能创作者的开源 AI 助手工作台</strong></p>
  <p><sub>An open-source AI workspace by <strong>Hylexfonder</strong> — built for effortless creation, automation, and coding.</sub></p>

  <p>
    <a href="https://github.com/lychee61670-max/Prism/releases">
      <img src="https://img.shields.io/github/v/release/lychee61670-max/Prism?include_prereleases&style=flat-square&label=Release&color=111827" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Web-1f2937?style=flat-square" alt="Platforms" />
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-2563eb?style=flat-square" alt="MIT License" />
    </a>
    <a href="https://github.com/lychee61670-max/Prism/stargazers">
      <img src="https://img.shields.io/github/stars/lychee61670-max/Prism?style=flat-square&color=111827" alt="GitHub Stars" />
    </a>
    <a href="https://github.com/lychee61670-max/Prism/actions/workflows/build-windows.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/lychee61670-max/Prism/build-windows.yml?style=flat-square&label=Windows%20Build" alt="Windows Build" />
    </a>
  </p>

  <p>
    <a href="#下载与安装">下载与安装</a> &nbsp;·&nbsp;
    <a href="#核心亮点">核心亮点</a> &nbsp;·&nbsp;
    <a href="#支持的-ai-引擎">AI 引擎</a> &nbsp;·&nbsp;
    <a href="#架构概览">架构概览</a> &nbsp;·&nbsp;
    <a href="#本地开发与自行打包">本地开发</a> &nbsp;·&nbsp;
    <a href="./docs/README.md">文档中心</a>
  </p>
</div>

---

**Prism** 是一款开源的桌面端与本地 Web AI 工作台。无论你是否有编程基础，都可以用最自然的中文对话直接指挥本地 AI 助手帮你搭建网页与小工具、整理文件与表格、编写自动化脚本，或完成完整的多文件工程协作。

> [!TIP]
> **第一次接触 AI 编程工具？** 打开 Prism 后可直接使用首页内置的**零基础任务模板**与**《新手功能指南》**，每个关键操作前都会用通俗中文说明「点击后会发生什么」。

## 核心亮点

| 特性                          | 说明                                                                                                        |
| :---------------------------- | :---------------------------------------------------------------------------------------------------------- |
| **简体中文优先 · 零基础友好** | 默认简体中文界面，内置 Git、分支、PR、工作区等专业术语的通俗注释，搭配一键新手模板与操作前影响提示。        |
| **自有订阅直连 · 零加价**     | 不转售 Token、不设中间抽成，直接连接你电脑上已登录的本地 AI 引擎或自定义 API Key，数据留在本地。            |
| **多引擎自由协同**            | 在同一工作台内无缝连接 Codex、Antigravity、DeepSeek 等主流模型与本地 CLI，按任务灵活切换。                  |
| **可视化版本时光机（Git）**   | 内置图形化 Diff 对比、一键保存版本、分支切换与中文引导，修改过程清晰可回溯，告别命令行恐惧。                |
| **全桌面平台 + 本地 Web**     | 提供 macOS、Windows、Linux 桌面客户端与本地浏览器工作台，专注高效率桌面创作（不提供手机或平板端）。         |
| **开放生态 · 隐私优先**       | 支持通过 MCP（Model Context Protocol）扩展外部工具与工作流，移除上游默认遥测，源代码基于 MIT 协议完全开源。 |

## 下载与安装

前往 [**GitHub Releases**](https://github.com/lychee61670-max/Prism/releases) 下载对应平台的最新安装包：

| 平台         | 适用架构                                | 安装包                                            | 说明                               |
| :----------- | :-------------------------------------- | :------------------------------------------------ | :--------------------------------- |
| **macOS**    | Apple Silicon (`arm64`) / Intel (`x64`) | `Prism-arm64.dmg` / `Prism-x64.dmg`               | 下载后双击 `.dmg` 拖入「应用程序」 |
| **Windows**  | 常见 PC (`x64`) / ARM PC (`arm64`)      | `Prism-<版本>-x64.exe` / `Prism-<版本>-arm64.exe` | 下载后双击 `.exe` 安装向导         |
| **Linux**    | `x64`                                   | `AppImage`                                        | 可通过下方源码命令自行打包         |
| **本地 Web** | 任意桌面浏览器                          | 源码启动                                          | 执行 `vp i && vp run dev`          |

> [!NOTE]
> **GitHub Actions 自动打包**：在仓库的 **Actions → Build Windows Desktop** 中点击 **Run workflow**，可按需选择 `x64` / `arm64` / `both` 自动构建 Windows 安装包；推送 `v*` 版本标签时会自动构建并发布到 GitHub Release。

## 支持的 AI 引擎

Prism 本身不绑定单一模型厂商，只需连接至少一个本地已登录的 AI 引擎或 API Key 即可开始使用：

| 引擎             | 接入方式             | 快速准备                                                                                       |
| :--------------- | :------------------- | :--------------------------------------------------------------------------------------------- |
| **Codex**        | 本地 CLI（自有订阅） | 安装 [Codex CLI](https://developers.openai.com/codex/cli) 并执行 `codex login`                 |
| **Antigravity**  | 本地 CLI / ACP       | 在本机完成安装登录后，于 Prism 设置页启用                                                      |
| **DeepSeek**     | API Key 直连         | 在设置页填入 API Key（或配置 `DEEPSEEK_API_KEY`），支持 `deepseek-chat` 与 `deepseek-reasoner` |
| **MCP 外部工具** | Stdio / HTTP MCP     | 在设置页按需接入外部 MCP Server，扩展搜索、文档与自动化能力                                    |

更多引擎与环境配置说明见 [docs/user/install.md](./docs/user/install.md)。

## 零基础开箱场景

内置 4 类高频新手任务模板，打开即可一键启动对话，无需先学提示词工程：

| 场景                         | Prism 会帮你做什么                                   |
| :--------------------------- | :--------------------------------------------------- |
| **制作网页或小工具**         | 先用 2–3 个简单问题确认想法，再分步搭建并实时预览    |
| **解读并整理文件夹**         | 用通俗中文解释项目结构与文件作用，修改前先向你确认   |
| **安全修改文案、配色与排版** | 保持改动小步可逆，每次编辑前先说明影响范围           |
| **自动化重复任务**           | 批量重命名文件、整理表格、汇总文档并说明安全运行方式 |

## 架构概览

```mermaid
graph LR
  subgraph Client["桌面与浏览器客户端"]
    Desktop["Electron 桌面端<br/>macOS · Windows · Linux"]
    Web["Web 工作台<br/>React · Vite · Tailwind"]
  end

  subgraph Core["本地编排服务 (Node.js + Effect)"]
    Server["WebSocket 编排引擎<br/>事件溯源 · 会话管理 · Diff/Git"]
  end

  subgraph Runtime["本地能力与 AI 引擎"]
    Providers["AI 引擎<br/>Codex · Antigravity · DeepSeek"]
    MCP["MCP 工具链<br/>Stdio / HTTP"]
    Workspace["本地项目目录与 Git 仓库"]
  end

  Desktop --> Server
  Web --> Server
  Server --> Providers
  Server --> MCP
  Server --> Workspace
```

| 目录                      | 职责                                                                      |
| :------------------------ | :------------------------------------------------------------------------ |
| `apps/desktop`            | Electron 桌面端壳层、窗口与原生系统集成、桌面安装包构建                   |
| `apps/web`                | 基于 React + Vite + Tailwind CSS 的共享桌面/浏览器前端界面                |
| `apps/server`             | 基于 Node.js + Effect 的本地 WebSocket 编排引擎、Provider 管理与 Git 驱动 |
| `packages/contracts`      | 跨端共享的 Effect Schema 协议与领域契约                                   |
| `packages/client-runtime` | 客户端连接状态、实时同步与核心交互运行时                                  |
| `packages/provider-*`     | 各 AI 引擎的适配器、协议封装与模型定义                                    |

## 本地开发与自行打包

### 1. 本地开发运行

```bash
git clone https://github.com/lychee61670-max/Prism.git
cd Prism
vp i
vp run dev
```

启动后终端会打印本地访问地址与配对链接（默认 Web 端口 `5733`，Server 端口 `13773`），在浏览器中打开即可使用。

### 2. 本地自行打包桌面安装包

**macOS（`.dmg`）：**

```bash
vp i
vp run dist:desktop:dmg:arm64   # Apple Silicon (M 系列芯片)
vp run dist:desktop:dmg:x64     # Intel Mac
```

**Windows（`.exe`，PowerShell）：**

```powershell
git clone -c core.longpaths=true https://github.com/lychee61670-max/Prism.git
cd Prism
vp i
vp run dist:desktop:win:x64     # Intel / AMD 64 位 Windows
vp run dist:desktop:win:arm64   # ARM64 Windows
```

**Linux（`AppImage`）：**

```bash
vp i
vp run dist:desktop:linux
```

打包产物默认输出至仓库根目录下的 `release/` 文件夹。

<details>
<summary>查看本地构建环境前置要求</summary>

- **包管理与任务运行器**：本项目使用 [`vp` (Vite+)](https://vite.plus) 管理依赖与脚本，可通过 `curl -fsSL https://vite.plus | bash` 安装。
- **Node.js**：建议使用 `package.json` 中 `engines.node` 声明的版本（`vp` 会自动处理工具链）。
- **Windows 本地打包额外依赖**：需要安装 Rust、Python 3 与 Visual Studio C++ Build Tools，克隆仓库时请附带 `-c core.longpaths=true`。
- 更多开发与发布指南请查阅 [docs/operations/00_development.md](./docs/operations/00_development.md)。

</details>

## 文档与资源

- [文档索引](./docs/README.md) — 功能手册、架构说明与运维文档
- [安装与环境配置](./docs/user/install.md) — 引擎登录与进阶部署说明
- [本地开发指南](./docs/operations/00_development.md) — 源码调试、测试与构建流程
- [贡献指南](./CONTRIBUTING.md) · [安全策略](./SECURITY.md)

## 开源许可与声明

本仓库源代码基于 [MIT License](./LICENSE) 开源。

> [!IMPORTANT]
> **独立开源分支声明**：Prism 是基于 MIT 协议开源项目 T3 Code 的源代码二次开发与重新设计的独立非官方开源项目，采用全新的 **Prism** 品牌名称、图标与面向中文新手的体验设计，与 T3 Tools, Inc. 无任何官方关联、隶属或背书关系。详见 [TRADEMARK.md](./TRADEMARK.md)。
