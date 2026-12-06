/**
 * Panel smoke test.
 *
 * Serves the built `panel.html` inside a page that plays the host side of the
 * MCP Apps bridge — answers `ui/initialize` and `tools/call` with fixtures — and
 * drives the panel with a real browser. This covers what the server test cannot:
 * the React tree renders, the diff component parses the patch, and the history
 * tab works.
 *
 * Run after `npm run build`.
 */

import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** Playwright is a development-only dependency; accept it from a sibling checkout. */
async function loadPlaywright() {
  try {
    return await import('playwright')
  } catch {
    const fallback = process.env.PLAYWRIGHT_PATH
    if (fallback === undefined || fallback === '') {
      throw new Error('Playwright is not installed. Run `npm install` here, or set PLAYWRIGHT_PATH to a playwright/index.mjs.')
    }
    return await import(fallback)
  }
}
const { chromium } = await loadPlaywright()

const panelHtml = await readFile(resolve(root, 'dist/panel.html'), 'utf8')

let failures = 0
function check(name, condition, detail) {
  if (condition) {
    console.log(`  ok   ${name}`)
    return
  }
  failures += 1
  console.log(`  FAIL ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

/* ------------------------------------------------------------------------- *
 * Fixtures
 * ------------------------------------------------------------------------- */

const patchOfApp = [
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,4 +1,5 @@',
  ' const start = 1',
  '-const oldValue = 2',
  '+const newValue = 2',
  '+const extra = 3',
  ' const end = 4',
].join('\n')

const status = {
  isRepo: true,
  root: '/tmp/demo-repo',
  rootName: 'demo-repo',
  branch: 'main',
  ahead: 1,
  behind: 2,
  staged: [{ path: 'src/app.ts', status: 'modified', additions: 2, deletions: 1 }],
  unstaged: [
    { path: 'README.md', status: 'modified', additions: 3, deletions: 1 },
    { path: 'src/lib/helper.ts', status: 'added', additions: 12, deletions: 0 },
  ],
  untracked: [{ path: 'notes/todo.md', status: 'added', additions: null, deletions: null }],
  conflicted: [],
  truncated: false,
  readAt: Date.now(),
}

const commits = [
  {
    hash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    shortHash: 'bbbbbbb',
    subject: 'docs: 补充安装说明',
    authorName: 'Chen',
    authoredAt: new Date(Date.now() - 3_600_000).toISOString(),
    refs: ['HEAD -> main'],
  },
  {
    hash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    shortHash: 'aaaaaaa',
    subject: 'feat: 初始版本\n\n带一段正文',
    authorName: 'Chen',
    authoredAt: new Date(Date.now() - 86_400_000).toISOString(),
    refs: [],
  },
]

const commitPayload = {
  commit: {
    ...commits[0],
    subject: 'docs: 补充安装说明',
    body: '补充了 macOS 与 Windows 的安装步骤。',
    parents: ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
  },
  files: [
    { path: 'README.md', status: 'modified', additions: 3, deletions: 1 },
    { path: 'src/app.ts', status: 'modified', additions: 2, deletions: 1 },
  ],
  truncated: false,
}

/* ------------------------------------------------------------------------- *
 * Host page + server
 * ------------------------------------------------------------------------- */

const sideOld = 'const start = 1\nconst oldValue = 2\nconst end = 4\n'
const sideNew = 'const start = 1\nconst newValue = 2\nconst extra = 3\nconst end = 4\n'
const fixtures = { status, commits, commitPayload, patchOfApp, sideOld, sideNew }

const hostPage = `<!doctype html>
<html><body style="margin:0;background:#111">
<iframe id="panel" src="/panel.html" style="width:1200px;height:760px;border:0"></iframe>
<script>
  const fixtures = ${JSON.stringify(fixtures)};
  const frame = document.getElementById('panel');
  window.hostLog = [];
  function diffFor(file) {
    return {
      path: file, status: 'modified', binary: false, additions: 2, deletions: 1, truncated: false,
      patch: fixtures.patchOfApp.replaceAll('src/app.ts', file),
      old: { text: fixtures.sideOld, binary: false, truncated: false },
      new: { text: fixtures.sideNew, binary: false, truncated: false },
    };
  }
  function handleTool(name, args) {
    if (name === 'git_status') return { content: [{ type: 'text', text: 'demo-repo' }], structuredContent: fixtures.status };
    if (name === 'git_diff') return { content: [{ type: 'text', text: 'diff' }], structuredContent: diffFor(args.file) };
    if (name === 'git_log') return { content: [{ type: 'text', text: 'log' }], structuredContent: { commits: fixtures.commits, hasMore: false } };
    if (name === 'git_commit') return { content: [{ type: 'text', text: 'commit' }], structuredContent: fixtures.commitPayload };
    if (name === 'git_commit_diff') return { content: [{ type: 'text', text: 'commit diff' }], structuredContent: diffFor(args.file) };
    return { isError: true, content: [{ type: 'text', text: 'unknown ' + name }] };
  }
  window.addEventListener('message', (event) => {
    const message = event.data;
    if (!message || message.jsonrpc !== '2.0') return;
    if (message.id === undefined) { window.hostLog.push(message.method); return; }
    let result;
    if (message.method === 'ui/initialize') {
      window.hostLog.push('ui/initialize');
      result = {
        protocolVersion: message.params.protocolVersion,
        hostInfo: { name: 'smoke-host', version: '0.0.0' },
        hostCapabilities: { tools: {} },
        hostContext: {
          theme: 'dark',
          displayMode: 'inline',
          availableDisplayModes: ['inline', 'fullscreen'],
          styles: { variables: {
            '--color-background-primary': '#0d1117',
            '--color-background-secondary': '#161b22',
            '--color-text-primary': '#e6edf3',
            '--color-text-secondary': '#9da7b3',
            '--color-border-primary': '#30363d',
            '--color-text-info': '#2f81f7',
          } },
        },
      };
    } else {
      window.hostLog.push(message.params.name);
      result = handleTool(message.params.name, message.params.arguments ?? {});
    }
    frame.contentWindow.postMessage({ jsonrpc: '2.0', id: message.id, result }, '*');
  });
</script>
</body></html>`

const server = createServer(async (req, res) => {
  if (req.url === '/panel.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(panelHtml)
    return
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(hostPage)
})
await new Promise(done => server.listen(0, '127.0.0.1', done))
const origin = `http://127.0.0.1:${server.address().port}`

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const consoleErrors = []
page.on('pageerror', error => consoleErrors.push(String(error)))
page.on('console', message => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})
await page.goto(origin)
const frame = page.frameLocator('#panel')

try {
  console.log('changes')

  await frame.locator('.gw-repo-name').waitFor({ timeout: 10_000 })
  check('header shows the repository', (await frame.locator('.gw-repo-name').innerText()) === 'demo-repo')
  check('branch with divergence', (await frame.locator('.gw-branch').innerText()).includes('↑1'))
  check('dark theme applied', (await frame.locator('.gw-root').getAttribute('data-theme')) === 'dark')

  await frame.locator('.gw-row').first().waitFor({ timeout: 10_000 })
  const rowText = await frame.locator('.gw-row').allInnerTexts()
  check('tree lists files', rowText.some(text => text.includes('app.ts')), rowText.join(' | '))
  check('directories are drawn', rowText.some(text => text.includes('src')), rowText.join(' | '))

  // The first selection is automatic; a diff must be on screen without clicking.
  await frame.locator('.diff-tailwindcss-wrapper').first().waitFor({ timeout: 10_000 })
  check('diff renders on first paint', (await frame.locator('.diff-tailwindcss-wrapper').count()) > 0)

  // Click the unstaged README row.
  const readme = frame.locator('.gw-row', { hasText: 'README.md' }).first()
  await readme.click()
  await frame.locator('.gw-diff-head', { hasText: 'README.md' }).waitFor({ timeout: 10_000 })
  check('selected file header', (await frame.locator('.gw-diff-head').innerText()).includes('README.md'))
  check('diff rows carry content', (await frame.locator('.diff-tailwindcss-wrapper').innerText()).includes('newValue'))

  await page.screenshot({ path: resolve(root, 'test/artifacts/changes.png') })

  console.log('history')
  await frame.locator('.gw-tab', { hasText: '历史' }).click()
  await frame.locator('.gw-commit-row').first().waitFor({ timeout: 10_000 })
  check('commit list', (await frame.locator('.gw-commit-row').count()) === 2)
  await frame.locator('.gw-commit-row', { hasText: '补充安装说明' }).click()
  await frame.locator('.gw-commit-title').waitFor({ timeout: 10_000 })
  check('commit detail title', (await frame.locator('.gw-commit-title').innerText()).includes('补充安装说明'))
  check('commit body', (await frame.locator('.gw-commit-body').innerText()).includes('macOS'))

  await frame.locator('.gw-row', { hasText: 'README.md' }).click()
  await frame.locator('.gw-file-head', { hasText: 'README.md' }).waitFor({ timeout: 10_000 })
  await frame.locator('.diff-tailwindcss-wrapper').first().waitFor({ timeout: 10_000 })
  check('commit file diff', (await frame.locator('.diff-tailwindcss-wrapper').count()) > 0)
  await page.screenshot({ path: resolve(root, 'test/artifacts/history.png') })

  check('no page errors', consoleErrors.length === 0, consoleErrors.join(' | '))
} finally {
  await browser.close()
  server.close()
}

if (failures > 0) {
  console.error(`\n${String(failures)} check(s) failed`)
  process.exit(1)
}
console.log('\nall panel checks passed')
