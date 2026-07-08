import Editor from '@monaco-editor/react'
import type { Manifest } from '../api'

interface Props {
  manifest: Manifest
  onClose: () => void
}

export default function ManifestViewer({ manifest, onClose }: Props) {
  return (
    <div className="manifest-viewer" data-testid="manifest-viewer">
      <div className="viewer-header">
        <span>
          {manifest.kind}/{manifest.name}
          <span className="viewer-source"> — {manifest.source}</span>
        </span>
        <button className="close" onClick={onClose} aria-label="Close preview">
          ×
        </button>
      </div>
      <Editor
        defaultLanguage="yaml"
        value={manifest.yaml}
        options={{
          readOnly: true,
          minimap: { enabled: false },
          fontSize: 13,
          scrollBeyondLastLine: false,
        }}
        theme="vs-dark"
      />
    </div>
  )
}
