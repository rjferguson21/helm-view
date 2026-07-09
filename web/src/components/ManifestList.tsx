import type { Manifest } from '../api'

interface Props {
  manifests: Manifest[]
  selectedId: string | null
  onSelect: (id: string) => void
  highlightIds: Set<string>
  highlightGen: number
}

export default function ManifestList({
  manifests,
  selectedId,
  onSelect,
  highlightIds,
  highlightGen,
}: Props) {
  const byKind = new Map<string, Manifest[]>()
  for (const m of manifests) {
    const group = byKind.get(m.kind) ?? []
    group.push(m)
    byKind.set(m.kind, group)
  }

  return (
    <div className="manifest-list" data-testid="manifest-list">
      {manifests.length === 0 && <div className="empty">No manifests rendered</div>}
      {[...byKind.entries()].map(([kind, items]) => (
        <div className="kind-group" key={kind}>
          <div
            className="kind-header"
            data-testid={`kind-${kind}`}
            title={[...new Set(items.map((m) => m.apiVersion))].join(', ')}
          >
            {kind} <span className="count">{items.length}</span>
          </div>
          {items.map((m) => {
            const pulsing = highlightIds.has(m.id)
            return (
              <button
                // A new key remounts the row so the pulse animation replays
                // when the same manifest changes across consecutive renders.
                key={pulsing ? `${m.id}@${highlightGen}` : m.id}
                className={`manifest-row ${m.id === selectedId ? 'selected' : ''} ${pulsing ? 'pulse' : ''}`}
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
      ))}
    </div>
  )
}
