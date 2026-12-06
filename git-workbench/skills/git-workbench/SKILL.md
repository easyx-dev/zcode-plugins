---
name: git-workbench
description: Read the current workspace's Git state — changed files, one file's diff, and commit history — with the same read-only tools that drive the Git workbench tab. Use when the user asks what changed, wants to review a diff, inspect a file's staged/unstaged changes, or look through recent commits.
---

# Git workbench

The plugin's MCP server reads the repository containing the session's workspace.
Every answer is read-only: it never stages, commits, resets, or writes a file.

The user can also open the **Git** tab from the workbench panel picker. That tab
shows the same data with a change tree, side-by-side diff and history list; the
tools below are how you read the same facts in a conversation.

## Tools

| Tool | Use it for |
|---|---|
| `git_status` | Branch, ahead/behind, and the staged / unstaged / untracked / conflicted paths with line counts. Start here. |
| `git_diff` | One file's patch and both whole sides. `source`: `worktree` (index vs disk), `staged` (HEAD vs index), `commit` (parent vs commit, needs `commit`). |
| `git_log` | A page of commits (hash, subject, author, time, refs). |
| `git_commit` | One commit's metadata plus the paths it changed. |
| `git_commit_diff` | One file of one commit, with both sides. |

## Rules

- Paths are repository-relative and come from `git_status` (or `git_commit` for
  history). Never invent a path: the server rejects a path it did not list for
  the same question.
- Pass `status` to `git_diff` with the status the tree reported; it lets a diff
  whose headers cannot say (an untracked file, a rename) be read correctly.
  For an untracked path also pass `untracked: true`.
- A repository with no commits yet is a normal empty history, not an error.
- If `git_status` answers `isRepo: false`, say the workspace is not a Git
  repository instead of guessing.
- Quote line counts from the payload rather than counting patch lines yourself.

## Do not

- Do not stage, commit, push, or edit files to "make the diff cleaner" — this
  plugin is read-only by design.
- Do not run `git` yourself for the same question; the tools already apply the
  workspace's repository root and a scrubbed environment.
