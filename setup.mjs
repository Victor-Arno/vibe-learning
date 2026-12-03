#!/usr/bin/env node
// 装好以后做的事：install.sh 最后运行它。图标坏了、程序挪了地方，也可以单独运行：node setup.mjs
//   1. 确认 Codex CLI 在
//   2. 在「应用程序」里做「Vibe Learning」图标（mac/make-app.mjs）
//   3. 桌面上放一个指向它的快捷方式
//   4. 打开它：服务在后台开起来，浏览器打开首页
//   5. 打印几句用法
// 测试用的环境变量：VIBE_LEARNING_APP_DIR（图标放哪）、VIBE_LEARNING_DESKTOP（快捷方式放哪）、VIBE_LEARNING_NO_OPEN（不打开）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NAME = 'Vibe Learning';
const DATA = process.env.VIBE_LEARNING_HOME || process.env.VISUAL_LEARNING_HOME || path.join(os.homedir(), '.vibe-learning');
const PORT = Number(process.env.VIBE_LEARNING_PORT || process.env.VISUAL_LEARNING_PORT) || 4178;
const APP_DIR = process.env.VIBE_LEARNING_APP_DIR || path.join(os.homedir(), 'Applications');
const DESKTOP = process.env.VIBE_LEARNING_DESKTOP || path.join(os.homedir(), 'Desktop');
const APP = path.join(APP_DIR, NAME + '.app');
const notes = [];

if (process.platform !== 'darwin') {
  console.error('Vibe Learning 目前只支持 Mac。');
  process.exit(1);
}

// 1. Codex CLI（也支持用户已有的自定义模型供应商，不强制 ChatGPT 登录）
try {
  execFileSync('codex', ['--version'], { stdio: 'ignore', timeout: 12000 });
} catch {
  console.error('找不到能运行的 Codex CLI（codex 命令）。先装好它，再运行一次。');
  process.exit(1);
}

// 2. 图标
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(APP_DIR, { recursive: true });
execFileSync(process.execPath, [path.join(HERE, 'mac', 'make-app.mjs'), APP_DIR], { stdio: 'inherit' });

// 3. 桌面快捷方式：一个指向图标的链接；那里已经有别的同名东西就不动
const link = path.join(DESKTOP, NAME);
try {
  let st = null;
  try { st = fs.lstatSync(link); } catch { /* 没有 */ }
  if (st && st.isSymbolicLink()) fs.unlinkSync(link);
  if (!st || st.isSymbolicLink()) {
    fs.symlinkSync(APP, link);
    console.log(`桌面上放了快捷方式：${link}`);
  } else console.log(`桌面上已经有一个「${NAME}」，没有动它。`);
} catch {
  notes.push(`桌面上的快捷方式没放上（没有权限）。可以在「应用程序」里找到 ${NAME}，把它拖到桌面或程序坞。`);
}

// 4. 打开：图标会把服务开起来（代码更新过就重启），再打开浏览器
let up = false;
if (!process.env.VIBE_LEARNING_NO_OPEN) {
  try {
    execFileSync('/usr/bin/open', [APP]);
    for (let i = 0; i < 60 && !up; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try { up = (await (await fetch(`http://127.0.0.1:${PORT}/__vl`, { signal: AbortSignal.timeout(500) })).json()).app === 'vibe-learning'; } catch { /* 还没起来 */ }
    }
  } catch { /* 下面说 */ }
  if (!up) notes.push(`首页没能自动打开。点一下「${NAME}」图标试试；还不行，看日志 ${path.join(DATA, 'server.log')}。`);
}

// 5. 用法
console.log(`
✓ Vibe Learning 装好了。${up ? '浏览器里已经打开了首页。' : ''}

以后怎么打开
  · 点桌面上的「${NAME}」（「应用程序」里也有，可以拖到程序坞）

怎么用
  1. 在首页写一句想学的东西，按回车。AI 一边讲一边画图；有先后的事，图会分几页，点「下一步」往下翻。
  2. 哪一段没看懂，用鼠标选中它，点「问 Codex」，问答会挂在旁边。
  3. 想看看自己懂没懂：鼠标移到回答上，点右上角的复述图标，用自己的话讲一遍，AI 会把你讲的画出来，帮你改对。

要知道的
  · 用的是本机 Codex CLI 配置的模型和供应商额度。
  · 学习记录只存在这台电脑上（${DATA.replace(os.homedir(), '~')}）。
  · 导师可以上网查资料，但不能运行命令，也不直接读写本机文件。
  · 不要运行上游的 Claude Code 安装命令来更新此版。
${notes.length ? '\n还要注意\n' + notes.map((n) => '  · ' + n).join('\n') + '\n' : ''}`);
