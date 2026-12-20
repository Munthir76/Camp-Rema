/* التطبيق: الصفحات الثلاث، النماذج، المزامنة، والتصدير */
(function () {
  'use strict';
  const C = window.Camp;
  const ui = C.ui;
  const { esc, icon } = { esc: C.esc, icon: ui.icon };
  const $ = (s, r) => (r || document).querySelector(s);

  const cfg = window.CAMP_FIREBASE_CONFIG || {};
  const isDemo = !cfg.apiKey || /PASTE/.test(cfg.apiKey) || /PASTE/.test(cfg.projectId || '');

  const VIEWS = {
    calendar: { title: 'التقويم', sub: 'اضغط أي يوم لترى حالته أو تحجزه' },
    deposits: { title: 'العرابين', sub: 'سجّل ما حوّله كل عميل وتاريخه' },
    history: { title: 'السجل والمجموع', sub: 'كل الحجوزات ومجموع العرابين' }
  };

  const now = new Date();
  const state = {
    store: null,
    user: null,
    unsub: null,
    loaded: false,
    bookings: [],
    byId: {},
    dayMap: {},
    view: 'calendar',
    month: new Date(now.getFullYear(), now.getMonth(), 1),
    selected: null,
    search: '',
    filter: 'all',
    sheet: null, // {kind, id, day, sig}
    logUnsub: null,
    logs: null,
    maint: [],
    maintLoaded: false,
    maintError: false,
    maintMonth: C.monthKey(C.todayStr()),
    unsubM: null,
    installPrompt: null
  };

  // ===== مساعدات الحالة =====
  const statusInfo = (b) => {
    if (b.cancelled) return { key: 'cancel', label: 'ملغي', help: 'أُلغي الحجز وتحرر اليوم', ic: 'ban' };
    if (C.isConfirmed(b)) return { key: 'conf', label: 'مؤكد', help: 'تم استلام العربون', ic: 'check' };
    return { key: 'tent', label: 'مبدئي', help: 'لم يصل العربون بعد', ic: 'hourglass' };
  };
  const TIME_TAG = {
    upcoming: { label: 'قادم', cls: 'upcoming' },
    today: { label: 'اليوم', cls: 'today' },
    finished: { label: 'منتهي', cls: 'finished' },
    cancelled: { label: 'ملغي', cls: 'cancelled' }
  };
  const nDaysLabel = (b) => (b.days.length === 2 ? 'يومان' : 'يوم واحد');
  const initial = (name) => (String(name).trim().replace(/^(ال)/, '') || '?').charAt(0);

  function setData(list) {
    state.bookings = list;
    state.byId = {};
    state.dayMap = {};
    list.forEach((b) => {
      state.byId[b.id] = b;
      if (!b.cancelled) b.days.forEach((d) => { state.dayMap[d] = b; });
    });
    state.loaded = true;
    renderAll();
    refreshSheet();
  }

  // ===== التشغيل =====
  async function boot() {
    ui.mountScenes();
    ui.hydrateIcons();
    ui.initSheet();
    bindGlobal();
    updateOnline();
    $('#hero-date').textContent = 'اليوم ' + C.fmtFull(C.todayStr());

    if (isDemo) {
      state.store = C.createLocalStore();
      $('#demo-banner').hidden = false;
      $('#login-demo-note').hidden = false;
      document.body.classList.add('is-demo');
    } else {
      try {
        state.store = await C.createFirebaseStore(cfg, window.CAMP_SHARED_EMAIL);
      } catch (e) {
        console.warn(e);
        $('#boot').innerHTML = '<div class="boot-tent" aria-hidden="true"></div><p>تعذر الاتصال بالخادم. تحقق من الإنترنت.</p><button type="button" class="btn btn-primary" onclick="location.reload()">إعادة المحاولة</button>';
        return;
      }
    }
    state.store.onAuth((user) => {
      state.user = user;
      if (user) showApp();
      else showLogin();
    });
    registerSW();
  }

  function showLogin() {
    if (state.unsub) { state.unsub(); state.unsub = null; }
    if (state.unsubM) { state.unsubM(); state.unsubM = null; }
    state.maintLoaded = false;
    state.maintError = false;
    state.loaded = false;
    $('#boot').hidden = true;
    $('#app').hidden = true;
    $('#login').hidden = false;
    $('.demo-seed').hidden = true;
    setTimeout(() => $('#login-pass').focus(), 50);
  }

  function showApp() {
    $('#boot').hidden = true;
    $('#login').hidden = true;
    $('#app').hidden = false;
    $('.demo-seed').hidden = !isDemo;
    routeFromHash(true);
    renderAll();
    if (!state.unsub) {
      state.unsub = state.store.subscribe(setData, (err) => {
        console.warn(err);
        ui.toast(C.errorMessage(err), { type: 'error' });
      });
    }
    if (!state.unsubM) {
      state.unsubM = state.store.subscribeMaintenance((list) => {
        state.maint = list;
        state.maintLoaded = true;
        state.maintError = false;
        renderHistory(false);
      }, (err) => {
        // غالبا قواعد Firestore الجديدة لم تُنشر بعد
        console.warn(err);
        state.maintLoaded = true;
        state.maintError = true;
        renderHistory(false);
      });
    }
  }

  // ===== التنقل =====
  function routeFromHash(instant) {
    const v = (location.hash || '#calendar').slice(1);
    setView(VIEWS[v] ? v : 'calendar', instant);
  }
  function setView(v, instant) {
    const apply = () => {
      state.view = v;
      Object.keys(VIEWS).forEach((k) => { $('#view-' + k).hidden = k !== v; });
      document.querySelectorAll('.tab').forEach((t) => {
        if (t.dataset.view === v) t.setAttribute('aria-current', 'page');
        else t.removeAttribute('aria-current');
      });
      $('#view-title').textContent = VIEWS[v].title;
      $('#view-sub').textContent = VIEWS[v].sub;
      document.title = VIEWS[v].title + ' | حجوزات المخيم';
      $('.fab').hidden = v !== 'calendar';
      if (v === 'history') renderHistory(true);
    };
    if (state.view === v && !instant) return;
    if (!instant && document.startViewTransition && !ui.reduceMotion()) {
      const vt = document.startViewTransition(apply);
      // الانتقال مجرد زينة، نتجاهل إلغاءه
      [vt.ready, vt.finished, vt.updateCallbackDone].forEach((pr) => pr && pr.catch(() => {}));
    }
    else apply();
    if (!instant) window.scrollTo({ top: 0, behavior: ui.reduceMotion() ? 'auto' : 'smooth' });
  }

  // ===== الرسم =====
  function renderAll() {
    if ($('#app').hidden) return;
    renderCalendar();
    renderDeposits();
    renderHistory(false);
  }

  function skeleton(n, cls) {
    return Array.from({ length: n }, () => '<div class="skel ' + (cls || '') + '"></div>').join('');
  }

  // ---------- التقويم ----------
  function renderCalendar() {
    const el = $('#view-calendar');
    const y = state.month.getFullYear();
    const m = state.month.getMonth();
    const today = C.todayStr();
    const first = new Date(y, m, 1);
    const count = new Date(y, m + 1, 0).getDate();
    const isCurrent = y === now.getFullYear() && m === now.getMonth();

    let cells = '';
    for (let i = 0; i < first.getDay(); i++) cells += '<span class="day blank" aria-hidden="true"></span>';
    let booked = 0;
    let freeAhead = 0;
    for (let d = 1; d <= count; d++) {
      const ds = C.ymd(new Date(y, m, d));
      const b = state.loaded ? state.dayMap[ds] : null;
      const past = ds < today;
      const cls = ['day'];
      let mark = '';
      let label = C.fmtFull(ds) + '، ';
      if (!state.loaded) {
        cls.push('loading');
        label += 'جارٍ التحميل';
      } else if (b) {
        booked++;
        const st = statusInfo(b);
        cls.push(st.key);
        mark = '<span class="d-mark">' + esc(initial(b.name)) + '</span>';
        label += st.label + ' باسم ' + b.name;
        if (b.days.length === 2) {
          const idx = b.days.indexOf(ds);
          const wd = C.parse(ds).getDay();
          if (idx === 0 && wd !== 6 && d < count) cls.push('span-a');
          if (idx === 1 && wd !== 0 && d > 1) cls.push('span-b');
        }
      } else {
        cls.push('free');
        if (!past) { freeAhead++; mark = '<span class="d-mark">' + icon('check') + '</span>'; }
        label += past ? 'مضى بدون حجز' : 'متاح';
      }
      if (past) cls.push('past');
      if (ds === today) { cls.push('today'); label += '، اليوم'; }
      if (ds === state.selected) cls.push('selected');
      cells += '<button type="button" class="' + cls.join(' ') + '" data-action="day" data-day="' + ds + '" aria-label="' + esc(label) + '"' +
        (ds === today ? ' aria-current="date"' : '') + (ds === state.selected ? ' aria-pressed="true"' : '') + '>' +
        '<span class="d-num">' + d + '</span>' + mark + '</button>';
    }

    const upcoming = state.bookings
      .filter((b) => !b.cancelled && b.end >= today)
      .sort((a, b) => (a.start < b.start ? -1 : 1));

    const summary = state.loaded
      ? booked + (booked === 1 ? ' يوم محجوز' : ' أيام محجوزة') + '، ' + freeAhead + ' متاح للحجز'
      : 'جارٍ تحميل الحجوزات…';

    el.innerHTML =
      '<div class="card cal-card">' +
        '<div class="cal-head">' +
          '<button type="button" class="icon-btn" data-action="month" data-dir="-1" aria-label="الشهر السابق">' + icon('prev') + '</button>' +
          '<div class="cal-title"><h2 id="cal-month" aria-live="polite">' + C.MONTHS[m] + ' <span class="yr">' + y + '</span></h2>' +
          '<p class="helper">' + summary + '</p></div>' +
          '<button type="button" class="icon-btn" data-action="month" data-dir="1" aria-label="الشهر التالي">' + icon('next') + '</button>' +
        '</div>' +
        (isCurrent ? '' : '<div class="cal-today-row"><button type="button" class="chip-btn" data-action="month-today">' + icon('calendar') + 'العودة لهذا الشهر</button></div>') +
        '<div class="weekdays" aria-hidden="true">' + C.WEEKDAYS_SHORT.map((w) => '<span>' + w + '</span>').join('') + '</div>' +
        '<div class="grid" id="cal-grid">' + cells + '</div>' +
        '<ul class="legend" aria-label="دليل الألوان">' +
          '<li><span class="sw free">' + icon('check') + '</span><span><b>متاح</b> يمكنك حجزه</span></li>' +
          '<li><span class="sw tent">ف</span><span><b>مبدئي</b> لم يصل العربون بعد</span></li>' +
          '<li><span class="sw conf">ف</span><span><b>مؤكد</b> تم استلام العربون</span></li>' +
          '<li><span class="sw ring"></span><span><b>الدائرة</b> يوم اليوم</span></li>' +
        '</ul>' +
      '</div>' +
      '<section class="block" aria-labelledby="up-title">' +
        '<div class="block-head"><h2 id="up-title">الحجوزات القادمة</h2><p class="helper">الأقرب أولا، اضغط لرؤية التفاصيل</p></div>' +
        (!state.loaded
          ? skeleton(3, 'row')
          : upcoming.length
            ? '<ul class="up-list">' + upcoming.slice(0, 6).map(upItem).join('') + '</ul>' +
              (upcoming.length > 6 ? '<a class="link-more" href="#history">عرض كل الحجوزات (' + upcoming.length + ')</a>' : '')
            : emptyState('لا توجد حجوزات قادمة', 'اضغط «حجز جديد» أو أي يوم أخضر لتبدأ')) +
      '</section>' +
      installHint();
    ui.hydrateIcons(el);
  }

  function upItem(b) {
    const st = statusInfo(b);
    const tt = TIME_TAG[C.timeStatus(b)];
    return '<li><button type="button" class="up-item ' + st.key + '" data-action="open-booking" data-id="' + b.id + '">' +
      '<span class="up-date"><b>' + C.parse(b.start).getDate() + '</b><small>' + C.MONTHS[C.parse(b.start).getMonth()] + '</small></span>' +
      '<span class="up-main"><span class="up-name">' + esc(b.name) + '</span>' +
      '<span class="up-meta">' + C.fmtDaysBrief(b.days) + '، ' + nDaysLabel(b) + (tt.cls === 'today' ? '، اليوم' : '') + '</span></span>' +
      '<span class="pill ' + st.key + '">' + icon(st.ic) + st.label + '</span>' +
      '</button></li>';
  }

  function emptyState(title, text) {
    return '<div class="empty">' +
      '<svg viewBox="0 0 120 80" aria-hidden="true" class="empty-art"><circle cx="92" cy="20" r="9" class="e-moon"/><path d="M8 70 C30 58 52 62 70 66 S100 58 114 62 V74 H8z" class="e-dune"/><path d="M60 26 L82 66 H38z" class="e-tent"/><path d="M60 46 L67 66 H53z" class="e-door"/><circle cx="24" cy="18" r="1.4" class="e-star"/><circle cx="40" cy="10" r="1" class="e-star"/><circle cx="104" cy="40" r="1.2" class="e-star"/></svg>' +
      '<p class="empty-title">' + title + '</p><p class="helper">' + text + '</p></div>';
  }

  function installHint() {
    let dismissed = false;
    try { dismissed = localStorage.getItem('camp.installHint') === '1'; } catch (e) {}
    const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (dismissed || standalone) return '';
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let body;
    if (state.installPrompt) {
      body = '<p>ثبّته على شاشتك ليفتح مثل التطبيق.</p><button type="button" class="btn btn-tonal btn-sm" data-action="install">' + icon('download') + 'تثبيت التطبيق</button>';
    } else if (ios) {
      body = '<p>في Safari اضغط زر المشاركة ' + icon('share', 'inline') + ' ثم «إضافة إلى الشاشة الرئيسية».</p>';
    } else {
      body = '<p>من قائمة المتصفح ⋮ اختر «إضافة إلى الشاشة الرئيسية».</p>';
    }
    return '<aside class="install card" aria-label="إضافة إلى الشاشة الرئيسية">' +
      '<span class="install-ic">' + icon('home') + '</span>' +
      '<div class="install-body"><h3>أضفه إلى الشاشة الرئيسية</h3>' + body + '</div>' +
      '<button type="button" class="icon-btn small" data-action="dismiss-install" aria-label="إخفاء هذه النصيحة">' + icon('close') + '</button>' +
      '</aside>';
  }

  // ---------- العرابين ----------
  function renderDeposits() {
    const el = $('#view-deposits');
    if (!state.loaded) {
      el.innerHTML = '<div class="stat-strip">' + skeleton(2, 'stat') + '</div>' + skeleton(3, 'card-s');
      return;
    }
    const today = C.todayStr();
    const active = state.bookings.filter((b) => !b.cancelled);
    const up = active.filter((b) => b.end >= today).sort((a, b) => (a.start < b.start ? -1 : 1));
    const past = active.filter((b) => b.end < today).sort((a, b) => (a.start > b.start ? -1 : 1));
    const upSum = up.reduce((s, b) => s + C.depTotal(b), 0);
    const noDep = up.filter((b) => !C.isConfirmed(b)).length;

    el.innerHTML =
      '<div class="stat-strip">' +
        '<div class="mini-stat"><span class="ms-ic conf">' + icon('coins') + '</span><div><strong>' + C.money(upSum) + '</strong><span>عرابين الحجوزات القادمة</span></div></div>' +
        '<div class="mini-stat"><span class="ms-ic tent">' + icon('hourglass') + '</span><div><strong>' + noDep + '</strong><span>حجز قادم بلا عربون</span></div></div>' +
      '</div>' +
      '<section class="block" aria-labelledby="dep-up">' +
        '<div class="block-head"><h2 id="dep-up">القادمة</h2><p class="helper">الأقرب أولا، الحجز بلا عربون يبقى مبدئيا</p></div>' +
        (up.length ? '<div class="cards">' + up.map(depCard).join('') + '</div>' : emptyState('لا توجد حجوزات قادمة', 'أي حجز جديد سيظهر هنا لتسجيل عربونه')) +
      '</section>' +
      (past.length
        ? '<section class="block" aria-labelledby="dep-past"><div class="block-head"><h2 id="dep-past">المنتهية</h2><p class="helper">يمكنك تصحيح أي عربون قديم</p></div>' +
          '<div class="cards">' + past.map(depCard).join('') + '</div></section>'
        : '');
    ui.hydrateIcons(el);
  }

  // الاتفاق (لا يدخل في المجاميع) والمتبقي (يظهر بعد استلام أول مبلغ فقط)
  function agreeInfo(b) {
    const t = C.nz(b.agreedTotal);
    const d = C.nz(b.agreedDeposit);
    let html = '';
    if (t != null || d != null) {
      const parts = [];
      if (t != null) parts.push('الإجمالي المتفق عليه <b>' + C.money(t) + '</b>');
      if (d != null) parts.push('العربون المتفق عليه <b>' + C.money(d) + '</b>');
      html += '<p class="helper agree">' + parts.join('، ') + (C.isConfirmed(b) ? '' : ' (اتفاق فقط، لم يُستلم شيء)') + '</p>';
    }
    const rem = b.cancelled ? null : C.remaining(b);
    if (rem != null) {
      html += rem > 0
        ? '<div class="remain-row"><span>المتبقي على العميل</span><strong>' + C.money(rem) + '</strong></div>'
        : '<div class="remain-row done"><span>' + icon('check') + 'مسدّد بالكامل</span>' + (rem < 0 ? '<strong>زيادة ' + C.money(-rem) + '</strong>' : '') + '</div>';
    }
    return html;
  }

  function depList(b, editable) {
    const deps = b.deposits || [];
    if (!deps.length) return '';
    return '<ul class="dep-list">' + deps.map((d) =>
      '<li><span class="dep-amt">' + C.money(d.amount) + '</span>' + (d.kind === 'balance' ? '<span class="tag upcoming">دفعة المتبقي</span>' : '') + '<span class="dep-date">' + icon('clock') + 'تحويل ' + C.fmtShort(d.date) + '</span>' +
      (editable
        ? '<span class="dep-act"><button type="button" class="icon-btn small" data-action="edit-dep" data-id="' + b.id + '" data-dep="' + d.id + '" aria-label="تعديل مبلغ ' + C.money(d.amount) + '">' + icon('edit') + '</button>' +
          '<button type="button" class="icon-btn small danger" data-action="del-dep" data-id="' + b.id + '" data-dep="' + d.id + '" aria-label="حذف مبلغ ' + C.money(d.amount) + '">' + icon('trash') + '</button></span>'
        : '') +
      '</li>').join('') + '</ul>';
  }

  function depChip(b) {
    return C.isConfirmed(b)
      ? '<span class="chip ok">' + icon('check') + 'مستلم ' + C.money(C.depTotal(b)) + '</span>'
      : '<span class="chip none">' + icon('hourglass') + 'بدون عربون</span>';
  }

  function depCard(b) {
    const st = statusInfo(b);
    return '<article class="bk-card ' + st.key + '">' +
      '<div class="bk-top"><span class="avatar ' + st.key + '" aria-hidden="true">' + esc(initial(b.name)) + '</span>' +
      '<div class="bk-id"><h3>' + esc(b.name) + '</h3><p class="muted">' + C.fmtRange(b) + '، ' + nDaysLabel(b) + '</p></div></div>' +
      '<div class="bk-status">' + depChip(b) + '<span class="helper">' + st.label + ': ' + st.help + '</span></div>' +
      agreeInfo(b) +
      depList(b, true) +
      '<div class="card-actions">' +
        '<button type="button" class="btn btn-tonal btn-sm" data-action="add-dep" data-id="' + b.id + '">' + icon('plus') + 'إضافة عربون</button>' +
        (C.isConfirmed(b) ? '<button type="button" class="btn btn-tonal btn-sm" data-action="add-balance" data-id="' + b.id + '">' + icon('coins') + 'دفعة المتبقي</button>' : '') +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="open-booking" data-id="' + b.id + '">التفاصيل</button>' +
      '</div></article>';
  }

  // ---------- السجل والمجموع ----------
  function renderHistory(animate) {
    const el = $('#view-history');
    if (!state.loaded) {
      el.innerHTML = '<div class="total-card skel-total">' + skeleton(1, 'big') + '</div>' + skeleton(4, 'row');
      return;
    }
    const active = state.bookings.filter((b) => !b.cancelled);
    // كل المبالغ المستلمة، وتشمل عرابين الحجوزات الملغاة (العربون غير مسترد)
    const total = state.bookings.reduce((s, b) => s + C.depTotal(b), 0);
    const tentative = active.filter((b) => !C.isConfirmed(b)).length;
    const cancelled = state.bookings.length - active.length;
    const depCount = state.bookings.reduce((s, b) => s + (b.deposits || []).length, 0);

    // حسب الشهر: تاريخ التحويل
    const months = C.maint.depositsByMonth(state.bookings);
    const keys = Object.keys(months).sort().reverse().slice(0, 12);
    const max = Math.max(1, ...keys.map((k) => months[k]));

    const firstRender = !$('#total-val', el);
    if (firstRender) {
      el.innerHTML =
        '<div class="total-card">' +
          '<div class="total-deco" aria-hidden="true"></div>' +
          '<p class="total-label">' + icon('coins') + 'مجموع العرابين</p>' +
          '<p class="total-num"><span id="total-val" data-value="0">0</span> <small>ر.س</small></p>' +
          '<p class="total-help">كل المبالغ المستلمة (عربون ودفعات المتبقي)، وتشمل عرابين الحجوزات الملغاة</p>' +
          '<div class="total-net"><span>المجموع بعد الصيانة</span><strong><span id="net-val">0</span> ر.س</strong></div>' +
          '<div class="total-stats" id="total-stats"></div>' +
        '</div>' +
        '<section class="card block-card maint-card" id="maint-card" aria-labelledby="maint-title"></section>' +
        '<section class="card block-card" id="maint-log-card" aria-labelledby="maint-log-title"></section>' +
        '<section class="card block-card" aria-labelledby="mon-title"><div class="block-head"><h2 id="mon-title">حسب الشهر</h2><p class="helper">العرابين حسب شهر التحويل</p></div><div id="months"></div></section>' +
        '<section class="block" aria-labelledby="all-title">' +
          '<div class="block-head"><h2 id="all-title">كل الحجوزات</h2><p class="helper">الأحدث أولا، ابحث بالاسم أو اختر نوعا</p></div>' +
          '<div class="search"><label for="hist-search" class="sr-only">بحث باسم العميل</label>' + icon('search') +
          '<input id="hist-search" type="search" placeholder="ابحث باسم العميل" autocomplete="off" enterkeyhint="search"></div>' +
          '<div class="seg seg-filter" role="radiogroup" aria-label="تصفية الحجوزات" id="hist-filter"></div>' +
          '<div id="hist-list" class="cards"></div>' +
        '</section>' +
        '<section class="card block-card" aria-labelledby="bk-title"><div class="block-head"><h2 id="bk-title">نسخة احتياطية</h2><p class="helper">احفظ نسخة من كل البيانات على جهازك</p></div>' +
          '<div class="export-row">' +
            '<button type="button" class="btn btn-outline" data-action="export-csv">' + icon('download') + '<span>ملف Excel <small>CSV</small></span></button>' +
            '<button type="button" class="btn btn-outline" data-action="export-json">' + icon('download') + '<span>نسخة كاملة <small>JSON</small></span></button>' +
          '</div><p class="helper">ملف Excel للقراءة، والنسخة الكاملة تشمل سجل التعديلات</p></section>';
      $('#hist-search', el).value = state.search;
    }
    $('#total-stats', el).innerHTML =
      '<div><strong>' + active.length + '</strong><span>حجز فعّال</span></div>' +
      '<div><strong>' + tentative + '</strong><span>مبدئي بلا عربون</span></div>' +
      '<div><strong>' + depCount + '</strong><span>دفعة مسجلة</span></div>' +
      '<div><strong>' + cancelled + '</strong><span>ملغي</span></div>';
    const tv = $('#total-val', el);
    if (state.view === 'history') {
      if (animate) tv.dataset.value = 0;
      ui.countUp(tv, total);
    } else {
      tv.textContent = C.fmtNum(total);
      tv.dataset.value = total;
    }

    $('#net-val', el).textContent = C.fmtNum(C.maint.netTotal(total, state.maint));
    $('#maint-card', el).innerHTML = maintCardHtml();
    $('#maint-log-card', el).innerHTML = maintLogHtml();

    $('#months', el).innerHTML = keys.length
      ? '<ul class="bars">' + keys.map((k) =>
          '<li><span class="bar-label">' + C.fmtMonthKey(k) + '</span>' +
          '<span class="bar-track"><span class="bar-fill" style="--w:' + Math.max(4, Math.round((months[k] / max) * 100)) + '%"></span></span>' +
          '<span class="bar-val">' + C.money(months[k]) + '</span></li>').join('') + '</ul>'
      : '<p class="helper pad">لا توجد عرابين مسجلة بعد</p>';

    renderHistoryList();
    ui.hydrateIcons(el);
  }

  // ---------- الصيانة والتطوير ----------
  const rateText = () => Math.round(C.maint.RATE * 100) + '%';
  const thisMonthKey = () => C.monthKey(C.todayStr());

  function maintCardHtml() {
    const key = state.maintMonth;
    const head =
      '<div class="block-head maint-title"><h2 id="maint-title">' + icon('wrench') + 'صيانة وتطوير</h2>' +
      '<p class="helper">كل أخ يستطيع تسجيل الطلب</p></div>';
    if (!state.maintLoaded) return head + skeleton(2, 'row');
    if (state.maintError) {
      return head + '<p class="form-error">تعذر تحميل بيانات الصيانة. تأكد أن قواعد Firestore الجديدة نُشرت، ثم أعد فتح التطبيق.</p>';
    }
    const sm = C.maint.summary(state.bookings, state.maint, key);
    const isCurrent = key === thisMonthKey();
    const over = sm.remaining < 0;
    return head +
      '<div class="cal-head maint-nav">' +
        '<button type="button" class="icon-btn" data-action="maint-month" data-dir="-1" aria-label="الشهر السابق">' + icon('prev') + '</button>' +
        '<div class="cal-title"><h3 aria-live="polite">' + C.fmtMonthKey(key) + '</h3></div>' +
        '<button type="button" class="icon-btn" data-action="maint-month" data-dir="1" aria-label="الشهر التالي"' + (isCurrent ? ' disabled' : '') + '>' + icon('next') + '</button>' +
      '</div>' +
      (isCurrent ? '' : '<div class="cal-today-row"><button type="button" class="chip-btn" data-action="maint-month-now">' + icon('calendar') + 'العودة لهذا الشهر</button></div>') +
      '<dl class="maint-rows">' +
        '<div><dt>مجموع هذا الشهر</dt><dd>' + C.money(sm.base) + '</dd></div>' +
        '<div><dt>الحد المسموح ' + rateText() + '</dt><dd>' + C.money(sm.cap) + '</dd></div>' +
        '<div><dt>تم طلبه</dt><dd>' + C.money(sm.requested) + '</dd></div>' +
        '<div class="strong' + (over ? ' over' : '') + '"><dt>' + (over ? 'تجاوز الحد المسموح' : 'المتبقي المسموح') + '</dt><dd>' + (over ? '<span dir="ltr">-' + C.fmtNum(-sm.remaining) + '</span> ر.س' : C.money(sm.remaining)) + '</dd></div>' +
      '</dl>' +
      '<p class="helper">يحق لنواف أخذ ' + rateText() + ' من مجموع الشهر للصيانة والتطوير. اضغط الزر ليُسجَّل المبلغ ويُخصم من المجموع. يُقرَّب الحد للأسفل إلى ريال كامل.</p>' +
      (over ? '<p class="helper maint-over-note">تم أخذ ' + C.money(-sm.remaining) + ' فوق الحد المسموح لهذا الشهر. التطبيق لا يمنع الطلب، لكنه يوضح التجاوز.</p>' : '') +
      '<button type="button" class="btn btn-primary btn-block maint-btn" data-action="maint-open">' + icon('wrench') + 'طلب صيانة</button>';
  }

  function maintLogHtml() {
    const head = '<div class="block-head"><h2 id="maint-log-title">' + icon('wrench') + 'طلبات الصيانة</h2><p class="helper">الأحدث أولا، الإلغاء يضيف سجلا ولا يحذف</p></div>';
    if (!state.maintLoaded || state.maintError) return head + '<p class="helper pad">لا توجد بيانات لعرضها الآن</p>';
    if (!state.maint.length) return head + '<p class="helper pad">لا توجد طلبات صيانة بعد</p>';
    const reversed = C.maint.reversedIds(state.maint);
    const list = state.maint.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return head + '<ul class="maint-list">' + list.map((e) => {
      const rev = e.type === 'reversal';
      const done = !rev && reversed.has(e.id);
      return '<li class="maint-item ' + (rev ? 'reversal' : 'request') + (done ? ' is-reversed' : '') + '">' +
        '<span class="mi-ic" aria-hidden="true">' + icon(rev ? 'undo' : 'wrench') + '</span>' +
        '<div class="mi-main">' +
          '<p class="mi-head"><b>' + (rev ? 'أُلغي طلب صيانة' : 'طلب صيانة') + '</b><strong class="mi-amt">' + C.money(e.amount) + '</strong></p>' +
          '<p class="helper">' + C.fmtTime(e.createdAt) + '، شهر ' + C.fmtMonthKey(e.month) + '</p>' +
          (e.note ? '<p class="mi-note">' + esc(e.note) + '</p>' : '') +
          (done ? '<span class="tag cancelled">ملغي</span>' : '') +
          (!rev && !done ? '<div class="card-actions"><button type="button" class="btn btn-ghost btn-sm danger-text" data-action="maint-reverse" data-id="' + esc(e.id) + '">' + icon('ban') + 'إلغاء الطلب</button></div>' : '') +
        '</div></li>';
    }).join('') + '</ul>';
  }

  function openMaintForm() {
    const key = state.maintMonth;
    const sm = C.maint.summary(state.bookings, state.maint, key);
    const allowed = Math.max(0, sm.remaining);
    if (state.logUnsub) { state.logUnsub(); state.logUnsub = null; }
    state.sheet = { kind: 'maint' };
    const html =
      '<h2 id="sheet-title">طلب صيانة</h2>' +
      '<p class="helper">شهر ' + C.fmtMonthKey(key) + '، المتبقي المسموح ' + C.money(sm.remaining) + '</p>' +
      '<form id="maint-form" class="form" novalidate>' +
        '<div class="field"><label for="mf-amount">المبلغ</label>' +
          '<div class="money-input"><input id="mf-amount" name="amount" inputmode="numeric" dir="ltr" autocomplete="off" required value="' + allowed + '" aria-describedby="mf-amount-h mf-amount-e"><span class="suffix" aria-hidden="true">ر.س</span></div>' +
          '<p class="helper" id="mf-amount-h">ريال كامل. المسموح الآن ' + C.money(allowed) + '، وإن زدت عنه يُسجَّل التجاوز ولا يُمنع</p>' +
          '<p class="helper over-note" id="mf-over" aria-live="polite"></p><p class="field-error" id="mf-amount-e" role="alert"></p></div>' +
        '<div class="field"><label for="mf-note">ملاحظة <span class="opt">(اختياري)</span></label>' +
          '<input id="mf-note" name="note" type="text" maxlength="200" autocomplete="off" aria-describedby="mf-note-h">' +
          '<p class="helper" id="mf-note-h">مثلا: إصلاح الخيمة أو شراء إضاءة</p></div>' +
        '<p class="form-error" id="mf-error" role="alert"></p>' +
        '<button type="submit" class="btn btn-primary btn-block" id="mf-submit">' + icon('check') + 'متابعة</button>' +
        '<p class="helper center">ستظهر رسالة تأكيد قبل الحفظ</p>' +
      '</form>';
    const body = ui.openSheet(html, { kind: 'maint', focus: '#mf-amount', onClose: onSheetClosed });
    $('#maint-form', body).addEventListener('input', () => {
      const n = Math.floor(Number(C.toLatinDigits($('#mf-amount').value)));
      $('#mf-over').textContent = isFinite(n) && n > allowed ? 'تنبيه: يتجاوز الحد المسموح بمقدار ' + C.money(n - allowed) + '، وسيُحفظ كما كتبته' : '';
    });
    $('#maint-form', body).addEventListener('submit', submitMaint);
  }

  async function submitMaint(e) {
    e.preventDefault();
    const f = e.target;
    const key = state.maintMonth;
    $('#mf-error').textContent = '';
    $('#mf-amount-e').textContent = '';
    f.amount.removeAttribute('aria-invalid');
    const sm = C.maint.summary(state.bookings, state.maint, key);
    let v;
    try {
      v = C.maint.clean({ amount: f.amount.value, note: f.note.value, month: key });
    } catch (err) {
      $('#mf-amount-e').textContent = err.message;
      f.amount.setAttribute('aria-invalid', 'true');
      f.amount.focus();
      return;
    }
    const ok = await ui.confirmDialog({
      title: 'تأكيد طلب الصيانة',
      message: 'سيُسجَّل مبلغ ' + C.money(v.amount) + ' لشهر ' + C.fmtMonthKey(key) + ' ويُخصم من المجموع. ' +
        (sm.remaining - v.amount < 0
          ? 'هذا يتجاوز الحد المسموح بمقدار ' + C.money(v.amount - Math.max(0, sm.remaining)) + '، وسيظهر المتبقي بالسالب.'
          : 'المتبقي بعده ' + C.money(sm.remaining - v.amount) + '.'),
      ok: 'نعم، سجّل الطلب',
      cancel: 'رجوع',
      icon: 'wrench',
      primary: true
    });
    if (!ok) return;
    try {
      await withBusy($('#mf-submit'), 'جارٍ الحفظ…', () => state.store.requestMaintenance(v));
      ui.closeSheet();
      ui.toast('تم تسجيل طلب صيانة بمبلغ ' + C.money(v.amount));
    } catch (err) {
      const box = $('#mf-error');
      if (box) box.textContent = C.errorMessage(err);
      ui.toast(C.errorMessage(err), { type: 'error' });
    }
  }

  async function reverseMaint(id) {
    const e = state.maint.find((x) => x.id === id);
    if (!e) return;
    const ok = await ui.confirmDialog({
      title: 'إلغاء طلب الصيانة؟',
      message: 'سيُلغى طلب ' + C.money(e.amount) + ' ويرجع المبلغ إلى المتبقي المسموح. يبقى الطلب ظاهرا في السجل.',
      ok: 'نعم، ألغِ الطلب',
      cancel: 'تراجع',
      icon: 'ban'
    });
    if (!ok) return;
    try {
      await state.store.reverseMaintenance(id);
      ui.toast('أُلغي طلب الصيانة');
    } catch (err) {
      ui.toast(C.errorMessage(err), { type: 'error' });
    }
  }

  function shiftMaintMonth(dir) {
    const [y, m] = state.maintMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + dir, 1);
    const key = d.getFullYear() + '-' + C.pad(d.getMonth() + 1);
    if (key > thisMonthKey()) return;
    state.maintMonth = key;
    renderHistory(false);
  }

  function filterCounts() {
    const c = { all: state.bookings.length, upcoming: 0, finished: 0, cancelled: 0 };
    state.bookings.forEach((b) => {
      const s = C.timeStatus(b);
      c[s === 'today' ? 'upcoming' : s]++;
    });
    return c;
  }

  function renderHistoryList() {
    const box = $('#hist-list');
    if (!box) return;
    const counts = filterCounts();
    const F = [['all', 'الكل'], ['upcoming', 'قادم'], ['finished', 'منتهي'], ['cancelled', 'ملغي']];
    $('#hist-filter').innerHTML = F.map(([k, l]) =>
      '<button type="button" role="radio" aria-checked="' + (state.filter === k) + '" data-action="filter" data-filter="' + k + '">' + l + ' <span class="cnt">' + counts[k] + '</span></button>').join('');
    const q = state.search.trim();
    const list = state.bookings
      .filter((b) => {
        const s = C.timeStatus(b);
        const k = s === 'today' ? 'upcoming' : s;
        return (state.filter === 'all' || state.filter === k) && (!q || b.name.includes(q) || (b.phone || '').includes(q));
      })
      .sort((a, b) => (a.start > b.start ? -1 : a.start < b.start ? 1 : (b.createdAt || 0) - (a.createdAt || 0)));
    box.innerHTML = list.length
      ? list.map(histItem).join('')
      : state.bookings.length
        ? emptyState('لا توجد نتائج', 'جرّب اسما آخر أو اختر «الكل»')
        : emptyState('السجل فارغ', 'كل حجز تسجله سيظهر هنا');
    ui.hydrateIcons(box);
  }

  function histItem(b) {
    const st = statusInfo(b);
    const tt = TIME_TAG[C.timeStatus(b)];
    const tot = C.depTotal(b);
    return '<article class="hist-item ' + st.key + (b.cancelled ? ' is-cancelled' : '') + '">' +
      '<div class="hist-top"><h3 class="hist-name">' + esc(b.name) + '</h3>' +
      '<span class="tag ' + tt.cls + '">' + tt.label + '</span>' +
      (b.cancelled ? '' : '<span class="pill ' + st.key + '">' + icon(st.ic) + st.label + '</span>') + '</div>' +
      '<p class="muted hist-dates">' + icon('calendar') + C.fmtRange(b) + '، ' + nDaysLabel(b) + '</p>' +
      '<p class="helper">' + st.label + ': ' + st.help + '</p>' +
      agreeInfo(b) +
      depList(b, false) +
      '<div class="hist-foot">' +
        (b.cancelled && !tot
          ? '<span class="muted">لم يُستلم شيء، الحجز ملغي</span>'
          : '<span class="muted">' + (b.cancelled ? 'المستلم قبل الإلغاء' : 'المستلم من الحجز') + '</span><strong>' + C.money(tot) + '</strong>') +
      '</div>' +
      '<div class="card-actions">' +
        (b.cancelled
          ? '<button type="button" class="btn btn-ghost btn-sm" data-action="restore" data-id="' + b.id + '">' + icon('undo') + 'استرجاع</button>'
          : '<button type="button" class="btn btn-tonal btn-sm" data-action="edit-booking" data-id="' + b.id + '">' + icon('edit') + 'تعديل</button>' +
            '<button type="button" class="btn btn-ghost btn-sm danger-text" data-action="cancel-booking" data-id="' + b.id + '">' + icon('ban') + 'إلغاء الحجز</button>') +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="open-booking" data-id="' + b.id + '">' + icon('history') + 'التفاصيل</button>' +
      '</div></article>';
  }

  // ===== اللوحات =====
  function openDay(day) {
    const b = state.dayMap[day];
    if (b) return openBooking(b.id);
    const past = day < C.todayStr();
    const next = C.addDays(day, 1);
    const nextFree = !state.dayMap[next];
    state.sheet = { kind: 'day', day, sig: 'free' };
    const html = past
      ? '<div class="status-hero past">' + icon('clock') + '<div><strong>مضى</strong><span>هذا اليوم انتهى بدون حجز</span></div></div>' +
        '<h2 id="sheet-title">' + C.fmtFull(day) + '</h2>' +
        '<p class="helper">لا يمكن الحجز في يوم مضى</p>'
      : '<div class="status-hero free">' + icon('check') + '<div><strong>متاح</strong><span>يمكنك حجزه الآن</span></div></div>' +
        '<h2 id="sheet-title">' + C.fmtFull(day) + '</h2>' +
        '<p class="helper">' + (nextFree ? 'اليوم التالي متاح أيضا، يمكنك حجز يومين' : 'اليوم التالي محجوز، المتاح يوم واحد فقط') + '</p>' +
        '<button type="button" class="btn btn-primary btn-block" data-action="book-day" data-day="' + day + '">' + icon('plus') + 'احجز هذا اليوم</button>' +
        '<p class="helper center">تفتح صفحة الحجز بهذا التاريخ</p>';
    ui.openSheet(html, { kind: 'day', onClose: onSheetClosed });
  }

  function bookingDetails(b) {
    const st = statusInfo(b);
    const tt = TIME_TAG[C.timeStatus(b)];
    return '<div class="status-hero ' + st.key + '">' + icon(st.ic) + '<div><strong>' + st.label + '</strong><span>' + st.help + '</span></div>' +
      '<span class="tag ' + tt.cls + '">' + tt.label + '</span></div>' +
      '<h2 id="sheet-title" class="' + (b.cancelled ? 'strike' : '') + '">' + esc(b.name) + '</h2>' +
      '<dl class="facts">' +
        '<div><dt>' + icon('calendar') + 'التاريخ</dt><dd>' + C.fmtRange(b) + ' <span class="muted">(' + nDaysLabel(b) + ')</span></dd></div>' +
        '<div><dt>' + icon('phone') + 'الجوال</dt><dd>' + (b.phone ? '<a class="phone-link" dir="ltr" href="tel:' + esc(b.phone) + '">' + esc(b.phone) + '</a>' : '<span class="muted">لم يُسجّل رقم</span>') + '</dd></div>' +
      '</dl>' +
      '<div class="dep-box">' +
        '<div class="dep-sum"><span>المستلم من العميل</span><strong>' + C.money(C.depTotal(b)) + '</strong></div>' +
        '<p class="helper">' + (C.isConfirmed(b) ? 'المبالغ التي حوّلها العميل لهذا الحجز' : 'لم يُسجّل عربون، سجّله عند وصول التحويل') + '</p>' +
        agreeInfo(b) +
        depList(b, true) +
        (b.cancelled ? '' : '<button type="button" class="btn btn-tonal btn-block" data-action="add-dep" data-id="' + b.id + '">' + icon('plus') + 'إضافة عربون</button>') +
        (!b.cancelled && C.isConfirmed(b) ? '<button type="button" class="btn btn-tonal btn-block" data-action="add-balance" data-id="' + b.id + '">' + icon('coins') + 'تسجيل دفعة المتبقي</button>' : '') +
      '</div>' +
      (!b.cancelled && b.end >= C.todayStr()
        ? '<button type="button" class="btn btn-outline btn-block cal-btn" data-action="add-cal" data-id="' + b.id + '">' + icon('calendar') + 'إضافة للتقويم مع تذكير</button><p class="helper center">ينبهك الجوال قبل الحجز، وتختار أنت الوقت</p>'
        : '') +
      (b.cancelled
        ? '<div class="act-grid one"><div><button type="button" class="btn btn-outline btn-block" data-action="restore" data-id="' + b.id + '">' + icon('undo') + 'استرجاع الحجز</button><p class="helper">يعود الحجز إن كان اليوم ما زال متاحا</p></div></div>'
        : '<div class="act-grid">' +
            '<div><button type="button" class="btn btn-outline btn-block" data-action="edit-booking" data-id="' + b.id + '">' + icon('edit') + 'تعديل</button><p class="helper">الاسم أو الجوال أو التاريخ</p></div>' +
            '<div><button type="button" class="btn btn-danger-soft btn-block" data-action="cancel-booking" data-id="' + b.id + '">' + icon('ban') + 'إلغاء الحجز</button><p class="helper">يتحرر اليوم ويبقى في السجل</p></div>' +
          '</div>') +
      '<section class="log" aria-labelledby="log-title">' +
        '<h3 id="log-title">' + icon('history') + 'سجل التعديلات</h3>' +
        '<p class="helper">كل تعديل يُحفظ هنا ولا يمكن حذفه</p>' +
        '<ol class="timeline" id="log-list">' + (state.logs ? logItems(state.logs) : skeleton(2, 'row')) + '</ol>' +
      '</section>';
  }

  function logItems(logs) {
    if (!logs.length) return '<li class="helper">لا توجد تعديلات بعد</li>';
    return logs.map((l) =>
      '<li class="tl ' + esc(l.action) + '"><span class="tl-dot" aria-hidden="true"></span>' +
      '<div><p class="tl-head"><b>' + esc(C.ACTION_LABELS[l.action] || l.action) + '</b><time>' + C.fmtTime(l.at) + '</time></p>' +
      '<p class="tl-text">' + esc(l.summary) + '</p></div></li>').join('');
  }

  function openBooking(id) {
    const b = state.byId[id];
    if (!b) return;
    const same = state.sheet && state.sheet.kind === 'booking' && state.sheet.id === id;
    if (!same) {
      if (state.logUnsub) state.logUnsub();
      state.logs = null;
      state.logUnsub = state.store.watchLog(id, (logs) => {
        state.logs = logs;
        const ol = $('#log-list');
        if (ol && state.sheet && state.sheet.id === id) ol.innerHTML = logItems(logs);
      }, (err) => console.warn(err));
    }
    state.sheet = { kind: 'booking', id, sig: JSON.stringify(b) };
    ui.openSheet(bookingDetails(b), { kind: 'booking', onClose: onSheetClosed });
  }

  function onSheetClosed() {
    if (state.logUnsub) { state.logUnsub(); state.logUnsub = null; }
    state.logs = null;
    state.sheet = null;
  }

  // تحديث اللوحة المفتوحة عند وصول تغيير من الجهاز الآخر
  function refreshSheet() {
    const s = state.sheet;
    if (!s || !$('#sheet').open) return;
    if (s.kind === 'booking') {
      const b = state.byId[s.id];
      if (!b) return;
      const sig = JSON.stringify(b);
      if (sig === s.sig) return;
      s.sig = sig;
      const body = $('#sheet-body');
      const top = body.scrollTop;
      body.innerHTML = bookingDetails(b);
      ui.hydrateIcons(body);
      body.scrollTop = top;
    } else if (s.kind === 'day' && state.dayMap[s.day]) {
      openBooking(state.dayMap[s.day].id);
    } else if (s.kind === 'form') {
      updateAvailability();
    }
  }

  // ---------- نموذج الحجز ----------
  function openBookingForm(opts) {
    const b = opts.id ? state.byId[opts.id] : null;
    if (state.logUnsub) { state.logUnsub(); state.logUnsub = null; }
    state.sheet = { kind: 'form', id: b ? b.id : null };
    const start = b ? b.start : opts.day || C.todayStr();
    let n = b ? b.days.length : 1;
    if (!b && opts.day && !state.dayMap[C.addDays(start, 1)]) n = 1;
    const html =
      '<h2 id="sheet-title">' + (b ? 'تعديل الحجز' : 'حجز جديد') + '</h2>' +
      '<p class="helper">' + (b ? 'غيّر ما تريد، نتأكد أن الأيام الجديدة متاحة' : 'اكتب الاسم واختر التاريخ، نتأكد أن اليوم متاح') + '</p>' +
      '<form id="bk-form" class="form" novalidate>' +
        '<div class="field"><label for="bf-name">اسم العميل <span class="req" aria-hidden="true">*</span></label>' +
        '<input id="bf-name" name="name" required maxlength="60" autocomplete="off" value="' + esc(b ? b.name : '') + '" aria-describedby="bf-name-h bf-name-e">' +
        '<p class="helper" id="bf-name-h">يظهر في التقويم والسجل</p><p class="field-error" id="bf-name-e" role="alert"></p></div>' +
        '<div class="field"><label for="bf-phone">رقم الجوال <span class="opt">(اختياري)</span></label>' +
        '<input id="bf-phone" name="phone" type="tel" inputmode="tel" dir="ltr" autocomplete="off" value="' + esc(b ? b.phone : '') + '" aria-describedby="bf-phone-h">' +
        '<p class="helper" id="bf-phone-h">للتواصل مع العميل عند الحاجة</p></div>' +
        '<div class="field"><label for="bf-total">المبلغ الإجمالي المتفق عليه <span class="opt">(اختياري)</span></label>' +
          '<div class="money-input"><input id="bf-total" name="agreedTotal" inputmode="decimal" dir="ltr" autocomplete="off" value="' + (b && b.agreedTotal != null ? b.agreedTotal : '') + '" aria-describedby="bf-total-h"><span class="suffix" aria-hidden="true">ر.س</span></div>' +
          '<p class="helper" id="bf-total-h">اتفاق فقط للوضوح، لا يدخل في المجموع</p></div>' +
        '<div class="field"><label for="bf-adep">العربون المتفق عليه <span class="opt">(اختياري)</span></label>' +
          '<div class="money-input"><input id="bf-adep" name="agreedDeposit" inputmode="decimal" dir="ltr" autocomplete="off" value="' + (b && b.agreedDeposit != null ? b.agreedDeposit : '') + '" aria-describedby="bf-adep-h"><span class="suffix" aria-hidden="true">ر.س</span></div>' +
          '<p class="helper" id="bf-adep-h">لا يتأكد الحجز إلا عندما تسجّل أنت استلام العربون</p></div>' +
        '<fieldset class="field"><legend>المدة</legend>' +
          '<div class="seg" role="radiogroup">' +
            '<input type="radio" id="bf-d1" name="nDays" value="1"' + (n === 1 ? ' checked' : '') + '><label for="bf-d1">يوم واحد</label>' +
            '<input type="radio" id="bf-d2" name="nDays" value="2"' + (n === 2 ? ' checked' : '') + '><label for="bf-d2">يومان</label>' +
          '</div><p class="helper">يومان يعني يومين متتاليين</p></fieldset>' +
        '<div class="field"><label for="bf-start">تاريخ البداية</label>' +
          '<div class="date-row">' +
            '<button type="button" class="icon-btn" data-action="shift-date" data-dir="-1" aria-label="اليوم السابق">' + icon('prev') + '</button>' +
            '<input id="bf-start" name="start" type="date" required value="' + start + '" aria-describedby="bf-start-h avail">' +
            '<button type="button" class="icon-btn" data-action="shift-date" data-dir="1" aria-label="اليوم التالي">' + icon('next') + '</button>' +
          '</div><p class="helper" id="bf-start-h">أول يوم في الحجز، النهاية تُحسب تلقائيا</p></div>' +
        '<div id="avail" class="avail" aria-live="polite"></div>' +
        '<p class="form-error" id="bf-error" role="alert"></p>' +
        '<button type="submit" class="btn btn-primary btn-block" id="bf-submit">' + icon('check') + (b ? 'حفظ التعديل' : 'حفظ الحجز') + '</button>' +
        '<p class="helper center">' + (b ? 'يُسجّل التعديل في سجل الحجز' : 'يُحفظ الحجز مبدئيا حتى يصل العربون') + '</p>' +
      '</form>';
    const body = ui.openSheet(html, { kind: 'form', focus: '#bf-name', onClose: onSheetClosed });
    const form = $('#bk-form', body);
    form.addEventListener('input', updateAvailability);
    form.addEventListener('change', updateAvailability);
    form.addEventListener('submit', submitBooking);
    updateAvailability();
  }

  function readForm() {
    const f = $('#bk-form');
    return {
      name: f.name.value,
      phone: f.phone.value,
      agreedTotal: f.agreedTotal.value,
      agreedDeposit: f.agreedDeposit.value,
      start: f.start.value,
      nDays: f.querySelector('input[name=nDays]:checked').value
    };
  }

  function findNextFree(from, n, selfId) {
    let d = from < C.todayStr() ? C.todayStr() : from;
    for (let i = 0; i < 366; i++) {
      const days = C.daysFor(d, n);
      if (days.every((x) => !state.dayMap[x] || state.dayMap[x].id === selfId)) return d;
      d = C.addDays(d, 1);
    }
    return null;
  }

  function updateAvailability() {
    const f = $('#bk-form');
    if (!f) return;
    const v = readForm();
    const selfId = state.sheet && state.sheet.id;
    const box = $('#avail');
    const btn = $('#bf-submit');
    if (!C.isValidYmd(v.start)) {
      box.innerHTML = '<p class="avail-row warn">' + icon('info') + 'اختر تاريخ البداية</p>';
      btn.disabled = true;
      return;
    }
    const days = C.daysFor(v.start, Number(v.nDays));
    let conflict = false;
    const rows = days.map((d) => {
      const h = state.dayMap[d];
      if (h && h.id !== selfId) {
        conflict = true;
        return '<li class="avail-row bad">' + icon('alert') + '<span>' + C.fmtFull(d) + ': <b>محجوز باسم ' + esc(h.name) + '</b></span></li>';
      }
      return '<li class="avail-row ok">' + icon('check') + '<span>' + C.fmtFull(d) + ': <b>متاح</b></span></li>';
    }).join('');
    let extra = '';
    if (days.length === 2) extra += '<p class="avail-note">ينتهي الحجز ' + C.fmtFull(days[1]) + '</p>';
    if (v.start < C.todayStr()) extra += '<p class="avail-row warn">' + icon('info') + 'تنبيه: هذا التاريخ مضى</p>';
    if (conflict) {
      const alt = findNextFree(v.start, days.length, selfId);
      if (alt) extra += '<button type="button" class="chip-btn suggest" data-action="pick-date" data-day="' + alt + '">' + icon('sparkle') + 'أقرب تاريخ متاح: ' + C.fmtDaysBrief(C.daysFor(alt, days.length)) + '</button>';
    }
    box.className = 'avail ' + (conflict ? 'has-bad' : 'all-ok');
    box.innerHTML = '<ul>' + rows + '</ul>' + extra;
    ui.hydrateIcons(box);
    btn.disabled = conflict;
    btn.setAttribute('aria-describedby', 'avail');
  }

  // ---------- التقويم: متى أذكرك ----------
  function openCalSheet(id) {
    const b = state.byId[id];
    if (!b || b.cancelled) return;
    if (state.logUnsub) { state.logUnsub(); state.logUnsub = null; }
    state.sheet = { kind: 'cal', id };
    const pr = C.cal.loadPrefs();
    const prev = C.addDays(b.start, -1);
    const opts = (arr, sel) => arr.map((h) => '<option value="' + h + '"' + (h === sel ? ' selected' : '') + '>' + C.cal.fmtHour(h) + '</option>').join('') +
      '<option value="none"' + (sel == null ? ' selected' : '') + '>بدون تذكير</option>';
    const html =
      '<h2 id="sheet-title">إضافة للتقويم</h2>' +
      '<p class="helper">يصلك تنبيه من جوالك قبل الحجز، اختر الوقت المناسب لك</p>' +
      '<div class="for-booking"><span class="avatar ' + statusInfo(b).key + '" aria-hidden="true">' + esc(initial(b.name)) + '</span><div><b>' + esc(b.name) + '</b><span class="muted">' + C.fmtRange(b) + '</span></div></div>' +
      '<p class="cal-note"><b>مساءً</b> يعني مساء اليوم الذي قبل الحجز (' + C.fmtDay(prev) + ').<br><b>صباحا</b> يعني صباح يوم الحجز (' + C.fmtDay(b.start) + ').</p>' +
      '<form id="cal-form" class="form" novalidate>' +
        '<div class="field"><label for="cal-eve">متى أذكرك مساءً؟ (مساء ' + C.fmtDay(prev) + ')</label><select id="cal-eve">' + opts(C.cal.EVENING, pr.eve) + '</select></div>' +
        '<div class="field"><label for="cal-mor">متى أذكرك صباحا؟ (صباح ' + C.fmtDay(b.start) + ')</label><select id="cal-mor">' + opts(C.cal.MORNING, pr.mor) + '</select></div>' +
        '<button type="submit" class="btn btn-primary btn-block" id="cal-submit">' + icon('calendar') + 'إضافة للتقويم</button>' +
        '<p class="helper center">ستظهر نافذة التقويم، اضغط «إضافة» فيها. يمكنك تغيير الوقت لاحقا من تطبيق التقويم.</p>' +
      '</form>';
    const body = ui.openSheet(html, { kind: 'cal', focus: '#cal-eve', onClose: onSheetClosed });
    $('#cal-form', body).addEventListener('submit', (e) => {
      e.preventDefault();
      const v = (sel) => (sel.value === 'none' ? null : Number(sel.value));
      const o = { eve: v($('#cal-eve')), mor: v($('#cal-mor')) };
      C.cal.savePrefs(o);
      ui.download('camp-booking-' + b.start + '.ics', C.cal.buildIcs(b, o), 'text/calendar;charset=utf-8');
      ui.closeSheet();
      ui.toast('تم تجهيز الموعد، اضغط «إضافة» في نافذة التقويم', { type: 'info' });
    });
  }

  async function withBusy(btn, label, fn) {
    const old = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add('busy');
    btn.innerHTML = '<span class="spinner" aria-hidden="true"></span>' + label;
    try {
      return await fn();
    } finally {
      btn.classList.remove('busy');
      btn.innerHTML = old;
      btn.disabled = false;
    }
  }

  async function submitBooking(e) {
    e.preventDefault();
    const f = e.target;
    const v = readForm();
    $('#bf-error').textContent = '';
    $('#bf-name-e').textContent = '';
    f.name.removeAttribute('aria-invalid');
    if (!v.name.trim()) {
      $('#bf-name-e').textContent = 'اكتب اسم العميل';
      f.name.setAttribute('aria-invalid', 'true');
      f.name.focus();
      return;
    }
    const id = state.sheet && state.sheet.id;
    try {
      const rid = await withBusy($('#bf-submit'), 'جارٍ الحفظ…', () => (id ? state.store.updateBooking(id, v) : state.store.createBooking(v)));
      const days = C.daysFor(v.start, Number(v.nDays));
      ui.closeSheet();
      ui.toast(id ? 'تم حفظ التعديل' : 'تم حجز ' + C.fmtDaysBrief(days) + ' باسم ' + v.name.trim() + '، الحالة مبدئي', {
        action: { label: id ? 'تحديث التقويم' : 'إضافة للتقويم', icon: 'calendar', fn: () => openCalSheet(rid) },
        duration: 9000
      });
      const d = C.parse(v.start);
      state.month = new Date(d.getFullYear(), d.getMonth(), 1);
      state.selected = v.start;
      if (state.view === 'calendar') renderCalendar();
    } catch (err) {
      const msg = C.errorMessage(err);
      const box = $('#bf-error');
      if (box) box.textContent = msg;
      ui.toast(msg, { type: 'error' });
      updateAvailability();
    }
  }

  // ---------- نموذج العربون ----------
  function openDepositForm(id, depId, kindArg) {
    const b = state.byId[id];
    if (!b) return;
    const dep = depId ? (b.deposits || []).find((d) => d.id === depId) : null;
    if (state.logUnsub) { state.logUnsub(); state.logUnsub = null; }
    state.sheet = { kind: 'deposit', id, depId };
    const first = !dep && !C.isConfirmed(b);
    const kind = dep ? (dep.kind === 'balance' ? 'balance' : 'deposit') : (kindArg === 'balance' ? 'balance' : 'deposit');
    const isBal = kind === 'balance';
    const rem = C.remaining(b);
    // المتفق عليه: يُعبّأ مسبقا ويُنبَّه فقط إن اختلف المبلغ، ولا يمنع أي إدخال
    const expected = isBal ? (rem != null && rem > 0 ? rem : null) : (first ? C.nz(b.agreedDeposit) : null);
    const pre = dep ? dep.amount : (expected != null ? expected : '');
    const html =
      '<h2 id="sheet-title">' + (dep ? (isBal ? 'تعديل دفعة المتبقي' : 'تعديل العربون') : isBal ? 'تسجيل دفعة المتبقي' : 'إضافة عربون') + '</h2>' +
      '<p class="helper">' + (isBal ? 'سجّل ما دفعه العميل من المتبقي وتاريخ التحويل' : 'سجّل المبلغ الذي حوّله العميل وتاريخ التحويل') + '</p>' +
      '<div class="for-booking"><span class="avatar ' + statusInfo(b).key + '" aria-hidden="true">' + esc(initial(b.name)) + '</span><div><b>' + esc(b.name) + '</b><span class="muted">' + C.fmtRange(b) + '</span></div></div>' +
      '<form id="dep-form" class="form" novalidate>' +
        '<div class="field"><label for="df-amount">المبلغ</label>' +
          '<div class="money-input"><input id="df-amount" name="amount" inputmode="decimal" dir="ltr" autocomplete="off" required value="' + pre + '" aria-describedby="df-amount-h df-amount-e"><span class="suffix" aria-hidden="true">ر.س</span></div>' +
          '<div class="quick" aria-label="مبالغ سريعة">' + [100, 200, 300, 500, 1000].map((a) => '<button type="button" class="chip-btn" data-action="quick-amount" data-amount="' + a + '">' + C.fmtNum(a) + '</button>').join('') + '</div>' +
          '<p class="helper" id="df-amount-h">' + (expected != null ? (isBal ? 'المتبقي على العميل ' : 'العربون المتفق عليه ') + C.money(expected) + '، يمكنك تغيير المبلغ' : 'بالريال، اكتب المبلغ المحوّل فقط') + '</p>' +
          '<p class="helper warn-note" id="df-diff" aria-live="polite"></p><p class="field-error" id="df-amount-e" role="alert"></p></div>' +
        '<div class="field"><label for="df-date">تاريخ التحويل</label>' +
          '<input id="df-date" name="date" type="date" required value="' + (dep ? dep.date : C.todayStr()) + '" aria-describedby="df-date-h">' +
          '<p class="helper" id="df-date-h">اليوم الذي وصل فيه التحويل</p></div>' +
        '<p class="form-error" id="df-error" role="alert"></p>' +
        '<button type="submit" class="btn btn-primary btn-block" id="df-submit">' + icon('check') + (isBal ? 'حفظ الدفعة' : 'حفظ العربون') + '</button>' +
        '<p class="helper center">' + (first ? 'بعد الحفظ يصبح الحجز مؤكدا' : 'يُسجّل في سجل تعديلات الحجز') + '</p>' +
        (dep ? '<button type="button" class="btn btn-ghost btn-block danger-text" data-action="del-dep" data-id="' + id + '" data-dep="' + dep.id + '">' + icon('trash') + 'حذف هذا العربون</button>' : '') +
      '</form>';
    const body = ui.openSheet(html, { kind: 'deposit', focus: '#df-amount', onClose: onSheetClosed });
    const diff = () => {
      const f = $('#dep-form');
      const n = Number(C.toLatinDigits(f.amount.value));
      $('#df-diff').textContent = expected != null && f.amount.value !== '' && isFinite(n) && n !== expected
        ? 'تنبيه: المبلغ يختلف عن المتفق عليه (' + C.money(expected) + ')، وسيُحفظ كما كتبته' : '';
    };
    $('#dep-form', body).addEventListener('input', diff);
    $('#dep-form', body).addEventListener('click', () => setTimeout(diff, 0));
    diff();
    $('#dep-form', body).addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const input = { amount: f.amount.value, date: f.date.value, kind };
      $('#df-error').textContent = '';
      $('#df-amount-e').textContent = '';
      f.amount.removeAttribute('aria-invalid');
      try { C.cleanDeposit(input, { allowZero: !!dep }); } catch (err) {
        $('#df-amount-e').textContent = err.message;
        f.amount.setAttribute('aria-invalid', 'true');
        f.amount.focus();
        return;
      }
      try {
        await withBusy($('#df-submit'), 'جارٍ الحفظ…', () => (dep ? state.store.updateDeposit(id, dep.id, input) : state.store.addDeposit(id, input)));
        ui.closeSheet();
        const amt = C.cleanDeposit(input, { allowZero: !!dep }).amount;
        ui.toast(dep ? 'تم تعديل المبلغ' : 'تم تسجيل ' + (isBal ? 'دفعة المتبقي ' : 'عربون ') + C.money(amt) + (first ? '، الحجز الآن مؤكد' : ''));
      } catch (err) {
        $('#df-error').textContent = C.errorMessage(err);
        ui.toast(C.errorMessage(err), { type: 'error' });
      }
    });
  }

  // ===== إجراءات =====
  async function cancelBooking(id) {
    const b = state.byId[id];
    if (!b) return;
    const ok = await ui.confirmDialog({
      title: 'إلغاء حجز ' + b.name + '؟',
      message: 'يتحرر ' + C.fmtDaysBrief(b.days) + ' للحجز، ويبقى الحجز في السجل مشطوبا.' +
        (C.depTotal(b) > 0 ? ' العربون غير مسترد، فيبقى ما استلمته (' + C.money(C.depTotal(b)) + ') محسوبا في المجموع.' : ''),
      ok: 'نعم، ألغِ الحجز',
      cancel: 'تراجع',
      icon: 'ban'
    });
    if (!ok) return;
    try {
      await state.store.cancelBooking(id);
      ui.closeSheet();
      ui.toast('تم إلغاء حجز ' + b.name + ' وتحرر اليوم', {
        action: { label: 'تراجع', fn: () => restore(id) }
      });
    } catch (err) {
      ui.toast(C.errorMessage(err), { type: 'error' });
    }
  }

  async function restore(id) {
    try {
      await state.store.restoreBooking(id);
      ui.toast('تم استرجاع الحجز');
    } catch (err) {
      ui.toast(C.errorMessage(err), { type: 'error' });
    }
  }

  async function deleteDeposit(id, depId) {
    const b = state.byId[id];
    const d = b && (b.deposits || []).find((x) => x.id === depId);
    if (!d) return;
    const last = b.deposits.length === 1;
    const ok = await ui.confirmDialog({
      title: 'حذف عربون ' + C.money(d.amount) + '؟',
      message: 'استخدمه فقط إن سُجّل بالخطأ، ويمكنك بدلا من ذلك تعديل المبلغ.' + (last ? ' سيعود الحجز مبدئيا.' : '') + ' يبقى الحذف ظاهرا في سجل التعديلات.',
      ok: 'نعم، احذف',
      icon: 'trash'
    });
    if (!ok) return;
    try {
      await state.store.deleteDeposit(id, depId);
      if (state.sheet && state.sheet.kind === 'deposit') ui.closeSheet();
      ui.toast('تم حذف العربون' + (last ? '، الحجز الآن مبدئي' : ''));
    } catch (err) {
      ui.toast(C.errorMessage(err), { type: 'error' });
    }
  }

  // ===== التصدير =====
  const maintSorted = () => state.maint.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  async function exportData(kind) {
    const list = state.bookings.slice().sort((a, b) => (a.start < b.start ? -1 : 1));
    const stamp = C.todayStr();
    if (kind === 'json') {
      let logs = {};
      try { logs = await state.store.getAllLogs(list.map((b) => b.id)); } catch (e) { console.warn(e); }
      const data = {
        app: 'camp-bookings',
        exportedAt: new Date().toISOString(),
        totalDeposits: list.reduce((s, b) => s + C.depTotal(b), 0),
        maintenanceRate: C.maint.RATE,
        totalAfterMaintenance: C.maint.netTotal(list.reduce((s, b) => s + C.depTotal(b), 0), state.maint),
        maintenance: maintSorted().map((e) => ({ id: e.id, type: e.type, amount: e.amount, month: e.month, note: e.note, refId: e.refId, createdAt: e.createdAtLocal || (e.createdAt ? new Date(e.createdAt).toISOString() : null) })),
        bookings: list.map((b) => Object.assign({}, b, {
          status: b.cancelled ? 'cancelled' : C.isConfirmed(b) ? 'confirmed' : 'tentative',
          depositsTotal: C.depTotal(b),
          remaining: b.cancelled ? null : C.remaining(b),
          log: (logs[b.id] || []).map((l) => ({ at: l.at ? new Date(l.at).toISOString() : null, action: l.action, summary: l.summary, before: l.before, after: l.after }))
        }))
      };
      ui.download('camp-backup-' + stamp + '.json', JSON.stringify(data, null, 2), 'application/json');
    } else {
      const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const head = ['رقم الحجز', 'اسم العميل', 'الجوال', 'من', 'إلى', 'عدد الأيام', 'الحالة', 'مبلغ العربون', 'تاريخ التحويل', 'مجموع عربون الحجز', 'الإجمالي المتفق عليه', 'العربون المتفق عليه', 'المتبقي', 'نوع الدفعة'];
      const rows = [head];
      list.forEach((b) => {
        const st = statusInfo(b).label;
        const deps = b.deposits && b.deposits.length ? b.deposits : [null];
        deps.forEach((d) => rows.push([b.id, b.name, b.phone, b.start, b.end, b.days.length, st, d ? d.amount : '', d ? d.date : '', C.depTotal(b),
          C.nz(b.agreedTotal) == null ? '' : C.nz(b.agreedTotal), C.nz(b.agreedDeposit) == null ? '' : C.nz(b.agreedDeposit),
          b.cancelled || C.remaining(b) == null ? '' : C.remaining(b), d ? (d.kind === 'balance' ? 'دفعة المتبقي' : 'عربون') : '']));
      });
      const me = maintSorted();
      if (me.length) {
        rows.push(['']);
        rows.push(['نوع السجل', 'رقم السجل', 'الشهر', 'مبلغ الصيانة', 'ملاحظة', 'التاريخ', 'يخص الطلب']);
        me.forEach((e) => rows.push([e.type === 'reversal' ? 'إلغاء طلب صيانة' : 'طلب صيانة', e.id, e.month, e.amount, e.note, e.createdAtLocal || (e.createdAt ? new Date(e.createdAt).toISOString() : ''), e.refId || '']));
      }
      const csv = '\uFEFF' + rows.map((r) => r.map(q).join(',')).join('\r\n');
      ui.download('camp-bookings-' + stamp + '.csv', csv, 'text/csv;charset=utf-8');
    }
    ui.toast('تم تنزيل الملف، احفظه في مكان آمن');
  }

  // ===== الأحداث =====
  function bindGlobal() {
    window.addEventListener('hashchange', () => routeFromHash(false));
    window.addEventListener('online', () => { updateOnline(); ui.toast('عاد الاتصال، البيانات تتزامن'); });
    window.addEventListener('offline', () => { updateOnline(); ui.toast('لا يوجد اتصال، يمكنك التصفح فقط', { type: 'info' }); });
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.installPrompt = e;
      if (state.loaded && state.view === 'calendar') renderCalendar();
    });

    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pass = $('#login-pass');
      const err = $('#login-error');
      err.textContent = '';
      pass.removeAttribute('aria-invalid');
      const btn = e.target.querySelector('[type=submit]');
      try {
        await withBusy(btn, 'جارٍ الدخول…', () => state.store.signIn(pass.value));
        pass.value = '';
      } catch (ex) {
        err.textContent = C.errorMessage(ex);
        pass.setAttribute('aria-invalid', 'true');
        pass.focus();
      }
    });

    document.addEventListener('click', onClick);
    document.addEventListener('input', (e) => {
      if (e.target.id === 'hist-search') {
        state.search = e.target.value;
        renderHistoryList();
      }
    });
    // السحب لتغيير الشهر
    let sx = null;
    let sy = 0;
    document.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#cal-grid')) { sx = e.clientX; sy = e.clientY; } else sx = null;
    });
    document.addEventListener('pointerup', (e) => {
      if (sx == null) return;
      const dx = e.clientX - sx;
      const dy = Math.abs(e.clientY - sy);
      sx = null;
      if (Math.abs(dx) > 60 && dy < 40) {
        state.swiped = true;
        shiftMonth(dx > 0 ? 1 : -1);
        setTimeout(() => { state.swiped = false; }, 50);
      }
    });
  }

  function shiftMonth(dir) {
    state.month = new Date(state.month.getFullYear(), state.month.getMonth() + dir, 1);
    renderCalendar();
    const g = $('#cal-grid');
    if (g && !ui.reduceMotion()) g.classList.add(dir > 0 ? 'slide-next' : 'slide-prev');
  }

  async function onClick(e) {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const a = t.dataset.action;
    const id = t.dataset.id;
    switch (a) {
      case 'day': {
        if (state.swiped || !state.loaded) return;
        const prev = document.querySelector('.day.selected');
        if (prev) { prev.classList.remove('selected'); prev.removeAttribute('aria-pressed'); }
        t.classList.add('selected', 'pop');
        t.setAttribute('aria-pressed', 'true');
        ui.ripple(t, e);
        setTimeout(() => t.classList.remove('pop'), 400);
        state.selected = t.dataset.day;
        setTimeout(() => openDay(t.dataset.day), ui.reduceMotion() ? 0 : 140);
        break;
      }
      case 'month': shiftMonth(Number(t.dataset.dir)); break;
      case 'month-today': state.month = new Date(now.getFullYear(), now.getMonth(), 1); renderCalendar(); break;
      case 'new-booking': ui.ripple(t, e); openBookingForm({}); break;
      case 'book-day': openBookingForm({ day: t.dataset.day }); break;
      case 'open-booking': openBooking(id); break;
      case 'edit-booking': openBookingForm({ id }); break;
      case 'cancel-booking': cancelBooking(id); break;
      case 'restore': restore(id); break;
      case 'add-cal': openCalSheet(id); break;
      case 'add-dep': openDepositForm(id); break;
      case 'add-balance': openDepositForm(id, null, 'balance'); break;
      case 'edit-dep': openDepositForm(id, t.dataset.dep); break;
      case 'del-dep': deleteDeposit(id, t.dataset.dep); break;
      case 'quick-amount': { const i = $('#df-amount'); i.value = t.dataset.amount; i.focus(); break; }
      case 'shift-date': {
        const i = $('#bf-start');
        if (C.isValidYmd(i.value)) i.value = C.addDays(i.value, Number(t.dataset.dir));
        updateAvailability();
        break;
      }
      case 'pick-date': $('#bf-start').value = t.dataset.day; updateAvailability(); $('#bf-start').focus(); break;
      case 'maint-open': openMaintForm(); break;
      case 'maint-reverse': reverseMaint(id); break;
      case 'maint-month': shiftMaintMonth(Number(t.dataset.dir)); break;
      case 'maint-month-now': state.maintMonth = thisMonthKey(); renderHistory(false); break;
      case 'close-sheet': ui.closeSheet(); break;
      case 'filter': state.filter = t.dataset.filter; renderHistoryList(); $('#hist-filter [aria-checked=true]').focus(); break;
      case 'export-json': exportData('json'); break;
      case 'export-csv': exportData('csv'); break;
      case 'toggle-pass': {
        const p = $('#login-pass');
        const show = p.type === 'password';
        p.type = show ? 'text' : 'password';
        t.setAttribute('aria-pressed', String(show));
        t.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
        t.innerHTML = icon(show ? 'eyeOff' : 'eye');
        break;
      }
      case 'logout': {
        const ok = await ui.confirmDialog({ title: 'تسجيل الخروج؟', message: 'ستحتاج كلمة المرور للدخول مرة أخرى على هذا الجهاز.', ok: 'خروج', icon: 'logout' });
        if (ok) { ui.closeSheet(); await state.store.signOut(); }
        break;
      }
      case 'seed': {
        const n = await state.store.seedDemo();
        ui.toast(n ? 'تمت إضافة ' + n + ' حجوزات تجريبية' : 'الأيام التجريبية محجوزة مسبقا', { type: n ? 'ok' : 'info' });
        break;
      }
      case 'install': {
        const p = state.installPrompt;
        if (!p) break;
        p.prompt();
        try { await p.userChoice; } catch (err) {}
        state.installPrompt = null;
        renderCalendar();
        break;
      }
      case 'dismiss-install': {
        try { localStorage.setItem('camp.installHint', '1'); } catch (err) {}
        const box = t.closest('.install');
        if (box) box.remove();
        ui.toast('تم إخفاء النصيحة', { type: 'info' });
        break;
      }
    }
  }

  function updateOnline() {
    const off = navigator.onLine === false;
    $('#offline-pill').hidden = !off;
    document.body.classList.toggle('is-offline', off);
  }

  function registerSW() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }

  // الأيقونات في الصفحة الثابتة
  document.querySelectorAll('.pass-toggle').forEach((b) => { b.innerHTML = icon('eye'); });
  document.querySelectorAll('[data-action=logout]').forEach((b) => { b.innerHTML = icon('logout'); });
  document.querySelectorAll('.sheet-close').forEach((b) => { b.innerHTML = icon('close'); });

  boot();
})();
