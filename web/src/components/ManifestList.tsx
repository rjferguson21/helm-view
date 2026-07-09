import type { Manifest } from '../api'

interface Props {
  manifests: Manifest[]
  ghosts: Manifest[] // recently removed manifests, shown fading out
  selectedId: string | null
  onSelect: (id: string) => void
  addedIds: Set<string>
  changedIds: Set<string>
  highlightGen: number
}

interface Row {
  manifest: Manifest
  ghost: boolean
}

export default function ManifestList({
  manifests,
  ghosts,
  selectedId,
  onSelect,
  addedIds,
  changedIds,
  highlightGen,
}: Props) {
  const byKind = new Map<string, Row[]>()
  for (const m of manifests) {
    const group = byKind.get(m.kind) ?? []
    group.push({ manifest: m, ghost: false })
    byKind.set(m.kind, group)
  }
  for (const m of ghosts) {
    const group = byKind.get(m.kind) ?? []
    group.push({ manifest: m, ghost: true })
    byKind.set(m.kind, group)
  }

  return (
    <div className="manifest-list" data-testid="manifest-list">
      {manifests.length === 0 && ghosts.length === 0 && (
        <div className="empty">No manifests rendered</div>
      )}
      {[...byKind.entries()].map(([kind, rows]) => {
        const liveCount = rows.filter((r) => !r.ghost).length
        return (
          <div className="kind-group" key={kind}>
            <div
              className="kind-header"
              data-testid={`kind-${kind}`}
              title={[...new Set(rows.map((r) => r.manifest.apiVersion))].join(', ')}
            >
              {kind} {liveCount > 0 && <span className="count">{liveCount}</span>}
            </div>
            {rows.map(({ manifest: m, ghost }) => {
              if (ghost) {
                return (
                  <button
                    key={`ghost-${m.id}@${highlightGen}`}
                    className="manifest-row ghost"
                    data-testid={`ghost-${m.id}`}
                    disabled
                  >
                    <span className="manifest-name">{m.name}</span>
                    {m.namespace && <span className="manifest-ns">{m.namespace}</span>}
                  </button>
                )
              }
              const added = addedIds.has(m.id)
              const changed = changedIds.has(m.id)
              return (
                <button
                  // A new key remounts the row so its animation replays when
                  // the same manifest is affected across consecutive renders.
                  key={added || changed ? `${m.id}@${highlightGen}` : m.id}
                  className={`manifest-row ${m.id === selectedId ? 'selected' : ''} ${added ? 'added' : ''} ${changed ? 'pulse' : ''}`}
                  data-testid={`manifest-${m.id}`}
                  onClick={() => onSelect(m.id)}
                  title={m.source}
                >
                  <span className="manifest-name">{m.name}</span>
                  {m.namespace && <span className="manifest-ns">{m.namespace}</span>}
                </button>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
