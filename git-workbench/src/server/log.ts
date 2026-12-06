/**
 * Commit history and one commit's file list.
 *
 * Output is parsed with NUL-separated records and an ASCII unit separator
 * between fields: a subject can contain anything a person can type, including
 * tabs and newlines, so a delimiter that cannot appear in it is worth more than
 * a shorter regular expression.
 */

import { NO_EXTERNAL_DIFF, runGit } from './run.js'
import type { CommitDetail, CommitPayload, FileChange, FileStatus, LogPayload } from '../shared/types.js'

/** Commits one page carries unless the caller asks for fewer. */
const LOG_PAGE_MAX = 200

/** Changed paths one commit detail carries. */
const SHOW_MAX_FILES = 2_000

/** Record-internal field separator; matches the `%x1f` below. */
const FIELD = '\u001f'

const LOG_FORMAT = `--format=%H${FIELD}%h${FIELD}%s${FIELD}%an${FIELD}%aI${FIELD}%D`
const SHOW_FORMAT = `--format=%H${FIELD}%h${FIELD}%s${FIELD}%an${FIELD}%aI${FIELD}%D${FIELD}%b${FIELD}%P`

const STATUS_BY_CHAR: Readonly<Record<string, FileStatus>> = {
  M: 'modified',
  A: 'added',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'typeChanged',
  U: 'conflicted',
}

function refsOf(value: string): string[] {
  return value.split(',').map(ref => ref.trim()).filter(ref => ref !== '')
}

function parseCommitRecords(stdout: string): LogPayload['commits'] {
  const commits: LogPayload['commits'] = []
  for (const record of stdout.split('\0')) {
    if (record.trim() === '') continue
    const [hash, shortHash, subject, authorName, authoredAt, refs] = record.split(FIELD)
    if (hash === undefined || shortHash === undefined || hash === '') continue
    commits.push({
      hash,
      shortHash,
      subject: subject ?? '',
      authorName: authorName ?? '',
      authoredAt: authoredAt ?? '',
      refs: refsOf(refs ?? ''),
    })
  }
  return commits
}

/**
 * Read one page of history, newest first.
 *
 * One extra record is requested so `hasMore` is a fact rather than a guess.
 */
export async function readLog(root: string, limit: number, skip: number): Promise<LogPayload> {
  const page = Math.max(1, Math.min(LOG_PAGE_MAX, Math.trunc(limit)))
  const result = await runGit(
    ['log', LOG_FORMAT, '-z', `--max-count=${String(page + 1)}`, `--skip=${String(Math.max(0, skip))}`],
    { cwd: root },
  )
  // An unborn HEAD has no history; that is an empty page, not a failure.
  if (result.exitCode !== 0) {
    if (result.stderr.includes('does not have any commits yet')) return { commits: [], hasMore: false }
    throw new Error(`git log failed: ${result.stderr.trim().split('\n')[0] ?? ''}`)
  }
  if (result.truncated) {
    throw new Error('git log output exceeded the output limit; refusing to return a partial page')
  }
  const records = parseCommitRecords(result.stdout)
  return { commits: records.slice(0, page), hasMore: records.length > page }
}

/**
 * Parse `--name-status -z` output.
 *
 * A rename/copy record carries its original path as an extra field
 * (`R100\0old\0new`), so this reads a field stream, not a record stream.
 */
export function parseNameStatus(stdout: string): FileChange[] {
  const fields = stdout.split('\0').filter(field => field !== '')
  const changes: FileChange[] = []
  for (let index = 0; index < fields.length; index += 1) {
    const statusField = fields[index] ?? ''
    if (statusField.length === 0 || statusField.length > 5) continue
    const status = STATUS_BY_CHAR[statusField[0] ?? '']
    if (status === undefined) continue
    if (statusField[0] === 'R' || statusField[0] === 'C') {
      index += 1
      const oldPath = fields[index]
      index += 1
      const path = fields[index]
      if (path === undefined) break
      changes.push({
        path,
        ...(oldPath === undefined ? {} : { oldPath }),
        status,
        additions: null,
        deletions: null,
      })
      continue
    }
    index += 1
    const path = fields[index]
    if (path === undefined) break
    changes.push({ path, status, additions: null, deletions: null })
  }
  return changes
}

/**
 * Read one commit's metadata and the paths it changed.
 *
 * @param ref - a revision already narrowed by `assertRef`.
 */
export async function readCommit(root: string, ref: string): Promise<CommitPayload> {
  const [meta, names] = await Promise.all([
    runGit(['show', ...NO_EXTERNAL_DIFF, '--no-patch', SHOW_FORMAT, '-z', ref], { cwd: root }),
    runGit(['show', ...NO_EXTERNAL_DIFF, '--name-status', '-z', '--format=', ref], { cwd: root }),
  ])
  if (meta.exitCode !== 0) throw new Error(`unknown revision: ${ref}`)
  if (meta.truncated) {
    throw new Error('git show output exceeded the output limit; refusing to return a partial commit')
  }
  if (names.exitCode !== 0) {
    throw new Error(`git show --name-status failed: ${names.stderr.trim().split('\n')[0] ?? ''}`)
  }
  if (names.truncated) {
    throw new Error('git show --name-status output exceeded the output limit; refusing to return a partial file list')
  }

  // The body can contain the field separator, so the last two fields are split
  // off from the end rather than read positionally from the front.
  const fields = (meta.stdout.split('\0')[0] ?? '').split(FIELD)
  const parentsField = fields.pop() ?? ''
  const body = fields.pop() ?? ''
  const [hash = '', shortHash = '', subject = '', authorName = '', authoredAt = '', refs = ''] = fields
  if (hash === '') throw new Error(`unknown revision: ${ref}`)

  const commit: CommitDetail = {
    hash,
    shortHash,
    subject,
    authorName,
    authoredAt,
    refs: refsOf(refs),
    body,
    parents: parentsField.split(' ').filter(parent => parent !== ''),
  }

  const files = parseNameStatus(names.stdout)
  return { commit, files: files.slice(0, SHOW_MAX_FILES), truncated: files.length > SHOW_MAX_FILES }
}
