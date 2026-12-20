// Command updraft is the Windows shell: a local server that serves the shared
// UI and executes the steps the shared core plans, using the Win32 API.
//
// Build (from the repo root):  ./build/build-windows.sh
// Run:                          updraft.exe
//
// The UI and the brain are the same files the Android build ships.
package main

import (
	"embed"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"time"
)

//go:embed webroot
var webroot embed.FS

const version = "0.1.0"

type step struct {
	Action string                 `json:"action"`
	Args   map[string]interface{} `json:"args"`
}

type result struct {
	OK     bool   `json:"ok"`
	Detail string `json:"detail"`
}

type info struct {
	Platform     string   `json:"platform"`
	Capabilities []string `json:"capabilities"`
	Version      string   `json:"version"`
	OS           string   `json:"os"`
}

func capabilities() []string {
	base := []string{"open_url", "open_app", "web_search", "youtube_search",
		"type_text", "press_key", "screenshot", "scroll", "help", "stop"}
	if runtime.GOOS == "windows" {
		return base
	}
	return base
}

func argString(s step, key string) string {
	if v, ok := s.Args[key]; ok {
		if str, ok := v.(string); ok {
			return str
		}
	}
	return ""
}

func argKeys(s step) []string {
	var out []string
	if v, ok := s.Args["keys"]; ok {
		if list, ok := v.([]interface{}); ok {
			for _, item := range list {
				if str, ok := item.(string); ok {
					out = append(out, str)
				}
			}
		}
	}
	return out
}

func argFloat(s step, key string) float64 {
	if v, ok := s.Args[key]; ok {
		if f, ok := v.(float64); ok {
			return f
		}
	}
	return 0
}

func execute(s step) result {
	switch s.Action {
	case "open_url":
		url := argString(s, "url")
		if url == "" {
			return result{false, "no url"}
		}
		if err := openURL(url); err != nil {
			return result{false, err.Error()}
		}
		return result{true, "opened " + url}

	case "open_app":
		name := argString(s, "name")
		if name == "" {
			return result{false, "no app name"}
		}
		if err := openApp(name); err != nil {
			return result{false, err.Error()}
		}
		return result{true, "opened " + name}

	case "web_search":
		q := argString(s, "query")
		u := "https://www.google.com/search?q=" + urlQueryEscape(q)
		if err := openURL(u); err != nil {
			return result{false, err.Error()}
		}
		return result{true, "searched: " + q}

	case "youtube_search":
		q := argString(s, "query")
		u := "https://www.youtube.com/results?search_query=" + urlQueryEscape(q)
		if err := openURL(u); err != nil {
			return result{false, err.Error()}
		}
		return result{true, "youtube: " + q}

	case "type_text":
		text := argString(s, "text")
		if text == "" {
			return result{false, "no text"}
		}
		if err := typeText(text); err != nil {
			return result{false, err.Error()}
		}
		return result{true, "typed " + fmt.Sprint(len([]rune(text))) + " chars"}

	case "press_key":
		keys := argKeys(s)
		if len(keys) == 0 {
			return result{false, "no keys"}
		}
		if err := pressKeys(keys); err != nil {
			return result{false, err.Error()}
		}
		return result{true, "pressed " + fmt.Sprint(keys)}

	case "scroll":
		if err := scrollScreen(argFloat(s, "dy")); err != nil {
			return result{false, err.Error()}
		}
		return result{true, "scrolled"}

	case "screenshot":
		path, err := screenshot()
		if err != nil {
			return result{false, err.Error()}
		}
		return result{true, path}

	case "help", "stop":
		return result{true, "ok"}

	default:
		return result{false, "not supported on " + runtime.GOOS + ": " + s.Action}
	}
}

func main() {
	var (
		port      = flag.Int("port", 0, "port to listen on (0 picks a free one)")
		noBrowser = flag.Bool("no-browser", false, "do not open a window")
		showVer   = flag.Bool("version", false, "print the version and exit")
	)
	flag.Parse()

	if *showVer {
		fmt.Printf("updraft %s (%s/%s)\n", version, runtime.GOOS, runtime.GOARCH)
		return
	}

	sub, err := fs.Sub(webroot, "webroot")
	if err != nil {
		log.Fatal(err)
	}

	mux := http.NewServeMux()
	mux.Handle("/", noCache(http.FileServer(http.FS(sub))))
	mux.HandleFunc("/api/info", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, info{
			Platform:     "windows",
			Capabilities: capabilities(),
			Version:      version,
			OS:           runtime.GOOS + "/" + runtime.GOARCH,
		})
	})
	mux.HandleFunc("/api/exec", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "POST only", http.StatusMethodNotAllowed)
			return
		}
		var s step
		if err := json.NewDecoder(r.Body).Decode(&s); err != nil {
			writeJSON(w, result{false, "bad request: " + err.Error()})
			return
		}
		log.Printf("exec %s %v", s.Action, s.Args)
		writeJSON(w, execute(s))
	})

	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		log.Fatal(err)
	}
	url := "http://" + ln.Addr().String() + "/"
	fmt.Printf("updraft %s listening on %s\n", version, url)

	if !*noBrowser {
		go func() {
			time.Sleep(250 * time.Millisecond)
			if err := openWindow(url); err != nil {
				log.Printf("could not open a window: %v", err)
			}
		}()
	}

	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	if err := srv.Serve(ln); err != nil {
		log.Fatal(err)
	}
	os.Exit(0)
}

func noCache(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		h.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, v interface{}) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(v)
}

func urlQueryEscape(s string) string {
	out := ""
	for _, b := range []byte(s) {
		switch {
		case b >= 'a' && b <= 'z', b >= 'A' && b <= 'Z', b >= '0' && b <= '9', b == '-', b == '_', b == '.', b == '~':
			out += string(b)
		case b == ' ':
			out += "+"
		default:
			out += fmt.Sprintf("%%%02X", b)
		}
	}
	return out
}

// openWindow shows the UI. A Chromium browser in app mode gives a window with
// no tabs; anything else falls back to the default browser.
func openWindow(url string) error {
	if runtime.GOOS == "windows" {
		for _, p := range []string{
			os.Getenv("ProgramFiles") + `\Google\Chrome\Application\chrome.exe`,
			os.Getenv("ProgramFiles(x86)") + `\Google\Chrome\Application\chrome.exe`,
			os.Getenv("LocalAppData") + `\Google\Chrome\Application\chrome.exe`,
			os.Getenv("ProgramFiles") + `\Microsoft\Edge\Application\msedge.exe`,
			os.Getenv("ProgramFiles(x86)") + `\Microsoft\Edge\Application\msedge.exe`,
		} {
			if _, err := os.Stat(p); err == nil {
				return exec.Command(p, "--app="+url, "--window-size=520,780").Start()
			}
		}
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	}
	return exec.Command("xdg-open", url).Start()
}
