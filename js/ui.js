/* مكونات الواجهة العامة: الأيقونات، المشهد الليلي، اللوحة السفلية، التأكيد، الإشعارات */
(function () {
  'use strict';
  const C = window.Camp;
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ===== الأيقونات (SVG داخلي) =====
  const P = {
    calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.3" fill="currentColor" stroke="none"/>',
    coins: '<ellipse cx="9" cy="7" rx="5.5" ry="2.5"/><path d="M3.5 7v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5V7"/><path d="M9.5 16.3c.9.6 2.4 1 4 1 3 0 5.5-1.1 5.5-2.5v-4c0-1.2-1.8-2.2-4.3-2.4"/><path d="M19 14.8v3.7c0 1.4-2.5 2.5-5.5 2.5-1.6 0-3.1-.4-4-1"/>',
    chart: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6" rx="1"/><rect x="10.5" y="6" width="3" height="11" rx="1"/><rect x="15.5" y="9" width="3" height="8" rx="1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    logout: '<path d="M14 4h3.5A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5H14"/><path d="M10 8l-4 4 4 4M6 12h9"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    next: '<path d="M15 6l-6 6 6 6"/>',
    prev: '<path d="M9 6l6 6-6 6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4"/><circle cx="12" cy="17" r=".9" fill="currentColor" stroke="none"/>',
    phone: '<path d="M6.5 4h3l1.5 4-2 1.3a11 11 0 0 0 5.7 5.7L16 13l4 1.5v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4.5 6.2 2 2 0 0 1 6.5 4z"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    trash: '<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5h9l1-12.5M9.5 7V4.5h5V7"/>',
    ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
    undo: '<path d="M9 7L5 11l4 4"/><path d="M5 11h9.5a4.5 4.5 0 0 1 0 9H11"/>',
    download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 5.8A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.8M6.3 7.4A16.4 16.4 0 0 0 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4-.9"/><path d="M9.9 10a3 3 0 0 0 4.1 4.1"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    history: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4l3 2"/>',
    hourglass: '<path d="M7 3.5h10M7 20.5h10M8 3.5v3.2a4 4 0 0 0 1.6 3.2L12 12l2.4-2.1A4 4 0 0 0 16 6.7V3.5M8 20.5v-3.2a4 4 0 0 1 1.6-3.2L12 12l2.4 2.1a4 4 0 0 1 1.6 3.2v3.2"/>',
    sparkle: '<path d="M12 3.5l2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2z"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle cx="12" cy="8" r=".9" fill="currentColor" stroke="none"/>',
    share: '<path d="M12 15V4M8 7.5L12 3.5l4 4"/><path d="M8 11H6.5A1.5 1.5 0 0 0 5 12.5v6A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 17.5 11H16"/>',
    wrench: '<path d="M14.7 6.3a4 4 0 0 0 4.9 5.1l-1.7 1.7-2.6-.3-.3-2.6zM13.5 12.5L5.6 20.4a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/>',
    home: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6.5 9.5v10h11v-10"/>',
    wifiOff: '<path d="M4 4l16 16M8.5 13.5a5 5 0 0 1 6-.8M5 10a10 10 0 0 1 4-2.2M19 10a10 10 0 0 0-5.3-2.8"/><circle cx="12" cy="17.5" r="1" fill="currentColor" stroke="none"/>'
  };
  function icon(name, cls) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + (P[name] || '') + '</svg>';
  }
  function hydrateIcons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach((el) => {
      if (!el.firstChild) el.innerHTML = icon(el.getAttribute('data-icon'));
    });
  }

  // ===== المشهد الليلي: سماء ونجوم وقمر وكثبان وخيمة (يتكيف مع أي عرض) =====
  function scene() {
    let stars = '';
    let seed = 11;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 46; i++) {
      const s = (rnd() * 1.8 + 1).toFixed(1);
      stars += '<i class="star tw" style="left:' + (rnd() * 100).toFixed(1) + '%;top:' + (rnd() * 62).toFixed(1) + '%;width:' + s + 'px;height:' + s + 'px;animation-delay:' + (rnd() * 4).toFixed(2) + 's"></i>';
    }
    return (
      '<div class="stars">' + stars + '</div>' +
      '<i class="moon"></i>' +
      '<svg class="dunes layer" viewBox="0 0 400 90" preserveAspectRatio="none" focusable="false">' +
        '<path d="M0 40 C60 18 120 26 185 36 S310 14 400 28 V90 H0z" style="fill:var(--dune-1)"/>' +
        '<path d="M0 62 C80 42 150 50 225 58 S340 44 400 52 V90 H0z" style="fill:var(--dune-2)"/>' +
      '</svg>' +
      '<div class="camp-tent layer"><span class="tent-glow"></span>' +
        '<svg viewBox="0 -14 60 66" focusable="false">' +
          '<path d="M30 -1 V-12" stroke="#f6e7c8" stroke-width="1.6" stroke-linecap="round"/><path d="M30 -12 l10 3.5 -10 3.5z" fill="#e66a4c"/>' +
          '<path d="M30 -1 L59 50 H1z" fill="#efa44c"/><path d="M30 -1 L59 50 H37z" fill="#b8702f"/>' +
          '<path class="door" d="M30 24 L40 50 H20z" fill="#ffe2a0"/>' +
        '</svg></div>'
    );
  }
  function mountScenes() {
    document.querySelectorAll('.scene').forEach((el) => { el.innerHTML = scene(); });
    // حركة بطيئة للكثبان عند التمرير (تتوقف مع تقليل الحركة)
    if (reduceMotion()) return;
    let ticking = false;
    window.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = Math.min(window.scrollY, 200);
        document.querySelectorAll('.hero-scene .layer').forEach((g, i) => {
          g.style.transform = 'translateY(' + (y * (0.04 + i * 0.05)).toFixed(1) + 'px)';
        });
        ticking = false;
      });
    }, { passive: true });
  }

  // ===== الإشعارات =====
  function toast(msg, opts) {
    opts = opts || {};
    const box = document.getElementById('toasts');
    const el = document.createElement('div');
    el.className = 'toast ' + (opts.type || 'ok');
    el.innerHTML = '<span class="toast-ic">' + icon(opts.type === 'error' ? 'alert' : opts.type === 'info' ? 'info' : 'check') + '</span><span class="toast-msg"></span>';
    el.querySelector('.toast-msg').textContent = msg;
    let timer;
    const remove = () => {
      clearTimeout(timer);
      el.classList.add('out');
      setTimeout(() => {
        el.remove();
        if (!box.children.length && box.hidePopover) { try { box.hidePopover(); } catch (e) {} }
      }, reduceMotion() ? 0 : 220);
    };
    if (opts.action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'toast-action';
      b.innerHTML = icon(opts.action.icon || 'undo') + '<span></span>';
      b.querySelector('span').textContent = opts.action.label;
      b.addEventListener('click', () => { remove(); opts.action.fn(); });
      el.appendChild(b);
    }
    box.appendChild(el);
    // طبقة علوية فوق اللوحات المفتوحة
    if (box.showPopover) {
      try {
        if (box.matches(':popover-open')) box.hidePopover();
        box.showPopover();
      } catch (e) {}
    }
    while (box.children.length > 3) box.firstChild.remove();
    timer = setTimeout(remove, opts.duration || (opts.action ? 7000 : 3500));
    return remove;
  }

  // ===== اللوحة السفلية =====
  const sheet = () => document.getElementById('sheet');
  let onSheetClose = null;
  function openSheet(html, opts) {
    opts = opts || {};
    const d = sheet();
    const body = document.getElementById('sheet-body');
    body.innerHTML = html;
    hydrateIcons(body);
    d.classList.remove('closing');
    d.style.transform = '';
    d.dataset.kind = opts.kind || '';
    onSheetClose = opts.onClose || null;
    if (!d.open) d.showModal();
    body.scrollTop = 0;
    const f = opts.focus ? body.querySelector(opts.focus) : body.querySelector('h2');
    if (f) {
      if (!f.hasAttribute('tabindex') && f.tagName === 'H2') f.setAttribute('tabindex', '-1');
      setTimeout(() => f.focus({ preventScroll: true }), 30);
    }
    return body;
  }
  function closeSheet() {
    const d = sheet();
    if (!d.open || d.classList.contains('closing')) return;
    const done = () => {
      d.classList.remove('closing');
      d.style.transform = '';
      d.close();
    };
    if (reduceMotion()) return done();
    d.classList.add('closing');
    setTimeout(done, 200);
  }
  function initSheet() {
    const d = sheet();
    d.addEventListener('close', () => {
      const fn = onSheetClose;
      onSheetClose = null;
      if (fn) fn();
    });
    d.addEventListener('cancel', (e) => { e.preventDefault(); closeSheet(); });
    // الضغط على الخلفية يغلق
    d.addEventListener('click', (e) => { if (e.target === d) closeSheet(); });
    // السحب للأسفل للإغلاق
    const grab = d.querySelector('[data-drag]');
    let startY = null;
    let dy = 0;
    grab.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      startY = e.clientY;
      dy = 0;
      grab.setPointerCapture(e.pointerId);
      d.classList.add('dragging');
    });
    grab.addEventListener('pointermove', (e) => {
      if (startY == null) return;
      dy = Math.max(0, e.clientY - startY);
      d.style.transform = 'translateY(' + dy + 'px)';
    });
    const end = () => {
      if (startY == null) return;
      startY = null;
      d.classList.remove('dragging');
      if (dy > 90) closeSheet();
      else d.style.transform = '';
    };
    grab.addEventListener('pointerup', end);
    grab.addEventListener('pointercancel', end);
  }

  // ===== نافذة التأكيد داخل الصفحة =====
  function confirmDialog(o) {
    return new Promise((resolve) => {
      const d = document.getElementById('confirm');
      d.querySelector('#confirm-title').textContent = o.title;
      d.querySelector('#confirm-msg').textContent = o.message;
      d.querySelector('#confirm-yes').textContent = o.ok || 'تأكيد';
      d.querySelector('#confirm-yes').className = 'btn ' + (o.primary ? 'btn-primary' : 'btn-danger');
      d.querySelector('.modal-ic').classList.toggle('calm', !!o.primary);
      d.querySelector('#confirm-no').textContent = o.cancel || 'تراجع';
      d.querySelector('.modal-ic').innerHTML = icon(o.icon || 'alert');
      d.returnValue = '';
      d.addEventListener('close', function h() {
        d.removeEventListener('close', h);
        resolve(d.returnValue === 'ok');
      });
      d.showModal();
      setTimeout(() => d.querySelector('#confirm-no').focus(), 20);
    });
  }

  // ===== عدّاد متحرك للمجموع =====
  function countUp(el, to) {
    const from = Number(el.dataset.value || 0);
    el.dataset.value = to;
    if (reduceMotion() || from === to) { el.textContent = C.fmtNum(to); return; }
    const t0 = performance.now();
    const dur = 900;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = C.fmtNum(Math.round(from + (to - from) * e));
      if (p < 1) requestAnimationFrame(step);
      else el.textContent = C.fmtNum(to);
    };
    requestAnimationFrame(step);
  }

  // ===== تموج عند الضغط =====
  function ripple(el, e) {
    if (reduceMotion()) return;
    const r = el.getBoundingClientRect();
    const s = document.createElement('span');
    s.className = 'ripple';
    const size = Math.max(r.width, r.height) * 1.6;
    s.style.width = s.style.height = size + 'px';
    s.style.left = ((e && e.clientX ? e.clientX - r.left : r.width / 2) - size / 2) + 'px';
    s.style.top = ((e && e.clientY ? e.clientY - r.top : r.height / 2) - size / 2) + 'px';
    el.appendChild(s);
    setTimeout(() => s.remove(), 600);
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  C.ui = { icon, hydrateIcons, mountScenes, toast, openSheet, closeSheet, initSheet, confirmDialog, countUp, ripple, download, reduceMotion };
})();
