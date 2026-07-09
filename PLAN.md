# helm-view — Interactive Helm Chart Explorer

## Overview

A web application for interactively exploring a Helm chart: edit values on one side, see the rendered Kubernetes manifests on the other, updating live as you type. Conceptually a web-based take on [kat](https://github.com/MacroPower/kat), but focused on the values → manifests feedback loop.

**Primary test chart:** [bb-common](https://repo1.dso.mil/big-bang/product/packages/bb-common) (local copy at `/home/rob/bb/bb-common`), used simply as a realistic, complex Helm chart — it renders very different output depending on values (deployments, jobs, network policies, etc.) and ships a `values.schema.json`, which makes it a good stress test.

## Goals

* Load a Helm chart from a local directory (chart path given at startup, e.g. `helm-view /home/rob/bb/bb-common/chart`).
* Split-view UI:
  * **Left:** a YAML code editor holding the values (seeded from the chart's `values.yaml` or a `-f test-values.yaml` flag).
  * **Right:** the list of rendered manifests, grouped/labeled by `kind` and `metadata.name`; clicking one opens a read-only YAML preview.
* Re-render automatically on value changes (debounced), without a manual "render" button.
* Render errors (bad YAML, template failures, schema violations) surface inline instead of blanking the output.

## Non-Goals (v1)

* No cluster connectivity — pure client-side-of-the-cluster rendering (`helm template` semantics, not `helm install --dry-run=server`).
* No chart editing — templates are read from disk as-is (re-read on each render, so editing templates in another editor still works).
* No multi-chart session management, auth, or persistence beyond the working files.
* No GitOps/CD tooling awareness — plain Helm charts only, no wrapper CRD or umbrella-chart semantics.

## Architecture

```text
┌──────────────────────────────┐        ┌───────────────────────────────┐
│  Browser (React + Monaco)    │        │  Go server                    │
│                              │  HTTP  │                               │
│  values editor ──debounce──▶ │ ─────▶ │  POST /api/render             │
│                              │        │    └─ helm SDK: load chart,   │
│  manifest list ◀──────────── │ ◀───── │       coalesce values,        │
│  + yaml preview              │  JSON  │       render templates,       │
│                              │        │       split & parse docs      │
└──────────────────────────────┘        └───────────────────────────────┘
```

### Backend: Go + Helm v3 SDK

Use `helm.sh/helm/v3` as a library rather than shelling out to the `helm` binary:

* `pkg/chart/loader.Load(chartPath)` to load the chart (re-load per request so template edits on disk are picked up; cheap enough at this scale).
* `pkg/chartutil.CoalesceValues` / `chartutil.ToRenderValues` to merge user values over chart defaults, honoring `values.schema.json` validation (schema errors should surface as render errors).
* `pkg/engine.Render` to execute templates. This gives structured per-template errors and avoids process-spawn latency on every keystroke.
* Split multi-doc output on `---`, parse each doc with `sigs.k8s.io/yaml` just enough to extract `kind`, `apiVersion`, `metadata.name`, `metadata.namespace`, and the source template path (helm's render map key).

Fallback consideration: if SDK quirks bite (e.g. `.Capabilities`, subchart handling), shelling out to `helm template` is the escape hatch — keep the renderer behind a small interface so this is swappable.

### API

* `GET /api/chart` — chart metadata: name, version, default `values.yaml` content (raw string, comments preserved), path.
* `POST /api/render` — body `{ values: "<raw yaml string>" }` → response:

  ```json
  {
    "manifests": [
      {
        "id": "deploy/default/my-app",
        "kind": "Deployment",
        "apiVersion": "apps/v1",
        "name": "my-app",
        "namespace": "default",
        "source": "templates/deployment.yaml",
        "yaml": "<full manifest yaml>"
      }
    ],
    "error": null
  }
  ```

  On failure, `error` is `{ "message": "...", "template": "templates/foo.yaml" }`.

* Values travel as a raw YAML string (not parsed JSON) so the server does the parsing and can report line-accurate YAML errors, and comments/ordering survive round-trips.
* Plain debounced POST for v1 — no WebSocket needed; renders are stateless and fast. Revisit only if render latency demands incremental push.

### Frontend: React + TypeScript + Vite

* **Editor:** Monaco (`@monaco-editor/react`) with YAML language mode. Optionally wire `monaco-yaml` against the chart's `values.schema.json` for completion/validation in v1.1.
* **Layout:** CSS-grid or `react-resizable-panels` split view; left panel editor, right panel manifest browser.
* **Manifest browser:** flat list grouped by `kind`, each row showing `Kind/name`; click selects and shows a read-only Monaco viewer for that manifest. Preserve selection across re-renders by manifest `id` (kind/namespace/name).
* **Render loop:** editor `onChange` → 300–500 ms debounce → `POST /api/render` → swap manifest list. Keep the previous successful render visible when the current one errors; show the error in a banner/status bar with the failing template path.
* **Diff affordance (stretch):** highlight which manifests appeared/disappeared/changed vs the previous render — this is the core value of "exploring" a chart.

### Serving

Single Go binary: embeds the built frontend via `embed.FS`, serves it plus the API on `localhost:<port>`, opens the browser. Dev mode: Vite dev server proxying `/api` to the Go server.

## Project Layout

```text
helm-view/
├── cmd/helm-view/main.go        # CLI entry: flags (chart path, -f values, --port), server startup
├── internal/
│   ├── render/                  # helm SDK wrapper: Load, Render, manifest splitting/parsing
│   │   ├── renderer.go
│   │   └── renderer_test.go     # table tests against a fixture chart + bb-common
│   └── server/                  # HTTP handlers, embed.FS static serving
│       ├── server.go
│       └── server_test.go
├── web/                         # Vite + React + TS app
│   ├── src/
│   │   ├── App.tsx              # split layout, render loop state
│   │   ├── components/
│   │   │   ├── ValuesEditor.tsx
│   │   │   ├── ManifestList.tsx
│   │   │   └── ManifestViewer.tsx
│   │   └── api.ts               # typed client for /api
│   └── ...
├── testdata/simple-chart/       # tiny fixture chart for unit tests
├── Taskfile.yml                 # build/dev/test tasks
└── PLAN.md
```

## Milestones

### M1 — Rendering core (backend only)

1. Scaffold Go module, CLI flags (`chart path` positional, `-f` extra values, `--port`).
2. `internal/render`: load chart, coalesce raw-YAML values, render, split into typed manifest structs; structured errors for YAML parse / schema / template failures.
3. Unit tests against `testdata/simple-chart`; integration test pointing at `/home/rob/bb/bb-common/chart` verifying kind/name extraction against its test values (compare with `helm template` output for parity).

**Done when:** `curl -d @values.json localhost:8080/api/render` returns the same manifest set as `helm template` for bb-common.

### M2 — UI skeleton

1. Vite + React + TS scaffold under `web/`, Monaco editor with the chart's default values loaded from `GET /api/chart`.
2. Split view, manifest list, click-to-preview viewer.
3. Debounced render loop; error banner; keep-last-good-render behavior.

**Done when:** editing values for bb-common live-updates the manifest list in the browser.

### M3 — Polish & packaging

1. Embed frontend build in the Go binary; `task build` produces one binary; `task dev` runs Vite + Go together.
2. Selection stability across re-renders; kind grouping; manifest count badges.
3. Loading/latency states, keyboard nav in the manifest list.

### M4 — Stretch

* `monaco-yaml` + `values.schema.json` for values completion/validation in-editor.
* Changed/added/removed manifest highlighting between renders — partially done: changed/added manifests pulse in the list; removed manifests are not yet indicated.
* ~~Multiple values files / layered overrides (mirroring `-f a.yaml -f b.yaml`)~~ — done: Overrides editor tab layered over the Values tab.
* Optional `helm template` diff export.

## Key Risks & Decisions

| Risk / Decision | Position |
| --- | --- |
| Helm SDK vs shelling out to `helm` | SDK for structured errors and speed; renderer behind an interface so shell-out is a drop-in fallback. |
| Charts with a `values.schema.json` (e.g. bb-common) | Schema validation errors must render as user-facing errors, not 500s. Verify `chartutil` runs schema validation the same way `helm template` does. |
| `.Capabilities` / API versions in templates | Provide sensible default `chartutil.DefaultCapabilities`; add a `--kube-version` flag if charts need it. |
| Render on every keystroke could thrash | Debounce client-side; renders are stateless so a stale in-flight response is just dropped (sequence-number the requests). |
| Monaco bundle size | Acceptable for a local tool; lazy-load the viewer instance. |

## Future Ideas (v2+)

* Serverless static hosting — partially done: `task build-static` builds `web/dist-static`, a fully static site where charts are provided by drag-drop/file-picker (.tgz) and rendered in-browser via a Go WASM build of `internal/render`. Next steps: local-directory handles with live reload (File System Access API), in-browser OCI pulls (needs CORS or a stateless allowlisted proxy).
* Load charts from OCI registries or chart repo URLs, not just local paths.
* Side-by-side diff of two values inputs.
* Shareable permalinks encoding the values.
