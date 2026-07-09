import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'url'

const CHART_TGZ = fileURLToPath(
  new URL('../../testdata/simple-chart-0.1.0.tgz', import.meta.url),
)
const DEPLOYMENT_ROW = 'manifest-deployment//release-name-app'
const CONFIGMAP_ROW = 'manifest-configmap//release-name-config'

test('loads a chart from a .tgz file and renders it entirely in the browser', async ({
  page,
}) => {
  test.setTimeout(120_000) // first load fetches and instantiates the WASM module

  // Relative so it works under subpath hosting (e.g. GitHub Pages /helm-view/).
  await page.goto('./')

  // No API server: the app falls back to the drop zone.
  await expect(page.getByTestId('chart-drop-zone')).toBeVisible()

  await page.getByTestId('chart-file-input').setInputFiles(CHART_TGZ)

  // Chart parsed in-browser: manifests render, header shows the chart.
  await expect(page.getByTestId(DEPLOYMENT_ROW)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('2 manifests')).toBeVisible()
  await expect(page.getByText('simple-chart v0.1.0')).toBeVisible()
  await expect(page.getByTestId('open-chart')).toBeVisible()

  // The live render loop works without any server.
  const editor = page.getByTestId('values-editor')
  await editor.getByText('false', { exact: true }).dblclick()
  await page.keyboard.type('true')
  await expect(page.getByTestId(CONFIGMAP_ROW)).toBeVisible()
  await expect(page.getByText('3 manifests')).toBeVisible()

  // Manifest preview works too.
  await page.getByTestId(CONFIGMAP_ROW).click()
  await expect(page.getByTestId('manifest-viewer')).toBeVisible()
})
