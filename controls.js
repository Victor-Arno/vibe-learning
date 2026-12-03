(() => {
  'use strict';
  const read = (key) => { try { return localStorage.getItem('vl.' + key) || ''; } catch { return ''; } };
  const write = (key, value) => { try { localStorage.setItem('vl.' + key, value); } catch { /* 页面仍然可以操作 */ } };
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
  function modelPicker(select, key, projectModel = '') {
    let current = read(key) || projectModel;
    let catalog = { current: '', models: [], custom: false };
    const manual = ':manual';
    function paint() {
      select.replaceChildren(new Option(catalog.current ? '默认 · ' + catalog.current : 'Codex 默认', ''));
      const models = new Map(catalog.models.map((m) => [m.id, m.name]));
      if (current && !models.has(current)) models.set(current, current);
      for (const [id, name] of models) select.add(new Option(name, id));
      if (catalog.custom) select.add(new Option('输入模型 ID…', manual));
      select.value = current;
      select.title = current || catalog.current || '选择模型';
    }
    select.onchange = () => {
      if (select.value !== manual) {
        current = select.value;
        // 空值表示显式选择默认，而不是回退到这个项目创建时用的模型。
        write(key, current || ':default');
        paint();
        return;
      }
      paint();
      edit('选择自定义模型', '供应商提供的模型 ID', '', {
        max: 120, placeholder: '例如 provider/model',
        invalid: (id) => !/^[A-Za-z0-9][A-Za-z0-9._/:+-]{0,119}$/.test(id),
        save: (value) => { current = value; write(key, value); paint(); },
      });
    };
    if (current === ':default') current = '';
    paint();
    fetch('/api/chat-models', { cache: 'no-store' }).then((r) => r.ok ? r.json() : Promise.reject())
      .then((info) => { catalog = info; paint(); }).catch(() => { catalog.custom = true; paint(); });
    return () => current;
  }
  window.VibeControls = {
    read, write, modelPicker,
    rename: (slug, title, done) => edit('重命名对话', '对话名称', title, { max: 80, save: async (name) => {
      const value = await request('/' + encodeURIComponent(slug) + '/api/topic', { title: name }, 'PATCH');
      done(value.topic);
    } }),
  };
})();
