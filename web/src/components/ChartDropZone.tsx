import { useRef, useState, type DragEvent } from 'react'

interface Props {
  onChart: (file: File) => void
  loading: boolean
}

export default function ChartDropZone({ onChart, loading }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files[0]
    if (file) onChart(file)
  }

  return (
    <div
      className={`drop-zone ${dragging ? 'dragging' : ''}`}
      data-testid="chart-drop-zone"
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".tgz,.tar.gz"
        data-testid="chart-file-input"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onChart(file)
          e.target.value = '' // allow re-selecting the same file
        }}
      />
      {loading ? (
        <p>Loading chart…</p>
      ) : (
        <>
          <p className="drop-title">Drop a packaged Helm chart (.tgz) here</p>
          <p className="drop-hint">or click to browse — rendering happens entirely in your browser</p>
        </>
      )}
    </div>
  )
}
