/**
 * Reading a repository's working state the way the panel groups it.
 *
 * The data source is `git status --porcelain=v1 -z` plus the two `--numstat`
 * reads on either side of the index. The `-z` form is the one worth parsing: a
 * path containing a space, a quote or a newline stays one field.
 *
 * Line counts are read with `--no-renames`: rename detection would split one
 * entry into a delete plus an add, and the panel draws a rename as one row.
 * A rename therefore reports `null` counts, which the row renders as no numbers
 * rather than a wrong "+400".
 */

import { NO_EXTERNAL_DIFF, runGit } from './run.js'
import { rootName } from './repo.js'
import type { FileChange, FileStatus, StatusPayload } from '../shared/types.js'

/** Entries past which the path list is cut. */
const STATUS_MAX_FILES = 5_000

/** One porcelain XY code pair's meaning. */
const STATUS_BY_CHAR: Readonly<Record<string, FileStatus>> = {
  M: 'modified',
  A: 'added',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'typeChanged',
}

interface Counts {
  additions: number | null
  deletions: number | null
}

/** Conflicts are any pair involving `U`, plus the two both-sides codes. */
function isConflicted(x: string, y: string): boolean {
  return x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D')
}

/** Parse one `--numstat -z` stream; `-` (binary) stays `null`. */
export function parseNumstat(stdout: string): Map<string, Counts> {
  const counts = new Map<string, Counts>()
  for (const record of stdout.split('\0')) {
    if (record === '') continue
    const first = record.indexOf('\t')
    const second = record.indexOf('\t', first + 1)
    if (first < 0 || second < 0) continue
    const additions = record.slice(0, first)
    const deletions = record.slice(first + 1, second)
    counts.set(record.slice(second + 1), {
      additions: additions === '-' ? null : Number(additions),
      deletions: deletions === '-' ? null : Number(deletions),
    })
  }
  return counts
}

function changeOf(
  path: string,
  status: FileStatus,
  counts: ReadonlyMap<string, Counts>,
  oldPath?: string,
): FileChange {
  const counted = status === 'renamed' || status === 'copied' ? undefined : counts.get(path)
  return {
    path,
    ...(oldPath === undefined ? {} : { oldPath }),
    status,
    additions: counted?.additions ?? null,
    deletions: counted?.deletions ?? null,
  }
}

interface StatusGroups {
  staged: FileChange[]
  unstaged: FileChange[]
  untracked: FileChange[]
  conflicted: FileChange[]
  truncated: boolean
}

/**
 * Parse `git status --porcelain=v1 -z`.
 *
 * Rename and copy records carry the original path as the next NUL-separated
 * field, so the loop advances by two for them. Unmerged entries belong to
 * neither side of the index and get their own bucket.
 */
export function parseStatus(
  stdout: string,
  stagedCounts: ReadonlyMap<string, Counts>,
  unstagedCounts: ReadonlyMap<string, Counts>,
  maxFiles: number,
): StatusGroups {
  const groups: StatusGroups = {
    staged: [],
    unstaged: [],
    untracked: [],
    conflicted: [],
    truncated: false,
  }
  const records = stdout.split('\0')
  let emitted = 0

  const push = (into: FileChange[], entry: FileChange): boolean => {
    if (emitted >= maxFiles) {
      groups.truncated = true
      return false
    }
    into.push(entry)
    emitted += 1
    return true
  }

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index] ?? ''
    if (record === '') continue
    const x = record[0] ?? ' '
    const y = record[1] ?? ' '
    const path = record.slice(3)

    if (x === '?') {
      if (!push(groups.untracked, changeOf(path, 'added', new Map()))) break
      continue
    }
    // `!` marks an ignored path, which this panel does not show.
    if (x === '!') continue

    if (isConflicted(x, y)) {
      if (!push(groups.conflicted, changeOf(path, 'conflicted', unstagedCounts))) break
      continue
    }

    let oldPath: string | undefined
    if (x === 'R' || x === 'C') {
      index += 1
      oldPath = records[index]
    }

    if (x !== ' ') {
      if (!push(groups.staged, changeOf(path, STATUS_BY_CHAR[x] ?? 'modified', stagedCounts, oldPath))) break
    }
    if (y !== ' ') {
      if (!push(groups.unstaged, changeOf(path, STATUS_BY_CHAR[y] ?? 'modified', unstagedCounts, oldPath))) break
    }
  }

  return groups
}

/** Branch name and divergence; every failure here is tolerated. */
async function readBranch(
  root: string,
): Promise<Pick<StatusPayload, 'branch' | 'ahead' | 'behind'>> {
  const head = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root })
  const branch = head.exitCode === 0 ? head.stdout.trim() : ''
  if (branch === '' || branch === 'HEAD') return {}

  const counts = await runGit(['rev-list', '--count', '--left-right', '@{upstream}...HEAD'], { cwd: root })
  if (counts.exitCode !== 0) return { branch }
  const [behindText = '', aheadText = ''] = counts.stdout.trim().split(/\s+/)
  const behind = Number(behindText)
  const ahead = Number(aheadText)
  if (!Number.isSafeInteger(behind) || !Number.isSafeInteger(ahead)) return { branch }
  return { branch, ahead, behind }
}

/**
 * Read a repository's complete working state.
 *
 * @param root - absolute top level.
 * @returns the grouped state and the branch facts.
 */
export async function readStatus(root: string): Promise<StatusPayload> {
  // The three reads are independent; running them together keeps one refresh
  // from costing three sequential filesystem round trips.
  const [status, unstagedNumstat, stagedNumstat] = await Promise.all([
    runGit(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: root }),
    runGit(['diff', ...NO_EXTERNAL_DIFF, '--numstat', '-z', '--no-renames'], { cwd: root }),
    runGit(['diff', '--cached', ...NO_EXTERNAL_DIFF, '--numstat', '-z', '--no-renames'], { cwd: root }),
  ])
  if (status.exitCode !== 0) {
    throw new Error(`git status failed: ${status.stderr.trim().split('\n')[0] ?? ''}`)
  }
  // A truncated stream keeps only its tail, so its first record is a fragment.
  if (status.truncated) {
    throw new Error('git status output exceeded the output limit; refusing to parse a partial status')
  }
  for (const [label, result] of [['unstaged', unstagedNumstat], ['staged', stagedNumstat]] as const) {
    if (result.exitCode !== 0) {
      throw new Error(`git diff --numstat (${label}) failed: ${result.stderr.trim().split('\n')[0] ?? ''}`)
    }
    if (result.truncated) {
      throw new Error(`git diff --numstat (${label}) output exceeded the output limit`)
    }
  }

  const groups = parseStatus(
    status.stdout,
    parseNumstat(stagedNumstat.stdout),
    parseNumstat(unstagedNumstat.stdout),
    STATUS_MAX_FILES,
  )
  const branch = await readBranch(root)
  return {
    isRepo: true,
    root,
    rootName: rootName(root),
    ...branch,
    ...groups,
    readAt: Date.now(),
  }
}
