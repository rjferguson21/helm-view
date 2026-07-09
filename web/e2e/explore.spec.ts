import { test, expect } from '@playwright/test'

const DEPLOYMENT_ROW = 'manifest-deployment//release-name-app'
const CONFIGMAP_ROW = 'manifest-configmap//release-name-config'
const VIRTUALSERVICE_ROW = 'manifest-virtualservice//release-name-vs'

test('editing values re-renders the manifest list', async ({ page }) => {
  await page.goto('/')

  // Initial render: Deployment + Service, no ConfigMap (configmap.enabled: false).
  await expect(page.getByTestId(DEPLOYMENT_ROW)).toBeVisible()
  await expect(page.getByTestId('manifest-service//release-name-app')).toBeVisible()
  await expect(page.getByTestId(CONFIGMAP_ROW)).not.toBeVisible()
  await expect(page.getByText('2 manifests')).toBeVisible()

  // Kind headers carry the full apiVersion as a tooltip.
  await expect(page.getByTestId('kind-Deployment')).toHaveAttribute('title', 'apps/v1')
  await expect(page.getByTestId('kind-Service')).toHaveAttribute('title', 'v1')

  // Edit the values: flip configmap.enabled from false to true in the Monaco
  // editor by double-clicking the word "false" and typing over the selection.
  const editor = page.getByTestId('values-editor')
  await expect(editor.locator('.monaco-editor')).toBeVisible()
  await editor.getByText('false', { exact: true }).dblclick()
  await page.keyboard.type('true')

  // The rendered manifests update: a ConfigMap appears after the debounce.
  await expect(page.getByTestId(CONFIGMAP_ROW)).toBeVisible()
  await expect(page.getByText('3 manifests')).toBeVisible()

  // Clicking the new manifest opens the YAML preview.
  await page.getByTestId(CONFIGMAP_ROW).click()
  const viewer = page.getByTestId('manifest-viewer')
  await expect(viewer).toBeVisible()
  await expect(viewer.getByText('ConfigMap/release-name-config')).toBeVisible()
})

test('override values layer on top of the default values', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId(DEPLOYMENT_ROW)).toBeVisible()
  await expect(page.getByTestId(CONFIGMAP_ROW)).not.toBeVisible()

  // Switch to the Overrides tab and enable the configmap there, leaving the
  // Values tab (where configmap.enabled is false) untouched.
  await page.getByTestId('tab-overrides').click()
  const editor = page.getByTestId('values-editor')
  await expect(editor.locator('.monaco-editor')).toBeVisible()
  await editor.locator('.monaco-editor').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('configmap:\n  enabled: true')

  // The override wins over the base values and the ConfigMap renders.
  await expect(page.getByTestId(CONFIGMAP_ROW)).toBeVisible()
  await expect(page.getByText('3 manifests')).toBeVisible()

  // Values tab content is unchanged.
  await page.getByTestId('tab-values').click()
  await expect(editor.getByText('enabled: false')).toBeVisible()
})

test('override values are cached across page reloads', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId(DEPLOYMENT_ROW)).toBeVisible()

  await page.getByTestId('tab-overrides').click()
  const editor = page.getByTestId('values-editor')
  await editor.locator('.monaco-editor').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('configmap:\n  enabled: true')
  await expect(page.getByTestId(CONFIGMAP_ROW)).toBeVisible()

  // Reload: the cached overrides are restored and still applied to the render.
  await page.reload()
  await expect(page.getByTestId(CONFIGMAP_ROW)).toBeVisible()
  await page.getByTestId('tab-overrides').click()
  await expect(editor.getByText('enabled: true')).toBeVisible()

  // Reset clears the cache: the ConfigMap disappears and stays gone on reload.
  await page.getByTestId('reset-tab').click()
  await expect(page.getByTestId(CONFIGMAP_ROW)).not.toBeVisible()
  await page.reload()
  await expect(page.getByTestId(DEPLOYMENT_ROW)).toBeVisible()
  await expect(page.getByTestId(CONFIGMAP_ROW)).not.toBeVisible()
})

test('settings tab gates capability-dependent manifests via apiVersions', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId(DEPLOYMENT_ROW)).toBeVisible()
  // The VirtualService template is gated on .Capabilities.APIVersions.
  await expect(page.getByTestId(VIRTUALSERVICE_ROW)).not.toBeVisible()

  await page.getByTestId('tab-settings').click()
  const editor = page.getByTestId('values-editor')
  await editor.locator('.monaco-editor').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('apiVersions:\n  - networking.istio.io/v1')

  await expect(page.getByTestId(VIRTUALSERVICE_ROW)).toBeVisible()
  await expect(page.getByText('3 manifests')).toBeVisible()

  // Settings are cached across reloads like overrides.
  await page.reload()
  await expect(page.getByTestId(VIRTUALSERVICE_ROW)).toBeVisible()
})

test('affected manifests pulse when a values change touches them', async ({ page }) => {
  await page.goto('/')
  const deployment = page.getByTestId(DEPLOYMENT_ROW)
  const service = page.getByTestId('manifest-service//release-name-app')
  await expect(deployment).toBeVisible()

  // The initial render must not pulse anything.
  await expect(deployment).not.toHaveClass(/pulse/)
  await expect(service).not.toHaveClass(/pulse/)

  // replicaCount only affects the Deployment (scope to .view-lines so the
  // Monaco line-number gutter's "1" is not matched).
  const editor = page.getByTestId('values-editor')
  await editor.locator('.view-lines').getByText('1', { exact: true }).dblclick()
  await page.keyboard.type('3')

  await expect(deployment).toHaveClass(/pulse/)
  await expect(service).not.toHaveClass(/pulse/)

  // A manifest gated in by the change pulses too (it is newly added).
  await page.getByTestId('tab-overrides').click()
  await editor.locator('.monaco-editor').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('configmap:\n  enabled: true')
  const configmap = page.getByTestId(CONFIGMAP_ROW)
  await expect(configmap).toBeVisible()
  await expect(configmap).toHaveClass(/added/)
  await expect(deployment).not.toHaveClass(/pulse/)
})

test('added resources fade in and removed resources fade out', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId(DEPLOYMENT_ROW)).toBeVisible()

  // Add the configmap via overrides: the new row fades in.
  await page.getByTestId('tab-overrides').click()
  const editor = page.getByTestId('values-editor')
  await editor.locator('.monaco-editor').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('configmap:\n  enabled: true')
  const configmap = page.getByTestId(CONFIGMAP_ROW)
  await expect(configmap).toBeVisible()
  await expect(configmap).toHaveClass(/added/)

  // Flip it back off: the live row is replaced by a fading ghost.
  await editor.locator('.view-lines').getByText('true', { exact: true }).dblclick()
  await page.keyboard.type('false')
  const ghost = page.getByTestId(`ghost-${CONFIGMAP_ROW.replace('manifest-', '')}`)
  await expect(ghost).toHaveClass(/ghost/)
  await expect(configmap).not.toBeVisible()

  // The ghost is dropped from the list once the fade completes.
  await expect(ghost).toBeHidden({ timeout: 5000 })
  await expect(page.getByText('2 manifests')).toBeVisible()
})

test('invalid values show an error and keep the last good render', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId(DEPLOYMENT_ROW)).toBeVisible()

  const editor = page.getByTestId('values-editor')
  // "@" cannot start a YAML token, so `port: @@` is a guaranteed parse error.
  await editor.getByText('80', { exact: true }).dblclick()
  await page.keyboard.type('@@')

  await expect(page.getByTestId('error-banner')).toBeVisible()
  await expect(page.getByTestId('error-banner')).toContainText('parsing values')
  // Last good render stays on screen.
  await expect(page.getByTestId(DEPLOYMENT_ROW)).toBeVisible()
})
