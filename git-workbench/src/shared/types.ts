/**
 * Payload shapes shared by the MCP server and the panel.
 *
 * Both bundles import this file, so the two halves cannot drift: a field
 * renamed here fails the other side's build immediately.
 */

/** What a path differs as, in the vocabulary the panel draws. */
export type FileStatus =
  | 'modified'
  | 'added'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'typeChanged'
  | 'conflicted'

/** One changed path, with line counts when git reports them. */
export interface FileChange {
  /** Repository-relative, always `/`-separated. */
  path: string
  /** The pre-rename path, for `renamed` / `copied` entries. */
  oldPath?: string
  status: FileStatus
  /** `null` for binary files, renames, and untracked paths. */
  additions: number | null
  deletions: number | null
}

/** Which pair of sides a comparison is between. */
export type DiffSource = 'worktree' | 'staged' | 'commit'

/** The working state of one repository, grouped the way the panel draws it. */
export interface StatusPayload {
  isRepo: true
  /** Absolute top level; every payload path is relative to it. */
  root: string
  /** Its final path segment, for the header. */
  rootName: string
  branch?: string
  ahead?: number
  behind?: number
  staged: FileChange[]
  unstaged: FileChange[]
  untracked: FileChange[]
  conflicted: FileChange[]
  /** The file list hit the cap and was cut. */
  truncated: boolean
  /** When this answer was produced, epoch milliseconds. */
  readAt: number
}

/** Why there is nothing to show. */
export interface NoRepoPayload {
  isRepo: false
  reason: 'not-a-repository' | 'git-unavailable'
  message: string
}

export type StatusResult = StatusPayload | NoRepoPayload

/** One hunk, with every body line keeping its ` `/`+`/`-` marker. */
export interface DiffHunk {
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  /** One entry per body line, each starting with ` `, `+` or `-`. */
  lines: string[]
}

/** One side of a comparison, when it is text and within the inline cap. */
export interface DiffSide {
  text: string | null
  /** The side was binary, or over the cap and cut. */
  binary: boolean
  truncated: boolean
}

/** One file's comparison, with both whole sides attached. */
export interface DiffPayload {
  path: string
  status: FileStatus
  binary: boolean
  additions: number
  deletions: number
  /** The hunk list hit the cap and was cut. */
  truncated: boolean
  /** Rebuilt unified patch; empty when there is nothing to draw. */
  patch: string
  /** Absent when that file does not exist on that side (add/delete). */
  old?: DiffSide
  new?: DiffSide
}

/** One commit, without its file list. */
export interface CommitSummary {
  hash: string
  shortHash: string
  subject: string
  authorName: string
  authoredAt: string
  refs: string[]
}

export interface LogPayload {
  commits: CommitSummary[]
  hasMore: boolean
}

export interface CommitDetail extends CommitSummary {
  body: string
  parents: string[]
}

export interface CommitPayload {
  commit: CommitDetail
  files: FileChange[]
  truncated: boolean
}
