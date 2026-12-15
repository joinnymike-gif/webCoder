package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const sysMaxOut = 4 * 1024 * 1024

var (
	svcNameRe  = regexp.MustCompile(`^[\w@.:-]+$`)
	pkgNameRe  = regexp.MustCompile(`^[@\w./-]+$`)
	lsofLineRe = regexp.MustCompile(`^(\S+)\s+(\d+)\s+(\S+)\s+\S+\s+(IPv[46])\s+\S+\s+\S+\s+(\S+)\s+(.+?)(?:\s+\(LISTEN\))?$`)
	ssLineRe   = regexp.MustCompile(`LISTEN\s+\d+\s+\d+\s+(\S+):(\d+)\s+.*users:\(\("([^"]+)",pid=(\d+)`)
	psLineRe   = regexp.MustCompile(`^(\d+)\s+(\d+)\s+([\d.]+)\s+([\d.]+)\s+(.+)$`)
)

type sysState struct {
	rootDir string
	lanMu   sync.Mutex
	lan     *lanShareState
}

func newSysState(rootDir string) *sysState {
	abs := rootDir
	if abs == "" {
		if wd, err := os.Getwd(); err == nil {
			abs = wd
		} else if h, err := os.UserHomeDir(); err == nil {
			abs = h
		} else {
			abs = "."
		}
	}
	if r, err := filepath.EvalSymlinks(abs); err == nil {
		abs = r
	} else if a, err := filepath.Abs(abs); err == nil {
		abs = a
	}
	return &sysState{rootDir: abs}
}

func (s *sysState) cleanup() {
	s.lanMu.Lock()
	ls := s.lan
	s.lan = nil
	s.lanMu.Unlock()
	if ls != nil {
		ls.stop()
	}
}

type cmdRes struct {
	Code   int    `json:"code"`
	Stdout string `json:"stdout"`
	Stderr string `json:"stderr"`
}

func runCmdTimeout(timeout time.Duration, name string, args ...string) cmdRes {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	var outBuf, errBuf bytes.Buffer
	cmd.Stdout = &outBuf
	cmd.Stderr = &errBuf
	err := cmd.Run()
	code := 0
	if err != nil {
		code = -1
		if ee, ok := err.(*exec.ExitError); ok {
			code = ee.ExitCode()
		}
		if errBuf.Len() == 0 {
			errBuf.WriteString(err.Error())
		}
	}
	return cmdRes{Code: code, Stdout: outBuf.String(), Stderr: errBuf.String()}
}

func readJSONBody(r *http.Request, dst any) error {
	raw, err := io.ReadAll(io.LimitReader(r.Body, 64*1024*1024))
	if err != nil {
		return err
	}
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil
	}
	return json.Unmarshal(raw, dst)
}

func isSubPath(p, root string) bool {
	if p == root {
		return true
	}
	if root == string(filepath.Separator) {
		return strings.HasPrefix(p, root)
	}
	return strings.HasPrefix(p, root+string(filepath.Separator))
}

// ---------- Metrics ----------

type diskInfo struct {
	FS     string `json:"fs"`
	SizeKB int64  `json:"sizeKB"`
	UsedKB int64  `json:"usedKB"`
	AvailKB int64 `json:"availKB"`
	Cap    string `json:"cap"`
	Mount  string `json:"mount"`
}

type procInfo struct {
	PID  int     `json:"pid"`
	PPID int     `json:"ppid"`
	CPU  float64 `json:"cpu"`
	Mem  float64 `json:"mem"`
	Cmd  string  `json:"cmd"`
}

func collectMetrics() map[string]any {
	host, _ := os.Hostname()
	if host == "" {
		host = "localhost"
	}
	cores := runtime.NumCPU()
	cpuModel := runtime.GOARCH
	uptimeSec := int64(0)
	loadavg := []float64{0, 0, 0}
	var memTotal, memUsed, memFree int64
	disks := []diskInfo{}
	procs := []procInfo{}

	switch runtime.GOOS {
	case "darwin":
		if r := runCmdTimeout(3*time.Second, "sysctl", "-n", "machdep.cpu.brand_string"); r.Code == 0 && strings.TrimSpace(r.Stdout) != "" {
			cpuModel = strings.TrimSpace(r.Stdout)
		} else {
			cpuModel = "Apple Silicon"
		}
		if r := runCmdTimeout(3*time.Second, "sysctl", "-n", "kern.boottime"); r.Code == 0 {
			if m := regexp.MustCompile(`sec\s*=\s*(\d+)`).FindStringSubmatch(r.Stdout); m != nil {
				if sec, err := strconv.ParseInt(m[1], 10, 64); err == nil && sec > 0 {
					uptimeSec = time.Now().Unix() - sec
				}
			}
		}
		if r := runCmdTimeout(3*time.Second, "sysctl", "-n", "vm.loadavg"); r.Code == 0 {
			fs := strings.Fields(strings.Trim(strings.TrimSpace(r.Stdout), "{}"))
			for i := 0; i < 3 && i < len(fs); i++ {
				if v, err := strconv.ParseFloat(fs[i], 64); err == nil {
					loadavg[i] = v
				}
			}
		}
		if r := runCmdTimeout(3*time.Second, "sysctl", "-n", "hw.memsize"); r.Code == 0 {
			if v, err := strconv.ParseInt(strings.TrimSpace(r.Stdout), 10, 64); err == nil {
				memTotal = v
			}
		}
		if r := runCmdTimeout(3*time.Second, "vm_stat"); r.Code == 0 {
			pageSize := int64(16384)
			if m := regexp.MustCompile(`page size of (\d+) bytes`).FindStringSubmatch(r.Stdout); m != nil {
				if ps, err := strconv.ParseInt(m[1], 10, 64); err == nil && ps > 0 {
					pageSize = ps
				}
			}
			pages := map[string]int64{}
			for _, line := range strings.Split(r.Stdout, "\n") {
				parts := strings.SplitN(line, ":", 2)
				if len(parts) != 2 {
					continue
				}
				k := strings.TrimSpace(parts[0])
				vStr := strings.TrimSuffix(strings.TrimSpace(parts[1]), ".")
				if v, err := strconv.ParseInt(vStr, 10, 64); err == nil {
					pages[k] = v
				}
			}
			freePages := pages["Pages free"] + pages["Pages inactive"] + pages["Pages speculative"]
			memFree = freePages * pageSize
			if memTotal > 0 {
				if memFree > memTotal {
					memFree = memTotal
				}
				memUsed = memTotal - memFree
			}
		}
	case "linux":
		if b, err := os.ReadFile("/proc/uptime"); err == nil {
			fs := strings.Fields(string(b))
			if len(fs) > 0 {
				if v, err := strconv.ParseFloat(fs[0], 64); err == nil {
					uptimeSec = int64(v)
				}
			}
		}
		if b, err := os.ReadFile("/proc/loadavg"); err == nil {
			fs := strings.Fields(string(b))
			for i := 0; i < 3 && i < len(fs); i++ {
				if v, err := strconv.ParseFloat(fs[i], 64); err == nil {
					loadavg[i] = v
				}
			}
		}
		if b, err := os.ReadFile("/proc/cpuinfo"); err == nil {
			for _, line := range strings.Split(string(b), "\n") {
				if strings.HasPrefix(line, "model name") || strings.HasPrefix(line, "Model") {
					if parts := strings.SplitN(line, ":", 2); len(parts) == 2 {
						if val := strings.TrimSpace(parts[1]); val != "" {
							cpuModel = val
							break
						}
					}
				}
			}
		}
		if b, err := os.ReadFile("/proc/meminfo"); err == nil {
			kv := map[string]int64{}
			for _, line := range strings.Split(string(b), "\n") {
				parts := strings.SplitN(line, ":", 2)
				if len(parts) != 2 {
					continue
				}
				fs := strings.Fields(parts[1])
				if len(fs) > 0 {
					if v, err := strconv.ParseInt(fs[0], 10, 64); err == nil {
						kv[strings.TrimSpace(parts[0])] = v * 1024
					}
				}
			}
			memTotal = kv["MemTotal"]
			if avail, ok := kv["MemAvailable"]; ok {
				memFree = avail
			} else {
				memFree = kv["MemFree"]
			}
			if memTotal >= memFree {
				memUsed = memTotal - memFree
			}
		}
	case "windows":
		if r := runCmdTimeout(4*time.Second, "wmic", "cpu", "get", "name"); r.Code == 0 {
			for _, l := range strings.Split(r.Stdout, "\n") {
				t := strings.TrimSpace(l)
				if t != "" && !strings.EqualFold(t, "Name") {
					cpuModel = t
					break
				}
			}
		}
		if r := runCmdTimeout(4*time.Second, "wmic", "OS", "get", "FreePhysicalMemory,TotalVisibleMemorySize", "/value"); r.Code == 0 {
			for _, l := range strings.Split(r.Stdout, "\n") {
				parts := strings.SplitN(strings.TrimSpace(l), "=", 2)
				if len(parts) != 2 {
					continue
				}
				v, err := strconv.ParseInt(strings.TrimSpace(parts[1]), 10, 64)
				if err != nil {
					continue
				}
				if parts[0] == "TotalVisibleMemorySize" {
					memTotal = v * 1024
				} else if parts[0] == "FreePhysicalMemory" {
					memFree = v * 1024
				}
			}
			if memTotal >= memFree {
				memUsed = memTotal - memFree
			}
		}
		if r := runCmdTimeout(4*time.Second, "wmic", "logicaldisk", "get", "DeviceID,FreeSpace,Size", "/format:csv"); r.Code == 0 {
			cr := csv.NewReader(strings.NewReader(r.Stdout))
			if recs, err := cr.ReadAll(); err == nil {
				for _, rec := range recs {
					if len(rec) < 4 || rec[1] == "DeviceID" || rec[1] == "" {
						continue
					}
					freeB, _ := strconv.ParseInt(strings.TrimSpace(rec[2]), 10, 64)
					sizeB, _ := strconv.ParseInt(strings.TrimSpace(rec[3]), 10, 64)
					if sizeB <= 0 {
						continue
					}
					usedB := sizeB - freeB
					pct := int(float64(usedB) * 100 / float64(sizeB))
					disks = append(disks, diskInfo{
						FS: rec[1], SizeKB: sizeB / 1024, UsedKB: usedB / 1024, AvailKB: freeB / 1024,
						Cap: fmt.Sprintf("%d%%", pct), Mount: rec[1],
					})
				}
			}
		}
		if r := runCmdTimeout(4*time.Second, "tasklist", "/FO", "CSV", "/NH"); r.Code == 0 {
			cr := csv.NewReader(strings.NewReader(r.Stdout))
			if recs, err := cr.ReadAll(); err == nil {
				for _, rec := range recs {
					if len(rec) < 2 {
						continue
					}
					pid, _ := strconv.Atoi(strings.TrimSpace(rec[1]))
					if pid > 0 {
						procs = append(procs, procInfo{PID: pid, Cmd: rec[0]})
					}
					if len(procs) >= 25 {
						break
					}
				}
			}
		}
	}

	if runtime.GOOS != "windows" {
		if r := runCmdTimeout(4*time.Second, "df", "-k"); r.Code == 0 {
			lines := strings.Split(r.Stdout, "\n")
			for i := 1; i < len(lines); i++ {
				cols := strings.Fields(lines[i])
				if len(cols) >= 6 && strings.HasPrefix(cols[0], "/dev/") {
					sz, _ := strconv.ParseInt(cols[1], 10, 64)
					us, _ := strconv.ParseInt(cols[2], 10, 64)
					av, _ := strconv.ParseInt(cols[3], 10, 64)
					disks = append(disks, diskInfo{
						FS: cols[0], SizeKB: sz, UsedKB: us, AvailKB: av,
						Cap: cols[4], Mount: strings.Join(cols[5:], " "),
					})
					if len(disks) >= 8 {
						break
					}
				}
			}
		}
		var psRes cmdRes
		if runtime.GOOS == "darwin" {
			psRes = runCmdTimeout(4*time.Second, "ps", "-axo", "pid,ppid,%cpu,%mem,comm", "-r")
		} else {
			psRes = runCmdTimeout(4*time.Second, "ps", "-axo", "pid,ppid,%cpu,%mem,comm", "--sort=-%cpu")
		}
		if psRes.Code == 0 {
			lines := strings.Split(psRes.Stdout, "\n")
			for i := 1; i < len(lines) && len(procs) < 25; i++ {
				m := psLineRe.FindStringSubmatch(strings.TrimSpace(lines[i]))
				if m == nil {
					continue
				}
				pid, _ := strconv.Atoi(m[1])
				ppid, _ := strconv.Atoi(m[2])
				cpuV, _ := strconv.ParseFloat(m[3], 64)
				memV, _ := strconv.ParseFloat(m[4], 64)
				procs = append(procs, procInfo{PID: pid, PPID: ppid, CPU: cpuV, Mem: memV, Cmd: m[5]})
			}
		}
	}

	return map[string]any{
		"hostname":  host,
		"platform":  runtime.GOOS,
		"arch":      runtime.GOARCH,
		"uptimeSec": uptimeSec,
		"cpuModel":  cpuModel,
		"cpuCores":  cores,
		"loadavg":   loadavg,
		"memTotal":  memTotal,
		"memUsed":   memUsed,
		"memFree":   memFree,
		"disks":     disks,
		"processes": procs,
	}
}

// ---------- Ports ----------

type portEntry struct {
	PID       int    `json:"pid"`
	Process   string `json:"process"`
	User      string `json:"user"`
	IPVersion string `json:"ipVersion"`
	Proto     string `json:"proto"`
	Address   string `json:"address"`
	Port      int    `json:"port"`
}

func parseLsofPorts(text string) []portEntry {
	rows := []portEntry{}
	seen := map[string]bool{}
	lines := strings.Split(text, "\n")
	for i := 1; i < len(lines); i++ {
		trimmed := strings.TrimSpace(lines[i])
		if trimmed == "" {
			continue
		}
		m := lsofLineRe.FindStringSubmatch(trimmed)
		if m == nil {
			continue
		}
		procName, pidStr, user, ipVer, proto, hostPort := m[1], m[2], m[3], m[4], m[5], m[6]
		idx := strings.LastIndexByte(hostPort, ':')
		port := 0
		addr := hostPort
		if idx >= 0 {
			addr = hostPort[:idx]
			port, _ = strconv.Atoi(hostPort[idx+1:])
		}
		key := fmt.Sprintf("%s:%d:%s", pidStr, port, addr)
		if port > 0 && !seen[key] {
			seen[key] = true
			pid, _ := strconv.Atoi(pidStr)
			rows = append(rows, portEntry{
				PID: pid, Process: procName, User: user, IPVersion: ipVer, Proto: proto, Address: addr, Port: port,
			})
		}
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].Port < rows[j].Port })
	return rows
}

func collectPorts() []portEntry {
	if runtime.GOOS == "windows" {
		r := runCmdTimeout(5*time.Second, "netstat", "-ano", "-p", "TCP")
		rows := []portEntry{}
		seen := map[string]bool{}
		for _, line := range strings.Split(r.Stdout, "\n") {
			cols := strings.Fields(line)
			if len(cols) >= 5 && strings.EqualFold(cols[3], "LISTENING") {
				idx := strings.LastIndexByte(cols[1], ':')
				if idx < 0 {
					continue
				}
				addr := cols[1][:idx]
				port, _ := strconv.Atoi(cols[1][idx+1:])
				pid, _ := strconv.Atoi(cols[4])
				key := fmt.Sprintf("%d:%d:%s", pid, port, addr)
				if port > 0 && !seen[key] {
					seen[key] = true
					ipVer := "IPv4"
					if strings.Contains(addr, "[") {
						ipVer = "IPv6"
					}
					rows = append(rows, portEntry{PID: pid, Process: "tcp", IPVersion: ipVer, Proto: "TCP", Address: addr, Port: port})
				}
			}
		}
		sort.Slice(rows, func(i, j int) bool { return rows[i].Port < rows[j].Port })
		return rows
	}

	r := runCmdTimeout(5*time.Second, "lsof", "-iTCP", "-sTCP:LISTEN", "-n", "-P")
	if r.Code == 0 || r.Stdout != "" {
		return parseLsofPorts(r.Stdout)
	}
	ssr := runCmdTimeout(5*time.Second, "ss", "-tlnp")
	rows := []portEntry{}
	for _, line := range strings.Split(ssr.Stdout, "\n") {
		if m := ssLineRe.FindStringSubmatch(line); m != nil {
			port, _ := strconv.Atoi(m[2])
			pid, _ := strconv.Atoi(m[4])
			rows = append(rows, portEntry{PID: pid, Process: m[3], IPVersion: "IPv4", Proto: "TCP", Address: m[1], Port: port})
		}
	}
	sort.Slice(rows, func(i, j int) bool { return rows[i].Port < rows[j].Port })
	return rows
}

// ---------- Disk Lens & Cache Targets ----------

type diskLensItem struct {
	Name      string `json:"name"`
	Path      string `json:"path"`
	Dir       bool   `json:"dir"`
	Bytes     int64  `json:"bytes"`
	Files     int    `json:"files"`
	Truncated bool   `json:"truncated"`
}

func dirStatsBounded(dir string, maxEntries int, deadline time.Time) (int64, int, bool) {
	var totalBytes int64
	files := 0
	truncated := false
	stack := []string{dir}
	for len(stack) > 0 {
		if files >= maxEntries || time.Now().After(deadline) {
			truncated = true
			break
		}
		cur := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		entries, err := os.ReadDir(cur)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if files >= maxEntries || time.Now().After(deadline) {
				truncated = true
				break
			}
			if e.Type()&os.ModeSymlink != 0 {
				continue
			}
			full := filepath.Join(cur, e.Name())
			if e.IsDir() {
				stack = append(stack, full)
			} else if e.Type().IsRegular() {
				files++
				if info, err := e.Info(); err == nil {
					totalBytes += info.Size()
				}
			}
		}
	}
	return totalBytes, files, truncated
}

type cacheTarget struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Path      string `json:"path"`
	Exists    bool   `json:"exists"`
	Bytes     int64  `json:"bytes"`
	Files     int    `json:"files"`
	Truncated bool   `json:"truncated"`
}

func sysCacheTargets() []cacheTarget {
	home, _ := os.UserHomeDir()
	var list []cacheTarget
	if runtime.GOOS == "darwin" {
		list = []cacheTarget{
			{ID: "npm", Name: "npm Cache", Path: filepath.Join(home, ".npm", "_cacache")},
			{ID: "pnpm", Name: "pnpm Store", Path: filepath.Join(home, "Library", "pnpm", "store")},
			{ID: "yarn", Name: "Yarn Cache", Path: filepath.Join(home, "Library", "Caches", "Yarn")},
			{ID: "pip", Name: "pip Cache", Path: filepath.Join(home, "Library", "Caches", "pip")},
			{ID: "homebrew", Name: "Homebrew Cache", Path: filepath.Join(home, "Library", "Caches", "Homebrew")},
			{ID: "gradle", Name: "Gradle Caches", Path: filepath.Join(home, ".gradle", "caches")},
			{ID: "xcode", Name: "Xcode DerivedData", Path: filepath.Join(home, "Library", "Developer", "Xcode", "DerivedData")},
			{ID: "swiftpm", Name: "SwiftPM Cache", Path: filepath.Join(home, "Library", "Caches", "org.swift.swiftpm")},
		}
	} else {
		list = []cacheTarget{
			{ID: "npm", Name: "npm Cache", Path: filepath.Join(home, ".npm", "_cacache")},
			{ID: "pnpm", Name: "pnpm Store", Path: filepath.Join(home, ".local", "share", "pnpm", "store")},
			{ID: "yarn", Name: "Yarn Cache", Path: filepath.Join(home, ".cache", "yarn")},
			{ID: "pip", Name: "pip Cache", Path: filepath.Join(home, ".cache", "pip")},
			{ID: "homebrew", Name: "Homebrew Cache", Path: filepath.Join(home, "Library", "Caches", "Homebrew")},
			{ID: "gradle", Name: "Gradle Caches", Path: filepath.Join(home, ".gradle", "caches")},
			{ID: "xcode", Name: "Xcode DerivedData", Path: filepath.Join(home, "Library", "Developer", "Xcode", "DerivedData")},
			{ID: "swiftpm", Name: "SwiftPM Cache", Path: filepath.Join(home, "Library", "Caches", "org.swift.swiftpm")},
		}
	}
	return list
}

// ---------- LAN Quick Share ----------

type lanTextItem struct {
	From string `json:"from"`
	Text string `json:"text"`
	At   string `json:"at"`
}

type lanFileItem struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Size int64  `json:"size"`
	Path string `json:"-"`
	At   string `json:"at"`
}

type lanShareState struct {
	mu          sync.Mutex
	srv         *http.Server
	ln          net.Listener
	pin         string
	url         string
	lang        string
	sessions    map[string]bool
	fails       int
	lockedUntil time.Time
	texts       []lanTextItem
	files       map[string]*lanFileItem
	fileOrder   []string
	tmpDir      string
}

func (ls *lanShareState) stop() {
	if ls.srv != nil {
		_ = ls.srv.Close()
	}
	if ls.tmpDir != "" {
		_ = os.RemoveAll(ls.tmpDir)
	}
}

func getLanIPv4() string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return "127.0.0.1"
	}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, a := range addrs {
			if ipn, ok := a.(*net.IPNet); ok {
				if v4 := ipn.IP.To4(); v4 != nil && !v4.IsLoopback() {
					return v4.String()
				}
			}
		}
	}
	return "127.0.0.1"
}

func lanSharePageHTML(lang string, authed bool, errMsg string, texts []lanTextItem, files []*lanFileItem) string {
	zh := lang == "zh"
	if !authed {
		title := "WebIDE LAN Share"
		heading := "WebIDE LAN Share"
		prompt := "Enter the 6-digit PIN shown on desktop"
		btn := "Unlock"
		if zh {
			heading = "WebIDE 局域网快传"
			prompt = "请输入电脑端显示的 6 位 PIN 码"
			btn = "验证进入"
		}
		errHTML := ""
		if errMsg != "" {
			errHTML = `<div class="err">` + html.EscapeString(errMsg) + `</div>`
		}
		return fmt.Sprintf(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>%s</title>
<style>body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#0a0a0f;color:#e5e7eb;display:grid;place-items:center;min-height:100vh;padding:20px}form{width:min(360px,100%%);background:#13131d;border:1px solid #ffffff1a;border-radius:14px;padding:22px;display:grid;gap:12px}h1{margin:0;font-size:18px}input,button{height:40px;border-radius:8px;border:1px solid #ffffff24;padding:0 12px;font:inherit}input{background:#09090d;color:#fff;letter-spacing:.2em;text-align:center;font-size:18px}button{background:linear-gradient(135deg,#8b5cf6,#3b82f6);border:0;color:#fff;font-weight:600;cursor:pointer}.err{color:#f87171;font-size:13px}</style></head>
<body><form method="POST" action="/auth"><h1>%s</h1><p style="margin:0;color:#9ca3af;font-size:13px">%s</p>%s<input name="pin" inputmode="numeric" maxlength="6" placeholder="000000" required autofocus><button type="submit">%s</button></form></body></html>`,
			title, heading, prompt, errHTML, btn)
	}

	var tBuf, fBuf strings.Builder
	for _, t := range texts {
		tBuf.WriteString(`<div class="item"><div class="meta">`)
		tBuf.WriteString(html.EscapeString(t.From))
		tBuf.WriteString(` · `)
		tBuf.WriteString(html.EscapeString(t.At))
		tBuf.WriteString(`</div><pre>`)
		tBuf.WriteString(html.EscapeString(t.Text))
		tBuf.WriteString(`</pre></div>`)
	}
	dlLabel := "Download"
	if zh {
		dlLabel = "下载"
	}
	for _, f := range files {
		kb := f.Size / 1024
		if kb < 1 {
			kb = 1
		}
		fBuf.WriteString(fmt.Sprintf(`<div class="item row"><span>%s (%d KB)</span><a class="dl" href="/download/%s">%s</a></div>`,
			html.EscapeString(f.Name), kb, url.PathEscape(f.ID), dlLabel))
	}
	tHTML := tBuf.String()
	fHTML := fBuf.String()
	if tHTML == "" {
		if zh {
			tHTML = `<span style="color:#6b7280">暂无文字</span>`
		} else {
			tHTML = `<span style="color:#6b7280">No messages yet</span>`
		}
	}
	if fHTML == "" {
		if zh {
			fHTML = `<span style="color:#6b7280">暂无文件</span>`
		} else {
			fHTML = `<span style="color:#6b7280">No files yet</span>`
		}
	}
	h1, lblTxt, btnTxt, lblUp, btnUp, lblFiles, lblTexts := "WebIDE LAN Quick Share", "Send Text to Desktop", "Send Text", "Upload File to Desktop (≤50 MB)", "Upload File", "Shared Files", "Shared Text"
	if zh {
		h1, lblTxt, btnTxt, lblUp, btnUp, lblFiles, lblTexts = "WebIDE 局域网双向快传", "发送文字到电脑", "发送文字", "上传文件到电脑 (≤50 MB)", "上传文件", "共享文件", "共享文字"
	}
	return fmt.Sprintf(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WebIDE LAN Share</title>
<style>body{margin:0;font:14px/1.5 system-ui,sans-serif;background:#0a0a0f;color:#e5e7eb;padding:18px;max-width:680px;margin-inline:auto}h1{font-size:18px;margin:0 0 12px}.card{background:#13131d;border:1px solid #ffffff1a;border-radius:12px;padding:14px;margin-bottom:14px;display:grid;gap:10px}textarea,input[type=file]{width:100%%;box-sizing:border-box;background:#09090d;color:#fff;border:1px solid #ffffff20;border-radius:8px;padding:8px;font:inherit}button,.dl{display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 14px;border-radius:8px;border:0;background:linear-gradient(135deg,#8b5cf6,#3b82f6);color:#fff;font-weight:600;text-decoration:none;cursor:pointer}.item{background:#0c0c12;border:1px solid #ffffff12;border-radius:8px;padding:10px}.row{display:flex;justify-content:space-between;align-items:center;gap:10px}.meta{font-size:11px;color:#9ca3af;margin-bottom:4px}pre{margin:0;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,monospace}</style></head>
<body><h1>%s</h1>
<form class="card" method="POST" action="/text"><label>%s</label><textarea name="text" rows="3" required></textarea><button type="submit">%s</button></form>
<form class="card" method="POST" action="/upload" enctype="multipart/form-data"><label>%s</label><input type="file" name="file" required><button type="submit">%s</button></form>
<div class="card"><strong>%s (%d)</strong>%s</div>
<div class="card"><strong>%s (%d)</strong>%s</div></body></html>`,
		h1, lblTxt, btnTxt, lblUp, btnUp, lblFiles, len(files), fHTML, lblTexts, len(texts), tHTML)
}

func startLanShare(lang string) (*lanShareState, error) {
	nBig, err := rand.Int(rand.Reader, big.NewInt(900000))
	if err != nil {
		return nil, err
	}
	pin := fmt.Sprintf("%06d", 100000+nBig.Int64())
	tmpDir, err := os.MkdirTemp("", "webide-lan-*")
	if err != nil {
		return nil, err
	}
	ln, err := net.Listen("tcp", "0.0.0.0:0")
	if err != nil {
		_ = os.RemoveAll(tmpDir)
		return nil, err
	}
	port := ln.Addr().(*net.TCPAddr).Port
	l := "en"
	if lang == "zh" {
		l = "zh"
	}
	ls := &lanShareState{
		ln:       ln,
		pin:      pin,
		url:      fmt.Sprintf("http://%s:%d/", getLanIPv4(), port),
		lang:     l,
		sessions: map[string]bool{},
		texts:    []lanTextItem{},
		files:    map[string]*lanFileItem{},
		tmpDir:   tmpDir,
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		var sid string
		if c, err := r.Cookie("webide_lan"); err == nil {
			sid = c.Value
		}
		ls.mu.Lock()
		authed := sid != "" && ls.sessions[sid]
		ls.mu.Unlock()

		if r.URL.Path == "/auth" && r.Method == http.MethodPost {
			ls.mu.Lock()
			locked := time.Now().Before(ls.lockedUntil)
			ls.mu.Unlock()
			if locked {
				w.Header().Set("content-type", "text/html; charset=utf-8")
				w.WriteHeader(http.StatusTooManyRequests)
				_, _ = io.WriteString(w, lanSharePageHTML(ls.lang, false, "Too many failed PIN attempts. Wait 60s.", nil, nil))
				return
			}
			_ = r.ParseForm()
			if r.FormValue("pin") == ls.pin {
				newSid := randomHex(16)
				ls.mu.Lock()
				ls.fails = 0
				ls.sessions[newSid] = true
				ls.mu.Unlock()
				http.SetCookie(w, &http.Cookie{Name: "webide_lan", Value: newSid, HttpOnly: true, SameSite: http.SameSiteLaxMode, Path: "/"})
				http.Redirect(w, r, "/", http.StatusSeeOther)
				return
			}
			ls.mu.Lock()
			ls.fails++
			if ls.fails >= 8 {
				ls.lockedUntil = time.Now().Add(60 * time.Second)
			}
			ls.mu.Unlock()
			w.Header().Set("content-type", "text/html; charset=utf-8")
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = io.WriteString(w, lanSharePageHTML(ls.lang, false, "Invalid PIN.", nil, nil))
			return
		}

		if !authed {
			w.Header().Set("content-type", "text/html; charset=utf-8")
			_, _ = io.WriteString(w, lanSharePageHTML(ls.lang, false, "", nil, nil))
			return
		}

		if r.URL.Path == "/text" && r.Method == http.MethodPost {
			r.Body = http.MaxBytesReader(w, r.Body, 256*1024)
			_ = r.ParseForm()
			txt := r.FormValue("text")
			if strings.TrimSpace(txt) != "" {
				if len(txt) > 50000 {
					txt = txt[:50000]
				}
				from := r.RemoteAddr
				if h, _, err := net.SplitHostPort(from); err == nil {
					from = h
				}
				ls.mu.Lock()
				ls.texts = append([]lanTextItem{{From: from, Text: txt, At: time.Now().Format("15:04:05")}}, ls.texts...)
				if len(ls.texts) > 50 {
					ls.texts = ls.texts[:50]
				}
				ls.mu.Unlock()
			}
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}

		if r.URL.Path == "/upload" && r.Method == http.MethodPost {
			r.Body = http.MaxBytesReader(w, r.Body, 52*1024*1024)
			if err := r.ParseMultipartForm(32 * 1024 * 1024); err == nil {
				if f, hdr, err := r.FormFile("file"); err == nil {
					defer f.Close()
					fid := randomHex(12)
					safeName := sanitizeUploadName(hdr.Filename)
					fp := filepath.Join(ls.tmpDir, fid)
					if out, err := os.Create(fp); err == nil {
						n, _ := io.Copy(out, f)
						_ = out.Close()
						if n > 0 {
							ls.mu.Lock()
							item := &lanFileItem{ID: fid, Name: safeName, Size: n, Path: fp, At: time.Now().Format("15:04:05")}
							ls.files[fid] = item
							ls.fileOrder = append(ls.fileOrder, fid)
							ls.mu.Unlock()
						}
					}
				}
			}
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}

		if strings.HasPrefix(r.URL.Path, "/download/") && r.Method == http.MethodGet {
			fid := strings.TrimPrefix(r.URL.Path, "/download/")
			ls.mu.Lock()
			item := ls.files[fid]
			ls.mu.Unlock()
			if item == nil {
				http.NotFound(w, r)
				return
			}
			data, err := os.ReadFile(item.Path)
			if err != nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("content-type", "application/octet-stream")
			w.Header().Set("content-disposition", fmt.Sprintf(`attachment; filename="%s"`, strings.ReplaceAll(item.Name, `"`, "_")))
			w.Header().Set("content-length", strconv.Itoa(len(data)))
			_, _ = w.Write(data)
			return
		}

		ls.mu.Lock()
		textsCopy := append([]lanTextItem(nil), ls.texts...)
		filesCopy := make([]*lanFileItem, 0, len(ls.fileOrder))
		for _, id := range ls.fileOrder {
			if it := ls.files[id]; it != nil {
				filesCopy = append(filesCopy, it)
			}
		}
		ls.mu.Unlock()
		w.Header().Set("content-type", "text/html; charset=utf-8")
		_, _ = io.WriteString(w, lanSharePageHTML(ls.lang, true, "", textsCopy, filesCopy))
	})
	ls.srv = &http.Server{Handler: mux}
	go func() { _ = ls.srv.Serve(ln) }()
	return ls, nil
}

func sanitizeUploadName(name string) string {
	b := filepath.Base(strings.TrimSpace(name))
	if b == "" || b == "." || b == ".." {
		return "upload.bin"
	}
	re := regexp.MustCompile(`[^\w.\-() ]+`)
	clean := re.ReplaceAllString(b, "_")
	if clean == "" {
		return "upload.bin"
	}
	return clean
}

// ---------- /sys/* Router ----------

func (s *sysState) handleSysRoute(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path

	if p == "/sys/metrics" && r.Method == http.MethodGet {
		sendJSON(w, http.StatusOK, collectMetrics())
		return
	}

	if p == "/sys/ports" && r.Method == http.MethodGet {
		sendJSON(w, http.StatusOK, map[string]any{"ports": collectPorts()})
		return
	}

	if p == "/sys/kill" && r.Method == http.MethodPost {
		var body struct {
			PID    int    `json:"pid"`
			Signal string `json:"signal"`
		}
		if err := readJSONBody(r, &body); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid JSON body."})
			return
		}
		if body.Signal == "" {
			body.Signal = "SIGTERM"
		}
		if body.PID <= 1 || body.PID == os.Getpid() {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid PID."})
			return
		}
		if body.Signal != "SIGTERM" && body.Signal != "SIGKILL" {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Signal must be SIGTERM or SIGKILL."})
			return
		}
		if err := killProcess(body.PID, body.Signal); err != nil {
			sendJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		sendJSON(w, http.StatusOK, map[string]any{"ok": true, "pid": body.PID, "signal": body.Signal})
		return
	}

	if p == "/sys/services" && r.Method == http.MethodGet {
		type brewItem struct {
			Name   string `json:"name"`
			Status string `json:"status"`
			User   string `json:"user"`
		}
		type dockerItem struct {
			ID     string `json:"id"`
			Name   string `json:"name"`
			Image  string `json:"image"`
			State  string `json:"state"`
			Status string `json:"status"`
			Ports  string `json:"ports"`
		}
		brewItems := []brewItem{}
		brewAvail := false
		if br := runCmdTimeout(8*time.Second, "brew", "services", "list"); br.Code == 0 {
			brewAvail = true
			lines := strings.Split(br.Stdout, "\n")
			for i := 1; i < len(lines); i++ {
				cols := strings.Fields(lines[i])
				if len(cols) > 0 && cols[0] != "" {
					st := "unknown"
					if len(cols) > 1 {
						st = cols[1]
					}
					usr := ""
					if len(cols) > 2 {
						usr = cols[2]
					}
					brewItems = append(brewItems, brewItem{Name: cols[0], Status: st, User: usr})
				}
			}
		}
		dockerItems := []dockerItem{}
		dockerAvail := false
		if dr := runCmdTimeout(8*time.Second, "docker", "ps", "-a", "--format", "{{json .}}"); dr.Code == 0 {
			dockerAvail = true
			for _, line := range strings.Split(dr.Stdout, "\n") {
				line = strings.TrimSpace(line)
				if line == "" {
					continue
				}
				var c struct {
					ID     string `json:"ID"`
					Names  string `json:"Names"`
					Image  string `json:"Image"`
					State  string `json:"State"`
					Status string `json:"Status"`
					Ports  string `json:"Ports"`
				}
				if json.Unmarshal([]byte(line), &c) == nil {
					dockerItems = append(dockerItems, dockerItem{
						ID: c.ID, Name: c.Names, Image: c.Image, State: c.State, Status: c.Status, Ports: c.Ports,
					})
				}
			}
		}
		sendJSON(w, http.StatusOK, map[string]any{
			"brew":   map[string]any{"available": brewAvail, "items": brewItems},
			"docker": map[string]any{"available": dockerAvail, "items": dockerItems},
		})
		return
	}

	if p == "/sys/services/action" && r.Method == http.MethodPost {
		var body struct {
			Kind   string `json:"kind"`
			Name   string `json:"name"`
			Action string `json:"action"`
		}
		if err := readJSONBody(r, &body); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid JSON body."})
			return
		}
		if body.Name == "" || !svcNameRe.MatchString(body.Name) {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid service name."})
			return
		}
		if body.Action != "start" && body.Action != "stop" && body.Action != "restart" {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid action."})
			return
		}
		switch body.Kind {
		case "brew":
			sendJSON(w, http.StatusOK, runCmdTimeout(45*time.Second, "brew", "services", body.Action, body.Name))
		case "docker":
			sendJSON(w, http.StatusOK, runCmdTimeout(45*time.Second, "docker", body.Action, body.Name))
		default:
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Unknown service kind."})
		}
		return
	}

	if p == "/sys/disk-lens" && r.Method == http.MethodGet {
		reqPath := r.URL.Query().Get("path")
		home, _ := os.UserHomeDir()
		if home != "" {
			if rHome, err := filepath.EvalSymlinks(home); err == nil {
				home = rHome
			}
		}
		target := s.rootDir
		if reqPath != "" {
			if filepath.IsAbs(reqPath) {
				target = filepath.Clean(reqPath)
			} else {
				target = filepath.Join(s.rootDir, reqPath)
			}
		}
		if _, err := os.Stat(target); err != nil {
			sendJSON(w, http.StatusNotFound, map[string]string{"error": "Path not found."})
			return
		}
		real, err := filepath.EvalSymlinks(target)
		if err != nil {
			sendJSON(w, http.StatusNotFound, map[string]string{"error": "Path not found."})
			return
		}
		inRoot := isSubPath(real, s.rootDir)
		inHome := home != "" && isSubPath(real, home)
		if !inRoot && !inHome {
			sendJSON(w, http.StatusForbidden, map[string]string{"error": "Disk Lens path must stay inside --root or user home."})
			return
		}
		entries, err := os.ReadDir(real)
		if err != nil {
			sendJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		items := []diskLensItem{}
		var totalBytes int64
		for _, e := range entries {
			if e.Type()&os.ModeSymlink != 0 {
				continue
			}
			full := filepath.Join(real, e.Name())
			if e.IsDir() {
				b, fCount, trunc := dirStatsBounded(full, 15000, time.Now().Add(1500*time.Millisecond))
				items = append(items, diskLensItem{Name: e.Name(), Path: full, Dir: true, Bytes: b, Files: fCount, Truncated: trunc})
				totalBytes += b
			} else if e.Type().IsRegular() {
				var sz int64
				if info, err := e.Info(); err == nil {
					sz = info.Size()
				}
				items = append(items, diskLensItem{Name: e.Name(), Path: full, Dir: false, Bytes: sz, Files: 1, Truncated: false})
				totalBytes += sz
			}
		}
		sort.Slice(items, func(i, j int) bool { return items[i].Bytes > items[j].Bytes })
		if len(items) > 80 {
			items = items[:80]
		}
		var parent any = nil
		if real != s.rootDir && real != home {
			parent = filepath.Dir(real)
		}
		sendJSON(w, http.StatusOK, map[string]any{
			"path":       real,
			"parent":     parent,
			"totalBytes": totalBytes,
			"items":      items,
		})
		return
	}

	if p == "/sys/http-proxy" && r.Method == http.MethodPost {
		var body struct {
			Method    string            `json:"method"`
			URL       string            `json:"url"`
			Headers   map[string]string `json:"headers"`
			Body      string            `json:"body"`
			TimeoutMs int               `json:"timeoutMs"`
		}
		if err := readJSONBody(r, &body); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid JSON body."})
			return
		}
		uTarget, err := url.Parse(strings.TrimSpace(body.URL))
		if err != nil || (uTarget.Scheme != "http" && uTarget.Scheme != "https") || uTarget.Host == "" {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Only http/https allowed."})
			return
		}
		m := strings.ToUpper(strings.TrimSpace(body.Method))
		if m == "" {
			m = "GET"
		}
		var reqBody io.Reader
		if m != "GET" && m != "HEAD" && body.Body != "" {
			reqBody = strings.NewReader(body.Body)
		}
		tMs := body.TimeoutMs
		if tMs <= 0 {
			tMs = 20000
		}
		if tMs > 60000 {
			tMs = 60000
		}
		reqOut, err := http.NewRequest(m, uTarget.String(), reqBody)
		if err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid URL."})
			return
		}
		for k, v := range body.Headers {
			if k != "" && !strings.EqualFold(k, "host") {
				reqOut.Header.Set(k, v)
			}
		}
		t0 := time.Now()
		client := &http.Client{Timeout: time.Duration(tMs) * time.Millisecond}
		resp, err := client.Do(reqOut)
		if err != nil {
			sendJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
			return
		}
		defer resp.Body.Close()
		raw, err := io.ReadAll(io.LimitReader(resp.Body, sysMaxOut+1))
		if err != nil {
			sendJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
			return
		}
		truncated := len(raw) > sysMaxOut
		if truncated {
			raw = raw[:sysMaxOut]
		}
		respHdrs := map[string]string{}
		for k, vals := range resp.Header {
			respHdrs[strings.ToLower(k)] = strings.Join(vals, ", ")
		}
		statusText := http.StatusText(resp.StatusCode)
		if parts := strings.SplitN(resp.Status, " ", 2); len(parts) == 2 {
			statusText = parts[1]
		}
		sendJSON(w, http.StatusOK, map[string]any{
			"status":     resp.StatusCode,
			"statusText": statusText,
			"headers":    respHdrs,
			"body":       string(raw),
			"size":       len(raw),
			"truncated":  truncated,
			"ms":         time.Since(t0).Milliseconds(),
		})
		return
	}

	if p == "/sys/lan-share" && r.Method == http.MethodGet {
		s.lanMu.Lock()
		ls := s.lan
		s.lanMu.Unlock()
		if ls == nil {
			sendJSON(w, http.StatusOK, map[string]any{"running": false})
			return
		}
		ls.mu.Lock()
		texts := append([]lanTextItem(nil), ls.texts...)
		files := make([]*lanFileItem, 0, len(ls.fileOrder))
		for _, id := range ls.fileOrder {
			if it := ls.files[id]; it != nil {
				files = append(files, it)
			}
		}
		ls.mu.Unlock()
		sendJSON(w, http.StatusOK, map[string]any{
			"running": true,
			"url":     ls.url,
			"pin":     ls.pin,
			"texts":   texts,
			"files":   files,
		})
		return
	}

	if p == "/sys/lan-share/start" && r.Method == http.MethodPost {
		var body struct {
			Lang string `json:"lang"`
		}
		_ = readJSONBody(r, &body)
		s.lanMu.Lock()
		if s.lan != nil {
			ls := s.lan
			s.lanMu.Unlock()
			ls.mu.Lock()
			texts := append([]lanTextItem(nil), ls.texts...)
			ls.mu.Unlock()
			sendJSON(w, http.StatusOK, map[string]any{"running": true, "url": ls.url, "pin": ls.pin, "texts": texts, "files": []any{}})
			return
		}
		ls, err := startLanShare(body.Lang)
		if err != nil {
			s.lanMu.Unlock()
			sendJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		s.lan = ls
		s.lanMu.Unlock()
		sendJSON(w, http.StatusOK, map[string]any{"running": true, "url": ls.url, "pin": ls.pin, "texts": []any{}, "files": []any{}})
		return
	}

	if p == "/sys/lan-share/stop" && r.Method == http.MethodPost {
		s.cleanup()
		sendJSON(w, http.StatusOK, map[string]any{"running": false})
		return
	}

	if p == "/sys/lan-share/text" && r.Method == http.MethodPost {
		s.lanMu.Lock()
		ls := s.lan
		s.lanMu.Unlock()
		if ls == nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "LAN Share is not running."})
			return
		}
		var body struct {
			Text string `json:"text"`
		}
		if err := readJSONBody(r, &body); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid JSON body."})
			return
		}
		ls.mu.Lock()
		if strings.TrimSpace(body.Text) != "" {
			txt := body.Text
			if len(txt) > 50000 {
				txt = txt[:50000]
			}
			ls.texts = append([]lanTextItem{{From: "Desktop", Text: txt, At: time.Now().Format("15:04:05")}}, ls.texts...)
			if len(ls.texts) > 50 {
				ls.texts = ls.texts[:50]
			}
		}
		texts := append([]lanTextItem(nil), ls.texts...)
		ls.mu.Unlock()
		sendJSON(w, http.StatusOK, map[string]any{"ok": true, "texts": texts})
		return
	}

	if p == "/sys/lan-share/file" && r.Method == http.MethodPost {
		s.lanMu.Lock()
		ls := s.lan
		s.lanMu.Unlock()
		if ls == nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "LAN Share is not running."})
			return
		}
		var body struct {
			Name    string `json:"name"`
			Content string `json:"content"`
		}
		if err := readJSONBody(r, &body); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid JSON body."})
			return
		}
		data, err := base64.StdEncoding.DecodeString(body.Content)
		if err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid base64 content."})
			return
		}
		if len(data) > 50*1024*1024 {
			sendJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "File exceeds 50 MB limit."})
			return
		}
		var rb [12]byte
		_, _ = rand.Read(rb[:])
		fid := hex.EncodeToString(rb[:])
		safeName := sanitizeUploadName(body.Name)
		fp := filepath.Join(ls.tmpDir, fid)
		if err := os.WriteFile(fp, data, 0o600); err != nil {
			sendJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		ls.mu.Lock()
		ls.files[fid] = &lanFileItem{ID: fid, Name: safeName, Size: int64(len(data)), Path: fp, At: time.Now().Format("15:04:05")}
		ls.fileOrder = append(ls.fileOrder, fid)
		ls.mu.Unlock()
		sendJSON(w, http.StatusOK, map[string]any{"ok": true, "id": fid})
		return
	}

	if strings.HasPrefix(p, "/sys/lan-share/download/") && r.Method == http.MethodGet {
		s.lanMu.Lock()
		ls := s.lan
		s.lanMu.Unlock()
		if ls == nil {
			sendJSON(w, http.StatusNotFound, map[string]string{"error": "Not running."})
			return
		}
		fid := strings.TrimPrefix(p, "/sys/lan-share/download/")
		ls.mu.Lock()
		item := ls.files[fid]
		ls.mu.Unlock()
		if item == nil {
			sendJSON(w, http.StatusNotFound, map[string]string{"error": "File not found."})
			return
		}
		data, err := os.ReadFile(item.Path)
		if err != nil {
			sendJSON(w, http.StatusNotFound, map[string]string{"error": "File not found."})
			return
		}
		w.Header().Set("content-type", "application/octet-stream")
		w.Header().Set("content-length", strconv.Itoa(len(data)))
		_, _ = w.Write(data)
		return
	}

	if p == "/sys/caches" && r.Method == http.MethodGet {
		targets := sysCacheTargets()
		for i := range targets {
			if st, err := os.Stat(targets[i].Path); err == nil && st.IsDir() {
				targets[i].Exists = true
				targets[i].Bytes, targets[i].Files, targets[i].Truncated = dirStatsBounded(targets[i].Path, 20000, time.Now().Add(1200*time.Millisecond))
			}
		}
		sendJSON(w, http.StatusOK, map[string]any{"caches": targets})
		return
	}

	if p == "/sys/caches/clean" && r.Method == http.MethodPost {
		var body struct {
			IDs []string `json:"ids"`
		}
		if err := readJSONBody(r, &body); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid JSON body."})
			return
		}
		byID := map[string]cacheTarget{}
		for _, t := range sysCacheTargets() {
			byID[t.ID] = t
		}
		cleaned := []string{}
		for _, id := range body.IDs {
			t, ok := byID[id]
			if !ok {
				continue
			}
			entries, err := os.ReadDir(t.Path)
			if err != nil {
				continue
			}
			for _, e := range entries {
				_ = os.RemoveAll(filepath.Join(t.Path, e.Name()))
			}
			cleaned = append(cleaned, t.ID)
		}
		sendJSON(w, http.StatusOK, map[string]any{"ok": true, "cleaned": cleaned})
		return
	}

	if p == "/sys/hosts" && r.Method == http.MethodGet {
		hp := "/etc/hosts"
		if runtime.GOOS == "windows" {
			hp = `C:\Windows\System32\drivers\etc\hosts`
		}
		content := ""
		if b, err := os.ReadFile(hp); err == nil {
			content = string(b)
		}
		writable := false
		if f, err := os.OpenFile(hp, os.O_WRONLY|os.O_APPEND, 0); err == nil {
			writable = true
			_ = f.Close()
		}
		sendJSON(w, http.StatusOK, map[string]any{"path": hp, "content": content, "writable": writable})
		return
	}

	if p == "/sys/hosts/apply" && r.Method == http.MethodPost {
		hp := "/etc/hosts"
		if runtime.GOOS == "windows" {
			hp = `C:\Windows\System32\drivers\etc\hosts`
		}
		var body struct {
			Content string `json:"content"`
		}
		if err := readJSONBody(r, &body); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid JSON body."})
			return
		}
		f, err := os.OpenFile(hp, os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			sendJSON(w, http.StatusForbidden, map[string]any{
				"error":    "Hosts file is not writable without elevated privileges.",
				"writable": false,
				"hint":     "sudo tee " + hp,
			})
			return
		}
		_, wErr := f.WriteString(body.Content)
		_ = f.Close()
		if wErr != nil {
			sendJSON(w, http.StatusInternalServerError, map[string]string{"error": wErr.Error()})
			return
		}
		sendJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}

	if p == "/sys/updates" && r.Method == http.MethodGet {
		type brewOut struct {
			Name    string `json:"name"`
			Current string `json:"current"`
			Latest  string `json:"latest"`
		}
		type npmOut struct {
			Name    string `json:"name"`
			Current string `json:"current"`
			Latest  string `json:"latest"`
		}
		brewFormulae := []brewOut{}
		brewCasks := []brewOut{}
		brewAvail := false
		if br := runCmdTimeout(45*time.Second, "brew", "outdated", "--json=v2"); br.Code == 0 {
			brewAvail = true
			var parsed struct {
				Formulae []struct {
					Name              string   `json:"name"`
					InstalledVersions []string `json:"installed_versions"`
					CurrentVersion    string   `json:"current_version"`
				} `json:"formulae"`
				Casks []struct {
					Name              string `json:"name"`
					InstalledVersions any    `json:"installed_versions"`
					CurrentVersion    string `json:"current_version"`
				} `json:"casks"`
			}
			if json.Unmarshal([]byte(br.Stdout), &parsed) == nil {
				for _, x := range parsed.Formulae {
					brewFormulae = append(brewFormulae, brewOut{
						Name: x.Name, Current: strings.Join(x.InstalledVersions, ", "), Latest: x.CurrentVersion,
					})
				}
				for _, x := range parsed.Casks {
					cur := fmt.Sprintf("%v", x.InstalledVersions)
					if arr, ok := x.InstalledVersions.([]any); ok {
						parts := make([]string, 0, len(arr))
						for _, v := range arr {
							parts = append(parts, fmt.Sprintf("%v", v))
						}
						cur = strings.Join(parts, ", ")
					}
					brewCasks = append(brewCasks, brewOut{Name: x.Name, Current: cur, Latest: x.CurrentVersion})
				}
			}
		}
		npmPkgs := []npmOut{}
		npmAvail := false
		if nr := runCmdTimeout(30*time.Second, "npm", "outdated", "-g", "--json"); nr.Stdout != "" {
			npmAvail = true
			var parsed map[string]struct {
				Current string `json:"current"`
				Latest  string `json:"latest"`
			}
			if json.Unmarshal([]byte(nr.Stdout), &parsed) == nil {
				for name, info := range parsed {
					cur := info.Current
					if cur == "" {
						cur = "?"
					}
					lat := info.Latest
					if lat == "" {
						lat = "?"
					}
					npmPkgs = append(npmPkgs, npmOut{Name: name, Current: cur, Latest: lat})
				}
				sort.Slice(npmPkgs, func(i, j int) bool { return npmPkgs[i].Name < npmPkgs[j].Name })
			}
		}
		sendJSON(w, http.StatusOK, map[string]any{
			"brew": map[string]any{"available": brewAvail, "formulae": brewFormulae, "casks": brewCasks},
			"npm":  map[string]any{"available": npmAvail, "packages": npmPkgs},
		})
		return
	}

	if p == "/sys/updates/upgrade" && r.Method == http.MethodPost {
		var body struct {
			Kind string `json:"kind"`
			Name string `json:"name"`
		}
		if err := readJSONBody(r, &body); err != nil {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid JSON body."})
			return
		}
		if body.Name == "" || !pkgNameRe.MatchString(body.Name) {
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid package name."})
			return
		}
		switch body.Kind {
		case "brew":
			sendJSON(w, http.StatusOK, runCmdTimeout(120*time.Second, "brew", "upgrade", body.Name))
		case "npm":
			sendJSON(w, http.StatusOK, runCmdTimeout(120*time.Second, "npm", "install", "-g", body.Name+"@latest"))
		default:
			sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Unknown package kind."})
		}
		return
	}

	sendJSON(w, http.StatusNotFound, map[string]string{"error": "Unknown /sys endpoint."})
}
