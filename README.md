# Code0 Explorer

An AI codebase explorer inspired by Code0. Index a local folder or a GitHub repository, explore its structure,
dependencies and call graph, and ask questions answered **from the real code**. Every answer carries numbered
source citations, and every answer is **verified against the index** by the Trust Probe.

**Stack:** React 18 + Vite + Tailwind CSS · Node.js + Express · MongoDB (automatic local-file fallback) ·
OpenAI / Anthropic / any OpenAI-compatible AI provider · GitHub REST API · Babel AST + heuristic parsers.

---

## Screenshots

Real output from a local run on the bundled `shop-api` sample repository (index engine, no AI key).

| | |
|---|---|
| **Dashboard**: repositories, files, languages, AI queries and findings at a glance | **Recent activity**: indexing, questions asked and their confidence |
| ![Dashboard](docs/screenshots/01-dashboard.png) | ![Dashboard activity](docs/screenshots/02-dashboard-activity.png) |
| **Repositories**: index the sample, a local folder or a GitHub repo; shows files, symbols, calls, routes and issues | **Ask the Code**: answers with numbered source chips; clicking one opens the verified source on the right |
| ![Repositories](docs/screenshots/03-repositories.png) | ![Ask the Code](docs/screenshots/04-ask-the-code.png) |
| **Codebase Explorer**: file tree, code, symbols, imports and "imported by" | **Trust Probe**: each statement in an answer checked against the index (15 supported, 0 unsupported) |
| ![Codebase Explorer](docs/screenshots/05-codebase-explorer.png) | ![Trust Probe](docs/screenshots/06-trust-probe.png) |
| **Metrics**: indexing time, language distribution, evidence coverage | **Metrics**: response time, answer confidence, complexity and query history |
| ![Metrics](docs/screenshots/07-metrics.png) | ![Metrics history](docs/screenshots/08-metrics-history.png) |
| **Settings**: AI provider, GitHub connection and account | |
| ![Settings](docs/screenshots/09-settings.png) | |

---

## Run it

Requires **Node.js 18.17+**. MongoDB and an AI key are optional.

```bash
cd code0-explorer
npm install        # installs root, server and client (once)
npm run dev        # http://localhost:4000 with hot reload
# or
npm start          # builds the frontend, then serves everything on http://localhost:4000
```

Open **http://localhost:4000**. Create an account, or click **Continue with a demo workspace**.

| Command | Purpose |
|---|---|
| `npm run dev` | Development mode: frontend changes reload instantly |
| `npm start` | Production mode: best for a demo |
| `npm test` | 6 automated test suites (indexer, parsers, answer engine, verification, API, auth isolation) |

### Optional configuration (`server/.env`)

Copy `server/.env.example` to `server/.env`.

- **MongoDB:** if MongoDB runs at `mongodb://127.0.0.1:27017`, it is used automatically. Otherwise data goes to
  `server/data/store.json`. The sidebar shows which one is active.
- **AI provider:** easiest in the app under **Settings → AI provider** (per user, key encrypted at rest).
  Supports OpenAI, Anthropic, Gemini, Groq, OpenRouter, local Ollama/LM Studio, or any OpenAI-compatible URL.
  A server-wide default can also be set with `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` in `.env`.
  Without a key, answers come from the built-in index engine, which still cites real code.
- **GitHub:** public repositories work without a token. For private repositories, add a token under
  **Settings → GitHub connection** (fine-grained token with read-only *Contents* access) or set `GITHUB_TOKEN`.

---

## Features

| Area | What works |
|---|---|
| **Dashboard** | Repositories, files, lines, languages, AI queries, verifications, findings, query trend, language chart, recent activity |
| **Repositories** | Index a local folder · import from GitHub (URL + optional branch) · live progress · file counts and languages · search and filters · switch active repo · re-index · remove · details page |
| **Repository details** | Overview charts · architecture diagram (Mermaid, SVG/MMD export) · onboarding guide (index-generated, optional AI rewrite, .md download) · static-analysis issues · dependencies · indexing history with change diffs · architecture report and JSON export |
| **Ask the Code** | Chat history (create, rename, delete, search) · 9 quick prompts · answers with clickable [n] source chips · evidence viewer with freshness check · per-answer evidence report · AI or index engine toggle |
| **Codebase Explorer** | File tree · syntax-highlighted viewer · search files, symbols and text · symbols per file · imports / imported-by · callers / callees · module dependency graph (folder/file) · interactive call graph · architecture diagram · "Explain this code" |
| **Trust Probe** | Verify any pasted explanation · evidence for every AI answer · hallucination probe (index engine or AI) with history |
| **Metrics** | Index runs and timing · file and language statistics · response-time chart · confidence distribution · complexity per repository · query history |
| **Settings** | AI provider, model, base URL, encrypted key, connection test · GitHub token and test · profile and password |

### How verification works (nothing is invented)

Each sentence of an answer is checked against the index:

- identifiers (functions, classes, files, folders, routes, dependencies) must exist
- relationships like "A calls B" must exist in the call graph
- technologies (PostgreSQL, Redis, JWT…) must appear in the declared dependencies or imports
- citations must point to sources that were actually provided, and the cited code must mention the subject

The result is a confidence level (high / partial / low / not found), an evidence-coverage percentage, and
warnings for unsupported statements or missing context.

### Languages

Full AST parsing for **JavaScript/TypeScript**, structural parsing for **Python**, heuristic parsing for
**Java, Kotlin, Go, Rust, C#, PHP, Ruby, C/C++, Swift, Scala, Dart**. Other text files can be browsed.

---

## Demo script (5 minutes)

1. **Continue with a demo workspace**, then on the Dashboard click **Try the sample repo**, and watch the progress bar.
2. **Ask the Code**, then **Trace the execution flow of the main request**. Click a [n] chip and the exact lines open on the right.
3. Ask **What does `validateUserQuotaV2` do?** The answer is "Not found in code", with the closest real functions.
4. **Find bugs or suspicious code** finds a hard-coded JWT secret fallback, with its citation.
5. **Codebase Explorer**: open `orderService.js`, select `createOrder`, then open the **Call graph** and **Module dependencies** tabs.
6. **Trust Probe**, then **Load example** and **Verify**: invented `OrderModel`, `refundPayment` and PostgreSQL are flagged.
7. **Repositories**: import a public GitHub repo (for example `https://github.com/expressjs/cors`).
8. **Settings**: add an AI key, ask again, and see AI answers with citations and automatic verification.
9. **Metrics** and **Repository details → Architecture / Onboarding guide**: export the report.

## Project structure

```
code0-explorer/
├── server/                 Express API
│   ├── src/indexer.js      repository scanning, parsers, complexity, dependencies
│   ├── src/answerEngine.js index-based answer engine + call graph
│   ├── src/ai.js           AI providers, retrieval context, citations
│   ├── src/verify.js       Trust verification
│   ├── src/analysis.js     issue rules, graphs, architecture, onboarding, reports
│   ├── src/github.js       GitHub API + tarball import
│   ├── src/routes/         auth, repos/explorer, chat, trust, insights/settings
│   └── test/               automated tests
├── client/                 React + Vite + Tailwind
│   └── src/pages/          Dashboard, Repositories, RepositoryDetail, Chat, Explorer, TrustProbe, Metrics, Settings
└── sample-repos/shop-api   demo codebase
```

## Troubleshooting

- **Port 4000 in use:** set `PORT=4001` in `server/.env`.
- **GitHub import says 403/rate limit:** add a GitHub token in Settings.
- **AI errors:** use **Settings → Test connection**. If the provider fails, the chat falls back to the index engine and shows why.
- **Index out of date:** the app detects edited files. Click **Re-index**.
