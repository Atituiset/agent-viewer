# Agent Viewer

**One window for every AI coding agent session — local and remote.**

Browse, search and follow the session transcripts of all your AI coding agents, across every machine you SSH into. By default there is no cloud and no uploads: everything is read from the agents' own storage, on the machines where it lives. Optional AI summaries can use a local model or an explicitly approved external endpoint.

[![CI](https://github.com/Atituiset/agent-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/Atituiset/agent-viewer/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Atituiset/agent-viewer)](https://github.com/Atituiset/agent-viewer/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## Why

AI coding agents accumulate sessions in `~/.claude`, `~/.codex`, sqlite databases and assorted JSONL files — spread across your laptop, dev servers and WSL instances. When you want to check *"what did the agent actually do?"*, you're stuck reading raw JSONL. Agent Viewer turns all of it into:

- **A unified session browser** — sessions from every detected agent on every configured machine, newest first, with title, project, model, token and cost metadata.
- **A conversation view** — messages, thinking blocks and tool calls rendered as readable chat with syntax-highlighted markdown.
- **A swimlane view** — the session as an interaction sequence diagram, including sub-agents in their own lanes.
- **Live mode** — watch a session update in real time while the agent is still working.
- **Optional AI titles & summaries** — generate a concise display title and a session overview, cached locally and shown in the session list, tabs and conversation header.
- **English & Chinese UI** — auto-detected from the system language, toggleable in the nav bar.

## Supported agents

Known agents (first-class parsers):

| Agent | Storage | Format |
|---|---|---|
| Claude Code | `~/.claude/projects` | JSONL |
| Codex | `~/.codex/sessions` | JSONL |
| OpenCode | `~/.local/share/opencode/opencode.db` | SQLite |
| Gemini CLI | `~/.gemini/antigravity-cli` | JSONL |
| DeepSeek | `~/.deepseek/sessions` | JSON |
| Hermes | `~/.hermes/sessions` | JSONL |
| Kimi Code | `~/.kimi-code/sessions` | JSONL |

**Unknown agents are auto-discovered.** Transcript files (`*.jsonl` / `*.json`)
are located directly under any home dot-directory — the folder's name doesn't
matter (`sessions`, `chats`, flat layouts all work). Candidate roots are
validated by sampling: anything that parses as a Claude-style event stream,
Codex-style rollout, or a plain chat dump is rendered. In-house CLIs just
work — no code changes needed.

If your agent follows a different layout or format, run the diagnostic
one-liner from [CONTRIBUTING.md](CONTRIBUTING.md#an-agent-is-not-detected) and
open an issue with the output.

Adding a first-class parser (better titles, metadata, tool-call pairing for a
specific dialect) is two steps: write `src/lib/<tool>.ts` (list/read), then add
one entry to the registry (`src/lib/registry.ts`).

## Machines

- **Local** — works out of the box.
- **SSH** — add any Linux machine (host, user, SSH key or password). Detection, listing and streaming all happen over SSH; session data is read on demand, never synced or copied to a central store.
- **WSL** — on Windows, WSL instances are treated as first-class filesystems.

Passwords are encrypted with the OS keychain (Electron `safeStorage`); SSH host keys are verified trust-on-first-use (TOFU).

## Session summaries

Open **Session summaries** (the ✦ button in the sidebar) to configure an OpenAI-compatible `/chat/completions` endpoint. The default endpoint is Ollama at `http://127.0.0.1:11434/v1`; enter a model installed in your local runtime, then enable automatic generation. You can also generate or regenerate a summary manually from the conversation header.

Generation runs in the Electron main process. It sends only main-agent user/assistant text and compaction/goal events, with long transcripts sampled and truncated; thinking, tool input/output and subagent messages are excluded. Generated titles and summaries are cached in `~/.config/agent-viewer/session-summaries.json` and refreshed when the conversation or model changes. Original titles and session files are not modified.

External endpoints are off by default and require a separate acknowledgement before any session excerpt is sent. API keys are optional, are never returned to the renderer, and use the same OS-keychain encryption behavior as SSH passwords.

## Download

Prebuilt installers are on the [Releases](https://github.com/Atituiset/agent-viewer/releases/latest) page:

| Platform | Artifacts |
|---|---|
| Windows | `Agent Viewer Setup x.y.z.exe` (NSIS) |
| macOS | `.dmg` / `.zip` |
| Linux | `.AppImage` / `.deb` |

> Windows/macOS builds are currently unsigned, so SmartScreen/Gatekeeper will warn on first launch. Signed & notarized builds are on the roadmap.

## Development

```bash
npm install
npm run rebuild        # build better-sqlite3 against Electron's ABI
npm run dev            # terminal 1: Next.js dev server
npm run electron:dev   # terminal 2: Electron shell
```

Useful scripts:

```bash
npm test               # vitest (parsers, file sources, registry)
npm run lint
npm run smoke          # main-process smoke test (native module + boot)
npm run dist           # build installers with electron-builder
```

## Privacy

Agent Viewer is a read-only viewer. It never modifies agent session files and has no telemetry. By default it sends no session data anywhere. If you explicitly configure and approve an external summary endpoint, sampled conversation excerpts are sent to that endpoint. Local-model configurations keep generation on this machine, and disabling automatic generation still allows manual-only calls. The only files it writes are its own config and summary cache (`~/.config/agent-viewer/`) and temporary files for remote SQLite reads, which are deleted after use.

## Contributing

Issues and pull requests are welcome. Bug reports are most useful when they include (a redacted excerpt of) the session file that fails to parse.

## License

[MIT](LICENSE)
