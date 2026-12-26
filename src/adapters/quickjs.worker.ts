import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core'

// Only the WASM interpreter sees submitted source. The guest has no host callbacks,
// module loader, filesystem, network, postMessage or Tauri bindings.
async function execute(source: string, input: string) {
  const module = await newQuickJSWASMModuleFromVariant(variant)
  const runtime = module.newRuntime()
  runtime.setMemoryLimit(16 * 1024 * 1024)
  runtime.setMaxStackSize(512 * 1024)
  let timeout = false
  const deadline = performance.now() + 1000
  runtime.setInterruptHandler(() => {
    timeout = performance.now() > deadline
    return timeout
  })
  const vm = runtime.newContext()
  try {
    vm.newString(input).consume((h) => vm.setProp(vm.global, '__input', h))
    const init = vm.evalCode(`
      globalThis.input=JSON.parse(__input)
      delete globalThis.__input
      ;(()=>{
        let out='',error=''
        const render=x=>typeof x==='string'?x:JSON.stringify(x)
        function append(s,line){
          if(s.length+line.length+1>16384)throw Error('输出超过 16 Ki 字符')
          return s+line+'\\n'
        }
        globalThis.console=Object.freeze({
          log:(...a)=>{out=append(out,a.map(render).join(' '))},
          error:(...a)=>{error=append(error,a.map(render).join(' '))}
        })
        return (err)=>err?error:out
      })()
    `)
    const output = vm.unwrapResult(init)
    try {
      const result = vm.evalCode(source, 'program.js', { type: 'global' })
      if (result.error) {
        const message = result.error.consume((err) => vm.getString(err).slice(0, 2048))
        if (timeout) throw Error('运行超时，已停止')
        if (/out of memory|allocation failed/i.test(message)) throw Error('超出 16 MiB 内存上限，已停止')
        throw Error(message || '程序执行失败')
      }
      result.value.dispose()
      const read = (err: boolean) =>
        vm
          .unwrapResult(vm.callFunction(output, vm.undefined, err ? vm.true : vm.false))
          .consume((h) => vm.getString(h))
      return { stdout: read(false), stderr: read(true) }
    } finally {
      output.dispose()
    }
  } finally {
    vm.dispose()
    runtime.dispose()
  }
}
self.onmessage = async (e: MessageEvent<{ source: string; input: string }>) => {
  try {
    const { input, source } = e.data
    if (input.length > 512 * 1024 || source.length > 65536) throw Error('输入或源码超出限制')
    self.postMessage(await execute(source, input))
  } catch (err) {
    self.postMessage({ stdout: '', stderr: err instanceof Error ? err.message : '解释器不可用' })
  }
}
