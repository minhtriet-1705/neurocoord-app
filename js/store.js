/* Event bus + signal buffers + saved history */
(function () {
  const bus = {
    handlers: {},
    on(evt, fn) { (this.handlers[evt] = this.handlers[evt] || []).push(fn); },
    emit(evt, data) { (this.handlers[evt] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); }
  };

  const maxLen = () => NC.config.FS * NC.config.BUFFER_SECONDS;

  const store = {
    // sample = { t, rt, ax, ay, az, gx, gy, gz }
    //   t  = board time (ms), rt = time the app received it (performance.now, ms)
    data: { wrist: [], shank: [] },
    status: {
      wrist: { connected: false, source: null, name: '', rate: 0 },
      shank: { connected: false, source: null, name: '', rate: 0 }
    },
    _count: { wrist: 0, shank: 0 },

    push(role, sample) {
      const buf = this.data[role];
      if (!buf) return;
      buf.push(sample);
      if (buf.length > maxLen() * 1.2) buf.splice(0, buf.length - maxLen());
      this._count[role]++;
    },

    setStatus(role, patch) {
      Object.assign(this.status[role], patch);
      bus.emit('status', this.status);
    },

    clear(role) { this.data[role] = []; },

    // samples received after time `sinceRt` (performance.now ms)
    since(role, sinceRt) { return this.data[role].filter(s => s.rt >= sinceRt); },

    last(role, seconds) {
      const buf = this.data[role];
      return buf.slice(Math.max(0, buf.length - seconds * NC.config.FS));
    },

    bothConnected() { return this.status.wrist.connected && this.status.shank.connected; }
  };

  // measure the real sample rate once per second
  setInterval(() => {
    ['wrist', 'shank'].forEach(r => {
      if (store.status[r].connected) store.status[r].rate = store._count[r];
      store._count[r] = 0;
    });
    bus.emit('status', store.status);
  }, 1000);

  // History saved in the browser (may be unavailable, so every call is guarded)
  const history = {
    KEY: 'neurocoord_history',
    load() {
      try { return JSON.parse(localStorage.getItem(this.KEY) || '[]'); } catch (e) { return []; }
    },
    add(entry) {
      const list = this.load();
      list.unshift(Object.assign({ date: new Date().toISOString() }, entry));
      try { localStorage.setItem(this.KEY, JSON.stringify(list.slice(0, 200))); } catch (e) { /* storage blocked */ }
    },
    clear() { try { localStorage.removeItem(this.KEY); } catch (e) { /* ignore */ } }
  };

  NC.bus = bus;
  NC.store = store;
  NC.history = history;
})();
