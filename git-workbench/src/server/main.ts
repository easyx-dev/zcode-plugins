/**
 * git-workbench · MCP server.
 *
 * The repo's working state, one file's comparison, and the commit history —
 * read-only, over stdio. The workbench panel calls the same tools through the
 * MCP Apps bridge, so the panel and the model cannot see different answers.
 *
 * Every read starts from the workspace directory the host put in
 * `ZCODE_PROJECT_DIR`; no caller-supplied filesystem path is ever trusted.
 * A path a caller does name must also appear in a result this server produced
 * for the same question, which keeps a comparison from becoming a
 * "read any file in the repository" endpoint.
 */

import { readFile } from 'node:fs/promises'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { assertRef, assertRepoRelative, changedPaths } from './paths.js'
import { resolveRepository } from './repo.js'
import { readStatus } from './status.js'
import { readComparison } from './compare.js'
import { readCommit, readLog } from './log.js'
import type { DiffSource, FileStatus, NoRepoPayload, StatusPayload } from '../shared/types.js'

/** The panel resource, identical to the manifest's `ui.surfaces[0].resourceUri`. */
const PANEL_URI = 'ui://git-workbench/panel.html'

/** Tools the panel may call: visible to the app as well as the model. */
const APP_TOOL_META = { ui: { visibility: ['app', 'model'] } }

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const

/** The session workspace, fixed for this process's lifetime. */
const workspace = process.env.ZCODE_PROJECT_DIR
  ?? process.env.CLAUDE_PROJECT_DIR
  ?? process.cwd()

/** A diagnostic line on stderr, which the host surfaces verbatim. */
function report(message: string): void {
  process.stderr.write(`[git-workbench] ${message}\n`)
}

/** The repository root, or the empty-state payload to answer with. */
async function repository(): Promise<{ root: string } | { empty: NoRepoPayload }> {
  const found = await resolveRepository(workspace)
  if ('root' in found) return { root: found.root }
  return { empty: found }
}

/** A payload shaped for the MCP result field, which wants a plain object. */
function structured(value: object): Record<string, unknown> {
  return value as Record<string, unknown>
}

/** Text content for a tool result, so logs and transcripts read sensibly. */
function text(value: string): { content: [{ type: 'text'; text: string }] } {
  return { content: [{ type: 'text', text: value }] }
}

/** One status read, reused by the validation of a diff request. */
async function statusOf(root: string): Promise<StatusPayload> {
  return await readStatus(root)
}

const server = new McpServer(
  { name: 'git-workbench', version: '0.1.0' },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
    instructions:
      'Read-only git workbench for the current workspace: working-tree changes, file diffs, and commit history. The user sees the same data in the Git panel.',
  },
)

server.registerTool(
  'git_status',
  {
    title: 'Git status',
    description:
      'Read the current repository: branch, ahead/behind, and the staged, unstaged, untracked and conflicted paths with line counts.',
    inputSchema: {},
    annotations: READ_ONLY,
    _meta: APP_TOOL_META,
  },
  async () => {
    const found = await repository()
    if ('empty' in found) {
      return { ...text(found.empty.message), structuredContent: structured(found.empty) }
    }
    const payload = await statusOf(found.root)
    const total = payload.staged.length + payload.unstaged.length
      + payload.untracked.length + payload.conflicted.length
    const summary = [
      `${payload.rootName}${payload.branch === undefined ? '' : ` on ${payload.branch}`}`,
      `${String(total)} changed path(s)`,
      payload.truncated ? '(list truncated)' : '',
    ].filter(part => part !== '').join(' — ')
    return { ...text(summary), structuredContent: structured(payload) }
  },
)

server.registerTool(
  'git_diff',
  {
    title: 'Git file diff',
    description:
      'Read one changed file: the unified patch plus both whole sides, so a reader can expand unchanged regions. `source` picks the pair: worktree = index vs disk, staged = HEAD vs index, commit = parent vs commit (requires `commit`).',
    inputSchema: {
      file: z.string().describe('Repository-relative path, exactly as git_status reported it.'),
      source: z.enum(['worktree', 'staged', 'commit']).default('worktree'),
      commit: z.string().optional().describe('The revision, required when source is commit.'),
      status: z
        .enum(['modified', 'added', 'deleted', 'renamed', 'copied', 'typeChanged', 'conflicted'])
        .optional()
        .describe('The status git_status reported for this path; used when the patch headers cannot say.'),
      untracked: z.boolean().optional().describe('The path is untracked, so an empty worktree diff means "new file".'),
    },
    annotations: READ_ONLY,
    _meta: APP_TOOL_META,
  },
  async (args) => {
    const found = await repository()
    if ('empty' in found) return { ...text(found.empty.message), structuredContent: structured(found.empty) }
    const file = assertRepoRelative(args.file)
    const source: DiffSource = args.source
    if (source === 'commit') assertRef(args.commit ?? '')

    // The path must be one this server itself listed for the same question.
    if (source === 'commit') {
      const commit = await readCommit(found.root, args.commit ?? '')
      if (!commit.files.some(entry => entry.path === file)) {
        return { ...text(`file is not among this commit's changed paths: ${JSON.stringify(file)}`), isError: true }
      }
    } else {
      const listed = changedPaths(await statusOf(found.root))
      if (!listed.has(file)) {
        return { ...text(`file is not among this workspace's changed paths: ${JSON.stringify(file)}`), isError: true }
      }
    }

    const payload = await readComparison({
      root: found.root,
      file,
      source,
      ...(args.commit === undefined ? {} : { commit: args.commit }),
      ...(args.status === undefined ? {} : { status: args.status as FileStatus }),
      ...(args.untracked === undefined ? {} : { untracked: args.untracked }),
    })
    const summary = payload.binary
      ? `${payload.path}: binary`
      : `${payload.path}: +${String(payload.additions)} −${String(payload.deletions)}${payload.truncated ? ' (truncated)' : ''}`
    return { ...text(summary), structuredContent: structured(payload) }
  },
)

server.registerTool(
  'git_log',
  {
    title: 'Git history',
    description: 'Read a page of commits, newest first: hash, subject, author, time and refs.',
    inputSchema: {
      limit: z.number().int().min(1).max(200).default(50).describe('Page size.'),
      skip: z.number().int().min(0).default(0).describe('Commits to skip.'),
    },
    annotations: READ_ONLY,
    _meta: APP_TOOL_META,
  },
  async (args) => {
    const found = await repository()
    if ('empty' in found) return { ...text(found.empty.message), structuredContent: structured(found.empty) }
    const payload = await readLog(found.root, args.limit, args.skip)
    return {
      ...text(`${String(payload.commits.length)} commit(s)${payload.hasMore ? ', more available' : ''}`),
      structuredContent: structured(payload),
    }
  },
)

server.registerTool(
  'git_commit',
  {
    title: 'Git commit detail',
    description: 'Read one commit: metadata, body, parents, and the paths it changed with their status.',
    inputSchema: {
      commit: z.string().describe('A commit hash or other plain revision.'),
    },
    annotations: READ_ONLY,
    _meta: APP_TOOL_META,
  },
  async (args) => {
    const found = await repository()
    if ('empty' in found) return { ...text(found.empty.message), structuredContent: structured(found.empty) }
    const ref = assertRef(args.commit)
    const payload = await readCommit(found.root, ref)
    return {
      ...text(`${payload.commit.shortHash} ${payload.commit.subject} (${String(payload.files.length)} file(s))`),
      structuredContent: structured(payload),
    }
  },
)

server.registerTool(
  'git_commit_diff',
  {
    title: 'Git commit file diff',
    description: 'Read one file of one commit: the patch and both whole sides (parent vs commit).',
    inputSchema: {
      commit: z.string().describe('The commit hash.'),
      file: z.string().describe('Repository-relative path from git_commit.'),
    },
    annotations: READ_ONLY,
    _meta: APP_TOOL_META,
  },
  async (args) => {
    const found = await repository()
    if ('empty' in found) return { ...text(found.empty.message), structuredContent: structured(found.empty) }
    const ref = assertRef(args.commit)
    const file = assertRepoRelative(args.file)
    const commit = await readCommit(found.root, ref)
    if (!commit.files.some(entry => entry.path === file)) {
      return { ...text(`file is not among this commit's changed paths: ${JSON.stringify(file)}`), isError: true }
    }
    const payload = await readComparison({ root: found.root, file, source: 'commit', commit: ref })
    return { ...text(`${payload.path}: +${String(payload.additions)} −${String(payload.deletions)}`), structuredContent: structured(payload) }
  },
)

// The panel itself, served as an MCP App resource. The URI matches the
// manifest's surface declaration; the HTML is the built bundle next to this file.
server.registerResource(
  'panel',
  PANEL_URI,
  {
    title: 'Git workbench panel',
    description: 'The workbench tab that draws the repository diff.',
    mimeType: 'text/html;profile=mcp-app',
  },
  async () => {
    const html = await readFile(new URL('./panel.html', import.meta.url), 'utf8')
    return {
      contents: [{ uri: PANEL_URI, mimeType: 'text/html;profile=mcp-app', text: html }],
    }
  },
)

const transport = new StdioServerTransport()
await server.connect(transport)
report(`ready — workspace ${workspace}`)
