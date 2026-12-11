(() => {
  'use strict';
  const C = globalThis.PPCalc;
  const D = globalThis.PPDefaults;
  const $ = id => document.getElementById(id);

  const ROLE_HELP = {
    cls: 'Class name', name: 'Assignment name', category: 'Category', score: 'Score earned',
    max: 'Points possible', percent: '% column', weight: 'Assignment weight',
    catWeight: 'Category weight', term: 'Term', date: 'Due date',
  };

  const fieldsBox = $('fields');
  for (const role of D.FIELD_ROLES) {
    const label = document.createElement('label');
    fieldsBox.append(label);
    const span = document.createElement('span');
    const small = document.createElement('small');
    small.textContent = role;
    span.append(ROLE_HELP[role] || role, small);
    const input = document.createElement('input');
    input.id = `f_${role}`;
    input.placeholder = 'auto';
    input.spellcheck = false;
    label.append(span, input);
  }

  const setStatus = (el, text, ok) => { el.textContent = text; el.className = 'status ' + (ok ? 'ok' : 'err'); };

  const parseRules = () => {
    let rules;
    try { rules = JSON.parse($('rules').value); }
    catch (e) { return { errors: [`Not valid JSON: ${e.message}`] }; }
    return { rules, errors: C.validateRules(rules) };
  };

  const check = () => {
    const { errors } = parseRules();
    $('rules').classList.toggle('bad', errors.length > 0);
    if (errors.length) setStatus($('rulesStatus'), errors.join('\n'), false);
    else setStatus($('rulesStatus'), 'Rules look valid.', true);
    $('save').disabled = errors.length > 0;
    return errors.length === 0;
  };

  const show = s => {
    $('rules').value = JSON.stringify(s.rules, null, 2);
    $('missingAsZero').checked = s.missingAsZero !== false;
    for (const r of document.querySelectorAll('input[name=method]')) r.checked = r.value === (s.method === 'percent' ? 'percent' : 'points');
    for (const role of D.FIELD_ROLES) $(`f_${role}`).value = (s.fields && s.fields[role]) || '';
    check();
  };

  chrome.storage.sync.get('settings', r => {
    const s = r && r.settings;
    const st = D.readStoredSettings(s);
    show(st);
    if (st.rulesJson) $('rules').value = st.rulesJson; // your exact text, order and formatting kept
    check();
    if (st.orderLost) setStatus($('saveStatus'), 'Saved by an older version: check the weight order above, then click Save.', false);
    else if (st.source === 'upgraded') setStatus($('saveStatus'), 'Your saved rules were an older copy of the built-in rules, so the current built-in rules are shown and used.', true);
    else setStatus($('saveStatus'), st.source === 'saved' ? 'Using your edited rules. Reset to syllabus defaults to get built-in updates again.'
      : 'Using the built-in rules. They update when the extension is updated.', true);
  });

  $('rules').addEventListener('input', check);
  $('format').addEventListener('click', () => {
    const { rules, errors } = parseRules();
    if (rules !== undefined && !errors.some(e => e.startsWith('Not valid JSON'))) $('rules').value = JSON.stringify(rules, null, 2);
    check();
  });
  $('reset').addEventListener('click', () => {
    if (!confirm('Replace the rules in the box with the 2026-27 syllabus defaults? (Not saved until you click Save.)')) return;
    $('rules').value = JSON.stringify(D.DEFAULT_RULES, null, 2);
    check();
  });

  $('save').addEventListener('click', () => {
    if (!check()) return;
    const fields = {};
    for (const role of D.FIELD_ROLES) {
      const v = $(`f_${role}`).value.trim();
      if (v) fields[role] = v;
    }
    // Unchanged built-in rules are saved as "use built-in", so later fixes still reach you. Edited rules are
    // saved as text: chrome.storage would hand objects back with keys sorted, losing the weight order.
    const builtIn = D.sameAsDefaults(parseRules().rules);
    const method = (document.querySelector('input[name=method]:checked') || {}).value === 'percent' ? 'percent' : 'points';
    const settings = builtIn ? { useDefaults: true, missingAsZero: $('missingAsZero').checked, method, fields }
      : { rulesJson: $('rules').value, missingAsZero: $('missingAsZero').checked, method, fields };
    chrome.storage.sync.set({ settings }, () => {
      const err = chrome.runtime && chrome.runtime.lastError;
      if (err) setStatus($('saveStatus'), `Couldn't save: ${err.message}`, false);
      else setStatus($('saveStatus'), builtIn ? 'Saved, using the built-in rules (they update with the extension).'
        : 'Saved your edited rules. Open PlusPortals tabs update right away.', true);
    });
  });
})();
