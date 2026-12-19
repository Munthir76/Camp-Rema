/* أدوات مشتركة: التواريخ، التنسيق، الأخطاء، وبناء سجل التعديلات */
(function () {
  'use strict';
  const C = (window.Camp = window.Camp || {});

  // أسماء الأشهر والأيام مكتوبة يدويا (ميلادي فقط) لتجنب ظهور التقويم الهجري
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const WEEKDAYS_SHORT = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  function parse(s) {
    const [y, m, d] = String(s).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const addDays = (s, n) => {
    const d = parse(s);
    d.setDate(d.getDate() + n);
    return ymd(d);
  };
  const todayStr = () => ymd(new Date());
  const daysFor = (start, n) => Array.from({ length: n }, (_, i) => addDays(start, i));
  const isValidYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(parse(s)) === s;

  function fmtDay(s) {
    const d = parse(s);
    return d.getDate() + ' ' + MONTHS[d.getMonth()];
  }
  function fmtFull(s) {
    const d = parse(s);
    return WEEKDAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }
  function fmtShort(s) {
    const d = parse(s);
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }
  // "17 ديسمبر" أو "18 و19 ديسمبر" أو "31 ديسمبر و1 يناير"
  function fmtDaysBrief(days) {
    if (!days || !days.length) return '';
    if (days.length === 1) return fmtDay(days[0]);
    const a = parse(days[0]);
    const b = parse(days[days.length - 1]);
    if (a.getMonth() === b.getMonth()) return a.getDate() + ' و' + b.getDate() + ' ' + MONTHS[a.getMonth()];
    return fmtDay(days[0]) + ' و' + fmtDay(days[days.length - 1]);
  }
  function fmtRange(b) {
    const days = b.days || [b.start];
    const a = parse(days[0]);
    const z = parse(days[days.length - 1]);
    if (days.length === 1) return fmtShort(days[0]);
    if (a.getFullYear() === z.getFullYear()) return fmtDaysBrief(days) + ' ' + a.getFullYear();
    return fmtShort(days[0]) + ' و' + fmtShort(days[days.length - 1]);
  }
  function fmtTime(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    let h = d.getHours();
    const ampm = h < 12 ? 'ص' : 'م';
    h = h % 12 || 12;
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + '، ' + h + ':' + pad(d.getMinutes()) + ' ' + ampm;
  }
  const monthKey = (s) => String(s).slice(0, 7);
  function fmtMonthKey(k) {
    const [y, m] = k.split('-').map(Number);
    return MONTHS[m - 1] + ' ' + y;
  }

  const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const fmtNum = (n) => nf.format(Number(n) || 0);
  const money = (n) => fmtNum(n) + ' ر.س';

  // تحويل الأرقام العربية الهندية إلى أرقام 0-9
  function toLatinDigits(s) {
    return String(s || '')
      .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
      .replace(/[\u066B\u060C]/g, '.')
      .replace(/[\u066C,\s]/g, '');
  }

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  class ConflictError extends Error {
    constructor(day, holder) {
      super('يوم ' + fmtDay(day) + ' محجوز باسم ' + holder);
      this.name = 'ConflictError';
      this.day = day;
      this.holder = holder;
    }
  }
  class UserError extends Error {
    constructor(msg) {
      super(msg);
      this.name = 'UserError';
    }
  }

  const depTotal = (b) => (b.deposits || []).reduce((s, d) => s + (Number(d.amount) || 0), 0);
  // الحجز مؤكد عندما يُسجَّل مبلغ مستلم أكبر من صفر (عربون مصحَّح إلى صفر لا يؤكد الحجز)
  const hasMoney = (deps) => (deps || []).some((d) => Number(d.amount) > 0);
  const isConfirmed = (b) => hasMoney(b.deposits);
  const nz = (v) => (v == null || v === '' ? null : Number(v));
  // المتبقي = الإجمالي المتفق عليه ناقص المستلم، ولا يظهر إلا بعد استلام أول مبلغ
  const remaining = (b) => (nz(b.agreedTotal) == null || !isConfirmed(b) ? null : nz(b.agreedTotal) - depTotal(b));
  // حالة الحجز الزمنية
  function timeStatus(b, today) {
    today = today || todayStr();
    if (b.cancelled) return 'cancelled';
    if (b.end < today) return 'finished';
    if (b.days.includes(today)) return 'today';
    return 'upcoming';
  }

  function cleanBookingInput(input) {
    const name = String(input.name || '').trim().replace(/\s+/g, ' ');
    const phone = toLatinDigits(input.phone || '').replace(/[^\d+]/g, '');
    const nDays = Number(input.nDays) === 2 ? 2 : 1;
    const start = input.start;
    if (!name) throw new UserError('اكتب اسم العميل');
    if (name.length > 60) throw new UserError('الاسم طويل جدا');
    if (!isValidYmd(start)) throw new UserError('اختر تاريخ البداية');
    const days = daysFor(start, nDays);
    // المبلغ الإجمالي والعربون المتفق عليهما: اتفاق فقط، اختياريان ولا يدخلان في المجاميع
    const agreed = (raw, label) => {
      const txt = toLatinDigits(raw);
      if (txt === '') return null;
      const n = Math.round(Number(txt) * 100) / 100;
      if (!isFinite(n) || n < 0) throw new UserError(label + ': اكتب مبلغا صحيحا');
      if (n > 1000000) throw new UserError(label + ': المبلغ كبير جدا، تأكد منه');
      return n;
    };
    const agreedTotal = agreed(input.agreedTotal, 'الإجمالي المتفق عليه');
    const agreedDeposit = agreed(input.agreedDeposit, 'العربون المتفق عليه');
    if (agreedTotal != null && agreedDeposit != null && agreedDeposit > agreedTotal) {
      throw new UserError('العربون المتفق عليه لا يزيد عن الإجمالي المتفق عليه');
    }
    return { name, phone, start, end: days[days.length - 1], days, agreedTotal, agreedDeposit };
  }

  // الإضافة تتطلب مبلغا أكبر من صفر، أما تعديل مبلغ مسجل فيقبل أي قيمة بما فيها الصفر
  function cleanDeposit(input, opts) {
    const allowZero = !!(opts && opts.allowZero);
    const txt = toLatinDigits(input.amount);
    const amount = Math.round(Number(txt) * 100) / 100;
    if (txt === '' || !isFinite(amount) || amount < 0 || (!allowZero && amount <= 0)) {
      throw new UserError(allowZero ? 'اكتب مبلغا صحيحا، يمكن أن يكون صفرا' : 'اكتب مبلغا صحيحا أكبر من صفر');
    }
    if (amount > 1000000) throw new UserError('المبلغ كبير جدا، تأكد منه');
    if (!isValidYmd(input.date)) throw new UserError('اختر تاريخ التحويل');
    return { amount, date: input.date, kind: input.kind === 'balance' ? 'balance' : 'deposit' };
  }

  // ===== سجل التعديلات: نصوص قصيرة مقروءة =====
  const ACTION_LABELS = {
    create: 'إنشاء الحجز',
    edit: 'تعديل',
    cancel: 'إلغاء',
    restore: 'استرجاع الحجز',
    deposit_add: 'عربون جديد',
    deposit_edit: 'تعديل عربون',
    deposit_delete: 'حذف عربون',
    status: 'تغيّر الحالة'
  };
  const pick = (b) => ({
    name: b.name, phone: b.phone || '', start: b.start, end: b.end, days: b.days.slice(),
    agreedTotal: nz(b.agreedTotal), agreedDeposit: nz(b.agreedDeposit)
  });
  function agreeChange(label, a, b) {
    if (a === b) return null;
    if (a == null) return 'تحديد ' + label + ' ' + money(b);
    if (b == null) return 'حذف ' + label;
    return 'تغيير ' + label + ' من ' + money(a) + ' إلى ' + money(b);
  }

  function editSummary(before, after) {
    const parts = [];
    if (before.name !== after.name) parts.push('تغيير الاسم من ' + before.name + ' إلى ' + after.name);
    if ((before.phone || '') !== (after.phone || '')) {
      if (!before.phone) parts.push('إضافة رقم الجوال ' + after.phone);
      else if (!after.phone) parts.push('حذف رقم الجوال');
      else parts.push('تغيير الجوال من ' + before.phone + ' إلى ' + after.phone);
    }
    if (before.days.join() !== after.days.join()) {
      parts.push('تغيير التاريخ من ' + fmtDaysBrief(before.days) + ' إلى ' + fmtDaysBrief(after.days));
    }
    [agreeChange('الإجمالي المتفق عليه', nz(before.agreedTotal), nz(after.agreedTotal)),
      agreeChange('العربون المتفق عليه', nz(before.agreedDeposit), nz(after.agreedDeposit))]
      .forEach((x) => { if (x) parts.push(x); });
    return parts.join('، ');
  }

  function logEntry(action, summary, before, after) {
    return { action, summary, before: before == null ? null : before, after: after == null ? null : after };
  }

  // عند تغيّر عدد العرابين بين صفر وأكثر تتغير الحالة بين مبدئي ومؤكد
  function statusLog(beforeDeps, afterDeps) {
    const was = hasMoney(beforeDeps);
    const now = hasMoney(afterDeps);
    if (was === now) return null;
    return now
      ? logEntry('status', 'أصبح الحجز مؤكدا بعد تسجيل العربون', { status: 'مبدئي' }, { status: 'مؤكد' })
      : logEntry('status', 'عاد الحجز مبدئيا، لا يوجد عربون', { status: 'مؤكد' }, { status: 'مبدئي' });
  }

  function errorMessage(err) {
    if (!err) return 'حدث خطأ غير متوقع';
    if (err.name === 'ConflictError' || err.name === 'UserError') return err.message;
    const code = String(err.code || '');
    const map = {
      'auth/invalid-credential': 'كلمة المرور غير صحيحة',
      'auth/invalid-login-credentials': 'كلمة المرور غير صحيحة',
      'auth/wrong-password': 'كلمة المرور غير صحيحة',
      'auth/missing-password': 'اكتب كلمة المرور',
      'auth/user-not-found': 'لم يُنشأ المستخدم المشترك في Firebase بعد',
      'auth/too-many-requests': 'محاولات كثيرة، انتظر دقيقة ثم حاول',
      'auth/network-request-failed': 'لا يوجد اتصال بالإنترنت',
      'permission-denied': 'لا توجد صلاحية، سجّل الدخول من جديد',
      unavailable: 'لا يوجد اتصال، الحفظ يحتاج إنترنت',
      'failed-precondition': 'تعذر الحفظ، أعد المحاولة',
      aborted: 'تزامن تعديلان معا، أعد المحاولة'
    };
    if (map[code]) return map[code];
    if (navigator.onLine === false) return 'لا يوجد اتصال، الحفظ يحتاج إنترنت';
    return 'تعذر إتمام العملية، أعد المحاولة';
  }

  Object.assign(C, {
    MONTHS, WEEKDAYS, WEEKDAYS_SHORT,
    pad, ymd, parse, addDays, todayStr, daysFor, isValidYmd,
    fmtDay, fmtFull, fmtShort, fmtDaysBrief, fmtRange, fmtTime, monthKey, fmtMonthKey,
    fmtNum, money, toLatinDigits, uid, esc,
    ConflictError, UserError, depTotal, isConfirmed, nz, remaining, timeStatus,
    cleanBookingInput, cleanDeposit, ACTION_LABELS, pick, editSummary, logEntry, statusLog, errorMessage
  });
})();
