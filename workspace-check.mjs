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
const fixtureQa = { id: 'saved-diagram', at: fixtureTopic.createdAt, q: '收藏一张图', blocks: [{ t:'view', kind:'draw', title:'已收藏的图', alt:'一个方块',
  svg:'<svg viewBox="0 0 60 60"><rect x="10" y="10" width="40" height="40" fill="#6c7eff"/></svg>', kept: fixtureTopic.createdAt }] };
fs.mkdirSync(path.join(data, fixtureTopic.slug, 'data', 'qa'), { recursive: true });
fs.writeFileSync(path.join(data, fixtureTopic.slug, 'data', 'qa', fixtureQa.id + '.json'), JSON.stringify(fixtureQa));
const tall = (h, body = '') => '<svg viewBox="0 0 300 ' + h + '"><rect x="10" y="10" width="280" height="' + (h - 20) + '" fill="#eef0fa"/>' + body + '</svg>';
const fixtures = [
  { id: 'steps-test', at: '2024-01-01T00:00:00.000Z', q: '长图怎么翻？', blocks: [
    { t: 'view', kind: 'steps', title: '每步一张图', steps: [1400, 900, 1500].map((h, i) => ({ md: '独立图片步骤 ' + i, svg: tall(h) })) },
    { t: 'view', kind: 'steps', title: '一张图分几步', steps: [{ say: '先看全貌' }, { say: '再看第二步' }], svg: tall(1500, '<text data-say="1" x="20" y="30">先看全貌</text><text data-say="2" x="20" y="450">再看第二步</text>') },
  ] },
  { id: 'after-steps', at: '2024-01-02T00:00:00.000Z', q: '长图后面的回答', mode: 'text', blocks: [{ t: 'text', md: [
    '**术语（A）**是例子。**术语（B）**有解释。**术语（C）**是正文，引用**术语（D）**，再接正文。',
    '行内代码 `**不渲染（Q）**原样`，转义后 ' + String.raw`\*\*标记（R）\*\*保留` + '。',
    '```text\n**不渲染（Q）**原样\n```',
    '**通常的 *嵌套* 加粗**。',
    '图后段落。\n\n'.repeat(55),
  ].join('\n\n') }] },
];
for (const qa of fixtures) fs.writeFileSync(path.join(data, fixtureTopic.slug, 'data', 'qa', qa.id + '.json'), JSON.stringify(qa));
// 模拟重启前就写盘的回答：新服务没有这些任务的内存记录。
const savedSlug = 'saved-interruptions';
const savedDir = path.join(data, savedSlug, 'data', 'qa');
fs.mkdirSync(savedDir, { recursive: true });
fs.writeFileSync(path.join(data, savedSlug, 'topic.json'), JSON.stringify({ ...fixtureTopic, slug: savedSlug, title: '重开后的回答' }));
const savedVisual = { id: 'saved-visual-partial', q: '图解中断回归测试', at: '2025-01-01T00:00:00.000Z', mode: 'visual', model: 'test-alt', effort: 'high',
  interrupted: true, blocks: [{ t:'text', md:'图解中已经收到的说明。' }, fixtureQa.blocks[0]] };
const savedText = { id: 'saved-text-partial', q: '回答中断回归测试', at: '2025-01-02T00:00:00.000Z', mode: 'text', interrupted: true,
  blocks: [{ t:'text', md:'## 第一段：已收到内容\n\n保留这一段。\n\n```js\nconst n = 1;' }] };
for (const qa of [savedVisual, savedText]) fs.writeFileSync(path.join(savedDir, qa.id + '.json'), JSON.stringify(qa));
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'codex'), `#!${process.execPath}\n` + String.raw`
const rl = require('node:readline');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
if (process.argv[2] === 'mcp') { console.log('[]'); process.exit(0); }
const send = (x) => console.log(JSON.stringify(x));
const ok = (id, result) => send({id, result});
const note = (method, params) => send({method, params: { threadId: 'test-thread', ...params }});
let model, threadEffort;
rl.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') ok(m.id, {});
  if (m.method === 'config/read') ok(m.id, {config: {model: 'test-default', model_reasoning_effort: 'medium', model_provider: 'test', model_catalog_json: 'fixture.json'}});
  if (m.method === 'model/list') {
    const levels = (...ids) => ids.map((reasoningEffort) => ({reasoningEffort}));
    ok(m.id, {data: [
      {model:'test-default', displayName:'默认测试模型', supportedReasoningEfforts:levels('medium', 'low'), defaultReasoningEffort:'medium'},
      {model:'test-alt', displayName:'备用测试模型', supportedReasoningEfforts:levels('ultra', 'high', 'xhigh'), defaultReasoningEffort:'high'},
    ]});
  }
  if (m.method === 'thread/start') {
    model = m.params.model || 'test-default';
    threadEffort = model === 'test-alt' ? 'high' : 'medium';
    ok(m.id, {approvalPolicy: 'never', sandbox: {type:'readOnly'}, thread: {id:'test-thread'}, model, reasoningEffort:threadEffort});
  }
  if (m.method === 'turn/start') {
    ok(m.id, { turn: { id: 'turn-1' }});
    const prompt = m.params.input[0].text;
    const prep = prompt.includes('【他在首页写的第一句话】');
    const text = prompt.includes('【回答格式】\n# 文字详解') && prompt.endsWith('直接输出 Markdown。');
    const visual = prompt.includes('【回答格式】') && prompt.endsWith('只输出 JSON 行。') && !prompt.includes('# 文字详解');
    if (!prep && !text && !visual) throw new Error('回答格式和请求不一致');
    const asking = (q) => prompt.includes('【他现在问】\n' + q + '\n\n');
    if (['回答中断回归测试', '图解中断回归测试', '空回答中断回归测试'].some(asking)) {
      const resume = prompt.includes('【接着回答】');
      const fence = String.fromCharCode(96).repeat(3);
      const piece = text ? '## 第一段：已收到内容\n\n保留这一段。\n\n' + fence + 'js\nconst n = 1;'
        : JSON.stringify({t:'text', md:'图解中已经收到的说明。'});
      const rough = '{"t":"view","kind":"draw","svg":"<svg';
      const finish = text ? '## 第二段：接着回答' : JSON.stringify({t:'view', kind:'draw', title:'续写补上的图',
        svg:'<svg viewBox="0 0 60 60"><rect x="10" y="10" width="40" height="40" fill="#6c7eff"/></svg>'});
      const delta = (d) => note('item/agentMessage/delta', {itemId:'answer', delta:d});
      const fail = () => note('turn/completed', {turn:{status:'failed', error:{message:'429 rate limit'}}});
      if (asking('空回答中断回归测试')) {
        if (!existsSync(join(process.env.VIBE_LEARNING_HOME, '_answer-retry'))) { fail(); return; }
        if (resume) throw new Error('没有收到内容时应重答原问题');
        delta('空回答重试成功。');
        note('turn/completed', {turn:{status:'completed'}});
      } else if (resume) {
        if (!prompt.includes(piece) || prompt.includes(rough)) throw new Error('应仅提供可用的部分回答');
        if (visual && (model !== 'test-alt' || m.params.effort !== 'high')) throw new Error('续写没有沿用原来的模型或档位');
        delta(finish);
        note('turn/completed', {turn:{status:'completed'}});
      } else {
        note('error', {willRetry:true, error:{message:'429 rate limit'}});
        delta(piece + (visual ? '\n' + rough : ''));
        fail();
      }
      return;
    }
    if (text && prompt.includes('流式阅读位置测试')) {
      const first = '第一批文字。\n\n'.repeat(35);
      const next = '第二批文字。\n\n'.repeat(35);
      const delta = (s) => note('item/agentMessage/delta', {itemId:'answer', delta:s});
      const after = (stage, fn) => {
        const gate = join(process.env.VIBE_LEARNING_HOME, '_scroll-' + stage);
        const timer = setInterval(() => {
          if (existsSync(gate)) { clearInterval(timer); fn(); }
        }, 40).unref();
      };
      delta(first);
      after('next', () => delta(next));
      after('done', () => {
        note('item/completed', {item:{type:'agentMessage', id:'answer', text:first + next + '完成后的文字。\n\n'.repeat(20)}});
        note('turn/completed', {turn:{status:'completed'}});
      });
      return;
    }
    const fence = String.fromCharCode(96).repeat(3);
    const answer = prep ? JSON.stringify({title:'模型生成标题', scope:'测试范围'}) : text ? [
      '## 文字测试：请求档位：' + (m.params.effort || '未指定'), '',
      fence + 'json', '{"t":"text","md":"保留在代码里的 JSON"}', fence, '',
      '| 输入 | 输出 |', '| --- | --- |', '| 1 | 2 |', '',
      '行内公式 \\(a^2\\) 和代码 ' + fence[0] + '\\(code\\)' + fence[0], '', '\\[E=mc^2\\]', '',
      '<button data-go="broken" onclick="window.VLBad = 1">只显示原文</button>',
    ].join('\n') : [
      JSON.stringify({t:'text', md:'测试回答，使用 '+model+'。请求档位：'+(m.params.effort || '未指定')+'。'}),
      JSON.stringify({t:'view', kind:'draw', title:'测试图', alt:'小方块', svg:'<svg viewBox="0 0 60 60"><rect x="10" y="10" width="40" height="40" fill="#6c7eff"/></svg>'}),
    ].join('\n');
    if (!prep) note('item/agentMessage/delta', {itemId:'answer', delta: answer.split('\n').slice(0, text ? 5 : 1).join('\n')+'\n'});
    const ms = prep ? 5200 : prompt.includes('后台测试') ? 7600 : 5200;
    setTimeout(() => {
      note('item/completed', {item: {type:'agentMessage', id:'answer', text:answer}});
      note('turn/completed', {turn:{status:'completed'}});
    }, ms);
  }
});
`, { mode: 0o755 });
const deadlineFlag = path.join(data, '_fast-answer-deadline');
const fastDeadlineMs = 1500;
const clock = path.join(tmp, 'deadline.cjs');
fs.writeFileSync(clock, `
const { existsSync } = require('node:fs');
const schedule = globalThis.setTimeout;
// 只在长回答回归期间压缩旧的五分钟计时，不必真的等五分钟。
globalThis.setTimeout = (fn, ms, ...args) => schedule(fn,
  ms === 5 * 60_000 && existsSync(${JSON.stringify(deadlineFlag)}) ? ${fastDeadlineMs} : ms, ...args);
`);
const server = spawn(process.execPath, ['--require', clock, 'serve.mjs', 'run'], {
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
  const hasText = (sel, text) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent.includes(${JSON.stringify(text)})`);
  const exists = (css) => ev('!!document.querySelector(' + JSON.stringify(css) + ')');
  const click = (css) => ev('document.querySelector(' + JSON.stringify(css) + ').click()');
  const fill = (css, value, type = 'input') => ev(`(()=>{const el=document.querySelector(${JSON.stringify(css)}); el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event(${JSON.stringify(type)},{bubbles:true}));})()`);
  const themed = (mode, rgb) => ev(`document.documentElement.dataset.theme === ${JSON.stringify(mode)} && getComputedStyle(document.body).backgroundColor === ${JSON.stringify(rgb)}`);
  const post = (suffix, body) => fetch(base + suffix, {method:'POST', headers:{'Content-Type':'application/json', Origin:base}, body:JSON.stringify(body)});
  const key = (key, code) => send('Input.dispatchKeyEvent', {type:'keyDown', key, code:key, windowsVirtualKeyCode:code});
  const nav = (suffix) => send('Page.navigate', { url: base + suffix });
  const noteMode = '#rail .card.on [data-note-mode]';
  const noteModel = '#rail .card.on [data-note-model]';
  const noteEffort = '#rail .card.on [data-note-effort]';
  const noteInput = '#rail .card.on .card-input';
  const noteSend = '#rail .card.on .card-question [type=submit]';
  const valueOf = (selector) => ev(`document.querySelector(${JSON.stringify(selector)}).value`);
  async function openNote(id) {
    await ev(`(() => {
      const p = document.querySelector('#qa-' + ${JSON.stringify(id)} + ' .a-text p');
      p.scrollIntoView({ block: 'center' });
      const range = document.createRange();
      range.setStart(p.firstChild, 0);
      range.setEnd(p.firstChild, Math.min(11, p.firstChild.length));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles:true }));
    })()`);
    await until(() => exists('#selbar:not([hidden]) [data-sb=note]'), '划选回答后显示问 Codex');
    await click('[data-sb=note]');
    await until(() => exists(noteEffort + ':not(:disabled)'), '问 Codex 卡片内可以调模型、模式和推理强度', 5000);
  }
  async function shot(name) {
    if (!screenshots) return;
    fs.mkdirSync(screenshots, { recursive: true });
    await nap(280); // 让主题和滑块的过渡到达最终位置再截屏。
    const { data: image } = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshots, name + '.png'), Buffer.from(image, 'base64'));
  }
  async function checkSticky(mobile) {
    await until(() => exists('#qa-steps-test .st-go'), '长分步图已显示');
    for (const selector of ['#qa-steps-test .st:not(.layer)', '#qa-steps-test .st.layer']) {
      const select = selector + ' .st-go';
      const next = selector + ' [data-stmove="1"]';
      await fill(select, '0', 'change');
      const geometry = (body) => ev(`(()=>{
        const st = document.querySelector(${JSON.stringify(selector)}), bar = st.querySelector('.st-bar');
        const box = document.querySelector('#stream-scroll'), top = box.getBoundingClientRect().top;
        const start = () => box.scrollTop + st.getBoundingClientRect().top - top;
        ${body}
      })()`);
      assert.ok(await geometry('box.scrollTop = start() - 25; return bar.getBoundingClientRect().top > top + 15;'), '抵达长图前控制条在原位');
      const inside = await geometry(`box.scrollTop = start() + 200;
        const rect = bar.getBoundingClientRect(), btn = bar.querySelector('[data-stmove="1"]');
        const hit = btn.getBoundingClientRect();
        return { y: box.scrollTop, shift: rect.top - top, height:hit.height,
          x: hit.x + hit.width / 2, cy: hit.y + hit.height / 2,
          reachable: btn.contains(document.elementFromPoint(hit.x + hit.width / 2, hit.y + hit.height / 2)) };
      `);
      assert.ok(Math.abs(inside.shift) < 2 && inside.reachable, '图内吸顶且下一步可以点');
      if (mobile) assert.ok(inside.height >= 44, '手机上有至少 44px 的触摸目标');
      await send('Input.dispatchMouseEvent', {type:'mousePressed', x:inside.x, y:inside.cy, button:'left', clickCount:1});
      await send('Input.dispatchMouseEvent', {type:'mouseReleased', x:inside.x, y:inside.cy, button:'left', clickCount:1});
      assert.equal(await ev(`document.querySelector(${JSON.stringify(select)}).value`), '1');
      assert.equal(await ev(`document.querySelector(${JSON.stringify(next)}).disabled`), selector.endsWith('.layer'));
      assert.ok(Math.abs(await geometry('return box.scrollTop') - inside.y) < 2, '翻步不挪动当前阅读位置');
      if (selector.endsWith('.layer')) await shot(mobile ? 'workspace-sticky-mobile' : 'workspace-sticky-desktop');
      await click(selector + ' [data-stmove="-1"]');
      assert.equal(await ev(`document.querySelector(${JSON.stringify(select)}).value`), '0');
      assert.ok(await geometry('box.scrollTop = start() + st.getBoundingClientRect().height + 4; return bar.getBoundingClientRect().bottom < top;'), '滚出长图后不遮挡下一条回答');
      assert.ok(await geometry('box.scrollTop = start() + 100; return Math.abs(bar.getBoundingClientRect().top - top) < 2;'), '往上滚回图中能再次吸顶');
      assert.ok(await geometry('box.scrollTop = start() - 18; return bar.getBoundingClientRect().top > top + 10;'), '向上滚出图时恢复原位');
    }
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-color-scheme', value:'dark'}]});
  await nav('/');
  await until(() => exists('#home-model option[value=test-alt]'), '加载 Codex 模型目录');
  const catalog = await get('/api/chat-models');
  assert.equal(catalog.currentEffort, 'medium');
  assert.deepEqual(catalog.models.find((m) => m.id === 'test-alt').efforts, ['high', 'xhigh', 'ultra']);
  assert.equal(await themed('dark', 'rgb(15, 20, 26)'), true);
  await fill('[data-theme-select]', 'light', 'change');
  assert.equal(await themed('light', 'rgb(242, 244, 247)'), true);
  await fill('#home-model', 'test-alt', 'change');
  assert.equal(await ev('document.querySelector("#home-effort span").textContent'), '默认 · 高');
  await click('#home-effort');
  const slider = 'dialog[open] input[type=range]';
  await until(() => exists(slider), '首页打开推理强度');
  assert.equal(await ev(`document.querySelector('${slider}').max`), '2');
  assert.equal(await ev('parseFloat(getComputedStyle(document.querySelector(".vl-eff-handle")).transitionDuration) > 0'), true);
  await key('End', 35);
  assert.equal(await ev(`document.querySelector('${slider}').getAttribute('aria-valuetext')`), '最高');
  await shot('workspace-effort-light');
  await click('[data-eff-done]');
  const badNew = await post('/api/new', {q: '不创建这个对话', model:'test-alt', effort:'low'});
  assert.equal(badNew.status, 400);
  assert.deepEqual(await badNew.json(), {error:'effort'});
  assert.equal(await ev('document.querySelector("#home-mode").value'), 'text');
  const badMode = await post('/api/new', {q:'无效模式', mode:'other'});
  assert.equal(badMode.status, 400);
  assert.deepEqual(await badMode.json(), {error:'mode'});
  await fill('#home-mode', 'visual', 'change');
  const longPrompt = ['后台测试：用图解释三个状态', '这里是一段刻意写得很长的说明。'.repeat(12), '',
    'if (x < y && y > 0) {', '    const literal = "<b>不要解析</b>";', '    return x + 1;', '}', '末尾唯一词'].join('\n');
  await fill('#q', longPrompt);
  await click('#go');
  const slug = await until(() => ev(`document.querySelector('#pending') && location.pathname.split('/')[1]`), '进入新对话时已经生成');
  const askUrl = `/${slug}/api/ask`;
  const first = (await get(askUrl)).job;
  assert.equal(first.model, 'test-alt');
  assert.equal(first.effort, 'ultra');
  assert.equal(first.mode, 'visual');
  assert.equal(await ev('document.querySelector("#chat-mode").value'), 'visual');
  assert.equal(await themed('light', 'rgb(242, 244, 247)'), true);
  assert.equal(await ev('document.querySelector("[data-theme-select]").value'), 'light');
  assert.equal(first.state, 'running');
  assert.equal(first.q, longPrompt, '发给模型的仍是完整原文');
  const pendingPrompt = '#main .qa:has(#pending) > .prompt-box';
  const pendingToggle = pendingPrompt + ' .prompt-toggle';
  await until(() => exists(pendingToggle + ':not([hidden])'), '正在生成时长提问有可用的展开按钮');
  assert.ok(await hasText(pendingPrompt + ' .prompt-head', '我的提问'), '自己的提问有独立标签');
  const promptClipped = (selector) => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector + ' .prompt-preview')}); return el.scrollHeight > el.clientHeight + 1; })()`);
  assert.equal(await promptClipped(pendingPrompt), true, '多行代码默认只显示预览');
  await click(pendingToggle);
  assert.equal(await promptClipped(pendingPrompt), false, '展开后可看完整原文');
  assert.equal(await ev(`document.querySelector(${JSON.stringify(pendingPrompt + ' .q')}).textContent`), longPrompt, '保留缩进、换行和尖括号');
  await click(pendingToggle);
  assert.equal(await promptClipped(pendingPrompt), true, '长提问可以再次收起');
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
  const oldText = '#qa-after-steps .a-text';
  await until(() => exists(oldText + ' p'), '已保存的文字回答显示出来');
  assert.deepEqual(await ev(`Array.from(document.querySelector('${oldText} p').childNodes,
    n => n.nodeType === Node.TEXT_NODE ? n.textContent : [n.tagName, n.textContent])`), [
    ['STRONG', '术语（A）'], '是例子。', ['STRONG', '术语（B）'], '有解释。',
    ['STRONG', '术语（C）'], '是正文，引用', ['STRONG', '术语（D）'], '，再接正文。',
  ], '中文括号后紧贴正文时，每个术语各自加粗，解释保持普通文字');
  assert.equal(await ev(`document.querySelector('${oldText} p code').textContent`), '**不渲染（Q）**原样');
  assert.equal(await ev(`document.querySelector('${oldText} pre code').textContent`), '**不渲染（Q）**原样\n');
  assert.equal(await ev(`document.querySelector('${oldText} p:nth-of-type(2)').textContent`), '行内代码 **不渲染（Q）**原样，转义后 **标记（R）**保留。');
  assert.equal(await ev(`document.querySelector('${oldText} strong em').textContent`), '嵌套');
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
  const topic = JSON.parse(fs.readFileSync(path.join(data, slug, 'topic.json')));
  assert.equal(topic.title, '已经手动命名');
  assert.equal(topic.effort, 'ultra');
  const file = path.join(data, slug, 'data', 'qa', first.id + '.json');
  const saved = JSON.parse(fs.readFileSync(file));
  assert.equal(saved.model, 'test-alt');
  assert.equal(saved.effort, 'ultra');
  assert.equal(saved.mode, 'visual');
  assert.match(saved.blocks[0].md, /请求档位：ultra/);
  assert.equal(saved.blocks.length, 2);
  assert.equal(saved.id, finished.qa.id);

  await until(() => exists(`button[data-pin="${slug}"]`), '首页显示卡片控件');
  await until(() => exists(`a[href="/${slug}/"] p`), '首页显示问题摘要');
  const preview = await ev(`(()=>{
    const p = document.querySelector('a[href="/${slug}/"] p');
    return {text:p.textContent, height:p.closest('.proj').getBoundingClientRect().height, ellipsis:getComputedStyle(p).textOverflow};
  })()`);
  assert.equal(preview.ellipsis, 'ellipsis');
  assert.ok(preview.text.endsWith('…') && [...preview.text].length <= 73 && !preview.text.includes('末尾唯一词'));
  assert.ok(preview.height <= 108, '首页卡片应保持紧凑');
  await fill('#search', '末尾唯一词');
  assert.equal(await ev('document.querySelectorAll("#list .proj").length'), 1);
  await fill('#search', '');
  const mark = (id) => `button[data-color-key="${id}"]`;
  const savedMark = mark('saved:' + fixtureTopic.slug + ':' + fixtureQa.id + ':0');
  const cardColor = (selector) => ev(`document.querySelector(${JSON.stringify(selector)})?.closest('[data-vl-color]').dataset.vlColor`);
  const selectColor = async (selector, color) => {
    await click(selector);
    const swatch = `dialog[open] button[data-vl-color="${color}"]`;
    await until(() => exists(swatch), '打开卡片调色板');
    await click(swatch);
  };
  await selectColor(mark(slug), 'violet');
  await selectColor(savedMark, 'sky');
  assert.equal(await cardColor(mark(slug)), 'violet');
  assert.equal(await cardColor(savedMark), 'sky');
  assert.equal(await ev(`getComputedStyle(document.querySelector('a[href="/${slug}/"]')).borderInlineStartWidth`), '3px');
  await fill('#color-filter', 'violet', 'change');
  assert.equal(await ev('document.querySelectorAll("#list .proj").length'), 1);
  assert.equal(await exists(mark(slug)), true);
  await fill('#color-filter', 'unmarked', 'change');
  assert.equal(await exists(mark(slug)), false);
  await fill('#color-filter', '', 'change');
  await nav('/?check=theme-and-color');
  await until(() => ev('location.search === "?check=theme-and-color" && !!document.querySelector("#color-filter")'), '重开首页');
  assert.equal(await themed('light', 'rgb(242, 244, 247)'), true);
  assert.equal(await cardColor(mark(slug)), 'violet');
  assert.equal(await cardColor(savedMark), 'sky');
  await fill('[data-theme-select]', 'dark', 'change');
  assert.equal(await themed('dark', 'rgb(15, 20, 26)'), true);
  await shot('workspace-home-colors-dark');
  await selectColor(mark(slug), '');
  assert.equal(await cardColor(mark(slug)), '');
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
  assert.equal(await themed('dark', 'rgb(15, 20, 26)'), true);
  assert.equal(await ev('document.querySelector("#chat-effort span").textContent'), '最高');
  assert.match(await ev(`document.querySelector('#qa-${first.id} .qa-model')?.textContent`), /最高推理/);
  const savedPrompt = '#qa-' + first.id + ' .prompt-box';
  assert.equal(await promptClipped(savedPrompt), true, '保存后的长提问仍默认折叠');
  assert.ok(await ev(`(() => {
    const q = document.querySelector(${JSON.stringify(savedPrompt + ' .q')});
    const a = q.closest('.qa').querySelector('.a-text');
    return parseFloat(getComputedStyle(q).fontSize) < parseFloat(getComputedStyle(a).fontSize);
  })()`), '提问正文比回答正文小');
  if (screenshots) await ev(`document.querySelector(${JSON.stringify(savedPrompt)}).scrollIntoView({ block: 'start' })`);
  await shot('workspace-prompt-dark');
  await fill('#chat-model', 'test-default', 'change');
  assert.equal(await ev('document.querySelector("#chat-effort span").textContent'), '默认 · 中');
  const badAsk = await post(askUrl, {id:'invalid-effort', q:'test', prompt:'test', model:'test-default', effort:'ultra'});
  assert.equal(badAsk.status, 400);
  assert.deepEqual(await badAsk.json(), {error:'effort'});
  await click('#chat-effort');
  await key('Home', 36);
  assert.equal(await ev(`document.querySelector('${slider}').getAttribute('aria-valuetext')`), '低');
  await click('[data-eff-done]');
  await fill('#chat-mode', 'text', 'change');
  await fill('#ask-input', '测试恢复后切换模型和档位');
  await click('#btn-send');
  const second = await until(async () => { const {job} = await get(askUrl); return job.id !== first.id && job; }, '服务端启动第二个请求');
  assert.equal(second.model, 'test-default');
  assert.equal(second.effort, 'low');
  assert.equal(second.mode, 'text');
  await until(() => exists('#pending pre code'), 'Markdown 在生成中已经显示为代码块');
  await fill('#chat-mode', 'visual', 'change');
  await send('Page.reload');
  await until(() => exists('#pending pre code'), '刷新并切到图解偏好后仍按文字显示进行中的同一条回答');
  assert.equal(await ev('document.querySelector("#chat-mode").value'), 'visual');
  const secondDone = await until(async () => { const {job} = await get(askUrl); return job.state === 'done' && job; }, '第二个请求完成');
  assert.equal(secondDone.qa.effort, 'low');
  assert.equal(secondDone.qa.mode, 'text');
  assert.equal(secondDone.qa.blocks.length, 1);
  assert.match(secondDone.qa.blocks[0].md, /\{"t":"text","md":"保留在代码里的 JSON"\}/);
  const answer = '#qa-' + second.id;
  await until(() => exists(`${answer} .fm .katex`), '文字回答的独立公式已排版');
  assert.ok(await exists(`${answer} p .katex`), '行内公式已排版');
  assert.ok(await exists(`${answer} table`), '文字回答的表格已排版');
  assert.equal(await exists(`${answer} button[data-go=broken]`), false, '文字回答中的裸 HTML 不可变成控件');
  assert.equal(await ev(`document.querySelector('${answer} p code').textContent`), '\\(code\\)');
  assert.ok(await exists('#qa-' + first.id + ' .view-fig'), '切换后旧图仍在');
  assert.match(secondDone.qa.blocks[0].md, /请求档位：low/);
  await until(() => ev('!document.querySelector("#btn-send").hidden'), '页面恢复输入框');
  assert.equal(await ev('document.querySelector("#chat-effort span").textContent'), '低');
  await click('#chat-effort');
  await click('[data-eff-default]');
  assert.equal(await ev('document.querySelector("#chat-effort span").textContent'), '默认 · 中');
  await click('[data-eff-done]');
  await fill('#ask-input', '停止后恢复输入的测试');
  await click('#btn-send');
  const third = await until(async () => { const {job} = await get(askUrl); return job.id !== second.id && job; }, '服务端启动默认档位请求');
  assert.equal(third.effort, '');
  await until(() => exists('#btn-stop:not([hidden]):not(:disabled)'), '页面收到任务后可以停止');
  await click('#btn-stop');
  await until(async () => (await get(askUrl)).job.state === 'cancelled', '只在点停止时取消');
  await until(() => ev(`document.querySelector('#ask-input')?.value === '停止后恢复输入的测试'`), '停止后恢复输入');
  assert.equal(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith('.json')).length, 2);
  await shot('workspace-chat');
  await openNote(first.id);
  assert.equal(await valueOf(noteMode), 'visual');
  assert.equal(await valueOf(noteModel), 'test-default');
  assert.equal(await ev('document.querySelector("[data-note-effort] span").textContent'), '默认 · 中');
  await fill(noteMode, 'text', 'change');
  await fill(noteModel, 'test-alt', 'change');
  await click(noteEffort);
  assert.equal(await ev(`document.querySelector('${slider}').max`), '2');
  await key('End', 35);
  await click('[data-eff-done]');
  assert.equal(await valueOf('#chat-mode'), 'visual');
  assert.equal(await valueOf('#chat-model'), 'test-default');
  assert.equal(await ev('document.querySelector("#chat-effort span").textContent'), '默认 · 中');
  await fill(noteInput, '划选文字后用文字详解追问');
  await shot('workspace-note-desktop');
  await click(noteSend);
  const noteText = await until(async () => { const { job } = await get(askUrl); return job.id !== third.id && job.card && job; }, '备注选项随这次请求发送');
  assert.equal(noteText.mode, 'text');
  assert.equal(noteText.anchor.qa, first.id);
  assert.equal(noteText.anchor.text, '测试回答，使用 tes');
  assert.equal(noteText.model, 'test-alt');
  assert.equal(noteText.effort, 'ultra');
  await until(() => exists('#rail #pending pre code'), '侧栏文字回答流式显示');
  await fill(noteMode, 'visual', 'change');
  await until(() => exists('#rail .card.on .card-body table:not(#pending table)'), '侧栏文字详解显示完整 Markdown');
  assert.equal((await get(askUrl)).job.qa.mode, 'text');
  assert.equal(await valueOf(noteMode), 'visual');
  assert.equal(await valueOf(noteModel), 'test-alt');
  await click(noteMode);
  assert.equal(await ev('location.hash'), '', '操作备注选择器不会跳到独立备注页');
  await fill(noteInput, '同一备注用图解继续追问');
  await ev(`document.querySelector(${JSON.stringify(noteInput)}).focus()`);
  await key('Enter', 13);
  const noteVisual = await until(async () => { const { job } = await get(askUrl); return job.id !== noteText.id && job.state === 'done' && job.qa; }, 'Enter 提交并保存图解备注');
  assert.equal(noteVisual.mode, 'visual');
  assert.equal(noteVisual.thread, noteText.t);
  assert.equal(noteVisual.model, 'test-alt');
  assert.equal(noteVisual.effort, 'ultra');
  assert.equal(noteVisual.blocks[1].t, 'view');
  await until(() => exists('#rail .card.on .view-fig'), '侧栏显示图解');
  await nav('/older-topic/');
  await checkSticky(false);
  await send('Emulation.setDeviceMetricsOverride', {width:390,height:844,deviceScaleFactor:1,mobile:true});
  await nav('/');
  await until(() => exists('#home-model'), '移动端页面');
  assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'), true);
  await fill('[data-theme-select]', 'system', 'change');
  await send('Emulation.setEmulatedMedia', {features:[{name:'prefers-color-scheme', value:'light'},{name:'prefers-reduced-motion',value:'reduce'}]});
  await until(() => themed('light', 'rgb(242, 244, 247)'), '跟随系统变化到白天');
  await shot('workspace-mobile');
  await nav(`/${slug}/`);
  await until(() => exists('#chat-effort:not(:disabled)'), '移动端对话模型和推理强度可用');
  assert.equal(await ev(`(()=>{
    const box = document.querySelector('#chat-effort').getBoundingClientRect();
    return box.right <= innerWidth && box.left >= 0 && document.documentElement.scrollWidth <= innerWidth;
  })()`), true);
  assert.ok(await ev('document.querySelector("#crumbs").clientWidth >= 80'), '手机顶栏给对话名称保留宽度');
  await click('#chat-effort');
  assert.equal(await ev('parseFloat(getComputedStyle(document.querySelector(".vl-eff-handle")).transitionDuration)'), 0);
  await click('[data-eff-done]');
  await shot('workspace-chat-mobile');
  await nav('/older-topic/');
  await checkSticky(true);
  await send('Emulation.setDeviceMetricsOverride', {width:320,height:700,deviceScaleFactor:1,mobile:true});
  await nav('/?check=narrow');
  await until(() => ev('location.search === "?check=narrow" && !!document.querySelector(".vl-saved-card")'), '窄屏首页含收藏卡片');
  assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'), true);
  assert.equal(await ev('document.querySelector("#home-mode").value'), 'text');
  await fill('#q', '新对话默认文字');
  await click('#go');
  const textSlug = await until(() => ev('document.querySelector("#pending pre code") && location.pathname.split("/")[1]'), '新对话默认文字流式回答');
  const textAsk = `/${textSlug}/api/ask`;
  const textDone = await until(async () => { const { job } = await get(textAsk); return job.state === 'done' && job.qa; }, '文字首问保存');
  assert.equal(textDone.mode, 'text');
  assert.equal(await ev('document.querySelector("#chat-mode").value'), 'text');
  await until(() => exists(`[data-retell="${textDone.id}"]`), '文字首问已在网页显示复述按钮');
  await click(`[data-retell="${textDone.id}"]`);
  await until(() => exists('#chat-mode[hidden]'), '复述页固定图解');
  await fill('#ask-input', '这是我对概念的理解');
  await click('#btn-send');
  const retellDone = await until(async () => { const { job } = await get(textAsk); return job.id !== textDone.id && job.state === 'done' && job.qa; }, '文字回答可以开启并保存图解复述');
  assert.equal(retellDone.mode, 'visual');
  assert.equal(retellDone.retell.qa, textDone.id);
  await until(() => exists('[data-keep="' + retellDone.id + '"]'), '复述图仍可收藏');
  await click('[data-keep="' + retellDone.id + '"]');
  await until(async () => JSON.parse(fs.readFileSync(path.join(data, textSlug, 'data', 'qa', retellDone.id + '.json'))).blocks[1].kept, '复述图收藏已保存');
  await send('Emulation.setTouchEmulationEnabled', { enabled:true, maxTouchPoints:1 });
  await openNote(retellDone.id);
  assert.equal(await valueOf(noteMode), 'visual');
  await fill(noteMode, 'text', 'change');
  assert.ok(await ev(`${JSON.stringify([noteMode, noteModel, noteEffort, noteSend])}.every((sel) => {
    const b = document.querySelector(sel).getBoundingClientRect();
    return b.width > 0 && b.height >= 44 && b.left >= 0 && b.right <= innerWidth;
  })`), '320px 手机上备注选择器和发送按钮都能点到');
  await shot('workspace-note-mobile');
  await fill(noteInput, '复述中的划选追问可以单独切成文字');
  await click(noteSend);
  const retellNote = await until(async () => { const { job } = await get(textAsk); return job.id !== retellDone.id && job.card && job; }, '复述中的备注也使用显式选择的模式');
  assert.equal(retellNote.mode, 'text');
  assert.equal(retellNote.anchor.qa, retellDone.id);
  await until(() => exists('#rail #pending pre code'), '复述中的文字备注已经在卡片里流式显示');
  assert.ok(await hasText('#rail .prompt-box .prompt-head', '我的提问'), '手机上的备注也区分自己的提问与回答');
  await click('#crumbs [data-go=""]');
  assert.equal(await ev('!document.querySelector("#chat-mode").hidden && document.querySelector("#chat-mode").value === "text"'), true);
  const retellNoteDone = await until(async () => { const { job } = await get(textAsk); return job.id === retellNote.id && job.state === 'done' && job.qa; }, '离开复述页后，文字备注仍正常保存');
  assert.equal(retellNoteDone.mode, 'text');
  await until(() => exists('#btn-send:not([hidden]):not(:disabled)'), '回复保存后手机恢复发送按钮');
  assert.ok(await ev(`['#chat-mode', '#chat-model', '#chat-effort', '#btn-send'].every((sel) => {
    const b = document.querySelector(sel).getBoundingClientRect();
    return b.width > 0 && b.left >= 0 && b.right <= innerWidth;
  })`), '320px 手机上所有对话控件都在屏幕内');
  // 删除走实际的本机服务，但只在临时项目里验证；复述以即将被删的备注为原文。
  const branchSlug = 'delete-branches';
  const branchDir = path.join(data, branchSlug);
  const qaDir = path.join(branchDir, 'data', 'qa');
  const archiveDir = path.join(data, '_deleted', branchSlug + '-备注', 'qa');
  const anchor = (qa) => ({ qa, text: '测试原文', start: 0, end: 4 });
  fs.mkdirSync(qaDir, { recursive: true });
  fs.writeFileSync(path.join(branchDir, 'topic.json'), JSON.stringify({ ...fixtureTopic, slug: branchSlug }));
  for (const qa of [
    { id:'root' },
    { id:'parent', thread:'parent-note', anchor:anchor('root') },
    { id:'child', thread:'child-note', anchor:anchor('parent') },
    { id:'other', thread:'other-note', anchor:anchor('root') },
    { id:'recap', thread:'recap-page', retell:{ qa:'parent' }, blocks:fixtureQa.blocks },
  ]) fs.writeFileSync(path.join(qaDir, qa.id + '.json'), JSON.stringify({ at:fixtureTopic.createdAt, q:qa.id, blocks:[{ t:'text', md:'测试原文' }], ...qa }));
  const toc = (t) => `.toc [data-go="${t}"]`;
  const del = (t) => `.toc [data-del="${t}"]`;
  const active = (t) => exists(toc(t) + '.now');
  const present = (dir, id) => fs.existsSync(path.join(dir, id + '.json'));
  await send('Emulation.setTouchEmulationEnabled', { enabled:false });
  await send('Emulation.setDeviceMetricsOverride', {width:1600,height:900,deviceScaleFactor:1,mobile:false});
  await nav(`/${branchSlug}/`);
  await until(() => exists('#chat-effort:not(:disabled)'), '副对话测试项目已连接');
  assert.ok(await exists(del('parent-note')), '目录里直接提供副对话删除入口');
  assert.equal(await exists(`${del('')}, ${del('~r')}, ${del('recap-page')}`), false, '不在目录里删除主对话或独立复述');
  await click(toc('parent-note'));
  await click(toc('child-note'));
  await fill('#ask-input', '下级备注继续追问');
  await click('#btn-send');
  await until(() => exists('#main #pending'), '下级备注正在生成');
  assert.equal(await exists(`${del('parent-note')}, ${del('child-note')}`), false, '保护正在回答的分支及其上级');
  await click(del('other-note'));
  assert.equal(await exists(del('other-note') + '.arm'), true);
  assert.ok(present(qaDir, 'other'), '第一次点击不删数据');
  await click(del('other-note'));
  await until(() => present(archiveDir, 'other'), '不相关的备注移入归档');
  assert.equal(await active('child-note'), true, '删除其他分支不跳页');
  const followUp = await until(async () => {
    const { job } = await get(`/${branchSlug}/api/ask`);
    return job?.state === 'done' && job.qa;
  }, '删除其他分支没有打断下级追问');
  await until(() => exists(del('parent-note')), '回答结束后可删');
  await click(del('parent-note'));
  assert.equal(await ev(`document.querySelector(${JSON.stringify(del('parent-note'))}).textContent`), '连下面 1 条备注一起删');
  assert.equal(await active('child-note'), true, '确认前不离开正在看的分支');
  await shot('workspace-delete-note');
  await key('Escape', 27);
  assert.equal(await exists(del('parent-note') + '.arm'), false, 'Esc 取消确认');
  await click(del('parent-note'));
  await click(del('parent-note'));
  await until(() => active(''), '删除正在查看的分支后回到上级');
  await until(() => ['parent', 'child', followUp.id].every((id) => present(archiveDir, id) && !present(qaDir, id)), '分支内的问答全部归档');
  assert.equal((await get(`/${branchSlug}/api/ask`)).job, null, '已归档的回答不再从任务缓存返回');
  await nav(`/${branchSlug}/?check=after-delete`);
  await until(() => active(''), '归档后重新打开项目');
  assert.equal(await exists(`${toc('parent-note')}, ${toc('child-note')}, ${toc('other-note')}`), false);
  assert.ok(present(qaDir, 'root') && await exists(toc('recap-page')), '主对话和独立复述保留');
  const recap = JSON.parse(fs.readFileSync(path.join(qaDir, 'recap.json')));
  assert.equal(recap.blocks[0].kept, fixtureQa.blocks[0].kept, '收藏的思维模型保留');
  await nav(`/${fixtureTopic.slug}/?check=scroll`);
  await until(() => exists('#btn-send:not(:disabled)'), '流式滚动测试项目已连接');
  await fill('#chat-mode', 'text', 'change');
  fs.writeFileSync(deadlineFlag, '');
  await fill('#ask-input', '流式阅读位置测试');
  await click('#btn-send');
  const inStream = (body) => ev(`(()=>{const box = document.querySelector('#stream-scroll'); ${body}})()`);
  const scrollY = () => inStream('return box.scrollTop');
  await until(() => hasText('#pending', '第一批文字'), '长回答的第一批文字已显示');
  await nap(fastDeadlineMs + 100);
  fs.unlinkSync(deadlineFlag);
  const resumeUrl = `/${fixtureTopic.slug}/api/ask`;
  assert.equal((await get(resumeUrl)).job?.state, 'running', '超过原来的五分钟总时限，回答仍在生成');
  const before = await inStream('box.scrollTop = box.scrollHeight - box.clientHeight - 40; return box.scrollTop');
  fs.writeFileSync(path.join(data, '_scroll-next'), '');
  await until(() => hasText('#pending', '第二批文字'), '长回答的第二批文字已显示');
  assert.ok(Math.abs(await scrollY() - before) < 2, '距离底部 40px 时，流式更新也不抢阅读位置');
  const remaining = await inStream('return box.scrollHeight - box.clientHeight - box.scrollTop');
  assert.ok(remaining > 200, '有新内容可以继续往下读');
  await send('Input.dispatchMouseEvent', {type:'mouseWheel', x:800, y:450, deltaX:0, deltaY:remaining - 40});
  const afterWheel = await until(() => inStream('return box.scrollHeight - box.clientHeight - box.scrollTop < 80 && box.scrollTop'), '生成中仍能用滚轮往下滚');
  assert.ok(afterWheel > before + 100, '手动滚到后面的内容');
  fs.writeFileSync(path.join(data, '_scroll-done'), '');
  await until(() => hasText('.qa:last-child:not(:has(#pending)) .a', '完成后的文字'), '长回答完成并显示保存后的文字');
  assert.ok(Math.abs(await scrollY() - afterWheel) < 2, '回答完成重新排版时也不抢阅读位置');
  await fill('#ask-input', '回答中断回归测试');
  await click('#btn-send');
  const failedAnswer = await until(async () => {
    const { job } = await get(resumeUrl);
    return job?.state === 'failed' && job;
  }, '模型限流后没有自动重新发起回答');
  assert.equal(failedAnswer.error, 'rate_limited');
  assert.equal(failedAnswer.qa.interrupted, true);
  await nav('/');
  await nav(`/${fixtureTopic.slug}/?check=resume`);
  await until(() => exists('#btn-send[aria-label="继续上次回答"]:not(:disabled)'), '刷新后可继续上次未完成的回答');
  assert.equal(await ev(`document.querySelector('#ask-input').value`), '');
  await ev(`document.querySelector('#ask-input').focus()`);
  await key('Enter', 13);
  const resumed = await until(async () => {
    const { job } = await get(resumeUrl);
    return job?.id === failedAnswer.id && job.state === 'done' && job;
  }, '空输入按 Enter，继续原回答');
  assert.ok(resumed.rev > failedAnswer.rev, '同一次回答的版本向前移动');
  assert.equal(resumed.qa.interrupted, undefined);
  assert.equal(resumed.qa.at, failedAnswer.qa.at);
  const partialText = failedAnswer.qa.blocks[0].md;
  assert.equal(resumed.qa.blocks[0].md, partialText + '\n```\n\n## 第二段：接着回答');
  await until(() => hasText('#qa-' + failedAnswer.id + ' .a', '第二段：接着回答'), '同一条问答显示续写正文');
  assert.equal(await ev(`[...document.querySelectorAll('.qa .q')].filter(q => q.textContent.startsWith('回答中断回归测试')).length`), 1, '没有重复的问答');
  const resumeEndpoint = resumeUrl.replace(/ask$/, 'resume');
  const repeat = await post(resumeEndpoint, { id: failedAnswer.id, rev: failedAnswer.rev });
  assert.deepEqual((await repeat.json()).job, resumed, '重复提交只接回现有任务');
  assert.equal('prompt' in failedAnswer, false, '原始请求不随状态发给浏览器');

  await openNote(resumed.id);
  await fill(noteMode, 'visual', 'change');
  await fill(noteModel, 'test-alt', 'change');
  await click(noteEffort);
  await fill(slider, '0');
  await click('[data-eff-done]');
  await fill(noteInput, '图解中断回归测试');
  await click(noteSend);
  const failedNote = await until(async () => {
    const { job } = await get(resumeUrl);
    return job?.id !== resumed.id && job?.state === 'failed' && job;
  }, '侧栏的图解回答中断');
  assert.equal(failedNote.effort, 'high');
  assert.deepEqual(failedNote.qa.blocks, [{ t: 'text', md: '图解中已经收到的说明。' }], '不保存半张图');
  const noteContinue = '#rail .card.on button[data-resume]';
  await until(() => exists(noteContinue), '备注框可直接继续');
  assert.equal(await exists('#btn-send[data-resume]'), false, '在主对话里不会误继续备注');
  await fill(noteMode, 'text', 'change');
  await fill(noteModel, 'test-default', 'change');
  await click(noteContinue);
  const continuedNote = await until(async () => {
    const { job } = await get(resumeUrl);
    return job?.id === failedNote.id && job.state === 'done' && job;
  }, '备注用原模型、档位和图解模式完成续写');
  assert.deepEqual(continuedNote.qa.anchor, failedNote.qa.anchor);
  assert.deepEqual(continuedNote.qa.blocks[0], failedNote.qa.blocks[0]);
  assert.equal(continuedNote.qa.blocks[1].title, '续写补上的图');
  await until(() => exists('#rail .card.on .view-fig'), '侧栏仍在同一条问答显示补上的图');

  async function failEmpty() {
    await fill('#ask-input', '空回答中断回归测试');
    await click('#btn-send');
    const job = await until(async () => {
      const { job } = await get(resumeUrl);
      return job?.state === 'failed' && job;
    }, '未收到内容就失败');
    assert.equal(job.qa, undefined);
    await until(() => exists('#btn-send[data-resume]'), '没收到内容也能手动重试');
    return job;
  }
  const failedEmpty = await failEmpty();
  fs.writeFileSync(path.join(data, '_answer-retry'), '');
  await click('#btn-send');
  await until(async () => {
    const { job } = await get(resumeUrl);
    return job?.id === failedEmpty.id && job.state === 'done' && job.qa.blocks[0].md === '空回答重试成功。';
  }, '没有已保存内容时重试原问题');
  fs.unlinkSync(path.join(data, '_answer-retry'));
  await until(() => hasText('#qa-' + failedEmpty.id + ' .a', '空回答重试成功'), '重答的内容出现在页面');
  const failedWithDraft = await failEmpty();
  await fill('#ask-input', '失败后问一个新问题');
  await ev(`document.querySelector('#ask-input').focus()`);
  await key('Enter', 13);
  await until(async () => {
    const { job } = await get(resumeUrl);
    return job?.q === '失败后问一个新问题' && job.id !== failedWithDraft.id;
  }, '输入新问题后按 Enter 不会续写旧问题');
  const savedUrl = `/${savedSlug}/api/ask`;
  assert.equal((await get(savedUrl)).job, null, '已保存的中断回答没有缓存任务');
  await nav(`/${savedSlug}/`);
  const inlineContinue = `#qa-${savedVisual.id} button[data-continue]:not(:disabled)`;
  await until(() => exists(inlineContinue), '已保存的图解中断后显示可点击的继续按钮');
  await fill('#ask-input', '暂时不发送的草稿');
  await click(inlineContinue);
  await until(async () => {
    const { job } = await get(savedUrl);
    return job?.id === savedVisual.id && job.state === 'done' && job.qa;
  }, '点击继续后接着补图，而不是创建新问答');
  const readSaved = (id) => JSON.parse(fs.readFileSync(path.join(savedDir, id + '.json')));
  const updatedVisual = readSaved(savedVisual.id);
  assert.equal(updatedVisual.at, savedVisual.at);
  assert.equal(updatedVisual.interrupted, undefined);
  assert.deepEqual(updatedVisual.blocks.slice(0, 2), savedVisual.blocks);
  assert.equal(updatedVisual.blocks[2].title, '续写补上的图');
  assert.equal(await valueOf('#ask-input'), '暂时不发送的草稿');
  await fill('#ask-input', '');
  await until(() => exists('#btn-send[data-resume]:not(:disabled)'), '已保存的最近中断回答可用输入框继续');
  assert.ok(await ev(`getComputedStyle(document.querySelector('#btn-send .continue-label')).display !== 'none'`), '发送按钮明确显示「继续」');
  await ev(`document.querySelector('#ask-input').focus()`);
  await key('Enter', 13);
  await until(async () => {
    const { job } = await get(savedUrl);
    return job?.id === savedText.id && job.state === 'done';
  }, '空框按 Enter，继续另一个已保存的中断回答');
  assert.match(readSaved(savedText.id).blocks[0].md, /## 第二段：接着回答/);
  assert.deepEqual(fs.readdirSync(savedDir).sort(), [savedText.id + '.json', savedVisual.id + '.json'].sort());
  await until(() => hasText(`#qa-${savedText.id} .a`, '第二段：接着回答'), '续写后原回答显示新增内容');
  assert.equal(await exists('[data-continue], #btn-send[data-resume]'), false, '续写完成后不再显示继续入口');
  assert.deepEqual(browserErrors, []);
  console.log('通过：分步图吸顶、翻步位置、流式阅读位置、Markdown 与图解、模式恢复、划选追问、目录删除、复述与收藏、模型档位、主题、卡片、重命名、后台生成、回答无总时限、中断后继续（包括已保存的回答）、停止和移动端。');
} finally {
  ws?.close();
  await Promise.all([shut(browser), shut(server)]);
  fs.rmSync(tmp, { recursive: true, force: true });
}
