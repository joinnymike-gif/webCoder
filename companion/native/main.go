package main

import (
	"bufio"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf8"
)

type sshHostEntry struct {
	Alias        string `json:"alias"`
	HostName     string `json:"hostName"`
	User         string `json:"user"`
	Port         int    `json:"port"`
	IdentityFile string `json:"identityFile"`
}

type sshSession interface {
	WriteInput(string)
	Resize(cols, rows int)
	Close()
}

var (
	hostRe = regexp.MustCompile(`^[a-zA-Z0-9._:\-]+$`)
	userRe = regexp.MustCompile(`^[a-zA-Z0-9._\-]+$`)
	toolRe = regexp.MustCompile(`^[a-z0-9-]+$`)
)

func randomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func tokenOK(given, expected string) bool {
	if given == "" || len(given) != len(expected) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(given), []byte(expected)) == 1
}

func originOK(origin string, extra []string) bool {
	if origin == "" {
		return true
	}
	clean := strings.TrimRight(origin, "/")
	u, err := url.Parse(clean)
	if err != nil {
		return false
	}
	h := strings.ToLower(u.Hostname())
	for _, ex := range extra {
		exTrim := strings.TrimRight(strings.TrimSpace(ex), "/")
		if exTrim == "" {
			continue
		}
		if exTrim == clean {
			return true
		}
		exU, exErr := url.Parse(strings.Replace(exTrim, "://*.", "://", 1))
		if exErr != nil {
			continue
		}
		exHost := strings.ToLower(exU.Hostname())
		if u.Scheme == exU.Scheme && u.Port() == exU.Port() && (h == exHost || strings.HasSuffix(h, "."+exHost)) {
			return true
		}
	}
	if (h == "127.0.0.1" || h == "localhost" || strings.HasSuffix(h, ".localhost") || h == "::1") && (u.Scheme == "http" || u.Scheme == "https") {
		return true
	}
	// Allow HTTPS WebIDE origins when --origins is not passed (e.g. double-clicking the .exe);
	// all non-health endpoints still require the 192-bit pairing token, while non-loopback http:// stays blocked.
	if len(extra) == 0 && u.Scheme == "https" {
		return true
	}
	return false
}

func sendJSON(w http.ResponseWriter, code int, v any) {
	b, _ := json.Marshal(v)
	w.Header().Set("content-type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_, _ = w.Write(b)
}

func parseSSHConfig() []sshHostEntry {
	home, err := os.UserHomeDir()
	if err != nil {
		return []sshHostEntry{}
	}
	raw, err := os.ReadFile(filepath.Join(home, ".ssh", "config"))
	if err != nil {
		return []sshHostEntry{}
	}
	hosts := []sshHostEntry{}
	type blk struct {
		aliases  []string
		hostName string
		user     string
		port     int
		idFile   string
	}
	var cur *blk
	flush := func() {
		if cur == nil {
			return
		}
		for _, a := range cur.aliases {
			if a == "" || strings.ContainsAny(a, "*?!") {
				continue
			}
			hn := cur.hostName
			if hn == "" {
				hn = a
			}
			p := cur.port
			if p == 0 {
				p = 22
			}
			hosts = append(hosts, sshHostEntry{
				Alias:        a,
				HostName:     hn,
				User:         cur.user,
				Port:         p,
				IdentityFile: cur.idFile,
			})
		}
		cur = nil
	}
	for _, line := range strings.Split(strings.ReplaceAll(string(raw), "\r\n", "\n"), "\n") {
		if idx := strings.IndexByte(line, '#'); idx >= 0 {
			line = line[:idx]
		}
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		k := strings.ToLower(fields[0])
		v := strings.TrimSpace(line[len(fields[0]):])
		if k == "host" {
			flush()
			cur = &blk{aliases: fields[1:], port: 22}
		} else if cur != nil {
			switch k {
			case "hostname":
				cur.hostName = v
			case "user":
				cur.user = v
			case "port":
				if p, err := strconv.Atoi(v); err == nil && p >= 1 && p <= 65535 {
					cur.port = p
				}
			case "identityfile":
				if cur.idFile == "" {
					cur.idFile = strings.Trim(v, `"'`)
				}
			}
		}
	}
	flush()
	return hosts
}

func listSSHKeys() []string {
	home, err := os.UserHomeDir()
	if err != nil {
		return []string{}
	}
	sshDir := filepath.Join(home, ".ssh")
	entries, err := os.ReadDir(sshDir)
	if err != nil {
		return []string{}
	}
	names := make(map[string]bool, len(entries))
	for _, e := range entries {
		names[e.Name()] = true
	}
	skip := map[string]bool{
		"config": true, "known_hosts": true, "known_hosts.old": true,
		"authorized_keys": true, "authorized_keys2": true, "environment": true,
	}
	out := []string{}
	for _, e := range entries {
		n := e.Name()
		if e.IsDir() || skip[n] || strings.HasPrefix(n, ".") || strings.HasSuffix(n, ".pub") {
			continue
		}
		low := strings.ToLower(n)
		if names[n+".pub"] || strings.HasPrefix(low, "id_") || strings.HasSuffix(low, ".pem") || strings.HasSuffix(low, ".key") {
			out = append(out, "~/.ssh/"+n)
		}
	}
	sort.Strings(out)
	return out
}

func expandHome(p string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return ""
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return p
	}
	if p == "~" {
		return home
	}
	if strings.HasPrefix(p, "~/") || strings.HasPrefix(p, `~\`) {
		return filepath.Join(home, p[2:])
	}
	return p
}

func splitValidUTF8(data []byte) (string, []byte) {
	if len(data) == 0 {
		return "", nil
	}
	cut := len(data)
	start := cut - 3
	if start < 0 {
		start = 0
	}
	for i := cut - 1; i >= start; i-- {
		if (data[i] & 0xc0) != 0x80 {
			if !utf8.FullRune(data[i:]) {
				cut = i
			}
			break
		}
	}
	if cut == len(data) {
		return string(data), nil
	}
	rem := make([]byte, len(data)-cut)
	copy(rem, data[cut:])
	return string(data[:cut]), rem
}

type wsConn struct {
	c      net.Conn
	br     *bufio.Reader
	mu     sync.Mutex
	closed bool
}

func upgradeWS(w http.ResponseWriter, r *http.Request) (*wsConn, error) {
	key := r.Header.Get("Sec-WebSocket-Key")
	if key == "" {
		return nil, fmt.Errorf("missing Sec-WebSocket-Key")
	}
	hj, ok := w.(http.Hijacker)
	if !ok {
		return nil, fmt.Errorf("hijack unsupported")
	}
	conn, rw, err := hj.Hijack()
	if err != nil {
		return nil, err
	}
	_ = conn.SetDeadline(time.Time{})
	if tc, ok := conn.(*net.TCPConn); ok {
		_ = tc.SetNoDelay(true)
		_ = tc.SetKeepAlive(true)
		_ = tc.SetKeepAlivePeriod(15 * time.Second)
	}
	h := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	accept := base64.StdEncoding.EncodeToString(h[:])
	resp := "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n"
	if _, err := conn.Write([]byte(resp)); err != nil {
		_ = conn.Close()
		return nil, err
	}
	return &wsConn{c: conn, br: rw.Reader}, nil
}

func (ws *wsConn) sendFrame(opcode byte, payload []byte) error {
	ws.mu.Lock()
	defer ws.mu.Unlock()
	if ws.closed {
		return io.ErrClosedPipe
	}
	l := len(payload)
	hLen := 2
	if l >= 65536 {
		hLen = 10
	} else if l >= 126 {
		hLen = 4
	}
	frame := make([]byte, hLen+l)
	frame[0] = 0x80 | opcode
	if l < 126 {
		frame[1] = byte(l)
	} else if l < 65536 {
		frame[1] = 126
		binary.BigEndian.PutUint16(frame[2:], uint16(l))
	} else {
		frame[1] = 127
		binary.BigEndian.PutUint64(frame[2:], uint64(l))
	}
	if l > 0 {
		copy(frame[hLen:], payload)
	}
	_ = ws.c.SetWriteDeadline(time.Now().Add(60 * time.Second))
	_, err := ws.c.Write(frame)
	_ = ws.c.SetWriteDeadline(time.Time{})
	return err
}

func (ws *wsConn) sendJSON(v any) {
	b, _ := json.Marshal(v)
	_ = ws.sendFrame(1, b)
}

func (ws *wsConn) close() {
	_ = ws.sendFrame(8, nil)
	ws.mu.Lock()
	ws.closed = true
	ws.mu.Unlock()
	_ = ws.c.Close()
}

func (ws *wsConn) readMessage() (string, error) {
	var frag []byte
	for {
		b0, err := ws.br.ReadByte()
		if err != nil {
			return "", err
		}
		b1, err := ws.br.ReadByte()
		if err != nil {
			return "", err
		}
		fin := (b0 & 0x80) != 0
		op := b0 & 0x0f
		masked := (b1 & 0x80) != 0
		l := uint64(b1 & 0x7f)
		if l == 126 {
			var ext [2]byte
			if _, err := io.ReadFull(ws.br, ext[:]); err != nil {
				return "", err
			}
			l = uint64(binary.BigEndian.Uint16(ext[:]))
		} else if l == 127 {
			var ext [8]byte
			if _, err := io.ReadFull(ws.br, ext[:]); err != nil {
				return "", err
			}
			l = binary.BigEndian.Uint64(ext[:])
		}
		if l > 16*1024*1024 {
			return "", fmt.Errorf("frame too large")
		}
		var mask [4]byte
		if masked {
			if _, err := io.ReadFull(ws.br, mask[:]); err != nil {
				return "", err
			}
		}
		payload := make([]byte, int(l))
		if l > 0 {
			if _, err := io.ReadFull(ws.br, payload); err != nil {
				return "", err
			}
			if masked {
				for i := range payload {
					payload[i] ^= mask[i%4]
				}
			}
		}
		switch op {
		case 8:
			return "", io.EOF
		case 9:
			_ = ws.sendFrame(10, payload)
			continue
		case 10:
			continue
		}
		if !fin {
			frag = append(frag, payload...)
			continue
		}
		if len(frag) > 0 {
			frag = append(frag, payload...)
			payload = frag
			frag = nil
		}
		return string(payload), nil
	}
}

type wsMsg struct {
	T            string `json:"t"`
	Host         string `json:"host"`
	User         string `json:"user"`
	Port         int    `json:"port"`
	IdentityPath string `json:"identityPath"`
	PrivateKey   string `json:"privateKey"`
	Cols         int    `json:"cols"`
	Rows         int    `json:"rows"`
	D            string `json:"d"`
	C            int    `json:"c"`
	R            int    `json:"r"`
	TS           int64  `json:"ts"`
}

func handleSSHSocket(ws *wsConn) {
	var sess sshSession
	var tmpKey string
	var keyMu sync.Mutex
	var once sync.Once
	rmKey := func() {
		keyMu.Lock()
		defer keyMu.Unlock()
		if tmpKey != "" {
			_ = os.Remove(tmpKey)
			tmpKey = ""
		}
	}
	cleanup := func() {
		once.Do(func() {
			if sess != nil {
				sess.Close()
			}
			rmKey()
		})
	}
	defer cleanup()

	pingDone := make(chan struct{})
	defer close(pingDone)
	go func() {
		tk := time.NewTicker(20 * time.Second)
		defer tk.Stop()
		for {
			select {
			case <-pingDone:
				return
			case <-tk.C:
				if err := ws.sendFrame(9, nil); err != nil {
					ws.close()
					return
				}
			}
		}
	}()

	for {
		raw, err := ws.readMessage()
		if err != nil {
			return
		}
		var m wsMsg
		if err := json.Unmarshal([]byte(raw), &m); err != nil {
			continue
		}
		if m.T == "ping" {
			ts := m.TS
			if ts == 0 {
				ts = time.Now().UnixMilli()
			}
			ws.sendJSON(map[string]any{"t": "pong", "ts": ts})
			continue
		}
		if sess == nil {
			if m.T != "connect" {
				continue
			}
			host := strings.TrimSpace(m.Host)
			user := strings.TrimSpace(m.User)
			port := m.Port
			if port == 0 {
				port = 22
			}
			cols := m.Cols
			if cols < 20 || cols > 400 {
				cols = 80
			}
			rows := m.Rows
			if rows < 10 || rows > 200 {
				rows = 24
			}
			if host == "" || strings.HasPrefix(host, "-") || !hostRe.MatchString(host) {
				ws.sendJSON(map[string]any{"t": "o", "d": "\r\n\x1b[31mInvalid SSH host.\x1b[0m\r\n"})
				ws.sendJSON(map[string]any{"t": "x", "code": 1})
				return
			}
			if user != "" && (strings.HasPrefix(user, "-") || !userRe.MatchString(user)) {
				ws.sendJSON(map[string]any{"t": "o", "d": "\r\n\x1b[31mInvalid SSH username.\x1b[0m\r\n"})
				ws.sendJSON(map[string]any{"t": "x", "code": 1})
				return
			}
			if port < 1 || port > 65535 {
				ws.sendJSON(map[string]any{"t": "o", "d": "\r\n\x1b[31mInvalid SSH port.\x1b[0m\r\n"})
				ws.sendJSON(map[string]any{"t": "x", "code": 1})
				return
			}

			sshArgs := []string{
				"-tt",
				"-o", "ServerAliveInterval=15",
				"-o", "ServerAliveCountMax=20",
				"-o", "TCPKeepAlive=yes",
				"-o", "ConnectTimeout=15",
				"-p", strconv.Itoa(port),
			}
			if strings.TrimSpace(m.PrivateKey) != "" {
				f, err := os.CreateTemp("", "webide-ssh-*.key")
				if err != nil {
					ws.sendJSON(map[string]any{"t": "o", "d": "\r\n\x1b[31mTemp key error.\x1b[0m\r\n"})
					ws.sendJSON(map[string]any{"t": "x", "code": 1})
					return
				}
				_ = f.Chmod(0o600)
				k := m.PrivateKey
				if !strings.HasSuffix(k, "\n") {
					k += "\n"
				}
				_, _ = f.WriteString(k)
				_ = f.Close()
				keyMu.Lock()
				tmpKey = f.Name()
				keyMu.Unlock()
				sshArgs = append(sshArgs, "-i", tmpKey, "-o", "IdentitiesOnly=yes")
				time.AfterFunc(60*time.Second, rmKey)
			} else if strings.TrimSpace(m.IdentityPath) != "" {
				exp := expandHome(m.IdentityPath)
				if exp == "" || strings.HasPrefix(exp, "-") || strings.ContainsAny(exp, "\x00\r\n") {
					ws.sendJSON(map[string]any{"t": "o", "d": "\r\n\x1b[31mInvalid identity path.\x1b[0m\r\n"})
					ws.sendJSON(map[string]any{"t": "x", "code": 1})
					return
				}
				sshArgs = append(sshArgs, "-i", exp, "-o", "IdentitiesOnly=yes")
			}
			target := host
			if user != "" {
				target = user + "@" + host
			}
			sshArgs = append(sshArgs, target)

			s, err := startSSHSession(sshArgs, cols, rows,
				func(out string) { ws.sendJSON(map[string]any{"t": "o", "d": out}) },
				func(code int) {
					rmKey()
					ws.sendJSON(map[string]any{"t": "x", "code": code})
					ws.close()
				},
			)
			if err != nil {
				ws.sendJSON(map[string]any{"t": "o", "d": "\r\n\x1b[31mFailed to launch ssh: " + err.Error() + "\x1b[0m\r\n"})
				ws.sendJSON(map[string]any{"t": "x", "code": 1})
				return
			}
			sess = s
			continue
		}

		switch m.T {
		case "i":
			sess.WriteInput(m.D)
		case "r":
			c, r := m.C, m.R
			if c < 20 || c > 400 {
				c = 80
			}
			if r < 10 || r > 200 {
				r = 24
			}
			sess.Resize(c, r)
		}
	}
}

func openBrowserURL(u string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", u)
	case "windows":
		cmd = exec.Command("cmd", "/c", "start", "", u)
	default:
		cmd = exec.Command("xdg-open", u)
	}
	_ = cmd.Start()
}

func newHandler(token string, extraOrigins []string) http.Handler {
	h, _ := newHandlerWithOpts(token, extraOrigins, false, "")
	return h
}

func newHandlerWithOpts(token string, extraOrigins []string, enableSysTools bool, rootDir string) (http.Handler, *sysState) {
	sys := newSysState(rootDir)
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if !originOK(origin, extraOrigins) {
			sendJSON(w, http.StatusForbidden, map[string]string{"error": "Origin not allowed."})
			return
		}
		if origin != "" {
			w.Header().Set("access-control-allow-origin", origin)
			w.Header().Set("access-control-allow-headers", "authorization, content-type")
			w.Header().Set("access-control-allow-methods", "GET, POST, OPTIONS")
			w.Header().Set("access-control-allow-private-network", "true")
			w.Header().Set("vary", "Origin")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		if r.URL.Path == "/health" {
			sendJSON(w, http.StatusOK, map[string]any{
				"ok":       true,
				"name":     "webide-companion",
				"version":  1,
				"ssh":      true,
				"sysTools": enableSysTools,
				"native":   true,
			})
			return
		}

		if r.URL.Path == "/sys/ssh" {
			if !tokenOK(r.URL.Query().Get("token"), token) {
				sendJSON(w, http.StatusUnauthorized, map[string]string{"error": "Pairing token required."})
				return
			}
			ws, err := upgradeWS(w, r)
			if err != nil {
				return
			}
			handleSSHSocket(ws)
			return
		}

		auth := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		auth = strings.TrimPrefix(auth, "bearer ")
		if !tokenOK(auth, token) {
			sendJSON(w, http.StatusUnauthorized, map[string]string{"error": "Pairing token required."})
			return
		}

		switch r.URL.Path {
		case "/info":
			sendJSON(w, http.StatusOK, map[string]any{
				"ok":       true,
				"name":     "webide-companion",
				"version":  1,
				"ssh":      true,
				"sysTools": enableSysTools,
				"native":   true,
				"platform": runtime.GOOS,
				"arch":     runtime.GOARCH,
				"root":     sys.rootDir,
			})
		case "/sys/ssh/config":
			sendJSON(w, http.StatusOK, map[string]any{"hosts": parseSSHConfig()})
		case "/sys/ssh/keys":
			sendJSON(w, http.StatusOK, map[string]any{"keys": listSSHKeys()})
		default:
			if strings.HasPrefix(r.URL.Path, "/sys/") {
				if !enableSysTools {
					sendJSON(w, http.StatusForbidden, map[string]string{"error": "System tools disabled. Restart companion with --enable-sys-tools."})
					return
				}
				sys.handleSysRoute(w, r)
				return
			}
			sendJSON(w, http.StatusNotFound, map[string]string{"error": "Endpoint not supported in native bridge."})
		}
	})
	return mux, sys
}

func companionPIDPath() string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return ""
	}
	return filepath.Join(home, ".webcoder", "companion.pid")
}

func writeCompanionPID() {
	p := companionPIDPath()
	if p == "" {
		return
	}
	_ = os.MkdirAll(filepath.Dir(p), 0o755)
	_ = os.WriteFile(p, []byte(strconv.Itoa(os.Getpid())), 0o644)
}

func removeCompanionPID() {
	p := companionPIDPath()
	if p == "" {
		return
	}
	if b, err := os.ReadFile(p); err == nil && strings.TrimSpace(string(b)) == strconv.Itoa(os.Getpid()) {
		_ = os.Remove(p)
	}
}

func main() {
	port := flag.Int("port", 47399, "loopback listen port")
	tokenFlag := flag.String("token", "", "pairing token (random if empty)")
	originsFlag := flag.String("origins", "", "comma-separated allowed origins")
	webideFlag := flag.String("webide", "", "WebIDE URL to print/open auto-pair link")
	openFlag := flag.Bool("open", false, "open browser to auto-pair URL")
	enableSysFlag := flag.Bool("enable-sys-tools", false, "enable all 9 local system tools alongside SSH")
	rootFlag := flag.String("root", "", "root directory for Disk Lens (default current working dir)")
	toolFlag := flag.String("tool", "ssh", "tool ID to open on auto-pair")
	tlsCertFlag := flag.String("tls-cert", "", "optional TLS certificate PEM path for local HTTPS")
	tlsKeyFlag := flag.String("tls-key", "", "optional TLS private key PEM path for local HTTPS")
	_ = flag.Bool("enable-ssh", true, "enable Web SSH (always enabled in native bridge)")
	flag.Parse()

	explicitPort := false
	flag.Visit(func(f *flag.Flag) {
		if f.Name == "port" {
			explicitPort = true
		}
	})

	token := *tokenFlag
	if token == "" {
		token = randomHex(24)
	}
	pairTool := strings.ToLower(strings.TrimSpace(*toolFlag))
	if !toolRe.MatchString(pairTool) {
		pairTool = "ssh"
	}
	var extraOrigins []string
	for _, s := range strings.Split(*originsFlag, ",") {
		if s = strings.TrimRight(strings.TrimSpace(s), "/"); s != "" {
			extraOrigins = append(extraOrigins, s)
		}
	}

	var ln net.Listener
	var err error
	boundPort := *port
	maxTry := boundPort
	if !explicitPort {
		maxTry = boundPort + 20
	}
	for p := boundPort; p <= maxTry; p++ {
		addr := fmt.Sprintf("127.0.0.1:%d", p)
		ln, err = net.Listen("tcp", addr)
		if err == nil {
			boundPort = p
			break
		}
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to listen on 127.0.0.1:%d: %v\n", *port, err)
		os.Exit(1)
	}

	useTLS := *tlsCertFlag != "" && *tlsKeyFlag != ""
	scheme := "http"
	if useTLS {
		scheme = "https"
	}
	baseURL := fmt.Sprintf("%s://127.0.0.1:%d", scheme, boundPort)

	writeCompanionPID()
	defer removeCompanionPID()

	handler, sys := newHandlerWithOpts(token, extraOrigins, *enableSysFlag, *rootFlag)
	srv := &http.Server{Handler: handler}

	fmt.Printf("WebIDE native companion listening on %s\n", baseURL)
	fmt.Printf("Pairing token: %s\n", token)
	if *enableSysFlag {
		fmt.Println("System tools : ENABLED (--enable-sys-tools)")
	}
	if *webideFlag != "" {
		pairURL := strings.TrimRight(*webideFlag, "/") + "/#comp=" + url.QueryEscape(baseURL) + "~" + token + "~" + url.QueryEscape(pairTool)
		fmt.Printf("Auto-pair URL: %s\n", pairURL)
		if *openFlag {
			openBrowserURL(pairURL)
		}
	}
	fmt.Println("Stop with Ctrl+C. Loopback only (127.0.0.1).")

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-sigCh
		removeCompanionPID()
		sys.cleanup()
		_ = srv.Close()
		os.Exit(0)
	}()

	var serveErr error
	if useTLS {
		serveErr = srv.ServeTLS(ln, *tlsCertFlag, *tlsKeyFlag)
	} else {
		serveErr = srv.Serve(ln)
	}
	if serveErr != nil && serveErr != http.ErrServerClosed {
		fmt.Fprintf(os.Stderr, "Server error: %v\n", serveErr)
		os.Exit(1)
	}
}
