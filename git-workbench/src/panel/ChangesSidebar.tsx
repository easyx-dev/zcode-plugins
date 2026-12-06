/**
 * The change tree: staged / unstaged / untracked / conflicted, each grouped by
 * directory and sorted the way a file explorer sorts.
 */

import { useMemo } from 'react'
import type { FileChange, StatusPayload } from '../shared/types'
import { buildTree, flatten } from './tree'
import type { TreeNode } from './tree'
import { SECTION_LABELS, statusLetter } from './format'

export type SectionKey = keyof typeof SECTION_LABELS

/**
 * Disclosure glyph. It shares the status badge's width so directory names and
 * file names start on the same column at the same depth.
 */
function Chevron({ open }: { open: boolean }): React.JSX.Element {
  return (
    <span className="gw-chevron" data-open={open} aria-hidden="true">
      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5.75 3.5 10.25 8l-4.5 4.5" />
      </svg>
    </span>
  )
}

/** Which comparison a row opens. */
export interface ChangeSelection {
  file: string
  source: 'worktree' | 'staged'
  status: FileChange['status']
  untracked: boolean
}

interface Section {
  key: SectionKey
  entries: FileChange[]
  source: 'worktree' | 'staged'
  untracked: boolean
}

export interface ChangesSidebarProps {
  status: StatusPayload
  selection: ChangeSelection | undefined
  onSelect: (selection: ChangeSelection) => void
  /** Collapsed directory paths, per section. */
  collapsed: Record<SectionKey, Set<string>>
  onToggleDir: (section: SectionKey, path: string) => void
  openSections: Set<SectionKey>
  onToggleSection: (section: SectionKey) => void
}

function countOf(entries: readonly FileChange[]): { added: number; deleted: number } {
  let added = 0
  let deleted = 0
  for (const entry of entries) {
    added += entry.additions ?? 0
    deleted += entry.deletions ?? 0
  }
  return { added, deleted }
}

function Stat({ entries }: { entries: readonly FileChange[] }): React.JSX.Element | null {
  const { added, deleted } = countOf(entries)
  if (added === 0 && deleted === 0) return null
  return (
    <span className="gw-stat">
      {added > 0 && <span className="gw-add">{`+${String(added)}`}</span>}
      {added > 0 && deleted > 0 && <span className="gw-gap" />}
      {deleted > 0 && <span className="gw-del">{`−${String(deleted)}`}</span>}
    </span>
  )
}

function Row({
  node,
  depth,
  section,
  selection,
  collapsed,
  onToggleDir,
  onSelect,
}: {
  node: TreeNode
  depth: number
  section: Section
  selection: ChangeSelection | undefined
  collapsed: Set<string>
  onToggleDir: (section: SectionKey, path: string) => void
  onSelect: (selection: ChangeSelection) => void
}): React.JSX.Element {
  const indent = { paddingLeft: `${String(10 + depth * 13)}px` }
  if (node.kind === 'dir') {
    const open = !collapsed.has(node.path)
    return (
      <button
        type="button"
        className="gw-row"
        style={indent}
        data-dir="true"
        title={node.path}
        onClick={() => { onToggleDir(section.key, node.path) }}
      >
        <Chevron open={open} />
        <span className="gw-row-name">{node.name}</span>
      </button>
    )
  }

  const entry = node.entry
  const selected = selection !== undefined
    && selection.file === entry.path
    && selection.source === section.source
    && selection.untracked === section.untracked
  return (
    <button
      type="button"
      className="gw-row"
      style={indent}
      data-selected={selected}
      title={entry.oldPath === undefined ? entry.path : `${entry.oldPath} → ${entry.path}`}
      onClick={() => {
        onSelect({
          file: entry.path,
          source: section.source,
          status: entry.status,
          untracked: section.untracked,
        })
      }}
    >
      <span className="gw-badge" data-status={entry.status}>{statusLetter(entry.status)}</span>
      <span className="gw-row-name">{node.name}</span>
      <Stat entries={[entry]} />
    </button>
  )
}

export function ChangesSidebar({
  status,
  selection,
  onSelect,
  collapsed,
  onToggleDir,
  openSections,
  onToggleSection,
}: ChangesSidebarProps): React.JSX.Element {
  const sections = useMemo<Section[]>(() => [
    { key: 'staged', entries: status.staged, source: 'staged', untracked: false },
    { key: 'unstaged', entries: status.unstaged, source: 'worktree', untracked: false },
    { key: 'untracked', entries: status.untracked, source: 'worktree', untracked: true },
    { key: 'conflicted', entries: status.conflicted, source: 'worktree', untracked: false },
  ], [status])

  const trees = useMemo(
    () => sections.map(section => ({ section, nodes: buildTree(section.entries) })),
    [sections],
  )

  const total = sections.reduce((sum, section) => sum + section.entries.length, 0)
  if (total === 0) {
    return <div className="gw-placeholder"><span className="gw-big">工作区干净</span><span>没有待提交的改动</span></div>
  }

  return (
    <div className="gw-scroll">
      {trees.map(({ section, nodes }) => {
        if (nodes.length === 0) return null
        const open = openSections.has(section.key)
        return (
          <div key={section.key}>
            <button type="button" className="gw-section-head" onClick={() => { onToggleSection(section.key) }}>
              <Chevron open={open} />
              <span>{SECTION_LABELS[section.key]}</span>
              <span className="gw-pill">{section.entries.length}</span>
            </button>
            {open && flatten(nodes, collapsed[section.key]).map(({ node, depth }) => (
              <Row
                key={`${section.key}:${node.path}`}
                node={node}
                depth={depth + 1}
                section={section}
                selection={selection}
                collapsed={collapsed[section.key]}
                onToggleDir={onToggleDir}
                onSelect={onSelect}
              />
            ))}
          </div>
        )
      })}
      {status.truncated && <div className="gw-loading-line">列表过长，已截断</div>}
    </div>
  )
}
