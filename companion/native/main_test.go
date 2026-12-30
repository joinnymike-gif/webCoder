package main

import (
	"bufio"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSplitValidUTF8(t *testing.T) {
	// "中" is E4 B8 AD (3 bytes). Split after 2 bytes across reads.
	raw := []byte("hi\xe4\xb8")
	txt, carry := splitValidUTF8(raw)
	if txt != "hi" || len(carry) != 2 || carry[0] != 0xe4 || carry[1] != 0xb8 {
		t.Fatalf("unexpected split result: txt=%q carry=%x", txt, carry)
	}
	next := append(carry, []byte("\xad!")...)
	txt2, carry2 := splitValidUTF8(next)
	if txt2 != "中!" || len(carry2) != 0 {
		t.Fatalf("expected clean reassembly of '中!', got txt=%q carry=%x", txt2, carry2)
	}
}

func TestTokenAndOriginGuards(t *testing.T) {
	if !tokenOK("abc123", "abc123") {
		t.Fatal("expected matching token to pass")
	}
	if tokenOK("", "abc123") || tokenOK("abc124", "abc123") || tokenOK("abc", "abc123") {
		t.Fatal("expected mismatched or empty token to fail")
	}
	if !originOK("", nil) || !originOK("http://127.0.0.1:47321", nil) || !originOK("https://localhost:8443", nil) || !originOK("http://ssh.localhost:47321", nil) {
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
	if !originOK("https://sysmon.mywebide.com", []string{"https://mywebide.com"}) {
		t.Fatal("expected subdomain origin to pass when parent origin is allowlisted")
	}
	if !originOK("https://ssh.mywebide.com", []string{"https://*.mywebide.com"}) {
		t.Fatal("expected wildcard subdomain origin to pass")
	}
	if originOK("https://evilmywebide.com", []string{"https://mywebide.com"}) {
		t.Fatal("expected lookalike domain not to pass")
	}
	if originOK("http://sysmon.mywebide.com", []string{"https://mywebide.com"}) {
		t.Fatal("expected scheme mismatch not to pass")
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
	for _, k := range []string{"root", "platform", "arch"} {
		if _, leaked := h[k]; leaked {
			t.Fatalf("/health must not expose %q, got %+v", k, h)
		}
	}

	// /info requires token
	ri0, err := http.Get(srv.URL + "/info")
	if err != nil {
		t.Fatal(err)
	}
	ri0.Body.Close()
	if ri0.StatusCode != 401 {
		t.Fatalf("expected 401 without token on /info, got %d", ri0.StatusCode)
	}

	// /info returns metadata when authenticated
	reqInfo, _ := http.NewRequest("GET", srv.URL+"/info", nil)
	reqInfo.Header.Set("Authorization", "Bearer test-tok")
	ri, err := http.DefaultClient.Do(reqInfo)
	if err != nil {
		t.Fatal(err)
	}
	var info map[string]any
	if err := json.NewDecoder(ri.Body).Decode(&info); err != nil {
		t.Fatal(err)
	}
	ri.Body.Close()
	if ri.StatusCode != 200 || info["platform"] == "" || info["arch"] == "" || info["root"] == "" {
		t.Fatalf("unexpected /info payload (%d): %+v", ri.StatusCode, info)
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

	// 3. Heartbeat frames: JSON ping->pong and RFC 6455 opcode 9->10
	hbConn, hbBr := dialTestWS(t, addr, "/sys/ssh?token=ws-tok")
	_ = hbConn.SetDeadline(time.Now().Add(5 * time.Second))
	writeMaskedTextFrame(t, hbConn, []byte(`{"t":"ping","ts":42}`))
	op, txt, err := readServerTextFrame(hbBr)
	if err != nil || op != 1 || !strings.Contains(txt, `"t":"pong"`) || !strings.Contains(txt, `"ts":42`) {
		hbConn.Close()
		t.Fatalf("expected json pong frame, got op=%d txt=%q err=%v", op, txt, err)
	}
	var pm [4]byte
	hbConn.Write([]byte{0x89, 0x82, pm[0], pm[1], pm[2], pm[3], 'h', 'i'})
	op2, txt2, err2 := readServerTextFrame(hbBr)
	hbConn.Close()
	if err2 != nil || op2 != 10 || txt2 != "hi" {
		t.Fatalf("expected RFC 6455 pong op=10 'hi', got op=%d txt=%q err=%v", op2, txt2, err2)
	}

	// 4. Real ssh invocation against closed loopback port streams output and exits cleanly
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

func TestSysToolsDisabledByDefault(t *testing.T) {
	srv := httptest.NewServer(newHandler("tok-def", nil))
	defer srv.Close()

	req, _ := http.NewRequest("GET", srv.URL+"/sys/metrics", nil)
	req.Header.Set("Authorization", "Bearer tok-def")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusForbidden {
		t.Fatalf("expected 403 on /sys/metrics when --enable-sys-tools is off, got %d", res.StatusCode)
	}
}

func TestSysToolsEndpoints(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "sample.txt"), []byte("hello world"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "sub", "nested.bin"), []byte("12345"), 0o644); err != nil {
		t.Fatal(err)
	}

	h, sys := newHandlerWithOpts("sys-tok", nil, true, root)
	defer sys.cleanup()
	srv := httptest.NewServer(h)
	defer srv.Close()

	doReq := func(method, path string, body string) *http.Response {
		var rdr io.Reader
		if body != "" {
			rdr = strings.NewReader(body)
		}
		req, err := http.NewRequest(method, srv.URL+path, rdr)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer sys-tok")
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return res
	}

	// 1. /health reports sysTools: true
	hr, err := http.Get(srv.URL + "/health")
	if err != nil {
		t.Fatal(err)
	}
	var health map[string]any
	_ = json.NewDecoder(hr.Body).Decode(&health)
	hr.Body.Close()
	if health["sysTools"] != true || health["ssh"] != true || health["native"] != true {
		t.Fatalf("unexpected health with sysTools enabled: %+v", health)
	}
	for _, k := range []string{"root", "platform", "arch"} {
		if _, leaked := health[k]; leaked {
			t.Fatalf("/health must not expose %q, got %+v", k, health)
		}
	}
	ir := doReq("GET", "/info", "")
	var info map[string]any
	_ = json.NewDecoder(ir.Body).Decode(&info)
	ir.Body.Close()
	if ir.StatusCode != 200 || info["sysTools"] != true || info["root"] == "" || info["platform"] == "" || info["arch"] == "" {
		t.Fatalf("unexpected /info with sysTools enabled (%d): %+v", ir.StatusCode, info)
	}

	// 2. /sys/metrics
	mr := doReq("GET", "/sys/metrics", "")
	var met map[string]any
	_ = json.NewDecoder(mr.Body).Decode(&met)
	mr.Body.Close()
	if mr.StatusCode != 200 || met["cpuCores"].(float64) < 1 || met["hostname"] == "" {
		t.Fatalf("unexpected /sys/metrics response (%d): %+v", mr.StatusCode, met)
	}

	// 3. /sys/ports
	pr := doReq("GET", "/sys/ports", "")
	var pts map[string]any
	_ = json.NewDecoder(pr.Body).Decode(&pts)
	pr.Body.Close()
	if pr.StatusCode != 200 {
		t.Fatalf("expected 200 on /sys/ports, got %d", pr.StatusCode)
	}
	if _, ok := pts["ports"].([]any); !ok {
		t.Fatalf("expected ports array, got %+v", pts)
	}

	// 4. /sys/disk-lens inside root and escape blocked
	dlr := doReq("GET", "/sys/disk-lens", "")
	var dl map[string]any
	_ = json.NewDecoder(dlr.Body).Decode(&dl)
	dlr.Body.Close()
	if dlr.StatusCode != 200 || dl["totalBytes"].(float64) < 16 {
		t.Fatalf("unexpected /sys/disk-lens response (%d): %+v", dlr.StatusCode, dl)
	}
	esc := doReq("GET", "/sys/disk-lens?path="+url.QueryEscape("/etc"), "")
	esc.Body.Close()
	if esc.StatusCode != 403 {
		t.Fatalf("expected 403 for disk-lens outside root/home, got %d", esc.StatusCode)
	}

	// 5. /sys/http-proxy
	pxr := doReq("POST", "/sys/http-proxy", fmt.Sprintf(`{"method":"GET","url":%q}`, srv.URL+"/health"))
	var px map[string]any
	_ = json.NewDecoder(pxr.Body).Decode(&px)
	pxr.Body.Close()
	if pxr.StatusCode != 200 || int(px["status"].(float64)) != 200 || !strings.Contains(px["body"].(string), `"sysTools":true`) {
		t.Fatalf("unexpected /sys/http-proxy response (%d): %+v", pxr.StatusCode, px)
	}

	// 6. /sys/caches & /sys/hosts & /sys/services & /sys/updates
	cr := doReq("GET", "/sys/caches", "")
	var ch map[string]any
	_ = json.NewDecoder(cr.Body).Decode(&ch)
	cr.Body.Close()
	if cr.StatusCode != 200 || len(ch["caches"].([]any)) == 0 {
		t.Fatalf("expected non-empty caches list, got %+v", ch)
	}

	hsr := doReq("GET", "/sys/hosts", "")
	var hs map[string]any
	_ = json.NewDecoder(hsr.Body).Decode(&hs)
	hsr.Body.Close()
	if hsr.StatusCode != 200 {
		t.Fatalf("expected 200 on /sys/hosts, got %d", hsr.StatusCode)
	}
	if _, ok := hs["content"].(string); !ok {
		t.Fatalf("expected string content on /sys/hosts, got %+v", hs)
	}

	svr := doReq("GET", "/sys/services", "")
	svr.Body.Close()
	if svr.StatusCode != 200 {
		t.Fatalf("expected 200 on /sys/services, got %d", svr.StatusCode)
	}

	upr := doReq("GET", "/sys/updates", "")
	upr.Body.Close()
	if upr.StatusCode != 200 {
		t.Fatalf("expected 200 on /sys/updates, got %d", upr.StatusCode)
	}

	// 7. /sys/kill validation rejects PID 1
	kr := doReq("POST", "/sys/kill", `{"pid":1,"signal":"SIGTERM"}`)
	kr.Body.Close()
	if kr.StatusCode != 400 {
		t.Fatalf("expected 400 on /sys/kill pid 1, got %d", kr.StatusCode)
	}

	// 8. /sys/lan-share lifecycle (start -> text -> file -> download -> stop)
	lsStart := doReq("POST", "/sys/lan-share/start", `{"lang":"zh"}`)
	var ls map[string]any
	_ = json.NewDecoder(lsStart.Body).Decode(&ls)
	lsStart.Body.Close()
	if lsStart.StatusCode != 200 || ls["running"] != true || len(ls["pin"].(string)) != 6 {
		t.Fatalf("unexpected lan-share start: %+v", ls)
	}
	lt := doReq("POST", "/sys/lan-share/text", `{"text":"hello lan"}`)
	lt.Body.Close()
	if lt.StatusCode != 200 {
		t.Fatalf("expected 200 on lan-share text, got %d", lt.StatusCode)
	}
	lf := doReq("POST", "/sys/lan-share/file", fmt.Sprintf(`{"name":"a.txt","content":%q}`, base64.StdEncoding.EncodeToString([]byte("file-ok"))))
	var lfRes map[string]any
	_ = json.NewDecoder(lf.Body).Decode(&lfRes)
	lf.Body.Close()
	if lf.StatusCode != 200 || lfRes["id"] == "" {
		t.Fatalf("expected 200 on lan-share file, got %d", lf.StatusCode)
	}
	ld := doReq("GET", "/sys/lan-share/download/"+lfRes["id"].(string), "")
	dlBytes, _ := io.ReadAll(ld.Body)
	ld.Body.Close()
	if ld.StatusCode != 200 || string(dlBytes) != "file-ok" {
		t.Fatalf("expected file-ok download, got %d %q", ld.StatusCode, string(dlBytes))
	}
	lstop := doReq("POST", "/sys/lan-share/stop", `{}`)
	lstop.Body.Close()
	if lstop.StatusCode != 200 {
		t.Fatalf("expected 200 on lan-share stop, got %d", lstop.StatusCode)
	}
}
