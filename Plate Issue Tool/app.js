(function () {
  'use strict';

  const API = window.AppConfig.apiBaseUrl + '/plate-issue';
  const $ = (id) => document.getElementById(id);
  const TOKEN = 'plateIssue.token';
  const STORE = 'plateIssue.store';

  const state = { session: null, store: null, job: null, form: null, history: [] };

  // ── small helpers ─────────────────────────────────────────────────────────

  /** h('div.card', { onclick }, child, 'text', …) — text is never parsed as HTML. */
  function h(spec, props, ...children) {
    const [tag, ...classes] = spec.split('.');
    const el = document.createElement(tag || 'div');
    if (classes.length) el.className = classes.join(' ');
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }

  function show(el, text, kind) {
    el.hidden = !text;
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const x = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
    return [x.slice(0, 8), x.slice(8, 12), x.slice(12, 16), x.slice(16, 20), x.slice(20)].join('-');
  }

  const plates = (n) => n + (n === 1 ? ' plate' : ' plates');
  const dateText = (iso) => (iso ? iso.slice(8, 10) + '-' + iso.slice(5, 7) + '-' + iso.slice(0, 4) : '');
  const timeText = (iso) => (iso ? iso.slice(11, 16) : '');

  async function api(path, options) {
    const opts = options || {};
    let res;
    try {
      res = await fetch(API + path, {
        method: opts.body || opts.method ? opts.method || 'POST' : 'GET',
        headers: {
          ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
          ...(localStorage.getItem(TOKEN) ? { Authorization: 'Bearer ' + localStorage.getItem(TOKEN) } : {}),
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch (_) {
      throw Object.assign(new Error('No connection to the server. Check the internet and try again.'), { unsure: true });
    }
    if (res.ok) return opts.blob ? res.blob() : res.json();
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/auth/login') {
      localStorage.removeItem(TOKEN);
      showLogin('Please sign in again.');
    }
    throw Object.assign(new Error(data.error || 'The server did not answer properly (' + res.status + ').'), {
      code: data.code, unsure: res.status >= 500,
    });
  }

  // ── sign in ───────────────────────────────────────────────────────────────

  function showLogin(message) {
    closeCamera();
    $('mainView').hidden = true;
    $('who').hidden = true;
    $('dryBanner').hidden = true;
    $('loginView').hidden = false;
    show($('loginError'), message, 'error');
  }

  async function start() {
    if (!localStorage.getItem(TOKEN)) return showLogin();
    try {
      state.session = await api('/session');
    } catch (err) {
      return showLogin(err.message);
    }
    const s = state.session;
    $('loginView').hidden = true;
    $('mainView').hidden = false;
    $('who').hidden = false;
    $('whoName').textContent = s.user.userName + ' · ' + (s.site === 'AHM' ? 'Ahmedabad' : 'Kolkata');
    $('dryBanner').hidden = s.writesEnabled;
    $('to').value = s.today;
    $('from').value = s.today;
    const remembered = localStorage.getItem(STORE);
    state.store = s.stores.length === 1 ? s.stores[0].storeName
      : s.stores.some((x) => x.storeName === remembered) ? remembered : null;
    renderStores();
    if (state.job) openJob(state.job.content.contentId);
    else $('code').focus();
  }

  $('loginView').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('loginButton').disabled = true;
    try {
      const r = await api('/auth/login', { body: { username: $('username').value, database: $('database').value } });
      localStorage.setItem(TOKEN, r.token);
      await start();
    } catch (err) {
      show($('loginError'), err.message, 'error');
    } finally {
      $('loginButton').disabled = false;
    }
  });

  $('logout').addEventListener('click', () => {
    localStorage.removeItem(TOKEN);
    clearJob();
    showLogin();
  });

  // ── where the plates come from ────────────────────────────────────────────

  function renderStores() {
    const stores = state.session.stores;
    $('stores').replaceChildren('Issue from', ...stores.map((s) => h('button.choice', {
      type: 'button',
      'aria-pressed': String(s.storeName === state.store),
      onclick() {
        if (state.form && state.form.unsure) return;
        state.store = s.storeName;
        localStorage.setItem(STORE, s.storeName);
        renderStores();
        if (state.job) openJob(state.job.content.contentId);
      },
    }, s.storeName)));
  }

  // ── finding the job ───────────────────────────────────────────────────────

  function clearJob() {
    state.job = null;
    state.form = null;
    $('parts').replaceChildren();
    $('job').replaceChildren();
    show($('message'));
  }

  async function find(code) {
    if (!code.trim()) return;
    if (state.form && state.form.unsure) return show($('message'), UNSURE, 'error');
    clearJob();
    show($('message'), 'Looking for the job card…');
    try {
      const { contents } = await api('/jobs?code=' + encodeURIComponent(code));
      show($('message'));
      $('code').value = '';
      if (contents.length === 1) return openJob(contents[0].contentId);
      $('parts').replaceChildren(h('div.card', null,
        h('h2', null, 'Choose the part'),
        contents.map((c) => h('button.part', { type: 'button', onclick: () => openJob(c.contentId) },
          h('span', null, h('strong', null, c.contentNo), h('br'), c.contentName || '', h('br'),
            h('span.muted', null, [c.jobName, c.machineName].filter(Boolean).join(' · '))),
          h('span.muted', null, c.issued + ' of ' + c.planned + ' issued')))));
    } catch (err) {
      show($('message'), err.message, 'error');
    }
  }

  async function openJob(contentId, keepMessage) {
    if (!keepMessage) show($('message'), 'Loading…');
    try {
      state.job = await api('/jobs/' + contentId + '?store=' + encodeURIComponent(state.store || ''));
      if (!keepMessage) show($('message'));
      $('parts').replaceChildren();
      const { content } = state.job;
      const suggested = state.job.plates.filter((p) => p.suggested);
      state.form = {
        requestId: newId(),
        itemId: suggested.length === 1 ? suggested[0].itemId : null,
        quantity: content.balance || '',
        reasonCode: '',
        reasonRemark: '',
        busy: false,
        unsure: false,
      };
      renderJob();
    } catch (err) {
      show($('message'), err.message, 'error');
    }
  }

  $('scanForm').addEventListener('submit', (e) => {
    e.preventDefault();
    closeCamera();
    find($('code').value);
  });

  // ── camera ────────────────────────────────────────────────────────────────

  let scanner = null;

  async function openCamera() {
    if (!window.Html5Qrcode) return show($('message'), 'The camera scanner did not load. Type the job number instead.', 'error');
    $('camera').hidden = false;
    $('cameraButton').disabled = true;
    const mine = new window.Html5Qrcode('reader');
    scanner = mine;
    let done = false;
    try {
      await mine.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 230, height: 230 } }, (text) => {
        if (done) return;
        done = true;
        closeCamera();
        find(text);
      }, () => {});
      if (scanner !== mine) mine.stop().catch(() => {});
    } catch (_) {
      closeCamera();
      show($('message'), 'The camera could not be opened. Allow the camera for this page, or type the job number.', 'error');
    }
  }

  function closeCamera() {
    const old = scanner;
    scanner = null;
    $('camera').hidden = true;
    $('cameraButton').disabled = false;
    if (old && old.isScanning) old.stop().then(() => old.clear()).catch(() => {});
  }

  $('cameraButton').addEventListener('click', openCamera);
  $('cameraClose').addEventListener('click', closeCamera);

  // ── the job and the issue form ────────────────────────────────────────────

  const UNSURE = 'The server did not confirm the last issue. Press Issue again: the same plates are never issued twice.';

  function extraCount() {
    const c = state.job.content;
    const q = Number(state.form.quantity) || 0;
    return Math.max(0, Math.min(q, c.issued + q - c.planned));
  }

  function renderJob() {
    const { content: c, issues } = state.job;
    const number = (value, label) => h('div', null, h('strong', null, String(value)), h('span', null, label));
    $('job').replaceChildren(h('div.card', null,
      h('h2', null, c.contentNo),
      h('div', null, c.jobName || ''),
      h('div.muted', null, [c.clientName, c.contentName, c.machineName].filter(Boolean).join(' · ')),
      c.gangJobNos.length ? h('div.muted', null, 'Ganged with ' + c.gangJobNos.join(', ')) : null,
      h('div.numbers', null, number(c.planned, 'As per job card'), number(c.issued, 'Issued'), number(c.balance, 'Balance')),
      c.blockedReason
        ? [h('p.msg.error', null, c.blockedReason),
          c.gangMain ? h('button.primary', { type: 'button', onclick: () => openJob(c.gangMain.contentId) }, 'Open ' + c.gangMain.contentNo) : null]
        : h('form', { id: 'issueForm', onsubmit: submitIssue }),
      issues.length ? [h('h3', null, 'Issued to this job'), issues.map(issueEntry)] : null));
    if (!c.blockedReason) renderForm();
  }

  function renderForm() {
    const f = state.form;
    const locked = f.busy || f.unsure;
    const list = state.job.plates;
    if (!state.store) return $('issueForm').replaceChildren(h('p.msg', null, 'Choose where the plates are issued from, above.'));
    if (!list.length) return $('issueForm').replaceChildren(h('p.msg.error', null, 'No plates in stock at ' + state.store + '.'));

    const qty = h('input', {
      id: 'qty', inputMode: 'numeric', autocomplete: 'off', value: String(f.quantity), disabled: locked, 'aria-label': 'Number of plates',
      oninput() {
        this.value = this.value.replace(/\D/g, '').slice(0, 4);
        f.quantity = this.value ? Number(this.value) : '';
        renderExtra();
      },
    });
    const step = (by) => () => {
      f.quantity = Math.max(1, (Number(f.quantity) || 0) + by);
      qty.value = f.quantity;
      renderExtra();
    };
    $('issueForm').replaceChildren(
      h('h3', null, 'Plate'),
      ...list.map((p) => h('button.plate.choice', {
        type: 'button', disabled: locked, 'aria-pressed': String(p.itemId === f.itemId),
        onclick() { f.itemId = p.itemId; renderForm(); },
      }, h('span', null, p.itemName), h('span.stock', null, p.stock + ' in stock'))),
      h('h3', null, 'How many'),
      h('div.stepper', null,
        h('button', { type: 'button', disabled: locked, 'aria-label': 'One less', onclick: step(-1) }, '−'),
        qty,
        h('button', { type: 'button', disabled: locked, 'aria-label': 'One more', onclick: step(1) }, '+')),
      h('div', { id: 'extra' }),
      h('button.primary.wide', { id: 'issueButton' }));
    renderExtra();
  }

  function renderExtra() {
    const f = state.form;
    const extra = extraCount();
    const locked = f.busy || f.unsure;
    const box = $('extra');
    const remark = h('input', {
      value: f.reasonRemark, maxLength: 300, disabled: locked, autocomplete: 'off',
      oninput() { f.reasonRemark = this.value; updateButton(); },
    });
    box.className = extra ? 'extra' : '';
    box.replaceChildren(...(extra ? [
      h('p', null, plates(extra) + ' more than the job card. Choose the reason.'),
      h('label.field', null, 'Reason', h('select', {
        disabled: locked,
        onchange() { f.reasonCode = this.value; renderExtra(); },
      }, h('option', { value: '' }, 'Choose…'), state.session.reasons.map((r) => h('option', { value: r.code, selected: r.code === f.reasonCode }, r.label)))),
      h('label.field', null, f.reasonCode === 'OTHER' ? 'Write the reason' : 'Remark (optional)', remark),
    ] : []));
    updateButton();
  }

  function updateButton() {
    const f = state.form;
    const q = Number(f.quantity) || 0;
    const reasonMissing = extraCount() > 0 && (!f.reasonCode || (f.reasonCode === 'OTHER' && !f.reasonRemark.trim()));
    const button = $('issueButton');
    button.disabled = f.busy || !f.itemId || !q || reasonMissing;
    button.textContent = f.busy ? 'Saving…'
      : !f.itemId ? 'Choose a plate'
        : !q ? 'Enter how many'
          : reasonMissing ? 'Choose the reason'
            : 'Issue ' + plates(q);
  }

  async function submitIssue(e) {
    e.preventDefault();
    const f = state.form;
    if (f.busy || $('issueButton').disabled) return;
    const contentId = state.job.content.contentId;
    const contentNo = state.job.content.contentNo;
    const extra = extraCount() > 0;
    const body = {
      requestId: f.requestId, contentId, itemId: f.itemId, quantity: Number(f.quantity), storeName: state.store,
      reasonCode: extra ? f.reasonCode : null, reasonRemark: extra ? f.reasonRemark.trim() || null : null,
    };
    f.busy = true;
    show($('message'));
    renderForm();
    try {
      const r = await api('/issues', { body });
      show($('message'), r.dryRun ? 'Test mode: ' + plates(r.quantity) + ' checked for ' + contentNo + ', nothing saved.'
        : plates(r.quantity) + ' issued to ' + contentNo + '. Issue no. ' + r.voucherNo + '.'
          + (r.stockRefreshFailed ? ' The stock figure in Indus will update a little later.' : ''), 'ok');
      await openJob(contentId, true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      f.busy = false;
      // Unsure stays locked on the same request until the server gives a clear answer.
      f.unsure = Boolean(err.unsure) || (f.unsure && !err.code);
      show($('message'), f.unsure ? UNSURE : err.message, 'error');
      if (!f.unsure && ['REASON_REQUIRED', 'NOT_ENOUGH_STOCK', 'GANG_SECONDARY', 'JOB_CLOSED', 'JOB_CANCELLED'].includes(err.code)) {
        await openJob(contentId, true);   // someone else changed something: show today's figures
      } else if ($('issueForm')) renderForm();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function issueEntry(i) {
    return h('div.entry' + (i.cancelled ? '.cancelled' : ''), null,
      h('div', null,
        h('div.what', null, h('strong', null, plates(i.quantity)), ' · ' + i.itemName),
        h('div.muted', null, [i.voucherNo, dateText(i.voucherDate) + ' ' + timeText(i.issuedAt), i.issuedBy].filter(Boolean).join(' · ')),
        i.extra ? h('div.reason', null, i.extra + ' extra: ' + i.reason + (i.reasonRemark ? ' (' + i.reasonRemark + ')' : '')) : null,
        i.cancelled ? h('div.muted', null, 'Cancelled' + (i.cancelledBy ? ' by ' + i.cancelledBy : '')) : null),
      cancelButton(i, () => openJob(state.job.content.contentId, true), $('message')));
  }

  function cancelButton(i, after, messageEl) {
    if (i.cancelled || !i.fromThisTool) return null;
    return h('button.danger', {
      type: 'button',
      async onclick() {
        if (!confirm('Cancel issue ' + i.voucherNo + ' (' + plates(i.quantity) + ', ' + i.contentNo + ')? The plates go back into stock.')) return;
        this.disabled = true;
        try {
          const r = await api('/issues/' + i.transactionId + '/cancel', { method: 'POST' });
          show(messageEl, r.dryRun ? 'Test mode: nothing was cancelled.' : 'Issue ' + i.voucherNo + ' is cancelled.', 'ok');
          await after();
        } catch (err) {
          this.disabled = false;
          show(messageEl, err.message, 'error');
        }
      },
    }, 'Cancel');
  }

  // ── history ───────────────────────────────────────────────────────────────

  const rangeQuery = () => '?from=' + $('from').value + '&to=' + $('to').value;

  async function loadHistory(keepMessage) {
    if (keepMessage !== true) show($('historyMessage'), 'Loading…');
    try {
      state.history = (await api('/issues' + rangeQuery())).rows;
      if (keepMessage !== true) show($('historyMessage'));
      renderHistory();
    } catch (err) {
      show($('historyMessage'), err.message, 'error');
    }
  }

  function renderHistory() {
    const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = state.history.filter((r) => {
      if ($('onlyExtra').checked && !r.extra) return false;
      const text = [r.contentNo, r.jobName, r.clientName, r.machineName, r.itemName, r.issuedBy, r.voucherNo, r.reason].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
    const live = rows.filter((r) => !r.cancelled);
    const sum = (list, key) => list.reduce((n, r) => n + (r[key] || 0), 0);
    const byReason = new Map();
    live.filter((r) => r.extra).forEach((r) => byReason.set(r.reason, (byReason.get(r.reason) || 0) + r.extra));
    $('summary').replaceChildren(
      h('span', null, 'Issued: ' + sum(live, 'quantity')),
      h('span', null, 'Extra: ' + sum(live, 'extra')),
      ...[...byReason].sort((a, b) => b[1] - a[1]).map(([reason, n]) => h('span', null, reason + ': ' + n)));

    if (!rows.length) return $('historyTable').replaceChildren(h('p.muted', null, 'No plates issued to jobs in this period.'));
    const heads = ['Date', 'Issue no.', 'Job card', 'Client / job', 'Machine', 'Plate', 'Plates', 'Job card qty', 'Extra', 'Reason', 'By', ''];
    $('historyTable').replaceChildren(h('table', null,
      h('thead', null, h('tr', null, heads.map((t) => h('th', null, t)))),
      h('tbody', null, rows.map((r) => h('tr' + (r.cancelled ? '.cancelled' : ''), null,
        h('td.nowrap', null, dateText(r.voucherDate), h('br'), timeText(r.issuedAt)),
        h('td.nowrap', null, r.voucherNo || ''),
        h('td.nowrap', null, r.contentNo || ''),
        h('td', null, r.clientName || '', h('br'), h('span.muted', null, r.jobName || '')),
        h('td', null, r.machineName || ''),
        h('td', null, r.itemName || ''),
        h('td.n', null, String(r.quantity)),
        h('td.n', null, r.planned === null ? '' : String(r.planned)),
        h('td.n', null, r.extra ? String(r.extra) : ''),
        h('td', null, [r.reason, r.reasonRemark].filter(Boolean).join(': ')),
        h('td', null, r.issuedBy || ''),
        h('td', null, r.cancelled ? 'Cancelled' : cancelButton(r, () => loadHistory(true), $('historyMessage'))))))));
  }

  $('historyForm').addEventListener('submit', (e) => { e.preventDefault(); loadHistory(); });
  $('search').addEventListener('input', renderHistory);
  $('onlyExtra').addEventListener('change', renderHistory);
  $('excel').addEventListener('click', async () => {
    try {
      const url = URL.createObjectURL(await api('/issues.xlsx' + rangeQuery(), { blob: true }));
      const a = h('a', { href: url, download: 'plate-issues-' + $('from').value + '-to-' + $('to').value + '.xlsx' });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      show($('historyMessage'), err.message, 'error');
    }
  });

  document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t === tab));
    const history = tab.dataset.tab === 'history';
    $('issueTab').hidden = history;
    $('historyTab').hidden = !history;
    closeCamera();
    if (history) loadHistory();
    else if (state.job && !(state.form && state.form.unsure)) openJob(state.job.content.contentId);
  }));

  start();
})();
