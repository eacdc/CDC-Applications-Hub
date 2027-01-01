/**
 * CDC AI Agent: the screens. Plain JavaScript, no build step, like the other
 * CDC tools. One page, routed by the URL hash:
 *
 *   #/chat   #/chat/<id>            a new chat, an earlier one
 *   #/users  #/users/new  #/users/<id>     super admin
 *   #/activity                      super admin
 *   #/account                       who I am, what I can use, change my PIN
 *
 * What a person may do is decided by the server on every request. Hiding a
 * button here is only for tidiness.
 */
(function () {
  'use strict';

  var API = window.AgentConfig.api;
  var esc = window.Markdown.esc;
  var app = document.getElementById('app');
  var topbar = document.getElementById('topbar');
  var TOKEN_KEY = 'ag.token';
  var LEVEL_LABEL = { '': 'No access', view: 'View', change: 'View and change' };

  var S = {
    token: null, user: null, access: null, setup: null,
    chats: null,
    chat: null,        // { id, title, messages: [], live: { text, committed, steps } | null }
    draft: '',
    userSearch: '',
    log: { userId: '', kind: 'question', days: '30' }
  };
  try { S.token = localStorage.getItem(TOKEN_KEY); } catch (e) { /* private window */ }

  // ── helpers ─────────────────────────────────────────────────────────

  function $(sel, root) { return (root || document).querySelector(sel); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function isSuper() { return S.user && S.user.role === 'super'; }

  function saveToken(token) {
    S.token = token;
    try { if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
  }

  function signOut(message) {
    saveToken(null);
    S.user = S.access = S.setup = S.chats = S.chat = null;
    S.draft = '';
    $('#dialog').close();
    // Whoever signs in next starts at the chat, not on this person's page.
    if (!message) history.replaceState(null, '', '#/chat');
    renderLogin(message);
  }

  function request(method, path, body) {
    var opts = { method: method, headers: {} };
    if (S.token) opts.headers.Authorization = 'Bearer ' + S.token;
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(API + path, opts).catch(function () {
      throw Object.assign(new Error('No connection to the server. Check your internet and try again.'), { code: 'OFFLINE' });
    });
  }

  /** The error in a refused reply; a sign-in that has ended goes back to the sign-in page. */
  function refusal(res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      var err = Object.assign(new Error(data.error || 'The server did not answer properly. Try again.'), { code: data.code, field: data.field });
      if (res.status === 401 && S.token) { err.handled = true; signOut(err.message); }
      if (data.code === 'PIN_CHANGE_REQUIRED') { err.handled = true; renderFirstPin(); }
      throw err;
    });
  }

  function api(method, path, body) {
    return request(method, path, body).then(function (res) { return res.ok ? res.json() : refusal(res); });
  }

  var toastTimer;
  function toast(message, bad) {
    var el = $('#toast');
    el.textContent = message;
    el.className = 'toast' + (bad ? ' bad' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, bad ? 6000 : 3000);
  }
  function fail(err) { if (!err.handled) { console.error(err); toast(err.message, true); } }

  /** Run a form's save with its button off, and show what went wrong inside the form. */
  function submitting(form, work) {
    var btn = $('button[type=submit]', form);
    var box = $('.form-error', form);
    box.hidden = true;
    btn.disabled = true;
    return work().catch(function (err) {
      if (err.handled) return;
      box.textContent = err.message;
      box.hidden = false;
      var input = err.field && form.elements[err.field];
      if (input && input.focus) input.focus(); else box.scrollIntoView({ block: 'nearest' });
    }).then(function () { btn.disabled = false; });
  }

  function confirmBox(title, text, yes, danger) {
    var d = $('#dialog');
    d.innerHTML = '<h2>' + esc(title) + '</h2><p>' + esc(text) + '</p><div class="actions"><button class="btn" value="">Cancel</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" value="yes">' + esc(yes) + '</button></div>';
    d.returnValue = '';
    d.showModal();
    return new Promise(function (resolve) {
      all('button', d).forEach(function (b) { b.onclick = function () { d.close(b.value); }; });
      d.onclose = function () { resolve(d.returnValue === 'yes'); };
    });
  }

  function when(at) {
    if (!at) return 'never';
    return new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }
  function dayGroup(at) {
    var d = new Date(at); d.setHours(0, 0, 0, 0);
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var days = Math.round((today - d) / 86400000);
    return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 8 ? 'Last 7 days' : 'Older';
  }
  function dollars(v) { return v == null ? 'unknown' : '$' + (v > 0 && v < 1 ? v.toFixed(3) : v.toFixed(2)); }
  function plantNames(codes) { return codes.map(function (c) { return c === 'KOL' ? 'Kolkata' : c === 'AHM' ? 'Ahmedabad' : c; }).join(', '); }
  function pinInput(name, label, auto) {
    return '<label>' + label + '<input name="' + name + '" type="password" inputmode="numeric" autocomplete="' + auto + '" maxlength="6" pattern="\\d{6}" required></label>';
  }
  function setup() {
    return S.setup ? Promise.resolve(S.setup) : api('GET', '/setup').then(function (s) { S.setup = s; return s; });
  }

  // ── signing in ──────────────────────────────────────────────────────

  function renderLogin(message) {
    topbar.hidden = true;
    app.className = 'app center';
    app.innerHTML = '<form class="card sign-in" id="login" novalidate>'
      + '<img src="cdc-logo.png" alt="CDC" width="56" height="54"><h1>CDC AI Agent</h1>'
      + '<label>Mobile number<input name="mobile" type="tel" inputmode="numeric" autocomplete="username" required></label>'
      + pinInput('pin', '6-digit PIN', 'current-password')
      + '<p class="form-error" role="alert"' + (message ? '' : ' hidden') + '>' + esc(message || '') + '</p>'
      + '<button class="btn primary wide" type="submit">Sign in</button>'
      + '<p class="hint">No PIN, or forgotten it? Ask the super admin.</p></form>';
    var form = $('#login');
    form.mobile.focus();
    form.onsubmit = function (e) {
      e.preventDefault();
      submitting(form, function () {
        return api('POST', '/auth/login', { mobile: form.mobile.value, pin: form.pin.value }).then(signedIn);
      });
    };
  }

  function signedIn(session) {
    if (session.token) saveToken(session.token);
    S.user = session.user;
    S.access = session.access;
    if (S.user.mustChangePin) return renderFirstPin();
    renderTopbar();
    route();
  }

  function pinForm(first) {
    return '<form class="card' + (first ? ' sign-in' : '') + '" id="pin-form" novalidate>'
      + (first ? '<h1>Choose your own PIN</h1><p class="hint">The PIN you were given is only for getting in the first time. Choose six digits that only you know.</p>' : '<h2>Change my PIN</h2>')
      + '<input type="hidden" autocomplete="username" value="' + esc(S.user ? S.user.mobile : '') + '">'
      + pinInput('currentPin', first ? 'The PIN you were given' : 'Current PIN', 'current-password')
      + pinInput('pin', 'New PIN', 'new-password') + pinInput('again', 'New PIN again', 'new-password')
      + '<p class="form-error" role="alert" hidden></p>'
      + '<button class="btn primary' + (first ? ' wide' : '') + '" type="submit">Save PIN</button>'
      + (first ? '<button class="btn plain wide" type="button" id="leave">Sign out</button>' : '') + '</form>';
  }
  function bindPinForm(done) {
    var form = $('#pin-form');
    form.onsubmit = function (e) {
      e.preventDefault();
      submitting(form, function () {
        if (form.pin.value !== form.again.value) return Promise.reject(Object.assign(new Error('The two new PINs are not the same.'), { field: 'again' }));
        return api('POST', '/me/pin', { currentPin: form.currentPin.value, newPin: form.pin.value }).then(done);
      });
    };
  }
  function renderFirstPin() {
    topbar.hidden = true;
    app.className = 'app center';
    app.innerHTML = pinForm(true);
    bindPinForm(function (session) { signedIn(session); toast('PIN saved'); });
    $('#leave').onclick = function () { signOut(); };
  }

  // ── top bar ─────────────────────────────────────────────────────────

  function renderTopbar() {
    var links = [['chat', 'Chat']].concat(isSuper() ? [['users', 'Users'], ['activity', 'Activity']] : []).concat([['account', 'My account']]);
    topbar.innerHTML = '<a class="brand" href="#/chat"><img src="cdc-logo.png" alt="" width="30" height="29"><span>CDC AI Agent</span></a><nav aria-label="Main">'
      + links.map(function (l) { return '<a href="#/' + l[0] + '" data-page="' + l[0] + '">' + l[1] + '</a>'; }).join('') + '</nav>';
    topbar.hidden = false;
  }

  // ── chat ────────────────────────────────────────────────────────────

  var poll = null;

  function renderChat(id) {
    app.className = 'app chat-page';
    app.innerHTML = '<aside class="chats" id="chats" aria-label="Your chats"></aside><div class="shade" id="shade" hidden></div>'
      + '<section class="talk"><div class="talk-head"><button class="btn small" id="open-chats" aria-expanded="false" aria-controls="chats">Chats</button><h1 id="talk-title"></h1><a class="btn small" id="new-chat" href="#/chat">New chat</a></div>'
      + '<div class="messages" id="messages" tabindex="-1"></div>'
      + '<form class="ask" id="ask"><textarea name="text" rows="1" maxlength="4000" placeholder="Ask a question…" aria-label="Your question" enterkeyhint="send"></textarea><button class="btn primary" type="submit">Send</button></form>'
      + '<p class="hint under">Check important figures before you act on them. Your questions are kept in the activity log.</p></section>';

    var drawer = function (open) {
      $('#chats').classList.toggle('open', open);
      $('#shade').hidden = !open;
      $('#open-chats').setAttribute('aria-expanded', String(open));
    };
    $('#open-chats').onclick = function () { drawer(true); };
    $('#shade').onclick = function () { drawer(false); };
    $('#chats').addEventListener('click', function (e) { if (e.target.closest('a')) drawer(false); });

    var form = $('#ask');
    var box = form.text;
    var fit = function () { box.style.height = 'auto'; box.style.height = Math.min(box.scrollHeight, 180) + 'px'; };
    box.value = S.draft;
    box.oninput = function () { S.draft = box.value; fit(); };
    box.onkeydown = function (e) {
      // On a phone Enter makes a new line, as the keyboard there has no Shift+Enter.
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(hover: hover)').matches) { e.preventDefault(); form.requestSubmit(); }
    };
    form.onsubmit = function (e) { e.preventDefault(); ask(box.value); };
    fit();
    if (window.matchMedia('(hover: hover)').matches) box.focus();

    drawChats();
    loadChats();

    if (S.chat && S.chat.id === id) return drawMessages(true);
    if (!id) { S.chat = { id: null, title: '', messages: [], live: null }; return drawMessages(true); }
    S.chat = { id: id, title: '', messages: null, live: null };
    drawMessages();
    openChat(S.chat);
  }

  function loadChats() {
    api('GET', '/chats').then(function (r) { S.chats = r.chats; drawChats(); }).catch(fail);
  }

  function drawChats() {
    var el = $('#chats');
    if (!el) return;
    var group = '';
    el.innerHTML = '<a class="btn wide" href="#/chat">New chat</a>' + (!S.chats ? '<p class="hint">Loading…</p>'
      : !S.chats.length ? '<p class="hint">Your chats will be listed here.</p>'
      : '<ul>' + S.chats.map(function (c) {
        var g = dayGroup(c.lastAt);
        var head = g === group ? '' : '<li class="group">' + g + '</li>';
        group = g;
        var here = S.chat && S.chat.id === c.id;
        return head + '<li' + (here ? ' class="here"' : '') + '><a href="#/chat/' + c.id + '"' + (here ? ' aria-current="page"' : '') + '>' + esc(c.title) + '</a><button class="x" data-delete="' + c.id + '" aria-label="Delete chat: ' + esc(c.title) + '">×</button></li>';
      }).join('') + '</ul>');
    all('[data-delete]', el).forEach(function (b) {
      b.onclick = function () {
        confirmBox('Delete this chat?', 'It will be removed from your list and cannot be brought back. Your questions stay in the activity log.', 'Delete', true).then(function (yes) {
          if (!yes) return;
          api('DELETE', '/chats/' + b.dataset.delete).then(function () {
            S.chats = S.chats.filter(function (c) { return c.id !== b.dataset.delete; });
            if (S.chat && S.chat.id === b.dataset.delete) { S.chat = null; location.hash = '#/chat'; }
            drawChats();
          }).catch(fail);
        });
      };
    });
  }

  /** Load a chat, and keep looking while its answer is still being written. */
  function openChat(chat) {
    clearTimeout(poll);
    return api('GET', '/chats/' + chat.id).then(function (r) {
      if (S.chat !== chat) return;
      chat.title = r.chat.title;
      chat.messages = r.messages;
      chat.live = r.chat.answering ? { text: '', committed: '', steps: [] } : null;
      drawMessages(true);
      if (chat.live) poll = setTimeout(function () { openChat(chat).catch(function () {}); }, 3000);
    }).catch(function (err) {
      if (S.chat !== chat) return;
      if (err.code === 'OFFLINE' && chat.live) { poll = setTimeout(function () { openChat(chat); }, 5000); return; }
      fail(err);
      if (!err.handled && chat.messages === null) { S.chat = null; location.hash = '#/chat'; }
    });
  }

  var IDEAS = ['Which tools can I use?', 'Where do I check pending POs?', 'Translate into Hindi: please finish this job by 5 pm'];

  function messageHtml(m, last) {
    if (m.from === 'user') return '<div class="msg mine"><div class="bubble">' + esc(m.text) + '</div></div>';
    if (m.status === 'failed') {
      return '<div class="msg agent failed"><p role="alert">' + esc(m.text) + '</p>' + (last ? '<button class="btn small" id="again">Ask again</button>' : '') + '</div>';
    }
    return '<div class="msg agent">' + (m.note ? '<p class="note">' + esc(m.note) + '</p>' : '') + '<div class="answer">' + window.Markdown.render(m.text) + '</div>'
      + (m.steps && m.steps.length ? '<p class="steps">' + m.steps.map(esc).join(' · ') + '</p>' : '')
      + '<button class="btn plain small" data-copy="' + esc(m.id || '') + '">Copy</button></div>';
  }
  function liveHtml(live) {
    return (live.text ? '<div class="answer">' + window.Markdown.render(live.text) + '</div>' : '')
      + '<p class="working"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>' + (live.steps.length ? esc(live.steps[live.steps.length - 1]) : 'Working on it') + '…</p>';
  }

  function drawMessages(toEnd) {
    var el = $('#messages');
    var chat = S.chat;
    if (!el || !chat) return;
    $('#talk-title').textContent = chat.title || (chat.id ? '' : 'New chat');
    $('#ask button').disabled = Boolean(chat.live) || chat.messages === null;
    if (chat.messages === null) { el.innerHTML = '<p class="hint">Loading…</p>'; return; }
    if (!chat.messages.length && !chat.live) {
      el.innerHTML = '<div class="empty"><h2>Hello, ' + esc(S.user.name.split(' ')[0]) + '</h2><p>Ask in English, Hindi, Bengali or Gujarati.</p>'
        + IDEAS.map(function (t) { return '<button class="idea">' + esc(t) + '</button>'; }).join('') + '</div>';
      all('.idea', el).forEach(function (b) { b.onclick = function () { ask(b.textContent); }; });
      return;
    }
    var n = chat.messages.length;
    var list = chat.messages.slice();
    // The server stopped before it could answer: say so, with a way to ask again.
    if (!chat.live && n && list[n - 1].from === 'user') list.push({ from: 'agent', status: 'failed', text: 'No answer came for this question.' });
    el.innerHTML = list.map(function (m, i) { return messageHtml(m, i === list.length - 1); }).join('') + (chat.live ? '<div class="msg agent" id="live" aria-live="polite" aria-busy="true">' + liveHtml(chat.live) + '</div>' : '');
    var again = $('#again', el);
    if (again) again.onclick = function () {
      for (var i = chat.messages.length - 1; i >= 0; i--) if (chat.messages[i].from === 'user') return ask(chat.messages[i].text);
    };
    all('[data-copy]', el).forEach(function (b) {
      b.onclick = function () {
        var m = chat.messages.filter(function (x) { return x.id === b.dataset.copy; })[0];
        navigator.clipboard.writeText(m.text).then(function () { toast('Copied'); }, function () { toast('Could not copy', true); });
      };
    });
    if (toEnd) el.scrollTop = el.scrollHeight;
  }

  /** Only the answer being written is redrawn, and the page follows it unless the reader has scrolled up. */
  var drawing = false;
  function drawLive(chat) {
    if (drawing) return;
    drawing = true;
    requestAnimationFrame(function () {
      drawing = false;
      var el = $('#live');
      if (S.chat !== chat || !chat.live || !el) return;
      var box = $('#messages');
      var atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      el.innerHTML = liveHtml(chat.live);
      if (atEnd) box.scrollTop = box.scrollHeight;
    });
  }

  function ask(raw) {
    var text = raw.trim();
    var chat = S.chat;
    if (!text || !chat || chat.live || chat.messages === null) return;
    var sent = { from: 'user', text: text };
    chat.messages.push(sent);
    chat.live = { text: '', committed: '', steps: [] };
    S.draft = '';
    var box = $('#ask textarea');
    box.value = '';
    box.style.height = 'auto';
    drawMessages(true);

    var started = false;
    var finished = false;
    var on = {
      start: function (d) {
        started = true;
        Object.assign(sent, d.question);
        var isNew = !chat.id;
        chat.id = d.chat.id;
        chat.title = d.chat.title;
        if (S.chat === chat) {
          // The address of a new chat, without drawing the page again under the answer.
          if (isNew) history.replaceState(null, '', '#/chat/' + chat.id);
          var h = $('#talk-title');
          if (h) h.textContent = chat.title;
          loadChats();
        }
      },
      step: function (d) {
        if (chat.live.text) chat.live.text = chat.live.committed = chat.live.text.trimEnd() + '\n\n';
        chat.live.steps.push(d.label);
        drawLive(chat);
      },
      text: function (d) { chat.live.text += d.text; drawLive(chat); },
      retry: function () { chat.live.text = chat.live.committed; drawLive(chat); },
      done: function (d) {
        finished = true;
        chat.live = null;
        chat.messages.push(d.message);
        if (S.chat === chat) { drawMessages(true); if (window.matchMedia('(hover: hover)').matches && $('#ask')) $('#ask textarea').focus(); }
      }
    };
    request('POST', '/ask', { chatId: chat.id || undefined, text: text }).then(function (res) {
      return res.ok ? readEvents(res, on) : refusal(res);
    }).then(function () {
      if (!finished) throw new Error('The connection was lost.');
    }).catch(function (err) {
      if (err.handled || finished) return;
      if (started) {
        // The server carries on without us: wait for the answer it keeps.
        toast('Connection lost. Waiting for the answer…');
        if (S.chat === chat) poll = setTimeout(function () { openChat(chat); }, 2000); else chat.live = null;
        return;
      }
      // It was never asked: give the words back.
      chat.live = null;
      chat.messages.pop();
      if (S.chat === chat) {
        S.draft = text;
        drawMessages();
        var b = $('#ask textarea');
        if (b && !b.value) { b.value = text; b.oninput(); }
      }
      fail(err);
    });
  }

  /** Read server-sent events off a reply as they arrive. */
  function readEvents(res, on) {
    var reader = res.body.getReader();
    var decoder = new TextDecoder();
    var buffer = '';
    return (function next() {
      return reader.read().then(function (r) {
        buffer += decoder.decode(r.value || new Uint8Array(), { stream: !r.done });
        var parts = buffer.split('\n\n');
        buffer = parts.pop();
        parts.forEach(function (part) {
          var name = /^event: (.+)$/m.exec(part);
          var data = /^data: (.+)$/m.exec(part);
          if (name && data && on[name[1]]) on[name[1]](JSON.parse(data[1]));
        });
        if (!r.done) return next();
      });
    })();
  }

  // ── users ───────────────────────────────────────────────────────────

  function renderUsers() {
    app.className = 'app page';
    app.innerHTML = '<div class="page-head"><h1>Users</h1><a class="btn primary" href="#/users/new">Add a person</a></div>'
      + '<input type="search" id="find" placeholder="Search by name or mobile" aria-label="Search people" value="' + esc(S.userSearch) + '"><div id="people"><p class="hint">Loading…</p></div>';
    api('GET', '/users').then(function (r) {
      var draw = function () {
        var q = S.userSearch.trim().toLowerCase();
        var rows = r.users.filter(function (u) { return !q || (u.name + ' ' + u.mobile).toLowerCase().indexOf(q) > -1; });
        var el = $('#people');
        if (!el) return;
        el.innerHTML = rows.length ? '<ul class="people">' + rows.map(function (u) {
          return '<li><a href="#/users/' + u.id + '"' + (u.active ? '' : ' class="off"') + '><span class="who"><strong>' + esc(u.name) + '</strong><span>' + esc(u.mobile) + '</span></span>'
            + '<span class="tag role-' + u.role + '">' + esc(u.roleLabel) + '</span>'
            + '<span class="what">' + (u.role === 'super' ? 'Everything' : u.tools.length + (u.tools.length === 1 ? ' tool' : ' tools') + ' · ' + esc(plantNames(u.plants))) + '</span>'
            + '<span class="seen">' + (!u.active ? 'Blocked' : u.lastLoginAt ? 'Last in ' + when(u.lastLoginAt) : 'Not signed in yet') + '</span></a></li>';
        }).join('') + '</ul>' : '<p class="hint">Nobody matches that.</p>';
      };
      draw();
      $('#find').oninput = function () { S.userSearch = this.value; draw(); };
    }).catch(fail);
  }

  function renderUser(id) {
    app.className = 'app page';
    app.innerHTML = '<p class="hint">Loading…</p>';
    Promise.all([setup(), id === 'new' ? null : api('GET', '/users')]).then(function (r) {
      var u = id === 'new'
        ? { name: '', mobile: '', role: 'viewer', plants: [], seePrices: false, tools: [], active: true }
        : r[1].users.filter(function (x) { return x.id === id; })[0];
      if (!u) { location.hash = '#/users'; return toast('No such person', true); }
      drawUser(r[0], u, id === 'new');
    }).catch(fail);
  }

  function randomPin() {
    var easy = /^(\d)\1+$/;
    var pin;
    do {
      var n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
      pin = ('000000' + n).slice(-6);
    } while (easy.test(pin) || '01234567890'.indexOf(pin) > -1 || '09876543210'.indexOf(pin) > -1);
    return pin;
  }

  function drawUser(su, u, isNew) {
    var self = u.id === S.user.id;
    var levels = {};
    var ticked = {};
    u.tools.forEach(function (t) { levels[t.tool] = t.level; ticked[t.tool] = t.changes; });
    var groups = [];
    su.tools.forEach(function (t) { if (groups.indexOf(t.group) < 0) groups.push(t.group); });

    app.innerHTML = '<div class="page-head"><h1>' + (isNew ? 'Add a person' : esc(u.name)) + '</h1><a class="btn" href="#/users">Back</a></div>'
      + '<form id="user" novalidate><section class="card"><div class="two"><label>Name<input name="name" autocomplete="off" required maxlength="80" value="' + esc(u.name) + '"></label>'
      + '<label>Mobile number<input name="mobile" type="tel" inputmode="numeric" autocomplete="off" required value="' + esc(u.mobile) + '"></label></div>'
      + (isNew ? '<div class="pin-row"><label>First PIN<input name="pin" inputmode="numeric" autocomplete="off" maxlength="6" required value="' + randomPin() + '"></label><p class="hint">Give this to them yourself. They must choose their own PIN when they first sign in.</p></div>' : '') + '</section>'
      + '<section class="card"><fieldset' + (self ? ' disabled' : '') + '><legend>Role</legend>' + (self ? '<p class="hint">You cannot change your own role.</p>' : '') + '<div class="roles">'
      + su.roles.map(function (r) {
        return '<label class="choice"><input type="radio" name="role" value="' + r.code + '"' + (r.code === u.role ? ' checked' : '') + '><span><strong>' + esc(r.label) + '</strong><small>' + esc(r.about) + '</small></span></label>';
      }).join('') + '</div></fieldset></section>'
      + '<div id="access"><section class="card"><fieldset><legend>Plants</legend><div class="row">' + su.plants.map(function (p) {
        return '<label class="check"><input type="checkbox" name="plants" value="' + p.code + '"' + (u.plants.indexOf(p.code) > -1 ? ' checked' : '') + '> ' + esc(p.name) + '</label>';
      }).join('') + '</div></fieldset><label class="check"><input type="checkbox" name="seePrices"' + (u.seePrices ? ' checked' : '') + '> May see prices, costs and profit</label></section>'
      + '<section class="card"><h2>Tools</h2><p class="hint">“Coming” means the agent cannot read that tool yet. Access you give now will apply as soon as it can.</p>'
      + groups.map(function (g) {
        return '<div class="tool-group"><div class="group-head"><h3>' + esc(g) + '</h3><label class="set-all">Set all<select data-group="' + esc(g) + '"><option value="-">Choose…</option>'
          + ['', 'view', 'change'].map(function (l) { return '<option value="' + l + '">' + LEVEL_LABEL[l] + '</option>'; }).join('') + '</select></label></div>'
          + su.tools.filter(function (t) { return t.group === g; }).map(function (t) {
            return '<div class="tool"><div><strong>' + esc(t.name) + '</strong>' + (t.connected ? '' : ' <span class="tag">Coming</span>') + '<small>' + esc(t.about) + '</small>'
              + t.changes.map(function (c) {
                return '<label class="check change"><input type="checkbox" data-change="' + t.id + '" value="' + esc(c.name) + '"' + ((ticked[t.id] || []).indexOf(c.name) > -1 ? ' checked' : '') + '> ' + esc(c.label) + '</label>';
              }).join('') + '</div><select data-tool="' + t.id + '" data-in="' + esc(g) + '" aria-label="Access to ' + esc(t.name) + '">'
              + ['', 'view', 'change'].map(function (l) { return '<option value="' + l + '"' + ((levels[t.id] || '') === l ? ' selected' : '') + '>' + LEVEL_LABEL[l] + '</option>'; }).join('') + '</select></div>';
          }).join('') + '</div>';
      }).join('') + '</section></div>'
      + '<div class="save-bar"><p class="form-error" role="alert" hidden></p><button class="btn primary" type="submit">' + (isNew ? 'Add person' : 'Save changes') + '</button></div></form>'
      + (isNew || self ? '' : '<section class="card danger-zone"><h2>Sign-in</h2><div class="row"><button class="btn" id="reset-pin">Give a new PIN</button><button class="btn ' + (u.active ? 'danger' : '') + '" id="block">' + (u.active ? 'Block this person' : 'Unblock this person') + '</button></div><p class="hint">Blocking signs them out everywhere at once. Nothing is deleted.</p></section>');

    var form = $('#user');
    var roleNow = function () { return all('[name=role]', form).filter(function (r) { return r.checked; })[0].value; };
    var selects = all('[data-tool]', form);
    var paint = function () {
      var role = su.roles.filter(function (r) { return r.code === roleNow(); })[0];
      $('#access').hidden = role.allTools;
      var viewOnly = role.maxLevel === 'view';
      all('select', form).forEach(function (s) {
        var change = $('option[value=change]', s);
        change.disabled = viewOnly;
        change.hidden = viewOnly;
      });
      selects.forEach(function (s) {
        if (viewOnly && s.value === 'change') s.value = 'view';
        s.className = s.value ? 'has-' + s.value : '';
        all('[data-change="' + s.dataset.tool + '"]', form).forEach(function (c) { c.parentNode.hidden = role.anyChange || s.value !== 'change'; });
      });
    };
    form.onchange = function (e) {
      if (e.target.dataset.group) {
        if (e.target.value !== '-') selects.forEach(function (s) { if (s.dataset.in === e.target.dataset.group) s.value = e.target.value; });
        e.target.value = '-';
      }
      paint();
    };
    paint();

    form.onsubmit = function (e) {
      e.preventDefault();
      var body = { name: form.name.value, mobile: form.mobile.value };
      if (!self) body.role = roleNow();
      if (!$('#access').hidden) {
        body.plants = all('[name=plants]', form).filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
        body.seePrices = form.seePrices.checked;
        body.tools = selects.filter(function (s) { return s.value; }).map(function (s) {
          return {
            tool: s.dataset.tool, level: s.value,
            changes: s.value !== 'change' ? [] : all('[data-change="' + s.dataset.tool + '"]', form).filter(function (c) { return c.checked && !c.parentNode.hidden; }).map(function (c) { return c.value; })
          };
        });
      }
      if (isNew) body.pin = form.pin.value;
      submitting(form, function () {
        return api(isNew ? 'POST' : 'PUT', isNew ? '/users' : '/users/' + u.id, body).then(function (saved) {
          toast(isNew ? saved.name + ' added' : 'Saved');
          if (self) { S.user.name = saved.name; }
          location.hash = '#/users';
        });
      });
    };
    if (isNew || self) return;

    $('#reset-pin').onclick = function () {
      var pin = randomPin();
      confirmBox('Give ' + u.name + ' a new PIN?', 'The new PIN will be ' + pin + '. Note it down now: it is not shown again. They are signed out everywhere and must choose their own PIN when they next sign in.', 'Set this PIN').then(function (yes) {
        if (yes) api('PUT', '/users/' + u.id, { pin: pin }).then(function () { toast('New PIN set'); }).catch(fail);
      });
    };
    $('#block').onclick = function () {
      var change = function () {
        api('PUT', '/users/' + u.id, { active: !u.active }).then(function (saved) { toast(saved.active ? 'Unblocked' : 'Blocked'); drawUser(su, saved, false); }).catch(fail);
      };
      if (!u.active) return change();
      confirmBox('Block ' + u.name + '?', 'They are signed out at once and cannot sign in until you unblock them.', 'Block', true).then(function (yes) { if (yes) change(); });
    };
  }

  // ── activity ────────────────────────────────────────────────────────

  var FIELD_LABEL = { name: 'Name', mobile: 'Mobile', role: 'Role', plants: 'Plants', seePrices: 'Sees prices', tools: 'Tools', active: 'Status', pin: 'PIN' };
  var KIND_TEXT = { 'sign-in': 'Signed in', 'sign-in-locked': 'Sign-in locked', 'user-added': 'Added', 'user-changed': 'Changed', 'pin-changed': 'Changed own PIN' };

  function renderActivity() {
    app.className = 'app page';
    app.innerHTML = '<p class="hint">Loading…</p>';
    Promise.all([setup(), api('GET', '/users')]).then(function (r) {
      var option = function (value, label, now) { return '<option value="' + esc(value) + '"' + (value === now ? ' selected' : '') + '>' + esc(label) + '</option>'; };
      app.innerHTML = '<div class="page-head"><h1>Activity</h1></div><form class="filters" id="filters">'
        + '<label>Person<select name="userId">' + option('', 'Everyone', S.log.userId) + r[1].users.map(function (u) { return option(u.id, u.name, S.log.userId); }).join('') + '</select></label>'
        + '<label>Show<select name="kind">' + option('', 'Everything', S.log.kind) + r[0].kinds.map(function (k) { return option(k.code, k.label, S.log.kind); }).join('') + '</select></label>'
        + '<label>Period<select name="days">' + [['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']].map(function (d) { return option(d[0], d[1], S.log.days); }).join('') + '</select></label></form>'
        + '<div id="totals" class="totals"></div><div id="log"></div><button class="btn wide" id="more" hidden>Show more</button>';
      var form = $('#filters');
      form.onchange = function () { S.log = { userId: form.userId.value, kind: form.kind.value, days: form.days.value }; load(); };
      load();
    }).catch(fail);

    var ticket = 0;
    function load(before) {
      var mine = ++ticket;
      var q = new URLSearchParams(S.log);
      if (before) q.set('before', before);
      api('GET', '/activity?' + q).then(function (r) {
        var el = $('#log');
        if (mine !== ticket || !el) return;
        if (!before) {
          var t = r.totals;
          $('#totals').innerHTML = S.log.kind && S.log.kind !== 'question' ? '' : [
            [t.questions, 'Questions'], [t.people, 'People asking'], [t.failed, 'Without an answer'], [dollars(t.costUsd) + (t.unpriced ? '+' : ''), 'AI cost (estimate)']
          ].map(function (x) { return '<div><strong>' + esc(x[0]) + '</strong><span>' + x[1] + '</span></div>'; }).join('');
          el.innerHTML = r.rows.length ? '' : '<p class="hint">Nothing in this period.</p>';
        }
        el.insertAdjacentHTML('beforeend', r.rows.map(logRow).join(''));
        var more = $('#more');
        more.hidden = !r.more;
        more.onclick = function () { load(r.rows[r.rows.length - 1].at); };
      }).catch(fail);
    }
  }

  function logRow(a) {
    var who = '<strong>' + esc(a.user ? a.user.name : '') + '</strong>';
    var time = '<time>' + when(a.at) + '</time>';
    if (a.kind !== 'question') {
      return '<div class="log-row"><p class="line"><span>' + who + ' ' + esc(KIND_TEXT[a.kind] || a.kind) + (a.target ? ' ' + esc(a.target.name) : '') + '</span>' + time + '</p>'
        + (a.text ? '<p class="hint">' + esc(a.text) + '</p>' : '')
        + (a.changes && a.changes.length ? '<dl>' + a.changes.map(function (c) { return '<dt>' + esc(FIELD_LABEL[c.field] || c.field) + '</dt><dd>' + (c.from ? esc(c.from) + ' → ' : '') + esc(c.to) + '</dd>'; }).join('') + '</dl>' : '') + '</div>';
    }
    var tools = (a.actions || []).map(function (x) { return esc(x.label) + (x.ok ? '' : ' (refused or failed: ' + esc(x.error) + ')'); });
    return '<details class="log-row"><summary><p class="line"><span>' + who + (a.ok ? '' : ' <span class="tag bad">No answer</span>') + '</span>' + time + '</p><p class="q">' + esc(a.text) + '</p></summary><dl>'
      + '<dt>Tools used</dt><dd>' + (tools.join('<br>') || 'none') + '</dd>'
      + (a.error ? '<dt>Problem</dt><dd>' + esc(a.error) + '</dd>' : '')
      + '<dt>Time taken</dt><dd>' + (a.ms / 1000).toFixed(1) + ' seconds</dd>'
      + '<dt>Cost</dt><dd>' + dollars(a.costUsd) + ' (' + esc(a.model || 'no model') + ', ' + (a.inputTokens + a.outputTokens).toLocaleString('en-IN') + ' tokens)</dd></dl></details>';
  }

  // ── my account ──────────────────────────────────────────────────────

  function renderAccount() {
    app.className = 'app page narrow';
    var a = S.access;
    app.innerHTML = '<div class="page-head"><h1>My account</h1><button class="btn" id="out">Sign out</button></div>'
      + '<section class="card"><dl class="facts"><dt>Name</dt><dd>' + esc(S.user.name) + '</dd><dt>Mobile</dt><dd>' + esc(S.user.mobile) + '</dd><dt>Role</dt><dd>' + esc(S.user.roleLabel) + '</dd><dt>Plants</dt><dd>' + esc(plantNames(a.plants) || 'none') + '</dd><dt>Prices</dt><dd>' + (a.seePrices ? 'Can see' : 'Hidden') + '</dd><dt>Tools</dt><dd>' + a.tools.length + '</dd></dl>'
      + '<p class="hint">To see the list, ask the agent “Which tools can I use?”. To change it, ask the super admin.</p></section>' + pinForm(false);
    $('#out').onclick = function () { signOut(); };
    bindPinForm(function (session) { saveToken(session.token); renderAccount(); toast('PIN changed. Your other devices are signed out.'); });
  }

  // ── routing ─────────────────────────────────────────────────────────

  function route() {
    if (!S.user || S.user.mustChangePin) return;
    clearTimeout(poll);
    if ($('#dialog').open) $('#dialog').close();
    var parts = location.hash.replace(/^#\/?/, '').split('/');
    var page = parts[0] || 'chat';
    if ((page === 'users' || page === 'activity') && !isSuper()) page = 'chat';
    all('nav a', topbar).forEach(function (l) { if (l.dataset.page === page) l.setAttribute('aria-current', 'page'); else l.removeAttribute('aria-current'); });
    window.scrollTo(0, 0);
    if (page === 'users') return parts[1] ? renderUser(parts[1]) : renderUsers();
    if (page === 'activity') return renderActivity();
    if (page === 'account') return renderAccount();
    return renderChat(page === 'chat' && parts[1] ? parts[1] : null);
  }
  window.addEventListener('hashchange', route);

  function start() {
    if (!S.token) return renderLogin();
    api('GET', '/session').then(signedIn).catch(function (err) {
      if (err.handled) return;
      app.className = 'app center';
      app.innerHTML = '<div class="card sign-in"><p role="alert">' + esc(err.message) + '</p><button class="btn primary wide" id="retry">Try again</button></div>';
      $('#retry').onclick = start;
    });
  }
  start();
})();
