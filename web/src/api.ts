export interface Manifest {
  id: string
  kind: string
  apiVersion: string
  name: string
  namespace?: string
  source: string
  yaml: string
}

export interface RenderError {
  message: string
  template?: string
}

export interface RenderResponse {
  manifests: Manifest[]
  error: RenderError | null
}

export interface ChartInfo {
  name: string
  version: string
  path: string
  defaultValues: string
}

export async function fetchChart(): Promise<ChartInfo> {
  const res = await fetch('/api/chart')
  if (!res.ok) throw new Error(`GET /api/chart: ${res.status}`)
  return res.json()
}

export async function renderChart(
  values: string,
  overrides: string,
  settings: string,
): Promise<RenderResponse> {
  const res = await fetch('/api/render', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values, overrides, settings }),
  })
  if (!res.ok) throw new Error(`POST /api/render: ${res.status}`)
  return res.json()
}
