/** The history sidebar: one row per commit, newest first. */

import type { CommitSummary } from '../shared/types'
import { relativeTime } from './format'

export interface HistorySidebarProps {
  commits: CommitSummary[]
  selected: string | undefined
  loading: boolean
  hasMore: boolean
  onSelect: (hash: string) => void
  onMore: () => void
}

export function HistorySidebar({
  commits,
  selected,
  loading,
  hasMore,
  onSelect,
  onMore,
}: HistorySidebarProps): React.JSX.Element {
  if (commits.length === 0) {
    return (
      <div className="gw-placeholder">
        <span className="gw-big">{loading ? '读取历史…' : '还没有提交'}</span>
        {!loading && <span>这个仓库的 HEAD 还没有任何提交</span>}
      </div>
    )
  }
  return (
    <div className="gw-scroll">
      {commits.map(commit => (
        <button
          key={commit.hash}
          type="button"
          className="gw-commit-row"
          data-selected={commit.hash === selected}
          title={`${commit.subject}\n${commit.shortHash} · ${commit.authorName}`}
          onClick={() => { onSelect(commit.hash) }}
        >
          <div className="gw-commit-subject">{commit.subject}</div>
          <div className="gw-commit-meta">
            <span>{commit.shortHash}</span>
            <span className="gw-author">{commit.authorName}</span>
            <span>{relativeTime(commit.authoredAt)}</span>
          </div>
        </button>
      ))}
      {hasMore && (
        <div className="gw-more">
          <button type="button" onClick={onMore} disabled={loading}>
            {loading ? '读取中…' : '加载更早的提交'}
          </button>
        </div>
      )}
    </div>
  )
}
