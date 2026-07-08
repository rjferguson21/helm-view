package main

import (
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"

	"github.com/rjferguson21/helm-view/internal/render"
	"github.com/rjferguson21/helm-view/internal/server"
	"github.com/rjferguson21/helm-view/web"
)

func main() {
	port := flag.Int("port", 8080, "port to listen on")
	valuesFile := flag.String("f", "", "values file used to seed the editor (defaults to the chart's values.yaml)")
	releaseName := flag.String("release-name", "release-name", "release name used for rendering")
	namespace := flag.String("namespace", "default", "namespace used for rendering")
	flag.Parse()

	if flag.NArg() != 1 {
		fmt.Fprintln(os.Stderr, "usage: helm-view [flags] <chart-path>")
		flag.PrintDefaults()
		os.Exit(2)
	}
	chartPath := flag.Arg(0)

	r := render.New(chartPath)
	r.ReleaseName = *releaseName
	r.Namespace = *namespace

	// Fail fast on an unloadable chart.
	if _, err := r.Info(*valuesFile); err != nil {
		log.Fatalf("loading chart %s: %v", chartPath, err)
	}

	static, err := web.Dist()
	if err != nil {
		log.Fatalf("loading embedded frontend: %v", err)
	}

	srv := &server.Server{Renderer: r, SeedValuesFile: *valuesFile, Static: static}
	addr := fmt.Sprintf("localhost:%d", *port)
	log.Printf("helm-view serving %s on http://%s", chartPath, addr)
	log.Fatal(http.ListenAndServe(addr, srv.Handler()))
}
