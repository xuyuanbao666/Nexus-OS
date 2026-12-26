import { z } from 'zod'
import { byteLength } from './files'
export type Output = { stdout: string; stderr: string }
export const countProgram = `// 每份文档的 Unicode 字符数（不计空白）
for (const doc of input) {
  const count = [...doc.text.replace(/\\s/gu, "")].length
  console.log(doc.path + " · " + count + " 字")
}`
export function sourceOnly(text: string) {
  const code = text.match(/```(?:javascript|js)?\s*\n([\s\S]*?)```/i)?.[1] ?? text
  if (!code.trim() || byteLength(code) > 65536) throw Error('程序为空或超过 64 KiB')
  return code.trim()
}
export function programInput(text: string) {
  if (byteLength(text) > 512 * 1024) throw Error('输入超过 512 KiB，请减少文档')
  const docs = z.array(z.strictObject({ path: z.string(), text: z.string() })).max(50)
  try {
    return JSON.stringify(docs.parse(JSON.parse(text)))
  } catch {
    throw Error('请提供由 {path, text} 组成的 JSON 数组，最多 50 份')
  }
}
export function executeProgram(source: string, input: string, signal: AbortSignal): Promise<Output> {
  const json = programInput(input)
  if (!source.trim() || byteLength(source) > 65536) throw Error('源码应为 1–65536 字节')
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../adapters/quickjs.worker.ts', import.meta.url), {
      type: 'module',
    })
    const timer = setTimeout(() => finish('运行超时或隔离环境启动失败，已终止'), 4500)
    const abort = () => finish('已停止运行')
    function finish(error?: string, data?: Output) {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate()
      if (error || !data) reject(Error(error ?? '运行结果无效'))
      else resolve(data)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = (e) => finish(undefined, e.data)
    worker.onerror = () => finish('QuickJS 无法启动，请检查 WebAssembly 支持')
    worker.postMessage({ source, input: json })
  })
}
export function lineDiff(before: string, after: string) {
  const a = before.split('\n'),
    b = after.split('\n')
  let start = 0
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++
  let end = 0
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end])
    end++
  return [
    ...a.slice(start, a.length - end).map((s) => '- ' + s),
    ...b.slice(start, b.length - end).map((s) => '+ ' + s),
  ].join('\n')
}
