//go:build windows

package main

import "os"

func killProcess(pid int, sigName string) error {
	_ = sigName
	p, err := os.FindProcess(pid)
	if err != nil {
		return err
	}
	return p.Kill()
}
