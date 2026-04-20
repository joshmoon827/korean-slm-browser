# Korean SLM Browser (K-SLM)

A fully in-browser Korean small language model (SLM) chat app. The model runs entirely on the user's device via WebGPU (with a WASM fallback) — **no inference data ever leaves the browser**.

Powered by [`@huggingface/transformers`](https://github.com/huggingface/transformers.js) and the `onnx-community/gemma-4-E2B-it-ONNX` model.

## Features

- 🇰🇷 Korean-tuned chat with a Gemma-4 E2B ONNX model
- 🧠 Runs **100% in the browser** — WebGPU first, WASM (CPU) fallback
- 💾 Model files cached in `OPFS` / browser cache (downloads once, ~1.5 GB)
- 📴 Offline-capable via Service Worker
- 💬 Multi-session chat history persisted with `idb-keyval`
- ⚡ Streaming token output with abort support
- 🎨 Markdown + syntax-highlighted code blocks (`react-markdown` + `highlight.js`)

## Tech stack

- React 19 + TypeScript + Vite
- `@huggingface/transformers` (ONNX Runtime Web)
- Web Worker for off-main-thread inference
- IndexedDB (`idb-keyval`) for session storage

## Requirements

- A browser with **WebGPU** support recommended (Chrome / Edge ≥ 113, Safari Tech Preview, etc.)
- About **1.5 GB** of free disk/cache for the first model download
- Node.js ≥ 20 to develop locally

## Getting started

```bash
npm install
npm run dev
```

Then open `http://localhost:5173` and click **모델 로드 시작** to download the model (cached after first run).

## Build

```bash
npm run build
npm run preview
```

The production build outputs to `dist/`.

## Project layout

```
src/
├── App.tsx              # Main UI + worker orchestration
├── worker.ts            # Web Worker — model load & generation
├── components/          # Sidebar, Markdown renderer
├── hooks/               # useChatSessions (persisted state)
└── types.ts             # Worker message contracts
public/
├── sw.js                # Service Worker (offline cache)
├── manifest.webmanifest # PWA manifest
└── icon.svg / icons.svg
```

## Privacy

All inference happens locally inside a Web Worker. The page does not send chat content to any remote server.

## License

MIT
