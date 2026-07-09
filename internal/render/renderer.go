package render

import (
	"fmt"
	"os"
	"regexp"
	"sort"
	"strings"

	"helm.sh/helm/v3/pkg/chart"
	"helm.sh/helm/v3/pkg/chart/loader"
	"helm.sh/helm/v3/pkg/chartutil"
	"helm.sh/helm/v3/pkg/engine"
	"sigs.k8s.io/yaml"
)

// Manifest is a single rendered Kubernetes object.
type Manifest struct {
	ID         string `json:"id"`
	Kind       string `json:"kind"`
	APIVersion string `json:"apiVersion"`
	Name       string `json:"name"`
	Namespace  string `json:"namespace,omitempty"`
	Source     string `json:"source"`
	YAML       string `json:"yaml"`
}

// Error is a user-facing render failure (YAML parse, schema, or template error).
type Error struct {
	Message  string `json:"message"`
	Template string `json:"template,omitempty"`
}

func (e *Error) Error() string { return e.Message }

// Renderer renders a chart directory with helm template semantics.
type Renderer struct {
	ChartPath   string
	ReleaseName string
	Namespace   string
}

func New(chartPath string) *Renderer {
	return &Renderer{
		ChartPath:   chartPath,
		ReleaseName: "release-name",
		Namespace:   "default",
	}
}

// ChartInfo describes the loaded chart for the UI.
type ChartInfo struct {
	Name          string `json:"name"`
	Version       string `json:"version"`
	Path          string `json:"path"`
	DefaultValues string `json:"defaultValues"`
}

// Info loads chart metadata and the raw default values (comments preserved).
// If seedValuesFile is non-empty its content is used to seed the editor instead.
func (r *Renderer) Info(seedValuesFile string) (*ChartInfo, error) {
	chrt, err := loader.Load(r.ChartPath)
	if err != nil {
		return nil, err
	}
	info := InfoFromChart(chrt, r.ChartPath)
	if seedValuesFile != "" {
		b, err := os.ReadFile(seedValuesFile)
		if err != nil {
			return nil, err
		}
		info.DefaultValues = string(b)
	}
	return info, nil
}

// InfoFromChart builds ChartInfo from an already-loaded chart, preserving the
// raw values.yaml (comments included).
func InfoFromChart(chrt *chart.Chart, path string) *ChartInfo {
	raw := ""
	for _, f := range chrt.Raw {
		if f.Name == chartutil.ValuesfileName {
			raw = string(f.Data)
		}
	}
	return &ChartInfo{
		Name:          chrt.Metadata.Name,
		Version:       chrt.Metadata.Version,
		Path:          path,
		DefaultValues: raw,
	}
}

// Options mirror helm template flags and are supplied as a YAML document.
type Options struct {
	ReleaseName string   `json:"releaseName"`
	Namespace   string   `json:"namespace"`
	KubeVersion string   `json:"kubeVersion"`
	APIVersions []string `json:"apiVersions"`
}

func parseOptions(settingsYAML string) (Options, *Error) {
	var o Options
	if strings.TrimSpace(settingsYAML) == "" {
		return o, nil
	}
	if err := yaml.Unmarshal([]byte(settingsYAML), &o); err != nil {
		return o, &Error{Message: fmt.Sprintf("parsing settings: %v", err)}
	}
	return o, nil
}

// Render loads the chart from disk and renders it with valuesYAML merged over
// the chart defaults and overridesYAML merged on top of that, mirroring
// `helm template -f <values> -f <overrides>`. settingsYAML supplies template
// flags (see Options); empty fields fall back to the Renderer defaults.
func (r *Renderer) Render(valuesYAML, overridesYAML, settingsYAML string) ([]Manifest, *Error) {
	chrt, err := loader.Load(r.ChartPath)
	if err != nil {
		return nil, &Error{Message: fmt.Sprintf("loading chart: %v", err)}
	}
	return RenderChart(chrt, valuesYAML, overridesYAML, settingsYAML, r.ReleaseName, r.Namespace)
}

// RenderChart renders an already-loaded chart. It is the shared core used by
// both the disk-backed Renderer and the WASM build (which loads charts from
// in-memory archive bytes).
func RenderChart(chrt *chart.Chart, valuesYAML, overridesYAML, settingsYAML, defaultReleaseName, defaultNamespace string) ([]Manifest, *Error) {
	opts, perr := parseOptions(settingsYAML)
	if perr != nil {
		return nil, perr
	}
	if opts.ReleaseName == "" {
		opts.ReleaseName = defaultReleaseName
	}
	if opts.Namespace == "" {
		opts.Namespace = defaultNamespace
	}

	baseVals, err := chartutil.ReadValues([]byte(valuesYAML))
	if err != nil {
		return nil, &Error{Message: fmt.Sprintf("parsing values: %v", err)}
	}
	overrideVals, err := chartutil.ReadValues([]byte(overridesYAML))
	if err != nil {
		return nil, &Error{Message: fmt.Sprintf("parsing overrides: %v", err)}
	}
	// Later files win in helm; CoalesceTables gives dst (overrides) precedence.
	userVals := chartutil.CoalesceTables(overrideVals, baseVals)

	if err := chartutil.ProcessDependencies(chrt, userVals); err != nil {
		return nil, &Error{Message: fmt.Sprintf("processing dependencies: %v", err)}
	}

	relOpts := chartutil.ReleaseOptions{
		Name:      opts.ReleaseName,
		Namespace: opts.Namespace,
		Revision:  1,
		IsInstall: true,
	}
	caps := chartutil.DefaultCapabilities.Copy()
	if opts.KubeVersion != "" {
		kv, err := chartutil.ParseKubeVersion(opts.KubeVersion)
		if err != nil {
			return nil, &Error{Message: fmt.Sprintf("parsing settings: invalid kubeVersion %q: %v", opts.KubeVersion, err)}
		}
		caps.KubeVersion = *kv
	}
	if len(opts.APIVersions) > 0 {
		// Mirrors helm template --api-versions: extends the default set.
		caps.APIVersions = append(caps.APIVersions, opts.APIVersions...)
	}
	renderVals, err := chartutil.ToRenderValues(chrt, userVals, relOpts, caps)
	if err != nil {
		// Covers values.schema.json violations, among others.
		return nil, &Error{Message: err.Error()}
	}

	rendered, err := engine.Render(chrt, renderVals)
	if err != nil {
		return nil, templateError(err)
	}

	var manifests []Manifest
	for file, content := range rendered {
		base := file[strings.Index(file, "/")+1:] // strip leading chart name
		if strings.HasSuffix(base, "NOTES.txt") || strings.HasPrefix(lastSegment(base), "_") {
			continue
		}
		for _, doc := range splitDocs(content) {
			m, ok := parseManifest(doc, base)
			if ok {
				manifests = append(manifests, m)
			}
		}
	}

	sort.Slice(manifests, func(i, j int) bool {
		if manifests[i].Kind != manifests[j].Kind {
			return manifests[i].Kind < manifests[j].Kind
		}
		return manifests[i].Name < manifests[j].Name
	})
	return manifests, nil
}

var docSep = regexp.MustCompile(`(?m)^---\s*$`)

func splitDocs(content string) []string {
	var docs []string
	for _, doc := range docSep.Split(content, -1) {
		if strings.TrimSpace(doc) != "" {
			docs = append(docs, strings.Trim(doc, "\n")+"\n")
		}
	}
	return docs
}

type objectHeader struct {
	APIVersion string `json:"apiVersion"`
	Kind       string `json:"kind"`
	Metadata   struct {
		Name      string `json:"name"`
		Namespace string `json:"namespace"`
	} `json:"metadata"`
}

func parseManifest(doc, source string) (Manifest, bool) {
	var hdr objectHeader
	if err := yaml.Unmarshal([]byte(doc), &hdr); err != nil || hdr.Kind == "" {
		return Manifest{}, false
	}
	id := strings.ToLower(hdr.Kind) + "/" + hdr.Metadata.Namespace + "/" + hdr.Metadata.Name
	return Manifest{
		ID:         id,
		Kind:       hdr.Kind,
		APIVersion: hdr.APIVersion,
		Name:       hdr.Metadata.Name,
		Namespace:  hdr.Metadata.Namespace,
		Source:     source,
		YAML:       doc,
	}, true
}

var tmplErrRe = regexp.MustCompile(`template: ([^\s:]+):`)

func templateError(err error) *Error {
	e := &Error{Message: err.Error()}
	if m := tmplErrRe.FindStringSubmatch(err.Error()); m != nil {
		// helm keys errors as "<chart>/templates/foo.yaml"; drop the chart prefix.
		tpl := m[1]
		if i := strings.Index(tpl, "/"); i >= 0 {
			tpl = tpl[i+1:]
		}
		e.Template = tpl
	}
	return e
}

func lastSegment(p string) string {
	if i := strings.LastIndex(p, "/"); i >= 0 {
		return p[i+1:]
	}
	return p
}
