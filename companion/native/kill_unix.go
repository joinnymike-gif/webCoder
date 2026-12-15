//go:build !windows

package main

import "syscall"

func killProcess(pid int, sigName string) error {
	sig := syscall.SIGTERM
	if sigName == "SIGKILL" {
		sig = syscall.SIGKILL
	}
	return syscall.Kill(pid, sig)
}
