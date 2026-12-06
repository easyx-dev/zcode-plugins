/**
 * Validation for the two values a caller hands to git: a revision and a
 * repository-relative path.
 *
 * Both are refused rather than sanitized. A request that does not name
 * something this server itself would have produced is a bug or an attack;
 * rewriting it would hide both.
 */

import { GitRequestError } from './run.js'

/**
 * Revisions this server accepts: a leading alphanumeric segment followed by the
 * characters git itself treats as part of a name.
 *
 * Deliberately narrow: a leading `-` would become an option, a leading `.`
 * admits `.git/…`, and `..` admits ranges and escapes.
 */
const REF_PATTERN = /^[0-9A-Za-z][0-9A-Za-z._\-/~^@{}+]*$/

/**
 * Reject anything that is not a plain git revision.
 *
 * @returns the same string, narrowed.
 */
export function assertRef(value: string): string {
  if (value === '' || !REF_PATTERN.test(value) || value.includes('..')) {
    throw new GitRequestError(`not a usable git revision: ${JSON.stringify(value)}`)
  }
  return value
}

/**
 * Reject anything that is not a repository-relative path.
 *
 * Paths are always `/`-separated in payloads, so a backslash is refused rather
 * than treated as another separator that could hide a `..` segment.
 *
 * @returns the same string, narrowed.
 */
export function assertRepoRelative(value: string): string {
  if (value === '' || value.includes('\0')) {
    throw new GitRequestError('file must be a non-empty repository-relative path')
  }
  if (/^[/\\]/.test(value) || /^[A-Za-z]:/.test(value)) {
    throw new GitRequestError(`file must be repository-relative: ${JSON.stringify(value)}`)
  }
  if (value.includes('\\')) {
    throw new GitRequestError(`file must use '/'-separated repository paths: ${JSON.stringify(value)}`)
  }
  if (value.split('/').some(segment => segment === '' || segment === '.' || segment === '..')) {
    throw new GitRequestError(`file must not contain empty, '.' or '..' segments: ${JSON.stringify(value)}`)
  }
  return value
}

/**
 * Every changed path one status result carries, de-duplicated.
 */
export function changedPaths(payload: {
  staged: readonly { path: string }[]
  unstaged: readonly { path: string }[]
  untracked: readonly { path: string }[]
  conflicted: readonly { path: string }[]
}): Set<string> {
  const paths = new Set<string>()
  for (const group of [payload.staged, payload.unstaged, payload.untracked, payload.conflicted]) {
    for (const file of group) paths.add(file.path)
  }
  return paths
}
