# git-workbench

A ZCode plugin that adds a **Git** tab to the workbench: the current
workspace's change tree, side-by-side diffs, and commit history. Read-only.

## What ships

```
.zcode-plugin/plugin.json   manifest: MCP server + one UI surface + the skill
dist/server.mjs             bundled stdio MCP server (git reads, no node_modules needed)
dist/panel.html             bundled panel: one HTML file, script and styles inlined
skills/git-workbench/       SKILL.md: when the model should use the git_* tools
src/                        TypeScript sources for both halves
scripts/build.mjs           esbuild: server bundle + panel bundle → panel.html
test/                       server smoke, panel browser smoke, manifest checks
```

## How it works

- The server registers five read-only tools: `git_status`, `git_diff`,
  `git_log`, `git_commit`, `git_commit_diff`. It starts in the session's
  workspace (`ZCODE_PROJECT_DIR`) and resolves the repository with
  `git rev-parse --show-toplevel`, so a session started in a subdirectory browses
  the whole repository.
- Every git child runs with argv (never a shell), a scrubbed environment
  (global/system config pinned to `/dev/null`, repository-redirect variables
  removed), a wall-clock timeout and a bounded stdout. `--no-ext-diff` and
  `--no-textconv` keep a repository's own config from executing a program.
- A path a caller names must also appear in a result the same server produced:
  a diff request cannot become a "read any file" endpoint.
- The panel is an MCP App: it is served as `ui://git-workbench/panel.html`, and
  its `ui.surfaces` entry makes it a session tab. It calls the same tools through
  the bridge, so the tab and the model see identical answers.
- The diff component is `@git-diff-view/react`, the same one the reference
  workbench uses; its `--diff-*` palette is mapped onto the host's style
  variables.

Not in scope: staging/committing (the server has no write path), submodule
contents (a changed submodule appears as a normal row), and conflict resolution
(a conflicted path opens its worktree diff).

## Develop

```bash
npm install
npm run typecheck

npm run build        # dist/server.mjs + dist/panel.html
npm run test:server  # temp repo, real stdio handshake, every tool
npm run test:panel   # built panel in Chromium against a simulated MCP host
npm run test:manifest
```

`npm run test:panel` needs Playwright and a Chromium build. It reads the
`PLAYWRIGHT_PATH` environment variable when Playwright is not resolvable from a
sibling project; the default points at a checkout that has it installed.

After changing sources, rebuild before reinstalling the plugin: ZCode installs
the directory as-is, so `dist/` must be current.
