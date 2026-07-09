//go:build js && wasm

// WASM entrypoint: exposes chart parsing and rendering to the browser as
// window.helmView.{chartInfo,render}. Both take a Uint8Array of chart archive
// (.tgz) bytes and return a JSON string; errors are reported in-band so JS
// never has to try/catch across the bridge.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"syscall/js"

	"helm.sh/helm/v3/pkg/chart"
	"helm.sh/helm/v3/pkg/chart/loader"

	"github.com/rjferguson21/helm-view/internal/render"
)

func loadChart(arg js.Value) (*chart.Chart, error) {
	buf := make([]byte, arg.Get("length").Int())
	js.CopyBytesToGo(buf, arg)
	return loader.LoadArchive(bytes.NewReader(buf))
}

func toJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		return fmt.Sprintf(`{"error":{"message":%q}}`, err.Error())
	}
	return string(b)
}

// chartInfo(bytes) -> {"info": ChartInfo} | {"error": {"message": ...}}
func chartInfo(_ js.Value, args []js.Value) any {
	chrt, err := loadChart(args[0])
	if err != nil {
		return toJSON(map[string]any{"error": map[string]string{"message": "loading chart: " + err.Error()}})
	}
	return toJSON(map[string]any{"info": render.InfoFromChart(chrt, "")})
}

// render(bytes, values, overrides, settings) -> {"manifests": [...], "error": ...}
func renderChart(_ js.Value, args []js.Value) any {
	chrt, err := loadChart(args[0])
	if err != nil {
		return toJSON(map[string]any{
			"manifests": []render.Manifest{},
			"error":     map[string]string{"message": "loading chart: " + err.Error()},
		})
	}
	manifests, rerr := render.RenderChart(
		chrt, args[1].String(), args[2].String(), args[3].String(), "release-name", "default",
	)
	if manifests == nil {
		manifests = []render.Manifest{}
	}
	return toJSON(map[string]any{"manifests": manifests, "error": rerr})
}

func main() {
	hv := map[string]any{}
	js.Global().Set("helmView", js.ValueOf(hv))
	obj := js.Global().Get("helmView")
	obj.Set("chartInfo", js.FuncOf(chartInfo))
	obj.Set("render", js.FuncOf(renderChart))
	// Signal readiness to the loader in wasm.ts.
	js.Global().Call("__helmViewReady")
	select {}
}
