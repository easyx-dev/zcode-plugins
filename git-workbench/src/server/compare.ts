/**
 * One file's comparison: the patch the panel draws and the two whole sides it
 * lets the reader expand unchanged regions against.
 *
 * The comparison is always asked for **one file at a time**
 * (`git diff -- <path>` / `git show <ref> -- <path>`), so the file's identity is
 * the argument this server passed, never a header line. Headers are read only
 * for status clues (`new file mode`, `rename from`, `Binary files`, …).
 *
 * Hunk lines are emitted as one string per line with the ` `/`+`/`-` marker
 * kept — the panel reconstructs the patch from them, which keeps the headers it
 * feeds the diff component clean even for `--no-index` reads (whose own headers
 * carry absolute paths).
 */

import { lstat, open, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DiffHunk, DiffPayload, DiffSide, DiffSource, FileStatus } from '../shared/types.js'
import { GitRequestError, NO_EXTERNAL_DIFF, runGit, runGitOk } from './run.js'

/** Diff body lines past which the hunk list is cut. */
const DIFF_MAX_LINES = 4_000

/** Bytes of one whole side this server will inline. */
export const CONTENTS_MAX_SIDE_BYTES = 2 * 1024 * 1024

/** Context lines git prints around a change. */
const CONTEXT_LINES = 3

/** `@@ -1,3 +1,4 @@ optional heading` */
const HUNK_PATTERN = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

interface ParseState {
  status: FileStatus
  oldPath: string | undefined
  binary: boolean
  additions: number
  deletions: number
  lineCount: number
  truncated: boolean
  hunks: DiffHunk[]
}

/** Read a status clue from a diff header line. */
function headerStatus(line: string, state: ParseState): boolean {
  if (line.startsWith('new file mode ')) {
    state.status = 'added'
    return true
  }
  if (line.startsWith('deleted file mode ')) {
    state.status = 'deleted'
    return true
  }
  if (line.startsWith('rename from ')) {
    state.status = 'renamed'
    state.oldPath = line.slice('rename from '.length)
    return true
  }
  if (line.startsWith('copy from ')) {
    state.status = 'copied'
    state.oldPath = line.slice('copy from '.length)
    return true
  }
  // A mode-only change prints no hunks at all, so it is the only clue there is.
  if (line.startsWith('old mode ') || line.startsWith('new mode ')) {
    state.status = 'typeChanged'
    return true
  }
  if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
    state.binary = true
    return true
  }
  return false
}

interface ParsedDiff {
  status: FileStatus
  binary: boolean
  additions: number
  deletions: number
  truncated: boolean
  hunks: DiffHunk[]
}

/**
 * Parse one file's unified diff.
 *
 * @param stdout - `git diff`/`git show` output limited to that path.
 * @param status - a starting status, for a diff whose headers cannot say.
 */
export function parseUnifiedFileDiff(
  stdout: string,
  status: FileStatus = 'modified',
): ParsedDiff {
  const state: ParseState = {
    status,
    oldPath: undefined,
    binary: false,
    additions: 0,
    deletions: 0,
    lineCount: 0,
    truncated: false,
    hunks: [],
  }

  let open: { hunk: DiffHunk; lines: string[] } | undefined

  const closeHunk = (): void => {
    if (open === undefined) return
    state.hunks.push({ ...open.hunk, lines: open.lines })
    open = undefined
  }

  for (const line of stdout.split('\n')) {
    if (line === '') continue

    const hunk = HUNK_PATTERN.exec(line)
    if (hunk !== null) {
      closeHunk()
      open = {
        hunk: {
          oldStart: Number(hunk[1] ?? 0),
          // An omitted count means one line; `-0,0` states its zero itself.
          oldLines: hunk[2] === undefined ? 1 : Number(hunk[2]),
          newStart: Number(hunk[3] ?? 0),
          newLines: hunk[4] === undefined ? 1 : Number(hunk[4]),
          lines: [],
        },
        lines: [],
      }
      continue
    }

    if (open === undefined) {
      headerStatus(line, state)
      continue
    }

    const marker = line[0]
    if (marker === '\\') {
      // "\ No newline at end of file" annotates the previous line; it is not one.
      continue
    }
    if (marker !== ' ' && marker !== '+' && marker !== '-') {
      closeHunk()
      headerStatus(line, state)
      continue
    }

    if (state.lineCount >= DIFF_MAX_LINES) {
      state.truncated = true
      break
    }
    state.lineCount += 1

    open.lines.push(`${marker}${line.slice(1)}`)
    if (marker === '+') state.additions += 1
    else if (marker === '-') state.deletions += 1
  }
  closeHunk()

  return {
    status: state.status,
    binary: state.binary,
    additions: state.additions,
    deletions: state.deletions,
    truncated: state.truncated,
    hunks: state.hunks,
  }
}

/** One hunk's `@@` header, rebuilt the way git prints it. */
function hunkHeader(hunk: DiffHunk): string {
  return `@@ -${String(hunk.oldStart)},${String(hunk.oldLines)} +${String(hunk.newStart)},${String(hunk.newLines)} @@`
}

/**
 * Render one file's hunks as a patch document the diff component parses.
 *
 * The `---`/`+++` pair is what lets its parser name the file and pick a grammar.
 */
export function hunkPatchText(file: string, hunks: readonly DiffHunk[]): string {
  if (hunks.length === 0) return ''
  return [
    `--- a/${file}`,
    `+++ b/${file}`,
    ...hunks.flatMap(hunk => [hunkHeader(hunk), ...hunk.lines]),
  ].join('\n')
}

/**
 * Stderr spellings git uses when a path simply does not exist on that side.
 *
 * Deliberately narrow: any non-zero exit would turn a corrupt object store into
 * "the file was added", which is a wrong answer rather than a failure worth
 * reporting. Every alternative is a name-resolution failure.
 */
const MISSING_OBJECT = /does not exist|exists on disk, but not in|bad object|invalid object name|not a valid object name/i

/**
 * Read one blob's whole text from the repository.
 *
 * @param spec - a `rev:path` or `stage:path` git can resolve.
 * @returns the side, or `undefined` when that object does not exist.
 */
async function readBlob(root: string, spec: string): Promise<DiffSide | undefined> {
  const result = await runGit(['show', ...NO_EXTERNAL_DIFF, spec], {
    cwd: root,
    maxBytes: CONTENTS_MAX_SIDE_BYTES + 64,
  })
  if (result.exitCode !== 0) {
    if (MISSING_OBJECT.test(result.stderr)) return undefined
    throw new Error(`git show failed: ${result.stderr.trim().split('\n')[0] ?? ''}`)
  }
  const truncated = result.truncated || result.stdout.length > CONTENTS_MAX_SIDE_BYTES
  const text = truncated ? result.stdout.slice(0, CONTENTS_MAX_SIDE_BYTES) : result.stdout
  // A NUL byte is how every text tool decides a blob is not text.
  if (text.includes('\u0000')) return { text: null, binary: true, truncated }
  return { text, binary: false, truncated }
}

/** Read a working-tree file's text, refusing anything but a regular file. */
async function readWorkingFile(absolute: string): Promise<DiffSide | undefined> {
  let info
  try {
    info = await lstat(absolute)
  } catch {
    return undefined
  }
  // A symlink would point outside the repository and a FIFO would block.
  if (!info.isFile()) return undefined
  const truncated = info.size > CONTENTS_MAX_SIDE_BYTES
  let buffer: Buffer
  if (truncated) {
    const file = await open(absolute)
    try {
      const chunk = Buffer.alloc(CONTENTS_MAX_SIDE_BYTES)
      const { bytesRead } = await file.read(chunk, 0, CONTENTS_MAX_SIDE_BYTES, 0)
      buffer = chunk.subarray(0, bytesRead)
    } finally {
      await file.close()
    }
  } else {
    buffer = await readFile(absolute)
  }
  if (buffer.includes(0)) return { text: null, binary: true, truncated }
  return { text: buffer.toString('utf8'), binary: false, truncated }
}

/** What a comparison is asked for. */
export interface CompareRequest {
  root: string
  file: string
  source: DiffSource
  /** Required when `source` is `commit`. */
  commit?: string
  /** The caller's status for this path, used when headers cannot say. */
  status?: FileStatus
  /** The path is currently untracked, so an empty worktree diff means "new file". */
  untracked?: boolean
}

/** The null path `--no-index` uses as the absent side. */
function nullPath(): string {
  return process.platform === 'win32' ? 'NUL' : '/dev/null'
}

/**
 * Read one file's comparison.
 *
 * The sides that are compared are exactly the pair the source names:
 * `worktree` is index→disk, `staged` is HEAD→index, `commit` is parent→commit.
 */
export async function readComparison(request: CompareRequest): Promise<DiffPayload> {
  const { root, file } = request
  const context = `-U${String(CONTEXT_LINES)}`
  const absolute = join(root, file)

  if (request.source === 'commit') {
    const commit = request.commit ?? ''
    const [shown, parent] = await Promise.all([
      runGitOk(['show', ...NO_EXTERNAL_DIFF, context, '--format=', commit, '--', file], { cwd: root }),
      runGit(['rev-parse', `${commit}^`], { cwd: root }),
    ])
    const parsed = parseUnifiedFileDiff(shown.stdout, request.status)
    const oldSpec = parent.exitCode === 0 ? `${parent.stdout.trim()}:${file}` : null
    const [old, next] = await Promise.all([
      oldSpec === null ? Promise.resolve(undefined) : readBlob(root, oldSpec),
      readBlob(root, `${commit}:${file}`),
    ])
    return {
      path: file,
      status: parsed.status,
      binary: parsed.binary || old?.binary === true || next?.binary === true,
      additions: parsed.additions,
      deletions: parsed.deletions,
      truncated: parsed.truncated,
      patch: hunkPatchText(file, parsed.hunks),
      ...(old === undefined ? {} : { old }),
      ...(next === undefined ? {} : { new: next }),
    }
  }

  if (request.source === 'staged') {
    const shown = await runGitOk(['diff', '--cached', ...NO_EXTERNAL_DIFF, context, '--', file], { cwd: root })
    const parsed = parseUnifiedFileDiff(shown.stdout, request.status)
    const [old, next] = await Promise.all([
      readBlob(root, `HEAD:${file}`),
      readBlob(root, `:${file}`),
    ])
    return {
      path: file,
      status: parsed.status,
      binary: parsed.binary || old?.binary === true || next?.binary === true,
      additions: parsed.additions,
      deletions: parsed.deletions,
      truncated: parsed.truncated,
      patch: hunkPatchText(file, parsed.hunks),
      ...(old === undefined ? {} : { old }),
      ...(next === undefined ? {} : { new: next }),
    }
  }

  const shown = await runGitOk(['diff', ...NO_EXTERNAL_DIFF, context, '--', file], { cwd: root })
  if (shown.stdout.trim() === '') {
    const untracked = request.untracked === true
    if (!untracked) {
      const [old, next] = await Promise.all([
        readBlob(root, `:${file}`),
        readWorkingFile(absolute),
      ])
      return {
        path: file,
        status: request.status ?? 'modified',
        binary: old?.binary === true || next?.binary === true,
        additions: 0,
        deletions: 0,
        truncated: false,
        patch: '',
        ...(old === undefined ? {} : { old }),
        ...(next === undefined ? {} : { new: next }),
      }
    }
    const added = await runGit(['diff', ...NO_EXTERNAL_DIFF, context, '--no-index', '--', nullPath(), absolute], {
      cwd: root,
    })
    // `--no-index` exits 1 whenever the two sides differ, which is this case;
    // only an output that is not a diff at all is a failure.
    if (added.exitCode !== 0 && !added.stdout.trim().startsWith('diff --git')) {
      throw new GitRequestError(`git diff --no-index failed: ${added.stderr.trim().split('\n')[0] ?? ''}`)
    }
    const parsed = parseUnifiedFileDiff(added.stdout, 'added')
    const next = await readWorkingFile(absolute)
    return {
      path: file,
      status: 'added',
      binary: parsed.binary || next?.binary === true,
      additions: parsed.additions,
      deletions: parsed.deletions,
      truncated: parsed.truncated,
      patch: hunkPatchText(file, parsed.hunks),
      ...(next === undefined ? {} : { new: next }),
    }
  }

  const parsed = parseUnifiedFileDiff(shown.stdout, request.status)
  const [old, next] = await Promise.all([
    readBlob(root, `:${file}`),
    readWorkingFile(absolute),
  ])
  return {
    path: file,
    status: parsed.status,
    binary: parsed.binary || old?.binary === true || next?.binary === true,
    additions: parsed.additions,
    deletions: parsed.deletions,
    truncated: parsed.truncated,
    patch: hunkPatchText(file, parsed.hunks),
    ...(old === undefined ? {} : { old }),
    ...(next === undefined ? {} : { new: next }),
  }
}
