<p align="center">
  <a href="./assets/prod/logo.svg">
    <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="Prism logo" />
  </a>
</p>

<h1 align="center">Prism</h1>

<p align="center">by <strong>Hylexfonder</strong> · 面向零基础新手与全能创作者的开源 AI 助手工作台</p>

<p align="center">
  <a href="./docs/README.md">文档 / Docs</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#为什么选择-prism">核心特性</a>
</p>

**Prism** 是一款开源的桌面与 Web AI 工作台，让你可以用最自然的方式（无需编程基础）指挥本地的 AI 助手（Claude Code、Codex、Cursor、OpenCode、Grok、Antigravity、Kiro、Pi、Muse Code 等）帮你做网页、整理文件、写自动化工具或协作开发。

## 为什么选择 Prism

- **默认简体中文，零基础友好**：内置通俗中文文案、专业术语注释（如 PR、Git、分支、工作区），在关键操作前提前说明「点击后会发生什么」，并提供首页一键零基础任务模板与《新手功能指南》。
- **使用你自己的 AI 订阅**：Prism 不转售 Token，直接连接你电脑上已登录的 AI 引擎。
- **多模型自由协作**：支持在同一个对话中切换模型，或者让多个 AI 助手协同完成任务。
- **桌面与网页**：支持 macOS、Windows、Linux 和电脑浏览器，不提供手机或平板远程客户端。
- **可视化的版本时光机（Git）**：内置图形化修改对比与版本保存，每一步操作都有清晰中文说明，方便检查修改并保存版本。
- **完全开源**：源代码基于 [MIT 许可证](./LICENSE) 开源。

## 快速开始

### 安装 Windows 桌面版

- **直接下载安装包**：前往 [GitHub Releases](https://github.com/lychee61670-max/Prism/releases) 下载 `Prism-<版本>-x64.exe`（常见 Intel / AMD 电脑）或 `Prism-<版本>-arm64.exe`（ARM Windows 电脑），双击即可安装。
- **通过 GitHub Actions 自动打包**：在仓库的 **Actions → Build Windows Desktop** 中点击 **Run workflow**，选择架构（`x64` / `arm64` / `both`）即可自动构建并下载 `.exe` 安装包；推送 `v*` 标签会自动构建并发布到 GitHub Release。
- **在 Windows 本地自行打包**（需要 Rust、Python 3 和 Visual Studio C++ Build Tools）：

```powershell
git clone -c core.longpaths=true https://github.com/lychee61670-max/Prism.git
cd Prism
vp i
vp run dist:desktop:win:x64
```

打包完成后，安装包会输出到 `release/Prism-<版本>-x64.exe`。

### 本地开发运行

```bash
vp i
vp run dev
```

### 连接一个 AI 引擎

Prism 需要至少一个已安装并登录的 AI 助手，例如：

- 安装 [Claude Code](https://claude.com/product/claude-code) 并运行 `claude auth login`
- 或安装 [Codex CLI](https://developers.openai.com/codex/cli) 并运行 `codex login`

更多配置说明见 [docs/user/install.md](./docs/user/install.md)。

## 开源许可与声明

本仓库源代码基于 [MIT License](./LICENSE) 开源。

> **独立开源分支声明**：Prism 是基于开源项目 T3 Code 源代码二次开发与重新设计的独立开源项目，采用全新的 **Prism** 品牌名称、图标与新手友好体验设计，与 T3 Tools, Inc. 无官方关联或背书关系。详见 [TRADEMARK.md](./TRADEMARK.md)。
