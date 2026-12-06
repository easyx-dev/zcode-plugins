/** Small presentation helpers shared by the panel's views. */

import type { FileStatus } from '../shared/types'

/** The single letter a row's badge shows. */
export function statusLetter(status: FileStatus): string {
  switch (status) {
    case 'modified': return 'M'
    case 'added': return 'A'
    case 'deleted': return 'D'
    case 'renamed': return 'R'
    case 'copied': return 'C'
    case 'typeChanged': return 'T'
    case 'conflicted': return '!'
  }
}

/** Section titles. */
export const SECTION_LABELS = {
  staged: '已暂存',
  unstaged: '未暂存',
  untracked: '未跟踪',
  conflicted: '冲突',
} as const

const relative = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' })

/**
 * A short relative time for a commit row.
 *
 * @param iso - an ISO-8601 instant from `git log`.
 */
export function relativeTime(iso: string): string {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ''
  const seconds = Math.round((then - Date.now()) / 1000)
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 60 * 60 * 24 * 365],
    ['month', 60 * 60 * 24 * 30],
    ['day', 60 * 60 * 24],
    ['hour', 60 * 60],
    ['minute', 60],
  ]
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  }
  return '刚刚'
}

/** A full local timestamp for the commit header. */
export function fullTime(iso: string): string {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return iso
  return new Date(then).toLocaleString('zh-CN', { hour12: false })
}

/** Split a path for display: the directory prefix dimmed before the name. */
export function splitPath(path: string): { dir: string; name: string } {
  const index = path.lastIndexOf('/')
  return index < 0 ? { dir: '', name: path } : { dir: path.slice(0, index + 1), name: path.slice(index + 1) }
}
