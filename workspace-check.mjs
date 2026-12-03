// 工作台端到端检查：浏览器与独立本机服务，使用临时记录与可控的 Codex 替身，不花额度。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const chrome = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium',
].find((p) => fs.existsSync(p));
assert.ok(chrome, '找不到 Chrome；可用 CHROME 指定路径。');
assert.ok(globalThis.WebSocket, '工作台检查需要 Node 22 或以上。');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-workspace-'));
const data = path.join(tmp, 'data');
const bin = path.join(tmp, 'bin');
const profile = path.join(tmp, 'chrome');
const screenshots = process.env.VIBE_LEARNING_TEST_SCREENSHOTS;
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(cb, label, timeout = 18000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const v = await cb(); if (v) return v; } catch { /* 页面换了，继续等 */ }
    await nap(120);
  }
  throw new Error('超时：' + label);
}
const portServer = net.createServer();
await new Promise((resolve) => portServer.listen(0, '127.0.0.1', resolve));
const port = portServer.address().port;
await new Promise((resolve) => portServer.close(resolve));
const base = 'http://127.0.0.1:' + port;
const get = (suffix) => fetch(base + suffix).then((r) => r.json());
const fixtureTopic = { schema: 2, slug: 'older-topic', title: '旧对话', scope: '其他学习内容', createdAt: '2025-01-01T00:00:00.000Z' };
fs.mkdirSync(path.join(data, fixtureTopic.slug), { recursive: true });
fs.writeFileSync(path.join(data, fixtureTopic.slug, 'topic.json'), JSON.stringify(fixtureTopic));
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'codex'), `#!${process.execPath}\n` + String.raw`
const rl = require('node:readline');
if (process.argv[2] === 'mcp') { console.log('[]'); process.exit(0); }
const send = (x) => console.log(JSON.stringify(x));
const ok = (id, result) => send({id, result});
const note = (method, params) => send({method, params: { threadId: 'test-thread', ...params }});
let model;
rl.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') ok(m.id, {});
  if (m.method === 'config/read') ok(m.id, {config: {model: 'test-default', model_provider: 'test', model_catalog_json: 'fixture.json'}});
  if (m.method === 'model/list') ok(m.id, {data: [{model:'test-default', displayName:'默认测试模型'}, {model:'test-alt', displayName:'备用测试模型'}]});
  if (m.method === 'thread/start') {
    model = m.params.model || 'test-default';
    ok(m.id, {approvalPolicy: 'never', sandbox: {type:'readOnly'}, thread: {id:'test-thread'}, model});
  }
  if (m.method === 'turn/start') {
    ok(m.id, { turn: { id: 'turn-1' }});
    const prompt = m.params.input[0].text;
    const prep = prompt.includes('【他在首页写的第一句话】');
    const answer = prep ? JSON.stringify({title:'模型生成标题', scope:'测试范围'}) : [
      JSON.stringify({t:'text', md:'测试回答，使用 '+model+'。'}),
      JSON.stringify({t:'view', kind:'draw', title:'测试图', alt:'小方块', svg:'<svg viewBox="0 0 60 60"><rect x="10" y="10" width="40" height="40" fill="#6c7eff"/></svg>'}),
    ].join('\n');
    if (!prep) note('item/agentMessage/delta', {itemId:'answer', delta: answer.split('\n')[0]+'\n'});
    const ms = prep ? 5200 : prompt.includes('后台测试') ? 7600 : 5200;
    setTimeout(() => {
      note('item/completed', {item: {type:'agentMessage', id:'answer', text:answer}});
      note('turn/completed', {turn:{status:'completed'}});
    }, ms);
  }
});
`, { mode: 0o755 });
const server = spawn(process.execPath, ['serve.mjs', 'run'], {
  cwd: here, env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, VIBE_LEARNING_HOME: data, VIBE_LEARNING_PORT: String(port) }, stdio: ['ignore', 'ignore', 'inherit'],
});
let browser, ws;
async function shut(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((r) => { child.once('exit', r); child.kill(); });
}
try {
  await until(async () => (await get('/__vl')).app === 'vibe-learning', '启动 Vibe Learning');
  browser = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--window-size=1440,1000', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  const chromePort = await until(() => fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0], '启动 Chrome');
  const tab = await until(async () => (await (await fetch('http://127.0.0.1:' + chromePort + '/json/list')).json()).find((t) => t.type === 'page'), 'Chrome 标签页');
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  let seq = 0;
  const waiting = new Map();
  const browserErrors = [];
  ws.addEventListener('message', (event) => {
    const m = JSON.parse(event.data);
    if (m.method === 'Runtime.exceptionThrown') browserErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(method + ' 超时')); }, 4000);
    waiting.set(id, (m) => { clearTimeout(timer); if (m.error) reject(new Error(m.error.message)); else resolve(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const ev = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const exists = (css) => ev('!!document.querySelector(' + JSON.stringify(css) + ')');
  const click = (css) => ev('document.querySelector(' + JSON.stringify(css) + ').click()');
  const fill = (css, value, type = 'input') => ev(`(()=>{const el=document.querySelector(${JSON.stringify(css)}); el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event(${JSON.stringify(type)},{bubbles:true}));})()`);
  const nav = (suffix) => send('Page.navigate', { url: base + suffix });
  async function shot(name) {
    if (!screenshots) return;
    fs.mkdirSync(screenshots, { recursive: true });
    const { data: image } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshots, name + '.png'), Buffer.from(image, 'base64'));
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-color-scheme', value:'dark'}]});
  await nav('/');
  await until(() => exists('#home-model option[value=test-alt]'), '加载 Codex 模型目录');
  await fill('#home-model', 'test-alt', 'change');
  await fill('#q', '后台测试：用图解释三个状态');
  await click('#go');
  const slug = await until(() => ev(`document.querySelector('#pending') && location.pathname.split('/')[1]`), '进入新对话时已经生成');
  const askUrl = `/${slug}/api/ask`;
  const first = (await get(askUrl)).job;
  assert.equal(first.model, 'test-alt');
  assert.equal(first.state, 'running');
  assert.equal((await get(askUrl + `?id=${first.id}&rev=${first.rev}`)).unchanged, true);
  await click('#btn-rename');
  await until(() => exists('dialog[open]'), '生成时打开重命名');
  await fill('dialog input', '已经手动命名');
  await click('dialog [type=submit]');
  await until(() => ev('document.title === "已经手动命名"'), '头部显示新名称');
  await click('a.home');
  await until(() => exists(`a[href="/${slug}/"] .vl-live`), '首页显示生成中');
  await shot('workspace-desktop');
  await click('a[href="/older-topic/"]');
  await until(() => ev(`location.pathname === '/older-topic/' && !!document.querySelector('#ask-status')`), '切换到另一个对话');
  assert.equal((await get(askUrl)).job.state, 'running');
  await ev('history.back()');
  await until(() => exists(`a[href="/${slug}/"] .vl-live`), '浏览器返回首页时仍在生成');
  await click(`a[href="/${slug}/"]`);
  await until(() => exists('#pending'), '重进对话接回原来的回答');
  assert.equal((await get(askUrl)).job.id, first.id);
  await click('a.home');
  const finished = await until(async () => {
    const { job } = await get(askUrl);
    return job.state === 'done' ? job : null;
  }, '页面离开期间生成并保存');
  assert.equal(JSON.parse(fs.readFileSync(path.join(data, slug, 'topic.json'))).title, '已经手动命名');
  const file = path.join(data, slug, 'data', 'qa', first.id + '.json');
  const saved = JSON.parse(fs.readFileSync(file));
  assert.equal(saved.model, 'test-alt');
  assert.equal(saved.blocks.length, 2);
  assert.equal(saved.id, finished.qa.id);

  await until(() => exists(`button[data-pin="${slug}"]`), '首页显示卡片控件');
  await click(`button[data-pin="${slug}"]`);
  await fill('#sort', 'title', 'change');
  assert.equal(await ev(`document.querySelector('#list [data-pin]').getAttribute('aria-pressed')`), 'true');
  await fill('#search', '旧对话');
  assert.equal(await ev('document.querySelectorAll("#list .proj").length'), 1);
  await fill('#search', '');
  await click(`button[data-rename="${slug}"]`);
  await until(() => exists('dialog[open]'), '首页打开重命名');
  await fill('dialog input', '从首页重命名');
  await click('dialog [type=submit]');
  await until(() => ev(`document.querySelector('a[href="/${slug}/"] b')?.textContent === '从首页重命名'`), '首页显示新名称');
  await click(`a[href="/${slug}/"]`);
  await until(() => exists('#qa-' + first.id + ' .view-fig'), '重新进入时显示已保存的图');
  assert.equal(await ev(`document.querySelectorAll('#qa-${first.id}').length`), 1);
  await until(() => exists('#chat-model option[value=test-default]'), '对话框旁有模型选择');
  await fill('#chat-model', 'test-default', 'change');
  await fill('#ask-input', '测试恢复后切换模型');
  await click('#btn-send');
  const second = await until(async () => { const {job} = await get(askUrl); return job.id !== first.id && job; }, '服务端启动第二个请求');
  assert.equal(second.model, 'test-default');
  await send('Page.reload');
  await until(() => exists('#pending'), '刷新后恢复同一条回答');
  await click('#btn-stop');
  await until(async () => (await get(askUrl)).job.state === 'cancelled', '只在点停止时取消');
  await until(() => ev(`document.querySelector('#ask-input')?.value === '测试恢复后切换模型'`), '停止后恢复输入');
  assert.equal(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith('.json')).length, 1);
  await shot('workspace-chat');
  await send('Emulation.setDeviceMetricsOverride', {width:390,height:844,deviceScaleFactor:1,mobile:true});
  await nav('/');
  await until(() => exists('#home-model'), '移动端页面');
  assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'), true);
  await shot('workspace-mobile');
  assert.deepEqual(browserErrors, []);
  console.log('通过：模型选择、重命名与自动标题并行、搜索、置顶、后台生成、恢复、停止和移动端。');
} finally {
  ws?.close();
  await Promise.all([shut(browser), shut(server)]);
  fs.rmSync(tmp, { recursive: true, force: true });
}
