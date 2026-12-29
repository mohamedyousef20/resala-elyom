/* build: 2026-12-29b */
/* رسالة اليوم — قائمة أرقام، رسالة واحدة كل يوم، إرسال يدوي على واتساب.
   كل حاجة متخزنة على الجهاز (localStorage). مفيش سيرفر ومفيش إرسال أوتوماتيك. */
(function () {
  'use strict';

  var LS_KEY = 'resala_elyom_v1';
  var state = load();
  var filter = 'all';
  var overrideDay = null;      // يوم اتفتح فيه رقم إضافي بعد ما خلّص رسالة النهاردة
  var lastAction = null;       // للتراجع
  var toastTimer = null;

  /* ---------------- state ---------------- */

  function initial() {
    return {
      v: 1,
      numbers: [],          // {id, phone, name, status:'pending'|'sent'|'skipped', sentAt, day, sentText}
      message: '',
      lastSentDay: null,
      lastNotifiedDay: null,
      reminderOn: true,
      reminderTime: '10:00',
      createdAt: new Date().toISOString()
    };
  }

  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return initial();
      var s = JSON.parse(raw);
      var base = initial();
      for (var k in base) if (!(k in s)) s[k] = base[k];
      if (!Array.isArray(s.numbers)) s.numbers = [];
      return s;
    } catch (e) { return initial(); }
  }

  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
    mirrorToIdb();
  }

  /* نسخة صغيرة في IndexedDB عشان الـ service worker يقدر يقراها وهو شغال في الخلفية */
  function mirrorToIdb() {
    try {
      if (!('indexedDB' in window)) return;
      var req = indexedDB.open('resala_elyom', 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains('meta')) req.result.createObjectStore('meta');
      };
      req.onsuccess = function () {
        var db = req.result;
        try {
          var tx = db.transaction('meta', 'readwrite');
          tx.objectStore('meta').put({
            reminderOn: state.reminderOn !== false,
            reminderTime: state.reminderTime || '10:00',
            lastSentDay: state.lastSentDay || null,
            lastNotifiedDay: state.lastNotifiedDay || null,
            pending: pendingNumbers().length,
            updatedAt: Date.now()
          }, 'state');
          tx.oncomplete = function () { db.close(); };
          tx.onerror = function () { db.close(); };
        } catch (e) { db.close(); }
      };
    } catch (e) {}
  }

  /* ---------------- helpers ---------------- */

  function $(id) { return document.getElementById(id); }

  function dayKey(d) {
    d = d || new Date();
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  var AR_DAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
  var AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  function todayLabel() {
    var d = new Date();
    return AR_DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + AR_MONTHS[d.getMonth()];
  }

  function shortDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getDate() + ' ' + AR_MONTHS[d.getMonth()];
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* أرقام: 01060167568 / +201060167568 / 00201060167568 / 201060167568 / 0106 016 7568 */
  function normalizePhone(raw) {
    var s = String(raw || '').trim();
    s = s.replace(/[\u0660-\u0669]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x0660 + 48); }); // أرقام عربية
    s = s.replace(/[\s\-().\u00A0\u200B]/g, '');
    if (!s) return null;
    s = s.replace(/^\+/, '');
    if (s.indexOf('00') === 0) s = s.slice(2);
    if (!/^\d{7,15}$/.test(s)) return null;
    if (/^01\d{9}$/.test(s)) return '20' + s.slice(1);            // 01060167568
    if (/^1\d{9}$/.test(s)) return '20' + s;                      // 1060167568
    if (/^20\d{10}$/.test(s)) return s;                           // 201060167568
    return s;
  }

  function prettyPhone(p) {
    if (!p) return '';
    if (/^20\d{10}$/.test(p)) return '+20 ' + p.slice(2, 5) + ' ' + p.slice(5, 8) + ' ' + p.slice(8);
    return '+' + p;
  }

  function looksValid(p) { return /^20(10|11|12|15)\d{8}$/.test(p); }

  function uid() { return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function pendingNumbers() {
    return state.numbers.filter(function (n) { return n.status === 'pending'; });
  }

  function nextPending() {
    var p = pendingNumbers();
    return p.length ? p[0] : null;
  }

  function messageFor(n) {
    var txt = state.message || '';
    if (!txt.trim()) return '';
    var name = (n && n.name) ? n.name : '';
    return txt
      .replace(/\{\s*(الاسم|الاسم\s*:|name)\s*\}/gi, name)
      .replace(/[ \t]+([،,.!؟:؛])/g, '$1')
      .replace(/([،,.!؟:؛])[ \t]*([،,.!؟:؛])/g, '$2')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function waLink(phone, text) {
    return 'https://wa.me/' + phone + '?text=' + encodeURIComponent(text || '');
  }

  /* ---------------- تذكير وإشعارات ---------------- */

  function notifSupported() { return 'Notification' in window && 'serviceWorker' in navigator; }
  function notifPermission() { return notifSupported() ? Notification.permission : 'unsupported'; }

  function showDailyNotification() {
    if (notifPermission() !== 'granted') return Promise.resolve(false);
    var n = nextPending();
    var title = 'رسالة اليوم مستنياك';
    var body = n
      ? ('رقم النهاردة: ' + prettyPhone(n.phone) + (n.name ? ' — ' + n.name : '') + '. اضغط تفتح التطبيق وتبعتها.')
      : 'افتح التطبيق وشوف قايمة الأرقام.';
    return navigator.serviceWorker.ready.then(function (reg) {
      return reg.showNotification(title, {
        body: body,
        icon: './icon-192.png',
        badge: './icon-192.png',
        tag: 'resala-daily',
        renotify: true,
        dir: 'rtl',
        lang: 'ar',
        vibrate: [90, 50, 90],
        data: { url: './index.html' }
      });
    }).then(function () { return true; }).catch(function () { return false; });
  }

  function minutesOf(hhmm) {
    var p = String(hhmm || '10:00').split(':');
    return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
  }

  function nowMinutes() {
    var d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  }

  /* بيشتغل والتطبيق مفتوح: كل ٣٠ ثانية بيبص هل الميعاد جه */
  function dailyCheck() {
    if (state.reminderOn === false) return;
    if (!pendingNumbers().length) return;
    if (state.lastSentDay === dayKey()) return;
    if (state.lastNotifiedDay === dayKey()) return;
    if (nowMinutes() < minutesOf(state.reminderTime)) return;
    if (notifPermission() !== 'granted') return;
    showDailyNotification().then(function (ok) {
      if (ok) { state.lastNotifiedDay = dayKey(); save(); renderSettings(); }
    });
  }

  function renderSettings() {
    var t = $('reminderTime');
    if (t && document.activeElement !== t) t.value = state.reminderTime || '10:00';
    var cb = $('reminderOn');
    if (cb) cb.checked = state.reminderOn !== false;

    var box = $('notifStatus');
    if (!box) return;
    var perm = notifPermission();
    var periodic = 'serviceWorker' in navigator && 'periodicSync' in (window.ServiceWorkerRegistration ? ServiceWorkerRegistration.prototype : {});
    var html, cls;

    if (perm === 'unsupported') {
      cls = 'bad';
      html = '<b>المتصفح ده مش بيدعم الإشعارات.</b> استخدم تذكير التقويم اللي تحت، وهو مضمون بالدقيقة.';
    } else if (perm === 'denied') {
      cls = 'bad';
      html = '<b>الإشعارات مرفوضة.</b> افتح إعدادات الكروم → المواقع → إعدادات المحتوى → الإشعارات، وسمح للموقع ده. أو استخدم تذكير التقويم تحت، وهو مضمون بالدقيقة.';
    } else if (perm === 'default') {
      cls = 'warn';
      html = '<b>محتاج إذن الإشعارات.</b> دوس «فعّل الإشعارات» فوق، وهيسألك الكروم مرة واحدة. الإذن ده بيتحفظ على الفون ومحتاجه عشان يوصلك التذكير في ميعاده.';
    } else {
      cls = 'ok';
      html = '<b>الإشعارات مسموحة.</b> الميعاد: <b>' + escapeHtml(state.reminderTime || '10:00') + '</b> كل يوم.' +
        (periodic
          ? ' والتطبيق مقفول، أندرويد بيوصّل التذكير في أقرب وقت يسمح بيه المتصفح (ممكن يتأخر شوية، مش بالثانية).'
          : ' المتصفح ده مش بيدعم تذكير والتطبيق مقفول — سيبه مفتوح، أو استخدم تذكير التقويم تحت.');
    }
    box.className = 'status ' + cls;
    box.innerHTML = html;
  }

  function askPermission() {
    if (!notifSupported()) { toast('المتصفح ده مش بيدعم الإشعارات.'); renderSettings(); return; }
    if (Notification.permission === 'granted') { toast('الإشعارات مسموحة خلاص.'); renderSettings(); return; }
    Notification.requestPermission().then(function (p) {
      renderSettings();
      if (p === 'granted') {
        state.reminderOn = true; save();
        registerPeriodic();
        toast('تمام، الإشعارات اتفعّلت. هتوصلك كل يوم الساعة ' + (state.reminderTime || '10:00') + '.');
      } else {
        toast('من غير إذن مش هينفع يوصلك إشعار. تقدر تستخدم تذكير التقويم.');
      }
    }).catch(function () { renderSettings(); });
  }

  function registerPeriodic() {
    if (!('serviceWorker' in navigator) || !('periodicSync' in (window.ServiceWorkerRegistration ? ServiceWorkerRegistration.prototype : {}))) return;
    navigator.serviceWorker.ready.then(function (reg) {
      return navigator.permissions.query({ name: 'periodic-background-sync' }).then(function (st) {
        if (st.state !== 'granted') return null;
        return reg.periodicSync.register('resala-daily', { minInterval: 12 * 60 * 60 * 1000 });
      }).catch(function () {
        return reg.periodicSync.register('resala-daily', { minInterval: 12 * 60 * 60 * 1000 }).catch(function () {});
      });
    }).catch(function () {});
  }

  /* ---------------- toast ---------------- */

  function toast(msg, undoFn) {
    var el = $('toast'), txt = $('toastTxt'), un = $('toastUndo');
    txt.textContent = msg;
    el.hidden = false;
    if (undoFn) {
      un.hidden = false;
      un.onclick = function () { undoFn(); el.hidden = true; };
    } else {
      un.hidden = true;
      un.onclick = null;
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, undoFn ? 9000 : 4200);
  }

  /* ---------------- actions ---------------- */

  function markSent(n) {
    if (!n) return;
    var prev = { status: n.status, sentAt: n.sentAt, day: n.day, sentText: n.sentText };
    n.status = 'sent';
    n.sentAt = new Date().toISOString();
    n.day = dayKey();
    n.sentText = messageFor(n);
    state.lastSentDay = dayKey();
    overrideDay = null;
    save(); render();
    toast('تمام، ' + (n.name || prettyPhone(n.phone)) + ' خلص. بكرة الدور على اللي بعده.', function () {
      n.status = prev.status; n.sentAt = prev.sentAt; n.day = prev.day; n.sentText = prev.sentText;
      if (state.lastSentDay === dayKey()) state.lastSentDay = null;
      save(); render();
    });
  }

  function markPending(n) {
    if (!n) return;
    n.status = 'pending'; n.sentAt = null; n.day = null; n.sentText = null;
    if (!pendingNumbers().length) { /* noop */ }
    save(); render();
  }

  function markSkipped(n) {
    if (!n) return;
    var prev = { status: n.status, sentAt: n.sentAt, day: n.day };
    n.status = 'skipped'; n.sentAt = null; n.day = dayKey();
    save(); render();
    toast('اتخطى. لو غلطت اضغط تراجع.', function () {
      n.status = prev.status; n.sentAt = prev.sentAt; n.day = prev.day; save(); render();
    });
  }

  function removeNumber(n) {
    var i = state.numbers.indexOf(n);
    if (i < 0) return;
    var backup = state.numbers.slice();
    state.numbers.splice(i, 1);
    save(); render();
    toast('الرقم اتشال من القايمة.', function () {
      state.numbers = backup; save(); render();
    });
  }

  function addNumbers(rawText) {
    var lines = String(rawText || '').split(/\r?\n/);
    var added = 0, dup = 0, bad = 0, softBad = 0;
    var existing = {};
    state.numbers.forEach(function (n) { existing[n.phone] = true; });

    lines.forEach(function (line) {
      if (!line.trim()) return;
      // افصل بـ , أو ; أو tab
      var parts = line.split(/[,;\t]/).map(function (p) { return p.trim(); }).filter(Boolean);
      var phone = null, name = '';
      for (var i = 0; i < parts.length; i++) {
        var candidate = normalizePhone(parts[i]);
        // لازم الجزء يبان رقم فعلًا (مش اسم فيه أرقام غريبة)
        if (candidate && /\d{7,}/.test(parts[i].replace(/[\s\-().+]/g, ''))) {
          phone = candidate;
          parts.splice(i, 1);
          break;
        }
      }
      if (!phone) {
        // جرّب السطر كله
        phone = normalizePhone(line);
        if (phone) { name = ''; } else { bad++; return; }
      } else {
        name = parts.join(' ').trim();
      }
      if (name.toLowerCase() === 'phone' || name.toLowerCase() === 'number' || name === 'الرقم' || name === 'التليفون') name = '';
      if (existing[phone]) { dup++; return; }
      existing[phone] = true;
      if (!looksValid(phone)) softBad++;
      state.numbers.push({
        id: uid(), phone: phone, name: name,
        status: 'pending', sentAt: null, day: null, sentText: null
      });
      added++;
    });

    if (added) save();
    render();

    var parts2 = [];
    if (added) parts2.push('ضفت ' + added + ' رقم');
    if (dup) parts2.push(dup + ' كان متضاف قبل كده');
    if (bad) parts2.push(bad + ' سطر مش رقم');
    if (softBad) parts2.push(softBad + ' رقم شكله مش موبايل مصري — راجعه');
    var rep = $('addReport');
    if (parts2.length) {
      rep.hidden = false;
      rep.textContent = parts2.join(' · ') + '.';
    } else {
      rep.hidden = true;
    }
    return added;
  }

  /* ---------------- render ---------------- */

  function render() {
    var sent = state.numbers.filter(function (n) { return n.status === 'sent'; }).length;
    var skipped = state.numbers.filter(function (n) { return n.status === 'skipped'; }).length;
    var left = state.numbers.filter(function (n) { return n.status === 'pending'; }).length;
    var total = state.numbers.length;

    $('statSent').textContent = sent;
    $('statLeft').textContent = left;
    $('statSkip').textContent = skipped;
    $('statSkipWrap').hidden = skipped === 0;
    $('barFill').style.width = total ? Math.round((sent / total) * 100) + '%' : '0%';
    $('headSub').textContent = total
      ? todayLabel() + ' · فاضل ' + left + ' من ' + total
      : 'رقم واحد كل يوم';

    renderToday(sent, left, total);
    renderMessage();
    renderList();
    renderSettings();
    $('reminderTime').value = state.reminderTime || '10:00';
  }

  function renderToday(sent, left, total) {
    var box = $('todayCard');
    var next = nextPending();

    if (!total) {
      box.innerHTML =
        '<div class="empty-state">' +
          '<div style="font-size:34px">📋</div>' +
          '<h3>ابدأ من تحت: ضيف الأرقام</h3>' +
          '<ol>' +
            '<li>الصق الأرقام في خانة «الأرقام» أو ارفع ملف CSV.</li>' +
            '<li>اكتب الرسالة اللي عايز تبعتها.</li>' +
            '<li>كل يوم هتلاقي رقم واحد هنا، تدوس الزرار، واتساب يفتح والرسالة جاهزة، وانت تدوس إرسال.</li>' +
          '</ol>' +
        '</div>';
      return;
    }

    if (!left) {
      box.innerHTML =
        '<div class="done-wrap">' +
          '<div class="big">🎉</div>' +
          '<h3>خلصت القايمة كلها</h3>' +
          '<p>' + sent + ' رقم اتبعت' + (state.numbers.length - sent ? ' و' + (state.numbers.length - sent) + ' متخطى' : '') + '. ضيف أرقام جديدة في أي وقت.</p>' +
        '</div>';
      return;
    }

    var doneToday = state.lastSentDay === dayKey() && overrideDay !== dayKey();

    if (doneToday) {
      box.innerHTML =
        '<div class="today-top">' +
          '<span class="pill">✅ خلصت رسالة النهاردة</span>' +
          '<span class="hint" style="margin:0">' + escapeHtml(todayLabel()) + '</span>' +
        '</div>' +
        '<div class="done-wrap">' +
          '<h3 style="margin-top:14px">شكرًا. باقي ' + left + ' رقم</h3>' +
          '<p>الرقم اللي بعده محجوز لبكرة. لو عايز تكمل دلوقتي اضغط الزرار اللي تحت.</p>' +
        '</div>' +
        '<div class="next-up">' +
          '<div><p class="lbl">بكرة</p><p class="val">' + escapeHtml(prettyPhone(next.phone)) + '</p>' +
          (next.name ? '<p class="lbl">' + escapeHtml(next.name) + '</p>' : '') + '</div>' +
          '<button class="btn ghost sm" id="btnNextNow" type="button">ابعت كمان واحد النهاردة</button>' +
        '</div>';
      var b = $('btnNextNow');
      if (b) b.onclick = function () { overrideDay = dayKey(); render(); };
      return;
    }

    var text = messageFor(next);
    var hasMsg = !!text;
    var link = hasMsg ? waLink(next.phone, text) : '#';
    var valid = looksValid(next.phone);

    box.innerHTML =
      '<div class="today-top">' +
        '<span class="pill">📤 رسالة النهاردة</span>' +
        '<span class="hint" style="margin:0">' + escapeHtml(todayLabel()) + '</span>' +
      '</div>' +
      '<div class="who">' +
        (next.name ? '<span class="name">' + escapeHtml(next.name) + '</span>' : '') +
        '<span class="phone">' + escapeHtml(prettyPhone(next.phone)) + '</span>' +
      '</div>' +
      (valid ? '' : '<p class="hint" style="color:#B45309">الرقم ده شكله مش موبايل مصري — راجعه قبل ما تبعت.</p>') +
      (hasMsg
        ? '<div class="msgbox">' + escapeHtml(text) + '</div>'
        : '<div class="msgbox empty">لسه مفيش رسالة. اكتبها في خانة «الرسالة» تحت الأول.</div>') +
      '<a class="send' + (hasMsg ? '' : ' disabled') + '" id="sendBtn" href="' + escapeHtml(link) + '" target="_blank" rel="noopener noreferrer">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H8l-4 3v-4.6A8.5 8.5 0 0 1 12.5 3 8.5 8.5 0 0 1 21 11.5z"/></svg>' +
        (hasMsg ? 'افتح واتساب وابعت' : 'اكتب الرسالة الأول') +
      '</a>' +
      '<div class="confirm" id="confirmBox" hidden>' +
        '<p class="q">الرسالة اتبعتت فعلًا؟</p>' +
        '<div class="row">' +
          '<button class="btn primary" id="btnConfirmYes" type="button">أيوه، اتبعتت ✅</button>' +
          '<button class="btn ghost" id="btnConfirmNo" type="button">لأ، لسه</button>' +
        '</div>' +
      '</div>' +
      '<div class="sub-actions">' +
        '<button class="btn ghost sm" id="btnSkipToday" type="button">تخطّى الرقم ده</button>' +
        '<button class="btn ghost sm" id="btnEditMsg" type="button">عدّل الرسالة</button>' +
      '</div>';

    var sendBtn = $('sendBtn');
    if (sendBtn && hasMsg) {
      sendBtn.addEventListener('click', function () {
        var cb = $('confirmBox');
        if (cb) cb.hidden = false;
      });
    }
    var yes = $('btnConfirmYes');
    if (yes) yes.onclick = function () { markSent(next); };
    var no = $('btnConfirmNo');
    if (no) no.onclick = function () { $('confirmBox').hidden = true; };
    var sk = $('btnSkipToday');
    if (sk) sk.onclick = function () { markSkipped(next); };
    var em = $('btnEditMsg');
    if (em) em.onclick = function () {
      $('msgInput').focus();
      $('msgCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
  }

  function renderMessage() {
    var inp = $('msgInput');
    if (document.activeElement !== inp) inp.value = state.message || '';
    var st = $('msgState');
    var n = nextPending();
    var txt = n ? messageFor(n) : (state.message || '');
    if (!state.message.trim()) {
      st.textContent = 'فاضية';
    } else {
      st.textContent = state.message.trim().split(/\s+/).length + ' كلمة';
    }
    var prev = $('msgPreview'), body = $('msgPreviewBody');
    if (txt.trim()) {
      prev.hidden = false;
      body.textContent = txt;
    } else {
      prev.hidden = true;
    }
  }

  function renderList() {
    var body = $('listBody');
    var rows = state.numbers.filter(function (n) {
      return filter === 'all' ? true : n.status === filter;
    });

    if (!state.numbers.length) {
      body.innerHTML = '<div class="list-empty">مفيش أرقام لسه.</div>';
      return;
    }
    if (!rows.length) {
      body.innerHTML = '<div class="list-empty">مفيش حاجة في التصنيف ده.</div>';
      return;
    }

    var html = '';
    rows.forEach(function (n) {
      var stTxt = n.status === 'sent' ? ('اتبعت ' + shortDate(n.sentAt))
        : n.status === 'skipped' ? 'متخطى' : 'مستني';
      html +=
        '<div class="person ' + n.status + '">' +
          '<span class="dot"></span>' +
          '<div class="who2">' +
            '<div class="n">' + escapeHtml(n.name || 'بدون اسم') + '</div>' +
            '<div class="p">' + escapeHtml(prettyPhone(n.phone)) + '</div>' +
          '</div>' +
          '<span class="st">' + escapeHtml(stTxt) + '</span>' +
          '<div class="acts">' +
            (n.status === 'pending'
              ? '<button class="icon-btn" data-act="send" data-id="' + n.id + '" type="button">ابعت</button>' +
                '<button class="icon-btn" data-act="skip" data-id="' + n.id + '" type="button">تخطّى</button>'
              : '<button class="icon-btn" data-act="undo" data-id="' + n.id + '" type="button">رجّع</button>') +
            '<button class="icon-btn" data-act="del" data-id="' + n.id + '" type="button" aria-label="مسح">✕</button>' +
          '</div>' +
        '</div>';
    });
    body.innerHTML = html;

    Array.prototype.forEach.call(body.querySelectorAll('button[data-act]'), function (btn) {
      btn.onclick = function () {
        var n = state.numbers.filter(function (x) { return x.id === btn.getAttribute('data-id'); })[0];
        if (!n) return;
        var act = btn.getAttribute('data-act');
        if (act === 'skip') markSkipped(n);
        else if (act === 'undo') markPending(n);
        else if (act === 'del') removeNumber(n);
        else if (act === 'send') {
          var t = messageFor(n);
          if (!t.trim()) {
            toast('اكتب الرسالة الأول.');
            $('msgInput').focus();
            $('msgCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
          }
          window.open(waLink(n.phone, t), '_blank', 'noopener');
          pendingConfirm = n;
          toast('لو بعتت لـ ' + (n.name || prettyPhone(n.phone)) + '، علّم عليه.');
          // علّم عليه من هنا مباشرة لو حب
          var t2 = setTimeout(function () {}, 0);
        }
      };
    });
  }

  var pendingConfirm = null;

  /* ---------------- events ---------------- */

  $('msgInput').addEventListener('input', function () {
    state.message = this.value;
    save();
    renderMessage();
    // نحدّث كارت النهاردة من غير ما نفقد التركيز في التكست
    var focused = document.activeElement === this;
    var sel = this.selectionStart;
    renderToday(
      state.numbers.filter(function (n) { return n.status === 'sent'; }).length,
      state.numbers.filter(function (n) { return n.status === 'pending'; }).length,
      state.numbers.length
    );
    if (focused) { this.focus(); try { this.setSelectionRange(sel, sel); } catch (e) {} }
  });

  $('btnMsgSave').onclick = function () {
    state.message = $('msgInput').value;
    save(); render();
    toast('الرسالة اتحفظت. هتتستخدم في الأرقام اللي لسه مستنية.');
  };

  $('btnAdd').onclick = function () {
    var v = $('numsInput').value;
    if (!v.trim()) { toast('الصق الأرقام الأول.'); return; }
    var n = addNumbers(v);
    if (n) { $('numsInput').value = ''; toast('ضفت ' + n + ' رقم للقايمة.'); }
    else toast('مفيش أرقام جديدة تتضاف.');
  };

  $('fileInput').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var n = addNumbers(String(reader.result || ''));
      toast(n ? ('ضفت ' + n + ' رقم من الملف.') : 'مفيش أرقام جديدة في الملف.');
      $('fileInput').value = '';
    };
    reader.readAsText(f, 'utf-8');
  });

  $('btnPasteClip').onclick = function () {
    if (!navigator.clipboard || !navigator.clipboard.readText) { toast('الصق يدوي في الخانة.'); return; }
    navigator.clipboard.readText().then(function (t) {
      if (!t.trim()) { toast('الحافظة فاضية.'); return; }
      $('numsInput').value = ($('numsInput').value ? $('numsInput').value + '\n' : '') + t;
    }).catch(function () { toast('المتصفح رفض يقرا الحافظة. الصق يدوي.'); });
  };

  Array.prototype.forEach.call(document.querySelectorAll('#tabs .tab'), function (t) {
    t.onclick = function () {
      Array.prototype.forEach.call(document.querySelectorAll('#tabs .tab'), function (x) { x.classList.remove('on'); });
      t.classList.add('on');
      filter = t.getAttribute('data-filter');
      renderList();
    };
  });

  $('reminderTime').addEventListener('change', function () {
    state.reminderTime = this.value || '10:00';
    save();
    renderSettings();
    toast('التذكير بقى الساعة ' + state.reminderTime + ' كل يوم.');
  });

  $('reminderOn').addEventListener('change', function () {
    state.reminderOn = this.checked;
    save();
    renderSettings();
    if (this.checked && notifPermission() !== 'granted') askPermission();
  });

  $('btnNotifPerm').onclick = askPermission;

  $('btnNotifTest').onclick = function () {
    if (notifPermission() !== 'granted') { askPermission(); return; }
    showDailyNotification().then(function (ok) {
      toast(ok ? 'بعتناه. بص في شريط الإشعارات.' : 'المتصفح رفض يعرض الإشعار.');
    });
  };

  $('btnIcs').onclick = function () {
    var time = ($('reminderTime').value || '10:00').split(':');
    var hh = time[0] || '10', mm = time[1] || '00';
    var d = new Date();
    var stamp = function (x) {
      return x.getFullYear() + pad(x.getMonth() + 1) + pad(x.getDate()) + 'T' + pad(x.getHours()) + pad(x.getMinutes()) + pad(x.getSeconds());
    };
    function pad(x) { return (x < 10 ? '0' : '') + x; }
    var start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), parseInt(hh, 10), parseInt(mm, 10), 0);
    if (start.getTime() < Date.now()) start.setDate(start.getDate() + 1);
    var localStart = start.getFullYear() + pad(start.getMonth() + 1) + pad(start.getDate()) + 'T' + pad(start.getHours()) + pad(start.getMinutes()) + '00';
    var ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Resala Elyom//AR',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:resala-elyom-' + Date.now() + '@local',
      'DTSTAMP:' + stamp(new Date()) + 'Z',
      'DTSTART:' + localStart,
      'DURATION:PT10M',
      'RRULE:FREQ=DAILY;COUNT=60',
      'SUMMARY:رسالة اليوم — ابعت رسالة الواتساب',
      'DESCRIPTION:افتح التطبيق وابعت رسالة الرقم النهاردة.',
      'BEGIN:VALARM',
      'TRIGGER:PT0M',
      'ACTION:DISPLAY',
      'DESCRIPTION:رسالة اليوم',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');
    download('resala-elyom-reminder.ics', ics, 'text/calendar');
    toast('الملف نزل. افتحه وهيضيف موعد يومي في تقويم الفون.');
  };

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'application/octet-stream' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  $('btnBackup').onclick = function () {
    var payload = { app: 'resala-elyom', exportedAt: new Date().toISOString(), data: state };
    download('resala-elyom-backup-' + dayKey() + '.json', JSON.stringify(payload, null, 2), 'application/json');
    toast('النسخة نزلت. احفظها في درايف مثلًا.');
  };

  $('restoreInput').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || ''));
        var data = parsed && parsed.data ? parsed.data : parsed;
        if (!data || !Array.isArray(data.numbers)) throw new Error('bad');
        if (!confirm('استرجاع النسخة هيمسح اللي على الفون دلوقتي ويحط مكانه ' + data.numbers.length + ' رقم. نكمل؟')) return;
        var base = initial();
        for (var k in base) if (!(k in data)) data[k] = base[k];
        state = data; save(); render();
        toast('رجعت النسخة. ' + state.numbers.length + ' رقم في القايمة.');
      } catch (e) {
        toast('الملف مش نسخة صحيحة.');
      }
      $('restoreInput').value = '';
    };
    reader.readAsText(f, 'utf-8');
  });

  $('btnWipe').onclick = function () {
    if (!confirm('هتمسح كل الأرقام والرسالة والتقدّم من الفون. متأكد؟')) return;
    var backup = JSON.stringify(state);
    state = initial(); save(); render();
    toast('اتمسح كله.', function () {
      state = JSON.parse(backup); save(); render();
    });
  };

  /* ---------------- init ---------------- */

  render();

  if (notifPermission() === 'granted') registerPeriodic();
  setTimeout(dailyCheck, 1500);
  setInterval(dailyCheck, 30000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { dailyCheck(); renderSettings(); }
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    });
  }
})();
