/*
  منطق العمليات المشترك بين وضع Firebase والوضع التجريبي.
  كل عملية تعمل داخل "معاملة" t لها نفس الواجهة في الحالتين:
    قراءة:  await t.getBooking(id) ، await t.getLock(day)
    كتابة:  t.newId() ، t.setBooking(id, data) ، t.updateBooking(id, patch)
            t.setLock(day, data) ، t.deleteLock(day) ، t.addLog(bookingId, entry) ، t.stamp()
  مهم: كل القراءات تتم قبل أول كتابة (شرط معاملات Firestore).
  سجل التعديلات يُكتب داخل نفس المعاملة، فلا يمكن أن يختلف عن البيانات.
  طلبات الصيانة تستخدم أيضا:
    قراءة:  await t.getMaintenance(id) ، await t.getMonthCounter(month)
    كتابة:  t.setMaintenance(id, data) ، t.setMonthCounter(month, {requested})
*/
(function () {
  'use strict';
  const C = window.Camp;

  // نسبة الصيانة والتطوير من مجموع العرابين الشهري، غيّرها هنا فقط
  const MAINTENANCE_RATE = 0.20;

  // يقرأ أقفال الأيام ويتأكد أنها غير محجوزة لحجز آخر فعّال
  async function readLocks(t, days, selfId) {
    const locks = {};
    for (const day of days) {
      const lock = await t.getLock(day);
      locks[day] = lock;
      if (lock && lock.bookingId !== selfId) {
        const holder = await t.getBooking(lock.bookingId);
        // قفل قديم لحجز ملغي أو محذوف لا يمنع الحجز
        if (holder && !holder.cancelled) throw new C.ConflictError(day, holder.name || lock.name);
      }
    }
    return locks;
  }

  async function mustGet(t, id) {
    const b = await t.getBooking(id);
    if (!b) throw new C.UserError('هذا الحجز غير موجود');
    return b;
  }


  // ===== الصيانة والتطوير: دوال حسابية نقية =====
  // قاعدة الشهر = عرابين الحجوزات غير الملغاة حسب شهر التحويل (نفس منطق المجموع)
  const maint = {
    RATE: MAINTENANCE_RATE,
    MONTH_RE: /^\d{4}-(0[1-9]|1[0-2])$/,

    depositsByMonth(bookings) {
      const months = {};
      // كل المبالغ المستلمة تدخل، بما فيها عرابين الحجوزات الملغاة (العربون غير مسترد)
      (bookings || []).forEach((b) => (b.deposits || []).forEach((d) => {
        const k = C.monthKey(d.date);
        months[k] = (months[k] || 0) + Number(d.amount || 0);
      }));
      return months;
    },
    monthBase(bookings, key) {
      return Math.round((maint.depositsByMonth(bookings)[key] || 0) * 100) / 100;
    },
    // الحد الشهري بالريال الكامل (يُقرّب للأسفل لتجنب الكسور)
    cap(base) {
      return Math.max(0, Math.floor(Number(base || 0) * MAINTENANCE_RATE + 1e-9));
    },
    // صافي المطلوب في شهر: الطلبات ناقص الملغاة
    requested(entries, key) {
      return (entries || []).reduce((s, e) => {
        if (e.month !== key) return s;
        return s + (e.type === 'reversal' ? -1 : 1) * (Number(e.amount) || 0);
      }, 0);
    },
    reversedIds(entries) {
      const set = new Set();
      (entries || []).forEach((e) => { if (e.type === 'reversal' && e.refId) set.add(e.refId); });
      return set;
    },
    summary(bookings, entries, key) {
      const base = maint.monthBase(bookings, key);
      const cap = maint.cap(base);
      const requested = Math.max(0, maint.requested(entries, key));
      return { month: key, base, cap, requested, remaining: Math.max(0, cap - requested) };
    },
    // المجموع بعد الصيانة = كل العرابين ناقص كل طلبات الصيانة غير الملغاة
    netTotal(total, entries) {
      const taken = (entries || []).reduce((s, e) => s + (e.type === 'reversal' ? -1 : 1) * (Number(e.amount) || 0), 0);
      return total - Math.max(0, taken);
    },
    clean(input) {
      const raw = Number(C.toLatinDigits(input.amount));
      if (!isFinite(raw) || raw < 1) throw new C.UserError('اكتب مبلغا صحيحا، ريال واحد على الأقل');
      const amount = Math.floor(raw);
      if (amount > 1000000) throw new C.UserError('المبلغ كبير جدا، تأكد منه');
      const month = String(input.month || '');
      if (!maint.MONTH_RE.test(month)) throw new C.UserError('الشهر غير صحيح');
      const note = String(input.note || '').trim().replace(/\s+/g, ' ').slice(0, 200);
      return { amount, month, note };
    }
  };

  const ops = {
    async create(t, input) {
      const v = C.cleanBookingInput(input);
      await readLocks(t, v.days, null);
      // الكتابة
      const id = t.newId();
      t.setBooking(id, {
        name: v.name, phone: v.phone, start: v.start, end: v.end, days: v.days,
        agreedTotal: v.agreedTotal, agreedDeposit: v.agreedDeposit,
        createdAt: t.stamp(), updatedAt: t.stamp(), cancelled: false, deposits: []
      });
      v.days.forEach((d) => t.setLock(d, { bookingId: id, name: v.name }));
      t.addLog(id, C.logEntry('create', 'حجز ' + C.fmtDaysBrief(v.days) + ' باسم ' + v.name + '، الحالة مبدئي' +
        (v.agreedTotal != null ? '، الإجمالي المتفق عليه ' + C.money(v.agreedTotal) : '') +
        (v.agreedDeposit != null ? '، العربون المتفق عليه ' + C.money(v.agreedDeposit) : ''), null, C.pick(v)));
      return id;
    },

    async edit(t, id, input) {
      const b = await mustGet(t, id);
      if (b.cancelled) throw new C.UserError('لا يمكن تعديل حجز ملغي');
      const v = C.cleanBookingInput(input);
      const summary = C.editSummary(b, v);
      if (!summary) return id;
      const union = Array.from(new Set(b.days.concat(v.days)));
      const locks = await readLocks(t, union.filter((d) => v.days.includes(d)), id);
      for (const d of union) if (!(d in locks)) locks[d] = await t.getLock(d);
      // الكتابة
      t.updateBooking(id, {
        name: v.name, phone: v.phone, start: v.start, end: v.end, days: v.days,
        agreedTotal: v.agreedTotal, agreedDeposit: v.agreedDeposit, updatedAt: t.stamp()
      });
      b.days.forEach((d) => {
        if (!v.days.includes(d) && locks[d] && locks[d].bookingId === id) t.deleteLock(d);
      });
      v.days.forEach((d) => t.setLock(d, { bookingId: id, name: v.name }));
      t.addLog(id, C.logEntry('edit', summary, C.pick(b), C.pick(v)));
      return id;
    },

    async cancel(t, id) {
      const b = await mustGet(t, id);
      if (b.cancelled) return id;
      const locks = {};
      for (const d of b.days) locks[d] = await t.getLock(d);
      t.updateBooking(id, { cancelled: true, cancelledAt: t.stamp(), updatedAt: t.stamp() });
      b.days.forEach((d) => {
        if (locks[d] && locks[d].bookingId === id) t.deleteLock(d);
      });
      t.addLog(id, C.logEntry('cancel', 'إلغاء الحجز وتحرير ' + C.fmtDaysBrief(b.days), { cancelled: false }, { cancelled: true }));
      return id;
    },

    async restore(t, id) {
      const b = await mustGet(t, id);
      if (!b.cancelled) return id;
      await readLocks(t, b.days, id);
      t.updateBooking(id, { cancelled: false, cancelledAt: null, updatedAt: t.stamp() });
      b.days.forEach((d) => t.setLock(d, { bookingId: id, name: b.name }));
      t.addLog(id, C.logEntry('restore', 'استرجاع الحجز بعد الإلغاء', { cancelled: true }, { cancelled: false }));
      return id;
    },

    async addDeposit(t, id, input) {
      const b = await mustGet(t, id);
      if (b.cancelled) throw new C.UserError('لا يمكن إضافة عربون لحجز ملغي');
      const dep = Object.assign({ id: C.uid() }, C.cleanDeposit(input));
      const before = b.deposits || [];
      const after = before.concat([dep]);
      t.updateBooking(id, { deposits: after, updatedAt: t.stamp() });
      t.addLog(id, C.logEntry('deposit_add', (dep.kind === 'balance' ? 'تسجيل دفعة المتبقي ' : 'تسجيل عربون ') + C.money(dep.amount) + '، تحويل ' + C.fmtDay(dep.date), null, dep));
      const s = C.statusLog(before, after);
      if (s) t.addLog(id, s);
      return dep.id;
    },

    async editDeposit(t, id, depId, input) {
      const b = await mustGet(t, id);
      const before = b.deposits || [];
      const old = before.find((d) => d.id === depId);
      if (!old) throw new C.UserError('هذا العربون غير موجود');
      // تعديل المبلغ يقبل أي قيمة يدخلها المستخدم بما فيها الصفر
      const v = Object.assign(C.cleanDeposit(input, { allowZero: true }), { kind: old.kind === 'balance' ? 'balance' : 'deposit' });
      const parts = [];
      if (old.amount !== v.amount) parts.push('تغيير ' + (v.kind === 'balance' ? 'دفعة المتبقي' : 'العربون') + ' من ' + C.money(old.amount) + ' إلى ' + C.money(v.amount));
      if (old.date !== v.date) parts.push('تغيير تاريخ التحويل من ' + C.fmtDay(old.date) + ' إلى ' + C.fmtDay(v.date));
      if (!parts.length) return depId;
      const nd = Object.assign({}, old, v);
      t.updateBooking(id, { deposits: before.map((d) => (d.id === depId ? nd : d)), updatedAt: t.stamp() });
      t.addLog(id, C.logEntry('deposit_edit', parts.join('، '), old, nd));
      return depId;
    },

    async deleteDeposit(t, id, depId) {
      const b = await mustGet(t, id);
      const before = b.deposits || [];
      const old = before.find((d) => d.id === depId);
      if (!old) throw new C.UserError('هذا العربون غير موجود');
      const after = before.filter((d) => d.id !== depId);
      t.updateBooking(id, { deposits: after, updatedAt: t.stamp() });
      t.addLog(id, C.logEntry('deposit_delete', 'حذف عربون ' + C.money(old.amount) + '، تحويل ' + C.fmtDay(old.date), old, null));
      const s = C.statusLog(before, after);
      if (s) t.addLog(id, s);
      return depId;
    },

    // cap يحسبه التطبيق من العرابين الحالية، والخادم لا يستطيع التحقق من القاعدة.
    // المعاملة تعيد قراءة العداد وتتأكد أن المجموع لا يتجاوز الحد، فلا يتجاوزه ضغطان معا.
    async requestMaintenance(t, input, cap) {
      const v = maint.clean(input);
      const capN = Math.floor(Number(cap));
      if (!isFinite(capN) || capN < 0) throw new C.UserError('تعذر حساب الحد المسموح');
      const counter = await t.getMonthCounter(v.month);
      const requested = counter ? Number(counter.requested) || 0 : 0;
      const remaining = Math.max(0, capN - requested);
      if (remaining <= 0) throw new C.UserError('وصلت للحد المسموح لهذا الشهر');
      if (v.amount > remaining) throw new C.UserError('المبلغ أكبر من المتبقي المسموح، المتبقي ' + C.money(remaining));
      const id = t.newId();
      t.setMaintenance(id, {
        type: 'request', amount: v.amount, month: v.month, note: v.note, refId: null,
        createdAt: t.stamp(), createdAtLocal: new Date().toISOString()
      });
      t.setMonthCounter(v.month, { requested: requested + v.amount });
      return id;
    },

    // الإلغاء لا يحذف: يضيف سجلا عكسيا بمعرّف ثابت rev_ + معرّف الطلب فلا يتكرر
    async reverseMaintenance(t, id) {
      const req = await t.getMaintenance(id);
      if (!req || req.type !== 'request') throw new C.UserError('طلب الصيانة غير موجود');
      const revId = 'rev_' + id;
      if (await t.getMaintenance(revId)) throw new C.UserError('هذا الطلب أُلغي من قبل');
      const counter = await t.getMonthCounter(req.month);
      const requested = counter ? Number(counter.requested) || 0 : 0;
      t.setMaintenance(revId, {
        type: 'reversal', amount: req.amount, month: req.month, note: req.note || '', refId: id,
        createdAt: t.stamp(), createdAtLocal: new Date().toISOString()
      });
      t.setMonthCounter(req.month, { requested: Math.max(0, requested - req.amount) });
      return revId;
    },
  };

  C.maint = maint;
  C.ops = ops;
})();
