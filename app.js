(function () {
  'use strict';
  var KEY = 'shiftInventory.v2',
    BKEY = 'shiftInventory.v2.bak',
    OLDKEY = 'shiftInventory.v1',
    TKEY = 'shiftInventory.theme';
  var MONTHS = [
    'يناير',
    'فبراير',
    'مارس',
    'أبريل',
    'مايو',
    'يونيو',
    'يوليو',
    'أغسطس',
    'سبتمبر',
    'أكتوبر',
    'نوفمبر',
    'ديسمبر',
  ];
  var AR_D = '\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669';
  var FA_D = '\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9';

  var state,
    screen = 'home',
    arg = null;
  /* The name an item had when its field was focused, so an emptied field can put it back. */
  var nameUndo = {};
  var qOpen = '',
    qAdd = '',
    qClose = '',
    qItems = '';

  function $(id) {
    return document.getElementById(id);
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function num(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }
  function iso(s) {
    return '\u2066' + s + '\u2069';
  }
  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function fmtDate(s) {
    if (!s) return '';
    var p = String(s).split('-').map(Number);
    if (p.length < 3 || !p[0]) return s;
    return p[2] + ' ' + MONTHS[p[1] - 1] + ' ' + p[0];
  }
  function fmtDayMonth(s) {
    if (!s) return '';
    var p = String(s).split('-').map(Number);
    if (p.length < 3 || !p[0]) return s;
    return p[2] + ' ' + MONTHS[p[1] - 1];
  }
  function fmtTime(v) {
    if (!v) return '';
    var d = new Date(v);
    if (isNaN(d.getTime())) return '';
    var h = d.getHours(),
      ap = h >= 12 ? 'م' : 'ص',
      hh = h % 12;
    if (hh === 0) hh = 12;
    return hh + ':' + pad2(d.getMinutes()) + ' ' + ap;
  }
  function timeRange(sh) {
    var a = fmtTime(sh && sh.startedAt),
      b = fmtTime(sh && (sh.finishedAt || sh.savedAt));
    if (a && b && a !== b) return a + ' – ' + b;
    return a || b || '';
  }
  function fmtDuration(ms) {
    if (!(ms > 0)) return '';
    var m = Math.round(ms / 60000),
      h = Math.floor(m / 60);
    m = m % 60;
    var hs = '',
      ms2 = '';
    if (h > 0)
      hs =
        h === 1
          ? 'ساعة'
          : h === 2
            ? 'ساعتين'
            : h <= 10
              ? fmtNum(h) + ' ساعات'
              : fmtNum(h) + ' ساعة';
    if (m > 0)
      ms2 =
        m === 1
          ? 'دقيقة'
          : m === 2
            ? 'دقيقتين'
            : m <= 10
              ? fmtNum(m) + ' دقايق'
              : fmtNum(m) + ' دقيقة';
    if (hs && ms2) return hs + ' و' + ms2;
    return hs || ms2 || 'أقل من دقيقة';
  }
  function workedFor(sh) {
    var a = sh && sh.startedAt ? new Date(sh.startedAt).getTime() : 0;
    var e =
      sh && (sh.finishedAt || sh.savedAt) ? new Date(sh.finishedAt || sh.savedAt).getTime() : 0;
    if (!a || !e || e <= a) return '';
    return fmtDuration(e - a);
  }
  function shiftWhen(sh) {
    var s = fmtDate(sh.date);
    if (sh.type) s += ' · ' + sh.type;
    var r = timeRange(sh);
    if (r) s += ' · ' + r;
    return s;
  }
  /* A shift that runs past midnight must say which day it ended on. */
  function endDayNote(sh) {
    var end = sh.finishedAt || sh.savedAt;
    if (!end) return '';
    var d = new Date(end);
    if (isNaN(d)) return '';
    var iso =
      d.getFullYear() +
      '-' +
      ('0' + (d.getMonth() + 1)).slice(-2) +
      '-' +
      ('0' + d.getDate()).slice(-2);
    if (iso === String(sh.date)) return '';
    return ' · ' + fmtDayMonth(iso);
  }
  function shiftMeta(sh) {
    var out = [],
      a = fmtTime(sh.startedAt),
      b = fmtTime(sh.finishedAt || sh.savedAt);
    if (a && b) out.push('من ' + a + ' لـ ' + b + endDayNote(sh));
    else if (a) out.push('بداية ' + a);
    var w = workedFor(sh);
    if (w) out.push('مدة الشغل <b>' + w + '</b>');
    if (sh.editedAt) out.push('اتعدلت <b>' + fmtTime(sh.editedAt) + '</b>');
    return out.join('<br>');
  }
  function fmtNum(n) {
    var neg = n < 0;
    n = Math.abs(n);
    var r = Math.round(n * 100) / 100;
    var s = r % 1 === 0 ? String(Math.round(r)) : r.toFixed(2);
    var p = s.split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + p.join('.');
  }
  function uid(p) {
    return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function digitsOnly(v) {
    var out = '';
    for (var i = 0; i < v.length; i++) {
      var c = v.charAt(i),
        a = AR_D.indexOf(c),
        f = FA_D.indexOf(c);
      if (a >= 0) out += String(a);
      else if (f >= 0) out += String(f);
      else if (c >= '0' && c <= '9') out += c;
    }
    return out;
  }
  function sanitizeQty(v) {
    return digitsOnly(String(v)).slice(0, 5);
  }
  /* Both keyboards send a decimal separator: "," on the Arabic layout, "٫" on some phones.
Map every separator to "." and stop at a second one, so "12,5" is 12.5 and never 125. */
  /* One price parser for every separator: "1,250" and "1.250" are 1250, "12,5" is 12.5. */
  function parsePrice(v) {
    var s = String(v == null ? '' : v),
      out = '',
      i;
    for (i = 0; i < s.length; i++) {
      var c = s.charAt(i),
        a = AR_D.indexOf(c),
        f = FA_D.indexOf(c);
      if (a >= 0) out += String(a);
      else if (f >= 0) out += String(f);
      else if (c >= '0' && c <= '9') out += c;
      else if (c === '.' || c === ',' || c === '\u066B' || c === '\u060C') out += c;
    }
    s = out.replace(/\u066B|\u060C/g, '.');
    if (!s) return '';
    /* The last separator decides: three digits after it and nothing but digit groups before it is a
  thousands separator (1.250 and 1,250 are 1250), anything else is the decimal one (12.5 and 12,5). */
    var lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
    if (lastSep < 0) return trimPrice(s);
    var head = s.slice(0, lastSep),
      tail = s.slice(lastSep + 1).replace(/[.,]/g, '');
    if (tail.length === 3 && /^[0-9]{1,3}([.,][0-9]{3})*$/.test(head))
      return trimPrice(head.replace(/[.,]/g, '') + tail);
    var intPart = head.replace(/[.,]/g, ''),
      dec = tail.replace(/[^0-9]/g, '');
    if (!intPart && !dec) return '';
    return trimPrice((intPart || '0') + (dec ? '.' + dec : ''));
  }
  /* Six digits before the point and two after, the widest price the field takes. */
  function trimPrice(s) {
    var p2 = String(s).split('.');
    p2[0] = p2[0].slice(0, 6);
    if (p2.length > 1) p2[1] = p2[1].slice(0, 2);
    var out = p2.join('.');
    if (out === '' || out === '.') return '';
    return out;
  }
  function normSearch(s) {
    return String(s)
      .replace(/[\u0623\u0625\u0622\u0627]/g, '\u0627')
      .replace(/[\u0649\u064A]/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .trim()
      .toLowerCase();
  }
  function itemsWord(n) {
    if (n === 1) return 'صنف واحد';
    if (n === 2) return 'صنفين';
    if (n >= 3 && n <= 10) return fmtNum(n) + ' أصناف';
    return fmtNum(n) + ' صنف';
  }
  function list3(a) {
    var s = a.slice(0, 3).join('، ');
    return a.length > 3 ? s + ' وغيرهم' : s;
  }

  /* ---------- storage ---------- */
  var saveTimer = null;
  function readKey(k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  }
  function writeKey(k, v) {
    try {
      localStorage.setItem(k, v);
      return true;
    } catch (e) {
      return false;
    }
  }
  function stash(raw) {
    try {
      localStorage.setItem(KEY + '.broken.' + Date.now(), raw);
    } catch (e) {}
  }
  function migrateOld() {
    var raw = readKey(OLDKEY);
    if (!raw) return null;
    var o;
    try {
      o = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!o || !o.items || !o.items.length) return null;
    var items = o.items.map(function (it, i) {
      return { id: it.id || 'i' + (i + 1), name: it.name, sell: 0, hidden: !!it.hidden };
    });
    var shifts = (o.shifts || []).map(function (sh) {
      var lines = (sh.lines || []).map(function (l) {
        var filled = !!l.filled;
        return {
          itemId: l.itemId,
          name: l.name,
          open: num(l.open),
          added: num(l.added),
          close: l.close === null || l.close === undefined ? null : num(l.close),
          sold: num(l.sold),
          filled: filled,
          sell: 0,
          money: 0,
        };
      });
      var q = 0,
        c = 0;
      lines.forEach(function (l) {
        if (l.filled) {
          q += l.sold;
          c++;
        }
      });
      return {
        id: sh.id || uid('s'),
        date: sh.date,
        type: sh.type,
        savedAt: sh.savedAt || new Date().toISOString(),
        lines: lines,
        totals: { qty: q, money: 0, counted: c },
        noPrices: true,
      };
    });
    return { items: items, shifts: shifts, draft: null };
  }
  function normalize(s) {
    s.items = (s.items || []).map(function (it, i) {
      var nm = String(it.name == null ? '' : it.name).trim();
      return {
        id: it.id || 'i' + (i + 1),
        name: nm || 'صنف ' + (i + 1),
        sell: num(it.sell),
        hidden: !!it.hidden,
        /* When this item was last changed. The cloud sync compares it with the other phone's copy,
              so a price typed here is not replaced by a phone that still has the old one. */
        editedAt: String(it.editedAt || ''),
      };
    });
    /* Nothing is ever put in for him: a new phone starts with an empty list, and the shop's own
          items are the ones someone typed there. */
    if (!Array.isArray(s.items)) s.items = [];
    s.shifts = (s.shifts || [])
      .filter(function (sh) {
        return sh && sh.date;
      })
      .map(function (sh) {
        var lines = (sh.lines || []).map(function (l) {
          var line = {
            itemId: l.itemId,
            name: l.name,
            open: num(l.open),
            added: num(l.added),
            close: l.close === null || l.close === undefined ? null : num(l.close),
            sold: num(l.sold),
            filled: !!l.filled,
            sell: num(l.sell),
            money: num(l.money),
          };
          return line;
        });
        var t = sh.totals || {};
        var totals = { qty: num(t.qty), money: num(t.money), counted: num(t.counted) };
        var out = {
          id: sh.id || uid('s'),
          date: sh.date,
          type: sh.type || '',
          savedAt: sh.savedAt || '',
          startedAt: sh.startedAt || '',
          finishedAt: sh.finishedAt || '',
          lines: lines,
          totals: totals,
          noPrices: !!sh.noPrices,
        };
        /* A corrected shift keeps the mark that says so. Rebuilding the shift here used to leave
              editedAt behind, so «اتعدلت» vanished from the sheet, the report and the shared image
              the first time the app was closed and opened again. */
        if (sh.editedAt) out.editedAt = sh.editedAt;
        return out;
      });
    /* What was deleted, kept with the data itself, so a phone that still has the record cannot put
          it back and the cloud copy carries the deletion to every other phone. */
    s.tombs = tombsFrom(s.tombs);
    s.draft = s.draft || null;
    /* Older versions saved this marker inside the payload, which made the restore toast repeat forever. */
    if ('_fromBackup' in s) delete s._fromBackup;
    return s;
  }
  function load() {
    var raw = readKey(KEY),
      bak = readKey(BKEY),
      s = null,
      fromBak = false;
    if (raw) {
      try {
        s = JSON.parse(raw);
      } catch (e) {
        s = null;
      }
    }
    if (!s && bak) {
      try {
        s = JSON.parse(bak);
        fromBak = true;
      } catch (e) {
        s = null;
      }
    }
    if (raw && !s) stash(raw);
    if (!s) {
      s = migrateOld();
    }
    /* First run on a new phone: nothing saved anywhere, so the app opens with no items. The
          shop adds its own; an install must never carry another shop's list. */
    if (!s) s = { items: [], shifts: [], draft: null };
    if (fromBak) s.__recovered = true;
    return normalize(s);
  }
  /* What this tab last saw in KEY, so a write from another tab is noticed instead of overwritten. */
  var lastSync = null,
    orderDirty = false;
  var tombShifts = {},
    tombItems = {},
    dirtyItems = {};
  /* The deletions as they are saved: an id and when it went. */
  function tombsFrom(t) {
    t = t && typeof t === 'object' ? t : {};
    var out = { shifts: {}, items: {} };
    ['shifts', 'items'].forEach(function (k) {
      var src = t[k];
      if (!src || typeof src !== 'object') return;
      Object.keys(src).forEach(function (id) {
        if (id) out[k][id] = String(src[id] || '');
      });
    });
    return out;
  }
  /* Both copies' deletions, the newer stamp winning for one id. */
  function tombsUnion(a, b) {
    var out = tombsFrom(a),
      add = tombsFrom(b);
    ['shifts', 'items'].forEach(function (k) {
      Object.keys(add[k]).forEach(function (id) {
        if (!out[k][id] || add[k][id] > out[k][id]) out[k][id] = add[k][id];
      });
    });
    return out;
  }
  /* The deletions live in the saved data, so the two-tab merge here and the phone-to-phone merge
     in sync.js read one record instead of two. */
  function bindTombs() {
    state.tombs = tombsFrom(state.tombs);
    tombShifts = state.tombs.shifts;
    tombItems = state.tombs.items;
  }
  /* An item the person just changed: this tab keeps its own copy in a two-tab merge, and the stamp
     lets the cloud sync tell the phone that made the change from one that still has the old value. */
  function markItem(it) {
    if (!it || !it.id) return;
    dirtyItems[it.id] = 1;
    it.editedAt = new Date().toISOString();
  }
  /* A shift's own stamp: when its counts were last corrected, otherwise when it was saved. A copy
     left open in another tab must not put an old count back over one corrected since. */
  function shiftStamp(sh) {
    return sh ? String(sh.editedAt || sh.savedAt || '') : '';
  }
  /* The copy changed last wins, and it wins in place. A correction form holds the object it was
     opened on, so putting the other copy's object into the list would throw away what is typed in
     that form while the screen still says the correction was saved. */
  function keepNewerShift(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (!(shiftStamp(b) > shiftStamp(a))) return a;
    Object.keys(a).forEach(function (k) {
      if (!(k in b)) delete a[k];
    });
    Object.keys(b).forEach(function (k) {
      a[k] = b[k];
    });
    return a;
  }
  /* Two tabs share one store: keep both sides' records, drop what was deleted here, and let the tab that
actually edited an item keep its version. */
  function mergeForeign(other) {
    if (!other || typeof other !== 'object') return state;
    var shifts = [],
      items = [],
      seen = {},
      seenI = {},
      theirs = {},
      mine = {},
      mineS = {},
      theirsS = {},
      /* A shift or item deleted in either tab stays deleted. */
      tombs = tombsUnion(state.tombs, other.tombs);
    (state.shifts || []).forEach(function (s) {
      if (s && s.id && !tombs.shifts[s.id]) mineS[s.id] = s;
    });
    (other.shifts || []).forEach(function (s) {
      if (s && s.id && !tombs.shifts[s.id]) theirsS[s.id] = s;
    });
    /* A sheet both tabs hold keeps the copy changed last, so a corrected count is not put back by a
       tab that is still showing the old one. */
    (state.shifts || []).concat(other.shifts || []).forEach(function (s) {
      if (s && s.id && !seen[s.id] && !tombs.shifts[s.id]) {
        seen[s.id] = 1;
        shifts.push(keepNewerShift(mineS[s.id], theirsS[s.id]));
      }
    });
    shifts.sort(function (a, b) {
      return String(b.savedAt || '').localeCompare(String(a.savedAt || ''));
    });
    (other.items || []).forEach(function (it) {
      if (it && it.id && !tombs.items[it.id]) theirs[it.id] = it;
    });
    (state.items || []).forEach(function (it) {
      if (it && it.id && !tombs.items[it.id]) mine[it.id] = it;
    });
    function put(id) {
      if (seenI[id]) return;
      seenI[id] = 1;
      items.push(dirtyItems[id] && mine[id] ? mine[id] : theirs[id] || mine[id]);
    }
    if (orderDirty) {
      Object.keys(mine).forEach(put);
    } else {
      Object.keys(theirs).forEach(put);
      Object.keys(mine).forEach(put);
    }
    /* The newer draft wins, not the last copy to save: a copy left open with older counts must
  not write over what was counted since in the other one. */
    var myDraft = state.draft,
      theirDraft = other.draft;
    var myTime = (myDraft && (myDraft.updatedAt || myDraft.startedAt)) || '';
    var theirTime = (theirDraft && (theirDraft.updatedAt || theirDraft.startedAt)) || '';
    var draft =
      draftActive(theirDraft) && (!draftActive(myDraft) || theirTime > myTime)
        ? theirDraft
        : myDraft || theirDraft;
    return {
      items: items.length ? items : state.items,
      shifts: shifts.length ? shifts : state.shifts,
      draft: draft,
      tombs: tombs,
    };
  }
  function save() {
    var str;
    try {
      str = JSON.stringify(state);
    } catch (e) {
      return false;
    }
    var stored = readKey(KEY);
    if (stored && lastSync !== null && stored !== lastSync) {
      var other;
      try {
        other = JSON.parse(stored);
      } catch (e) {
        other = null;
      }
      if (other) {
        state = mergeForeign(other);
        bindTombs();
        try {
          str = JSON.stringify(state);
        } catch (e) {
          return false;
        }
      }
    }
    var ok = writeKey(KEY, str);
    if (ok && readKey(KEY) !== str) ok = false;
    /* The backup copy is the last save that really landed, so it is only written once the main key worked.
  Its own failure is reported too: a backup that quietly stops updating is worse than none. */
    var bakOk = true;
    if (ok) {
      lastSync = str;
      bakOk = writeKey(BKEY, str);
      if (bakOk && readKey(BKEY) !== str) bakOk = false;
    }
    showStoreState(ok, bakOk);
    return ok;
  }
  function showStoreState(ok, bakOk) {
    var b = $('storeErr');
    if (!b) return;
    if (!ok) {
      b.textContent = 'مش قادر أحفظ على الموبايل. اقفل التطبيقات التانية اللي فاتحة وجرّب تاني.';
      b.hidden = false;
      return;
    }
    if (!bakOk) {
      b.textContent =
        'الوردية اتحفظت، بس النسخة الاحتياطية مش بتتحفظ (مساحة التليفون قربت تخلص). امسح صور أو تطبيقات مش محتاجها.';
      b.hidden = false;
      return;
    }
    b.hidden = true;
  }
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveTimer = null;
      save();
    }, 200);
  }
  function flush() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    save();
  }
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) flush();
  });

  /* ---------- draft ---------- */
  function defaultType() {
    var h = new Date().getHours();
    return h >= 14 || h < 6 ? 'مسائية' : 'صباحية';
  }
  function carried(id) {
    var last = state.shifts[0];
    if (!last) return 0;
    for (var i = 0; i < last.lines.length; i++) {
      var l = last.lines[i];
      if (l.itemId === id) {
        if (l.close === null || l.close === undefined) return num(l.open) + num(l.added);
        return num(l.close);
      }
    }
    return 0;
  }
  function newDraft() {
    var lines = {};
    state.items.forEach(function (it) {
      lines[it.id] = { open: carried(it.id), added: 0, close: '' };
    });
    var now = new Date().toISOString();
    return {
      date: todayISO(),
      type: '',
      lines: lines,
      step: 'open',
      startedAt: now,
      updatedAt: now,
      addedAt: '',
      started: false,
      typed: { open: {}, add: {}, close: {} },
      /* The price each item had when this shift opened. A price change afterwards belongs to
            the next shift, not to a sheet he already counted at the old price. */
      prices: {},
    };
  }
  function ensureDraft() {
    if (!state.draft) state.draft = newDraft();
    state.items.forEach(function (it) {
      if (!state.draft.lines[it.id]) state.draft.lines[it.id] = { open: 0, added: 0, close: '' };
    });
    if (!state.draft.typed) state.draft.typed = { open: {}, add: {} };
    if (!state.draft.typed.open) state.draft.typed.open = {};
    if (!state.draft.typed.add) state.draft.typed.add = {};
    if (!state.draft.typed.close) state.draft.typed.close = {};
    if (!state.draft.prices) state.draft.prices = {};
    state.items.forEach(function (it) {
      /* An item added in the middle of a shift keeps the price it had when it first appeared. */
      if (!(it.id in state.draft.prices)) state.draft.prices[it.id] = num(it.sell);
    });
    if (!state.draft.step) state.draft.step = 'open';
    if (typeof state.draft.started !== 'boolean') state.draft.started = false;
    if (!state.draft.updatedAt) state.draft.updatedAt = state.draft.startedAt || '';
    return state.draft;
  }
  /* The price this shift sells an item at: the one it opened with, not the one in الأصناف now. */
  function priceOf(d, it) {
    if (d && d.prices && it.id in d.prices) return num(d.prices[it.id]);
    return num(it.sell);
  }
  function draftHasData() {
    var d = state.draft;
    if (!d || !d.lines) return false;
    for (var k in d.lines) {
      var l = d.lines[k];
      if (!l) continue;
      if (num(l.added) > 0) return true;
      if (l.close !== '' && l.close !== null && l.close !== undefined) return true;
      if (num(l.open) !== carried(k)) return true;
    }
    return false;
  }
  function countHasTyped(kind) {
    var d = state.draft,
      touched = d && d.typed && d.typed[kind],
      field = kind === 'add' ? 'added' : kind;
    if (!d || !d.lines || !touched) return false;
    for (var id in touched) {
      var l = d.lines[id];
      if (touched[id] && l && l[field] !== '' && l[field] !== null && l[field] !== undefined)
        return true;
    }
    return false;
  }
  /* The open shift counts as started once it has data, a typed number, or the user moved past the first screen. */
  function draftActive(d) {
    d = d || state.draft;
    if (!d || !d.lines) return false;
    if (d.started === true) return true;
    if (draftHasData()) return true;
    if (d.step && d.step !== 'open') return true;
    return countHasTyped('open') || countHasTyped('add') || countHasTyped('close');
  }
  function draftCountedCount() {
    var d = state.draft,
      n = 0;
    if (!d || !d.lines) return 0;
    state.items.forEach(function (it) {
      if (counted(d.lines[it.id])) n++;
    });
    return n;
  }
  function startDraft() {
    var d = ensureDraft();
    d.started = true;
    d.startedAt = new Date().toISOString();
    save();
    go('open');
  }
  function resumeDraft() {
    var st = state.draft && state.draft.step;
    if (st !== 'open' && st !== 'add' && st !== 'close' && st !== 'result') st = 'open';
    go(st);
  }
  function clearCountEntries(kind) {
    var d = state.draft,
      touched = d && d.typed && d.typed[kind],
      field = kind === 'add' ? 'added' : kind;
    if (!d || !d.lines || !touched) return;
    for (var id in touched) {
      if (!touched[id]) continue;
      var l = d.lines[id];
      if (l && l[field] !== '' && l[field] !== null && l[field] !== undefined) {
        l[field] = kind === 'open' ? carried(id) : kind === 'close' ? '' : 0;
      }
      delete touched[id];
    }
    save();
  }
  function refreshDraftDate() {
    var d = state.draft;
    if (!d || d.manual || draftHasData()) return;
    var t = todayISO();
    if (d.date !== t) {
      d.date = t;
      d.type = defaultType();
      save();
    }
  }
  function counted(l) {
    return !!l && l.close !== '' && l.close !== null && l.close !== undefined;
  }
  function lineOf(id) {
    var d = state.draft;
    if (!d) return { open: 0, added: 0, close: '' };
    return d.lines[id] || { open: 0, added: 0, close: '' };
  }
  /* الأصناف اللي بتتباع أكتر تطلع فوق في شاشات الجرد، من الورديات المحفوظة. */
  function salesTally() {
    var t = {};
    state.shifts.forEach(function (sh) {
      (sh.lines || []).forEach(function (l) {
        if (!l || !l.filled) return;
        var sold = num(l.sold);
        if (sold > 0) t[l.itemId] = (t[l.itemId] || 0) + sold;
      });
    });
    return t;
  }
  function countOrder() {
    var tally = salesTally(),
      idx = {};
    state.items.forEach(function (it, i) {
      idx[it.id] = i;
    });
    return state.items.slice().sort(function (a, b) {
      var d = (tally[b.id] || 0) - (tally[a.id] || 0);
      if (d) return d;
      return (idx[a.id] || 0) - (idx[b.id] || 0);
    });
  }

  /* ---------- render: home ---------- */
  function renderHome() {
    ensureDraft();
    var d = state.draft,
      has = draftActive(d);
    var noPrice = state.items.filter(function (it) {
      return num(it.sell) <= 0;
    }).length;
    var h = '';
    if (has) {
      h +=
        '<div class="card">' +
        '<div class="kick">وردية مفتوحة</div>' +
        '<div class="h2">' +
        fmtDate(d.date) +
        (d.startedAt ? ' · بداية ' + fmtTime(d.startedAt) : '') +
        '</div>' +
        '<button class="btn big" id="resumeBtn">كمّل الوردية</button>' +
        '<button class="btn ghost small wide" id="repDraftBtn">تقرير الوردية المفتوحة</button>' +
        '<button class="btn ghost small wide" id="restartBtn">ابدأ وردية جديدة</button>' +
        '</div>';
    } else {
      h +=
        '<div class="card">' +
        '<div class="kick">وردية جديدة</div>' +
        '<div class="h2">كل الأصناف في صفحة واحدة، والأرقام جاهزة من آخر وردية.</div>' +
        '<button class="btn big" id="startBtn">ابدأ وردية</button>' +
        '</div>';
    }
    if (noPrice) {
      h +=
        '<div class="card warncard">' +
        '<div class="kick">الأسعار</div>' +
        '<div class="h2">' +
        fmtNum(noPrice) +
        ' صنف من غير سعر بيع</div>' +
        '<div class="note" style="margin:6px 0 0">حدد سعر البيع مرة واحدة من «الأصناف»، وبعدها الفلوس بتتحسب لوحدها.</div>' +
        '<button class="btn ghost small wide" id="goItemsBtn">افتح الأصناف</button>' +
        '</div>';
    }
    var last = state.shifts[0];
    if (last) {
      h +=
        '<div class="card"><div class="kick">آخر وردية</div>' +
        '<div class="row"><div class="h2">' +
        fmtDate(last.date) +
        (last.startedAt ? ' · من ' + fmtTime(last.startedAt) : '') +
        (last.finishedAt || last.savedAt
          ? ' لـ ' + fmtTime(last.finishedAt || last.savedAt) + endDayNote(last)
          : '') +
        '</div><div class="spacer"></div>' +
        '<div class="rmoney pos">' +
        fmtNum(last.totals.money) +
        '<span style="font-size:12px"> ج.م</span></div></div>' +
        '</div>';
    }
    $('homeBody').innerHTML = h;
    if ($('startBtn')) $('startBtn').addEventListener('click', startDraft);
    if ($('resumeBtn')) $('resumeBtn').addEventListener('click', resumeDraft);
    if ($('repDraftBtn'))
      $('repDraftBtn').addEventListener('click', function () {
        go('report', 'draft');
      });
    if ($('restartBtn'))
      $('restartBtn').addEventListener('click', function () {
        dlgConfirm(
          'تبدأ وردية جديدة وتلغي الجرد اللي فاتح؟',
          function (ok) {
            if (!ok) return;
            state.draft = newDraft();
            state.draft.started = true;
            save();
            go('open');
          },
          { danger: true }
        );
      });
    if ($('goItemsBtn'))
      $('goItemsBtn').addEventListener('click', function () {
        go('items');
      });
  }

  /* ---------- render: counting steps ---------- */
  /* What the field shows. 0 stays 0 once it was counted; an untouched row stays empty. */
  function rowValue(kind, l, id) {
    var d = state.draft,
      k = kind === 'add' ? 'add' : kind;
    var touched = !!(d && d.typed && d.typed[k] && d.typed[k][id]);
    if (kind === 'close') return counted(l) ? String(num(l.close)) : '';
    var raw = kind === 'add' ? l.added : l.open;
    if (touched) return String(num(raw));
    return num(raw) > 0 ? String(raw) : '';
  }
  function rowsHTML(kind, q) {
    var nq = normSearch(q),
      out = '';
    var label = kind === 'add' ? 'الإضافة' : kind === 'close' ? 'آخر الوردية' : 'العدد';
    out +=
      '<div class="srow shead"><span class="nm">الصنف</span><span class="col">' +
      label +
      '</span></div>';
    countOrder().forEach(function (it) {
      if (it.hidden) return;
      if (nq && normSearch(it.name).indexOf(nq) === -1) return;
      var l = lineOf(it.id);
      var key = kind === 'add' ? 'added' : kind;
      var v = rowValue(kind, l, it.id);
      /* A counted zero is a real answer, so the row's filled state comes from the counted flag. */
      var filledRow = kind === 'close' ? counted(l) : v !== '';
      var ref =
        kind === 'close'
          ? '<span class="ref">الحالي ' + fmtNum(num(l.open) + num(l.added)) + '</span>'
          : '';
      out +=
        '<div class="srow" data-id="' +
        it.id +
        '">' +
        '<div class="nm">' +
        esc(it.name) +
        ref +
        '</div>' +
        '<input class="cq' +
        (filledRow ? ' filled' : '') +
        '" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" data-k="' +
        key +
        '" value="' +
        esc(v) +
        '" aria-label="' +
        esc(it.name) +
        ' · ' +
        label +
        '">' +
        '</div>';
    });
    return out || '<div class="empty">مفيش صنف بالاسم ده.</div>';
  }
  function renderStep(kind) {
    var d = ensureDraft();
    if (kind === 'open') {
      var last = state.shifts[0],
        noteLines = [];
      if (d.startedAt) noteLines.push('بداية الجرد <b>' + fmtTime(d.startedAt) + '</b>');
      noteLines.push(
        last
          ? 'الأرقام جاهزة من آخر وردية (<b>' +
              fmtDayMonth(last.date) +
              ' · قفلت ' +
              fmtTime(last.finishedAt || last.savedAt) +
              '</b>)'
          : 'دي أول وردية. اكتب عدد العلب اللي في الرف.'
      );
      if (last) noteLines.push('الترتيب فوق على حسب الأكثر مبيعاً في وردياتك.');
      $('carryNote').innerHTML = noteLines.join('<br>');
    }
    var q = kind === 'open' ? qOpen : kind === 'add' ? qAdd : qClose;
    $('s-' + kind).querySelector('.list').innerHTML = rowsHTML(kind, q);
    if (kind === 'close') renderMissing();
    setSub(subFor(kind));
  }
  function sheetStats(kind) {
    var sum = 0,
      filled = 0,
      total = 0;
    countOrder().forEach(function (it) {
      if (it.hidden) return;
      total++;
      var l = lineOf(it.id);
      if (kind === 'open') sum += num(l.open);
      else if (kind === 'add') sum += num(l.added);
      if (counted(l)) filled++;
    });
    return { sum: sum, filled: filled, total: total };
  }
  function subFor(kind) {
    var s = sheetStats(kind);
    if (kind === 'open') return fmtNum(s.total) + ' صنف · إجمالي ' + fmtNum(s.sum) + ' علبة';
    if (kind === 'add') return fmtNum(s.total) + ' صنف · ' + fmtNum(s.sum) + ' علبة اتضافت';
    return 'اتجرد ' + fmtNum(s.filled) + ' من ' + itemsWord(s.total);
  }

  /* ---------- render: result ---------- */
  function resultData() {
    var rows = [],
      t = { qty: 0, money: 0, counted: 0 };
    state.items.forEach(function (it) {
      var l = lineOf(it.id);
      if (!counted(l)) return;
      var sold = num(l.open) + num(l.added) - num(l.close);
      var m = sold * num(it.sell);
      t.qty += sold;
      t.money += m;
      t.counted++;
      rows.push({ name: it.name, sold: sold, money: m, sell: num(it.sell) });
    });
    return { rows: rows, t: t };
  }
  function totalsCard(t, kick, meta) {
    return (
      '<div class="card">' +
      '<div class="kick">' +
      kick +
      '</div>' +
      '<div class="total"><span class="tnum">' +
      fmtNum(t.money) +
      '</span><span class="tcur">ج.م</span></div>' +
      '<div class="stats">' +
      '<div class="stat"><b>' +
      fmtNum(t.qty) +
      '</b><span>علبة مباعة</span></div>' +
      '<div class="stat"><b>' +
      fmtNum(t.counted) +
      '</b><span>صنف متجرد</span></div>' +
      '</div>' +
      (meta ? '<div class="cardmeta">' + meta + '</div>' : '') +
      '</div>'
    );
  }
  function itemRows(rows) {
    var out = '';
    rows.forEach(function (x) {
      var meta = iso(fmtNum(x.sold)) + ' علبة × ' + iso(fmtNum(x.sell));
      out +=
        '<div class="rrow"><div class="rname">' +
        esc(x.name) +
        '<div class="rmeta">' +
        meta +
        '</div></div>' +
        '<div class="rmoney pos">' +
        fmtNum(x.money) +
        '<span style="font-size:12px"> ج.م</span></div></div>';
    });
    return out;
  }
  function renderResult() {
    var d = ensureDraft(),
      r = resultData();
    var moved = r.rows.filter(function (x) {
      return x.sold !== 0 || x.money !== 0;
    });
    var still = r.rows.length - moved.length;
    var noPrice = r.rows.filter(function (x) {
      return x.sold > 0 && x.sell <= 0;
    });
    var uncounted = 0;
    state.items.forEach(function (it) {
      var l = lineOf(it.id);
      if (!it.hidden && !counted(l) && num(l.open) + num(l.added) > 0) uncounted++;
    });
    var h = totalsCard(
      r.t,
      'إجمالي البيع · ' + fmtDate(d.date) + (d.startedAt ? ' · بداية ' + fmtTime(d.startedAt) : '')
    );
    if (noPrice.length) {
      h +=
        '<div class="card warncard"><div class="h2">' +
        fmtNum(noPrice.length) +
        ' صنف من غير سعر بيع</div>' +
        '<div class="note" style="margin:6px 0 0">' +
        esc(
          list3(
            noPrice.map(function (x) {
              return x.name;
            })
          )
        ) +
        ' — فلوسهم بتتحسب صفر.</div></div>';
    }
    if (uncounted) {
      h +=
        '<div class="card warncard"><div class="h2">' +
        fmtNum(uncounted) +
        ' صنف فيه رصيد ومش مجرود</div>' +
        '<div class="note" style="margin:6px 0 0">مش داخلين في الإجمالي. ترجع للجرد تحسبهم لو تحب.</div></div>';
    }
    if (moved.length) {
      h +=
        '<div class="kick" style="margin:2px 2px 8px">التفصيل · ' +
        itemsWord(moved.length) +
        '</div>';
      h += itemRows(moved);
    } else {
      h += '<div class="empty">مفيش صنف اتباع في الوردية دي.</div>';
    }
    if (still)
      h +=
        '<div class="note" style="text-align:center">و' +
        itemsWord(still) +
        ' متجرد ومفيش فيه حركة.</div>';
    $('resultBody').innerHTML = h;
  }

  /* Read the saved snapshot, never today's item names or prices. */
  function ledgerNumber(v, blankLabel) {
    if (v === null) return '<td class="l-blank" aria-label="' + blankLabel + '">–</td>';
    return '<td' + (v < 0 ? ' class="l-neg"' : '') + '><bdi dir="ltr">' + fmtNum(v) + '</bdi></td>';
  }
  function ledgerData(lines, noPrices) {
    var sums = [0, 0, 0, 0, 0],
      known = [false, false, false, false, false],
      missing = [false, false, false, false, false];
    var closeCount = 0,
      anyMissingPrice = false;
    var rows = lines.map(function (l) {
      var hasClose = l.filled && l.close !== null;
      var hasMoney = hasClose && !noPrices && (l.sold === 0 || l.sell > 0);
      var values = [
        num(l.open),
        num(l.added),
        hasClose ? num(l.close) : null,
        hasClose ? num(l.sold) : null,
        hasMoney ? num(l.money) : null,
      ];
      for (var i = 0; i < 5; i++) {
        var v = values[i];
        if (v === null) continue;
        known[i] = true;
        if (i === 4) {
          sums[i] += v;
          continue;
        }
        if (noPrices || (v !== 0 && num(l.sell) <= 0)) {
          missing[i] = true;
          anyMissingPrice = true;
        } else sums[i] += v * num(l.sell);
      }
      if (hasClose) {
        closeCount++;
        if (noPrices || (num(l.sold) !== 0 && num(l.sell) <= 0)) {
          missing[4] = true;
          anyMissingPrice = true;
        }
      }
      return { name: l.name, values: values };
    });
    var totals = sums.map(function (v, i) {
      return known[i] && !missing[i] ? v : null;
    });
    if (!closeCount) {
      totals[2] = totals[3] = null;
    }
    var notes = [];
    if (closeCount < lines.length)
      notes.push(
        'الشرطة في «باقي» معناها الصنف ما اتعدّش، ومش داخل في إجمالي الباقي أو إجمالي الفلوس.'
      );
    if (anyMissingPrice)
      notes.push(
        noPrices
          ? 'الوردية دي اتسجلت قبل إضافة الأسعار.'
          : 'قيمة الأعمدة اللي فيها أصناف من غير سعر بيع مش محسوبة.'
      );
    if (rows.length)
      notes.push('صف الإجمالي فلوس بالجنيه، مش عدد علب: قيمة الرصيد والإضافة والباقي بسعر البيع.');
    return { rows: rows, totals: totals, notes: notes };
  }
  function ledgerMoneyNumber(v, blankLabel) {
    if (v === null) return '<td class="l-blank" aria-label="' + blankLabel + '">–</td>';
    return '<td><bdi dir="ltr">' + fmtNum(v) + '</bdi></td>';
  }
  function ledgerHTML(data) {
    if (!data.rows.length) return '<div class="empty">مفيش أصناف مسجلة في الورقة دي.</div>';
    var aria = ['', '', 'الصنف ما اتعدّش', 'المباع مش محسوب', 'الفلوس مش محسوبة'];
    function cells(values) {
      return values
        .map(function (v, i) {
          return ledgerNumber(v, aria[i]);
        })
        .join('');
    }
    var rows = data.rows
      .map(function (l) {
        return '<tr><th scope="row">' + esc(l.name) + '</th>' + cells(l.values) + '</tr>';
      })
      .join('');
    var totals =
      '<tr><th scope="row">إجمالي الفلوس <span class="tot-unit">(بالجنيه)</span></th>' +
      data.totals
        .map(function (v) {
          return ledgerMoneyNumber(v, 'إجمالي العمود غير محسوب');
        })
        .join('') +
      '</tr>';
    var h =
      '<div class="ledger-frame"><table class="ledger" aria-label="ورقة الوردية">' +
      '<colgroup><col class="l-name"><col class="l-qty" span="4"><col class="l-money"></colgroup>' +
      '<thead><tr><th scope="col">الصنف</th><th scope="col" aria-label="رصيد أول الوردية">رصيد</th>' +
      '<th scope="col">إضافة</th><th scope="col" aria-label="الباقي آخر الوردية">باقي</th>' +
      '<th scope="col">اتباع</th><th scope="col" aria-label="فلوس البيع بالجنيه">ج.م</th></tr></thead>' +
      '<tbody>' +
      rows +
      '</tbody><tfoot>' +
      totals +
      '</tfoot></table></div>';
    data.notes.forEach(function (note) {
      h += '<p class="note tight">' + esc(note) + '</p>';
    });
    return h;
  }
  /* ---------- render: shifts ---------- */
  function renderShifts() {
    var box = $('shiftsList'),
      h = '';
    var d = state.draft,
      active = draftActive(d);
    if (active) {
      var c = draftCountedCount();
      h +=
        '<button type="button" class="shiftrow open" id="draftRow">' +
        '<span class="chip">مفتوحة</span>' +
        '<span class="d"><b>' +
        fmtDate(d.date) +
        '</b><span>' +
        (d.startedAt ? 'بداية ' + fmtTime(d.startedAt) + ' · ' : '') +
        itemsWord(c) +
        ' · دوس تكمّل</span></span>' +
        '<span class="n dash">›</span>' +
        '</button>';
    }
    if (!state.shifts.length && !active) {
      h = '<div class="empty">لسه مفيش ورديات محفوظة.<br>ابدأ وردية من الرئيسية.</div>';
    }
    state.shifts.forEach(function (sh) {
      var c =
        sh.totals.counted ||
        sh.lines.filter(function (l) {
          return l.filled;
        }).length;
      var tr = timeRange(sh);
      h +=
        '<button type="button" class="shiftrow" data-id="' +
        sh.id +
        '">' +
        (sh.type
          ? '<span class="chip' +
            (sh.type === 'مسائية' ? ' m' : '') +
            '">' +
            esc(sh.type) +
            '</span>'
          : '') +
        '<span class="d"><b>' +
        fmtDate(sh.date) +
        '</b><span>' +
        (tr ? esc(tr) + ' · ' : '') +
        itemsWord(c) +
        ' · ' +
        fmtNum(sh.totals.qty) +
        ' علبة</span></span>' +
        '<span class="n">' +
        fmtNum(sh.totals.money) +
        ' <span style="font-size:12px;color:var(--muted)">ج.م</span></span>' +
        '</button>';
    });
    h += backupCardHTML();
    box.innerHTML = h;
    setSub(active ? 'المفتوحة والمحفوظة' : 'المحفوظة');
    if ($('draftRow')) $('draftRow').addEventListener('click', resumeDraft);
    Array.prototype.forEach.call(box.querySelectorAll('.shiftrow[data-id]'), function (b) {
      b.addEventListener('click', function () {
        go('shift', b.dataset.id);
      });
    });
    $('exportBtn').addEventListener('click', exportBackup);
    $('shareBackupBtn').addEventListener('click', shareBackup);
    $('shareBackupTxtBtn').addEventListener('click', function () {
      sendBackupText('manual');
    });
    if ($('restoreTextBtn')) $('restoreTextBtn').addEventListener('click', restoreFromText);
    $('restoreBtn').addEventListener('click', function () {
      $('restoreFile').click();
    });
  }
  /* A saved shift can be corrected: one mistyped count must not cost him the whole sheet. */
  var editingShift = false;

  function renderShiftEdit(sh) {
    var box = $('shiftBody');
    var h =
      '<div class="ledger-meta"><div class="h2">صحّح أعداد ' +
      fmtDate(sh.date) +
      (sh.type ? ' · ' + esc(sh.type) : '') +
      '</div><div class="cardmeta">عدّل اللي اتكتب غلط. الباقي والفلوس بيتحسبوا من جديد، والوردية تتعلّم إنها اتعدلت.</div></div>';
    h += '<div class="list sheet" id="fixList">';
    sh.lines.forEach(function (l) {
      h +=
        '<div class="srow" data-id="' +
        esc(l.itemId) +
        '"><div class="nm">' +
        esc(l.name) +
        '<span class="ref">كان معاك ' +
        fmtNum(num(l.open) + num(l.added)) +
        '</span></div>' +
        '<input class="cq' +
        (l.filled ? ' filled' : '') +
        '" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="' +
        (l.filled && l.close !== null ? esc(String(l.close)) : '') +
        '" aria-label="' +
        esc(l.name) +
        ' · آخر الوردية"></div>';
    });
    h += '</div>';
    h +=
      '<div class="note tight">سيب الخانة فاضية لو الصنف ما اتجردش في الوردية دي.</div>' +
      '<div class="row" style="gap:10px;margin:14px 0">' +
      '<button type="button" class="btn small" id="fixSave" style="flex:1">حفظ التصحيح</button>' +
      '<button type="button" class="btn ghost small" id="fixCancel" style="flex:1">إلغاء</button>' +
      '</div>';
    box.innerHTML = h;
    $('fixCancel').addEventListener('click', function () {
      editingShift = false;
      renderShift();
    });
    $('fixSave').addEventListener('click', function () {
      saveShiftEdit(sh);
    });
  }

  function saveShiftEdit(sh) {
    var bad = false;
    var lines = sh.lines.map(function (l) {
      var inp = document.querySelector('#fixList .srow[data-id="' + l.itemId + '"] input');
      var raw = inp ? String(inp.value || '').trim() : '';
      var close = null;
      if (raw !== '') {
        var n = num(raw);
        if (!isFinite(n)) bad = true;
        else close = Math.round(n);
      }
      var filled = close !== null;
      var sold = filled ? num(l.open) + num(l.added) - close : 0;
      return {
        itemId: l.itemId,
        name: l.name,
        open: num(l.open),
        added: num(l.added),
        close: close,
        sold: sold,
        filled: filled,
        sell: num(l.sell),
        money: filled ? sold * num(l.sell) : 0,
      };
    });
    if (bad) {
      toast('في خانة مش رقم');
      return;
    }
    var t = { qty: 0, money: 0, counted: 0 };
    lines.forEach(function (l) {
      if (!l.filled) return;
      t.qty += l.sold;
      t.money += l.money;
      t.counted++;
    });
    var before = { lines: sh.lines, totals: sh.totals, editedAt: sh.editedAt };
    sh.lines = lines;
    sh.totals = t;
    sh.editedAt = new Date().toISOString();
    if (!save()) {
      sh.lines = before.lines;
      sh.totals = before.totals;
      sh.editedAt = before.editedAt;
      toast('الحفظ فشل، التصحيح مش اتحفظ');
      return;
    }
    editingShift = false;
    toast('اتعدلت ✓');
    renderShift();
  }

  function renderShift() {
    var sh = null;
    for (var i = 0; i < state.shifts.length; i++) {
      if (state.shifts[i].id === arg) {
        sh = state.shifts[i];
        break;
      }
    }
    var box = $('shiftBody');
    if (!sh) {
      box.innerHTML = '<div class="empty">الوردية مش موجودة.</div>';
      return;
    }
    if (editingShift) {
      renderShiftEdit(sh);
      return;
    }
    var meta = shiftMeta(sh);
    var h =
      '<div class="ledger-meta"><div class="h2">' +
      fmtDate(sh.date) +
      (sh.type ? ' · ' + esc(sh.type) : '') +
      '</div>' +
      (meta ? '<div class="cardmeta">' + meta + '</div>' : '') +
      '</div>';
    h +=
      '<div class="row" style="gap:10px;margin:0 0 10px">' +
      '<button type="button" class="btn small" id="repBtn" style="flex:1">تقرير الوردية</button>' +
      '<button type="button" class="btn ghost small" id="fixBtn" style="flex:1">صحّح الأعداد</button>' +
      '</div>';
    h += ledgerHTML(ledgerData(sh.lines, sh.noPrices));
    h +=
      '<div class="row" style="gap:10px;margin:14px 0">' +
      '<button class="btn small" id="shareBtn" style="flex:1">شارك تقرير الفلوس</button>' +
      '<button class="btn ghost small" id="shareSheetBtn" style="flex:1">شارك ورقة الوردية</button>' +
      '</div>' +
      '<div class="note tight">المشاركة بتفتح قايمة التليفون، وواتساب أول واحد فيها — تختاره والصورة راكبة، وتدوس إرسال.</div>' +
      '<div class="danger-zone">' +
      '<div class="note tight">مسح الوردية بيشيلها من السجل نهائي، ومش بترجع.</div>' +
      '<button class="btn small danger wide" id="delBtn">مسح الوردية</button>' +
      '</div>';
    box.innerHTML = h;
    $('shareBtn').addEventListener('click', function () {
      shareShift(sh);
    });
    $('shareSheetBtn').addEventListener('click', function () {
      shareShift(sh, true);
    });
    $('repBtn').addEventListener('click', function () {
      go('report', sh.id);
    });
    $('fixBtn').addEventListener('click', function () {
      editingShift = true;
      renderShift();
    });
    $('delBtn').addEventListener('click', function () {
      dlgConfirm(
        'تمسح وردية ' + fmtDate(sh.date) + (sh.type ? ` (${sh.type})` : '') + '؟ مش هينرجع تاني.',
        function (ok) {
          if (!ok) return;
          var wasNewest = state.shifts.length && state.shifts[0].id === sh.id;
          /* Read the draft before the shift leaves the list: carried() still points at it, so an untouched draft reads as empty. */
          var draftTouched = draftHasData();
          tombShifts[sh.id] = new Date().toISOString();
          state.shifts = state.shifts.filter(function (s) {
            return s.id !== sh.id;
          });
          if (wasNewest && state.draft) {
            var d = state.draft,
              typedOpen = (d.typed && d.typed.open) || {};
            Object.keys(d.lines || {}).forEach(function (id) {
              var l = d.lines[id];
              if (!l) return;
              if (!draftTouched) {
                d.lines[id] = { open: carried(id), added: 0, close: '' };
                return;
              }
              if ((l.close === '' || l.close === null) && !typedOpen[id]) l.open = carried(id);
            });
            if (!draftTouched) d.typed = { open: {}, add: {}, close: {} };
          }
          save();
          toast('اتمسحت');
          go('shifts');
        },
        { danger: true }
      );
    });
  }

  /* ---------- render: items ---------- */
  function renderItems() {
    var nq = normSearch(qItems),
      h = '';
    state.items.forEach(function (it) {
      if (nq && normSearch(it.name).indexOf(nq) === -1) return;
      h +=
        '<div class="irow" data-id="' +
        it.id +
        '">' +
        '<div class="top">' +
        '<input type="text" data-f="name" value="' +
        esc(it.name) +
        '" aria-label="اسم الصنف" autocomplete="off">' +
        '<button class="mini del" data-act="del" aria-label="مسح الصنف">' +
        SVG_TRASH +
        '</button>' +
        '</div>' +
        '<div class="prices">' +
        '<label class="pf"><span>سعر البيع</span><input type="text" inputmode="decimal" data-f="sell" value="' +
        (it.sell ? String(it.sell) : '') +
        '" aria-label="سعر البيع"></label>' +
        '<button class="mini" data-act="up" aria-label="فوق">' +
        SVG_UP +
        '</button>' +
        '<button class="mini" data-act="down" aria-label="تحت">' +
        SVG_DOWN +
        '</button>' +
        '<button class="mini" data-act="hide" aria-pressed="' +
        (it.hidden ? 'true' : 'false') +
        '" aria-label="' +
        (it.hidden ? 'إظهار' : 'إخفاء') +
        '">' +
        (it.hidden ? SVG_EYE_OFF : SVG_EYE) +
        '</button>' +
        '</div></div>';
    });
    /* A phone that has just installed the app has no items at all, which is not the same as a
          search that found nothing. */
    $('itemsList').innerHTML =
      h ||
      (state.items.length
        ? '<div class="empty">مفيش صنف بالاسم ده.</div>'
        : '<div class="empty">لسه مفيش أصناف. اكتب اسم الصنف فوق واضغط أضف، وبعدها حط سعر البيع.</div>');
  }
  function itemById(id) {
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].id === id) return state.items[i];
    }
    return null;
  }
  function itemIndex(id) {
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].id === id) return i;
    }
    return -1;
  }

  /* ---------- save shift ---------- */
  function saveShift() {
    ensureDraft();
    var missing = [],
      neg = [],
      noPrice = [],
      countedN = 0;
    state.items.forEach(function (it) {
      var l = lineOf(it.id);
      if (!counted(l)) {
        /* A hidden item is one he does not count right now, so it must not nag about a missing count. */
        if (!it.hidden && num(l.open) + num(l.added) > 0) missing.push(it.name);
        return;
      }
      /* Hidden or not, everything that goes into the saved sheet is checked. */
      countedN++;
      var sold = num(l.open) + num(l.added) - num(l.close);
      if (sold < 0) neg.push(it.name);
      if (sold > 0 && priceOf(state.draft, it) <= 0) noPrice.push(it.name);
    });
    if (!countedN) {
      toast('لسه مفيش صنف متجرد');
      return;
    }
    var issues = [];
    if (missing.length)
      issues.push('• ' + fmtNum(missing.length) + ' صنف فيه رصيد ومش مجرود: ' + list3(missing));
    if (neg.length)
      issues.push(
        '• المباع بالسالب في ' +
          fmtNum(neg.length) +
          ' صنف: ' +
          list3(neg) +
          ' (آخر الوردية أكبر من أول الوردية + الإضافة)'
      );
    if (noPrice.length)
      issues.push(
        '• ' +
          fmtNum(noPrice.length) +
          ' صنف اتباع من غير سعر بيع: ' +
          list3(noPrice) +
          ' (فلوسهم هتتحسب صفر)'
      );
    function commit() {
      /* Read the draft again: the question can sit open while another tab writes or the date rolls over. */
      var d = ensureDraft();
      if (!draftCountedCount()) {
        toast('لسه مفيش صنف متجرد');
        return;
      }
      var lines = state.items.map(function (it) {
        var l = lineOf(it.id),
          c = counted(l);
        var sold = c ? num(l.open) + num(l.added) - num(l.close) : 0;
        return {
          itemId: it.id,
          name: it.name,
          open: num(l.open),
          added: num(l.added),
          close: c ? num(l.close) : null,
          sold: sold,
          filled: c,
          sell: priceOf(d, it),
          money: c ? sold * priceOf(d, it) : 0,
        };
      });
      var t = { qty: 0, money: 0, counted: 0 };
      lines.forEach(function (l) {
        if (l.filled) {
          t.qty += l.sold;
          t.money += l.money;
          t.counted++;
        }
      });
      var nowISO = new Date().toISOString();
      var shift = {
        id: uid('s'),
        date: d.date,
        type: d.type || '',
        startedAt: d.startedAt || nowISO,
        finishedAt: nowISO,
        savedAt: nowISO,
        lines: lines,
        totals: t,
      };
      var oldDraft = d,
        oldShifts = state.shifts;
      state.shifts = [shift].concat(state.shifts);
      state.draft = null;
      ensureDraft();
      if (!save()) {
        state.shifts = oldShifts;
        state.draft = oldDraft;
        dlgAlert('الحفظ فشل، الوردية مش اتحفظت. اقفل التطبيقات التانية وجرّب تاني.');
        return;
      }
      toast('اتحفظت الوردية ✓');
      go('shift', shift.id);
    }
    if (issues.length) {
      dlgConfirm('قبل ما نحفظ:\n\n' + issues.join('\n') + '\n\nتحفظ زي ما هو؟', function (ok) {
        if (ok) commit();
      });
      return;
    }
    commit();
  }

  /* ---------- report image ---------- */
  function reportCanvas(sh) {
    var data = ledgerData(sh.lines, sh.noPrices);
    var moneyTotal = data.totals[4];
    var rows = sh.lines.filter(function (l) {
      return l.filled && (l.sold !== 0 || l.money !== 0);
    });
    function rowMoney(l) {
      return !sh.noPrices && (num(l.sold) === 0 || num(l.sell) > 0) ? fmtNum(l.money) : '—';
    }
    var W = 1000,
      pad = 56,
      rowH = 66,
      headH = 545,
      footH = 300;
    var qtyX = 520,
      moneyX = 210;
    var H = headH + Math.max(rows.length, 1) * rowH + footH;
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var g = c.getContext('2d');
    var F = '"Noto Kufi Arabic","Noto Naskh Arabic","Segoe UI",Tahoma,Arial,sans-serif';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#0f766e';
    g.fillRect(0, 0, W, 170);
    g.direction = 'rtl';
    g.textAlign = 'right';
    g.fillStyle = '#ffffff';
    g.font = '800 56px ' + F;
    g.fillText('تقرير الوردية', W - pad, 72);
    g.font = '500 34px ' + F;
    var whenLine = fmtDate(sh.date) + (sh.type ? ' · وردية ' + sh.type : '');
    var trange = timeRange(sh);
    if (trange) whenLine += ' · ' + trange;
    if (sh.editedAt) whenLine += ' · اتعدلت ' + fmtTime(sh.editedAt);
    g.fillText(whenLine, W - pad, 128);
    g.fillStyle = '#5d6f6c';
    g.font = '700 30px ' + F;
    g.fillText('إجمالي البيع', W - pad, 240);
    g.fillStyle = '#0f766e';
    g.font = '800 92px ' + F;
    g.fillText((moneyTotal === null ? '—' : fmtNum(moneyTotal)) + ' ج.م', W - pad, 330);
    if (moneyTotal === null) {
      g.fillStyle = '#9a6a12';
      g.font = '600 24px ' + F;
      g.fillText('قيمة الأصناف اللي من غير سعر بيع مش محسوبة', W - pad, 378);
    }
    g.fillStyle = '#10201d';
    g.font = '700 32px ' + F;
    var summary = fmtNum(sh.totals.qty) + ' علبة مباعة   ·   ' + itemsWord(sh.totals.counted);
    g.fillText(summary, W - pad, 412);
    var worked = workedFor(sh);
    if (worked) {
      g.fillStyle = '#5d6f6c';
      g.font = '700 30px ' + F;
      g.fillText('مدة الشغل: ' + worked, W - pad, 468);
    }
    var y = headH;
    g.fillStyle = '#eef2f1';
    g.fillRect(pad - 18, y - 34, W - 2 * pad + 36, 62);
    g.fillStyle = '#5d6f6c';
    g.font = '700 26px ' + F;
    g.textAlign = 'right';
    g.fillText('الصنف', W - pad, y);
    g.textAlign = 'center';
    g.fillText('علبة', qtyX, y);
    g.fillText('الفلوس (ج.م)', moneyX, y);
    rows.forEach(function (x, i) {
      var ry = y + 40 + i * rowH + rowH / 2;
      if (i % 2 === 1) {
        g.fillStyle = '#f7faf9';
        g.fillRect(pad - 18, ry - rowH / 2, W - 2 * pad + 36, rowH);
      }
      g.fillStyle = '#10201d';
      g.textAlign = 'right';
      g.font = '700 30px ' + F;
      g.fillText(x.name, W - pad, ry);
      g.textAlign = 'center';
      g.font = '600 30px ' + F;
      g.fillText(fmtNum(x.sold), qtyX, ry);
      g.fillStyle = '#0f766e';
      g.font = '800 30px ' + F;
      g.fillText(rowMoney(x), moneyX, ry);
    });
    var fy = headH + Math.max(rows.length, 1) * rowH + 40;
    g.strokeStyle = '#d9e2e0';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(pad - 18, fy);
    g.lineTo(W - pad + 18, fy);
    g.stroke();
    g.textAlign = 'right';
    g.fillStyle = '#10201d';
    g.font = '800 40px ' + F;
    g.fillText('إجمالي الوردية', W - pad, fy + 70);
    g.textAlign = 'left';
    g.fillStyle = '#0f766e';
    g.font = '800 44px ' + F;
    g.fillText((moneyTotal === null ? '—' : fmtNum(moneyTotal)) + ' ج.م', pad, fy + 70);
    g.textAlign = 'right';
    g.fillStyle = '#9bb0ac';
    g.font = '500 26px ' + F;
    g.fillText('جرد الوردية · ' + fmtDate(todayISO()), W - pad, H - 40);
    return c;
  }
  function ledgerCanvas(sh) {
    var data = ledgerData(sh.lines, sh.noPrices),
      W = 1080,
      inset = 38,
      start = 262,
      rowH = 57;
    var iy = start + Math.max(1, data.rows.length) * rowH;
    var H = iy + 104 + data.notes.length * 40;
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var g = c.getContext('2d'),
      F = '"Noto Kufi Arabic","Noto Naskh Arabic","Segoe UI",Tahoma,Arial,sans-serif';
    function rect(color, x, y, w, h) {
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
    }
    function text(value, x, y, weight, size, color, align, dir, max) {
      g.font = weight + ' ' + size + 'px ' + F;
      g.fillStyle = color;
      g.textAlign = align;
      g.direction = dir;
      if (max) g.fillText(value, x, y, max);
      else g.fillText(value, x, y);
    }
    var green = '#0d7066',
      ink = '#132522',
      soft = '#eaf4f1',
      width = W - inset * 2,
      right = W - inset - 17;
    var x = [590, 475, 360, 245, 122];
    g.textBaseline = 'middle';
    rect('#ffffff', 0, 0, W, H);
    rect('#123d3a', 0, 0, W, 193);
    text('ورقة الوردية', right, 53, 800, 53, '#ffffff', 'right', 'rtl');
    var w = workedFor(sh);
    text(
      shiftWhen(sh) + (sh.editedAt ? ' · اتعدلت ' + fmtTime(sh.editedAt) : ''),
      right,
      110,
      600,
      28,
      '#d0e7e2',
      'right',
      'rtl',
      width - 34
    );
    if (w) text('مدة الشغل: ' + w, right, 155, 600, 28, '#d0e7e2', 'right', 'rtl', width - 34);
    rect(soft, inset, 210, width, start - 210);
    text('الصنف', right, 236, 800, 28, ink, 'right', 'rtl');
    ['رصيد أول', 'الإضافة', 'الباقي', 'اتباع', 'الفلوس (ج.م)'].forEach(function (t, i) {
      text(t, x[i], 236, 800, 24, ink, 'center', 'rtl', i === 4 ? 130 : 110);
    });
    function line(label, values, top, total) {
      var center = top + rowH / 2;
      text(label, right, center, 800, total ? 34 : 29, ink, 'right', 'rtl', 355);
      values.forEach(function (v, i) {
        text(
          v === null ? '–' : fmtNum(v),
          x[i],
          center,
          total ? 800 : 600,
          total ? 28 : 29,
          v === null ? '#60736f' : total || i === 4 ? green : ink,
          'center',
          'ltr',
          i === 4 ? 148 : 108
        );
      });
      rect('#dce8e4', inset, top + rowH - 1, width, 1);
    }
    data.rows.forEach(function (row, i) {
      var y = start + i * rowH;
      if (i % 2 === 1) rect('#f5f9f8', inset, y, width, rowH);
      line(row.name, row.values, y, false);
    });
    if (!data.rows.length)
      text('مفيش أصناف مسجلة', right, start + rowH / 2, 700, 29, ink, 'right', 'rtl');
    rect(soft, inset, iy, width, rowH + 2);
    line('إجمالي الفلوس', data.totals, iy, true);
    data.notes.forEach(function (note, i) {
      text(note, right, iy + 85 + i * 40, 600, 24, '#51645f', 'right', 'rtl', width - 34);
    });
    return c;
  }
  function shareShift(sh, sheet) {
    var c;
    try {
      c = sheet ? ledgerCanvas(sh) : reportCanvas(sh);
    } catch (e) {
      toast('مش قادر أعمل الصورة');
      return;
    }
    var title = sheet ? 'ورقة الوردية' : 'تقرير الوردية';
    var name = (sheet ? 'ورقة-وردية-' : 'وردية-') + sh.date + '.png';
    shareCanvas(c, title, name);
  }
  function shareReport() {
    var r = reportShift();
    if (!r) {
      toast('مش قادر أعمل الصورة');
      return;
    }
    var c;
    try {
      c = reportSheetCanvas(r.sh, r.open);
    } catch (e) {
      toast('مش قادر أعمل الصورة');
      return;
    }
    var title =
      (r.open ? 'ورقة الوردية · لسه مفتوحة' : 'ورقة الوردية') + ' · ' + fmtDate(r.sh.date);
    var name = (r.open ? 'ورقة-وردية-مفتوحة-' : 'ورقة-وردية-') + r.sh.date + '.png';
    shareCanvas(c, title, name);
  }
  function shareCanvas(c, title, name) {
    var blob = null;
    try {
      blob = canvasBlob(c);
    } catch (e) {
      blob = null;
    }
    var file = null;
    if (blob) {
      try {
        file = new File([blob], name, { type: 'image/png' });
      } catch (e) {
        file = null;
      }
    }
    if (file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      var p;
      try {
        p = navigator.share({ files: [file], title: title, text: title });
      } catch (e) {
        p = null;
      }
      if (p === undefined) return;
      if (p && typeof p.catch === 'function') {
        p.catch(function (err) {
          if (err && err.name === 'AbortError') return;
          if (blob) {
            downloadBlob(blob, name);
            toast('اتنزلت الصورة، ابعتها على واتساب من الصور.');
          }
        });
        return;
      }
      return;
    }
    if (blob) {
      downloadBlob(blob, name);
      toast('اتنزلت الصورة، ابعتها على واتساب من الصور.');
      return;
    }
    toast('مش قادر أعمل الصورة');
  }

  /* ---------- shift report: closed and open ---------- */
  /* The open shift seen as a saved shift would look, so both reports share one renderer. */
  function draftShift() {
    var d = ensureDraft();
    var lines = state.items.map(function (it) {
      var l = lineOf(it.id),
        c = counted(l);
      var sold = c ? num(l.open) + num(l.added) - num(l.close) : 0;
      return {
        itemId: it.id,
        name: it.name,
        open: num(l.open),
        added: num(l.added),
        close: c ? num(l.close) : null,
        sold: sold,
        filled: c,
        sell: priceOf(d, it),
        money: c ? sold * priceOf(d, it) : 0,
      };
    });
    var t = { qty: 0, money: 0, counted: 0 };
    lines.forEach(function (l) {
      if (l.filled) {
        t.qty += l.sold;
        t.money += l.money;
        t.counted++;
      }
    });
    return {
      id: 'draft',
      date: d.date,
      type: d.type || '',
      startedAt: d.startedAt || '',
      finishedAt: '',
      savedAt: '',
      lines: lines,
      totals: t,
      noPrices: false,
      updatedAt: d.updatedAt || d.startedAt || '',
      addedAt: d.addedAt || '',
    };
  }
  function reportShift() {
    if (arg === 'draft') return { sh: draftShift(), open: true };
    for (var i = 0; i < state.shifts.length; i++) {
      if (state.shifts[i].id === arg) return { sh: state.shifts[i], open: false };
    }
    return null;
  }
  function reportAdded(sh) {
    var rows = [];
    sh.lines.forEach(function (l) {
      if (num(l.added) > 0) rows.push({ name: l.name, added: num(l.added) });
    });
    return rows;
  }
  function repSums(sh) {
    var s = { open: 0, added: 0, close: 0, closeAll: sh.lines.length > 0 };
    sh.lines.forEach(function (l) {
      s.open += num(l.open);
      s.added += num(l.added);
      if (l.filled && l.close !== null) s.close += num(l.close);
      else s.closeAll = false;
    });
    return s;
  }
  function reportStats(sh, isOpen) {
    var sums = repSums(sh),
      parts = [fmtNum(sh.totals.qty) + ' علبة اتباع'];
    if (sums.added > 0) parts.push(fmtNum(sums.added) + ' علبة توريد');
    parts.push(fmtNum(sh.totals.counted) + ' من ' + itemsWord(sh.lines.length));
    if (isOpen && fmtTime(sh.addedAt)) parts.push('آخر إضافة ' + fmtTime(sh.addedAt));
    if (!isOpen && fmtTime(sh.finishedAt || sh.savedAt))
      parts.push('قفلت ' + fmtTime(sh.finishedAt || sh.savedAt));
    return parts.join(' · ');
  }
  function reportAddCard(sh, isOpen) {
    var rows = reportAdded(sh);
    if (!rows.length) return '';
    var total = 0;
    rows.forEach(function (r) {
      total += r.added;
    });
    var h =
      '<div class="rep-add"><div class="hd"><b>توريد في الوردية</b>' +
      (isOpen && fmtTime(sh.addedAt)
        ? '<span class="chip">' + fmtTime(sh.addedAt) + '</span>'
        : '') +
      '</div>';
    rows.forEach(function (r) {
      h +=
        '<div class="rep-arow"><div class="nm">' +
        esc(r.name) +
        '<span>' +
        fmtNum(r.added) +
        ' علبة</span></div>' +
        '<div class="pl">+' +
        fmtNum(r.added) +
        '</div></div>';
    });
    h +=
      '<div class="rep-foot">إجمالي ' +
      fmtNum(total) +
      ' علبة على ' +
      fmtNum(rows.length) +
      (rows.length === 1 ? ' صنف' : ' أصناف') +
      ' في خانة الإضافة.</div>';
    return h + '</div>';
  }
  function renderReport() {
    var r = reportShift(),
      box = $('reportBody');
    if (!r) {
      box.innerHTML = '<div class="empty">الوردية مش موجودة.</div>';
      setSub('');
      return;
    }
    var sh = r.sh,
      isOpen = r.open;
    setSub(
      fmtDate(sh.date) +
        (sh.type ? ' · ' + sh.type : '') +
        (sh.startedAt ? ' · بداية ' + fmtTime(sh.startedAt) : '')
    );
    var h =
      '<div class="rep-strip">' +
      (isOpen
        ? 'لسه مفتوحة · آخر تحديث ' + fmtTime(sh.updatedAt || sh.startedAt)
        : 'مقفولة · قفلت ' +
          fmtTime(sh.finishedAt || sh.savedAt) +
          endDayNote(sh) +
          (sh.editedAt ? ' · اتعدلت ' + fmtTime(sh.editedAt) : '')) +
      '</div>';
    h +=
      '<div class="card"><div class="row" style="align-items:flex-start">' +
      '<div class="kick" style="flex:1">إجمالي البيع · ' +
      (isOpen ? 'الوردية الشغالة' : 'الوردية المقفولة') +
      '</div>' +
      '<span class="chip">' +
      (isOpen ? 'شغالة' : 'مقفولة') +
      '</span></div>' +
      '<div class="total"><span class="tnum">' +
      fmtNum(sh.totals.money) +
      '</span><span class="tcur">ج.م</span></div>' +
      '<div class="cardmeta">' +
      reportStats(sh, isOpen) +
      '</div></div>';
    h += reportAddCard(sh, isOpen);
    h += '<div class="kick" style="margin:2px 2px 8px">تفاصيل الأصناف</div>';
    h += ledgerHTML(ledgerData(sh.lines, sh.noPrices));
    h +=
      '<div class="note tight" style="text-align:center;margin-top:10px">' +
      (isOpen
        ? 'الصورة دي لحظة الإرسال، مش تسليم وردية.'
        : 'الوردية مقفولة ومحفوظة في «الورديات».') +
      '</div>';
    box.innerHTML = h;
    setBar([{ id: 'barShareRep', label: 'شارك تقرير الوردية', on: shareReport }]);
  }
  /* The report as one image: same sheet as the mockup, with an open/closed strip on top. */
  function reportSheetCanvas(sh, isOpen) {
    var W = 1080,
      inset = 38,
      width = W - inset * 2,
      right = W - inset - 17;
    var F = '"Noto Kufi Arabic","Noto Naskh Arabic","Segoe UI",Tahoma,Arial,sans-serif';
    var ink = '#132522',
      green = '#0d7066',
      soft = '#eaf4f1',
      muted = '#51645f',
      hair = '#dce8e4';
    /* Same rows and same totals as the sheet on the screen, so the shared image cannot disagree with it. */
    var adds = reportAdded(sh),
      sums = repSums(sh),
      data = ledgerData(sh.lines, sh.noPrices),
      rows = data.rows,
      rowH = 58;
    var addH = adds.length ? 74 + adds.length * 62 + 52 : 0;
    var H =
      193 +
      76 +
      26 +
      150 +
      (addH ? addH + 26 : 0) +
      72 +
      (rows.length + 1) * rowH +
      128 +
      data.notes.length * 34;
    var c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    var g = c.getContext('2d');
    g.textBaseline = 'middle';
    function rect(color, x, y, w, h) {
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
    }
    function text(v, x, y, weight, size, color, align, dir, max) {
      g.font = weight + ' ' + size + 'px ' + F;
      g.fillStyle = color;
      g.textAlign = align || 'right';
      g.direction = dir || 'rtl';
      if (max) g.fillText(v, x, y, max);
      else g.fillText(v, x, y);
    }
    function card(x, y, w, h) {
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y, w, h, 20);
      else g.rect(x, y, w, h);
      g.fillStyle = '#ffffff';
      g.fill();
      g.strokeStyle = hair;
      g.lineWidth = 2;
      g.stroke();
    }
    function pill(label, x, y, w, h, bg, color, size) {
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y, w, h, h / 2);
      else g.rect(x, y, w, h);
      g.fillStyle = bg;
      g.fill();
      text(label, x + w / 2, y + h / 2, 800, size, color, 'center', 'rtl', w - 14);
    }
    rect('#ffffff', 0, 0, W, H);
    rect('#123d3a', 0, 0, W, 193);
    text('ورقة الوردية', right, 60, 800, 52, '#ffffff');
    var when = 'ماركت الأخبار · ' + fmtDate(sh.date) + (sh.type ? ' · ' + sh.type : '');
    if (sh.startedAt) when += ' · بداية ' + fmtTime(sh.startedAt);
    text(when, right, 120, 600, 27, '#d0e7e2', 'right', 'rtl', width - 30);
    rect(soft, 0, 193, W, 76);
    rect(hair, 0, 193, W, 2);
    rect(hair, 0, 267, W, 2);
    var strip = isOpen
      ? 'لسه مفتوحة · آخر تحديث ' + fmtTime(sh.updatedAt || sh.startedAt)
      : 'مقفولة · قفلت ' + fmtTime(sh.finishedAt || sh.savedAt) + endDayNote(sh);
    text(strip, W / 2, 231, 800, 29, green, 'center', 'rtl');
    var y = 291,
      statW = width / 5;
    /* A sum that only covers the counted items is shown as a dash, never as a total. */
    var stats = [
      ['رصيد أول الوردية', fmtNum(sums.open)],
      ['توريد', sums.added > 0 ? '+' + fmtNum(sums.added) : '—'],
      ['باقي', sums.closeAll ? fmtNum(sums.close) : '—'],
      ['اتباع', sums.closeAll ? fmtNum(sh.totals.qty) : '—'],
      ['الفلوس (ج.م)', data.totals[4] === null ? '—' : fmtNum(data.totals[4])],
    ];
    stats.forEach(function (s, i) {
      var cx = W - inset - statW * i - statW / 2;
      text(s[0], cx, y + 16, 700, 22, muted, 'center', 'rtl', statW - 10);
      text(
        s[1],
        cx,
        y + 62,
        800,
        38,
        i === 3 || i === 4 ? green : ink,
        'center',
        'ltr',
        statW - 10
      );
      if (i < 4) {
        g.strokeStyle = hair;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(W - inset - statW * (i + 1), y - 4);
        g.lineTo(W - inset - statW * (i + 1), y + 84);
        g.stroke();
      }
    });
    var cur = y + 110;
    if (addH) {
      var cy = cur + 8;
      card(inset, cy, width, addH);
      text('توريد في الوردية', right, cy + 34, 800, 30, ink);
      if (isOpen && fmtTime(sh.addedAt))
        pill(fmtTime(sh.addedAt), inset + 16, cy + 16, 128, 36, soft, green, 24);
      adds.forEach(function (a, i) {
        var ry = cy + 74 + i * 62 + 31;
        if (i > 0) {
          g.strokeStyle = hair;
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(inset + 16, ry - 31);
          g.lineTo(W - inset - 16, ry - 31);
          g.stroke();
        }
        text(a.name, right, ry - 9, 800, 28, ink, 'right', 'rtl', 420);
        text(fmtNum(a.added) + ' علبة', right, ry + 18, 600, 23, muted, 'right', 'rtl', 420);
        text('+' + fmtNum(a.added), inset + 40, ry, 800, 30, green, 'left', 'ltr', 120);
      });
      text(
        'إجمالي ' +
          fmtNum(sums.added) +
          ' علبة على ' +
          fmtNum(adds.length) +
          (adds.length === 1 ? ' صنف' : ' أصناف') +
          ' في خانة الإضافة.',
        W / 2,
        cy + addH - 26,
        600,
        23,
        muted,
        'center',
        'rtl',
        width - 60
      );
      cur = cy + addH + 26;
    }
    cur += 10;
    text('تفاصيل الأصناف', right, cur + 22, 800, 32, ink);
    pill('الكميات بالعلب', inset + 16, cur + 2, 196, 40, soft, muted, 23);
    cur += 56;
    var cols = [630, 498, 366, 234, 102];
    var heads = ['رصيد', 'إضافة', 'باقي', 'اتباع', 'الفلوس (ج.م)'];
    rect(soft, inset, cur, width, 54);
    text('الصنف', right, cur + 27, 800, 25, ink);
    heads.forEach(function (t, i) {
      text(t, cols[i], cur + 27, 800, 23, ink, 'center', 'rtl', 126);
    });
    cur += 54;
    rows.forEach(function (r, i) {
      var ry = cur + rowH / 2,
        v = r.values;
      if (i % 2 === 1) rect('#f7faf9', inset, cur, width, rowH);
      text(r.name, right, ry, 700, 26, ink, 'right', 'rtl', 340);
      text(v[0] === null ? '—' : fmtNum(v[0]), cols[0], ry, 700, 26, ink, 'center', 'ltr', 126);
      text(
        v[1] === null ? '—' : num(v[1]) > 0 ? '+' + fmtNum(v[1]) : fmtNum(v[1]),
        cols[1],
        ry,
        700,
        26,
        num(v[1]) > 0 ? green : muted,
        'center',
        'ltr',
        126
      );
      text(
        v[2] === null ? '—' : fmtNum(v[2]),
        cols[2],
        ry,
        700,
        26,
        v[2] === null ? muted : ink,
        'center',
        'ltr',
        126
      );
      text(
        v[3] === null ? '—' : fmtNum(v[3]),
        cols[3],
        ry,
        700,
        26,
        v[3] === null ? muted : ink,
        'center',
        'ltr',
        126
      );
      text(
        v[4] === null ? '—' : fmtNum(v[4]),
        cols[4],
        ry,
        800,
        26,
        v[4] === null ? muted : green,
        'center',
        'ltr',
        126
      );
      g.strokeStyle = hair;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(inset, cur + rowH);
      g.lineTo(W - inset, cur + rowH);
      g.stroke();
      cur += rowH;
    });
    rect(soft, inset, cur, width, rowH);
    text('إجمالي الفلوس (جنيه)', right, cur + rowH / 2, 800, 26, ink, 'right', 'rtl', 330);
    data.totals.forEach(function (v, i) {
      text(
        v === null ? '—' : fmtNum(v),
        cols[i],
        cur + rowH / 2,
        800,
        i === 4 ? 27 : 26,
        v === null ? muted : i === 4 ? green : ink,
        'center',
        'ltr',
        126
      );
    });
    cur += rowH;
    data.notes.forEach(function (note, i) {
      text(note, W / 2, cur + 28 + i * 34, 600, 22, '#7c8f8a', 'center', 'rtl', width - 40);
    });
    cur += data.notes.length * 34;
    text(
      isOpen ? 'الصورة دي لحظة الإرسال، مش تسليم وردية.' : 'ورقة الوردية',
      W / 2,
      cur + 52,
      600,
      24,
      '#7c8f8a',
      'center',
      'rtl',
      width - 40
    );
    return c;
  }

  /* ---------- files: download + share ---------- */
  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(url);
      a.remove();
    }, 5000);
  }
  /* Blob made inside the tap, so the phone's share sheet still counts as a direct answer to the tap. */
  function canvasBlob(c) {
    var url = c.toDataURL('image/png');
    var b64 = url.slice(url.indexOf(',') + 1);
    var bin = atob(b64),
      n = bin.length,
      arr = new Uint8Array(n);
    for (var i = 0; i < n; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: 'image/png' });
  }

  /* ---------- backup / restore ---------- */
  function backupDraft() {
    var d = state.draft;
    if (!d || !d.lines || !d.date) return null;
    if (!draftActive(d)) return null;
    return {
      date: d.date,
      type: d.type || '',
      startedAt: d.startedAt || '',
      updatedAt: d.updatedAt || '',
      addedAt: d.addedAt || '',
      started: !!d.started,
      step: d.step || 'open',
      lines: d.lines,
      typed: d.typed || {},
    };
  }
  function backupPayload() {
    return {
      app: 'shift-inventory',
      type: 'backup',
      version: 2,
      exportedAt: new Date().toISOString(),
      items: state.items,
      shifts: state.shifts,
      draft: backupDraft(),
    };
  }
  function backupFileName() {
    return 'نسخة-جرد-الوردية-' + todayISO() + '.json';
  }
  function backupFile() {
    var json = JSON.stringify(backupPayload());
    try {
      return new File([json], backupFileName(), { type: 'application/json' });
    } catch (e) {
      return new Blob([json], { type: 'application/json' });
    }
  }
  function exportBackup() {
    try {
      downloadBlob(backupFile(), backupFileName());
      toast('النسخة اتحفظت في التنزيلات');
    } catch (e) {
      toast('مش قادر أعمل النسخة');
    }
  }
  function backupCaption() {
    var n = state.shifts.length;
    return 'نسخة جرد الوردية · ' + fmtDate(todayISO()) + (n ? ' · ' + fmtNum(n) + ' وردية' : '');
  }
  function backupTextFile() {
    var json = JSON.stringify(backupPayload());
    try {
      return new File([json], backupFileName().replace(/\.json$/, '.txt'), {
        type: 'text/plain',
      });
    } catch (e) {
      return null;
    }
  }
  function canShareFile(f) {
    try {
      return !!(
        f &&
        window.File &&
        f instanceof window.File &&
        navigator.share &&
        navigator.canShare &&
        navigator.canShare({ files: [f] })
      );
    } catch (e) {
      return false;
    }
  }
  /* One share attempt: resolves {ok:true}, or {ok:false, err}. */
  function shareFileNow(f) {
    try {
      var p = navigator.share({
        files: [f],
        title: 'نسخة جرد الوردية',
        text: backupCaption(),
      });
      if (p === undefined) return Promise.resolve({ ok: true });
      return p.then(
        function () {
          return { ok: true };
        },
        function (err) {
          return { ok: false, err: err };
        }
      );
    } catch (e) {
      return Promise.resolve({ ok: false, err: e });
    }
  }
  function shareDiag(stage, detail) {
    try {
      /* Queues while Sentry is still loading, so an early backup share is not lost. */
      if (typeof window.sentryReport === 'function')
        window.sentryReport('backup-share ' + stage + ' ' + detail, 'info');
    } catch (e) {}
  }
  /* ---------- the backup as a WhatsApp text message ---------- */
  function b64urlEncode(bytes) {
    var bin = '',
      i;
    for (i = 0; i < bytes.length; i += 4096)
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(str) {
    var s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s),
      arr = new Uint8Array(bin.length),
      i;
    for (i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }
  function backupToken() {
    var json = JSON.stringify(backupPayload());
    if (!window.CompressionStream || !window.TextEncoder)
      return Promise.reject(new Error('no-compression'));
    var cs = new CompressionStream('deflate-raw');
    var w = cs.writable.getWriter();
    w.write(new TextEncoder().encode(json));
    w.close();
    return new Response(cs.readable).arrayBuffer().then(function (buf) {
      return 'SI1.' + b64urlEncode(new Uint8Array(buf));
    });
  }
  function backupMessage(token) {
    return (
      'نسخة جرد الوردية — ' +
      fmtDate(todayISO()) +
      '\n' +
      'للترجيع: افتح البرنامج ← الورديات ← «نسخة احتياطية» ← الصق الرسالة دي كلها في «رجّع من النص».\n\n' +
      token
    );
  }
  function openWhatsApp(text) {
    var url = 'https://wa.me/?text=' + encodeURIComponent(text);
    try {
      var w = window.open(url, '_blank');
      if (w) return;
    } catch (e) {}
    location.href = url;
  }
  function sendBackupText(reason) {
    backupToken()
      .then(function (token) {
        if (token.length > 2500) {
          shareDiag('text-too-long', String(token.length));
          toast(
            'النسخة كبرت على رسالة واتساب (' +
              fmtNum(token.length) +
              ' حرف) — ابعت الملف بدل الرسالة.'
          );
          return;
        }
        shareDiag('text', reason || 'manual');
        openWhatsApp(backupMessage(token));
      })
      .catch(function () {
        toast('المتصفح ده مش قادر يجهّز النسخة النصية — استخدم «تنزيل على التليفون».');
      });
  }
  /* One tap, one share call: the .txt file with the same JSON. Nothing is awaited before the
call — Chrome drops the tap's activation on an await and the sheet then never opens. */
  function shareBackup() {
    var f = backupTextFile();
    if (!canShareFile(f)) {
      shareDiag('none', 'no-file-share');
      exportBackup();
      toast('اتحفظت في التنزيلات. ابعتها من واتساب: المشبك ← مستند ← التنزيلات.');
      return;
    }
    shareFileNow(f).then(function (r) {
      if (r.ok) {
        shareDiag('sent', 'txt');
        return;
      }
      if (r.err && r.err.name === 'AbortError') {
        shareDiag('abort', 'txt');
        toast(
          'المشاركة اتقفلت. لو واتساب مش ظاهر، نزّل الملف وابعته من واتساب: المشبك ← مستند ← التنزيلات.'
        );
        return;
      }
      shareDiag('error', 'txt-' + ((r.err && r.err.name) || 'unknown'));
      exportBackup();
      toast('اتحفظت في التنزيلات. ابعتها من واتساب: المشبك ← مستند ← التنزيلات.');
    });
  }
  /* ---------- restore from the WhatsApp text ---------- */
  function restoreFromText() {
    var el = $('restoreText');
    var raw = el ? String(el.value || '').trim() : '';
    if (!raw) {
      toast('الصق النص اللي جالك على واتساب الأول');
      return;
    }
    var m = raw.match(/SI1\.([A-Za-z0-9_-]+)/);
    if (m) {
      if (!window.DecompressionStream) {
        restoreBad('المتصفح ده مش قادر يقرا النص.');
        return;
      }
      var bytes;
      try {
        bytes = b64urlDecode(m[1]);
      } catch (e) {
        bytes = null;
      }
      if (!bytes) {
        restoreBad('النص ناقص أو مش كامل — خد الرسالة كلها من واتساب وجرّب تاني.');
        return;
      }
      var ds = new DecompressionStream('deflate-raw');
      var w = ds.writable.getWriter();
      try {
        w.write(bytes);
        w.close();
      } catch (e) {
        restoreBad('النص ناقص أو مش كامل — خد الرسالة كلها من واتساب وجرّب تاني.');
        return;
      }
      new Response(ds.readable).arrayBuffer().then(
        function (buf) {
          var data;
          try {
            data = JSON.parse(new TextDecoder().decode(buf));
          } catch (e) {
            data = null;
          }
          if (!data) {
            restoreBad('النص مش مقروء.');
            return;
          }
          applyRestore(data);
        },
        function () {
          restoreBad('النص ناقص أو مش كامل — خد الرسالة كلها من واتساب وجرّب تاني.');
        }
      );
      return;
    }
    var data2;
    try {
      data2 = JSON.parse(raw);
    } catch (e) {
      data2 = null;
    }
    if (data2) {
      applyRestore(data2);
      return;
    }
    restoreBad('مش لاقي فيها نسخة. الصق رسالة النسخة اللي جت من البرنامج كاملة.');
  }
  function restoreBad(msg) {
    dlgAlert(msg || 'الملف ده مش نسخة من البرنامج.');
  }
  function applyRestore(data) {
    if (!data || typeof data !== 'object') {
      restoreBad();
      return;
    }
    var items = data.items,
      shifts = data.shifts;
    if (!Array.isArray(items)) {
      restoreBad('الملف مفيهوش أصناف، فمش هيستبدل حاجة.');
      return;
    }
    if (shifts !== undefined && shifts !== null && !Array.isArray(shifts)) {
      restoreBad('الورديات اللي في الملف مش مقروءة.');
      return;
    }
    var list = (shifts || []).filter(function (sh) {
      return sh && typeof sh === 'object' && sh.date && Array.isArray(sh.lines);
    });
    var last = list[0];
    var inDraft =
      data.draft && typeof data.draft === 'object' && data.draft.date && data.draft.lines;
    var msg =
      'الملف فيه ' +
      fmtNum(items.length) +
      ' صنف و' +
      fmtNum(list.length) +
      ' وردية' +
      (last ? '، آخرها ' + fmtDate(last.date) : '') +
      (inDraft ? '، ومعاهم الوردية المفتوحة (' + fmtDate(data.draft.date) + ')' : '') +
      '.\n\nهيستبدل اللي على التليفون دلوقتي' +
      (draftHasData() ? ' والجرد اللي فاتح هيتلغي' : '') +
      '.\n\nترجّع؟';
    dlgConfirm(msg, function (ok) {
      if (!ok) return;
      var next;
      try {
        next = normalize({ items: items, shifts: list, draft: null });
      } catch (e) {
        restoreBad('الملف فيه بيانات مش مقروءة.');
        return;
      }
      var prev = { items: state.items, shifts: state.shifts, draft: state.draft };
      state.items = next.items;
      state.shifts = next.shifts;
      state.draft = null;
      if (inDraft) {
        try {
          state.draft = {
            date: String(data.draft.date),
            type: String(data.draft.type || ''),
            startedAt: String(data.draft.startedAt || ''),
            updatedAt: String(data.draft.updatedAt || ''),
            addedAt: String(data.draft.addedAt || ''),
            started: !!data.draft.started,
            step: String(data.draft.step || 'open'),
            lines: data.draft.lines,
            typed: data.draft.typed || { open: {}, add: {}, close: {} },
          };
        } catch (e) {
          state.draft = null;
        }
      }
      ensureDraft();
      /* A restore is the whole of what is on the phone now, so nothing stays marked as deleted. */
      state.tombs = { shifts: {}, items: {} };
      bindTombs();
      /* A restore replaces everything on purpose, so it is written as-is and not merged with another tab. */
      lastSync = readKey(KEY);
      if (!save()) {
        state.items = prev.items;
        state.shifts = prev.shifts;
        state.draft = prev.draft;
        dlgAlert(
          'مش قادر أحفظ على الموبايل، فالنسخة مرجعتش وبياناتك زي ما هي. اقفل التطبيقات التانية وجرّب تاني.'
        );
        go(screen);
        return;
      }
      toast('رجعت النسخة ✓');
      go('home');
    });
  }
  function readRestoreFile(file) {
    if (!file) return;
    var r = new FileReader();
    r.onload = function () {
      var data;
      try {
        data = JSON.parse(String(r.result || ''));
      } catch (e) {
        data = null;
      }
      if (!data) {
        restoreBad('الملف مش مقروء، يمكن يكون ناقص.');
        return;
      }
      applyRestore(data);
    };
    r.onerror = function () {
      restoreBad('مش قادر أقرا الملف.');
    };
    r.readAsText(file);
  }
  function backupCardHTML() {
    return (
      '<details class="backup-disclosure">' +
      '<summary>نسخة احتياطية</summary>' +
      '<div class="backup-panel">' +
      '<div class="note" style="margin:12px 0 0">نسخة من الأصناف والأسعار وكل الورديات — تتبعت على واتساب، وترجع منها على طول.</div>' +
      '<button class="btn wide" id="shareBackupBtn">ابعت النسخة على واتساب</button>' +
      '<button class="btn ghost small wide" id="restoreBtn">رجّع من نسخة</button>' +
      '<details class="adv-disclosure">' +
      '<summary>خيارات متقدمة</summary>' +
      '<div class="adv-panel">' +
      '<button class="btn ghost small wide" id="exportBtn">تنزيل الملف على التليفون</button>' +
      '<button class="btn ghost small wide" id="shareBackupTxtBtn">ابعت النسخة كرسالة نص</button>' +
      '<div class="note tight" style="margin-top:10px">لو النسخة عندك كنص على واتساب، الصقها هنا.</div>' +
      '<textarea id="restoreText" class="restore-ta" rows="3" placeholder="الصق النص هنا"></textarea>' +
      '<button class="btn ghost small wide" id="restoreTextBtn">رجّع من النص</button>' +
      '</div>' +
      '</details>' +
      '</div></details>'
    );
  }
  /* ---------- nav ---------- */
  var SCREENS = ['home', 'open', 'add', 'close', 'result', 'shifts', 'shift', 'report', 'items'];
  var TITLES = {
    home: ['جرد الوردية', 'جرد السجائر والفلوس'],
    open: ['بدء وردية', 'كل الأصناف في صفحة واحدة'],
    add: ['الإضافة', 'العلب اللي زودتها'],
    close: ['آخر الوردية', 'اكتب اللي عدّيته'],
    result: ['النتيجة', 'إجمالي الوردية'],
    shifts: ['الورديات', 'المحفوظة'],
    shift: ['ورقة الوردية', 'رصيد أول الوردية والإضافة والبيع'],
    report: ['تقرير الوردية', ''],
    items: ['الأصناف', 'الأسعار والتعديل'],
  };
  var BACK = {
    open: 'home',
    add: 'open',
    close: 'add',
    result: 'close',
    shift: 'shifts',
    report: 'home',
    items: 'home',
    shifts: 'home',
  };
  /* ---------- phone back button ----------
Every screen gets its own history entry, so the phone's back press (or back swipe) returns to the
screen the in-app رجوع arrow goes to instead of leaving the app. The arrow itself goes through the
same path, so the two can never disagree. The address bar never changes. */
  var HAPP = 'shiftInventory.hist';
  var HSID = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  var hStack = ['home'],
    hDepth = 0,
    hPending = null,
    hBootReset = false;
  function hState(d, s, a) {
    return {
      app: HAPP,
      sid: HSID,
      d: d,
      s: s,
      hasA: a !== undefined && a !== null,
      a: a === undefined || a === null ? '' : String(a),
    };
  }
  function hBase() {
    try {
      history.replaceState(hState(0, 'home', undefined), '');
    } catch (e) {}
  }
  /* The screen the رجوع arrow goes to from here: one step up the app's own path. */
  function hParent(name, a) {
    if (name === 'report') return a === 'draft' ? 'home' : 'shift';
    return BACK[name] || null;
  }
  function hChain(name, a) {
    var chain = [],
      s = name,
      guard = 0;
    while (s && guard++ < 20) {
      chain.unshift(s);
      s = hParent(s, s === 'report' ? a : undefined);
    }
    if (chain[0] !== 'home') chain.unshift('home');
    return chain;
  }
  function hPush(d, s, a) {
    try {
      history.pushState(hState(d, s, a), '');
      hStack[d] = s;
      return true;
    } catch (e) {
      return false;
    }
  }
  /* Make the entries behind this screen match the path of `name`. */
  function hSync(name, a) {
    var chain = hChain(name, a),
      i = 0;
    while (i < hStack.length && i < chain.length && hStack[i] === chain[i]) i++;
    if (i >= hStack.length) {
      for (var j = i; j < chain.length; j++)
        hPush(j, chain[j], j === chain.length - 1 ? a : undefined);
      hDepth = chain.length - 1;
      return;
    }
    /* Not a child of the screen on show (finished shift, tab tap): step back to the shared entry, then push the rest. */
    hPending = { chain: chain, i: i, a: a };
    try {
      history.go(-(hStack.length - i));
    } catch (e) {
      hPending = null;
    }
  }
  function hInit() {
    var st = null;
    try {
      st = history.state;
    } catch (e) {}
    var back =
      st && (st.app === HAPP || st.app === HAPP + '.dialog') && typeof st.d === 'number' && st.d > 0
        ? st.d
        : 0;
    hStack = ['home'];
    hDepth = 0;
    if (back > 0) {
      /* Reloaded on a deeper screen: return to the entry the app opened on, so back on الرئيسية still leaves. */
      hBootReset = true;
      try {
        history.go(-back);
      } catch (e) {
        hBootReset = false;
      }
      setTimeout(function () {
        if (hBootReset) {
          hBootReset = false;
          hBase();
        }
      }, 800);
      return;
    }
    hBase();
  }
  /* One step back. The entry behind this screen is the screen the arrow goes to, so this is the arrow. */
  function histBack() {
    if (hDepth > 0) {
      try {
        history.back();
        return;
      } catch (e) {}
    }
    go(BACK[screen] || 'home');
  }
  function confirmCountLeave(from, done) {
    done = done || function () {};
    if (from !== 'open' && from !== 'add' && from !== 'close') {
      done();
      return;
    }
    if (!countHasTyped(from)) {
      done();
      return;
    }
    dlgConfirm(
      'فيه أرقام لسه مكتوبة، تمسحها ولا تسيبها؟',
      function (ok) {
        if (ok) clearCountEntries(from);
        done();
      },
      { no: 'سيبها', ok: 'امسحها', flip: true }
    );
  }
  function setSub(t) {
    $('subtitle').textContent = t;
  }
  function setBar(btns) {
    var bar = $('bar');
    if (!btns || !btns.length) {
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    bar.hidden = false;
    bar.innerHTML = btns
      .map(function (b) {
        return (
          '<button type="button" class="btn ' +
          (b.cls || '') +
          '" id="' +
          b.id +
          '">' +
          b.label +
          '</button>'
        );
      })
      .join('');
    btns.forEach(function (b) {
      $(b.id).addEventListener('click', b.on);
    });
  }
  function show(name, a) {
    if (a !== undefined) arg = a;
    if (
      name !== 'home' &&
      name !== 'items' &&
      name !== 'shifts' &&
      name !== 'shift' &&
      name !== 'report' &&
      state.draft
    ) {
      state.draft.step = name;
      saveSoon();
    }
    screen = name;
    SCREENS.forEach(function (s) {
      var el = $('s-' + s);
      if (el) el.hidden = s !== name;
    });
    var t = TITLES[name] || TITLES.home;
    $('title').textContent = t[0];
    setSub(t[1]);
    $('backBtn').hidden = !BACK[name];
    var tabs = ['home', 'shifts', 'shift', 'items'].indexOf(name) >= 0;
    $('tabs').hidden = !tabs;
    Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) {
      if (b.dataset.screen === name) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (name === 'open') {
      renderStep('open');
      setBar([
        { id: 'barBack', cls: 'ghost', label: 'رجوع', on: histBack },
        {
          id: 'barNext',
          label: 'التالي: الإضافة',
          on: function () {
            go('add');
          },
        },
      ]);
    }
    if (name === 'add') {
      renderStep('add');
      setBar([
        { id: 'barBack', cls: 'ghost', label: 'رجوع', on: histBack },
        {
          id: 'barNext',
          label: 'التالي: آخر الوردية',
          on: function () {
            go('close');
          },
        },
      ]);
    }
    if (name === 'close') {
      renderStep('close');
      setBar([
        { id: 'barBack', cls: 'ghost', label: 'رجوع', on: histBack },
        {
          id: 'barFinish',
          label: 'إنهاء الوردية',
          on: function () {
            dlgConfirm('تنهي الوردية؟', function (ok) {
              if (ok) saveShift();
            });
          },
        },
      ]);
    }
    if (name === 'result') {
      renderResult();
      setBar([
        {
          id: 'barBack',
          cls: 'ghost',
          label: 'رجوع',
          on: function () {
            go('close');
          },
        },
        { id: 'barSave', label: 'حفظ الوردية', on: saveShift },
      ]);
    }
    if (name === 'home') {
      renderHome();
      setBar(null);
    }
    if (name === 'shifts') {
      renderShifts();
      setBar(null);
    }
    if (name === 'shift') {
      renderShift();
      setBar(null);
    }
    if (name === 'report') {
      renderReport();
    }
    if (name === 'items') {
      renderItems();
      setBar(null);
    }
    /* The tab bar and the action bar are fixed over the page, and each one carries the
          phone's safe-area inset in its own height, so measure them instead of guessing a
          number. The extra 32px keeps the last card's price field clear of the bar. */
    var tabsH = $('tabs').offsetHeight,
      barH = $('bar').hidden ? 0 : $('bar').offsetHeight;
    document.body.style.paddingBottom = tabsH + barH + 32 + 'px';
    window.scrollTo(0, 0);
  }
  /* Go to a screen: same rendering, plus the history entry that lets the phone's back button return here. */
  function go(name, a) {
    if (name === screen && a === undefined) {
      show(name);
      return;
    }
    hSync(name, a);
    show(name, a);
  }

  /* ---------- toast ---------- */
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      t.classList.remove('show');
    }, 2400);
  }

  /* ---------- in-app dialog ----------
One dialog for every question and every notice: the app's own card, in both themes, instead of the
browser's confirm/alert. While it is open it owns one extra history entry, so the phone's back button
closes it and goes no further; that entry is dropped again the moment the dialog closes. */
  var dlgOpen = false,
    dlgCb = null,
    dlgGuard = false,
    dlgPopping = false,
    dlgDeferred = null,
    dlgReturn = null;
  var dlgQueue = [],
    dlgAfter = [],
    dlgPopTimer = null;
  /* The page behind the dialog leaves the accessibility tree while it is open, not just the tab order. */
  function dlgBackground() {
    return [
      document.querySelector('header.hdr'),
      document.querySelector('main'),
      $('bar'),
      $('tabs'),
    ];
  }
  function dlgSetBackground(on) {
    dlgBackground().forEach(function (el) {
      if (!el) return;
      if (on) {
        el.setAttribute('inert', '');
        el.setAttribute('aria-hidden', 'true');
      } else {
        el.removeAttribute('inert');
        el.removeAttribute('aria-hidden');
      }
    });
  }
  /* Work that would change the state under an open dialog waits until the dialog closes. */
  function dlgDefer(fn) {
    if (dlgOpen) {
      dlgAfter.push(fn);
      return;
    }
    fn();
  }
  function dlgShow(cfg) {
    if (dlgPopping) {
      dlgQueue.push(cfg);
      return;
    }
    /* A live dialog is never replaced silently: whatever it was waiting for is settled first. */
    var guard = 0;
    /* prev(false) closes the dialog, which is what clears dlgOpen and dlgCb. */
    // eslint-disable-next-line no-unmodified-loop-condition
    while (dlgOpen && dlgCb && guard++ < 5) {
      var prev = dlgCb;
      dlgCb = null;
      try {
        prev(false);
      } catch (e) {}
    }
    if (!dlgOpen) {
      dlgOpen = true;
      dlgReturn = document.activeElement;
      $('dlgBack').hidden = false;
      document.documentElement.classList.add('dlg-open');
      /* The entry carries the depth it sits above, so a reload with the dialog open can step back to it. */
      try {
        history.pushState({ app: HAPP + '.dialog', sid: HSID, d: hDepth + 1 }, '');
        dlgGuard = true;
      } catch (e) {
        dlgGuard = false;
      }
    }
    dlgCb = cfg.done || null;
    var kind = cfg.kind || 'confirm';
    $('dlgMsg').textContent = cfg.msg == null ? '' : String(cfg.msg);
    $('dlgKick').textContent = kind === 'alert' ? 'تنبيه' : 'تأكيد';
    /* Which of the two carries the fill. Off: the confirming answer. On: the safe one, for a question
  whose confirming answer throws work away. A notice has one button and never flips. */
    var flip = kind !== 'alert' && !!cfg.flip;
    $('dlg').className = 'dlg' + (cfg.danger ? ' danger' : '') + (flip ? ' flip' : '');
    $('dlg').setAttribute('role', kind === 'alert' ? 'alertdialog' : 'dialog');
    $('dlgNo').className = 'btn dno' + (flip ? '' : ' ghost');
    $('dlgOk').className = 'btn dok' + (flip ? ' ghost' : '');
    $('dlgNo').hidden = kind === 'alert';
    $('dlgNo').textContent = cfg.no || 'إلغاء';
    $('dlgOk').textContent = cfg.ok || (kind === 'alert' ? 'تمام' : 'موافق');
    dlgFocus();
    dlgSetBackground(true);
  }
  /* A question: the two answers map to the old confirm's true and false. */
  function dlgConfirm(msg, done, opts) {
    var o = opts || {};
    dlgShow({
      msg: msg,
      done: done,
      kind: 'confirm',
      danger: !!o.danger,
      no: o.no,
      ok: o.ok,
      flip: !!o.flip,
    });
  }
  /* A notice: one button, no answer, like the old alert. */
  function dlgAlert(msg) {
    dlgShow({ msg: msg, done: null, kind: 'alert' });
  }
  function dlgFocus() {
    var b = $('dlgNo').hidden ? $('dlgOk') : $('dlgNo');
    try {
      b.focus();
    } catch (e) {}
  }
  function dlgFocusables() {
    var a = [];
    if (!$('dlgNo').hidden) a.push($('dlgNo'));
    a.push($('dlgOk'));
    return a;
  }
  function dlgHide() {
    dlgOpen = false;
    dlgCb = null;
    $('dlgBack').hidden = true;
    document.documentElement.classList.remove('dlg-open');
    dlgSetBackground(false);
    if (dlgAfter.length) {
      var q = dlgAfter;
      dlgAfter = [];
      for (var i = 0; i < q.length; i++) {
        try {
          q[i]();
        } catch (e) {}
      }
    }
  }
  /* Focus goes back to what had it, but only if the answer left us on the same screen: a screen change
would drop the focus on an element that is about to be hidden, and a count field would flash the keyboard. */
  function dlgRestoreFocus(wasScreen) {
    var r = dlgReturn;
    dlgReturn = null;
    if (!r || !r.focus) return;
    if (screen !== wasScreen) return;
    if (!r.isConnected || !r.getClientRects().length) return;
    try {
      r.focus();
    } catch (e) {}
  }
  /* Answering: drop the dialog's history entry first, then run the answer where it belongs. */
  function dlgFinish(res) {
    if (!dlgOpen) return;
    var cb = dlgCb,
      was = screen;
    dlgHide();
    if (dlgGuard) {
      dlgGuard = false;
      dlgPopping = true;
      dlgDeferred = function () {
        try {
          if (cb) cb(res);
        } finally {
          dlgRestoreFocus(was);
        }
      };
      /* A popstate that never arrives must not wedge the dialog: the same 800ms fallback the boot reset uses. */
      clearTimeout(dlgPopTimer);
      dlgPopTimer = setTimeout(dlgPopSettled, 800);
      try {
        history.back();
      } catch (e) {
        dlgPopSettled();
      }
      return;
    }
    try {
      if (cb) cb(res);
    } finally {
      dlgRestoreFocus(was);
      dlgDrainQueue();
    }
  }
  /* The dialog's history entry is gone: run the answer, then anything that queued up behind it. */
  function dlgPopSettled() {
    if (!dlgPopping) return;
    dlgPopping = false;
    clearTimeout(dlgPopTimer);
    dlgPopTimer = null;
    var df = dlgDeferred;
    dlgDeferred = null;
    try {
      if (df) df();
    } finally {
      dlgDrainQueue();
    }
  }
  /* Queued dialogs open in the order they were asked for, and never over a live one. */
  function dlgDrainQueue() {
    /* dlgShow opens the dialog, which is what clears this condition. */
    // eslint-disable-next-line no-unmodified-loop-condition
    while (dlgQueue.length && !dlgOpen && !dlgPopping) {
      dlgShow(dlgQueue.shift());
    }
  }
  $('dlgNo').addEventListener('click', function () {
    dlgFinish(false);
  });
  $('dlgOk').addEventListener('click', function () {
    dlgFinish(true);
  });
  document.addEventListener('keydown', function (e) {
    if (!dlgOpen) return;
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault();
      dlgFinish(false);
      return;
    }
    if (e.key !== 'Tab') return;
    var list = dlgFocusables(),
      i = list.indexOf(document.activeElement);
    if (e.shiftKey) {
      if (i <= 0) {
        e.preventDefault();
        list[list.length - 1].focus();
      }
    } else if (i < 0 || i >= list.length - 1) {
      e.preventDefault();
      list[0].focus();
    }
  });
  /* Focus never leaves the dialog while it is open. */
  document.addEventListener('focusin', function (e) {
    if (!dlgOpen) return;
    if ($('dlg').contains(e.target)) return;
    dlgFocus();
  });

  /* ---------- events ---------- */
  document.addEventListener('input', function (e) {
    var inp = e.target;
    if (!inp || !inp.classList || !inp.classList.contains('cq')) return;
    var row = inp.closest('.srow');
    if (!row) return;
    var id = row.dataset.id,
      k = inp.dataset.k;
    var v = sanitizeQty(inp.value);
    if (inp.value !== v) inp.value = v;
    var d = ensureDraft();
    if (!d.lines[id]) d.lines[id] = { open: 0, added: 0, close: '' };
    var countKind = k === 'added' ? 'add' : k === 'close' ? 'close' : 'open';
    if (v === '' && countKind === 'open') {
      /* An emptied opening count keeps the carried number: a blank counts as 0 and fakes the sold count. */
      d.lines[id].open = carried(id);
      delete d.typed.open[id];
    } else {
      d.lines[id][k] = v === '' ? '' : Number(v);
      if (v === '') delete d.typed[countKind][id];
      else d.typed[countKind][id] = true;
    }
    d.updatedAt = new Date().toISOString();
    if (countKind === 'add' && v !== '') d.addedAt = d.updatedAt;
    inp.classList.toggle('filled', v !== '');
    saveSoon();
    if (screen === 'open' || screen === 'add' || screen === 'close') setSub(subFor(screen));
  });

  /* Leaving an emptied opening count puts the carried number back on screen. */
  document.addEventListener('change', function (e) {
    var inp = e.target;
    if (!inp || !inp.classList || !inp.classList.contains('cq')) return;
    if (inp.dataset.k !== 'open') return;
    var row = inp.closest('.srow');
    if (!row) return;
    if (String(inp.value || '').trim() !== '') return;
    var id = row.dataset.id,
      v = carried(id),
      d = ensureDraft();
    if (d.lines[id]) d.lines[id].open = v;
    inp.value = String(v);
    inp.classList.toggle('filled', v > 0);
    saveSoon();
  });

  $('openSearch').addEventListener('input', function () {
    qOpen = this.value;
    $('openList').innerHTML = rowsHTML('open', qOpen);
  });
  $('addSearch').addEventListener('input', function () {
    qAdd = this.value;
    $('addList').innerHTML = rowsHTML('add', qAdd);
  });
  $('closeSearch').addEventListener('input', function () {
    qClose = this.value;
    $('closeList').innerHTML = rowsHTML('close', qClose);
  });

  /* The items still uncounted, as names he can tap instead of hunting down a long list. */
  function renderMissing() {
    var box = $('closeMissing');
    if (!box) return;
    var list = [];
    state.items.forEach(function (it) {
      if (it.hidden) return;
      var l = lineOf(it.id);
      if (!counted(l) && num(l.open) + num(l.added) > 0) list.push({ id: it.id, name: it.name });
    });
    if (!list.length) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML =
      '<div class="miss-head">' +
      fmtNum(list.length) +
      ' صنف لسه ما اتجردش — دوس على الصنف عشان تحسبه.</div>' +
      '<div class="warn-items">' +
      list
        .map(function (u) {
          return (
            '<button type="button" class="warn-item" data-id="' +
            esc(u.id) +
            '">' +
            esc(u.name) +
            '</button>'
          );
        })
        .join('') +
      '</div>';
    Array.prototype.forEach.call(box.querySelectorAll('.warn-item'), function (b) {
      b.addEventListener('click', function () {
        var row = document.querySelector(
          '#closeList .srow[data-id="' + b.getAttribute('data-id') + '"]'
        );
        if (!row) return;
        row.scrollIntoView({ block: 'center' });
        var inp = row.querySelector('input');
        if (inp) {
          try {
            inp.focus();
          } catch (e) {}
        }
      });
    });
  }
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.closest && t.closest('#closeList') && !$('s-close').hidden) renderMissing();
  });

  /* An item added while a shift is open belongs to that shift at once, without leaving it. */
  function wireAddItem(kind) {
    var toggle = $(kind + 'AddToggle'),
      wrap = $(kind + 'AddWrap'),
      input = $(kind + 'AddName'),
      btn = $(kind + 'AddBtn');
    if (!toggle || !wrap || !input || !btn) return;
    toggle.addEventListener('click', function () {
      wrap.hidden = !wrap.hidden;
      if (!wrap.hidden) {
        try {
          input.focus();
        } catch (e) {}
      }
    });
    function add() {
      var name = String(input.value || '').trim();
      if (!name) {
        toast('اكتب اسم الصنف');
        return;
      }
      var same = normSearch(name);
      var found = null;
      state.items.forEach(function (it) {
        if (!found && !it.hidden && normSearch(it.name) === same) found = it;
      });
      if (found) {
        toast('الصنف موجود بالفعل');
        input.value = '';
        return;
      }
      state.items.push({ id: uid('i'), name: name, sell: 0, hidden: false });
      ensureDraft();
      save();
      input.value = '';
      wrap.hidden = true;
      renderStep(kind);
      toast('اتضاف. حط سعره من «الأصناف» عشان فلوسه تتحسب.');
    }
    btn.addEventListener('click', add);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        add();
      }
    });
  }
  ['open', 'add', 'close'].forEach(wireAddItem);

  $('itemsSearch').addEventListener('input', function () {
    qItems = this.value;
    renderItems();
  });

  $('itemsList').addEventListener('input', function (e) {
    var inp = e.target;
    var row = inp.closest('.irow');
    if (!row) return;
    var it = itemById(row.dataset.id);
    if (!it) return;
    var f = inp.dataset.f;
    if (f === 'name') {
      /* Never save a blank name: keep the last good one, or the item comes back as "صنف N" after a reload. */
      var nm = String(inp.value || '');
      if (nm.trim() !== '') {
        it.name = nm;
        markItem(it);
        saveSoon();
      }
      return;
    }
    var v = parsePrice(inp.value);
    it[f] = v === '' ? 0 : Number(v);
    markItem(it);
    saveSoon();
  });
  $('itemsList').addEventListener('focusin', function (e) {
    var inp = e.target;
    if (!inp || !inp.closest) return;
    var row = inp.closest('.irow');
    if (!row) return;
    var it = itemById(row.dataset.id);
    if (!it) return;
    if (inp.dataset.f === 'sell') {
      /* What the field held before this visit, so the note about an open shift comes once,
            when the price really changes, not every time the field loses focus. */
      inp.dataset.sellWas = String(num(it.sell));
      return;
    }
    if (inp.dataset.f === 'name') nameUndo[it.id] = it.name;
  });
  $('itemsList').addEventListener('change', function (e) {
    var inp = e.target;
    var row = inp.closest('.irow');
    if (!row) return;
    var it = itemById(row.dataset.id);
    if (!it) return;
    if (inp.dataset.f === 'name') {
      var v = String(inp.value || '').trim();
      if (!v) {
        var back = nameUndo[it.id] || it.name;
        it.name = back;
        inp.value = back;
        markItem(it);
        save();
        toast('الاسم مينفعش يبقى فاضي');
        return;
      }
      it.name = v;
      inp.value = v;
      markItem(it);
      save();
      toast('اتغيّر الاسم');
      return;
    }
    if (inp.dataset.f === 'sell') {
      var pv = parsePrice(inp.value);
      var was = inp.dataset.sellWas;
      it.sell = pv === '' ? 0 : Number(pv);
      inp.value = pv === '' ? '' : String(it.sell);
      markItem(it);
      save();
      delete inp.dataset.sellWas;
      if (
        state.draft &&
        draftHasData() &&
        it.sell !== priceOf(state.draft, it) &&
        was !== String(it.sell)
      )
        toast('السعر ده للورديات الجديدة. الوردية المفتوحة لسه بسعرها القديم.');
    }
  });
  $('itemsList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var row = b.closest('.irow');
    var it = itemById(row.dataset.id);
    if (!it) return;
    var i = itemIndex(it.id);
    var act = b.dataset.act;
    if (act === 'up' || act === 'down') {
      var j = i + (act === 'up' ? -1 : 1);
      if (j < 0 || j >= state.items.length) return;
      var t = state.items[i];
      state.items[i] = state.items[j];
      state.items[j] = t;
      orderDirty = true;
      save();
      renderItems();
      return;
    }
    if (act === 'hide') {
      it.hidden = !it.hidden;
      markItem(it);
      save();
      renderItems();
      return;
    }
    if (act === 'del') {
      dlgConfirm(
        'تمسح «' + it.name + '» من القائمة؟\nالورديات المحفوظة مش هتتأثر.',
        function (ok) {
          if (!ok) return;
          tombItems[it.id] = new Date().toISOString();
          state.items = state.items.filter(function (x) {
            return x.id !== it.id;
          });
          if (state.draft && state.draft.lines) delete state.draft.lines[it.id];
          save();
          renderItems();
          toast('اتمسح');
        },
        { danger: true }
      );
    }
  });

  $('restoreFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    readRestoreFile(f);
    this.value = '';
  });
  $('addItemBtn').addEventListener('click', addItem);
  $('newItemInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      addItem();
    }
  });
  function addItem() {
    var inp = $('newItemInput');
    var v = String(inp.value || '').trim();
    if (!v) {
      inp.focus();
      return;
    }
    var it = { id: uid('i'), name: v, sell: 0, hidden: false };
    state.items.push(it);
    if (state.draft) state.draft.lines[it.id] = { open: 0, added: 0, close: '' };
    inp.value = '';
    save();
    renderItems();
    toast('اتضاف');
  }

  $('backBtn').addEventListener('click', histBack);
  /* The phone's back button (and back swipe) arrives here instead of leaving the app. */
  window.addEventListener('popstate', function (ev) {
    var st = ev.state;
    /* The dialog is taking its own history entry back off: run the answer now that the entry is gone. */
    if (dlgPopping) {
      dlgPopSettled();
      return;
    }
    /* Back while the dialog is open closes the dialog and goes no further. */
    if (dlgOpen) {
      var dcb = dlgCb,
        dwas = screen;
      dlgGuard = false;
      dlgHide();
      try {
        if (dcb) dcb(false);
      } finally {
        dlgRestoreFocus(dwas);
        dlgDrainQueue();
      }
      return;
    }
    if (hBootReset) {
      hBootReset = false;
      hBase();
      show('home');
      return;
    }
    if (hPending) {
      var p = hPending;
      hPending = null;
      hStack.length = p.i;
      for (var j = p.i; j < p.chain.length; j++)
        hPush(j, p.chain[j], j === p.chain.length - 1 ? p.a : undefined);
      hDepth = p.chain.length - 1;
      show(p.chain[p.chain.length - 1], p.a);
      return;
    }
    if (
      st &&
      st.app === HAPP &&
      st.sid === HSID &&
      typeof st.d === 'number' &&
      typeof st.s === 'string'
    ) {
      hStack.length = st.d + 1;
      hStack[st.d] = st.s;
      hDepth = st.d;
      var from = screen,
        toS = st.s,
        toA = st.hasA ? st.a : undefined;
      /* The question about the typed numbers comes first; the screen changes once it is answered. */
      confirmCountLeave(from, function () {
        show(toS, toA);
      });
      return;
    }
    /* An entry from before this page load, or the page behind the app: let the browser leave. */
  });
  Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) {
    b.addEventListener('click', function () {
      go(b.dataset.screen);
    });
  });

  /* ---------- theme ---------- */
  var SVG_MOON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.4A8.6 8.6 0 1 1 9.6 3.5a7.1 7.1 0 0 0 10.9 10.9Z"/></svg>';
  var SVG_SUN =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.4v2.2M12 19.4v2.2M2.4 12h2.2M19.4 12h2.2M5.1 5.1l1.5 1.5M17.4 17.4l1.5 1.5M18.9 5.1l-1.5 1.5M6.6 17.4l-1.5 1.5"/></svg>';
  var SVG_TRASH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9.5 7V4.6h5V7"/><path d="M6.4 7l.9 12.4h9.4L17.6 7"/></svg>';
  var SVG_EYE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 12S6 5.6 12 5.6 21.8 12 21.8 12 18 18.4 12 18.4 2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="2.6"/></svg>';
  var SVG_EYE_OFF =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 12S6 5.6 12 5.6 21.8 12 21.8 12 18 18.4 12 18.4 2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="2.6"/><path d="M3.4 3.4l17.2 17.2"/></svg>';
  var SVG_UP =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19.5V5"/><path d="M6.2 10.8L12 5l5.8 5.8"/></svg>';
  var SVG_DOWN =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5V19"/><path d="M17.8 13.2L12 19l-5.8-5.8"/></svg>';
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0b1110' : '#0f766e');
    $('themeBtn').innerHTML = t === 'dark' ? SVG_SUN : SVG_MOON;
    $('themeBtn').setAttribute('aria-label', t === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي');
  }
  $('themeBtn').addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    writeKey(TKEY, next);
  });

  /* ---------- install ---------- */
  var deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    $('installBtn').hidden = false;
  });
  $('installBtn').addEventListener('click', function () {
    if (!deferredPrompt) {
      toast('من قائمة المتصفح: إضافة إلى الشاشة الرئيسية');
      return;
    }
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(function () {
      deferredPrompt = null;
      $('installBtn').hidden = true;
    });
  });
  window.addEventListener('appinstalled', function () {
    $('installBtn').hidden = true;
  });

  /* ---------- cross-tab + wake ---------- */
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY) return;
    var a = document.activeElement;
    /* Mid-typing the tab keeps its own copy; the other tab's data is merged on the next save instead of dropped. */
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
    /* An open question is about the state it was asked on: the other tab's write lands after it is answered. */
    dlgDefer(function () {
      state = load();
      bindTombs();
      lastSync = readKey(KEY);
      ensureDraft();
      go(screen);
    });
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    if (!state.draft) return;
    dlgDefer(function () {
      if (!state.draft) return;
      var before = state.draft.date;
      refreshDraftDate();
      if (state.draft && state.draft.date !== before) go(screen);
    });
  });

  /* ---------- boot ---------- */
  hInit();
  state = load();
  bindTombs();
  var recoveredFromBackup = false;
  if (state.__recovered) {
    recoveredFromBackup = true;
    delete state.__recovered;
  }
  lastSync = readKey(KEY);
  ensureDraft();
  refreshDraftDate();
  save();
  applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
  if (recoveredFromBackup) toast('رجّعت آخر نسخة محفوظة');
  go('home');

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
