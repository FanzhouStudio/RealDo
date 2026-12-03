//go:build windows

package main

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

var kernel = syscall.NewLazyDLL("kernel32.dll")
var user = syscall.NewLazyDLL("user32.dll")
var shell = syscall.NewLazyDLL("shell32.dll")

func message(text string, style uintptr) {
	t, _ := syscall.UTF16PtrFromString(text)
	n, _ := syscall.UTF16PtrFromString("RealDo")
	user.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(n)), style)
}
func fail(text string) { message(text, 0x10|0x00010000) }
func hide(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}
func takeInstance(root string) (func(), error) {
	hash := sha256.Sum256([]byte(root))
	n, _ := syscall.UTF16PtrFromString(fmt.Sprintf("Local\\RealDo-%x", hash[:16]))
	h, _, e := kernel.NewProc("CreateMutexW").Call(0, 0, uintptr(unsafe.Pointer(n)))
	if h == 0 {
		return nil, errors.New("无法锁定 RealDo 本地配置。")
	}
	close := func() { kernel.NewProc("CloseHandle").Call(h) }
	if e == syscall.Errno(183) {
		close()
		return nil, errors.New("这个文件夹中的 RealDo 已经在运行。")
	}
	return close, nil
}

type basicJobLimits struct {
	PerProcessUserTimeLimit, PerJobUserTimeLimit int64
	LimitFlags                                   uint32
	MinimumWorkingSetSize, MaximumWorkingSetSize uintptr
	ActiveProcessLimit                           uint32
	Affinity                                     uintptr
	PriorityClass, SchedulingClass               uint32
}
type jobLimits struct {
	BasicLimitInformation                                                        basicJobLimits
	IoInfo                                                                       [6]uint64
	ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed uintptr
}

func applyChildBoundary(cmd *exec.Cmd) error { return nil }
func confineChild(cmd *exec.Cmd) (func(), error) {
	// If the launcher closes, tear down the server and provider subprocesses it owns.
	k := kernel.NewProc("CloseHandle")
	job, _, e := kernel.NewProc("CreateJobObjectW").Call(0, 0)
	if job == 0 {
		return nil, fmt.Errorf("无法建立 RealDo 本地进程组：%v", e)
	}
	limit := jobLimits{}
	limit.BasicLimitInformation.LimitFlags = 0x2000
	if ok, _, e := kernel.NewProc("SetInformationJobObject").Call(job, 9, uintptr(unsafe.Pointer(&limit)), unsafe.Sizeof(limit)); ok == 0 {
		k.Call(job)
		return nil, fmt.Errorf("无法配置 RealDo 本地进程组：%v", e)
	}
	proc, _, e := kernel.NewProc("OpenProcess").Call(0x0100|0x0001, 0, uintptr(cmd.Process.Pid))
	if proc == 0 {
		k.Call(job)
		return nil, fmt.Errorf("无法定位 RealDo 本地进程：%v", e)
	}
	defer k.Call(proc)
	if ok, _, e := kernel.NewProc("AssignProcessToJobObject").Call(job, proc); ok == 0 {
		k.Call(job)
		return nil, fmt.Errorf("系统未允许 RealDo 管理自己的后台进程：%v", e)
	}
	return func() { k.Call(job) }, nil
}
func openApp(app packageLayout, uri string) (<-chan struct{}, error) {
	for _, entry := range []struct{ dir, bin string }{
		{filepath.Join("Microsoft", "Edge", "Application"), "msedge.exe"},
		{filepath.Join("Google", "Chrome", "Application"), "chrome.exe"},
	} {
		for _, variable := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
			p := os.Getenv(variable)
			if !filepath.IsAbs(p) {
				continue
			}
			bin := filepath.Join(p, entry.dir, entry.bin)
			if _, e := os.Stat(bin); e != nil {
				continue
			}
			child := exec.Command(bin, "--app="+uri, "--user-data-dir="+filepath.Join(app.data, "browser"), "--no-first-run", "--disable-background-mode")
			if child.Start() == nil {
				stop := make(chan struct{})
				go func() { _ = child.Wait(); close(stop) }()
				return stop, nil
			}
		}
	}
	u, _ := syscall.UTF16PtrFromString(uri)
	op, _ := syscall.UTF16PtrFromString("open")
	r, _, e := shell.NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(op)), uintptr(unsafe.Pointer(u)), 0, 0, 1)
	if r <= 32 {
		return nil, fmt.Errorf("打开默认浏览器失败：%v", e)
	}
	stop := make(chan struct{})
	go func() {
		message("RealDo 已经在默认浏览器打开。\n\n使用完后点击「确定」，结束 RealDo 本地服务。", 0x40)
		close(stop)
	}()
	return stop, nil
}
