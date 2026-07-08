import type { Manifest } from '../api'

interface Props {
  manifests: Manifest[]
  selectedId: string | null
  onSelect: (id: string) => void
}

export default function ManifestList({ manifests, selectedId, onSelect }: Props) {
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
          <div className="kind-header">
            {kind} <span className="count">{items.length}</span>
          </div>
          {items.map((m) => (
            <button
              key={m.id}
              className={`manifest-row ${m.id === selectedId ? 'selected' : ''}`}
              data-testid={`manifest-${m.id}`}
              onClick={() => onSelect(m.id)}
              title={m.source}
            >
              <span className="manifest-name">{m.name}</span>
              {m.namespace && <span className="manifest-ns">{m.namespace}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
