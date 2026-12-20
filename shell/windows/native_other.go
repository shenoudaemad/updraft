//go:build !windows

package main

// The Linux build exists so the same shell can be run and tested on a
// developer machine. It is not shipped; it drives the desktop with the
// standard X11 tools.

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

func openURL(url string) error {
	cmd := exec.Command("xdg-open", url)
	return cmd.Start()
}

var appAliases = map[string]string{
	"كروم": "google-chrome", "جوجل كروم": "google-chrome", "chrome": "google-chrome",
	"الحاسبه": "gnome-calculator", "calculator": "gnome-calculator",
	"الملفات": "nautilus", "files": "nautilus",
	"نوت": "gedit", "notepad": "gedit", "المفكره": "gedit",
	"الترمينال": "xterm", "terminal": "xterm",
}

func openApp(name string) error {
	key := strings.TrimSpace(strings.ToLower(name))
	if mapped, ok := appAliases[key]; ok {
		key = mapped
	}
	if key == "" {
		return errors.New("no app name")
	}
	path, err := exec.LookPath(key)
	if err != nil {
		return fmt.Errorf("could not find an app called %q", name)
	}
	cmd := exec.Command(path)
	return cmd.Start()
}

func typeText(text string) error {
	if _, err := exec.LookPath("xdotool"); err != nil {
		return errors.New("xdotool is required on Linux")
	}
	return exec.Command("xdotool", "type", "--delay", "12", "--", text).Run()
}

func pressKeys(keys []string) error {
	if _, err := exec.LookPath("xdotool"); err != nil {
		return errors.New("xdotool is required on Linux")
	}
	combo := strings.ToLower(strings.Join(keys, "+"))
	return exec.Command("xdotool", "key", "--clearmodifiers", combo).Run()
}

func scrollScreen(dy float64) error {
	if _, err := exec.LookPath("xdotool"); err != nil {
		return errors.New("xdotool is required on Linux")
	}
	button := "5" // down
	if dy > 0 {
		button = "4"
	}
	n := int(dy)
	if n < 0 {
		n = -n
	}
	if n == 0 {
		n = 3
	}
	for i := 0; i < n; i++ {
		if err := exec.Command("xdotool", "click", button).Run(); err != nil {
			return err
		}
	}
	return nil
}

func screenshot() (string, error) {
	dir := filepath.Join(os.TempDir(), "updraft")
	_ = os.MkdirAll(dir, 0o755)
	path := filepath.Join(dir, "updraft-"+time.Now().Format("20060102-150405")+".png")
	for _, tool := range [][]string{
		{"scrot", "-o", path},
		{"import", "-window", "root", path},
	} {
		if _, err := exec.LookPath(tool[0]); err != nil {
			continue
		}
		if err := exec.Command(tool[0], tool[1:]...).Run(); err == nil {
			return path, nil
		}
	}
	return "", errors.New("no screenshot tool found (install scrot)")
}

func foregroundWindow() string { return "" }
