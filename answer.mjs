// 浏览器用它预览流式内容，服务用同一套规则保存最终回答。
export const VIEW_KINDS = ['draw', 'steps', 'tree', 'web', 'flow', 'compare', 'cause', 'analogy', 'layers', 'instance', 'timeline', 'scale', 'formula'];

export const ANSWER_MODES = ['text', 'visual'];

export function scan(text) {
  const objs = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let escp = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (escp) escp = false;
      else if (ch === '\\') escp = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { if (depth > 0) inStr = true; continue; }
    if (ch === '{') { if (depth === 0) start = i; depth++; }
    else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0) { try { objs.push(JSON.parse(text.slice(start, i + 1))); } catch { /* 坏的一行跳过 */ } start = -1; }
    }
  }
  return { objs, tail: depth > 0 ? start : -1 };
}

export function toBlocks(objs, raw) {
  const blocks = [];
  for (const o of objs) {
    if (!o || typeof o !== 'object') continue;
    if (o.t === 'text' && typeof o.md === 'string' && o.md.trim()) blocks.push({ t: 'text', md: String(o.md) });
    else if (o.t === 'view' && VIEW_KINDS.includes(o.kind)) blocks.push(o);
    else if (o.t === 'saved' && typeof o.path === 'string' && o.path.trim()) blocks.push({ t: 'saved', path: String(o.path), note: String(o.note || '') });
  }
  if (!blocks.length && typeof raw === 'string' && raw.trim()) blocks.push({ t: 'text', md: String(raw).trim() });
  return blocks;
}

// 接在原文后面；先关掉中断时没写完的顶层代码围栏，免得新段落被当作代码。
export function joinMarkdown(before, after) {
  let fence = '';
  for (const line of before.split(/\r?\n/)) {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!match) continue;
    const [, marker, suffix] = match;
    if (fence) {
      if (marker[0] === fence[0] && marker.length >= fence.length && !suffix.trim()) fence = '';
    } else if (marker[0] === '~' || !suffix.includes('`')) fence = marker;
  }
  return before + (fence ? '\n' + fence : '') + '\n\n' + after.replace(/^(?:[ \t]*\r?\n)+/, '');
}
