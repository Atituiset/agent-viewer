# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.9.0] - 2026-12-26

### Added

- **Optional AI session titles and summaries**: configure a local or explicitly approved external OpenAI-compatible model, generate on session open or manually, and cache the results locally. Generated metadata appears in session cards, search, tabs, the sidebar and the conversation header without modifying original session files.
- **Summary privacy controls**: external endpoints require separate consent; prompts exclude thinking, tool input/output and subagent messages, and API keys remain in the Electron main process.

## [0.8.21] - 2026-11-13

### Changed

- **Visual polish pass**: richer dark palette with a subtle radial backdrop,
  consistent surface/elevation tokens, softer cards with hover states, unified
  focus rings and transitions.
- **Sidebar hierarchy**: brand header, accent-soft selected rows, wider spacing,
  count pills, tree guides and clearer session/project hover states.
- **Conversation header**: restructured into tool / session title / metadata
  rows (model, session id, path, tokens, cost) with the copy action aligned
  right, instead of a single dense metadata line.
- **Cards and inputs**: machine/tool/session/trajectory cards use the shared
  surface palette; search inputs get a blue focus ring.

## [0.8.20] - 2026-11-13

### Added

- **Runtime panel for LLM handshakes**: system prompts and developer/mode
  instructions recorded by Claude (`prompt_snapshot`), Kimi (`profile.bind` +
  `llm.request`) and Codex (`base_instructions` / `developer_instructions`) are
  shown in a separate, collapsed panel above the timeline — not as trajectory
  steps. Handshake cards show provider/model, prompt/tools hashes and message
  count, with the full prompt copyable.
- **Dynamic MCP / Skill events**: first-use MCP tools and skills are listed as
  runtime events (`MCP registered`, `Skill discovered`); Kimi tool snapshots
  also surface newly added tools. They stay out of the main trajectory and its
  filters.

## [0.8.19] - 2026-11-13

### Fixed

- **Conversation bottom was clipped**: the flex height chain lacked `min-h-0`,
  so the trajectory scroll area grew taller than the window and its last rows
  were covered. Added `min-h-0` to the main/content/conversation/scroll flex
  items so the scroll area is exactly the available height.
- Project directory headings in the right-hand session list preserve their
  original casing (previously the uppercase heading style turned
  `/workspace/...` into `/WORKSPACE/...`).

### Added

- **One-click metadata copy**: project directory nodes copy the full path;
  session rows/cards and the conversation header copy a plain-text block with
  title, id, project, created time, message count, model and tool name.

## [0.8.18] - 2026-11-13

### Changed

- **Selecting a project directory updates the main pane**: clicking a project
  node in the sidebar switches the right side to that directory's sessions
  (filtered list), highlights the project node and expands it.
- **Session ids are visible**: sidebar rows, session cards and the conversation
  metadata header now show the session id (truncated with the full value in the
  tooltip where space is tight).

## [0.8.17] - 2026-11-13

### Changed

- **Project directory is a sidebar tree level**: sessions are now grouped as
  machine → tool → project directory → session. Each project node shows the
  shortened path and session count; the selected session's project expands
  automatically and project nodes can be collapsed manually.

## [0.8.16] - 2026-11-13

### Fixed

- **Project folder path is visible again**: sidebar session rows show the
  session's `project`/`directory`, and the conversation metadata header falls
  back to `project` when the source does not provide `directory` (Kimi reports
  the cwd as `project`).

## [0.8.15] - 2026-11-13

### Changed

- **File-tree navigation moved to a left sidebar**: the top breadcrumb is
  replaced by a persistent tree (machine → tool → session) with the selected
  path expanded. Add-machine, language and version moved into the sidebar;
  LIVE/refresh moved into the conversation toolbar.

### Fixed

- **Scrollbar visibility**: the trajectory scrollbar thumb was 6px of `#333` on
  a near-black track. It is now 9px of zinc-500 with a zinc-400 hover, so the
  thumb stays visible at the bottom of long sessions.

## [0.8.14] - 2026-11-12

### Fixed

- **Trajectory scrollbar and bottom content**: the measured virtualizer could
  leave the final steps below its scroll range, produce gaps between rows and
  make the scrollbar thumb disappear at the bottom. The trajectory now renders
  in normal document flow, so the scrollbar reflects the real content and every
  step is reachable (blocks default to collapsed, so the full list stays cheap).

## [0.8.13] - 2026-11-12

### Changed

- **Moved wire-format knowledge into `agent-session-format` 0.10**: NIR now
  carries `toolKind`, `event`, `parentToolCallId`, `spawnedAgentId` and
  `spawnedTaskName`, so the viewer no longer keeps its own tool alias table or
  re-scans Claude/Codex raw rows for compaction/goal/error events.
- **Codex collaboration messages nest under their spawn**: `agent_message`
  rows are tagged with the Codex `task_name` and linked to `spawn_agent`, so
  the inter-agent messages render as a nested subagent communication section.
  Codex does not persist the child agent's full transcript locally, so this is
  communication-only, not a full child session like Claude/Kimi.

## [0.8.12] - 2026-11-12

### Added

- **Nested subagent sessions**: a `Task`/`Agent` spawn step now links to the
  child transcript and expands into a nested timeline — Claude uses
  `meta.toolUseId`, Kimi uses the `agent_id` in the Agent result. Linked child
  steps are removed from the top-level timeline and shown inside the spawn
  card (`Subagent session (N steps)`); unlinked subagents still render as
  runtime branches. JSONL exports carry a `depth` field and Markdown exports a
  `Subagent session` section.

## [0.8.11] - 2026-11-12

### Added

- **Fuller agent-behavior taxonomy**: trajectory now recognizes delete/list,
  media, ask-user, plan/plan-mode, goal, task bookkeeping, memory, workflow/cron,
  agent-control (spawn/wait/send/interrupt), and structured-output tools, with
  aliases for Claude Code, Kimi, and Codex names.
- **Runtime events as first-class steps**: compaction, goal, permission, system
  and error events now render as their own badges, get counted in the kind
  filters, and are included in JSONL/Markdown export. Claude compaction
  (`isCompactSummary`), Claude goal/error system rows, and Codex
  `thread_goal_updated` / `context_compacted` / `turn_aborted` are recognized
  precisely; other formats fall back to conservative system-message heuristics.

## [0.8.10] - 2026-11-12

### Changed

- **Density toggle removed**: every trajectory block now starts collapsed and
  shows a one-line summary — message text collapses to a 220-char preview,
  actions show tool + target, groups show `Kind ×N`. A single **Collapse all**
  button re-collapses messages, action groups and tool details after manual
  expansion.

## [0.8.9] - 2026-11-12

### Changed

- **Swimlane view removed**; the trajectory is now the single conversation
  view. Runtime splits are shown inline instead: subagent transcripts render
  on an indented secondary rail with a `⑂` runtime label, `Task` calls are
  marked "spawns subagent", and MCP calls are marked "external runtime".
  Cross-session subagents are not linked yet — only subagent transcripts that
  belong to the current session appear.

## [0.8.8] - 2026-11-12

### Fixed

- **Readable secondary text on the dark theme**: `text-zinc-700/600/500`
  measured ~1.8/2.5/4.2:1 against the near-black background, so timestamps,
  paths, labels, filter chips and the version tag were hard to read. Text
  utilities and placeholders now floor at zinc-400 (~7.5:1); backgrounds and
  borders are unchanged, so the visual hierarchy is preserved.

## [0.8.7] - 2026-11-12

### Changed

- **Trajectory is now the default (and only) message view**, alongside the
  swimlane view; the old waterfall bubble view was removed. Sessions open
  straight into the behavior timeline.
- **Every card can copy its content**: messages, individual actions, action
  groups and every JSON/input/output/error block now have a copy button, backed
  by Electron's clipboard (not `navigator.clipboard` under `file://`).

### Added

- **JSON preview**: tool input and JSON-shaped output default to an
  interactive, collapsible tree; switch back to raw text at any time.
- **Trajectory export**: export the current (filtered) trajectory as JSONL
  (one event per line, groups flattened) or Markdown (grouped headings with
  collapsible input/output/error sections) via a native save dialog.

## [0.8.6] - 2026-11-12

### Added

- **Trajectory view**: a third conversation mode that flattens the transcript
  into one ordered behavior timeline — commands, file reads/edits, searches,
  web fetches, skills, subagents, MCP calls, todos and unknown tools — instead
  of hiding every call inside an assistant bubble. Consecutive same-kind,
  same-lane actions fold into one expandable group (`Command ×3`), failed
  groups are highlighted, and the toolbar filters by kind or "errors only".
  Order comes from the transcript; per-call durations are not invented when
  the source never recorded them.

## [0.8.5] - 2026-11-12

### Added

- **Docker containers as an SSH data source**: dev environments often run
  inside a container while the SSH host's `$HOME` stays empty. The Add Machine
  dialog can detect running containers (`docker ps`) and offers them for the
  user to pick (a name can still be typed manually), plus an optional container
  user and non-interactive sudo. Every remote read — detection, listing, file
  reads, remote sqlite — runs through `docker exec <container> sh -c …`, and
  `$HOME` is resolved inside the container.
- **Password prompt when SSH authentication fails**: auto-discovered
  `~/.ssh/config` machines have no stored credential, so a failed key/agent
  login now opens a password dialog and retries. The password is kept in the
  main process's memory only for the current run (never written to disk), and
  keyboard-interactive auth is supported.
- **`Include` and global defaults in `~/.ssh/config`**: the parser now expands
  `Include` globs (recursively, loop-safe) and applies global / `Host *`
  defaults (User, Port, IdentityFile) to concrete hosts, so keys and ports
  inherited from a shared block are used. `Match` and conditional wildcard
  blocks remain ignored.

## [0.8.3] - 2026-11-08

### Fixed

- **Remote directories no longer disappear from SSH machines**: session
  listing opens one `find` per agent workspace, and a machine with more
  workspaces than sshd's `MaxSessions` (default 10) got
  `Channel open failure: open failed`. `readDir` swallowed that as an empty
  directory, so whole workspaces silently vanished. Exec channels are now
  capped at 4 with a queue.
- **Kimi sessions are found regardless of directory naming**: the parser
  required session directories to start with `session_`, which hid sessions
  migrated as `ses_<uuid>` and any other custom naming. A directory with a
  valid `state.json` is now listed.
- **CI builds no longer depend on GitHub's Electron download**: unit tests
  mock `electron` instead of triggering the lazy 100MB+ binary download, and
  electron-builder uses the npmmirror copy of the official Electron binaries.

## [0.8.2] - 2026-09-22

### Fixed

- **Thinking is reachable in waterfall compact mode**: the toggle was
  gated to full density, so thinking content was only ever visible in
  swimlane view. The collapse/expand button now appears in both densities.
- **Subagent bubbles stand out in waterfall view**: they previously
  blended into the main flow with only a small label badge; assistant
  bubbles from subagent lanes now get an indent and an indigo left accent.

## [0.8.1] - 2026-09-22

### Added

- **Auto-update via electron-updater**: packaged builds check GitHub
  Releases in the background on launch, download silently, and offer a
  restart-to-update prompt when ready (Windows/macOS/Linux; unsigned macOS
  builds skip gracefully). Previously `latest.yml` was published but no
  client ever consumed it.
- **Version display**: the nav bar now shows the running app version
  (`v{version}`), so manual/dev builds are distinguishable from releases.

## [0.8.0] - 2026-09-21

### Added

- **WSL distros get their own machine cards**: on Windows, each WSL distro
  with agent data now appears as a separate auto-discovered machine instead
  of being merged invisibly into the local machine's session list.
- **Per-message model display**: assistant bubbles carry the model that
  produced them (from the transcript), shown as a badge only at model-switch
  points — mid-session model changes (e.g. `/model` swaps) surface as
  `m1 → m2` in the session header and a new badge at the switch bubble.
  Swimlane view tracks switch points per lane.

### Fixed

- **Kimi session list sorts by last activity** (`updatedAt`), not session
  creation time — a long-running session active right now no longer sinks
  below freshly-created idle sessions (matches the mtime semantics already
  used for claude/codex).

## [0.7.0] - 2026-09-20

### Changed

- **Performance — session reads**: `agent-session-format` is now consumed
  from the npm registry at `^0.2.0`, using its per-session sqlite read APIs
  instead of whole-database copies.
- **Dependency upgrades**: Next.js 16.3.5, React / React DOM 19.3.0,
  better-sqlite3 13, Electron 44, vitest 5, jsdom 30, @types/node 26.
  `typescript` stays on ^5 (typescript-eslint has no TS 7 support yet) and
  `eslint` on ^9 (eslint-plugin-react has no ESLint 10 support yet); npm
  overrides pin `node-abi` ^4.35.0 (Electron 44 ABI) and `nan` ^2.29.0
  (Electron 44's V8 tagged-External API) so native module rebuilds work.
- **CI/CD**: GitHub Actions major upgrades — checkout / setup-node /
  upload-artifact v7, download-artifact v8, action-gh-release v3.

### Fixed

- Linux packaging now points electron-builder at `build/icon.png`.

## [0.6.1] - 2026-09-09

### Fixed

- **Agent discovery now recognizes single-file JSON session transcripts**
  (e.g. codewhale's `~/.codewhale/sessions/<id>.json`: one pretty-printed
  JSON object per session with a `messages` array). Previously only
  line-delimited JSONL was recognized; a truncated head sample of a large
  single-file JSON could never parse, so such agents never showed up.
  Claude-style content blocks (`text`/`thinking`/`tool_use`/`tool_result`)
  and OpenAI-style `tool_calls` are both handled.
- Discovery sampling is more robust: up to 3 files per candidate root are
  sampled before giving up (the newest file in a directory is not always a
  transcript — e.g. `file-frecency.jsonl` shadowing `sessions/*.json`).

## [0.6.0] - 2026-09-08

### Changed

- **Performance — SSH round trips**: detect-stage existence probes for all
  agents are now batched into a single remote command (N RTT → 1). Tool-card
  session counts use directory listings instead of per-file
  stat/readHead/lineCount. Codex session-file lookup is cached per machine,
  so LIVE polling no longer walks the whole `.codex/sessions` tree twice
  every 3 seconds; directory walks on remote machines are parallelized.
- **Performance — large sessions (renderer)**: search haystacks are
  precomputed once per message instead of lowercasing the whole transcript
  on every keystroke; message bubbles, markdown content, and tool blocks are
  memoized so virtual-scroll rescans no longer re-run markdown parsing and
  syntax highlighting.
- Machine config reads on the IPC hot path use a short-lived cache; it is
  invalidated whenever machines are added/removed/saved.

## [0.5.1] - 2026-09-07

### Fixed

- Switching machines no longer leaves the previous machine's tool/session
  breadcrumb (and stale selection) behind; downstream navigation state is
  fully reset on machine switch, which also stops LIVE polling from
  reading the old session against the new machine.
- SSH heuristic scan: the full-home `find` now gets a 60s budget (was the
  generic 30s exec timeout — large homes could silently time out and the
  machine showed no discovered agents), shared prune list with local scan,
  depth cap, and scan failures are logged instead of silently swallowed.

## [0.5.0] - 2026-09-07

## [0.4.0] - 2026-09-07

### Added

- **File-driven agent discovery**: transcript files (`*.jsonl`/`*.json`) are
  found directly under any home dot-directory — the container directory's
  name no longer matters (`sessions`, `chats`, `runs`, or flat layouts all
  work). Scanning prunes caches/build dirs, caps depth at 4 and file count at
  2000, and prefers recently-modified files. SSH is a single `find` round trip;
  the directory-name scan (`sessions`/`projects`/`history`) remains as a
  fallback leg. Unknown layouts that still don't show up are usually stored
  outside the home dot-directories or in an unrecognized format — see the
  diagnostic in CONTRIBUTING.md.
- **Heuristic agent discovery**: unknown agents that follow the common
  `~/.<agent>/sessions|projects|history` storage convention are auto-discovered
  on every machine (local, SSH, WSL) and rendered with a generic parser
  (Claude-style / Codex-style / plain-chat transcripts). In-house CLIs no
  longer need first-class support to show up. SSH scanning is a single
  `find` round trip; candidates are validated by sampling before display.
- i18n: all UI strings centralized in `src/components/i18n.ts` with English and
  Chinese dictionaries; language toggle in the nav bar (persisted).
- Component test infrastructure (@testing-library + jsdom) with tests for
  MachineCards, AddMachineModal and MessageBubble.

### Changed

- Swimlane view is virtualized: node positions are computed from lane geometry
  and the virtualizer instead of measuring every node with
  `getBoundingClientRect`; large sessions no longer mount the whole graph.
- Accessibility: cards are keyboard-focusable buttons, the add-machine dialog
  is a proper `role="dialog"` (Esc closes, focus trap on open, labelled
  fields, radios use `role="radio"`).

### Fixed

- SSH command failures (non-zero exit, e.g. `test -e` misses during detection)
  no longer trigger a pointless reconnect-and-retry round trip.
- LIVE polling no longer fires overlapping refreshes on slow SSH connections
  (a slow response could previously overwrite newer data).
- `machines.ts` config directory is overridable via `AGENT_VIEWER_CONFIG_DIR`
  for testing; machine add/remove/persistence now has unit tests.

## [0.3.0] - 2026-09-03

### Security

- Blocked whole-window navigation from transcript content: links in (untrusted)
  sessions now open in the system browser instead of taking over the window.
- SSH connections now verify the host key trust-on-first-use (TOFU); a changed
  host key refuses the connection instead of silently accepting possible MITM.
- Plaintext SSH passwords are no longer sent to the renderer process over IPC.

### Added

- MIT license, real README, CONTRIBUTING, SECURITY policy, changelog.
- Dependabot and CodeQL setup.

### Fixed

- OpenCode: one corrupt sqlite row no longer fails the whole session
  (per-record tolerance), and no longer triggers a pointless full-database
  copy over SSH — the sqlite fallback now only engages on transport/open
  failures, not on data errors.
- Hermes: session listing no longer reads every dump file twice (N+1) and
  lists sessions in parallel.
- Adding/removing a machine now shows errors instead of silently failing;
  the session list is cleared when loading fails (no stale rows next to the
  error banner).
- Tool-result pairing is now one shared, tested implementation across all six
  parsers instead of six subtly divergent copies.

### Performance

- The conversation view is virtualized: sessions with tens of thousands of
  messages now render only the visible rows instead of mounting everything.

## [0.2.3] - 2026-09-01

- Swimlane tool-call detail rows, categorized.

## [0.2.2] - 2026-09-01

- Swimlane becomes an interaction sequence diagram: arrows and visible thinking.

## [0.2.1] - 2026-08-27

- Compact-by-default density with 摘要/详细 toggle.

## [0.2.0] - 2026-08-27

- Complete thinking/tool-call coverage across parsers; subagent lanes;
  waterfall/swimlane dual view.

## [0.1.9] - 2026-08-27

- Kimi Code CLI support.

## [0.1.8] - 2026-08-27

- Codex sessions grouped by project (cwd from session_meta).

## [0.1.7] - 2026-08-27

- SSH: sqlite queries run on the remote via python3 instead of copying the db.

## [0.1.6] - 2026-08-26

- SQLite: open local dbs directly; query WSL dbs via wsl.exe python3;
  new hermes state.db layout.

## [0.1.5] - 2026-08-26

- WSL distro enumeration via wsl.exe; auto-discover machines from
  ~/.ssh/config; cross-platform CI smoke tests.

## [0.1.3] - 2026-08-26

- Release pipeline fixes (full build chain, per-platform icons, asset tracking).

## [0.1.2] - 2026-06-26

- Claude: parse single-block content and tool_result outputs.

## [0.1.1] - 2026-06-26

- Electron installer polish; SSH via exec instead of SFTP; hardening fixes.

## [0.1.0] - 2026-06-04

- Initial release: multi-agent session viewer (Claude Code, Codex, OpenCode,
  Gemini, DeepSeek, Hermes), local + SSH machines.
