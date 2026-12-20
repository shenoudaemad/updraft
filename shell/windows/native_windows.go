//go:build windows

package main

import (
	"errors"
	"fmt"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	gdi32    = syscall.NewLazyDLL("gdi32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")

	procSendInput           = user32.NewProc("SendInput")
	procShellExecuteW       = shell32.NewProc("ShellExecuteW")
	procGetDC               = user32.NewProc("GetDC")
	procReleaseDC           = user32.NewProc("ReleaseDC")
	procGetSystemMetrics    = user32.NewProc("GetSystemMetrics")
	procCreateCompatibleDC  = gdi32.NewProc("CreateCompatibleDC")
	procCreateCompatBitmap  = gdi32.NewProc("CreateCompatibleBitmap")
	procSelectObject        = gdi32.NewProc("SelectObject")
	procBitBlt              = gdi32.NewProc("BitBlt")
	procGetDIBits           = gdi32.NewProc("GetDIBits")
	procDeleteObject        = gdi32.NewProc("DeleteObject")
	procDeleteDC            = gdi32.NewProc("DeleteDC")
	procGetForegroundWindow = user32.NewProc("GetForegroundWindow")
	procGetWindowTextW      = user32.NewProc("GetWindowTextW")
)

const (
	inputKeyboard = 1
	inputMouse    = 0
	keyeventfKeyUp = 0x0002
	keyeventfUnicode = 0x0004
	mouseeventfWheel = 0x0800
	srccopy          = 0x00CC0020
	dibRGBColors     = 0
	smCXScreen       = 0
	smCYScreen       = 1
)

type mouseInput struct {
	dx, dy      int32
	mouseData   uint32
	dwFlags     uint32
	time        uint32
	dwExtraInfo uintptr
}

type keybdInput struct {
	wVk         uint16
	wScan       uint16
	dwFlags     uint32
	time        uint32
	dwExtraInfo uintptr
}

type inputUnion struct{ mi mouseInput }

type input struct {
	typ uint32
	_   uint32
	u   inputUnion
}

type bitmapInfoHeader struct {
	biSize          uint32
	biWidth         int32
	biHeight        int32
	biPlanes        uint16
	biBitCount      uint16
	biCompression   uint32
	biSizeImage     uint32
	biXPelsPerMeter int32
	biYPelsPerMeter int32
	biClrUsed       uint32
	biClrImportant  uint32
}

type bitmapInfo struct {
	bmiHeader bitmapInfoHeader
	bmiColors [3]uint32
}

func sendInputs(inputs []input) error {
	if len(inputs) == 0 {
		return nil
	}
	n, _, err := procSendInput.Call(
		uintptr(len(inputs)),
		uintptr(unsafe.Pointer(&inputs[0])),
		unsafe.Sizeof(input{}),
	)
	if n == 0 {
		return fmt.Errorf("SendInput failed: %v", err)
	}
	return nil
}

func utf16Ptr(s string) *uint16 {
	p, err := syscall.UTF16PtrFromString(s)
	if err != nil {
		return nil
	}
	return p
}

func shellOpen(target string) error {
	verb := utf16Ptr("open")
	file := utf16Ptr(target)
	if file == nil {
		return errors.New("bad target")
	}
	ret, _, _ := procShellExecuteW.Call(0,
		uintptr(unsafe.Pointer(verb)),
		uintptr(unsafe.Pointer(file)),
		0, 0, 1 /* SW_SHOWNORMAL */)
	if ret <= 32 {
		return fmt.Errorf("could not open %q (code %d)", target, ret)
	}
	return nil
}

// appAliases maps the names people actually say to what Windows understands.
var appAliases = map[string]string{
	"كروم": "chrome", "جوجل كروم": "chrome", "chrome": "chrome",
	"ايدج": "msedge", "edge": "msedge",
	"نوت": "notepad", "نوتباد": "notepad", "notepad": "notepad", "المفكره": "notepad",
	"الحاسبه": "calc", "حاسبه": "calc", "calculator": "calc", "calc": "calc",
	"الرسام": "mspaint", "paint": "mspaint", "رسام": "mspaint",
	"المستكشف": "explorer", "explorer": "explorer", "الملفات": "explorer",
	"الاعدادات": "ms-settings:", "settings": "ms-settings:",
	"cmd": "cmd", "الترمينال": "wt", "terminal": "wt", "powershell": "powershell",
	"ورد": "winword", "word": "winword", "اكسل": "excel", "excel": "excel",
	"كود": "code", "vscode": "code", "فيرتشوال ستوديو كود": "code",
	"سبوتيفاي": "spotify", "spotify": "spotify",
	"تليجرام": "telegram", "telegram": "telegram",
	"واتساب": "whatsapp", "whatsapp": "whatsapp",
}

func openApp(name string) error {
	key := strings.TrimSpace(strings.ToLower(name))
	if mapped, ok := appAliases[key]; ok {
		key = mapped
	}
	if key == "" {
		return errors.New("no app name")
	}
	// A protocol target such as ms-settings: goes straight to the shell.
	if strings.HasSuffix(key, ":") {
		return shellOpen(key)
	}
	return shellOpen(key)
}

func typeText(text string) error {
	units := utf16.Encode([]rune(text))
	inputs := make([]input, 0, len(units)*2)
	for _, u := range units {
		inputs = append(inputs,
			input{typ: inputKeyboard, u: inputUnion{mi: mouseInput{}}, })
		last := &inputs[len(inputs)-1]
		*(*keybdInput)(unsafe.Pointer(&last.u)) = keybdInput{wScan: u, dwFlags: keyeventfUnicode}
		inputs = append(inputs, input{typ: inputKeyboard})
		last2 := &inputs[len(inputs)-1]
		*(*keybdInput)(unsafe.Pointer(&last2.u)) = keybdInput{wScan: u, dwFlags: keyeventfUnicode | keyeventfKeyUp}
	}
	return sendInputs(inputs)
}

var vkCodes = map[string]uint16{
	"enter": 0x0D, "space": 0x20, "tab": 0x09, "escape": 0x1B, "backspace": 0x08,
	"delete": 0x2E, "up": 0x26, "down": 0x28, "left": 0x25, "right": 0x27,
	"home": 0x24, "end": 0x23, "pageup": 0x21, "pagedown": 0x22,
	"ctrl": 0x11, "shift": 0x10, "alt": 0x12, "win": 0x5B,
	"f1": 0x70, "f2": 0x71, "f3": 0x72, "f4": 0x73, "f5": 0x74, "f6": 0x75,
	"f7": 0x76, "f8": 0x77, "f9": 0x78, "f10": 0x79, "f11": 0x7A, "f12": 0x7B,
}

func vkFor(name string) (uint16, bool) {
	n := strings.ToLower(strings.TrimSpace(name))
	if vk, ok := vkCodes[n]; ok {
		return vk, true
	}
	if len(n) == 1 {
		c := n[0]
		if c >= 'a' && c <= 'z' {
			return uint16(c - 'a' + 'A'), true
		}
		if c >= '0' && c <= '9' {
			return uint16(c), true
		}
	}
	return 0, false
}

func pressKeys(keys []string) error {
	var downs []input
	var ups []input
	for _, k := range keys {
		vk, ok := vkFor(k)
		if !ok {
			return fmt.Errorf("unknown key %q", k)
		}
		var in input
		in.typ = inputKeyboard
		*(*keybdInput)(unsafe.Pointer(&in.u)) = keybdInput{wVk: vk}
		downs = append(downs, in)

		var up input
		up.typ = inputKeyboard
		*(*keybdInput)(unsafe.Pointer(&up.u)) = keybdInput{wVk: vk, dwFlags: keyeventfKeyUp}
		ups = append([]input{up}, ups...)
	}
	all := append(downs, ups...)
	return sendInputs(all)
}

func scrollScreen(dy float64) error {
	notches := int(dy)
	if notches == 0 {
		notches = 1
	}
	var inputs []input
	for i := 0; i < abs(notches); i++ {
		var in input
		in.typ = inputMouse
		delta := int32(-120)
		if notches > 0 {
			delta = 120
		}
		*(*mouseInput)(unsafe.Pointer(&in.u)) = mouseInput{mouseData: uint32(delta), dwFlags: mouseeventfWheel}
		inputs = append(inputs, in)
	}
	return sendInputs(inputs)
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

func screenshot() (string, error) {
	w, _, _ := procGetSystemMetrics.Call(smCXScreen)
	h, _, _ := procGetSystemMetrics.Call(smCYScreen)
	if w == 0 || h == 0 {
		return "", errors.New("no screen")
	}
	width, height := int(w), int(h)

	hdcScreen, _, _ := procGetDC.Call(0)
	if hdcScreen == 0 {
		return "", errors.New("GetDC failed")
	}
	defer procReleaseDC.Call(0, hdcScreen)

	hdcMem, _, _ := procCreateCompatibleDC.Call(hdcScreen)
	defer procDeleteDC.Call(hdcMem)

	hbm, _, _ := procCreateCompatBitmap.Call(hdcScreen, uintptr(width), uintptr(height))
	if hbm == 0 {
		return "", errors.New("CreateCompatibleBitmap failed")
	}
	defer procDeleteObject.Call(hbm)

	procSelectObject.Call(hdcMem, hbm)
	ret, _, _ := procBitBlt.Call(hdcMem, 0, 0, uintptr(width), uintptr(height), hdcScreen, 0, 0, srccopy)
	if ret == 0 {
		return "", errors.New("BitBlt failed")
	}

	buf := make([]byte, width*height*4)
	bmi := bitmapInfo{}
	bmi.bmiHeader.biSize = uint32(unsafe.Sizeof(bmi.bmiHeader))
	bmi.bmiHeader.biWidth = int32(width)
	bmi.bmiHeader.biHeight = int32(-height) // top-down
	bmi.bmiHeader.biPlanes = 1
	bmi.bmiHeader.biBitCount = 32
	bmi.bmiHeader.biCompression = 0

	lines, _, _ := procGetDIBits.Call(hdcMem, hbm, 0, uintptr(height),
		uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&bmi)), dibRGBColors)
	if lines == 0 {
		return "", errors.New("GetDIBits failed")
	}

	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		row := buf[y*width*4:]
		for x := 0; x < width; x++ {
			b, g, r := row[x*4], row[x*4+1], row[x*4+2]
			img.Pix[y*img.Stride+x*4] = r
			img.Pix[y*img.Stride+x*4+1] = g
			img.Pix[y*img.Stride+x*4+2] = b
			img.Pix[y*img.Stride+x*4+3] = 255
		}
	}

	dir := filepath.Join(os.Getenv("USERPROFILE"), "Pictures", "Updraft")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		dir = os.TempDir()
	}
	path := filepath.Join(dir, "updraft-"+time.Now().Format("20060102-150405")+".png")
	f, err := os.Create(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	if err := png.Encode(f, img); err != nil {
		return "", err
	}
	return path, nil
}

// foregroundWindow is used for the log line the UI shows after typing.
func foregroundWindow() string {
	hwnd, _, _ := procGetForegroundWindow.Call()
	if hwnd == 0 {
		return ""
	}
	buf := make([]uint16, 512)
	n, _, _ := procGetWindowTextW.Call(hwnd, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if n == 0 {
		return ""
	}
	return syscall.UTF16ToString(buf)
}

func openURL(url string) error { return shellOpen(url) }
