//go:build unix

package main

import (
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"strconv"
	"sync"
)

const pyPTYBridge = `import sys,os,pty,fcntl,termios,struct,select,subprocess,json,errno,signal
try: signal.signal(signal.SIGHUP, signal.SIG_IGN)
except Exception: pass
cols,rows=int(sys.argv[1]),int(sys.argv[2]); cmd=sys.argv[3:]
master,slave=pty.openpty()
fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack("HHHH",rows,cols,0,0))
p=subprocess.Popen(cmd,stdin=slave,stdout=slave,stderr=slave,start_new_session=True)
os.close(slave)
def write_all(fd,data):
  v=memoryview(data); off=0
  while off<len(v):
    try: n=os.write(fd,v[off:]); off+=n
    except OSError as e:
      if e.errno in (errno.EINTR, errno.EAGAIN): continue
      raise
rawbuf=b""
while True:
  try: r,_,_=select.select([master,0],[],[],0.1)
  except InterruptedError: continue
  except OSError as e:
    if e.errno==errno.EINTR: continue
    break
  if master in r:
    try:
      d=os.read(master,8192)
      if not d: break
      sys.stdout.buffer.write(d); sys.stdout.buffer.flush()
    except OSError as e:
      if e.errno in (errno.EINTR, errno.EAGAIN): continue
      break
  if 0 in r:
    try: c=os.read(0,4096)
    except OSError as e:
      if e.errno in (errno.EINTR, errno.EAGAIN): continue
      break
    if not c: break
    rawbuf+=c
    while b"\n" in rawbuf:
      line,rawbuf=rawbuf.split(b"\n",1)
      if not line: continue
      try:
        m=json.loads(line.decode("utf-8","replace"))
        if m.get("t")=="i": write_all(master,m.get("d","").encode("utf-8"))
        elif m.get("t")=="r": fcntl.ioctl(master,termios.TIOCSWINSZ,struct.pack("HHHH",int(m.get("r",24)),int(m.get("c",80)),0,0))
      except Exception: pass
  if p.poll() is not None and master not in r: break
try: os.close(master)
except Exception: pass
sys.exit(p.wait())`

type unixSSHSession struct {
	cmd      *exec.Cmd
	stdin    io.WriteCloser
	mu       sync.Mutex
	isPty    bool
	lastCols int
	lastRows int
}

func startSSHSession(sshArgs []string, cols, rows int, onOut func(string), onExit func(int)) (sshSession, error) {
	home, _ := os.UserHomeDir()
	_, pyErr := exec.LookPath("python3")
	var cmd *exec.Cmd
	isPty := false
	if pyErr == nil {
		isPty = true
		args := append([]string{"-u", "-c", pyPTYBridge, strconv.Itoa(cols), strconv.Itoa(rows), "ssh"}, sshArgs...)
		cmd = exec.Command("python3", args...)
	} else {
		cmd = exec.Command("ssh", sshArgs...)
	}
	cmd.Dir = home
	cmd.Env = append(os.Environ(), "TERM=xterm-256color")

	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	if !isPty {
		onOut("\r\n\x1b[33m[pipe mode: python3 not found — full-screen TUI limited]\x1b[0m\r\n")
	}

	s := &unixSSHSession{cmd: cmd, stdin: stdin, isPty: isPty, lastCols: cols, lastRows: rows}
	pump := func(r io.Reader) {
		buf := make([]byte, 8192)
		var carry []byte
		for {
			n, err := r.Read(buf)
			if n > 0 {
				chunk := buf[:n]
				if len(carry) > 0 {
					chunk = append(carry, chunk...)
				}
				var txt string
				txt, carry = splitValidUTF8(chunk)
				if txt != "" {
					onOut(txt)
				}
			}
			if err != nil {
				if len(carry) > 0 {
					onOut(string(carry))
				}
				return
			}
		}
	}
	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); pump(stdout) }()
	go func() { defer wg.Done(); pump(stderr) }()
	go func() {
		wg.Wait()
		err := cmd.Wait()
		code := 0
		if err != nil {
			code = 1
			if ee, ok := err.(*exec.ExitError); ok {
				code = ee.ExitCode()
			}
		}
		onExit(code)
	}()
	return s, nil
}

func (s *unixSSHSession) WriteInput(d string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.isPty {
		b, _ := json.Marshal(map[string]string{"t": "i", "d": d})
		_, _ = s.stdin.Write(append(b, '\n'))
		return
	}
	_, _ = io.WriteString(s.stdin, d)
}

func (s *unixSSHSession) Resize(cols, rows int) {
	if !s.isPty {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if cols == s.lastCols && rows == s.lastRows {
		return
	}
	s.lastCols = cols
	s.lastRows = rows
	b, _ := json.Marshal(map[string]any{"t": "r", "c": cols, "r": rows})
	_, _ = s.stdin.Write(append(b, '\n'))
}

func (s *unixSSHSession) Close() {
	_ = s.stdin.Close()
	if s.cmd.Process != nil {
		_ = s.cmd.Process.Kill()
	}
}
