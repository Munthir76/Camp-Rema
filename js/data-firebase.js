/*
  وضع Firebase الحقيقي: Firestore + تسجيل الدخول بكلمة مرور مشتركة.
  البنية:
    bookings/{id}         الحجز {name, phone, start, end, days, agreedTotal, agreedDeposit (اتفاق فقط)، createdAt, cancelled, deposits:[{id, amount, date, kind: deposit|balance}]}
    bookings/{id}/log/{x} سجل التعديلات، إضافة فقط {at, seq, action, summary, before, after}
    days/{YYYY-MM-DD}     قفل اليوم {bookingId, name} ويمنع الحجز المزدوج داخل المعاملة
    maintenance/{id}      طلب صيانة أو سجل عكسي {type, amount, month, note, refId, createdAt, createdAtLocal}
    maintenanceMonths/{YYYY-MM}  عداد الشهر {requested} يُحدَّث في نفس معاملة الطلب
*/
(function () {
  'use strict';
  const C = window.Camp;
  const VERSION = '10.14.1';
  const BASE = 'https://www.gstatic.com/firebasejs/' + VERSION + '/';

  const toMs = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : typeof v === 'number' ? v : 0);

  C.createFirebaseStore = async function (config, email) {
    const [appM, authM, fs] = await Promise.all([
      import(BASE + 'firebase-app.js'),
      import(BASE + 'firebase-auth.js'),
      import(BASE + 'firebase-firestore.js')
    ]);
    const app = appM.initializeApp(config);
    const auth = authM.getAuth(app);
    await authM.setPersistence(auth, authM.browserLocalPersistence);

    let db;
    try {
      // تخزين محلي يجعل التطبيق يفتح بسرعة ويعرض آخر بيانات بدون إنترنت
      db = fs.initializeFirestore(app, {
        localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() })
      });
    } catch (e) {
      db = fs.getFirestore(app);
    }

    const bookingRef = (id) => fs.doc(db, 'bookings', id);
    const dayRef = (day) => fs.doc(db, 'days', day);
    const maintRef = (id) => fs.doc(db, 'maintenance', id);
    const monthRef = (m) => fs.doc(db, 'maintenanceMonths', m);
    const logCol = (id) => fs.collection(db, 'bookings', id, 'log');

    function normBooking(snap) {
      const d = snap.data({ serverTimestamps: 'estimate' });
      return {
        id: snap.id,
        name: d.name || '',
        phone: d.phone || '',
        start: d.start,
        end: d.end,
        days: d.days || [d.start],
        agreedTotal: d.agreedTotal == null ? null : Number(d.agreedTotal),
        agreedDeposit: d.agreedDeposit == null ? null : Number(d.agreedDeposit),
        createdAt: toMs(d.createdAt),
        updatedAt: toMs(d.updatedAt),
        cancelled: !!d.cancelled,
        cancelledAt: toMs(d.cancelledAt),
        deposits: Array.isArray(d.deposits) ? d.deposits : []
      };
    }
    function normLog(snap) {
      const d = snap.data({ serverTimestamps: 'estimate' });
      return { id: snap.id, at: toMs(d.at), seq: d.seq || 0, action: d.action, summary: d.summary, before: d.before || null, after: d.after || null };
    }
    function normMaint(snap) {
      const d = snap.data({ serverTimestamps: 'estimate' });
      return {
        id: snap.id,
        type: d.type,
        amount: Number(d.amount) || 0,
        month: d.month,
        note: d.note || '',
        refId: d.refId || null,
        createdAt: toMs(d.createdAt) || Date.parse(d.createdAtLocal) || 0,
        createdAtLocal: d.createdAtLocal || ''
      };
    }
    const sortLogs = (arr) => arr.sort((a, b) => b.at - a.at || b.seq - a.seq);

    // يربط واجهة العمليات المشتركة بمعاملة Firestore
    function transact(fn) {
      return fs.runTransaction(db, async (tx) => {
        let seq = 0;
        const t = {
          getBooking: async (id) => {
            const s = await tx.get(bookingRef(id));
            return s.exists() ? normBooking(s) : null;
          },
          getLock: async (day) => {
            const s = await tx.get(dayRef(day));
            return s.exists() ? s.data() : null;
          },
          getMaintenance: async (id) => {
            const s = await tx.get(maintRef(id));
            return s.exists() ? normMaint(s) : null;
          },
          getMonthCounter: async (m) => {
            const s = await tx.get(monthRef(m));
            return s.exists() ? s.data() : null;
          },
          setMaintenance: (id, data) => { tx.set(maintRef(id), data); },
          setMonthCounter: (m, data) => { tx.set(monthRef(m), data); },
          newId: () => fs.doc(fs.collection(db, 'bookings')).id,
          stamp: () => fs.serverTimestamp(),
          setBooking: (id, data) => { tx.set(bookingRef(id), data); },
          updateBooking: (id, patch) => { tx.update(bookingRef(id), patch); },
          setLock: (day, data) => { tx.set(dayRef(day), data); },
          deleteLock: (day) => { tx.delete(dayRef(day)); },
          addLog: (id, entry) => {
            tx.set(fs.doc(logCol(id)), {
              at: fs.serverTimestamp(),
              seq: seq++,
              action: entry.action,
              summary: entry.summary,
              before: entry.before == null ? null : entry.before,
              after: entry.after == null ? null : entry.after
            });
          }
        };
        return fn(t);
      });
    }

    return {
      isDemo: false,
      async init() {},
      onAuth(cb) {
        return authM.onAuthStateChanged(auth, cb);
      },
      async signIn(password) {
        if (!String(password || '').length) throw new C.UserError('اكتب كلمة المرور');
        await authM.signInWithEmailAndPassword(auth, email, password);
      },
      async signOut() {
        await authM.signOut(auth);
      },
      // مزامنة فورية: أي تغيير من الأخ الآخر يظهر مباشرة
      subscribe(cb, onError) {
        return fs.onSnapshot(
          fs.collection(db, 'bookings'),
          (snap) => cb(snap.docs.map(normBooking)),
          (err) => onError && onError(err)
        );
      },
      subscribeMaintenance(cb, onError) {
        return fs.onSnapshot(
          fs.collection(db, 'maintenance'),
          (snap) => cb(snap.docs.map(normMaint)),
          (err) => onError && onError(err)
        );
      },
      watchLog(id, cb, onError) {
        return fs.onSnapshot(
          logCol(id),
          (snap) => cb(sortLogs(snap.docs.map(normLog))),
          (err) => onError && onError(err)
        );
      },
      async getAllLogs(ids) {
        const out = {};
        await Promise.all(
          ids.map(async (id) => {
            const snap = await fs.getDocs(logCol(id));
            out[id] = sortLogs(snap.docs.map(normLog));
          })
        );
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
      reverseMaintenance: (id) => transact((t) => C.ops.reverseMaintenance(t, id))
    };
  };
})();
