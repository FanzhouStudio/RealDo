# RealDo

Windows 便携双 Agent 客户端，基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/tree/841f76d3)（MIT）。在同一个会话里先选 Agent，再选模型，也可以用 `@Codex` 或 `@反重力` 把问题交给另一个 Agent。每个 Agent 保留自己的 CLI 会话，切换时只带少量必要上下文。

## 启动 Windows x64 便携版

1. 从 [Releases](https://github.com/FanzhouStudio/RealDo/releases) 下载便携 ZIP，**全部解压**。
2. 双击 `RealDo.exe`，请保留旁边的 `app` 和 `runtime` 目录。不需要 PowerShell，也不用另装 Node.js 或 DSH。
3. 外部 Agent 需要各自的官方 CLI，并使用 CLI 自己的订阅登录。如果不在 PATH，把 `agent-paths.example.json` 复制为 `agent-paths.json` 后填写可执行文件路径。RealDo 不需要 API Key。
4. 建议从程序生成的 `data/scratch` 开始体验。当前仅支持只读检查；关闭应用会结束本轮 CLI 会话。

左下角圆环用于查看可用额度。Codex 使用官方 App Server；Antigravity 未返回可用额度时显示虚线，可用官方 CLI 的 `/usage` 查看。

这是预览版。启动器未签名，尚未在 Windows 实机验证；如果启动失败，先查看弹窗或 `data/realdo.log`，无需修改 Windows 安全设置。报告问题时，请勿贴出登录凭据或项目私密内容。

## 开发

- 扩展测试：`npm test`。
- 启动器测试：`cd portable && go test ./...`。
- 便携打包：在 Linux/macOS 上安装 Go（构建时用 1.26.11）、Node.js/npm、Python 3 后执行 `bash packaging/build-windows.sh`。产物在 `dist/`。
- [扩展开发和测试记录](DEVELOPMENT.md)；[启动器细节](portable/README.md)。

原版 DeepSeek Harness 的 MIT 版权和许可声明保留在 [LICENSE](LICENSE)。
