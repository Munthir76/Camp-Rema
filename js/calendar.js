/*
  ملف التقويم (.ics): موعد لكل حجز مع تنبيهين يصدران من الجوال نفسه.
  مساء = مساء اليوم الذي قبل الحجز، صباحا = صباح يوم الحجز.
  لا يُحفظ شيء في Firebase، الملف يُبنى من بيانات الحجز ويُنزَّل على الجهاز.
*/
(function () {
  'use strict';
  const C = window.Camp;
  const CRLF = '\r\n';
  const PREF_KEY = 'camp.calPrefs';

  const EVENING = [18, 19, 20, 21, 22]; // مساء اليوم السابق
  const MORNING = [7, 8, 9, 10, 11, 12]; // صباح يوم الحجز
  const DEFAULTS = { eve: 20, mor: 10 };

  const fmtHour = (h) => (h >= 12 ? (h === 12 ? 12 : h - 12) + ':00 ' + (h === 12 ? 'ظهرا' : 'م') : h + ':00 ص');

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY));
      if (p && 'eve' in p && 'mor' in p) return { eve: p.eve, mor: p.mor };
    } catch (e) { /* تخزين غير متاح */ }
    return { eve: DEFAULTS.eve, mor: DEFAULTS.mor };
  }
  function savePrefs(p) {
    try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch (e) { /* تجاهل */ }
  }

  const esc = (s) => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  // الأسطر الطويلة تُقسَّم (بحروف وليس بايتات، 30 حرفا تبقى أقل من 75 بايت)
  function fold(line) {
    if (line.length <= 30) return line;
    const parts = [];
    let i = 0;
    while (i < line.length) {
      let chunk = line.slice(i, i + (i === 0 ? 30 : 29));
      if (/[\ud800-\udbff]$/.test(chunk)) chunk = chunk.slice(0, -1);
      parts.push(chunk);
      i += chunk.length;
    }
    return parts.join(CRLF + ' ');
  }
  const compact = (ymd) => ymd.replace(/-/g, '');
  const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  // opts: {eve: ساعة المساء أو null، mor: ساعة الصباح أو null}
  function buildIcs(b, opts) {
    const days = b.days && b.days.length ? b.days : [b.start];
    const first = days[0];
    const endExclusive = C.addDays(days[days.length - 1], 1);
    const desc = [
      'العميل: ' + b.name,
      b.phone ? 'الجوال: ' + b.phone : '',
      days.length === 2 ? 'المدة: يومان' : 'المدة: يوم واحد',
      C.isConfirmed(b) ? 'الحالة: مؤكد' : 'الحالة: مبدئي'
    ].filter(Boolean).join('\n');
    const L = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Camp Rema//AR//', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:' + b.id + '@camp-rema',
      'DTSTAMP:' + stamp(),
      // رقم تسلسل متزايد حتى يحدّث الموعد القديم عند إعادة الإضافة بعد التعديل
      'SEQUENCE:' + Math.floor(Date.now() / 1000),
      'DTSTART;VALUE=DATE:' + compact(first),
      'DTEND;VALUE=DATE:' + compact(endExclusive),
      'SUMMARY:' + esc('حجز المخيم: ' + b.name),
      'DESCRIPTION:' + esc(desc)
    ];
    if (opts.eve != null) {
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc('غدا حجز في المخيم: ' + b.name), 'TRIGGER:-PT' + (24 - opts.eve) + 'H', 'END:VALARM');
    }
    if (opts.mor != null) {
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc('اليوم حجز في المخيم: ' + b.name), 'TRIGGER:PT' + opts.mor + 'H', 'END:VALARM');
    }
    L.push('END:VEVENT', 'END:VCALENDAR');
    return L.map(fold).join(CRLF) + CRLF;
  }

  C.cal = { EVENING, MORNING, fmtHour, loadPrefs, savePrefs, buildIcs };
})();
