(() => {
  'use strict';
  const temporary = new Map();
  const read = (key) => { if (temporary.has(key)) return temporary.get(key); try { return localStorage.getItem('vl.' + key) || ''; } catch { return ''; } };
  const write = (key, value) => { try { localStorage.setItem('vl.' + key, value); temporary.delete(key); } catch { temporary.set(key, value); } };
  const request = async (url, body, method = 'POST') => {
    const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error('request');
    return response.json();
  };
  function edit(title, label, initial, { max, placeholder = '', save, invalid }) {
    const dialog = document.createElement('dialog');
    dialog.className = 'vl-dialog';
    dialog.setAttribute('aria-labelledby', 'vl-dialog-title');
    dialog.innerHTML = '<form><h2 id="vl-dialog-title"></h2><label><span></span><input autofocus required></label>' +
      '<p class="vl-error" role="alert" hidden></p><div class="vl-dialog-actions"><button type="button">取消</button><button type="submit">保存</button></div></form>';
    const form = dialog.querySelector('form');
    const input = dialog.querySelector('input');
    const submit = form.querySelector('[type=submit]');
    const error = form.querySelector('.vl-error');
    dialog.querySelector('h2').textContent = title;
    dialog.querySelector('label span').textContent = label;
    input.value = initial;
    input.maxLength = max;
    input.placeholder = placeholder;
    form.querySelector('[type=button]').onclick = () => dialog.close();
    form.onsubmit = async (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value || invalid?.(value)) { error.textContent = '输入的内容不符合格式。'; error.hidden = false; return; }
      submit.disabled = true;
      try { await save(value); dialog.close(); }
      catch { error.textContent = '没能保存，请再试一次。'; error.hidden = false; submit.disabled = false; }
    };
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
    input.select();
  }
  const effortNames = new Map(Object.entries({ none: '不推理', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '很高', max: '极高', ultra: '最高' }));
  const effortName = (id) => effortNames.get(id) || id;
  const theme = document.querySelector('[data-theme-select]');
  if (theme && window.VibeTheme) {
    const syncTheme = () => { theme.value = VibeTheme.get(); };
    addEventListener('vl-theme', syncTheme);
    theme.addEventListener('change', () => VibeTheme.set(theme.value));
    syncTheme();
  }
  function panel(title) {
    const dialog = document.createElement('dialog');
    dialog.className = 'vl-dialog vl-panel';
    dialog.setAttribute('aria-label', title);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    return dialog;
  }
  function chooseEffort(levels, selected, defaultEffort, change) {
    const dialog = panel('推理强度');
    dialog.innerHTML = '<h2>推理强度</h2><p class="vl-panel-note">档位越高，通常需要更长的回答时间。</p>' +
      '<div class="vl-eff-scale"><span class="vl-eff-track" aria-hidden="true"></span><span class="vl-eff-fill" aria-hidden="true"></span><span class="vl-eff-handle" aria-hidden="true"></span>' +
      '<input type="range" min="0" step="1" aria-label="推理强度档位"></div>' +
      '<div class="vl-eff-labels"><span></span><output></output><span></span></div>' +
      '<div class="vl-dialog-actions"><button type="button" data-eff-default>使用默认</button><button type="button" data-eff-done>完成</button></div>';
    const input = dialog.querySelector('input');
    const scale = dialog.querySelector('.vl-eff-scale');
    const labels = dialog.querySelector('.vl-eff-labels');
    const reset = dialog.querySelector('[data-eff-default]');
    input.max = levels.length - 1;
    input.value = Math.max(0, levels.indexOf(selected || defaultEffort));
    labels.firstElementChild.textContent = effortName(levels[0]);
    labels.lastElementChild.textContent = levels.length > 1 ? effortName(levels.at(-1)) : '';
    function paint() {
      const level = effortName(levels[Number(input.value)]);
      scale.style.setProperty('--eff-pos', (levels.length === 1 ? 50 : Number(input.value) * 100 / Number(input.max)) + '%');
      labels.querySelector('output').textContent = selected ? level : '默认' + (defaultEffort ? ' · ' + effortName(defaultEffort) : '');
      input.setAttribute('aria-valuetext', level);
      reset.disabled = !selected;
    }
    input.addEventListener('input', () => { selected = levels[Number(input.value)]; change(selected); paint(); });
    // 点击滑块当前所在的点，也可以显式把「默认」改成该档位。
    input.addEventListener('pointerup', () => { if (!selected) { selected = levels[Number(input.value)]; change(selected); paint(); } });
    reset.onclick = () => { selected = ''; change(''); input.value = Math.max(0, levels.indexOf(defaultEffort)); paint(); input.focus(); };
    dialog.querySelector('[data-eff-done]').onclick = () => dialog.close();
    paint();
    dialog.showModal();
    input.focus();
  }
  let catalog = { current: '', models: [], custom: false };
  let catalogRequest;
  function loadCatalog() {
    return catalogRequest ??= fetch('/api/chat-models', { cache: 'no-store' }).then((r) => {
      if (!r.ok) throw new Error('models');
      return r.json();
    }).then((info) => { catalog = info; }).catch(() => { catalog.custom = true; });
  }
  function modelPicker(select, button, key, projectModel = '', projectEffort = '') {
    // 备注里的选择只留在打开的卡片里，不写主对话的偏好。
    const memory = key == null ? new Map() : null;
    const load = (name) => memory ? memory.get(name) : read(name);
    const save = (name, value) => memory ? memory.set(name, value) : write(name, value);
    let current = load(key) || projectModel;
    const manual = ':manual';
    if (current === ':default') current = '';
    function active() {
      const id = current || catalog.current;
      const entry = catalog.models.find((m) => m.id === id);
      const levels = entry?.efforts || [];
      const effortKey = 'effort.' + key + '.' + id;
      const saved = load(effortKey);
      const level = saved || (current === projectModel ? projectEffort : '');
      const defaultEffort = (!current && catalog.currentEffort) || entry?.defaultEffort;
      return { effortKey, levels, selected: levels.includes(level) ? level : '', defaultEffort };
    }
    function paintEffort() {
      const { levels, selected, defaultEffort } = active();
      const text = selected ? effortName(selected) : defaultEffort ? '默认 · ' + effortName(defaultEffort) : '默认';
      button.querySelector('span').textContent = text;
      button.setAttribute('aria-label', '推理强度：' + text);
      button.disabled = !levels.length;
      button.title = levels.length ? '调整推理强度' : '此模型未提供可选档位，使用 Codex 默认设置';
      const index = levels.indexOf(selected || defaultEffort);
      const bars = index < 0 || levels.length < 2 ? 1 : 1 + Math.round(index * 3 / (levels.length - 1));
      button.querySelectorAll('svg rect').forEach((bar, i) => bar.classList.toggle('on', i < bars));
    }
    function paint() {
      select.replaceChildren(new Option(catalog.current ? '默认 · ' + catalog.current : 'Codex 默认', ''));
      const models = new Map(catalog.models.map((m) => [m.id, m.name]));
      if (current && !models.has(current)) models.set(current, current);
      for (const [id, name] of models) select.add(new Option(name, id));
      if (catalog.custom) select.add(new Option('输入模型 ID…', manual));
      select.value = current;
      select.title = current || catalog.current || '选择模型';
      paintEffort();
    }
    select.onchange = () => {
      if (select.value !== manual) {
        current = select.value;
        // 空值表示显式选择默认，而不是回退到这个项目创建时用的模型。
        save(key, current || ':default');
        paint();
        return;
      }
      paint();
      edit('选择自定义模型', '供应商提供的模型 ID', '', {
        max: 120, placeholder: '例如 provider/model',
        invalid: (id) => !/^[A-Za-z0-9][A-Za-z0-9._/:+-]{0,119}$/.test(id),
        save: (value) => { current = value; save(key, value); paint(); },
      });
    };
    button.onclick = () => {
      const { effortKey, levels, selected, defaultEffort } = active();
      if (levels.length) chooseEffort(levels, selected, defaultEffort, (effort) => {
        save(effortKey, effort || ':default');
        paintEffort();
      });
    };
    paint();
    loadCatalog().then(paint);
    return () => ({ model: current, effort: active().selected });
  }
  const colors = new Map([['', '无颜色'], ['rose', '玫红'], ['amber', '琥珀'], ['mint', '薄荷'], ['sky', '天蓝'], ['violet', '紫罗兰']]);
  function chooseColor(selected, change, restoreFocus) {
    const dialog = panel('卡片颜色');
    dialog.innerHTML = '<h2>卡片颜色</h2><div class="vl-palette"></div>';
    const list = dialog.querySelector('.vl-palette');
    for (const [color, name] of colors) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.vlColor = color;
      button.setAttribute('aria-pressed', String(color === selected));
      const dot = document.createElement('i');
      dot.setAttribute('aria-hidden', 'true');
      button.append(dot, name);
      list.append(button);
      button.onclick = () => { change(color); dialog.close(); };
    }
    dialog.addEventListener('close', restoreFocus, { once: true });
    dialog.showModal();
    list.querySelector('[aria-pressed=true]')?.focus();
  }
  window.VibeControls = {
    read, write, modelPicker, effortName, colors, chooseColor,
    rename: (slug, title, done) => edit('重命名对话', '对话名称', title, { max: 80, save: async (name) => {
      const value = await request('/' + encodeURIComponent(slug) + '/api/topic', { title: name }, 'PATCH');
      done(value.topic);
    } }),
  };
})();
