# RealDo · 0.4.0

DSH Web 扩展开发版，基于官方 DeepSeek Harness 0.2.3-alpha.3（源码提交 `841f76d3`）。RealDo 有自己的图标、侧栏名称和浏览器标题；开源底座和许可证保留。继续使用原版布局、主题和会话，在原生输入框右下角先显示 **Select agent**，其后的 **Select model** 在未选智能体前不可用。保留唯一原生输入框和原生发送按钮；外部回复在同一区域上方显示。

## 目前支持

- 下拉默认未选中；可点选 Built-in、Codex 或 Antigravity，或用开头的 `@Codex`、`@Antigravity`、`@反重力` 覆盖当前目标。
- 每个 Relay 会话分别保留一个官方 Codex App Server 线程和一个官方 Antigravity ACP 会话。每个 Agent 可各执行一轮；切换只带另一边最新的两条相关回复摘录，不复制全量历史。
- 首版只做检查，不提供真实文件写回。Codex 使用只读沙箱；Antigravity 请求官方沙箱和计划模式，拒绝权限请求。不确定时只选**新建的测试目录**，不要选正式工程。
- Built-in 用原生模型选择；外部 Agent 只列官方 CLI 当前返回的模型。也可使用当前 Agent 的默认模型。
- 左下角额度球：外圈默认 Codex，内圈默认 Antigravity。点击查看来源、用量周期和点数；圆环设置可调整排序、颜色、显隐，设置保存在浏览器。扩展接入新外部 Agent 后可加入同一套圆环。没有官方额度字段的 Agent 使用虚线，不显示推算百分比。
- Codex 通过官方 `account/rateLimits/read` 读取。Antigravity 的 ACP 接入目前不提供可用的额度读数；可以在[官方 CLI 使用 `/usage`](https://antigravity.google/docs/cli/commands/usage)。不读私有接口。
- 会话由当前 DSH Web 进程维持，重启会清空。回复当前在完成后显示，不是逐字流式。不包含打包版 EXE、跨机器接入，也没有逐文件审批。

## Windows 本地测试

1. 使用官方 DSH CLI `0.2.3-alpha.3`、Codex CLI、Antigravity CLI。分别用官方流程登录 ChatGPT 与 Google AI Pro。不要填写 API Key。如果 Codex 或 agy 不在 PATH，可以指定实际的官方 `.exe` 文件。
2. 解压后从 PowerShell 运行（先建一个只放测试文件的目录）：

   ```powershell
   .\Start-RealDo.ps1 -Workspace "C:\RealDoScratch"
   ```

   若 PowerShell 脚本执行受组织策略限制，请不要改限制作全局绕过；可按脚本里的等价配置步骤在隔离 DSH profile 手动操作。
3. 启动器仍使用之前的独立 `~/.relay-dsh` 配置和回环地址，保留已有的本地设置。打开 DSH 的本地启动页，进入一个会话。右下角智能体选择是 Built-in、Codex、Antigravity 三选一；用原来的输入框、发送箭头或 Enter。先选智能体，再选它自己的模型。外部路由只接收纯文本，附件及原生引用不会发给外部 CLI。
4. 先给 Codex 发一条只读问题，然后用 `@反重力 复核上一轮` 检查接力。不支持计划模式的 Antigravity 会在发送前停下。

## 验证记录

- Node 单元测试通过，含两个独立的模拟 CLI 子进程、同一 Agent 的会话复用、按需交接、并行与本机访问校验。
- 已在真实 DSH Web Host 验证扩展模块加载、鉴权请求、Codex → Antigravity → Codex 路由。两个 Agent 进程使用模拟器，未使用任何真实订阅。
- 真实 DSH 页面在云端 Chromium 中点通了：选测试目录、切换模型旁的智能体、用唯一原生输入框发送、用 @Codex 交接、再用 @反重力 续接；也验证了模型先后顺序、模型隔离、额度弹层和圆环自定义。未触发 DeepSeek 登录；截图中的额度为模拟数据。
- 新配置首次启动验证了 RealDo 预览提示、侧栏及首页标志、浏览器标题和 favicon，同时原有选择器、额度弹层和发送流程仍可用。
- 未验证 Windows 启动器、官方桌面 EXE、真实账号登录和生产工作区。真实模型供应商的名称不会被重新标为 RealDo。
