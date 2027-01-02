/* Cloud sync for جرد الوردية.
   The app keeps its data in localStorage; this file copies that same document to a Supabase row
   owned by the signed-in account, so a lost phone no longer means lost shifts, and two devices see
   the same data.

   It is a separate file on purpose: the app itself stays one self-contained page, and everything
   here can fail (no network, no session, Supabase down) without touching how the app works
   offline. Nothing is sent anywhere until someone signs in. */
(function () {
  'use strict';

  /* Project "matrix" on the Supabase free plan. The publishable key is meant to be public: every
     row is protected by row level security, and the table only grants access to signed-in users. */
  var SB = 'https://pdhaeuzgwtehuyitvqkz.supabase.co';
  var ANON = 'sb_publishable_TGlwsALXsHFRJAUD9P6YgA_dg_jurWn';

  var KEY = 'shiftInventory.v2'; /* the document the app saves */
  var SK = 'shiftInventory.sync.v1'; /* session + last synced revision */
  var VK = SK + '.verifier'; /* PKCE verifier, kept across the Google redirect */
  var RK = 'shiftInventory.sync.reloaded'; /* stops an adopt-and-reload loop */

  /* The Google provider is configured in the Supabase project (client "shift-inventory web" in the
     Google Cloud project shift-inventory-519208), so one-tap sign-in is the first choice. The emailed
     code stays as the fallback for a phone where the Google flow cannot run. */
  var GOOGLE_READY = true;

  /* ---------- inside the Android app ---------- */
  /* The Android app is a WebView around this page, and Google refuses its sign-in screen inside a
     WebView: it reads the wrapper as an unsafe browser and stops. So inside the app the Google
     button asks the wrapper to open the sign-in in the phone's own browser, and the answer comes
     back on the app's own address (eg.matrix.shiftinventory://auth). The page knows where it is by
     the marker the wrapper adds to its user agent, and talks to the wrapper through the bridge it
     installs; in an ordinary browser neither exists and nothing here changes. */
  var APP = / ShiftInventoryApp\/(\d+)/.test(navigator.userAgent || '');
  var HANDOFF = 'eg.matrix.shiftinventory://auth';
  var PK = SK + '.pending'; /* the code the app is still owed, kept by the browser that got it */

  function app() {
    return APP && window.ShiftAppBridge ? window.ShiftAppBridge : null;
  }

  function readRaw(k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  }
  function writeRaw(k, v) {
    try {
      localStorage.setItem(k, v);
      return true;
    } catch (e) {
      return false;
    }
  }
  function readJSON(k) {
    var r = readRaw(k);
    if (!r) return null;
    try {
      return JSON.parse(r);
    } catch (e) {
      return null;
    }
  }

  var S = readJSON(SK) || null;

  /* ---------- auth ---------- */
  function now() {
    return Math.floor(Date.now() / 1000);
  }
  function b64url(buf) {
    var bytes = new Uint8Array(buf),
      s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function randomVerifier() {
    var a = new Uint8Array(32);
    crypto.getRandomValues(a);
    return b64url(a);
  }
  function sha256(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(b64url);
  }
  function post(path, body, token) {
    var headers = { apikey: ANON, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    return fetch(SB + path, { method: 'POST', headers: headers, body: JSON.stringify(body) }).then(
      function (r) {
        return r.text().then(function (t) {
          var d;
          try {
            d = t ? JSON.parse(t) : null;
          } catch (e) {
            d = null;
          }
          return { ok: r.ok, status: r.status, data: d || {} };
        });
      }
    );
  }
  function setSession(d) {
    S = {
      uid: (d.user && d.user.id) || (S && S.uid) || '',
      email: (d.user && d.user.email) || (S && S.email) || '',
      access: d.access_token || '',
      refresh: d.refresh_token || (S && S.refresh) || '',
      exp: now() + (d.expires_in || 3600),
      rev: (S && S.rev) || 0,
      at: (S && S.at) || '',
    };
    writeRaw(SK, JSON.stringify(S));
    /* The wrapper keeps its own copy: it is what signs the app in again if this storage is ever
       lost, or if the page never took the hand-off. */
    var a = app();
    if (a && typeof a.saveSession === 'function') {
      try {
        a.saveSession(JSON.stringify(S));
      } catch (e) {}
    }
  }
  function signOut() {
    S = null;
    try {
      localStorage.removeItem(SK);
    } catch (e) {}
    var a = app();
    if (a && typeof a.clearSession === 'function') {
      try {
        a.clearSession();
      } catch (e) {}
    }
    lastPushed = null;
    render();
  }
  /* A session the wrapper was handed earlier, for an app that opens without one. */
  function restoreFromApp() {
    var a = app();
    if (!a || typeof a.restore !== 'function') return;
    var d;
    try {
      d = JSON.parse(a.restore() || 'null');
    } catch (e) {
      return;
    }
    if (!d || !d.access) return;
    setSession({
      access_token: d.access,
      refresh_token: d.refresh,
      expires_in: Math.max(0, (d.exp || 0) - now()),
      user: { id: d.uid, email: d.email },
    });
  }
  /* The access token lasts an hour; the refresh token is what keeps the phone signed in. */
  function ensureToken() {
    if (!S) return Promise.resolve(false);
    if (S.access && S.exp - 120 > now()) return Promise.resolve(true);
    if (!S.refresh) return Promise.resolve(false);
    return post('/auth/v1/token?grant_type=refresh_token', { refresh_token: S.refresh })
      .then(function (r) {
        if (r.ok && r.data.access_token) {
          setSession(r.data);
          return true;
        }
        return false;
      })
      .catch(function () {
        return false;
      });
  }
  function startGoogle() {
    var v = randomVerifier();
    writeRaw(VK, v);
    sha256(v).then(function (challenge) {
      var url =
        SB +
        '/auth/v1/authorize?provider=google&redirect_to=' +
        encodeURIComponent(location.origin + location.pathname) +
        '&code_challenge=' +
        challenge +
        '&code_challenge_method=s256';
      var a = app();
      /* Inside the app the browser takes it: Google will not show its sign-in in a WebView. */
      if (a && typeof a.openAuth === 'function') {
        try {
          a.openAuth(url);
          return;
        } catch (e) {}
      }
      location.href = url;
    });
  }
  /* Coming back from Google: the code in the address bar is swapped for a session. */
  function finishRedirect() {
    var code = null;
    try {
      code = new URLSearchParams(location.search).get('code');
    } catch (e) {}
    if (!code) return;
    var v = readRaw(VK);
    if (!v) return;
    post('/auth/v1/token?grant_type=pkce', { auth_code: code, code_verifier: v }).then(
      function (r) {
        if (r.ok && r.data.access_token) {
          setSession(r.data);
          try {
            localStorage.removeItem(VK);
          } catch (e) {}
          try {
            history.replaceState(history.state, '', location.pathname + location.hash);
          } catch (e) {}
          render();
          syncNow();
        } else {
          /* The wrapper is holding this code and would open it again on the next launch. Tell it the
             exchange failed so it drops the dead code and asks the browser once more instead. */
          var a = app();
          if (a && a.handoffFailed) {
            try {
              a.handoffFailed();
            } catch (e) {}
          }
          toast('الدخول مش كامل. جرّب تاني.');
        }
      }
    );
  }
  function sendCode(email) {
    /* The link has to come back to this page. The project's Site URL is one address for the whole
       project, so the request names the page it was made from. GoTrue reads the return address from
       the redirect_to query parameter, and ignores it unless the page is on the project's allowed
       redirect list. */
    var back = encodeURIComponent(location.origin + location.pathname);
    return post('/auth/v1/otp?redirect_to=' + back, { email: email, create_user: true });
  }
  /* One claim out of a signed-in token, without verifying it: the server checks the token on every
     call, so this only fills in the address and the id the card shows. */
  function claim(token, name) {
    try {
      var part = String(token).split('.')[1] || '';
      var b = part.replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      return JSON.parse(atob(b))[name] || '';
    } catch (e) {
      return '';
    }
  }
  /* The link in the email comes back with the session in the address fragment (#access_token=…),
     which is all this needs to sign the phone in. Nothing is typed and no code is checked. */
  function finishEmailLink() {
    var raw = String(location.hash || '').replace(/^#/, '');
    if (!raw) return false;
    var p = new URLSearchParams(raw);
    var access = p.get('access_token');
    if (!access) {
      if (p.get('error') || p.get('error_description'))
        toast('اللينك مش شغال أو انتهى. اطلب لينك جديد.');
      return false;
    }
    setSession({
      access_token: access,
      refresh_token: p.get('refresh_token') || '',
      expires_in: Number(p.get('expires_in') || 3600),
      user: { id: claim(access, 'sub'), email: claim(access, 'email') },
    });
    try {
      history.replaceState(history.state, '', location.pathname + location.search);
    } catch (e) {}
    render();
    syncNow();
    toast('دخلت. البيانات بقت على النت كمان.');
    return true;
  }

  /* ---------- handing the session back to the app ---------- */
  /* The sign-in happened in the phone's browser, so the session is in that browser and the app is
     still signed out. The answer belongs to the app, so the page puts a way back on screen and the
     wrapper opens itself on it. A code this window cannot redeem (no verifier here) is the app's
     own sign-in; a hand-off the app asked for carries whatever this browser holds. */
  function handBack() {
    if (APP) return false;
    var code = '';
    try {
      code = new URLSearchParams(location.search).get('code') || '';
    } catch (e) {}
    var asked = false;
    try {
      asked = new URLSearchParams(location.search).get('handoff') === '1';
    } catch (e) {}
    if (!code && !asked) return false;

    var target = '';
    if (code && !readRaw(VK)) {
      writeRaw(PK, code);
      target = HANDOFF + '?code=' + encodeURIComponent(code);
    } else if (asked) {
      var pending = readRaw(PK);
      var frag = String(location.hash || '').replace(/^#/, '');
      if (pending) target = HANDOFF + '?code=' + encodeURIComponent(pending);
      else if (S && S.access) target = HANDOFF + '#' + sessionFragment(S);
      else if (/(^|&)access_token=/.test(frag)) target = HANDOFF + '#' + frag;
    }
    if (!target) return false;
    handBackScreen(target);
    return true;
  }
  /* The session this browser is holding, written the way the page reads one back. */
  function sessionFragment(s) {
    return (
      'access_token=' +
      encodeURIComponent(s.access) +
      '&refresh_token=' +
      encodeURIComponent(s.refresh || '') +
      '&expires_in=' +
      Math.max(0, (s.exp || 0) - now())
    );
  }
  /* One button, on the app's own address. Not taken by itself: a phone with no app to open the
     address would replace this screen with an error page and leave nothing to press. */
  function handBackScreen(target) {
    var d = document.createElement('div');
    d.id = 'syncHandBack';
    d.setAttribute('role', 'dialog');
    d.style.cssText =
      'position:fixed;inset:0;z-index:99999;background:var(--bg,#f4f7f6);color:var(--ink,#132522);' +
      'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;' +
      'padding:24px;text-align:center';
    d.innerHTML =
      '<div style="font-size:22px;font-weight:700">تم الدخول ✓</div>' +
      '<div style="color:var(--muted,#61736f);line-height:1.8;max-width:22rem">' +
      'الدخول تم في المتصفح. ارجع لتطبيق جرد الوردية عشان تكمّل من جواه.</div>' +
      '<a class="btn wide" id="syncHandBackGo" href="' +
      esc(target) +
      '" style="display:block;text-decoration:none;max-width:20rem;width:100%">افتح التطبيق</a>';
    document.body.appendChild(d);
  }

  /* ---------- the document ---------- */
  function blank() {
    return { items: [], shifts: [], draft: null };
  }
  function stamp(d) {
    return d ? d.updatedAt || d.startedAt || '' : '';
  }
  /* ---------- what was deleted ---------- */
  /* A union of two copies puts back whatever the other side still has, so a shift deleted on this
     phone came back from every phone that still had it. A deletion is therefore written into the
     document itself: the id, and when it went. app.js keeps the same record for two tabs on one
     phone (state.tombs, with tombShifts and tombItems on top of it); this one travels with the
     document, so a fresh install, another phone and a restore from the cloud all see it. */
  function tombsOf(d) {
    var t = (d && d.tombs) || {};
    return {
      shifts: (t.shifts && typeof t.shifts === 'object' && t.shifts) || {},
      items: (t.items && typeof t.items === 'object' && t.items) || {},
    };
  }
  function unionTombs(a, b) {
    var out = { shifts: {}, items: {} };
    ['shifts', 'items'].forEach(function (k) {
      [a[k], b[k]].forEach(function (src) {
        Object.keys(src || {}).forEach(function (id) {
          var at = String(src[id] || '');
          if (!out[k][id] || at > out[k][id]) out[k][id] = at;
        });
      });
    });
    return out;
  }
  /* The copy changed last, so a sale price typed on one phone is not replaced by a phone that still
     has the old one. With no stamp on either side this phone's copy stays, which is what the app
     already does between two tabs. */
  function newer(a, b) {
    if (!a) return b;
    if (!b) return a;
    return String(b.editedAt || '') > String(a.editedAt || '') ? b : a;
  }
  /* A shift's own stamp: when its counts were last corrected, otherwise when it was saved. Two phones
     hold the same savedAt for the same sheet, so this only separates a corrected sheet from an older
     copy of it. With neither side stamped the copy on this phone stays, as it always has. */
  function shiftStamp(sh) {
    return sh ? String(sh.editedAt || sh.savedAt || '') : '';
  }
  function newerShift(a, b) {
    if (!a) return b;
    if (!b) return a;
    return shiftStamp(b) > shiftStamp(a) ? b : a;
  }

  /* Union of two copies: nothing is dropped, and for the same shift or draft the newer one wins.
     An item changed here wins over the same item on the other side by the stamp the app puts on it
     (markItem in app.js), a shift whose counts were corrected wins by the same rule, and a record
     either side deleted is left out however the other side has it. */
  function merge(local, remote) {
    local = local || blank();
    remote = remote || blank();
    var tombs = unionTombs(tombsOf(local), tombsOf(remote));
    var mine = {},
      theirs = {};
    (local.items || []).forEach(function (it) {
      if (it && it.id && !tombs.items[it.id]) mine[it.id] = it;
    });
    (remote.items || []).forEach(function (it) {
      if (it && it.id && !tombs.items[it.id]) theirs[it.id] = it;
    });
    var items = [],
      seen = {};
    /* This phone's order is kept; an item only the other side has is added after it. */
    (local.items || []).forEach(function (it) {
      if (!it || !it.id || seen[it.id] || tombs.items[it.id]) return;
      seen[it.id] = 1;
      items.push(newer(mine[it.id], theirs[it.id]));
    });
    (remote.items || []).forEach(function (it) {
      if (!it || !it.id || seen[it.id] || tombs.items[it.id]) return;
      seen[it.id] = 1;
      items.push(newer(mine[it.id], theirs[it.id]));
    });
    var shifts = [],
      seenS = {},
      mineS = {},
      theirsS = {};
    (local.shifts || []).forEach(function (sh) {
      if (sh && sh.id && !tombs.shifts[sh.id]) mineS[sh.id] = sh;
    });
    (remote.shifts || []).forEach(function (sh) {
      if (sh && sh.id && !tombs.shifts[sh.id]) theirsS[sh.id] = sh;
    });
    /* This phone's order is kept, and for a shift both sides hold the copy changed last wins: a count
       corrected on one phone is not put back by a phone that still has the old sheet. */
    (local.shifts || []).concat(remote.shifts || []).forEach(function (sh) {
      if (sh && sh.id && !seenS[sh.id] && !tombs.shifts[sh.id]) {
        seenS[sh.id] = 1;
        shifts.push(newerShift(mineS[sh.id], theirsS[sh.id]));
      }
    });
    shifts.sort(function (a, b) {
      return String(b.savedAt || '').localeCompare(String(a.savedAt || ''));
    });
    var ld = local.draft,
      rd = remote.draft,
      draft = stamp(rd) > stamp(ld) ? rd : ld || rd;
    var out = { items: items, shifts: shifts, draft: draft || null };
    /* Left out while nothing is deleted, so a document that never had a deletion keeps its shape
       and the two copies still compare equal. */
    if (Object.keys(tombs.shifts).length || Object.keys(tombs.items).length) out.tombs = tombs;
    return out;
  }

  function pull() {
    return fetch(
      SB + '/rest/v1/app_state?select=doc,rev,updated_at&user_id=eq.' + encodeURIComponent(S.uid),
      { headers: { apikey: ANON, Authorization: 'Bearer ' + S.access } }
    ).then(function (r) {
      if (r.status === 401) return { unauthorized: true };
      return r.json().then(function (rows) {
        return { row: (rows && rows[0]) || null };
      });
    });
  }
  function push(doc) {
    var body = {
      user_id: S.uid,
      doc: doc,
      device: String(navigator.userAgent || '').slice(0, 120),
    };
    return fetch(SB + '/rest/v1/app_state?on_conflict=user_id', {
      method: 'POST',
      headers: {
        apikey: ANON,
        Authorization: 'Bearer ' + S.access,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().then(function (rows) {
        var row = rows && rows[0];
        if (row) {
          S.rev = row.rev;
          S.at = new Date().toISOString();
          writeRaw(SK, JSON.stringify(S));
        }
        lastPushed = JSON.stringify(doc);
        return row;
      });
    });
  }

  /* ---------- sync cycle ---------- */
  var busy = false,
    lastPushed = null,
    lastMsg = '',
    /* The email box stays open across a re-render, and the address the link went to is kept so the
       card can say where to look for it. */
    linkOpen = false,
    linkEmail = '',
    linkSent = false;

  function adopt(row) {
    var str = JSON.stringify(row.doc || blank());
    if (str === readRaw(KEY)) {
      S.rev = row.rev;
      writeRaw(SK, JSON.stringify(S));
      return;
    }
    writeRaw(KEY, str);
    try {
      localStorage.setItem(KEY + '.bak', str);
    } catch (e) {}
    S.rev = row.rev;
    S.at = new Date().toISOString();
    writeRaw(SK, JSON.stringify(S));
    /* The app read its state when it opened, so the page has to open again to show the new data.
       The flag stops a second reload if the two sides still disagree. */
    if (!readRaw(RK)) {
      writeRaw(RK, '1');
      location.reload();
      return;
    }
  }

  function syncNow() {
    if (!S || busy) return Promise.resolve(false);
    if (navigator.onLine === false) return Promise.resolve(false);
    busy = true;
    lastMsg = 'بزامن…';
    render();
    return ensureToken()
      .then(function (ok) {
        if (!ok) {
          busy = false;
          render();
          return false;
        }
        return pull().then(function (res) {
          if (res.unauthorized) {
            signOut();
            return false;
          }
          var local = readJSON(KEY) || blank();
          if (!res.row)
            return push(local).then(function () {
              return true;
            });
          /* Compare the documents themselves, never a revision counter: a change made on this
             phone since the last push has to go up even when the row's revision looks unchanged. */
          var remote = res.row.doc || blank();
          var localStr = JSON.stringify(local);
          var remoteStr = JSON.stringify(remote);
          if (localStr === remoteStr) {
            S.rev = res.row.rev;
            S.at = new Date().toISOString();
            writeRaw(SK, JSON.stringify(S));
            lastPushed = localStr;
            return true;
          }
          var merged = merge(local, remote);
          if (JSON.stringify(merged) === remoteStr) {
            adopt(res.row);
            return true;
          }
          return push(merged).then(function () {
            if (JSON.stringify(merged) !== JSON.stringify(local)) {
              writeRaw(KEY, JSON.stringify(merged));
              writeRaw(KEY + '.bak', JSON.stringify(merged));
              if (!readRaw(RK)) {
                writeRaw(RK, '1');
                location.reload();
              }
            }
            return true;
          });
        });
      })
      .catch(function () {
        return false;
      })
      .then(function (ok) {
        busy = false;
        lastMsg = ok
          ? 'متزامن ✓'
          : navigator.onLine === false
            ? 'مفيش نت — هيبعت لما يرجع'
            : 'المزامنة مش شغالة دلوقتي';
        render();
        return ok;
      });
  }

  /* Anything the app saves is pushed shortly after it lands, without the app knowing about this
     file. A cheap comparison keeps an idle phone from talking to the server at all. */
  function watchLocal() {
    setInterval(function () {
      if (!S) return;
      var raw = readRaw(KEY);
      if (!raw) return;
      if (raw === lastPushed) return;
      if (readRaw(RK)) {
        try {
          localStorage.removeItem(RK);
        } catch (e) {}
        lastPushed = raw;
        return;
      }
      syncNow();
    }, 3000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && S) syncNow();
    });
    window.addEventListener('online', function () {
      if (S) syncNow();
    });
  }

  /* ---------- the card on the الورديات screen ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function toast(msg) {
    if (typeof window.toast === 'function') {
      window.toast(msg);
      return;
    }
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText =
      'position:fixed;bottom:80px;right:16px;left:16px;background:#222;color:#fff;padding:12px;border-radius:10px;z-index:9999;text-align:center';
    document.body.appendChild(t);
    setTimeout(function () {
      t.remove();
    }, 3000);
  }
  function when(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return (
      d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }) +
      ' ' +
      d.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
    );
  }

  /* The link goes to the address the person typed, never to one written into this file. The field is
     read as it is, so an emptied field asks for an address instead of quietly reusing the last one. */
  function fieldEmail() {
    var el = document.getElementById('syncEmailInput');
    return el ? String(el.value == null ? '' : el.value).trim() : '';
  }
  function looksLikeEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  }

  function cardHTML() {
    var h = '<details class="backup-disclosure" id="syncCard"><summary>المزامنة السحابية</summary>';
    h += '<div class="backup-panel">';
    if (!S) {
      h +=
        '<div class="note" style="margin:12px 0 0">بياناتك على التليفون ده بس. لو ضاع أو اتمسح، النسخة الاحتياطية هي اللي بتحميك. سجّل دخول بحسابك عشان تبقى على النت كمان وتلاقيها من أي تليفون.</div>';
      if (GOOGLE_READY) {
        h += '<button class="btn wide" id="syncGoogle">الدخول بحساب جوجل</button>';
        h +=
          '<div class="note tight" style="margin:6px 0 16px">ده الطريق العادي: بتدخل مرة واحدة وبيفضل داخل لوحده.</div>';
      }
      h +=
        '<div class="note tight" style="margin:0 0 6px">' +
        (GOOGLE_READY ? 'مش قادر تدخل بحساب جوجل؟ ' : '') +
        'تقدر تدخل بلينك على إيميلك:' +
        '</div>';
      h += '<button class="btn ghost wide" id="syncLink">الدخول بلينك على الإيميل</button>';
      h +=
        '<div id="syncLinkBox"' +
        (linkOpen ? '' : ' hidden') +
        '>' +
        '<div class="note tight" style="margin-top:10px">اكتب إيميلك وهنبعت عليه لينك. تفتح اللينك من التليفون ده، والبرنامج يدخلك لوحده — مفيش كود تكتبه.</div>' +
        '<input type="email" id="syncEmailInput" inputmode="email" autocomplete="email" placeholder="الإيميل" aria-label="الإيميل" value="' +
        esc(linkEmail) +
        '" style="width:100%;padding:12px;border-radius:10px;margin:8px 0">' +
        '<button class="btn wide" id="syncLinkSend">ابعت اللينك</button>' +
        (linkSent
          ? '<div class="note tight" id="syncLinkSent">بعتنا لينك على ' +
            esc(linkEmail) +
            '. افتحه من التليفون ده وهتدخل. لو مش لاقيه، بص في السبام.</div>'
          : '') +
        '</div>';
    } else {
      h +=
        '<div class="note" style="margin:12px 0 0">متزامن مع <b>' +
        esc(S.email || 'حسابك') +
        '</b>. البيانات بقت على النت كمان، فأي تليفون تدخل منه تلاقي شغلك.</div>';
      h += '<div class="note tight">آخر مزامنة: ' + esc(when(S.at) || 'لسه') + '</div>';
      h += '<button class="btn wide" id="syncNow">زامن دلوقتي</button>';
      h += '<button class="btn ghost small wide" id="syncOut">خروج من الحساب</button>';
    }
    if (lastMsg) h += '<div class="note tight" id="syncMsg">' + esc(lastMsg) + '</div>';
    h += '</div></details>';
    return h;
  }

  function render() {
    var card = document.getElementById('syncCard');
    if (!card) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = cardHTML();
    card.replaceWith(wrap.firstChild);
    wire();
  }

  function wire() {
    var g = document.getElementById('syncGoogle');
    if (g)
      g.addEventListener('click', function () {
        startGoogle();
      });
    var l = document.getElementById('syncLink');
    if (l)
      l.addEventListener('click', function () {
        linkOpen = true;
        var box = document.getElementById('syncLinkBox');
        if (box) box.hidden = false;
        var f = document.getElementById('syncEmailInput');
        if (f) f.focus();
      });
    var send = document.getElementById('syncLinkSend');
    if (send)
      send.addEventListener('click', function () {
        var email = fieldEmail();
        if (!looksLikeEmail(email)) {
          toast('اكتب إيميل صح الأول.');
          return;
        }
        send.disabled = true;
        sendCode(email)
          .then(function (r) {
            send.disabled = false;
            if (!r.ok) {
              toast('مش قادر أبعت اللينك دلوقتي. جرّب تاني بعد شوية.');
              return;
            }
            linkEmail = email;
            linkSent = true;
            linkOpen = true;
            render();
            toast('بعتنا اللينك على ' + email);
          })
          .catch(function () {
            send.disabled = false;
            toast('مفيش نت أو السيرفر مش رادّ. جرّب تاني.');
          });
      });
    var n = document.getElementById('syncNow');
    if (n)
      n.addEventListener('click', function () {
        n.disabled = true;
        syncNow().then(function () {
          n.disabled = false;
        });
      });
    var o = document.getElementById('syncOut');
    if (o)
      o.addEventListener('click', function () {
        signOut();
        toast('خرجت. البيانات على التليفون زي ما هي.');
      });
  }

  /* The card lives on the same screen as the backup card. The app re-renders that screen on every
     visit, so the card is put back whenever it disappears. */
  function placeCard() {
    if (document.getElementById('syncCard')) return;
    var anchor = document.querySelector('.backup-disclosure');
    if (!anchor) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = cardHTML();
    anchor.parentNode.insertBefore(wrap.firstChild, anchor.nextSibling);
    wire();
  }

  function boot() {
    if (!S) restoreFromApp();
    if (!handBack()) {
      finishRedirect();
      finishEmailLink();
    }
    /* The wrapper hands a session back by opening this same page with the session in the address
       fragment. When the page is already open, only the fragment changes and the browser does not
       reload it, so the session is read here too instead of at load only. */
    window.addEventListener('hashchange', function () {
      if (!S) finishEmailLink();
    });
    placeCard();
    new MutationObserver(function () {
      placeCard();
    }).observe(document.body, { childList: true, subtree: true });
    if (S) {
      syncNow();
      watchLocal();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
