/* Demo mode: simulated wrist + shank IMU signals so the app can be tested without hardware.
   Each mode imitates one movement problem. `standing` + `cue()` simulate the first-step test. */
(function () {
  const TWO_PI = Math.PI * 2;
  const noise = () => (Math.random() + Math.random() + Math.random() - 1.5);

  //  f0 = stride frequency (Hz), As = shank swing speed (deg/s), Aw = wrist swing speed (deg/s),
  //  phi = arm-leg phase offset (rad), startDelay = ms from GO to first step
  const MODES = {
    healthy:           { f0: 0.9,  As: 200, Aw: 120, phi: 0,   irregular: false, startDelay: 450 },
    reduced_arm_swing: { f0: 0.9,  As: 190, Aw: 25,  phi: 0,   irregular: false, startDelay: 450 },
    arm_leg_desync:    { f0: 0.9,  As: 190, Aw: 110, phi: 1.2, irregular: false, startDelay: 450 },
    short_steps:       { f0: 1.25, As: 70,  Aw: 110, phi: 0,   irregular: false, startDelay: 450 },
    irregular_rhythm:  { f0: 0.9,  As: 180, Aw: 100, phi: 0,   irregular: true,  startDelay: 450 },
    start_hesitation:  { f0: 0.9,  As: 200, Aw: 120, phi: 0,   irregular: false, startDelay: 1300 }
  };

  NC.sim = {
    MODES: Object.keys(MODES),
    mode: 'healthy',
    running: false,
    standing: false,
    startAt: null,
    timer: null,

    start(mode) {
      if (mode) this.mode = mode;
      this.stop();
      this.running = true;
      this.standing = false;
      this.startAt = null;
      this.t0 = performance.now();
      this.n = 0; this.p = 0; this.f = MODES[this.mode].f0;
      NC.store.clear('wrist'); NC.store.clear('shank');
      NC.store.setStatus('wrist', { connected: true, source: 'demo', name: 'Demo wrist' });
      NC.store.setStatus('shank', { connected: true, source: 'demo', name: 'Demo leg' });
      this.timer = setInterval(() => this.tick(), 20);
    },

    setMode(mode) { this.mode = mode; this.f = MODES[mode].f0; },

    // stand still until cue() is called
    setStanding(on) { this.standing = on; this.startAt = null; if (on) this.p = 0; },

    // "GO" was shown: start walking after this mode's reaction delay
    cue() {
      const m = MODES[this.mode];
      this.startAt = performance.now() + m.startDelay + (Math.random() - 0.5) * 150;
    },

    stop() {
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      if (this.running) {
        this.running = false;
        NC.store.setStatus('wrist', { connected: false, source: null, rate: 0 });
        NC.store.setStatus('shank', { connected: false, source: null, rate: 0 });
      }
    },

    tick() {
      const FS = NC.config.FS;
      const due = Math.floor((performance.now() - this.t0) / 1000 * FS);
      while (this.n < due) { this.gen(this.t0 + this.n * 1000 / FS); this.n++; }
    },

    gen(rt) {
      const m = MODES[this.mode];
      const dt = 1 / NC.config.FS;
      const tSec = (rt - this.t0) / 1000;
      if (this.standing && this.startAt !== null && rt >= this.startAt) { this.standing = false; this.startAt = null; }
      const amp = this.standing ? 0 : 1;

      if (!this.standing) {
        this.p += TWO_PI * this.f * dt;
        if (this.p >= TWO_PI) {                 // a new stride begins
          this.p -= TWO_PI;
          const spread = m.irregular ? 0.35 : 0.04;
          this.f = m.f0 * (1 + (Math.random() - 0.5) * spread);
        }
      }
      const p = this.p;
      const phi = m.phi ? m.phi + 0.3 * Math.sin(tSec * 0.2) : 0;
      const t = Math.round(rt - this.t0);

      NC.store.push('shank', {
        t, rt,
        ax: amp * 0.3 * Math.sin(p) + 0.02 * noise(),
        ay: 0.05 * noise(),
        az: 1 + amp * 0.25 * Math.sin(2 * p) + 0.02 * noise(),
        gx: amp * m.As * (Math.sin(p) - 0.1 * Math.sin(3 * p)) + 8 * noise(),
        gy: 5 * noise(),
        gz: amp * 10 * Math.sin(p) + 5 * noise()
      });
      NC.store.push('wrist', {
        t, rt,
        ax: amp * 0.2 * Math.sin(p + phi) + 0.02 * noise(),
        ay: 0.05 * noise(),
        az: 1 + amp * 0.1 * Math.sin(2 * (p + phi)) + 0.02 * noise(),
        gx: amp * 0.2 * m.Aw * Math.sin(p + phi) + 4 * noise(),
        gy: amp * m.Aw * Math.sin(p + phi) + 6 * noise(),
        gz: 4 * noise()
      });
    }
  };
})();
