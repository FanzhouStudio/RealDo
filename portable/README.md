# RealDo Windows x64 portable launcher

The portable build pairs this Go GUI launcher with the officially published
Windows x64 Node 24.22.3 and DSH 0.2.3-alpha.3 runtime. The executable is not
an installer and is not signed.

Expected layout after unpacking: RealDo.exe, app/, runtime/node.exe, and
runtime/node_modules/. The root app directory contains the RealDo plugin.
The launcher creates and owns data/ beside the executable. It only binds the
DSH host to loopback. It does not install or authenticate either third-party
agent. Read the release package's instructions for configuring an existing CLI.

Build with a Go toolchain and `GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -H=windowsgui"`.
The delivered Windows build also includes the RealDo version and icon
resources generated from ../realdo.svg. Unit tests use no provider credentials.
Run the packaged launcher with --self-test for a local, no-browser boot test.
