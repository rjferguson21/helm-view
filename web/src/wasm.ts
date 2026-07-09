import type { ChartInfo, RenderResponse } from './api'

// Loads the Go WASM module (once) and exposes its chart functions. Used when
// the app is statically hosted with no API server: charts are provided as
// in-browser .tgz bytes and rendered entirely client-side.

declare global {
  interface Window {
    Go: new () => { importObject: WebAssembly.Imports; run: (i: WebAssembly.Instance) => void }
    helmView: {
      chartInfo: (bytes: Uint8Array) => string
      render: (bytes: Uint8Array, values: string, overrides: string, settings: string) => string
    }
    __helmViewReady: () => void
  }
}

let loading: Promise<void> | null = null

export function loadWasm(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      // wasm_exec.js is a plain script (defines window.Go), not a module.
      await new Promise<void>((resolve, reject) => {
        const s = document.createElement('script')
        s.src = 'wasm_exec.js'
        s.onload = () => resolve()
        s.onerror = () => reject(new Error('failed to load wasm_exec.js'))
        document.head.appendChild(s)
      })
      const ready = new Promise<void>((resolve) => {
        window.__helmViewReady = resolve
      })
      const go = new window.Go()
      // The module ships gzipped (static hosts like GitHub Pages don't
      // compress .wasm). Some servers send it with Content-Encoding: gzip
      // (browser already decompressed it), others as opaque bytes — sniff the
      // gzip magic number and only decompress when the body is still packed.
      const resp = await fetch('render.wasm.gz')
      if (!resp.ok) throw new Error(`fetching render.wasm.gz: ${resp.status}`)
      let buf = await resp.arrayBuffer()
      const head = new Uint8Array(buf, 0, 2)
      if (head[0] === 0x1f && head[1] === 0x8b) {
        buf = await new Response(
          new Response(buf).body!.pipeThrough(new DecompressionStream('gzip')),
        ).arrayBuffer()
      }
      const result = await WebAssembly.instantiate(buf, go.importObject)
      void go.run(result.instance) // runs forever; readiness is signalled via callback
      await ready
    })()
    loading.catch(() => {
      loading = null // allow retry after a failed load
    })
  }
  return loading
}

export function wasmChartInfo(bytes: Uint8Array): ChartInfo {
  const res = JSON.parse(window.helmView.chartInfo(bytes)) as {
    info?: ChartInfo
    error?: { message: string }
  }
  if (res.error || !res.info) throw new Error(res.error?.message ?? 'unknown chart error')
  return res.info
}

export function wasmRender(
  bytes: Uint8Array,
  values: string,
  overrides: string,
  settings: string,
): RenderResponse {
  return JSON.parse(window.helmView.render(bytes, values, overrides, settings)) as RenderResponse
}
