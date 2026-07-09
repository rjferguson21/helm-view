package render

import (
	"os"
	"strings"
	"testing"

	"helm.sh/helm/v3/pkg/chart/loader"
)

const chartPath = "../../testdata/simple-chart"

func kinds(ms []Manifest) []string {
	var out []string
	for _, m := range ms {
		out = append(out, m.Kind)
	}
	return out
}

func TestRenderDefaults(t *testing.T) {
	r := New(chartPath)
	ms, rerr := r.Render("", "", "")
	if rerr != nil {
		t.Fatalf("render failed: %v", rerr)
	}
	got := strings.Join(kinds(ms), ",")
	if got != "Deployment,Service" {
		t.Fatalf("expected Deployment,Service, got %s", got)
	}
	dep := ms[0]
	if dep.Name != "release-name-app" || dep.Source != "templates/deployment.yaml" {
		t.Fatalf("unexpected deployment manifest: %+v", dep)
	}
	if !strings.Contains(dep.YAML, "replicas: 1") {
		t.Fatalf("expected replicas: 1 in:\n%s", dep.YAML)
	}
}

func TestRenderValueOverride(t *testing.T) {
	r := New(chartPath)
	ms, rerr := r.Render("replicaCount: 5\n", "", "")
	if rerr != nil {
		t.Fatalf("render failed: %v", rerr)
	}
	if !strings.Contains(ms[0].YAML, "replicas: 5") {
		t.Fatalf("expected replicas: 5 in:\n%s", ms[0].YAML)
	}
}

func TestRenderConditionalManifest(t *testing.T) {
	r := New(chartPath)
	ms, rerr := r.Render("configmap:\n  enabled: true\n", "", "")
	if rerr != nil {
		t.Fatalf("render failed: %v", rerr)
	}
	got := strings.Join(kinds(ms), ",")
	if got != "ConfigMap,Deployment,Service" {
		t.Fatalf("expected ConfigMap,Deployment,Service, got %s", got)
	}
	if !strings.Contains(ms[0].YAML, `hello: "world"`) {
		t.Fatalf("expected configmap data in:\n%s", ms[0].YAML)
	}
}

func TestRenderOverridesWinOverValues(t *testing.T) {
	r := New(chartPath)
	ms, rerr := r.Render("replicaCount: 5\n", "replicaCount: 9\n", "")
	if rerr != nil {
		t.Fatalf("render failed: %v", rerr)
	}
	if !strings.Contains(ms[0].YAML, "replicas: 9") {
		t.Fatalf("expected overrides to win (replicas: 9) in:\n%s", ms[0].YAML)
	}
}

func TestRenderOverridesDeepMerge(t *testing.T) {
	r := New(chartPath)
	// Override only image.tag; image.repository from base values must survive.
	ms, rerr := r.Render("", "image:\n  tag: \"2.0\"\n", "")
	if rerr != nil {
		t.Fatalf("render failed: %v", rerr)
	}
	if !strings.Contains(ms[0].YAML, `image: "nginx:2.0"`) {
		t.Fatalf("expected deep-merged image nginx:2.0 in:\n%s", ms[0].YAML)
	}
}

func TestRenderBadOverridesYAML(t *testing.T) {
	r := New(chartPath)
	_, rerr := r.Render("", "replicaCount: [unclosed\n", "")
	if rerr == nil {
		t.Fatal("expected a render error for bad overrides YAML")
	}
	if !strings.Contains(rerr.Message, "parsing overrides") {
		t.Fatalf("unexpected error message: %s", rerr.Message)
	}
}

func TestRenderSettingsAPIVersions(t *testing.T) {
	r := New(chartPath)
	settings := "apiVersions:\n  - networking.istio.io/v1\n"
	ms, rerr := r.Render("", "", settings)
	if rerr != nil {
		t.Fatalf("render failed: %v", rerr)
	}
	got := strings.Join(kinds(ms), ",")
	if got != "Deployment,Service,VirtualService" {
		t.Fatalf("expected VirtualService gated in by apiVersions, got %s", got)
	}
}

func TestRenderSettingsReleaseName(t *testing.T) {
	r := New(chartPath)
	ms, rerr := r.Render("", "", "releaseName: custom\nnamespace: istio-system\n")
	if rerr != nil {
		t.Fatalf("render failed: %v", rerr)
	}
	if ms[0].Name != "custom-app" {
		t.Fatalf("expected release name applied, got %+v", ms[0])
	}
}

func TestRenderSettingsBadKubeVersion(t *testing.T) {
	r := New(chartPath)
	_, rerr := r.Render("", "", "kubeVersion: banana\n")
	if rerr == nil {
		t.Fatal("expected error for bad kubeVersion")
	}
	if !strings.Contains(rerr.Message, "parsing settings") {
		t.Fatalf("unexpected error message: %s", rerr.Message)
	}
}

func TestRenderBadSettingsYAML(t *testing.T) {
	r := New(chartPath)
	_, rerr := r.Render("", "", "apiVersions: [unclosed\n")
	if rerr == nil {
		t.Fatal("expected error for bad settings YAML")
	}
	if !strings.Contains(rerr.Message, "parsing settings") {
		t.Fatalf("unexpected error message: %s", rerr.Message)
	}
}

func TestRenderBadValuesYAML(t *testing.T) {
	r := New(chartPath)
	_, rerr := r.Render("replicaCount: [unclosed\n", "", "")
	if rerr == nil {
		t.Fatal("expected a render error for bad YAML")
	}
	if !strings.Contains(rerr.Message, "parsing values") {
		t.Fatalf("unexpected error message: %s", rerr.Message)
	}
}

func TestRenderTemplateError(t *testing.T) {
	r := New(chartPath)
	// image.tag rendered via required-style failure: nil pointer into missing map key
	_, rerr := r.Render("image: 42\n", "", "")
	if rerr == nil {
		t.Fatal("expected a render error for broken template input")
	}
	if rerr.Template == "" {
		t.Fatalf("expected a template path in error, got: %+v", rerr)
	}
}

func TestRenderChartFromArchive(t *testing.T) {
	f, err := os.Open("../../testdata/simple-chart-0.1.0.tgz")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	chrt, err := loader.LoadArchive(f)
	if err != nil {
		t.Fatal(err)
	}
	info := InfoFromChart(chrt, "simple-chart-0.1.0.tgz")
	if info.Name != "simple-chart" || !strings.Contains(info.DefaultValues, "# Number of replicas") {
		t.Fatalf("unexpected archive chart info: %+v", info)
	}
	ms, rerr := RenderChart(chrt, "configmap:\n  enabled: true\n", "", "", "release-name", "default")
	if rerr != nil {
		t.Fatalf("render failed: %v", rerr)
	}
	got := strings.Join(kinds(ms), ",")
	if got != "ConfigMap,Deployment,Service" {
		t.Fatalf("expected ConfigMap,Deployment,Service, got %s", got)
	}
}

func TestInfo(t *testing.T) {
	r := New(chartPath)
	info, err := r.Info("")
	if err != nil {
		t.Fatalf("info failed: %v", err)
	}
	if info.Name != "simple-chart" {
		t.Fatalf("unexpected chart name %q", info.Name)
	}
	if !strings.Contains(info.DefaultValues, "replicaCount: 1") {
		t.Fatalf("default values not raw values.yaml:\n%s", info.DefaultValues)
	}
	if !strings.Contains(info.DefaultValues, "# Number of replicas") {
		t.Fatal("expected comments preserved in default values")
	}
}
