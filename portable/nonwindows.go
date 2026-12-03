//go:build !windows

package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
)

func fail(text string)                         { fmt.Fprintln(os.Stderr, text) }
func hide(_ *exec.Cmd)                         {}
func applyChildBoundary(_ *exec.Cmd) error     { return nil }
func confineChild(_ *exec.Cmd) (func(), error) { return func() {}, nil }
func takeInstance(_ string) (func(), error)    { return func() {}, nil }
func openApp(_ packageLayout, _ string) (<-chan struct{}, error) {
	return nil, errors.New("non-Windows build is test only")
}
