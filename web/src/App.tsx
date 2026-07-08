import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchChart, renderChart, type ChartInfo, type Manifest, type RenderError } from './api'
import ValuesEditor from './components/ValuesEditor'
import ManifestList from './components/ManifestList'
import ManifestViewer from './components/ManifestViewer'

const RENDER_DEBOUNCE_MS = 300

export default function App() {
  const [chart, setChart] = useState<ChartInfo | null>(null)
  const [values, setValues] = useState<string | null>(null)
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
      })
      .catch((e) => setError({ message: String(e) }))
  }, [])

  const doRender = useCallback(async (vals: string) => {
    const mySeq = ++seq.current
    setRendering(true)
    try {
      const res = await renderChart(vals)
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
    const t = setTimeout(() => doRender(values), RENDER_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [values, doRender])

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
          {values !== null && <ValuesEditor value={values} onChange={setValues} />}
        </section>
        <section className="pane manifests-pane">
          <ManifestList manifests={manifests} selectedId={selectedId} onSelect={setSelectedId} />
          {selected && <ManifestViewer manifest={selected} onClose={() => setSelectedId(null)} />}
        </section>
      </main>
    </div>
  )
}
