package server

import (
	"encoding/json"
	"io/fs"
	"net/http"

	"github.com/rjferguson21/helm-view/internal/render"
)

type Server struct {
	Renderer       *render.Renderer
	SeedValuesFile string
	Static         fs.FS
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/chart", s.handleChart)
	mux.HandleFunc("POST /api/render", s.handleRender)
	if s.Static != nil {
		mux.Handle("/", http.FileServerFS(s.Static))
	}
	return mux
}

func (s *Server) handleChart(w http.ResponseWriter, r *http.Request) {
	info, err := s.Renderer.Info(s.SeedValuesFile)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, info)
}

type renderRequest struct {
	Values    string `json:"values"`
	Overrides string `json:"overrides"`
	Settings  string `json:"settings"`
}

type renderResponse struct {
	Manifests []render.Manifest `json:"manifests"`
	Error     *render.Error     `json:"error"`
}

func (s *Server) handleRender(w http.ResponseWriter, r *http.Request) {
	var req renderRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid JSON body: "+err.Error(), http.StatusBadRequest)
		return
	}
	manifests, renderErr := s.Renderer.Render(req.Values, req.Overrides, req.Settings)
	if manifests == nil {
		manifests = []render.Manifest{}
	}
	writeJSON(w, renderResponse{Manifests: manifests, Error: renderErr})
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}
