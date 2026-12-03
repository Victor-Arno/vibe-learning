#!/bin/bash
# Vibe Learning：从这份已适配 Codex 的源码安装或更新（只支持 Mac）。
# bash install.sh；学习记录在 ~/.vibe-learning/，更新时不动。
# 可用 VIBE_LEARNING_SOURCE / VIBE_LEARNING_DIR 覆盖源目录/程序安装目录。
set -euo pipefail

# 整个脚本包在 main 里：用 curl … | bash 运行时，bash 先读完整个脚本再执行
main() {

  SRC="${VIBE_LEARNING_SOURCE:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)}"
  DIR="${VIBE_LEARNING_DIR:-$HOME/Library/Application Support/Vibe Learning}"
  DATA="${VIBE_LEARNING_HOME:-$HOME/.vibe-learning}"
  NODE_MAJOR=22

  step() { printf '\n▶ %s\n' "$*"; }
  fail() { printf '\n✗ 没装好：%s\n' "$*" >&2; exit 1; }

  [ "$(uname -s)" = "Darwin" ] || fail "Vibe Learning 目前只支持 Mac。"

  # ---------- 1. Codex ----------
  step "检查 Codex CLI"
  CLI="$(command -v codex 2>/dev/null || true)"
  for c in "$HOME/.local/bin/codex" /opt/homebrew/bin/codex /usr/local/bin/codex; do
    if [ -z "$CLI" ] && [ -x "$c" ]; then CLI="$c"; fi
  done
  [ -n "$CLI" ] || fail "这台电脑上找不到 Codex CLI（codex 命令）。装好后再运行一次。"
  export PATH="$(dirname "$CLI"):$PATH"
  echo "  找到了：${CLI}（$(codex --version)）"

  # ---------- 2. 程序 ----------
  step "复制 Vibe Learning（Codex 版）"
  [ -f "$SRC/serve.mjs" ] && [ -f "$SRC/codex-agent.mjs" ] || fail "$SRC 不是适配了 Codex 的 Vibe Learning 源码。"
  if [ -e "$DIR" ] && [ ! -f "$DIR/codex-agent.mjs" ]; then
    fail "$DIR 已经有别的东西了，没有覆盖。"
  fi
  mkdir -p "$DIR"
  if [ "$(cd -- "$DIR" && pwd -P)" != "$(cd -- "$SRC" && pwd -P)" ]; then
    rsync -a --exclude .git --exclude local "$SRC/" "$DIR/"
  fi
  echo "  程序位置：$DIR"

  # ---------- 3. Node ----------
  step "检查 Node"
  node_ok() { [ -x "$1" ] && [ "$("$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 18 ]; }
  NODE=""
  # VIBE_LEARNING_NODE_DOWNLOAD=1：测试用，不管有没有 Node 都下载一份
  if [ -z "${VIBE_LEARNING_NODE_DOWNLOAD:-}" ]; then
    for n in "$DATA/_node/bin/node" "$(command -v node 2>/dev/null || true)" /opt/homebrew/bin/node /usr/local/bin/node; do
      if [ -z "$NODE" ] && [ -n "$n" ] && node_ok "$n"; then NODE="$n"; fi
    done
  fi
  if [ -z "$NODE" ]; then
    case "$(uname -m)" in arm64) ARCH=arm64 ;; x86_64) ARCH=x64 ;; *) fail "不认识这台 Mac 的芯片：$(uname -m)" ;; esac
    TMPN="$(mktemp -d)"
    got=""
    # 官方源连不上时，换国内的镜像（内容一样，下面会对校验码）
    for base in "https://nodejs.org/dist/latest-v$NODE_MAJOR.x" "https://npmmirror.com/mirrors/node/latest-v$NODE_MAJOR.x"; do
      echo "  没有合适的 Node，从 $(echo "$base" | cut -d/ -f3) 下载一份（只给 Vibe Learning 用）"
      sums="$(curl -fsSL --retry 3 --retry-delay 2 --retry-all-errors --max-time 60 "$base/SHASUMS256.txt")" || continue
      file="$(printf '%s\n' "$sums" | awk -v a="darwin-$ARCH.tar.gz" '$2 ~ a"$" {print $2; exit}')"
      want="$(printf '%s\n' "$sums" | awk -v f="$file" '$2 == f {print $1; exit}')"
      [ -n "$file" ] && [ -n "$want" ] || continue
      curl -fsSL --retry 3 --retry-delay 2 --retry-all-errors --max-time 900 -o "$TMPN/$file" "$base/$file" || continue
      [ "$(shasum -a 256 "$TMPN/$file" | awk '{print $1}')" = "$want" ] || { echo "  校验码对不上，换一个源"; continue; }
      got="$TMPN/$file"; break
    done
    [ -n "$got" ] || fail "Node 下载失败，看看网络。也可以自己从 https://nodejs.org 装好 Node，再运行一次。"
    rm -rf "$DATA/_node"; mkdir -p "$DATA/_node"
    tar -xzf "$got" -C "$DATA/_node" --strip-components 1
    rm -rf "$TMPN"
    NODE="$DATA/_node/bin/node"
    node_ok "$NODE" || fail "Node 装上了却运行不了：$NODE"
  fi
  echo "  用这个：${NODE}（$("$NODE" -v)）"

  # ---------- 4. 图标、快捷方式、打开 ----------
  step "做图标，打开首页"
  VIBE_LEARNING_NODE_BIN="$NODE" "$NODE" "$DIR/setup.mjs"
}

main "$@"
