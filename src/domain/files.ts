export interface Workspace {
  id: string
  name: string
  epoch: string
  sample: boolean
  root: string
}
export interface DocumentRef {
  path: string
  kind: 'dir' | 'file'
  size: number
  modified: number
  version: string
}
export interface DocumentData extends DocumentRef {
  text: string
}
export const basename = (path: string) => path.split('/').at(-1) ?? ''
export const parent = (path: string) => path.split('/').slice(0, -1).join('/')
export const join = (...parts: string[]) => parts.filter(Boolean).join('/')
export const isText = (path: string) => /\.(md|markdown|txt|js|ts|json|css|html|csv|log|py)$/i.test(path)
export const isNote = (path: string) => /\.(md|markdown|txt)$/i.test(path)
export const byteLength = (s: string) => new TextEncoder().encode(s).length
export const displaySize = (n: number) =>
  n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB'
export const stamp = (n: number) =>
  new Date(n).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export const uid = () => crypto.randomUUID()
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function validPath(path: string, root = false) {
  if (root && path === '') return path
  if (
    path.length > 1024 ||
    path
      .split('/')
      .some(
        (p) =>
          !p ||
          p.trim() !== p ||
          p.endsWith('.') ||
          byteLength(p) > 240 ||
          /[\\:*?"<>|]/.test(p) ||
          [...p].some(
            (c) => c.charCodeAt(0) < 32 || (c.charCodeAt(0) >= 127 && c.charCodeAt(0) <= 159),
          ) ||
          /^(con|conin\$|conout\$|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(p),
      )
  )
    throw Error('无效的工作区路径：' + path)
  return path
}
export function relativeLink(current: string, href: string) {
  if (!href || /^[\\/]|:|\\/.test(href)) return
  try {
    const parts = parent(current).split('/').filter(Boolean)
    for (const s of decodeURIComponent(href.split('#')[0]).split('/')) {
      if (s === '..') {
        if (!parts.length) return
        parts.pop()
      } else if (s !== '.') parts.push(s)
    }
    return validPath(parts.join('/'))
  } catch {
    return
  }
}
export function relativePath(fromFile: string, toFile: string) {
  const a = parent(fromFile).split('/').filter(Boolean),
    b = toFile.split('/')
  while (a.length && a[0] === b[0]) {
    a.shift()
    b.shift()
  }
  return (
    '../'.repeat(a.length) +
    b.map((p) => encodeURIComponent(p).replaceAll('(', '%28').replaceAll(')', '%29')).join('/')
  )
}
