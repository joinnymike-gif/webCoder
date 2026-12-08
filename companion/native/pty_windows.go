//go:build windows

package main

import (
	"io"
	"os"
	"os/exec"
	"sync"
)

type winSSHSession struct {
	cmd   *exec.Cmd
	stdin io.WriteCloser
	mu    sync.Mutex
}

func startSSHSession(sshArgs []string, _cols, _rows int, onOut func(string), onExit func(int)) (sshSession, error) {
	home, _ := os.UserHomeDir()
	cmd := exec.Command("ssh", sshArgs...)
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

	s := &winSSHSession{cmd: cmd, stdin: stdin}
	pump := func(r io.Reader) {
		buf := make([]byte, 8192)
		for {
			n, err := r.Read(buf)
			if n > 0 {
				onOut(string(buf[:n]))
			}
			if err != nil {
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

func (s *winSSHSession) WriteInput(d string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, _ = io.WriteString(s.stdin, d)
}

func (s *winSSHSession) Resize(_cols, _rows int) {}

func (s *winSSHSession) Close() {
	_ = s.stdin.Close()
	if s.cmd.Process != nil {
		_ = s.cmd.Process.Kill()
	}
}
