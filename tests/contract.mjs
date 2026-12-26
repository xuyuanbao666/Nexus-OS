// Compare two independent runs. Paths and content digests must match even
// though filesystem identities, storage keys and clock precision are different.
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import process from 'node:process'
import console from 'node:console'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const stages = ['before', 'cancelled', 'after', 'undone']
execFileSync(
  process.execPath,
  [require.resolve('@playwright/test/cli'), 'test', 'archive.spec.ts', '-g', 'T03 T05', '--workers=1'],
  {
    stdio: 'inherit',
    env: { ...process.env, NEXUS_CAPTURE_MANIFEST: '1', CAPTURE: '' },
  },
)
const browser = JSON.parse(readFileSync('test-results/browser-manifest.json', 'utf8'))
const output = execFileSync(
  'cargo',
  [
    'test',
    '--manifest-path',
    'src-tauri/Cargo.toml',
    '--no-default-features',
    '--locked',
    '--test',
    'executor',
    't03_t05_t10_preview_cancel_execute_reopen_undo',
    '--',
    '--exact',
    '--nocapture',
  ],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
)
const trees = [...output.matchAll(/NEXUS_TREE ([^\r\n]+)/g)].map((m) => JSON.parse(m[1]))
assert.equal(trees.length, stages.length, '原生端必须导出四个阶段的目录快照')
const native = Object.fromEntries(stages.map((name, i) => [name, trees[i]]))
const stamps = output.match(/NEXUS_MTIME ([^\r\n]+)/)
assert.ok(stamps, '缺少原生修改时间')
native.modifiedNanoseconds = JSON.parse(stamps[1])
assert.deepEqual(native.modifiedNanoseconds.before, native.modifiedNanoseconds.cancelled)
assert.deepEqual(browser.before, browser.cancelled)
assert.deepEqual(native.before, native.cancelled)
assert.deepEqual(native.before, native.undone)
for (const name of stages) {
  const tree = Object.fromEntries(browser[name].map((row) => [row.path, row.digest]))
  assert.deepEqual(tree, native[name], name + ' 的相对路径或 SHA-256 不一致')
  console.log('✓', name, Object.keys(tree).length, '项，两个适配器的目录树与文件内容一致')
}
const folder = process.env.CAPTURE === '1' ? 'docs/evidence' : 'test-results'
mkdirSync(folder, { recursive: true })
for (const [key, data] of Object.entries({ browser, native })) {
  writeFileSync(`${folder}/${key}-manifest.json`, JSON.stringify(data, null, 2) + '\n')
}
