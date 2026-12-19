/*
  الوضع التجريبي: نفس واجهة Firebase لكن البيانات في localStorage على هذا الجهاز فقط.
  المعاملات متسلسلة (قفل) وتقرأ آخر نسخة قبل الكتابة، فمنع الحجز المزدوج يعمل بنفس الطريقة.
*/
(function () {
  'use strict';
  const C = window.Camp;
  const KEY = 'camp.demo.data.v1';
  const AUTH_KEY = 'camp.demo.auth';

  const clone = (o) => JSON.parse(JSON.stringify(o));
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.bookings && s.days) {
        s.logs = s.logs || {};
        s.maintenance = s.maintenance || {};
        s.maintenanceMonths = s.maintenanceMonths || {};
        return s;
      }
    } catch (e) { /* بيانات تالفة أو تخزين غير متاح */ }
    return { bookings: {}, days: {}, logs: {}, maintenance: {}, maintenanceMonths: {} };
  }
  function save(s) {
    localStorage.setItem(KEY, JSON.stringify(s));
  }

  C.createLocalStore = function () {
    const subs = new Set();
    const logSubs = new Map();
    const authSubs = new Set();
    const msubs = new Set();
    let queue = Promise.resolve();

    function list() {
      const s = load();
      return Object.keys(s.bookings).map((id) => Object.assign({ id }, s.bookings[id]));
    }
    function logsOf(s, id) {
      return (s.logs[id] || []).slice().sort((a, b) => b.at - a.at || b.seq - a.seq);
    }
    function maintList() {
      const s = load();
      return Object.keys(s.maintenance).map((id) => Object.assign({ id }, s.maintenance[id]));
    }
    function emit() {
      const ml = maintList();
      msubs.forEach((fn) => fn(ml));
      const l = list();
      subs.forEach((fn) => fn(l));
      const s = load();
      logSubs.forEach((set, id) => set.forEach((fn) => fn(logsOf(s, id))));
    }
    window.addEventListener('storage', (e) => {
      if (e.key === KEY) emit();
    });

    // معاملة: قفل متسلسل (وبين التبويبات إن توفر navigator.locks) ثم قراءة ثم كتابة كاملة أو لا شيء
    function transact(fn) {
      const body = async () => {
        const draft = load();
        const now = Date.now();
        let seq = 0;
        const t = {
          getBooking: async (id) => (draft.bookings[id] ? clone(draft.bookings[id]) : null),
          getLock: async (day) => (draft.days[day] ? clone(draft.days[day]) : null),
          getMaintenance: async (id) => (draft.maintenance[id] ? clone(draft.maintenance[id]) : null),
          getMonthCounter: async (m) => (draft.maintenanceMonths[m] ? clone(draft.maintenanceMonths[m]) : null),
          newId: () => C.uid(),
          stamp: () => now,
          setBooking: (id, data) => { draft.bookings[id] = clone(data); },
          updateBooking: (id, patch) => { Object.assign(draft.bookings[id], clone(patch)); },
          setLock: (day, data) => { draft.days[day] = clone(data); },
          deleteLock: (day) => { delete draft.days[day]; },
          setMaintenance: (id, data) => { draft.maintenance[id] = clone(data); },
          setMonthCounter: (m, data) => { draft.maintenanceMonths[m] = clone(data); },
          addLog: (id, entry) => {
            (draft.logs[id] = draft.logs[id] || []).push(Object.assign({ id: C.uid(), at: now, seq: seq++ }, clone(entry)));
          }
        };
        const result = await fn(t);
        save(draft);
        return result;
      };
      const run = () => (navigator.locks && navigator.locks.request ? navigator.locks.request('camp-tx', body) : body());
      const p = queue.then(run, run);
      queue = p.catch(() => {});
      return p.then((r) => { emit(); return r; });
    }

    const store = {
      isDemo: true,
      async init() {},
      onAuth(cb) {
        authSubs.add(cb);
        let ok = false;
        try { ok = localStorage.getItem(AUTH_KEY) === '1'; } catch (e) {}
        setTimeout(() => cb(ok ? { demo: true } : null), 0);
        return () => authSubs.delete(cb);
      },
      async signIn(password) {
        if (!String(password || '').length) throw new C.UserError('اكتب كلمة المرور');
        try { localStorage.setItem(AUTH_KEY, '1'); } catch (e) {}
        authSubs.forEach((cb) => cb({ demo: true }));
      },
      async signOut() {
        try { localStorage.removeItem(AUTH_KEY); } catch (e) {}
        authSubs.forEach((cb) => cb(null));
      },
      subscribe(cb) {
        subs.add(cb);
        setTimeout(() => cb(list()), 0);
        return () => subs.delete(cb);
      },
      subscribeMaintenance(cb) {
        msubs.add(cb);
        setTimeout(() => cb(maintList()), 0);
        return () => msubs.delete(cb);
      },
      watchLog(id, cb) {
        if (!logSubs.has(id)) logSubs.set(id, new Set());
        logSubs.get(id).add(cb);
        setTimeout(() => cb(logsOf(load(), id)), 0);
        return () => {
          const set = logSubs.get(id);
          if (set) set.delete(cb);
        };
      },
      async getAllLogs() {
        const s = load();
        const out = {};
        Object.keys(s.logs).forEach((id) => { out[id] = logsOf(s, id); });
        return out;
      },
      createBooking: (input) => transact((t) => C.ops.create(t, input)),
      updateBooking: (id, input) => transact((t) => C.ops.edit(t, id, input)),
      cancelBooking: (id) => transact((t) => C.ops.cancel(t, id)),
      restoreBooking: (id) => transact((t) => C.ops.restore(t, id)),
      addDeposit: (id, input) => transact((t) => C.ops.addDeposit(t, id, input)),
      updateDeposit: (id, depId, input) => transact((t) => C.ops.editDeposit(t, id, depId, input)),
      deleteDeposit: (id, depId) => transact((t) => C.ops.deleteDeposit(t, id, depId)),
      requestMaintenance: (input, cap) => transact((t) => C.ops.requestMaintenance(t, input, cap)),
      reverseMaintenance: (id) => transact((t) => C.ops.reverseMaintenance(t, id)),

      // بيانات تجريبية للمعاينة فقط
      async seedDemo() {
        const T = C.todayStr();
        const samples = [
          { name: 'فهد العتيبي', phone: '0551234567', start: C.addDays(T, 2), nDays: 2, agreedTotal: 1500, agreedDeposit: 500, deps: [[500, C.addDays(T, -3)]] },
          { name: 'سعود الحربي', phone: '', start: C.addDays(T, 6), nDays: 1, agreedTotal: 1200, agreedDeposit: 400, deps: [] },
          { name: 'عبدالله القحطاني', phone: '0509876543', start: C.addDays(T, 11), nDays: 2, deps: [[300, C.addDays(T, -1)], [200, T]] },
          { name: 'ماجد الشهري', phone: '', start: C.addDays(T, -9), nDays: 2, deps: [[400, C.addDays(T, -20)]] },
          { name: 'تركي الزهراني', phone: '', start: C.addDays(T, -30), nDays: 1, deps: [[250, C.addDays(T, -40)]] },
          { name: 'خالد الغامدي', phone: '', start: C.addDays(T, 15), nDays: 1, deps: [], cancel: true }
        ];
        let added = 0;
        for (const s of samples) {
          try {
            const id = await store.createBooking(s);
            for (const [amount, date] of s.deps) await store.addDeposit(id, { amount, date });
            if (s.cancel) await store.cancelBooking(id);
            added++;
          } catch (e) { /* يوم محجوز مسبقا، نتجاهله */ }
        }
        return added;
      }
    };
    return store;
  };
})();
