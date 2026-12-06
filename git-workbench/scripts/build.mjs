/**
 * Build both halves of the plugin into `dist/`.
 *
 * The server bundle is one ESM file with the MCP SDK inlined, so the installed
 * plugin needs no `node_modules`. The panel is a single self-contained HTML
 * file — script and stylesheet inlined — because a workbench surface is one MCP
 * resource; there is no place for sibling asset URLs to resolve against.
 */

import { build } from 'esbuild'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(root, 'dist')

await mkdir(dist, { recursive: true })

await build({
  entryPoints: [resolve(root, 'src/server/main.ts')],
  outfile: resolve(dist, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: false,
  // The panel HTML is read from disk at runtime, so the bundle stays one file.
  external: [],
  logLevel: 'warning',
})

const panel = await build({
  entryPoints: [resolve(root, 'src/panel/main.tsx')],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  jsx: 'automatic',
  charset: 'utf8',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'text' },
  logLevel: 'warning',
})

const script = panel.outputFiles[0]
if (script === undefined) throw new Error('esbuild produced no panel script')
// `</script>` inside the bundle (a string literal in React or the diff library)
// would close the inline tag early; escaping the slash keeps the HTML parseable.
const inlineScript = script.text.replaceAll('</script>', '<\\/script>')
const template = await readFile(resolve(root, 'src/panel/shell.html'), 'utf8')
const html = template.replace('<!--PANEL_SCRIPT-->', () => `<script>${inlineScript}</script>`)
await writeFile(resolve(dist, 'panel.html'), html, 'utf8')

const size = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`
console.log(`[git-workbench] server.mjs ${size((await readFile(resolve(dist, 'server.mjs'))).byteLength)}`)
console.log(`[git-workbench] panel.html ${size(Buffer.byteLength(html))}`)
