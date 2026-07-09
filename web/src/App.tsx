import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchChart, renderChart, type ChartInfo, type Manifest, type RenderError } from './api'
import ValuesEditor from './components/ValuesEditor'
import ManifestList from './components/ManifestList'
import ManifestViewer from './components/ManifestViewer'

const RENDER_DEBOUNCE_MS = 300

const OVERRIDES_SEED = `# Override values layered on top of the Values tab,
# like \`helm template -f values.yaml -f overrides.yaml\`.
`

type EditorTab = 'values' | 'overrides'

// Overrides are cached per chart so they survive page reloads.
const overridesKey = (chartPath: string) => `helm-view:overrides:${chartPath}`

export default function App() {
  const [chart, setChart] = useState<ChartInfo | null>(null)
  const [values, setValues] = useState<string | null>(null)
  const [overrides, setOverrides] = useState<string>(OVERRIDES_SEED)
  const [tab, setTab] = useState<EditorTab>('values')
  const [manifests, setManifests] = useState<Manifest[]>([])
  const [error, setError] = useState<RenderError | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [rendering, setRendering] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    fetchChart()
      .then((info) => {
        setChart(info)
        setValues(info.defaultValues)
        const cached = localStorage.getItem(overridesKey(info.path))
        if (cached !== null) setOverrides(cached)
      })
      .catch((e) => setError({ message: String(e) }))
  }, [])

  useEffect(() => {
    if (!chart) return
    localStorage.setItem(overridesKey(chart.path), overrides)
  }, [chart, overrides])

  const doRender = useCallback(async (vals: string, ovr: string) => {
    const mySeq = ++seq.current
    setRendering(true)
    try {
      const res = await renderChart(vals, ovr)
      if (mySeq !== seq.current) return // stale response
      setError(res.error)
      if (!res.error) {
        setManifests(res.manifests) // keep last good render on error
      }
    } catch (e) {
      if (mySeq === seq.current) setError({ message: String(e) })
    } finally {
      if (mySeq === seq.current) setRendering(false)
    }
  }, [])

  useEffect(() => {
    if (values === null) return
    const t = setTimeout(() => doRender(values, overrides), RENDER_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [values, overrides, doRender])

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
      <main className="split">
        <section className="pane editor-pane">
          <div className="editor-tabs" role="tablist">
            <button
              role="tab"
              aria-selected={tab === 'values'}
              className={`editor-tab ${tab === 'values' ? 'active' : ''}`}
              data-testid="tab-values"
              onClick={() => setTab('values')}
            >
              Values
            </button>
            <button
              role="tab"
              aria-selected={tab === 'overrides'}
              className={`editor-tab ${tab === 'overrides' ? 'active' : ''}`}
              data-testid="tab-overrides"
              onClick={() => setTab('overrides')}
            >
              Overrides
            </button>
            {tab === 'overrides' && (
              <button
                className="editor-tab reset"
                data-testid="reset-overrides"
                title="Clear the cached overrides"
                onClick={() => setOverrides(OVERRIDES_SEED)}
              >
                Reset
              </button>
            )}
          </div>
          {values !== null && tab === 'values' && (
            <ValuesEditor value={values} onChange={setValues} />
          )}
          {tab === 'overrides' && <ValuesEditor value={overrides} onChange={setOverrides} />}
        </section>
        <section className="pane manifests-pane">
          <ManifestList manifests={manifests} selectedId={selectedId} onSelect={setSelectedId} />
          {selected && <ManifestViewer manifest={selected} onClose={() => setSelectedId(null)} />}
        </section>
      </main>
    </div>
  )
}
