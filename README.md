<div align="center">
  <h1>Relay</h1>

  <p><strong>开源 AI 编程工作台</strong></p>
  <p><sub>An open-source workspace for AI coding agents, by <strong>Hylexfonder</strong>.</sub></p>

  <p>
    <a href="https://github.com/lychee61670-max/Relay/releases">
      <img src="https://img.shields.io/github/v/release/lychee61670-max/Relay?include_prereleases&style=flat-square&label=Release&color=111827" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20Web-1f2937?style=flat-square" alt="Platforms" />
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-MIT-2563eb?style=flat-square" alt="MIT License" />
    </a>
    <a href="https://github.com/lychee61670-max/Relay/stargazers">
      <img src="https://img.shields.io/github/stars/lychee61670-max/Relay?style=flat-square&color=111827" alt="GitHub Stars" />
    </a>
    <a href="https://github.com/lychee61670-max/Relay/actions/workflows/build-desktop.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/lychee61670-max/Relay/build-desktop.yml?style=flat-square&label=Desktop%20Build" alt="Desktop Build" />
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

**Relay** 是一款开源的桌面与本地 Web AI 编程工作台。选定项目目录，连接你自己的 AI 引擎，在对话中描述要完成的任务，再检查代理对代码和文件所做的修改。

## 核心亮点

1. **用本地模型驱动 Codex**：在「设置 → 供应商 → Local Models」填入 Ollama、LM Studio 或 MLX-LM 的 OpenAI 兼容地址，让 Codex 使用本地模型推理，同时保留文件操作和 MCP 工具。
2. **跨平台电脑操控（Computer Use）**：在「设置 → MCP → Computer Use」开启后，代理可在 macOS 和 Windows 上截屏、操作鼠标键盘、打开应用。macOS 需授予屏幕录制和辅助功能权限；Windows 需保持桌面会话解锁。
3. **Windows ↔ Mac 对等远控**：在「设置 → 连接」关联两台装有 Relay 的电脑，再从聊天顶部切换目标机器，在对端开启会话、浏览文件或截取屏幕；也可在对端启用 Computer Use，让代理操作那台电脑。
4. **在线规划 → 本地自动执行 → 在线审查**：在「设置 → 聊天 → 自动本地执行」选定执行机器和本地模型。用在线 Codex 制订计划，确认后由它自动把步骤交给本地模型执行，再回到同一会话审查执行结果。

工作台也支持多引擎接入、项目与会话管理（含[可移植交接](./docs/user/portable-handoffs.md)）、[可视化 Git](./docs/user/source-control.md)、[内置终端](./docs/user/terminal.md)与网页预览，以及 Stdio / HTTP MCP 扩展。

## 下载与安装

前往 [**GitHub Releases**](https://github.com/lychee61670-max/Relay/releases) 下载对应平台的最新安装包：

| 平台         | 适用架构                                | 安装包                                            | 说明                                      |
| :----------- | :-------------------------------------- | :------------------------------------------------ | :---------------------------------------- |
| **macOS**    | Apple Silicon (`arm64`) / Intel (`x64`) | `Relay-arm64.dmg` / `Relay-x64.dmg`（及 `.zip`）  | 下载后双击 `.dmg` 拖入「应用程序」        |
| **Windows**  | 常见 PC (`x64`) / ARM PC (`arm64`)      | `Relay-<版本>-x64.exe` / `Relay-<版本>-arm64.exe` | NSIS 安装包，下载后双击 `.exe` 安装向导   |
| **本地 Web** | 任意桌面浏览器                          | 源码启动                                          | 执行 `vp i && vp run dev`（Linux 见下方） |

> [!NOTE]
> **GitHub Actions 自动打包**：在仓库的 **Actions → Build & Release Desktop**（`build-desktop.yml`）中点击 **Run workflow**，可按需构建 macOS 与 Windows 安装包；推送 `v*` 版本标签时会自动打包并发布到 GitHub Release。如需 Linux `AppImage`，请使用下方本地构建命令。

## 支持的 AI 引擎

Relay 本身不绑定单一模型厂商，只需连接至少一个本地已登录的 AI 引擎或 API Key 即可开始使用：

| 引擎             | 接入方式             | 快速准备                                                                                       |
| :--------------- | :------------------- | :--------------------------------------------------------------------------------------------- |
| **Codex**        | 本地 CLI（自有订阅） | 安装 [Codex CLI](https://developers.openai.com/codex/cli) 并执行 `codex login`                 |
| **Antigravity**  | 本地 CLI / ACP       | 在本机完成安装登录后，于 Relay 设置页启用                                                      |
| **DeepSeek**     | API Key 直连         | 在设置页填入 API Key（或配置 `DEEPSEEK_API_KEY`），支持 `deepseek-chat` 与 `deepseek-reasoner` |
| **MCP 外部工具** | Stdio / HTTP MCP     | 在设置页按需接入外部 MCP Server，扩展搜索、文档与自动化能力                                    |

更多引擎与环境配置说明见 [docs/user/install.md](./docs/user/install.md)。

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
git clone https://github.com/lychee61670-max/Relay.git
cd Relay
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
git clone -c core.longpaths=true https://github.com/lychee61670-max/Relay.git
cd Relay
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
> **独立开源分支声明**：Relay 是基于 MIT 协议开源项目 T3 Code 的源代码开发的独立非官方项目，与 T3 Tools, Inc. 无任何官方关联、隶属或背书关系。详见 [TRADEMARK.md](./TRADEMARK.md)。
