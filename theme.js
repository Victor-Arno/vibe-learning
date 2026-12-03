// 在页面样式加载前恢复主题，导航到另一段对话时不闪回系统色。
(() => {
  const key = 'vl.theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const read = () => {
    try { return localStorage.getItem(key); } catch { return ''; }
  };
  const normalize = (v) => v === 'light' || v === 'dark' ? v : 'system';
  let choice = normalize(read());
  function apply() {
    document.documentElement.dataset.theme = choice === 'system' ? (system.matches ? 'dark' : 'light') : choice;
    window.dispatchEvent(new Event('vl-theme'));
  }
  window.VibeTheme = {
    get: () => choice,
    set(value) {
      choice = normalize(value);
      try { localStorage.setItem(key, choice); } catch { /* 当前页面仍可切换 */ }
      apply();
    },
  };
  system.addEventListener('change', apply);
  addEventListener('storage', (e) => { if (e.key === key || e.key === null) { choice = normalize(read()); apply(); } });
  addEventListener('pageshow', (e) => { if (e.persisted) { choice = normalize(read()); apply(); } });
  apply();
})();
