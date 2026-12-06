/**
 * Running git without a shell.
 *
 * Four properties matter, and `execFile` gives none of them for free:
 *
 *   - **argv, never a shell.** A path with a space or a quote stays one argv
 *     element, so it can never become syntax.
 *   - **a scrubbed environment.** Global/system configuration is pinned to the
 *     null device, so a user's alias, pager or `diff.external` cannot change a
 *     read, and every `GIT_*` variable that points git at another repository or
 *     names a program to run is deleted.
 *   - **bounded output and time.** A huge repository and a slow filesystem are
 *     both explicit limits, not inherited ones.
 *   - **no external diff.** `--no-ext-diff` / `--no-textconv` keep a repository
 *     from executing a program chosen by its own config to produce the body.
 *
 * A non-zero exit is returned, not thrown: "is this a repository?" and "does
 * this ref exist?" are questions whose answers are exit codes.
 */

import { execFile } from 'node:child_process'

/** Bytes of stdout retained per command. */
const MAX_BYTES = 8 * 1024 * 1024

/** Retained stderr tail, for diagnostics only. */
const STDERR_BYTES = 16 * 1024

/** Default wall-clock budget for one command. */
export const DEFAULT_TIMEOUT_MS = 10_000

/** Flags every `git diff` / `git show` read carries. */
export const NO_EXTERNAL_DIFF = ['--no-ext-diff', '--no-textconv'] as const

/**
 * The environment every git child runs under.
 *
 * `GIT_CONFIG_COUNT=0` alone does not make git ignore configuration files, so
 * the global and system files are pinned to `/dev/null` and the system file is
 * disabled outright. The tombstones cover the variables that redirect git at
 * another repository or object store.
 */
function buildEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  // A key set to `undefined` would be stringified to "undefined" by
  // `child_process`, so the redirect variables are deleted outright.
  for (const name of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES',
    'GIT_COMMON_DIR',
    'GIT_NAMESPACE',
    'GIT_EXTERNAL_DIFF',
  ]) {
    delete env[name]
  }
  return {
    ...env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '0',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    LC_ALL: 'C',
  }
}

const GIT_ENV = buildEnvironment()

/** One settled git command. */
export interface GitResult {
  exitCode: number | null
  stdout: string
  stderr: string
  truncated: boolean
}

/** Per-command facts. */
export interface GitRunOptions {
  /** Directory the command runs in. */
  cwd: string
  /** Caller lifetime. */
  signal?: AbortSignal
  /** In-memory stdout cap for this command. */
  maxBytes?: number
  /** Wall-clock budget for this command. */
  timeoutMs?: number
}

/** A rejected request: the caller's input, not the repository's state. */
export class GitRequestError extends Error {
  readonly kind: 'invalid' | 'timeout'

  constructor(message: string, kind: 'invalid' | 'timeout' = 'invalid') {
    super(message)
    this.name = 'GitRequestError'
    this.kind = kind
  }
}

/**
 * Run one git command to completion.
 *
 * @param args - git arguments; never shell-interpreted.
 * @param options - working directory, lifetime, and limits.
 * @returns the exit facts and collected output.
 */
export function runGit(args: readonly string[], options: GitRunOptions): Promise<GitResult> {
  const maxBytes = options.maxBytes ?? MAX_BYTES
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      [...args],
      {
        cwd: options.cwd,
        env: GIT_ENV,
        encoding: 'utf8',
        maxBuffer: maxBytes,
        timeout: timeoutMs,
        killSignal: 'SIGTERM',
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const failure = error as (NodeJS.ErrnoException & { code?: number | string; killed?: boolean }) | null
        if (failure !== null && failure.code === 'ENOENT') {
          reject(new GitRequestError('git is not installed or not on PATH', 'invalid'))
          return
        }
        const truncated = (failure as { code?: string } | null)?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
          || (stdout?.length ?? 0) >= maxBytes
        const killed = (failure as { killed?: boolean } | null)?.killed === true
        if (killed) {
          reject(new GitRequestError(`git ${args[0] ?? ''} timed out`, 'timeout'))
          return
        }
        resolve({
          // `execFile` reports a non-zero exit as an error but still fills the output.
          exitCode: failure === null ? 0 : typeof failure.code === 'number' ? failure.code : 1,
          stdout: stdout ?? '',
          stderr: (stderr ?? '').slice(-STDERR_BYTES),
          truncated,
        })
      },
    )
    // The caller's abort kills the child rather than leaving it running.
    options.signal?.addEventListener('abort', () => { child.kill('SIGTERM') }, { once: true })
    if (options.signal?.aborted === true) child.kill('SIGTERM')
  })
}

/**
 * Run git and reject a failed command with its stderr tail.
 *
 * @returns the settled result of a command that exited zero.
 */
export async function runGitOk(args: readonly string[], options: GitRunOptions): Promise<GitResult> {
  const result = await runGit(args, options)
  if (result.exitCode !== 0) {
    const detail = result.stderr.trim().split('\n').slice(0, 3).join('; ')
    throw new Error(`git ${args[0] ?? ''} failed (${String(result.exitCode)}): ${detail}`)
  }
  return result
}
