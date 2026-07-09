import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchChart, renderChart, type ChartInfo, type Manifest, type RenderError } from './api'
import ValuesEditor from './components/ValuesEditor'
import ManifestList from './components/ManifestList'
import ManifestViewer from './components/ManifestViewer'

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

export default function App() {
  const [chart, setChart] = useState<ChartInfo | null>(null)
  const [values, setValues] = useState<string | null>(null)
  const [overrides, setOverrides] = useState<string>(OVERRIDES_SEED)
  const [settings, setSettings] = useState<string>(SETTINGS_SEED)
  const [tab, setTab] = useState<EditorTab>('values')
  const [manifests, setManifests] = useState<Manifest[]>([])
  const [error, setError] = useState<RenderError | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [rendering, setRendering] = useState(false)
  // Diff of the latest render vs the previous one: added manifests fade in,
  // changed ones pulse, removed ones linger as fading ghosts. gen retriggers
  // animations when the same manifest is affected again.
  const [highlight, setHighlight] = useState<{
    added: Set<string>
    changed: Set<string>
    gen: number
  }>({ added: new Set(), changed: new Set(), gen: 0 })
  const [ghosts, setGhosts] = useState<Manifest[]>([])
  const prevManifests = useRef<Map<string, Manifest> | null>(null)
  const ghostTimer = useRef<number | undefined>(undefined)
  const seq = useRef(0)

  useEffect(() => {
    fetchChart()
      .then((info) => {
        setChart(info)
        setValues(info.defaultValues)
        const cachedOverrides = localStorage.getItem(cacheKey('overrides', info.path))
        if (cachedOverrides !== null) setOverrides(cachedOverrides)
        const cachedSettings = localStorage.getItem(cacheKey('settings', info.path))
        if (cachedSettings !== null) setSettings(cachedSettings)
      })
      .catch((e) => setError({ message: String(e) }))
  }, [])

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
      const res = await renderChart(vals, ovr, cfg)
      if (mySeq !== seq.current) return // stale response
      setError(res.error)
      if (!res.error) {
        setManifests(res.manifests) // keep last good render on error
        const prev = prevManifests.current
        if (prev) {
          const added = new Set<string>()
          const changed = new Set<string>()
          const liveIds = new Set<string>()
          for (const m of res.manifests) {
            liveIds.add(m.id)
            const old = prev.get(m.id)
            if (!old) added.add(m.id)
            else if (old.yaml !== m.yaml) changed.add(m.id)
          }
          if (added.size > 0 || changed.size > 0) {
            setHighlight((h) => ({ added, changed, gen: h.gen + 1 }))
          }
          const removed = [...prev.values()].filter((m) => !liveIds.has(m.id))
          setGhosts(removed)
          window.clearTimeout(ghostTimer.current)
          if (removed.length > 0) {
            ghostTimer.current = window.setTimeout(() => setGhosts([]), 1400)
          }
        }
        prevManifests.current = new Map(res.manifests.map((m) => [m.id, m]))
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
            ghosts={ghosts}
            selectedId={selectedId}
            onSelect={setSelectedId}
            addedIds={highlight.added}
            changedIds={highlight.changed}
            highlightGen={highlight.gen}
          />
          {selected && <ManifestViewer manifest={selected} onClose={() => setSelectedId(null)} />}
        </section>
      </main>
    </div>
  )
}
