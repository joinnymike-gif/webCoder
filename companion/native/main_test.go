package main

import (
	"bufio"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTokenAndOriginGuards(t *testing.T) {
	if !tokenOK("abc123", "abc123") {
		t.Fatal("expected matching token to pass")
	}
	if tokenOK("", "abc123") || tokenOK("abc124", "abc123") || tokenOK("abc", "abc123") {
		t.Fatal("expected mismatched or empty token to fail")
	}
	if !originOK("", nil) || !originOK("http://127.0.0.1:47321", nil) || !originOK("https://localhost:8443", nil) {
		t.Fatal("expected loopback origins to pass")
	}
	if originOK("http://evil.example.com", nil) {
		t.Fatal("expected plain http non-loopback origin to fail")
	}
	if !originOK("https://ide.example.com", nil) {
		t.Fatal("expected https origin to pass when extraOrigins is empty")
	}
	if originOK("https://evil.example.com", []string{"https://ide.example.com"}) {
		t.Fatal("expected untrusted origin to fail when extraOrigins is set")
	}
	if !originOK("https://ide.example.com/", []string{"https://ide.example.com"}) {
		t.Fatal("expected allowlisted extra origin (even with trailing slash) to pass")
	}
}

func TestExpandHomeAndSSHConfig(t *testing.T) {
	home, err := os.UserHomeDir()
	if err != nil {
		t.Skip("no user home dir")
	}
	if got := expandHome("~/.ssh/id_ed25519"); got != filepath.Join(home, ".ssh", "id_ed25519") {
		t.Fatalf("unexpected expandHome: %s", got)
	}
	if got := expandHome("/tmp/custom.key"); got != "/tmp/custom.key" {
		t.Fatalf("unexpected expandHome absolute: %s", got)
	}

	tmpHome := t.TempDir()
	t.Setenv("HOME", tmpHome)
	sshDir := filepath.Join(tmpHome, ".ssh")
	if err := os.MkdirAll(sshDir, 0o700); err != nil {
		t.Fatal(err)
	}
	cfg := `
Host *
  ServerAliveInterval 60

Host prod hk-box
  HostName 203.0.113.10
  User deploy
  Port 2222
  IdentityFile ~/.ssh/id_ed25519
`
	if err := os.WriteFile(filepath.Join(sshDir, "config"), []byte(cfg), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(sshDir, "id_ed25519"), []byte("priv"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(sshDir, "id_ed25519.pub"), []byte("pub"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(sshDir, "known_hosts"), []byte("kh"), 0o644); err != nil {
		t.Fatal(err)
	}

	hosts := parseSSHConfig()
	if len(hosts) != 2 || hosts[0].HostName != "203.0.113.10" || hosts[0].Port != 2222 || hosts[0].User != "deploy" {
		t.Fatalf("unexpected parsed ssh config: %+v", hosts)
	}
	keys := listSSHKeys()
	if len(keys) != 1 || keys[0] != "~/.ssh/id_ed25519" {
		t.Fatalf("unexpected ssh keys: %+v", keys)
	}
}

func TestHTTPEndpointsAndAuth(t *testing.T) {
	srv := httptest.NewServer(newHandler("test-tok", []string{"https://webcoder.example"}))
	defer srv.Close()

	// Health
	r, err := http.Get(srv.URL + "/health")
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		t.Fatalf("expected 200 on /health, got %d", r.StatusCode)
	}
	var h map[string]any
	if err := json.NewDecoder(r.Body).Decode(&h); err != nil {
		t.Fatal(err)
	}
	if h["ok"] != true || h["ssh"] != true || h["native"] != true {
		t.Fatalf("unexpected /health payload: %+v", h)
	}

	// Unauthorized without token
	r2, err := http.Get(srv.URL + "/sys/ssh/keys")
	if err != nil {
		t.Fatal(err)
	}
	r2.Body.Close()
	if r2.StatusCode != 401 {
		t.Fatalf("expected 401 without token, got %d", r2.StatusCode)
	}

	// Untrusted Origin blocked
	reqEvil, _ := http.NewRequest("GET", srv.URL+"/health", nil)
	reqEvil.Header.Set("Origin", "https://evil.example.com")
	rEvil, err := http.DefaultClient.Do(reqEvil)
	if err != nil {
		t.Fatal(err)
	}
	rEvil.Body.Close()
	if rEvil.StatusCode != 403 {
		t.Fatalf("expected 403 for untrusted origin, got %d", rEvil.StatusCode)
	}

	// Private Network Access preflight
	reqPre, _ := http.NewRequest("OPTIONS", srv.URL+"/health", nil)
	reqPre.Header.Set("Origin", "https://webcoder.example")
	reqPre.Header.Set("Access-Control-Request-Private-Network", "true")
	rPre, err := http.DefaultClient.Do(reqPre)
	if err != nil {
		t.Fatal(err)
	}
	rPre.Body.Close()
	if rPre.StatusCode != http.StatusNoContent {
		t.Fatalf("expected 204 on PNA preflight, got %d", rPre.StatusCode)
	}
	if rPre.Header.Get("Access-Control-Allow-Private-Network") != "true" {
		t.Fatalf("expected Access-Control-Allow-Private-Network: true, got %q", rPre.Header.Get("Access-Control-Allow-Private-Network"))
	}

	// Authorized with allowlisted Origin
	reqOk, _ := http.NewRequest("GET", srv.URL+"/sys/ssh/keys", nil)
	reqOk.Header.Set("Authorization", "Bearer test-tok")
	reqOk.Header.Set("Origin", "https://webcoder.example")
	rOk, err := http.DefaultClient.Do(reqOk)
	if err != nil {
		t.Fatal(err)
	}
	rOk.Body.Close()
	if rOk.StatusCode != 200 {
		t.Fatalf("expected 200 with valid token, got %d", rOk.StatusCode)
	}
}

func dialTestWS(t *testing.T, addr, path string) (net.Conn, *bufio.Reader) {
	t.Helper()
	conn, err := net.DialTimeout("tcp", addr, 3*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	key := base64.StdEncoding.EncodeToString([]byte("0123456789abcdef"))
	req := "GET " + path + " HTTP/1.1\r\nHost: " + addr + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n"
	if _, err := conn.Write([]byte(req)); err != nil {
		conn.Close()
		t.Fatal(err)
	}
	br := bufio.NewReader(conn)
	statusLine, err := br.ReadString('\n')
	if err != nil {
		conn.Close()
		t.Fatal(err)
	}
	if !strings.Contains(statusLine, "101") {
		conn.Close()
		t.Fatalf("expected 101 Switching Protocols, got %q", statusLine)
	}
	for {
		line, err := br.ReadString('\n')
		if err != nil {
			conn.Close()
			t.Fatal(err)
		}
		if line == "\r\n" {
			break
		}
	}
	return conn, br
}

func writeMaskedTextFrame(t *testing.T, conn net.Conn, payload []byte) {
	t.Helper()
	var mask [4]byte
	_, _ = rand.Read(mask[:])
	var head []byte
	if len(payload) < 126 {
		head = []byte{0x81, 0x80 | byte(len(payload))}
	} else {
		head = make([]byte, 4)
		head[0] = 0x81
		head[1] = 0x80 | 126
		binary.BigEndian.PutUint16(head[2:], uint16(len(payload)))
	}
	masked := make([]byte, len(payload))
	for i, b := range payload {
		masked[i] = b ^ mask[i%4]
	}
	_, _ = conn.Write(append(append(head, mask[:]...), masked...))
}

func readServerTextFrame(br *bufio.Reader) (byte, string, error) {
	b0, err := br.ReadByte()
	if err != nil {
		return 0, "", err
	}
	b1, err := br.ReadByte()
	if err != nil {
		return 0, "", err
	}
	op := b0 & 0x0f
	l := int(b1 & 0x7f)
	if l == 126 {
		var ext [2]byte
		if _, err := io.ReadFull(br, ext[:]); err != nil {
			return 0, "", err
		}
		l = int(binary.BigEndian.Uint16(ext[:]))
	}
	buf := make([]byte, l)
	if l > 0 {
		if _, err := io.ReadFull(br, buf); err != nil {
			return 0, "", err
		}
	}
	return op, string(buf), nil
}

func TestWebSocketSSHValidationAndSession(t *testing.T) {
	srv := httptest.NewServer(newHandler("ws-tok", nil))
	defer srv.Close()
	addr := strings.TrimPrefix(srv.URL, "http://")

	// 1. Missing token rejected
	r, err := http.Get(srv.URL + "/sys/ssh")
	if err != nil {
		t.Fatal(err)
	}
	r.Body.Close()
	if r.StatusCode != 401 {
		t.Fatalf("expected 401 on /sys/ssh without token, got %d", r.StatusCode)
	}

	// 2. Flag injection host rejected
	cases := []struct {
		msg    map[string]any
		expect string
	}{
		{map[string]any{"t": "connect", "host": "-oProxyCommand=id", "port": 22, "user": "root"}, "Invalid SSH host"},
		{map[string]any{"t": "connect", "host": "127.0.0.1", "port": 22, "user": "-evil"}, "Invalid SSH username"},
		{map[string]any{"t": "connect", "host": "127.0.0.1", "port": 99999, "user": "root"}, "Invalid SSH port"},
	}
	for _, tc := range cases {
		conn, br := dialTestWS(t, addr, "/sys/ssh?token=ws-tok")
		_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
		b, _ := json.Marshal(tc.msg)
		writeMaskedTextFrame(t, conn, b)
		var out strings.Builder
		for {
			op, txt, err := readServerTextFrame(br)
			if err != nil || op == 8 {
				break
			}
			out.WriteString(txt)
			if strings.Contains(out.String(), tc.expect) {
				break
			}
		}
		conn.Close()
		if !strings.Contains(out.String(), tc.expect) {
			t.Fatalf("expected %q in output, got %q", tc.expect, out.String())
		}
	}

	// 3. Real ssh invocation against closed loopback port streams output and exits cleanly
	conn, br := dialTestWS(t, addr, "/sys/ssh?token=ws-tok")
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(8 * time.Second))
	b, _ := json.Marshal(map[string]any{
		"t": "connect", "host": "127.0.0.1", "port": 1, "user": "nobody", "cols": 80, "rows": 24,
	})
	writeMaskedTextFrame(t, conn, b)
	sawExit := false
	for {
		op, txt, err := readServerTextFrame(br)
		if err != nil || op == 8 {
			break
		}
		var m map[string]any
		if json.Unmarshal([]byte(txt), &m) == nil && m["t"] == "x" {
			sawExit = true
			break
		}
	}
	if !sawExit {
		t.Fatal("expected ssh exit frame {t:'x'} when connecting to closed port")
	}
}
