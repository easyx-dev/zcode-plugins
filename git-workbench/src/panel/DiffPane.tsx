/**
 * One file's comparison, drawn by `@git-diff-view/react` — the same component
 * the reference workbench uses. Its stylesheet is imported as text and injected
 * once; the palette lives in `styles.ts`.
 */

import diffCss from '@git-diff-view/react/styles/diff-view.css'
import { DiffModeEnum, DiffView } from '@git-diff-view/react'
import type { App } from '@modelcontextprotocol/ext-apps'
import { useEffect, useMemo, useState } from 'react'
import type { DiffPayload, DiffSource, FileStatus } from '../shared/types'

const STYLE_ID = 'git-workbench-diff-css'

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID) !== null) return
  const tag = document.createElement('style')
  tag.id = STYLE_ID
  tag.textContent = diffCss
  document.head.appendChild(tag)
}

/** What the pane should compare. */
export interface DiffTarget {
  file: string
  source: DiffSource
  status?: FileStatus
  untracked?: boolean
  commit?: string
}

type Load =
  | { kind: 'loading' }
  | { kind: 'ready'; value: DiffPayload }
  | { kind: 'failed'; message: string }

export interface DiffPaneProps {
  app: App
  target: DiffTarget
  theme: 'light' | 'dark'
  split: boolean
  wrap: boolean
  attempt: number
}

/** Pull the human-readable text out of an MCP tool result. */
function resultText(result: { content?: unknown }): string {
  const content = result.content
  if (!Array.isArray(content)) return '读取失败'
  return content
    .map(block => (typeof block === 'object' && block !== null && 'text' in block ? String((block as { text: unknown }).text) : ''))
    .filter(text => text !== '')
    .join('\n')
}

export function DiffPane({ app, target, theme, split, wrap, attempt }: DiffPaneProps): React.JSX.Element {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })

  useEffect(() => { ensureStyles() }, [])

  useEffect(() => {
    let cancelled = false
    setLoad(current => (current.kind === 'ready' && current.value.path === target.file ? current : { kind: 'loading' }))
    const request = target.commit === undefined
      ? app.callServerTool({
          name: 'git_diff',
          arguments: {
            file: target.file,
            source: target.source,
            ...(target.status === undefined ? {} : { status: target.status }),
            ...(target.untracked === undefined ? {} : { untracked: target.untracked }),
          },
        })
      : app.callServerTool({ name: 'git_commit_diff', arguments: { commit: target.commit, file: target.file } })

    void request.then(result => {
      if (cancelled) return
      if (result.isError === true) {
        setLoad({ kind: 'failed', message: resultText(result) })
        return
      }
      setLoad({ kind: 'ready', value: result.structuredContent as unknown as DiffPayload })
    }).catch((error: unknown) => {
      if (cancelled) return
      setLoad({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    })
    return () => { cancelled = true }
  }, [app, target.file, target.source, target.status, target.untracked, target.commit, attempt])

  const payload = load.kind === 'ready' ? load.value : undefined

  // The component parses the patch once per identity; handing it a fresh object
  // on every poll re-parses and reads as a flicker.
  const data = useMemo(() => {
    if (payload === undefined) return undefined
    return {
      oldFile: { fileName: target.file, content: payload.old?.text ?? '' },
      newFile: { fileName: target.file, content: payload.new?.text ?? '' },
      hunks: payload.patch === '' ? [] : [payload.patch],
    }
  }, [payload, target.file])

  if (load.kind === 'failed') {
    return <div className="gw-placeholder gw-error">{load.message}</div>
  }
  if (payload === undefined || data === undefined) {
    return <div className="gw-loading-line">读取差异…</div>
  }
  if (payload.binary) {
    return <div className="gw-placeholder">二进制文件，不展示差异</div>
  }
  if (payload.patch === '') {
    const modeOnly = payload.status === 'typeChanged'
    return (
      <div className="gw-placeholder">
        <span className="gw-big">{modeOnly ? '仅文件模式变更' : '没有文本差异'}</span>
        <span>{modeOnly ? '权限或文件类型变了，内容没变' : '这一侧的旧内容与新内容一致'}</span>
      </div>
    )
  }

  return (
    <div className="gw-diff-body" data-git-diff={target.file}>
      <DiffView
        key={`${target.file}:${target.source}:${target.commit ?? ''}:${String(payload.patch.length)}`}
        data={data}
        diffViewMode={split ? DiffModeEnum.Split : DiffModeEnum.Unified}
        diffViewTheme={theme}
        diffViewWrap={wrap}
        diffViewFontSize={12}
        diffViewHighlight
        diffViewAddWidget={false}
      />
    </div>
  )
}
