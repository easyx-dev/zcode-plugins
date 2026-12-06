/** One commit: its message and the paths it changed. */

import type { CommitPayload, FileChange } from '../shared/types'
import { fullTime, statusLetter } from './format'

export interface CommitViewProps {
  payload: CommitPayload
  onOpenFile: (file: FileChange) => void
}

export function CommitView({ payload, onOpenFile }: CommitViewProps): React.JSX.Element {
  const { commit, files, truncated } = payload
  return (
    <div className="gw-scroll">
      <div className="gw-commit">
        <div className="gw-commit-title">{commit.subject}</div>
        <div className="gw-commit-lines">
          <span className="gw-hash">{commit.shortHash}</span>
          <span>{commit.authorName}</span>
          <span>{fullTime(commit.authoredAt)}</span>
          {commit.parents.length > 1 && <span>合并提交 · {commit.parents.length} 个父提交</span>}
          {commit.refs.map(ref => (
            <span key={ref} className="gw-branch">{ref}</span>
          ))}
        </div>
        {commit.body.trim() !== '' && <div className="gw-commit-body">{commit.body.trim()}</div>}
      </div>
      <div className="gw-side-head">
        <span>变更文件</span>
        <span className="gw-pill">{files.length}</span>
      </div>
      {files.map(file => (
        <button
          key={file.path}
          type="button"
          className="gw-row"
          style={{ paddingLeft: '12px' }}
          title={file.oldPath === undefined ? file.path : `${file.oldPath} → ${file.path}`}
          onClick={() => { onOpenFile(file) }}
        >
          <span className="gw-badge" data-status={file.status}>{statusLetter(file.status)}</span>
          <span className="gw-row-name">{file.path}</span>
        </button>
      ))}
      {truncated && <div className="gw-loading-line">文件列表过长，已截断</div>}
    </div>
  )
}
