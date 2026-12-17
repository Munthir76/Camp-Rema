/*
  منطق العمليات المشترك بين وضع Firebase والوضع التجريبي.
  كل عملية تعمل داخل "معاملة" t لها نفس الواجهة في الحالتين:
    قراءة:  await t.getBooking(id) ، await t.getLock(day)
    كتابة:  t.newId() ، t.setBooking(id, data) ، t.updateBooking(id, patch)
            t.setLock(day, data) ، t.deleteLock(day) ، t.addLog(bookingId, entry) ، t.stamp()
  مهم: كل القراءات تتم قبل أول كتابة (شرط معاملات Firestore).
  سجل التعديلات يُكتب داخل نفس المعاملة، فلا يمكن أن يختلف عن البيانات.
*/
(function () {
  'use strict';
  const C = window.Camp;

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

  const ops = {
    async create(t, input) {
      const v = C.cleanBookingInput(input);
      await readLocks(t, v.days, null);
      // الكتابة
      const id = t.newId();
      t.setBooking(id, {
        name: v.name, phone: v.phone, start: v.start, end: v.end, days: v.days,
        createdAt: t.stamp(), updatedAt: t.stamp(), cancelled: false, deposits: []
      });
      v.days.forEach((d) => t.setLock(d, { bookingId: id, name: v.name }));
      t.addLog(id, C.logEntry('create', 'حجز ' + C.fmtDaysBrief(v.days) + ' باسم ' + v.name + '، الحالة مبدئي', null, C.pick(v)));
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
      t.updateBooking(id, { name: v.name, phone: v.phone, start: v.start, end: v.end, days: v.days, updatedAt: t.stamp() });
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
      t.addLog(id, C.logEntry('deposit_add', 'تسجيل عربون ' + C.money(dep.amount) + '، تحويل ' + C.fmtDay(dep.date), null, dep));
      const s = C.statusLog(before, after);
      if (s) t.addLog(id, s);
      return dep.id;
    },

    async editDeposit(t, id, depId, input) {
      const b = await mustGet(t, id);
      const before = b.deposits || [];
      const old = before.find((d) => d.id === depId);
      if (!old) throw new C.UserError('هذا العربون غير موجود');
      const v = C.cleanDeposit(input);
      const parts = [];
      if (old.amount !== v.amount) parts.push('تغيير العربون من ' + C.money(old.amount) + ' إلى ' + C.money(v.amount));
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
    }
  };

  C.ops = ops;
})();
