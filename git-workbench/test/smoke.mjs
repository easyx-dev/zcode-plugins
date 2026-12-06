/**
 * Server smoke test: build a throwaway repository, start the bundled server over
 * stdio, and exercise every tool plus the panel resource.
 *
 * The test is hermetic: the repository lives in a temp directory, and git runs
 * with `-c user.*` rather than relying on any global configuration.
 */

import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile, mkdir, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bundle = resolve(root, 'dist/server.mjs')
const panelFile = resolve(root, 'dist/panel.html')

let failures = 0
function check(name, condition, detail) {
  if (condition) {
    console.log(`  ok   ${name}`)
    return
  }
  failures += 1
  console.log(`  FAIL ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

function git(repo, ...args) {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    cwd: repo,
    encoding: 'utf8',
  })
}

async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args })
  return result
}

const repo = await mkdtemp(join(tmpdir(), 'git-workbench-'))
try {
  git(repo, 'init', '-q', '-b', 'main')
  await writeFile(join(repo, 'tracked.txt'), 'one\ntwo\nthree\n')
  await writeFile(join(repo, 'staged.txt'), 'alpha\n')
  await mkdir(join(repo, 'src'), { recursive: true })
  await writeFile(join(repo, 'src', 'app.js'), 'const a = 1\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-q', '-m', 'first commit')

  // One path in each bucket, plus a clean tree for the commit diff.
  await writeFile(join(repo, 'tracked.txt'), 'one\ntwo changed\nthree\nfour\n')
  await writeFile(join(repo, 'staged.txt'), 'alpha\nbeta\n')
  git(repo, 'add', 'staged.txt')
  await writeFile(join(repo, 'untracked.txt'), 'brand new\n')
  await writeFile(join(repo, 'src', 'app.js'), 'const a = 2\n')

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [bundle],
    env: { ...process.env, ZCODE_PROJECT_DIR: repo },
    stderr: 'pipe',
  })
  const client = new Client({ name: 'smoke', version: '1.0.0' }, { capabilities: {} })
  await client.connect(transport)

  console.log('tools')
  const tools = await client.listTools()
  const names = tools.tools.map(tool => tool.name).sort()
  check('lists all five tools', names.join(',') === 'git_commit,git_commit_diff,git_diff,git_log,git_status', names.join(','))
  check('app visibility on git_diff', JSON.stringify(tools.tools.find(t => t.name === 'git_diff')?._meta ?? {}).includes('app'))

  console.log('git_status')
  const status = await call(client, 'git_status')
  const s = status.structuredContent
  check('is a repo', s?.isRepo === true)
  check('root name', s?.rootName === repo.split('/').pop())
  check('branch is main', s?.branch === 'main')
  check('staged bucket', s?.staged?.some(f => f.path === 'staged.txt'), JSON.stringify(s?.staged))
  check('unstaged bucket has both files', ['tracked.txt', 'src/app.js'].every(p => s?.unstaged?.some(f => f.path === p)), JSON.stringify(s?.unstaged))
  check('untracked bucket', s?.untracked?.some(f => f.path === 'untracked.txt'), JSON.stringify(s?.untracked))
  check('line counts present', (s?.unstaged?.find(f => f.path === 'tracked.txt')?.additions ?? 0) > 0)

  console.log('git_diff')
  const worktree = (await call(client, 'git_diff', { file: 'tracked.txt', source: 'worktree', status: 'modified' })).structuredContent
  check('worktree patch has headers', worktree?.patch?.includes('+++ b/tracked.txt'), worktree?.patch?.slice(0, 80))
  check('worktree old side is the index', worktree?.old?.text?.includes('two\n'), JSON.stringify(worktree?.old))
  check('worktree new side is the file', worktree?.new?.text?.includes('two changed'), JSON.stringify(worktree?.new?.text?.slice(0, 40)))
  check('worktree line counts', worktree?.additions === 2 && worktree?.deletions === 1, `${worktree?.additions}/${worktree?.deletions}`)

  const staged = (await call(client, 'git_diff', { file: 'staged.txt', source: 'staged', status: 'modified' })).structuredContent
  check('staged patch', staged?.patch?.includes('+beta'), staged?.patch)
  check('staged old side is HEAD', staged?.old?.text === 'alpha\n', JSON.stringify(staged?.old))

  const untracked = (await call(client, 'git_diff', { file: 'untracked.txt', source: 'worktree', status: 'added', untracked: true })).structuredContent
  check('untracked becomes an addition', untracked?.status === 'added' && untracked?.patch?.includes('+brand new'))
  check('untracked has no old side', untracked?.old === undefined)

  const rejected = await call(client, 'git_diff', { file: '../escape', source: 'worktree' })
  check('path traversal refused', rejected.isError === true, JSON.stringify(rejected))
  const unlisted = await call(client, 'git_diff', { file: 'src/app.js.bak', source: 'worktree' })
  check('unlisted path refused', unlisted.isError === true, JSON.stringify(unlisted))

  console.log('git_log / git_commit')
  const log = (await call(client, 'git_log', { limit: 10 })).structuredContent
  check('one commit', log?.commits?.length === 1, JSON.stringify(log?.commits))
  const hash = log?.commits?.[0]?.hash
  const commit = (await call(client, 'git_commit', { commit: hash })).structuredContent
  check('commit changed tracked.txt', commit?.files?.some(f => f.path === 'tracked.txt'), JSON.stringify(commit?.files))
  const commitDiff = (await call(client, 'git_commit_diff', { commit: hash, file: 'tracked.txt' })).structuredContent
  check('commit diff patch', commitDiff?.patch?.includes('+one'), commitDiff?.patch?.slice(0, 60))
  check('commit diff has parent side', commitDiff?.old === undefined, 'root commit has no parent side')

  console.log('not a repository')
  const plainDir = await mkdtemp(join(tmpdir(), 'git-workbench-plain-'))
  try {
    const plainTransport = new StdioClientTransport({
      command: process.execPath,
      args: [bundle],
      env: { ...process.env, ZCODE_PROJECT_DIR: plainDir },
      stderr: 'pipe',
    })
    const plainClient = new Client({ name: 'smoke-plain', version: '1.0.0' }, { capabilities: {} })
    await plainClient.connect(plainTransport)
    const plain = (await plainClient.callTool({ name: 'git_status', arguments: {} })).structuredContent
    check('empty state outside a repository', plain?.isRepo === false && plain?.reason === 'not-a-repository', JSON.stringify(plain))
    await plainClient.close()
  } finally {
    await rm(plainDir, { recursive: true, force: true })
  }

  console.log('panel resource')
  const resources = await client.listResources()
  const panel = resources.resources.find(resource => resource.uri === 'ui://git-workbench/panel.html')
  check('panel resource listed', panel !== undefined, JSON.stringify(resources.resources.map(r => r.uri)))
  if (panel !== undefined && existsSync(panelFile)) {
    const read = await client.readResource({ uri: panel.uri })
    const text = read.contents?.[0]?.text ?? ''
    check('panel html has the app script', text.includes('<div id="root">') || text.includes('id="root"'))
    check('panel mime type', read.contents?.[0]?.mimeType === 'text/html;profile=mcp-app')
    check('panel html is the built bundle', Buffer.byteLength(text) > 100_000, `${Buffer.byteLength(text)} bytes`)
  } else if (!existsSync(panelFile)) {
    console.log('  skip panel read (dist/panel.html not built yet)')
  }

  await client.close()
} finally {
  await rm(repo, { recursive: true, force: true })
}

if (failures > 0) {
  console.error(`\n${String(failures)} check(s) failed`)
  process.exit(1)
}
console.log('\nall checks passed')
