#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
mkdir -p dist
stage="$(mktemp -d)"
trap 'rm -rf -- "$stage"' EXIT
out="$stage/RealDo"
mkdir -p "$out"/{app,runtime,licenses}
node_version=24.22.3
node_zip="node-v$node_version-win-x64.zip"
curl --fail --silent --show-error --location "https://nodejs.org/dist/v$node_version/$node_zip" -o "$stage/$node_zip"
python3 - "$stage/$node_zip" "$out" <<'PY'
import hashlib, pathlib, sys, zipfile
source, out = map(pathlib.Path, sys.argv[1:])
expected = "e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f"
if hashlib.sha256(source.read_bytes()).hexdigest() != expected:
    raise SystemExit("Node.js archive checksum did not match")
with zipfile.ZipFile(source) as archive:
    root = "node-v24.22.3-win-x64"
    (out / "runtime/node.exe").write_bytes(archive.read(root + "/node.exe"))
    (out / "licenses/Node.js-LICENSE.txt").write_bytes(archive.read(root + "/LICENSE"))
PY
cp packaging/runtime/{package.json,package-lock.json} "$out/runtime/"
(cd "$out/runtime" && npm ci --omit=dev --ignore-scripts --os=win32 --cpu=x64 --no-audit --no-fund)
cp {realdo.svg,transport.js,routing.js,branding.js,index.js,package.json,cordis.patch.yml,client.js} "$out/app/"
cp packaging/{RealDo.png,agent-paths.example.json} "$out/"
cp packaging/打开方法.txt "$out/Start-Here.zh-CN.txt"
cp LICENSE-DSH.txt "$out/licenses/DeepSeek-Harness-MIT.txt"
(cd portable && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="-s -w -H=windowsgui" -o "$out/RealDo.exe" .)
python3 - "$out" "$root/dist/RealDo-0.4.1-Windows-x64-Portable.zip" <<'PY'
import hashlib, pathlib, sys, zipfile
out, target = map(pathlib.Path, sys.argv[1:])
def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()
(out / "RealDo.exe.sha256").write_text(digest(out / "RealDo.exe") + "  RealDo.exe\n", encoding="utf-8")
with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for file in sorted(out.rglob("*")):
        if file.is_file() and not file.is_symlink():
            archive.write(file, file.relative_to(out.parent).as_posix())
target.with_suffix(target.suffix + ".sha256").write_text(digest(target) + "  " + target.name + "\n", encoding="ascii")
PY
