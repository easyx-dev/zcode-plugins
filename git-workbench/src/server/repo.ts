/**
 * Locating the repository behind the session's working directory.
 *
 * The caller (the panel or the model) never names a filesystem path, so every
 * read starts from the workspace directory the host handed this process and
 * asks git where the repository containing it begins. A session started in
 * `repo/src/deep` therefore browses `repo`.
 */

import { basename, isAbsolute } from 'node:path'
import { runGit } from './run.js'
import type { NoRepoPayload } from '../shared/types.js'

export interface Repository {
  root: string
}

interface CachedRoot {
  value: Repository | NoRepoPayload
  expiresAt: number
}

/**
 * How long a discovered root is trusted.
 *
 * Short on purpose: a session may `git init` between two refreshes. The cache
 * only keeps one panel render (status + diff + log) from re-running
 * `rev-parse` three times.
 */
const CACHE_TTL_MS = 5_000

const cache = new Map<string, CachedRoot>()

/**
 * Find the repository containing a working directory.
 *
 * @param cwd - absolute workspace directory.
 * @returns the repository, or the reason there is none.
 */
export async function resolveRepository(cwd: string): Promise<Repository | NoRepoPayload> {
  if (!isAbsolute(cwd)) {
    return { isRepo: false, reason: 'not-a-repository', message: 'the workspace path is not absolute' }
  }
  const cached = cache.get(cwd)
  if (cached !== undefined && cached.expiresAt > Date.now()) return cached.value

  const result = await runGit(['rev-parse', '--show-toplevel'], { cwd })
  if (result.exitCode !== 0) {
    const misinformation = /not a git repository/i.test(result.stderr)
    const value: NoRepoPayload = misinformation
      ? { isRepo: false, reason: 'not-a-repository', message: 'the workspace is not inside a git repository' }
      : { isRepo: false, reason: 'not-a-repository', message: result.stderr.trim() || 'git could not resolve a repository' }
    cache.set(cwd, { value, expiresAt: Date.now() + CACHE_TTL_MS })
    return value
  }

  // `git` prints the top level with a trailing newline; a path containing a
  // newline is not representable here either, so the first line is the value.
  const root = result.stdout.split('\n')[0]?.trim() ?? ''
  if (root === '') {
    const value: NoRepoPayload = { isRepo: false, reason: 'not-a-repository', message: 'git returned an empty top level' }
    cache.set(cwd, { value, expiresAt: Date.now() + CACHE_TTL_MS })
    return value
  }
  const value: Repository = { root }
  cache.set(cwd, { value, expiresAt: Date.now() + CACHE_TTL_MS })
  return value
}

/** The final path segment of a repository root, for the header. */
export function rootName(root: string): string {
  const name = basename(root)
  return name === '' ? root : name
}
