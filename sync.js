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
  }
  function signOut() {
    S = null;
    try {
      localStorage.removeItem(SK);
    } catch (e) {}
    lastPushed = null;
    render();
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
      location.href =
        SB +
        '/auth/v1/authorize?provider=google&redirect_to=' +
        encodeURIComponent(location.origin + location.pathname) +
        '&code_challenge=' +
        challenge +
        '&code_challenge_method=s256';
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
          toast('الدخول مش كامل. جرّب تاني.');
        }
      }
    );
  }
  function sendCode(email) {
    return post('/auth/v1/otp', { email: email, create_user: true });
  }
  function checkCode(email, token) {
    return post('/auth/v1/verify', { type: 'email', email: email, token: token }).then(
      function (r) {
        if (r.ok && r.data.access_token) {
          setSession(r.data);
          render();
          return syncNow().then(function () {
            return true;
          });
        }
        return false;
      }
    );
  }

  /* ---------- the document ---------- */
  function blank() {
    return { items: [], shifts: [], draft: null };
  }
  function stamp(d) {
    return d ? d.updatedAt || d.startedAt || '' : '';
  }
  /* Union of two copies: nothing is dropped, and for the same shift or draft the newer one wins.
     Items carry no timestamp, so the copy on this phone wins for the same item id. */
  function merge(local, remote) {
    local = local || blank();
    remote = remote || blank();
    var items = [],
      seen = {};
    (local.items || []).forEach(function (it) {
      if (it && it.id && !seen[it.id]) {
        seen[it.id] = 1;
        items.push(it);
      }
    });
    (remote.items || []).forEach(function (it) {
      if (it && it.id && !seen[it.id]) {
        seen[it.id] = 1;
        items.push(it);
      }
    });
    var shifts = [],
      seenS = {};
    (local.shifts || []).concat(remote.shifts || []).forEach(function (sh) {
      if (sh && sh.id && !seenS[sh.id]) {
        seenS[sh.id] = 1;
        shifts.push(sh);
      }
    });
    shifts.sort(function (a, b) {
      return String(b.savedAt || '').localeCompare(String(a.savedAt || ''));
    });
    var ld = local.draft,
      rd = remote.draft,
      draft = stamp(rd) > stamp(ld) ? rd : ld || rd;
    return {
      items: items.length ? items : local.items || [],
      shifts: shifts,
      draft: draft || null,
    };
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
    /* The email box stays open across a re-render, and the address the code went to is kept so the
       code is always checked against the address it was sent to. */
    codeOpen = false,
    codeEmail = '';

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

  /* The code goes to the address the person typed, never to one written into this file. The field is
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
        '<div class="note" style="margin:12px 0 0">بياناتك على التليفون ده بس. لو ضاع أو اتمسح، الباك أب هو اللي بيحميك. سجّل دخول بحسابك عشان تبقى على النت كمان وتلاقيها من أي تليفون.</div>';
      if (GOOGLE_READY) h += '<button class="btn wide" id="syncGoogle">الدخول بحساب جوجل</button>';
      h += '<button class="btn ghost wide" id="syncCode">الدخول بكود على الإيميل</button>';
      h +=
        '<div id="syncCodeBox"' +
        (codeOpen ? '' : ' hidden') +
        '>' +
        '<div class="note tight" style="margin-top:10px">اكتب إيميلك، وهنبعت عليه كود. بعد ما يوصلك اكتبه هنا.</div>' +
        '<input type="email" id="syncEmailInput" inputmode="email" autocomplete="email" placeholder="الإيميل" aria-label="الإيميل" value="' +
        esc(codeEmail) +
        '" style="width:100%;padding:12px;border-radius:10px;margin:8px 0">' +
        '<button class="btn wide" id="syncCodeSend">ابعت الكود</button>' +
        '<input type="text" id="syncCodeInput" inputmode="numeric" autocomplete="one-time-code" placeholder="الكود" aria-label="كود الدخول" style="width:100%;padding:12px;border-radius:10px;margin:8px 0">' +
        '<button class="btn wide" id="syncCodeGo">دخول</button></div>';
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
    var c = document.getElementById('syncCode');
    if (c)
      c.addEventListener('click', function () {
        codeOpen = true;
        var box = document.getElementById('syncCodeBox');
        if (box) box.hidden = false;
        var f = document.getElementById('syncEmailInput');
        if (f) f.focus();
      });
    var send = document.getElementById('syncCodeSend');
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
              toast('مش قادر أبعت الكود دلوقتي. جرّب تاني بعد شوية.');
              return;
            }
            /* Only an address that actually received a code can be the one the code is checked
               against, so the send is what sets it. */
            codeEmail = email;
            codeOpen = true;
            var box = document.getElementById('syncCodeBox');
            if (box) box.hidden = false;
            toast('بعتنا الكود على ' + email);
            var f = document.getElementById('syncCodeInput');
            if (f) f.focus();
          })
          .catch(function () {
            send.disabled = false;
            toast('مفيش نت أو السيرفر مش رادّ. جرّب تاني.');
          });
      });
    var go = document.getElementById('syncCodeGo');
    if (go)
      go.addEventListener('click', function () {
        var code = (document.getElementById('syncCodeInput') || {}).value || '';
        code = code.trim();
        if (!code) return;
        if (!codeEmail) {
          toast('اطلب كود الأول: اكتب إيميلك واضغط ابعت الكود.');
          return;
        }
        go.disabled = true;
        checkCode(codeEmail, code)
          .then(function (ok) {
            go.disabled = false;
            if (!ok) toast('الكود مش صح أو انتهى. اطلب كود جديد.');
          })
          .catch(function () {
            go.disabled = false;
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
    finishRedirect();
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
