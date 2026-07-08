package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rjferguson21/helm-view/internal/render"
)

func newTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	s := &Server{Renderer: render.New("../../testdata/simple-chart")}
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	return ts
}

func TestChartEndpoint(t *testing.T) {
	ts := newTestServer(t)
	resp, err := http.Get(ts.URL + "/api/chart")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var info render.ChartInfo
	if err := json.NewDecoder(resp.Body).Decode(&info); err != nil {
		t.Fatal(err)
	}
	if info.Name != "simple-chart" || info.DefaultValues == "" {
		t.Fatalf("unexpected chart info: %+v", info)
	}
}

func TestRenderEndpoint(t *testing.T) {
	ts := newTestServer(t)
	body := `{"values": "configmap:\n  enabled: true\n"}`
	resp, err := http.Post(ts.URL+"/api/render", "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var out struct {
		Manifests []render.Manifest `json:"manifests"`
		Error     *render.Error     `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		t.Fatal(err)
	}
	if out.Error != nil {
		t.Fatalf("unexpected render error: %+v", out.Error)
	}
	if len(out.Manifests) != 3 {
		t.Fatalf("expected 3 manifests, got %d", len(out.Manifests))
	}
}

func TestRenderEndpointError(t *testing.T) {
	ts := newTestServer(t)
	body := `{"values": "replicaCount: [broken"}`
	resp, err := http.Post(ts.URL+"/api/render", "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var out struct {
		Manifests []render.Manifest `json:"manifests"`
		Error     *render.Error     `json:"error"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		t.Fatal(err)
	}
	if out.Error == nil {
		t.Fatal("expected render error in response")
	}
	if out.Manifests == nil {
		t.Fatal("manifests should be an empty array, not null")
	}
}
