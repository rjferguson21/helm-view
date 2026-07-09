import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchChart, renderChart, type ChartInfo, type Manifest, type RenderError } from './api'
import { loadWasm, wasmChartInfo, wasmRender } from './wasm'
import ValuesEditor from './components/ValuesEditor'
import ManifestList from './components/ManifestList'
import ManifestViewer from './components/ManifestViewer'
import ChartDropZone from './components/ChartDropZone'

const RENDER_DEBOUNCE_MS = 300

const OVERRIDES_SEED = `# Override values layered on top of the Values tab,
# like \`helm template -f values.yaml -f overrides.yaml\`.
`

const SETTINGS_SEED = `# helm template settings, applied like helm template flags:
#
# releaseName: my-release        # helm template <release-name>
# namespace: my-namespace        # --namespace
# kubeVersion: "1.33"            # --kube-version
# apiVersions:                   # --api-versions (extends .Capabilities.APIVersions)
#   - networking.istio.io/v1
`

type EditorTab = 'values' | 'overrides' | 'settings'

// Overrides and settings are cached per chart so they survive page reloads.
const cacheKey = (doc: EditorTab, chartPath: string) => `helm-view:${doc}:${chartPath}`

// 'server': a Go API is present (local helm-view binary). 'wasm': statically
// hosted with no API; charts come from dropped/picked .tgz files and render
// in-browser via the Go WASM module.
type Mode = 'detecting' | 'server' | 'wasm'

export default function App() {
  const [mode, setMode] = useState<Mode>('detecting')
  const [chartLoading, setChartLoading] = useState(false)
  const chartBytes = useRef<Uint8Array | null>(null)
  const headerFileInput = useRef<HTMLInputElement>(null)
  const [chart, setChart] = useState<ChartInfo | null>(null)
  const [values, setValues] = useState<string | null>(null)
  const [overrides, setOverrides] = useState<string>(OVERRIDES_SEED)
  const [settings, setSettings] = useState<string>(SETTINGS_SEED)
  const [tab, setTab] = useState<EditorTab>('values')
  const [manifests, setManifests] = useState<Manifest[]>([])
  const [error, setError] = useState<RenderError | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [rendering, setRendering] = useState(false)
  // Manifests whose content changed in the latest render; gen retriggers the
  // pulse animation when the same manifest changes again.
  const [highlight, setHighlight] = useState<{ ids: Set<string>; gen: number }>({
    ids: new Set(),
    gen: 0,
  })
  const prevYaml = useRef<Map<string, string> | null>(null)
  const seq = useRef(0)

  const applyChart = useCallback((info: ChartInfo) => {
    setChart(info)
    setValues(info.defaultValues)
    setSelectedId(null)
    const cachedOverrides = localStorage.getItem(cacheKey('overrides', info.path))
    setOverrides(cachedOverrides !== null ? cachedOverrides : OVERRIDES_SEED)
    const cachedSettings = localStorage.getItem(cacheKey('settings', info.path))
    setSettings(cachedSettings !== null ? cachedSettings : SETTINGS_SEED)
  }, [])

  useEffect(() => {
    fetchChart()
      .then((info) => {
        setMode('server')
        applyChart(info)
      })
      // No API answered: statically hosted, switch to in-browser rendering.
      .catch(() => setMode('wasm'))
  }, [applyChart])

  const loadChartFile = useCallback(
    async (file: File) => {
      setChartLoading(true)
      setError(null)
      try {
        await loadWasm()
        const bytes = new Uint8Array(await file.arrayBuffer())
        const info = wasmChartInfo(bytes)
        chartBytes.current = bytes
        applyChart({ ...info, path: `tgz:${file.name}` })
      } catch (e) {
        setError({ message: String(e) })
      } finally {
        setChartLoading(false)
      }
    },
    [applyChart],
  )

  useEffect(() => {
    if (!chart) return
    localStorage.setItem(cacheKey('overrides', chart.path), overrides)
  }, [chart, overrides])

  useEffect(() => {
    if (!chart) return
    localStorage.setItem(cacheKey('settings', chart.path), settings)
  }, [chart, settings])

  const doRender = useCallback(async (vals: string, ovr: string, cfg: string) => {
    const mySeq = ++seq.current
    setRendering(true)
    try {
      const res = chartBytes.current
        ? wasmRender(chartBytes.current, vals, ovr, cfg)
        : await renderChart(vals, ovr, cfg)
      if (mySeq !== seq.current) return // stale response
      setError(res.error)
      if (!res.error) {
        setManifests(res.manifests) // keep last good render on error
        const prev = prevYaml.current
        if (prev) {
          const changed = new Set<string>()
          for (const m of res.manifests) {
            if (prev.get(m.id) !== m.yaml) changed.add(m.id) // changed or newly added
          }
          if (changed.size > 0) setHighlight((h) => ({ ids: changed, gen: h.gen + 1 }))
        }
        prevYaml.current = new Map(res.manifests.map((m) => [m.id, m.yaml]))
      }
    } catch (e) {
      if (mySeq === seq.current) setError({ message: String(e) })
    } finally {
      if (mySeq === seq.current) setRendering(false)
    }
  }, [])

  useEffect(() => {
    if (values === null) return
    const t = setTimeout(() => doRender(values, overrides, settings), RENDER_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [values, overrides, settings, doRender])

  const selected = manifests.find((m) => m.id === selectedId) ?? null

  return (
    <div className="app">
      <header className="header">
        <span className="title">helm-view</span>
        {chart && (
          <span className="chart-info">
            {chart.name} v{chart.version} — {chart.path}
          </span>
        )}
        {mode === 'wasm' && chart && (
          <>
            <button
              className="open-chart"
              data-testid="open-chart"
              onClick={() => headerFileInput.current?.click()}
            >
              Open chart…
            </button>
            <input
              ref={headerFileInput}
              type="file"
              accept=".tgz,.tar.gz"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void loadChartFile(file)
                e.target.value = ''
              }}
            />
          </>
        )}
        <span className={`status ${rendering ? 'rendering' : ''}`}>
          {rendering ? 'rendering…' : `${manifests.length} manifests`}
        </span>
      </header>
      {error && (
        <div className="error-banner" role="alert" data-testid="error-banner">
          {error.template && <strong>{error.template}: </strong>}
          {error.message}
        </div>
      )}
      {mode === 'wasm' && !chart && (
        <main className="single">
          <ChartDropZone onChart={(f) => void loadChartFile(f)} loading={chartLoading} />
        </main>
      )}
      {(mode === 'server' || chart) && (
      <main className="split">
        <section className="pane editor-pane">
          <div className="editor-tabs" role="tablist">
            {(['values', 'overrides', 'settings'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                className={`editor-tab ${tab === t ? 'active' : ''}`}
                data-testid={`tab-${t}`}
                onClick={() => setTab(t)}
              >
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
            <button
              className="editor-tab reset"
              data-testid="reset-tab"
              title="Reset this document to its default"
              onClick={() => {
                if (tab === 'values') setValues(chart?.defaultValues ?? '')
                else if (tab === 'overrides') setOverrides(OVERRIDES_SEED)
                else setSettings(SETTINGS_SEED)
              }}
            >
              Reset
            </button>
          </div>
          {values !== null && tab === 'values' && (
            <ValuesEditor value={values} onChange={setValues} />
          )}
          {tab === 'overrides' && <ValuesEditor value={overrides} onChange={setOverrides} />}
          {tab === 'settings' && <ValuesEditor value={settings} onChange={setSettings} />}
        </section>
        <section className="pane manifests-pane">
          <ManifestList
            manifests={manifests}
            selectedId={selectedId}
            onSelect={setSelectedId}
            highlightIds={highlight.ids}
            highlightGen={highlight.gen}
          />
          {selected && <ManifestViewer manifest={selected} onClose={() => setSelectedId(null)} />}
        </section>
      </main>
      )}
    </div>
  )
}
