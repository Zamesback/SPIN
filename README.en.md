# SPIN

**A corkboard that draws its own connections. Enter it once, use it all the way to the podium.**

[中文](README.md) · English

![A real AIDC research board](docs/screens/01-board.jpg)

> Pin PDFs, Word docs, web pages and notes onto a blackboard. Draw strings between them,
> annotate, let AI read the whole board — then walk to the stage and present.
> The part where you rebuild everything in PowerPoint? Skip it.

---

## The problem it solves

Anyone doing industry research, competitive analysis, due diligence or a client pitch
has walked this same loop:

```
read material (PDF / reports / web)   ← browser and preview apps
   ↓ take notes
write notes (Notion / Obsidian / OneNote)
   ↓ copy-paste
build slides (Keynote / PowerPoint)   ← re-layout everything by hand
   ↓
present                                ← forgot why it was laid out that way
```

Three stages, three tools: **every transfer loses information, every re-layout burns hours.**
And the part that actually mattered — *why are these two sources related*,
*which number supports which claim* — is exactly what gets dropped.
The slide deck keeps the conclusion and throws away the reasoning chain.

**SPIN collapses the three stages into one:**

```
material in → pin it on the board → draw strings / write the point → present
```

The board *is* the deck. Where you place things, which strings you draw,
what you scribble in chalk — that is the argument structure.

---

## What it looks like

**The same board from another angle — sample data, importable**

![AIDC board overview](docs/screens/06-aidc-overview.jpg)

| Zoom in a little: cards, strings, chalk, points | Tray open: cards taken off the board land here |
|---|---|
| ![close](docs/screens/07-aidc-close.jpg) | ![tray](docs/screens/08-aidc-tray.jpg) |

| Open a card: it expands in place, not in a modal | AI reads the whole board |
|---|---|
| ![card](docs/screens/02-card-open.jpg) | ![ai](docs/screens/03-ai.jpg) |

| Write your own material: edit Markdown in place | One single import entry |
|---|---|
| ![editor](docs/screens/04-editor.jpg) | ![import](docs/screens/05-import-menu.jpg) |

---

## Core concepts

```
one board = one project (its material, cards, strings, annotations and chat)
```

| Concept | What it is | Why |
|---|---|---|
| **Board** | A blackboard, one project | Projects are fully isolated; deleting a board deletes its package |
| **Pin** | A piece of material pinned on the board | The board stores a *reference + position*, not a copy of the file |
| **String** | A typed relation between two cards (causal / same subject / conflict …) | Relations are **data**: editable, exportable, AI-suggestible |
| **Chalk layer** | Handwriting, arrows, circles | Relations are data; emphasis is annotation. Two layers, never mixed |
| **Points** | 3–6 conclusions at the top-left | You always see what you are talking about |
| **Tray** | Cards taken off the board | Passive. It never competes for the main entry point |

---

## Features

### Material

- **PDF** — page-by-page rendering (pdf.js) with a text layer: select, copy, in-page find
- **Word** — original layout (docx-preview), **editable**, export back to `.docx`
- **Markdown** — source + live preview, working table-of-contents links, export `.md`
- **Local HTML** — rendered as a page, keeps its own styles
- **Images** — pin directly, drop anywhere, paste a screenshot with `Cmd+V`
- **Web pages** — keep only "one-line summary + original URL"; open the browser to read (deliberately light)
- **Obsidian vault** — browse the folder tree, strip frontmatter, edit the note in place
- **Library folder** — optionally mirror originals into `<library>/<board>/`, visible in Finder and easy to back up

### Research

- **AI card summary** — one line per card
- **AI board digest** — reads the whole board, produces 3–6 points
- **AI relations** — suggests "these two are related, because…", you decide what to adopt
- **AI chat** — can search, read pages and pin material straight onto the board; chat belongs to the board
- **Auto compaction** — past 60 messages the older part is condensed into bullets, context is not lost

### Presenting

- Double-click a card → it **expands in place** (not a new window)
- Hit the green dot → **fullscreen**, every tool control hides itself
- Overview → see the whole structure at a glance

### Data

- Everything lives in the browser (IndexedDB + localStorage). **No server, no account**
- Export one board as `.spinboard`, the whole workspace as `.spinwork`
- With a library folder, originals sit on disk — Finder, Time Machine, any sync tool works

---

## Quick start

Node 18+ and pnpm.

```bash
git clone <this-repo>
cd Spin
pnpm install
pnpm dev          # → http://localhost:5183
```

Then:

1. Click **＋ New board**
2. Top-right **＋ Import files**, drop a few PDFs / images
3. Drag the cards from the tray onto the board
4. Double-click a card to read it; select a few cards and try **Connect**

**Want the demo instead?** `File ▾ → Import workspace` and pick `examples/demo.spinwork`.

### AI (optional)

Click the gear in the top bar and fill in any OpenAI-compatible `baseUrl / apiKey / model`.
The default preset points at the OpenCode Go gateway, proxied by Vite (`/ai-proxy` in `vite.config.ts`).

### Desktop launcher (macOS, optional)

There is `scripts/run-spin.sh`; you can wrap it in a `.app`.
Note: the launcher must run **through Terminal**, otherwise macOS TCC blocks access to `~/Desktop`.

---

## Architecture

In one sentence: **a pure front-end SPA plus a local proxy that only exists in the dev server.**

```
┌──────────────┐  read/write  ┌────────────────────┐
│  React SPA   │─────────────▶│ localStorage / IDB │  structure + binaries
└──────┬───────┘              └────────────────────┘
       │ fetch
       ▼
┌──────────────────────────────────────────────┐
│ Vite middleware (only when running pnpm dev) │
│ /ai-proxy  /read  /article  /search  /shot   │
└──────────────────────────────────────────────┘
```

- **No application backend**: no login, no sync, no database
- The middleware only does what a browser cannot: cross-origin fetch, article extraction, search, screenshots
- Design notes: [架构.md](架构.md) (Chinese). Walkthrough: [docs/流程/使用流程-可视化.md](docs/流程/使用流程-可视化.md) (Chinese)

Stack: Vite 5 · React 18 · TypeScript · pdfjs-dist · mammoth · docx-preview · docx · marked · JSZip

---

## Known limitations

| Limitation | Detail |
|---|---|
| Middleware only runs in dev | A static build loses AI and web fetching |
| Material is copied, not linked | Browsers cannot hold a local path across sessions; use "Update content" when the source changes |
| PPT is text-only | No editing, layout cannot be reproduced |
| Word export is lossy | Headers, footers, columns, WordArt are dropped |
| Chinese search goes through a headless browser | Slow (10–30 s) and needs local Chromium |

---

## Roadmap

- [ ] Desktop (Electron): read files straight from the library folder, follow changes automatically
- [ ] PPT rendering
- [ ] PDF annotations anchored to text (currently rectangles)
- [ ] Export a presentation script (turn the path you walked through into notes)

---

## Engineering log

Chronological notes on bugs and fixes live in [CHANGELOG.md](CHANGELOG.md) (Chinese).
Several entries are "looked like A, actually B" investigations — possibly more useful than the code itself.

## License

Undecided. If you want to use the code, open an issue first.
