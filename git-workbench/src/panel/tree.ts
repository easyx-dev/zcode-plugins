/**
 * Changed paths → the directory tree the sidebar draws.
 *
 * Paths arrive slash-separated and already repository-relative. Directories
 * sort before files at each level, both alphabetically, so a tree reads the way
 * a file explorer does.
 */

import type { FileChange } from '../shared/types'

export interface FileNode {
  kind: 'file'
  name: string
  path: string
  entry: FileChange
}

export interface DirNode {
  kind: 'dir'
  name: string
  path: string
  children: TreeNode[]
}

export type TreeNode = FileNode | DirNode

/** One flattened row, with the depth the sidebar indents by. */
export interface FlatNode {
  node: TreeNode
  depth: number
}

/** Build the nested tree for one section's entries. */
export function buildTree(files: readonly FileChange[]): TreeNode[] {
  const root: DirNode = { kind: 'dir', name: '', path: '', children: [] }
  const dirs = new Map<string, DirNode>([['', root]])

  for (const entry of files) {
    const segments = entry.path.split('/')
    const name = segments.pop() ?? entry.path
    let parent = root
    let prefix = ''
    for (const segment of segments) {
      prefix = prefix === '' ? segment : `${prefix}/${segment}`
      let dir = dirs.get(prefix)
      if (dir === undefined) {
        dir = { kind: 'dir', name: segment, path: prefix, children: [] }
        dirs.set(prefix, dir)
        parent.children.push(dir)
      }
      parent = dir
    }
    parent.children.push({ kind: 'file', name, path: entry.path, entry })
  }

  sortTree(root.children)
  return root.children
}

function sortTree(nodes: TreeNode[]): void {
  nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1
    return a.name.localeCompare(b.name, 'zh-Hans-CN')
  })
  for (const node of nodes) {
    if (node.kind === 'dir') sortTree(node.children)
  }
}

/**
 * Depth-first rows, skipping the children of collapsed directories.
 *
 * @param collapsed - directory paths whose children are hidden.
 */
export function flatten(nodes: readonly TreeNode[], collapsed: ReadonlySet<string>, depth = 0): FlatNode[] {
  const rows: FlatNode[] = []
  for (const node of nodes) {
    rows.push({ node, depth })
    if (node.kind === 'dir' && !collapsed.has(node.path)) {
      rows.push(...flatten(node.children, collapsed, depth + 1))
    }
  }
  return rows
}

/** Every directory path in a tree, used to build the "expand all" state. */
export function directoryPaths(nodes: readonly TreeNode[]): string[] {
  const paths: string[] = []
  for (const node of nodes) {
    if (node.kind === 'dir') {
      paths.push(node.path, ...directoryPaths(node.children))
    }
  }
  return paths
}
