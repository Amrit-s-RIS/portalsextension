/* Only for opening options.html or test/mock.html as a plain file outside the extension.
   Inside the extension chrome.storage exists and this does nothing. */
(() => {
  if (globalThis.chrome && globalThis.chrome.storage) return;
  const listeners = [];
  const area = name => ({
    get(keys, cb) {
      const all = JSON.parse(localStorage.getItem('ppShim:' + name) || '{}');
      const list = keys == null ? Object.keys(all) : typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const out = {};
      for (const k of list) if (k in all) out[k] = all[k];
      setTimeout(() => cb && cb(out), 0);
    },
    set(items, cb) {
      const all = JSON.parse(localStorage.getItem('ppShim:' + name) || '{}');
      const changes = {};
      for (const [k, v] of Object.entries(items)) { changes[k] = { oldValue: all[k], newValue: v }; all[k] = v; }
      localStorage.setItem('ppShim:' + name, JSON.stringify(all));
      setTimeout(() => { cb && cb(); listeners.forEach(fn => fn(changes, name)); }, 0);
    },
  });
  // Other tabs (options page <-> mock page) see changes too
  addEventListener('storage', e => {
    if (!e.key || !e.key.startsWith('ppShim:') || !e.newValue) return;
    const name = e.key.slice(7), now = JSON.parse(e.newValue), was = JSON.parse(e.oldValue || '{}');
    const changes = {};
    for (const k of Object.keys(now)) if (JSON.stringify(now[k]) !== JSON.stringify(was[k])) changes[k] = { oldValue: was[k], newValue: now[k] };
    listeners.forEach(fn => fn(changes, name));
  });
  globalThis.chrome = Object.assign(globalThis.chrome || {}, {
    storage: { sync: area('sync'), local: area('local'), onChanged: { addListener: fn => listeners.push(fn) } },
    runtime: {
      lastError: undefined,
      getManifest: () => ({ version: 'dev' }),
      sendMessage(msg) {
        if (msg && msg.type === 'openOptions') {
          const here = location.pathname.includes('/test/') ? '../extension/options.html' : 'options.html';
          window.open(here, '_blank');
        }
      },
    },
  });
})();
