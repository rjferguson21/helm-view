import Editor from '@monaco-editor/react'

interface Props {
  value: string
  onChange: (value: string) => void
}

export default function ValuesEditor({ value, onChange }: Props) {
  return (
    <div className="values-editor" data-testid="values-editor">
      <Editor
        defaultLanguage="yaml"
        value={value}
        onChange={(v) => onChange(v ?? '')}
        options={{
          minimap: { enabled: false },
          fontSize: 14,
          scrollBeyondLastLine: false,
          autoIndent: 'none',
          tabSize: 2,
        }}
        theme="vs-dark"
      />
    </div>
  )
}
