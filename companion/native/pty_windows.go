//go:build windows

package main

import (
	"errors"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

const (
	extStartupInfoPresent     = 0x00080000
	procThreadAttrPseudoCon   = 0x00020016
	defaultCoordCols          = 80
	defaultCoordRows          = 24
)

var (
	kernel32DLL                 = syscall.NewLazyDLL("kernel32.dll")
	procCreatePseudoConsole     = kernel32DLL.NewProc("CreatePseudoConsole")
	procResizePseudoConsole     = kernel32DLL.NewProc("ResizePseudoConsole")
	procClosePseudoConsole      = kernel32DLL.NewProc("ClosePseudoConsole")
	procInitProcThreadAttrList  = kernel32DLL.NewProc("InitializeProcThreadAttributeList")
	procUpdateProcThreadAttr    = kernel32DLL.NewProc("UpdateProcThreadAttribute")
	procDeleteProcThreadAttr    = kernel32DLL.NewProc("DeleteProcThreadAttributeList")
	winTermEnvOnce              sync.Once
)

type startupInfoEx struct {
	StartupInfo   syscall.StartupInfo
	AttributeList uintptr
}

func packCoord(cols, rows int) uintptr {
	if cols < 1 || cols > 32767 {
		cols = defaultCoordCols
	}
	if rows < 1 || rows > 32767 {
		rows = defaultCoordRows
	}
	return uintptr(uint16(cols)) | (uintptr(uint16(rows)) << 16)
}

func startSSHSession(sshArgs []string, cols, rows int, onOut func(string), onExit func(int)) (sshSession, error) {
	if s, err := startConPTYSession(sshArgs, cols, rows, onOut, onExit); err == nil {
		return s, nil
	}
	return startPipeSSHSession(sshArgs, onOut, onExit)
}

type conPTYSession struct {
	hPC      syscall.Handle
	inWrite  syscall.Handle
	procH    syscall.Handle
	threadH  syscall.Handle
	lastCols int
	lastRows int
	mu       sync.Mutex
	writeMu  sync.Mutex
	once     sync.Once
}

func startConPTYSession(sshArgs []string, cols, rows int, onOut func(string), onExit func(int)) (sshSession, error) {
	if err := procCreatePseudoConsole.Find(); err != nil {
		return nil, err
	}
	if err := procInitProcThreadAttrList.Find(); err != nil {
		return nil, err
	}

	sshBin, err := exec.LookPath("ssh")
	if err != nil {
		return nil, err
	}

	var ptyInRead, ptyInWrite syscall.Handle
	var ptyOutRead, ptyOutWrite syscall.Handle
	if err := syscall.CreatePipe(&ptyInRead, &ptyInWrite, nil, 0); err != nil {
		return nil, err
	}
	if err := syscall.CreatePipe(&ptyOutRead, &ptyOutWrite, nil, 0); err != nil {
		_ = syscall.CloseHandle(ptyInRead)
		_ = syscall.CloseHandle(ptyInWrite)
		return nil, err
	}

	var hPC syscall.Handle
	r1, _, callErr := procCreatePseudoConsole.Call(
		packCoord(cols, rows),
		uintptr(ptyInRead),
		uintptr(ptyOutWrite),
		0,
		uintptr(unsafe.Pointer(&hPC)),
	)
	if r1 != 0 || hPC == 0 {
		_ = syscall.CloseHandle(ptyInRead)
		_ = syscall.CloseHandle(ptyInWrite)
		_ = syscall.CloseHandle(ptyOutRead)
		_ = syscall.CloseHandle(ptyOutWrite)
		if callErr != nil && callErr != syscall.Errno(0) {
			return nil, callErr
		}
		return nil, errors.New("CreatePseudoConsole failed")
	}

	var attrSize uintptr
	_, _, _ = procInitProcThreadAttrList.Call(0, 1, 0, uintptr(unsafe.Pointer(&attrSize)))
	if attrSize == 0 {
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = syscall.CloseHandle(ptyInRead)
		_ = syscall.CloseHandle(ptyInWrite)
		_ = syscall.CloseHandle(ptyOutRead)
		_ = syscall.CloseHandle(ptyOutWrite)
		return nil, errors.New("InitializeProcThreadAttributeList size query failed")
	}

	attrBuf := make([]byte, attrSize)
	attrPtr := uintptr(unsafe.Pointer(&attrBuf[0]))
	ok, _, callErr := procInitProcThreadAttrList.Call(attrPtr, 1, 0, uintptr(unsafe.Pointer(&attrSize)))
	if ok == 0 {
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = syscall.CloseHandle(ptyInRead)
		_ = syscall.CloseHandle(ptyInWrite)
		_ = syscall.CloseHandle(ptyOutRead)
		_ = syscall.CloseHandle(ptyOutWrite)
		return nil, callErr
	}

	ok, _, callErr = procUpdateProcThreadAttr.Call(
		attrPtr,
		0,
		uintptr(procThreadAttrPseudoCon),
		uintptr(hPC),
		unsafe.Sizeof(hPC),
		0,
		0,
	)
	if ok == 0 {
		_, _, _ = procDeleteProcThreadAttr.Call(attrPtr)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = syscall.CloseHandle(ptyInRead)
		_ = syscall.CloseHandle(ptyInWrite)
		_ = syscall.CloseHandle(ptyOutRead)
		_ = syscall.CloseHandle(ptyOutWrite)
		return nil, callErr
	}

	winTermEnvOnce.Do(func() {
		if os.Getenv("TERM") == "" {
			_ = os.Setenv("TERM", "xterm-256color")
		}
	})

	argv := make([]string, 0, len(sshArgs)+1)
	argv = append(argv, syscall.EscapeArg(sshBin))
	for _, a := range sshArgs {
		argv = append(argv, syscall.EscapeArg(a))
	}
	cmdLinePtr, err := syscall.UTF16PtrFromString(strings.Join(argv, " "))
	if err != nil {
		_, _, _ = procDeleteProcThreadAttr.Call(attrPtr)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = syscall.CloseHandle(ptyInRead)
		_ = syscall.CloseHandle(ptyInWrite)
		_ = syscall.CloseHandle(ptyOutRead)
		_ = syscall.CloseHandle(ptyOutWrite)
		return nil, err
	}
	appPtr, err := syscall.UTF16PtrFromString(sshBin)
	if err != nil {
		_, _, _ = procDeleteProcThreadAttr.Call(attrPtr)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = syscall.CloseHandle(ptyInRead)
		_ = syscall.CloseHandle(ptyInWrite)
		_ = syscall.CloseHandle(ptyOutRead)
		_ = syscall.CloseHandle(ptyOutWrite)
		return nil, err
	}
	var dirPtr *uint16
	if home, herr := os.UserHomeDir(); herr == nil && home != "" {
		dirPtr, _ = syscall.UTF16PtrFromString(home)
	}

	var si startupInfoEx
	si.StartupInfo.Cb = uint32(unsafe.Sizeof(si))
	si.AttributeList = attrPtr

	var pi syscall.ProcessInformation
	err = syscall.CreateProcess(appPtr, cmdLinePtr, nil, nil, false, extStartupInfoPresent, nil, dirPtr, &si.StartupInfo, &pi)
	_, _, _ = procDeleteProcThreadAttr.Call(attrPtr)
	// Keep attrBuf reachable until DeleteProcThreadAttributeList completes
	_ = attrBuf[0]
	// Child owns duplicates via ConPTY; close parent ends of child-side pipes now
	_ = syscall.CloseHandle(ptyInRead)
	_ = syscall.CloseHandle(ptyOutWrite)

	if err != nil {
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = syscall.CloseHandle(ptyInWrite)
		_ = syscall.CloseHandle(ptyOutRead)
		return nil, err
	}

	sess := &conPTYSession{
		hPC:      hPC,
		inWrite:  ptyInWrite,
		procH:    pi.Process,
		threadH:  pi.Thread,
		lastCols: cols,
		lastRows: rows,
	}

	pumpDone := make(chan struct{})
	go func() {
		defer close(pumpDone)
		defer func() { _ = syscall.CloseHandle(ptyOutRead) }()
		buf := make([]byte, 8192)
		var carry []byte
		for {
			n, rerr := syscall.Read(ptyOutRead, buf)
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
			if rerr != nil || n == 0 {
				if len(carry) > 0 {
					onOut(string(carry))
				}
				return
			}
		}
	}()

	go func() {
		_, _ = syscall.WaitForSingleObject(pi.Process, syscall.INFINITE)
		var exitCode uint32
		_ = syscall.GetExitCodeProcess(pi.Process, &exitCode)
		sess.closeHandles(false)
		<-pumpDone
		onExit(int(exitCode))
	}()

	return sess, nil
}

func (s *conPTYSession) closeHandles(killProc bool) {
	s.once.Do(func() {
		s.mu.Lock()
		proc := s.procH
		thr := s.threadH
		hpc := s.hPC
		s.procH = 0
		s.threadH = 0
		s.hPC = 0
		s.mu.Unlock()

		s.writeMu.Lock()
		inW := s.inWrite
		s.inWrite = 0
		if inW != 0 {
			_ = syscall.CloseHandle(inW)
		}
		s.writeMu.Unlock()

		if killProc && proc != 0 {
			_ = syscall.TerminateProcess(proc, 1)
		}
		if thr != 0 {
			_ = syscall.CloseHandle(thr)
		}
		if proc != 0 {
			_ = syscall.CloseHandle(proc)
		}
		if hpc != 0 {
			// Closing the pseudo console flushes remaining output and signals EOF to ptyOutRead.
			// ptyOutRead itself is closed by the pump goroutine's defer once reading completes.
			_, _, _ = procClosePseudoConsole.Call(uintptr(hpc))
		}
	})
}

func (s *conPTYSession) WriteInput(d string) {
	if d == "" {
		return
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	h := s.inWrite
	if h == 0 {
		return
	}
	b := []byte(d)
	for len(b) > 0 {
		n, err := syscall.Write(h, b)
		if err != nil || n <= 0 {
			return
		}
		b = b[n:]
	}
}

func (s *conPTYSession) Resize(cols, rows int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.hPC == 0 || (cols == s.lastCols && rows == s.lastRows) {
		return
	}
	s.lastCols = cols
	s.lastRows = rows
	_, _, _ = procResizePseudoConsole.Call(uintptr(s.hPC), packCoord(cols, rows))
}

func (s *conPTYSession) Close() {
	s.closeHandles(true)
}

type winPipeSSHSession struct {
	cmd   *exec.Cmd
	stdin io.WriteCloser
	mu    sync.Mutex
}

func startPipeSSHSession(sshArgs []string, onOut func(string), onExit func(int)) (sshSession, error) {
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

	onOut("\r\n\x1b[33m[pipe mode: ConPTY unavailable — full-screen TUI limited]\x1b[0m\r\n")

	s := &winPipeSSHSession{cmd: cmd, stdin: stdin}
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

func (s *winPipeSSHSession) WriteInput(d string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	_, _ = io.WriteString(s.stdin, d)
}

func (s *winPipeSSHSession) Resize(_cols, _rows int) {}

func (s *winPipeSSHSession) Close() {
	_ = s.stdin.Close()
	if s.cmd.Process != nil {
		_ = s.cmd.Process.Kill()
	}
}
