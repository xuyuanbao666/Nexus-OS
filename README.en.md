<h1 align="center">Nexus OS</h1>

<p align="center">Preview file moves and generated indexes before approval, then check for conflicts on undo.</p>

<p align="center">
  <a href="https://github.com/xuyuanbao666/Nexus-OS/releases/download/v0.1.0/Nexus-OS_0.1.0_win-x64_portable.zip">Windows x64 ZIP</a> &nbsp;·&nbsp; <a href="https://github.com/xuyuanbao666/Nexus-OS/releases/tag/v0.1.0">Release notes</a> &nbsp;·&nbsp; <a href="docs/ARCHITECTURE.md">Architecture</a> &nbsp;·&nbsp; <a href="docs/ACCEPTANCE.md">Checks</a> &nbsp;·&nbsp; <a href="README.md">简体中文</a>
</p>

<p align="center">
  <a href="docs/screenshots/browser-preview.png"><img src="docs/screenshots/browser-desktop.png" width="100%" alt="Workspace and assistant in the Nexus OS browser preview."></a>
</p>

## Start with sample files

The Windows x64 [portable release](https://github.com/xuyuanbao666/Nexus-OS/releases/tag/v0.1.0) needs WebView2. Verify the ZIP against the published checksums and extract it to a writable folder. Open `Nexus OS.exe`. This build is unsigned. Keep the adjacent `data/` folder when updating and exclude it when sharing the executable.

| Environment | Files | Model access |
| --- | --- | --- |
| Browser preview | A sandbox in IndexedDB for this origin | Offline rules |
| Desktop | Demo files or a directory you explicitly authorize | Offline rules, local Ollama or a configured compatible endpoint |

## Try the undo check

Keep the demo workspace selected. Choose **归档网络笔记并生成索引** in the assistant. The expected preview moves three notes, creates one index and skips a shopping list.

1. Deselect a note and observe the index preview. Cancel to leave the demo files unchanged.
2. Repeat the request, keep all three notes and confirm. Open the generated index and follow one of its links.
3. Undo the operation. The notes return to the inbox. Repeat after editing and saving the index to see a conflict instead of an automatic removal.

<p align="center">
  <a href="https://github.com/xuyuanbao666/Nexus-OS/actions/workflows/archive-demo.yml"><img src="docs/screenshots/archive-conflict.gif" width="90%" alt="A later edit causes an undo conflict and the application keeps the modified index."></a>
</p>

[Preview](docs/screenshots/browser-preview.png) · [Index](docs/screenshots/browser-index.png) · [Undo](docs/screenshots/browser-undone.png) · [Recorded check](https://github.com/xuyuanbao666/Nexus-OS/actions/runs/52450044854)

## Develop locally

Use Node.js 24 and pnpm 11 as in the project lockfile. The browser preview starts at <http://127.0.0.1:5173/>.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Desktop development also needs Rust and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/). Run `pnpm desktop:dev` for the native application. For the complete build instructions, see [the main guide](README.md).

| Command | Scope |
| --- | --- |
| `pnpm test` | Front-end logic and browser adapter |
| `pnpm test:e2e` | Browser scenarios with Playwright and Chromium |
| `pnpm test:native` | Native protocols and temporary workspaces |
| `pnpm test:contract` | Compare browser and native file trees and checksums |
| `pnpm desktop:portable` | Portable Windows build |

## Data boundaries

Offline rules work without a model key. The browser sandbox and desktop environment keep separate data. Inspect the selected provider and request preview before sending content. A remote endpoint receives the approved request. Do not store keys in workspace files. Keep independent backups of important directories.

[Configuration example](docs/model-config.example.json) · [Architecture](docs/ARCHITECTURE.md) · [Acceptance notes](docs/ACCEPTANCE.md) · [Ollama workflow](https://github.com/xuyuanbao666/Nexus-OS/actions/workflows/local-ollama.yml)
