/** Static checks for the plugin manifest, catalog and shipped resources. */

import { readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const pluginDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const marketPath = resolve(pluginDir, '..', 'marketplace.json')

let failures = 0
function check(name, condition, detail) {
  if (condition) {
    console.log(`  ok   ${name}`)
    return
  }
  failures += 1
  console.log(`  FAIL ${name}${detail === undefined ? '' : ` — ${detail}`}`)
}

const exists = async path => {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

const manifest = JSON.parse(await readFile(join(pluginDir, '.zcode-plugin/plugin.json'), 'utf8'))
const market = JSON.parse(await readFile(marketPath, 'utf8'))

console.log('manifest')
check('name matches the directory', manifest.name === pluginDir.split('/').pop(), manifest.name)
check('name is a valid slug', /^[a-z0-9][a-z0-9._-]{0,127}$/.test(manifest.name))
check('semantic version', /^\d+\.\d+\.\d+/.test(manifest.version), manifest.version)
check('description present', typeof manifest.description === 'string' && manifest.description.length > 20)
check('skills directory declared', manifest.skills === 'skills')
check('skill exists', await exists(join(pluginDir, 'skills/git-workbench/SKILL.md')))

console.log('server')
const server = manifest.mcpServers?.git
check('server declared', server !== undefined)
check('stdio transport', server?.type === 'stdio')
check('node command', server?.command === 'node')
check('entry point exists', await exists(join(pluginDir, 'dist/server.mjs')))
check('plugin root token used', JSON.stringify(server?.args ?? []).includes('${ZCODE_PLUGIN_ROOT}'))
check('project dir token used', server?.cwd === '${ZCODE_PROJECT_DIR}')

console.log('surface')
const surface = manifest.ui?.surfaces?.[0]
check('one surface', manifest.ui?.surfaces?.length === 1)
check('surface id', surface?.id === 'git')
check('surface names a declared server', Object.hasOwn(manifest.mcpServers ?? {}, surface?.server ?? ''), surface?.server)
check('surface uri scheme', surface?.resourceUri === 'ui://git-workbench/panel.html', surface?.resourceUri)
check('session availability', surface?.availability === 'session')
check('title localized', typeof surface?.title === 'object' && typeof surface?.title?.['zh-CN'] === 'string')
check('icon is git-branch', surface?.icon === 'git-branch')
check('panel html exists', await exists(join(pluginDir, 'dist/panel.html')))

console.log('marketplace')
const entry = market.plugins?.find(candidate => candidate.name === manifest.name)
check('catalog entry', entry !== undefined)
check('catalog version matches', entry?.version === manifest.version, `${entry?.version} vs ${manifest.version}`)
check('relative source', entry?.source === './git-workbench', entry?.source)
check('source resolves inside the market root', entry?.source?.startsWith('./') && !entry.source.includes('..'))
check('display name', typeof entry?.displayName === 'string' && entry.displayName.length > 0)
check('catalog name is dev-prefixed', market.name?.startsWith('dev-'), market.name)

console.log('hygiene')
const distFiles = await Promise.all(['dist/server.mjs', 'dist/panel.html'].map(name => stat(join(pluginDir, name))))
check('server bundle is non-trivial', distFiles[0].size > 100_000, `${distFiles[0].size} bytes`)
check('panel bundle is non-trivial', distFiles[1].size > 500_000, `${distFiles[1].size} bytes`)
const panelHtml = await readFile(join(pluginDir, 'dist/panel.html'), 'utf8')
check('panel html inlines the script', panelHtml.includes('<script>'))
check('panel html has the root element', panelHtml.includes('id="root"'))

if (failures > 0) {
  console.error(`\n${String(failures)} check(s) failed`)
  process.exit(1)
}
console.log('\nall manifest checks passed')
