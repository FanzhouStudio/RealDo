// RealDo's portable Web launcher. The bundled official DSH runtime serves
// only the current computer; no PowerShell or global npm installation.
package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

const extensionName = "@relay-lab/dsh-dual-agent"

var tokenURL = regexp.MustCompile(`http://127\.0\.0\.1:[0-9]{1,5}/\?token=[A-Za-z0-9_-]+`)
var sensitive = regexp.MustCompile(`(?i)(token[=:]|authorization[=:]\s*bearer\s+|api[_-]?key[=:])[^\s&]+`)

type configuration struct {
	Codex       string `json:"codex"`
	Antigravity string `json:"antigravity"`
	Workspace   string `json:"workspace"`
}

type packageLayout struct {
	root, data, node, dsh, extension string
}

func layout(root string) packageLayout {
	node := "node.exe"
	if runtime.GOOS != "windows" {
		node = "node"
	}
	return packageLayout{
		root: root, data: filepath.Join(root, "data"), node: filepath.Join(root, "runtime", node),
		dsh:       filepath.Join(root, "runtime", "node_modules", "@deepseek-ai", "dsh", "lib", "bin.js"),
		extension: filepath.Join(root, "app"),
	}
}

func main() {
	exe, err := os.Executable()
	if err != nil {
		fail("无法定位 RealDo.exe。")
		return
	}
	root := filepath.Dir(exe)
	test := len(os.Args) == 2 && os.Args[1] == "--self-test"
	if err := launch(context.Background(), root, test); err != nil {
		_ = os.WriteFile(filepath.Join(root, "RealDo-error.txt"), []byte(safe(err.Error())+"\r\n"), 0600)
		if test {
			fmt.Fprintln(os.Stderr, safe(err.Error()))
		} else {
			fail(safe(err.Error()) + "\n\n详细启动日志：data\\realdo.log（如果已生成）")
		}
		os.Exit(1)
	}
}

func launch(ctx context.Context, root string, test bool) error {
	app := layout(root)
	for _, f := range []string{app.node, app.dsh, filepath.Join(app.extension, "package.json")} {
		st, err := os.Stat(f)
		if err != nil || !st.Mode().IsRegular() {
			return errors.New("程序文件不完整。请右键 ZIP 选择「全部解压」，再运行解压目录中的 RealDo.exe；不要只把 EXE 单独拖出来。")
		}
	}
	if err := os.MkdirAll(app.data, 0700); err != nil {
		return errors.New("无法在程序旁写入数据。请解压到自己可写的普通文件夹，例如 Downloads 下的新文件夹。")
	}
	release, err := takeInstance(app.root)
	if err != nil {
		return err
	}
	defer release()

	logFile, err := os.OpenFile(filepath.Join(app.data, "realdo.log"), os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0600)
	if err != nil {
		return errors.New("无法创建 RealDo 启动日志。请检查解压目录是否可写。")
	}
	defer logFile.Close()
	var logMu sync.Mutex
	logLine := func(line string) {
		logMu.Lock()
		defer logMu.Unlock()
		st, e := logFile.Stat()
		if e == nil && st.Size() < 1_000_000 {
			_, _ = fmt.Fprintln(logFile, safe(line))
		}
	}

	var config configuration
	if content, readErr := os.ReadFile(filepath.Join(app.root, "agent-paths.json")); readErr == nil {
		if jsonErr := json.Unmarshal(bytes.TrimPrefix(content, []byte{0xef, 0xbb, 0xbf}), &config); jsonErr != nil {
			return errors.New("agent-paths.json 格式错误。请参考 agent-paths.example.json 修正，或先移开该配置文件。")
		}
	} else if !os.IsNotExist(readErr) {
		return errors.New("无法读取 agent-paths.json。")
	}
	workspace := filepath.Join(app.data, "scratch")
	if config.Workspace != "" {
		workspace, err = resolveRootPath(app.root, config.Workspace)
		if err != nil {
			return errors.New("配置中的测试目录路径无效。")
		}
		st, statErr := os.Stat(workspace)
		if statErr != nil || !st.IsDir() {
			return errors.New("agent-paths.json 指定的测试目录不存在。")
		}
	} else if err := os.MkdirAll(workspace, 0700); err != nil {
		return errors.New("无法创建 RealDo 本地测试目录。")
	}

	port, err := selectPort()
	if err != nil {
		return errors.New("无法分配本地端口。请确认安全软件允许本机回环连接。")
	}
	profileRoot := filepath.Join(app.data, "dsh")
	env := overlay(os.Environ(), map[string]string{
		"DSH_HOME": profileRoot, "DSH_TELEMETRY_DISABLED": "1",
		"RELAY_PORT": strconv.Itoa(port), "RELAY_WORKSPACE": workspace,
		"RELAY_CODEX_BIN": agentExecutable(app.root, config.Codex, "codex"),
		"RELAY_AGY_BIN":   agentExecutable(app.root, config.Antigravity, "agy"),
	})
	profile := filepath.Join(profileRoot, "profiles", "web")
	manifest := filepath.Join(profile, "package.json")
	if _, err := os.Stat(manifest); os.IsNotExist(err) {
		setupCtx, cancel := context.WithTimeout(ctx, 40*time.Second)
		setup := exec.CommandContext(setupCtx, app.node, app.dsh, "--profile", "web", "--dump-config")
		setup.Dir, setup.Env = workspace, env
		hide(setup)
		b, setupErr := setup.CombinedOutput()
		cancel()
		if setupErr != nil {
			logLine(string(b))
			return errors.New("初始化 RealDo 的本地配置失败。")
		}
	}
	if err := installExtension(profile, app.extension); err != nil {
		logLine(err.Error())
		return errors.New("加载 RealDo 扩展失败。请确认所有文件都已完整解压。")
	}
	patch := filepath.Join(profile, "node_modules", "@relay-lab", "dsh-dual-agent", "cordis.patch.yml")
	hostCtx, stopHost := context.WithCancel(ctx)
	defer stopHost()
	host := exec.CommandContext(hostCtx, app.node, app.dsh, "--profile", "web", "--patch", patch,
		"--host", "127.0.0.1", "--port", strconv.Itoa(port), "--no-open")
	host.Dir, host.Env = workspace, env
	hide(host)
	if err := applyChildBoundary(host); err != nil {
		return err
	}
	out, err := host.StdoutPipe()
	if err != nil {
		return errors.New("无法创建启动输出通道。")
	}
	stderr, err := host.StderrPipe()
	if err != nil {
		return errors.New("无法创建错误输出通道。")
	}
	if err := host.Start(); err != nil {
		logLine(err.Error())
		return errors.New("内置的 Node 运行环境无法启动。请检查是否为 64 位 Windows，以及安全软件是否阻止程序。")
	}
	cancelBoundary, err := confineChild(host)
	if err != nil {
		_ = host.Process.Kill()
		_ = host.Wait()
		return err
	}
	defer cancelBoundary()
	started := make(chan string, 1)
	var readers sync.WaitGroup
	readers.Add(2)
	for _, rd := range []io.Reader{out, stderr} {
		go func(rd io.Reader) {
			defer readers.Done()
			scan := bufio.NewScanner(rd)
			scan.Buffer(make([]byte, 8192), 256*1024)
			for scan.Scan() {
				line := scan.Text()
				logLine(line)
				if token := localStartupURL(line, port); token != "" {
					select {
					case started <- token:
					default:
					}
				}
			}
		}(rd)
	}
	done := make(chan error, 1)
	go func() { readers.Wait(); done <- host.Wait() }()
	var localURL string
	select {
	case localURL = <-started:
	case hostErr := <-done:
		logLine(fmt.Sprintf("Host stopped: %v", hostErr))
		return errors.New("RealDo 的本地服务启动后退出。请查看 data\\realdo.log。")
	case <-time.After(65 * time.Second):
		return errors.New("等待本地服务启动超时。请查看 data\\realdo.log。")
	case <-ctx.Done():
		return ctx.Err()
	}
	if err := confirmPage(ctx, localURL); err != nil {
		logLine("Local page did not become ready.")
		return errors.New("本地页面没有正常返回，已保留启动日志。")
	}
	if test {
		logLine("PASS: RealDo local web page verified without opening a browser.")
		_ = os.WriteFile(filepath.Join(app.data, "self-test.txt"), []byte("PASS RealDo local web page\r\n"), 0600)
		fmt.Println("PASS RealDo local web page")
		return nil
	}
	logLine("RealDo is ready on loopback.")
	window, err := openApp(app, localURL)
	if err != nil {
		logLine(err.Error())
		return errors.New("本地服务已就绪，但没有找到能打开界面的浏览器。")
	}
	select {
	case <-window:
		return nil
	case e := <-done:
		logLine(fmt.Sprintf("Host stopped: %v", e))
		return errors.New("RealDo 本地服务意外退出。请查看 data\\realdo.log。")
	case <-ctx.Done():
		return ctx.Err()
	}
}

func installExtension(profile, app string) error {
	target := filepath.Join(profile, "node_modules", "@relay-lab", "dsh-dual-agent")
	if err := os.MkdirAll(target, 0700); err != nil {
		return err
	}
	for _, name := range []string{"package.json", "index.js", "client.js", "routing.js", "transport.js", "branding.js", "realdo.svg", "cordis.patch.yml"} {
		body, err := os.ReadFile(filepath.Join(app, name))
		if err != nil {
			return err
		}
		if err = os.WriteFile(filepath.Join(target, name), body, 0600); err != nil {
			return err
		}
	}
	m := filepath.Join(profile, "package.json")
	raw, err := os.ReadFile(m)
	if err != nil {
		return err
	}
	var parsed map[string]any
	if err := json.Unmarshal(raw, &parsed); err != nil || parsed == nil {
		return errors.New("invalid portable profile")
	}
	deps, ok := parsed["dependencies"].(map[string]any)
	if !ok || deps == nil {
		deps = make(map[string]any)
		parsed["dependencies"] = deps
	}
	deps[extensionName] = "0.4.0"
	data, err := json.MarshalIndent(parsed, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(m, data, 0600)
}

func agentExecutable(root, configured, base string) string {
	suffix := ""
	if runtime.GOOS == "windows" {
		suffix = ".exe"
	}
	if configured != "" {
		if p, err := resolveRootPath(root, configured); err == nil {
			return p
		}
		// Fail closed if the user explicitly chose a path that cannot be resolved.
		return filepath.Join(root, "invalid-configured-agent-path", base+suffix)
	}
	for _, candidate := range []string{
		filepath.Join(root, "agents", base+suffix),
		filepath.Join(os.Getenv("USERPROFILE"), ".local", "bin", base+suffix),
	} {
		if filepath.IsAbs(candidate) {
			if s, err := os.Stat(candidate); err == nil && !s.IsDir() {
				return candidate
			}
		}
	}
	if p, err := exec.LookPath(base + suffix); err == nil && filepath.IsAbs(p) {
		return p
	}
	return base + suffix
}
func resolveRootPath(root, path string) (string, error) {
	if filepath.IsAbs(path) {
		return filepath.Clean(path), nil
	}
	return filepath.Abs(filepath.Join(root, path))
}
func selectPort() (int, error) {
	for _, candidate := range []string{"127.0.0.1:3187", "127.0.0.1:0"} {
		listener, e := net.Listen("tcp", candidate)
		if e == nil {
			p := listener.Addr().(*net.TCPAddr).Port
			_ = listener.Close()
			return p, nil
		}
	}
	return 0, errors.New("no loopback port")
}
func localStartupURL(line string, port int) string {
	if !strings.HasPrefix(line, "dsh web: ") {
		return ""
	}
	candidate := tokenURL.FindString(line)
	u, err := url.Parse(candidate)
	if err != nil || u.Scheme != "http" || u.Host != "127.0.0.1:"+strconv.Itoa(port) || u.Path != "/" {
		return ""
	}
	return candidate
}
func confirmPage(ctx context.Context, uri string) error {
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar, Timeout: 5 * time.Second, Transport: &http.Transport{}, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) == 0 || len(via) > 3 || req.URL.Host != via[0].URL.Host || req.URL.Scheme != "http" {
			return errors.New("unexpected redirect")
		}
		return nil
	}}
	req, err := http.NewRequestWithContext(ctx, "GET", uri, nil)
	if err != nil {
		return err
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 512*1024))
	if err != nil || resp.StatusCode != 200 || !bytes.Contains(body, []byte("<title>RealDo</title>")) {
		return errors.New("incorrect response")
	}
	return nil
}
func overlay(env []string, replacement map[string]string) []string {
	var out []string
	for _, entry := range env {
		name, _, _ := strings.Cut(entry, "=")
		if _, ok := replacement[strings.ToUpper(name)]; !ok && !strings.EqualFold(name, "NODE_OPTIONS") {
			out = append(out, entry)
		}
	}
	for k, v := range replacement {
		out = append(out, k+"="+v)
	}
	return out
}
func safe(line string) string { return sensitive.ReplaceAllString(line, "${1}[redacted]") }
