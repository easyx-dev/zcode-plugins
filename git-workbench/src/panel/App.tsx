/**
 * The workbench tab: a change tree on the left, one comparison on the right,
 * and the commit history behind a tab of its own.
 *
 * Data arrives through the MCP App bridge (`app.callServerTool`), so the panel
 * and the model read the same server with the same validation. Polling keeps
 * the tree live without flashing the comparison: a refresh replaces the tree
 * only, and the diff pane is re-keyed by the comparison's identity.
 */

import {
  applyDocumentTheme,
  applyHostStyleVariables,
  useApp,
} from '@modelcontextprotocol/ext-apps/react'
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CommitPayload, CommitSummary, FileChange, LogPayload, StatusResult } from '../shared/types'
import { ChangesSidebar } from './ChangesSidebar'
import type { ChangeSelection, SectionKey } from './ChangesSidebar'
import { CommitView } from './CommitView'
import { DiffPane } from './DiffPane'
import type { DiffTarget } from './DiffPane'
import { HistorySidebar } from './HistorySidebar'
import { panelCss } from './styles'

type Load<T> =
  | { kind: 'loading' }
  | { kind: 'ready'; value: T }
  | { kind: 'failed'; message: string }

const SIDEBAR_KEY = 'gw:sidebar-width'
const POLL_MS = 5_000
/** Below this body width the tree and the comparison stack instead of splitting. */
const NARROW_BODY = 520
/** Space the comparison keeps when the two panes sit side by side. */
const MIN_DIFF_WIDTH = 240

/** Install the panel stylesheet once. */
function installStyles(): void {
  if (document.getElementById('git-workbench-css') !== null) return
  const tag = document.createElement('style')
  tag.id = 'git-workbench-css'
  tag.textContent = panelCss
  document.head.appendChild(tag)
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

function totalChanges(status: StatusResult): number {
  if (!status.isRepo) return 0
  return status.staged.length + status.unstaged.length + status.untracked.length + status.conflicted.length
}

/** The row a fresh panel opens first, in the order the sections are drawn. */
function firstChange(status: StatusResult): ChangeSelection | undefined {
  if (!status.isRepo) return undefined
  const staged = status.staged[0]
  if (staged !== undefined) return { file: staged.path, source: 'staged', status: staged.status, untracked: false }
  const unstaged = status.unstaged[0]
  if (unstaged !== undefined) return { file: unstaged.path, source: 'worktree', status: unstaged.status, untracked: false }
  const untracked = status.untracked[0]
  if (untracked !== undefined) return { file: untracked.path, source: 'worktree', status: 'added', untracked: true }
  const conflicted = status.conflicted[0]
  if (conflicted !== undefined) return { file: conflicted.path, source: 'worktree', status: 'conflicted', untracked: false }
  return undefined
}

/** Whether the selected row still exists after a refresh. */
function stillChanged(status: StatusResult, selection: ChangeSelection): boolean {
  if (!status.isRepo) return false
  const entries = selection.source === 'staged'
    ? status.staged
    : [...status.unstaged, ...status.untracked, ...status.conflicted]
  return entries.some(entry => entry.path === selection.file)
}

function emptyCollapsed(): Record<SectionKey, Set<string>> {
  return { staged: new Set(), unstaged: new Set(), untracked: new Set(), conflicted: new Set() }
}

export function App(): React.JSX.Element {
  installStyles()

  const { app, isConnected, error: connectError } = useApp({
    appInfo: { name: 'git-workbench', version: '0.1.0' },
    capabilities: {},
    autoResize: false,
  })
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  const [tab, setTab] = useState<'changes' | 'history'>('changes')
  const [statusLoad, setStatusLoad] = useState<Load<StatusResult>>({ kind: 'loading' })
  const [refreshError, setRefreshError] = useState<string | undefined>(undefined)
  const [selection, setSelection] = useState<ChangeSelection | undefined>(undefined)
  const [diffAttempt, setDiffAttempt] = useState(0)
  const [split, setSplit] = useState(true)
  const [wrap, setWrap] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [collapsed, setCollapsed] = useState<Record<SectionKey, Set<string>>>(emptyCollapsed)
  const [openSections, setOpenSections] = useState<Set<SectionKey>>(
    () => new Set<SectionKey>(['staged', 'unstaged', 'untracked', 'conflicted']),
  )
  const [sideWidth, setSideWidth] = useState<number>(() => {
    const saved = Number(window.localStorage.getItem(SIDEBAR_KEY))
    return Number.isFinite(saved) && saved >= 180 ? saved : 300
  })
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const bodyObserver = useRef<ResizeObserver | null>(null)
  const [bodyWidth, setBodyWidth] = useState(0)
  /** Attach the width observer when the body first mounts (before that it is a placeholder). */
  const attachBody = useCallback((element: HTMLDivElement | null): void => {
    bodyObserver.current?.disconnect()
    bodyObserver.current = null
    bodyRef.current = element
    if (element === null) return
    const update = (): void => { setBodyWidth(element.clientWidth) }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(element)
    bodyObserver.current = observer
  }, [])

  const [commits, setCommits] = useState<CommitSummary[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [logLoaded, setLogLoaded] = useState(false)
  const [logLoading, setLogLoading] = useState(false)
  const [logError, setLogError] = useState<string | undefined>(undefined)
  const [selectedCommit, setSelectedCommit] = useState<string | undefined>(undefined)
  const [commitLoad, setCommitLoad] = useState<Load<CommitPayload> | undefined>(undefined)
  const [commitFile, setCommitFile] = useState<FileChange | undefined>(undefined)
  const [commitAttempt, setCommitAttempt] = useState(0)

  /** One tool call, normalized to structured content or a readable error. */
  const call = useCallback(async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (app === null) throw new Error('还没有连上宿主')
    const result = await app.callServerTool({ name, arguments: args })
    if (result.isError === true) throw new Error(resultText(result))
    return result.structuredContent
  }, [app])

  // Host theme and style variables: applied once on connect and on every change.
  useEffect(() => {
    if (app === null) return
    const applyContext = (context: McpUiHostContext | undefined): void => {
      if (context?.theme !== undefined) {
        setTheme(context.theme)
        applyDocumentTheme(context.theme)
      }
      if (context?.styles?.variables !== undefined) applyHostStyleVariables(context.styles.variables)
    }
    applyContext(app.getHostContext())
    app.onhostcontextchanged = applyContext
    return () => { app.onhostcontextchanged = undefined }
  }, [app, isConnected])

  const refreshStatus = useCallback(async (silent: boolean): Promise<void> => {
    if (app === null) return
    if (!silent) setStatusLoad({ kind: 'loading' })
    try {
      const value = await call('git_status', {}) as StatusResult
      setStatusLoad({ kind: 'ready', value })
      setRefreshError(undefined)
      setSelection(current => (current === undefined || stillChanged(value, current) ? current : undefined))
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error)
      if (silent) setRefreshError(message)
      else setStatusLoad({ kind: 'failed', message })
    }
  }, [app, call])

  useEffect(() => {
    if (isConnected) void refreshStatus(false)
  }, [isConnected, refreshStatus])

  // Open something as soon as a repository answers: an empty right pane on
  // first paint makes the tab look broken.
  useEffect(() => {
    if (statusLoad.kind !== 'ready' || selection !== undefined) return
    const first = firstChange(statusLoad.value)
    if (first !== undefined) setSelection(first)
  }, [statusLoad, selection])

  const loadLog = useCallback(async (skip: number): Promise<void> => {
    if (app === null) return
    setLogLoading(true)
    setLogError(undefined)
    try {
      const page = await call('git_log', { limit: 50, skip }) as LogPayload
      setCommits(current => (skip === 0 ? page.commits : [...current, ...page.commits]))
      setHasMore(page.hasMore)
      setLogLoaded(true)
    } catch (error: unknown) {
      setLogError(error instanceof Error ? error.message : String(error))
    } finally {
      setLogLoading(false)
    }
  }, [app, call])

  useEffect(() => {
    if (tab !== 'history' || logLoaded || logLoading || app === null) return
    void loadLog(0)
  }, [tab, logLoaded, logLoading, app, loadLog])

  useEffect(() => {
    if (tab !== 'history' || selectedCommit !== undefined || commits.length === 0) return
    setSelectedCommit(commits[0]?.hash)
  }, [tab, selectedCommit, commits])

  useEffect(() => {
    if (selectedCommit === undefined || app === null) return
    let cancelled = false
    setCommitFile(undefined)
    setCommitLoad({ kind: 'loading' })
    void call('git_commit', { commit: selectedCommit })
      .then(payload => {
        if (!cancelled) setCommitLoad({ kind: 'ready', value: payload as CommitPayload })
      })
      .catch((error: unknown) => {
        if (!cancelled) setCommitLoad({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
      })
    return () => { cancelled = true }
  }, [selectedCommit, app, call, commitAttempt])

  // Live tree: poll while the changes tab is visible. A silent refresh keeps the
  // old tree in place, so a slow read never blanks the panel.
  useEffect(() => {
    if (!isConnected || !autoRefresh || tab !== 'changes') return
    const timer = window.setInterval(() => { void refreshStatus(true) }, POLL_MS)
    return () => { window.clearInterval(timer) }
  }, [isConnected, autoRefresh, tab, refreshStatus])

  // A narrow side pane cannot hold a 300 px tree and a comparison at once. The
  // callback ref above tracks the body width so the layout can stack, and keeps
  // the split honest when wide.
  const narrow = bodyWidth > 0 && bodyWidth < NARROW_BODY
  const effectiveSideWidth = bodyWidth === 0
    ? sideWidth
    : Math.max(180, Math.min(sideWidth, bodyWidth - MIN_DIFF_WIDTH))

  const beginResize = (event: React.MouseEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = sideWidth
    const move = (moveEvent: MouseEvent): void => {
      const next = Math.min(Math.max(startWidth + moveEvent.clientX - startX, 180), 560)
      setSideWidth(next)
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setSideWidth(current => {
        window.localStorage.setItem(SIDEBAR_KEY, String(current))
        return current
      })
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const toggleDir = (section: SectionKey, path: string): void => {
    setCollapsed(current => {
      const next = new Set(current[section])
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return { ...current, [section]: next }
    })
  }

  const toggleSection = (section: SectionKey): void => {
    setOpenSections(current => {
      const next = new Set(current)
      if (next.has(section)) next.delete(section)
      else next.add(section)
      return next
    })
  }

  const status = statusLoad.kind === 'ready' ? statusLoad.value : undefined
  const headTarget: DiffTarget | undefined = commitFile !== undefined && selectedCommit !== undefined
    ? { file: commitFile.path, source: 'commit', status: commitFile.status, commit: selectedCommit }
    : selection === undefined
      ? undefined
      : {
          file: selection.file,
          source: selection.source,
          status: selection.status,
          untracked: selection.untracked,
        }

  const refresh = (): void => {
    if (tab === 'changes') {
      void refreshStatus(false)
      setDiffAttempt(value => value + 1)
    } else {
      setLogLoaded(false)
      setCommitAttempt(value => value + 1)
    }
  }

  if (connectError !== null) {
    return <div className="gw-placeholder gw-error">连接宿主失败：{connectError.message}</div>
  }
  if (!isConnected || app === null) {
    return <div className="gw-placeholder">正在连接…</div>
  }

  const changeCount = status === undefined ? 0 : totalChanges(status)
  const repoLabel = status !== undefined && status.isRepo ? status.rootName : 'Git'

  return (
    <div className="gw-root" data-theme={theme}>
      <header className="gw-header">
        <div className="gw-repo">
          <span className="gw-repo-name" title={status !== undefined && status.isRepo ? status.root : undefined}>{repoLabel}</span>
          {status !== undefined && status.isRepo && status.branch !== undefined && (
            <span className="gw-branch" title={status.branch}>
              {status.branch}
              {(status.ahead ?? 0) > 0 && <span className="gw-ahead">{`↑${String(status.ahead ?? 0)}`}</span>}
              {(status.behind ?? 0) > 0 && <span className="gw-behind">{`↓${String(status.behind ?? 0)}`}</span>}
            </span>
          )}
        </div>
        <nav className="gw-tabs">
          <button type="button" className="gw-tab" data-active={tab === 'changes'} onClick={() => { setTab('changes') }}>
            改动{changeCount > 0 && <span className="gw-count">{changeCount}</span>}
          </button>
          <button type="button" className="gw-tab" data-active={tab === 'history'} onClick={() => { setTab('history') }}>
            历史
          </button>
        </nav>
        <div className="gw-actions">
          {tab === 'changes' && (
            <>
              <div className="gw-toggle" role="group" aria-label="对比布局">
                <button type="button" data-active={split} onClick={() => { setSplit(true) }}>并排</button>
                <button type="button" data-active={!split} onClick={() => { setSplit(false) }}>单栏</button>
              </div>
              <button
                type="button"
                className="gw-icon-btn"
                data-active={wrap}
                title="长行自动换行"
                onClick={() => { setWrap(value => !value) }}
              >
                换行
              </button>
              <button
                type="button"
                className="gw-icon-btn"
                data-active={autoRefresh}
                title="每 5 秒自动刷新"
                onClick={() => { setAutoRefresh(value => !value) }}
              >
                自动刷新
              </button>
            </>
          )}
          <button type="button" className="gw-icon-btn" title="立即刷新" onClick={refresh} disabled={tab === 'changes' && statusLoad.kind === 'loading'}>
            ↻
          </button>
        </div>
      </header>

      {refreshError !== undefined && <div className="gw-banner">刷新失败：{refreshError}</div>}

      <div className="gw-body" ref={attachBody} data-narrow={narrow}>
        <aside className="gw-side" style={narrow ? undefined : { width: `${String(effectiveSideWidth)}px` }}>
          {tab === 'changes' && status !== undefined && status.isRepo && (
            <ChangesSidebar
              status={status}
              selection={selection}
              onSelect={setSelection}
              collapsed={collapsed}
              onToggleDir={toggleDir}
              openSections={openSections}
              onToggleSection={toggleSection}
            />
          )}
          {tab === 'changes' && (status === undefined || !status.isRepo) && (
            <div className="gw-loading-line">
              {statusLoad.kind === 'failed' ? '读取失败' : status !== undefined ? '不是 Git 仓库' : '读取仓库…'}
            </div>
          )}
          {tab === 'history' && (
            <HistorySidebar
              commits={commits}
              selected={selectedCommit}
              loading={logLoading}
              hasMore={hasMore}
              onSelect={hash => { setSelectedCommit(hash) }}
              onMore={() => { void loadLog(commits.length) }}
            />
          )}
        </aside>
        <div className="gw-gutter" onMouseDown={beginResize} onDoubleClick={() => { setSideWidth(300) }} />

        <section className="gw-main">
          {tab === 'changes' ? (
            <>
              {statusLoad.kind === 'failed' && (
                <div className="gw-placeholder gw-error"><span className="gw-big">读不到仓库</span><span>{statusLoad.message}</span></div>
              )}
              {statusLoad.kind === 'loading' && <div className="gw-loading-line">读取仓库…</div>}
              {status !== undefined && !status.isRepo && (
                <div className="gw-placeholder">
                  <span className="gw-big">这里不是一个 Git 仓库</span>
                  <span>{status.message}</span>
                  <span>在工作区根目录运行 <code>git init</code> 后点刷新</span>
                </div>
              )}
              {status !== undefined && status.isRepo && headTarget === undefined && (
                changeCount === 0 ? (
                  <div className="gw-placeholder">
                    <span className="gw-big">没有待提交的改动</span>
                    <span>在会话里修改文件后，这里会自动刷新</span>
                  </div>
                ) : (
                  <div className="gw-placeholder"><span className="gw-big">选择一个文件</span><span>左侧改动树里点一行即可查看差异</span></div>
                )
              )}
              {status !== undefined && status.isRepo && headTarget !== undefined && (
                <>
                  <div className="gw-diff-head">
                    <span className="gw-diff-path">{headTarget.file}</span>
                  </div>
                  <DiffPane
                    app={app}
                    target={headTarget}
                    theme={theme}
                    split={split}
                    wrap={wrap}
                    attempt={diffAttempt}
                  />
                </>
              )}
            </>
          ) : (
            <>
              {logError !== undefined && <div className="gw-banner">历史读取失败：{logError}</div>}
              {commitFile !== undefined && headTarget !== undefined ? (
                <>
                  <div className="gw-file-head">
                    <button type="button" onClick={() => { setCommitFile(undefined) }}>← 返回提交</button>
                    <span className="gw-diff-path">{headTarget.file}</span>
                  </div>
                  <DiffPane app={app} target={headTarget} theme={theme} split={split} wrap={wrap} attempt={commitAttempt} />
                </>
              ) : commitLoad === undefined || commitLoad.kind === 'loading' ? (
                <div className="gw-placeholder">{selectedCommit === undefined ? '选择一条提交' : '读取提交…'}</div>
              ) : commitLoad.kind === 'failed' ? (
                <div className="gw-placeholder gw-error">{commitLoad.message}</div>
              ) : (
                <CommitView payload={commitLoad.value} onOpenFile={setCommitFile} />
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
