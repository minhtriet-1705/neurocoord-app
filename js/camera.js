/* Camera coach: MediaPipe Pose landmarks + exercise checkers (thresholds from the Exercise Guide).
   Landmarks: 0 nose, 11/12 shoulders, 13/14 elbows, 15/16 wrists, 23/24 hips, 25/26 knees, 27/28 ankles.
   Odd = person's left, even = person's right. Geometry uses x scaled by the video aspect ratio. */
(function () {
  const CONNECTIONS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
    [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [28, 30], [29, 31], [30, 32], [27, 31], [28, 32]];
  const HIGHLIGHT = { knee_lift: [25, 26, 15, 16], cross_touch: [15, 16, 25, 26], arm_swing: [15, 16], reach: [15, 16], step_line: [27, 28], weight_shift: [23, 24] };

  const vis = (P, ids) => ids.every(i => P[i] && (P[i].visibility === undefined || P[i].visibility > 0.5));
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const deg = r => r * 180 / Math.PI;
  function angAt(a, b, c) {                        // angle at b (degrees)
    const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
    const d = (v1.x * v2.x + v1.y * v2.y) / ((Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y)) || 1);
    return deg(Math.acos(Math.max(-1, Math.min(1, d))));
  }
  // trunk lean: hip-mid to shoulder-mid line vs vertical
  const trunkLean = P => { const s = mid(P[11], P[12]), h = mid(P[23], P[24]); return deg(Math.atan2(Math.abs(s.x - h.x), h.y - s.y)); };
  const facingSign = P => Math.sign(P[0].x - mid(P[11], P[12]).x) || 1;

  /* ---------------- checkers ----------------
     step(P, t, out): set out.rep = { amp } when a repetition is completed, out.msg for feedback,
     push drawing targets to out.targets: {kind:'hline', y} | {kind:'vline', x} | {kind:'star', x, y} */
  const CHECKERS = {

    // E1 Cross march. Standing: thigh ratio r <= 0.5 (about 60 deg hip flexion, 2-minute step test height).
    // Seated: knee rises >= 0.3 thigh length. Opposite wrist peak within 15% of the step cycle.
    knee_lift(o) {
      const L = [{ h: 23, k: 25, w: 16 }, { h: 24, k: 26, w: 15 }];
      const S = L.map(() => ({ ref: 0, rest: 0, len: 0, active: false, ext: 0, tExt: 0 }));
      const wr = { 15: [], 16: [] };
      let repTimes = [];
      return {
        need: [23, 24, 25, 26],
        step(P, t, out) {
          if (o.arm) [15, 16].forEach(w => {
            if (vis(P, [w])) { wr[w].push({ t, y: P[w].y }); while (wr[w].length && wr[w][0].t < t - 4) wr[w].shift(); }
          });
          const repDone = (i, tk) => {
            repTimes.push(tk); if (repTimes.length > 7) repTimes.shift();
            if (!o.arm) return;
            let cyc = o.cycleSec;
            if (!cyc && repTimes.length >= 3) {
              let s = 0; for (let k = 1; k < repTimes.length; k++) s += repTimes[k] - repTimes[k - 1];
              cyc = 2 * s / (repTimes.length - 1);
            }
            cyc = cyc || 1.4;
            const hist = wr[L[i].w].filter(p => p.t >= tk - cyc / 2);
            if (hist.length < 3) return;
            let top = hist[0]; hist.forEach(p => { if (p.y < top.y) top = p; });
            if (Math.abs(top.t - tk) > 0.15 * cyc) out.msg = 'together';
          };
          L.forEach((g, i) => {
            const hip = P[g.h], knee = P[g.k], s = S[i];
            s.len = Math.max(s.len * 0.999, dist(hip, knee));
            if (!o.seated) {
              const d = knee.y - hip.y;
              s.ref = Math.max(s.ref * 0.999, d);
              const r = d / (s.ref || 1);
              if (o.line && i === 0) out.targets.push({ kind: 'hline', y: hip.y + 0.5 * s.ref });
              if (!s.active && r < 0.85) { s.active = true; s.ext = r; s.tExt = t; }
              if (s.active) {
                if (r < s.ext) { s.ext = r; s.tExt = t; }
                if (r > 0.9) {
                  s.active = false;
                  if (s.ext <= 0.5) { out.rep = { amp: 1 - s.ext }; repDone(i, s.tExt); }
                  else out.msg = 'higher';
                }
              }
            } else {
              s.rest = Math.max(s.rest * 0.9995, knee.y);
              const rise = (s.rest - knee.y) / (s.len || 1);
              if (o.line && i === 0) out.targets.push({ kind: 'hline', y: s.rest - 0.3 * s.len });
              if (!s.active && rise > 0.08) { s.active = true; s.ext = rise; s.tExt = t; }
              if (s.active) {
                if (rise > s.ext) { s.ext = rise; s.tExt = t; }
                if (rise < 0.05) {
                  s.active = false;
                  if (s.ext >= 0.3) { out.rep = { amp: s.ext }; repDone(i, s.tExt); }
                  else out.msg = 'higher';
                }
              }
            }
          });
        },
        reset() { S.forEach(s => { s.active = false; }); repTimes = []; }
      };
    },

    // E2 Seated cross touch: wrist to opposite knee < 0.15 torso length; sit up (< 15 deg) between touches
    cross_touch() {
      let armed = true, minD = 9, leaning = false;
      return {
        need: [11, 12, 15, 16, 23, 24, 25, 26],
        step(P, t, out) {
          const torso = dist(mid(P[11], P[12]), mid(P[23], P[24])) || 1;
          const d = Math.min(dist(P[15], P[26]), dist(P[16], P[25])) / torso;
          const lean = trunkLean(P);
          if (armed) {
            minD = Math.min(minD, d);
            if (d < 0.15) { out.rep = { amp: null }; armed = false; }
            else if (lean > 15) leaning = true;
            else if (leaning && lean < 10) { leaning = false; if (minD < 0.4) out.msg = 'reach_knee'; minD = 9; }
          } else if (d > 0.4) {
            if (lean < 15) { armed = true; minD = 9; leaning = false; } else out.msg = 'sit_up';
          }
        },
        reset() { armed = true; minD = 9; }
      };
    },

    // E3 Big arm swings (side view): forward shoulder angle >= target - 10 deg, backward >= target - 5, elbow >= 150
    arm_swing(o) {
      const fwdT = o.fwd || 60, backT = o.back || 20;
      let ph = 0, ext = 0, elbowAt = 180;
      return {
        need: [0, 11, 12, 23, 24],
        step(P, t, out) {
          const torso = dist(mid(P[11], P[12]), mid(P[23], P[24])) || 1;
          if (Math.abs(P[11].x - P[12].x) / torso > 0.45) { out.msg = 'turn_side'; return; }
          const right = (P[16].visibility || 0) > (P[15].visibility || 0);
          const S = right ? 12 : 11, E = right ? 14 : 13, W = right ? 16 : 15, H = right ? 24 : 23;
          if (!vis(P, [S, E, W, H])) { out.msg = 'step_back'; return; }
          const f = facingSign(P);
          const down = { x: P[H].x - P[S].x, y: P[H].y - P[S].y };
          const arm = { x: P[W].x - P[S].x, y: P[W].y - P[S].y };
          const a = angAt(P[H], P[S], P[W]);
          const cross = down.x * arm.y - down.y * arm.x;
          const sa = cross * f < 0 ? a : -a;               // + forward, - backward
          const elbow = angAt(P[S], P[E], P[W]);
          // target point on the forward arc
          const len = Math.hypot(arm.x, arm.y), dn = Math.hypot(down.x, down.y) || 1;
          const th = fwdT * Math.PI / 180, ux = down.x / dn, uy = down.y / dn;
          const cand = [1, -1].map(k => ({ x: ux * Math.cos(k * th) - uy * Math.sin(k * th), y: ux * Math.sin(k * th) + uy * Math.cos(k * th) }));
          const fw = cand.find(c => (down.x * c.y - down.y * c.x) * f < 0) || cand[0];
          out.targets.push({ kind: 'star', x: P[S].x + fw.x * len, y: P[S].y + fw.y * len });

          if (ph === 0) {
            if (sa > 15) { ph = 1; ext = sa; elbowAt = elbow; }
            else if (sa < -10) { ph = -1; ext = sa; }
          } else if (ph === 1) {
            if (sa > ext) { ext = sa; elbowAt = elbow; }
            if (sa < 5) {
              ph = 0;
              if (ext >= fwdT - 10) { out.rep = { amp: ext }; if (elbowAt < 150) out.msg = 'straight_arm'; }
              else out.msg = 'bigger';
            }
          } else {
            if (sa < ext) ext = sa;
            if (sa > -3) { ph = 0; if (-ext >= backT - 5) out.rep = { amp: null }; else out.msg = 'back'; }
          }
        },
        reset() { ph = 0; }
      };
    },

    // E4 Reach for the shelf: wrist height above shoulder >= -cos(star - 15 deg) x arm length, elbow >= 150, lean < 15, hold 2 s
    reach(o) {
      const star = o.star || 120;
      const need = -Math.cos((star - 15) * Math.PI / 180);
      const starH = -Math.cos(star * Math.PI / 180);
      const A = [{ len: 0, armed: true, hold: null }, { len: 0, armed: true, hold: null }];
      return {
        need: [11, 12, 13, 14, 15, 16, 23, 24],
        step(P, t, out) {
          [[11, 13, 15], [12, 14, 16]].forEach(([S, E, W], i) => {
            const a = A[i];
            a.len = Math.max(a.len * 0.9995, dist(P[S], P[W]));
            const up = (P[S].y - P[W].y) / (a.len || 1);
            out.targets.push({ kind: 'star', x: P[S].x, y: P[S].y - starH * a.len });
            const elbow = angAt(P[S], P[E], P[W]);
            if (a.armed && up >= need) {
              if (trunkLean(P) > 15) { out.msg = 'no_lean'; a.hold = null; return; }
              if (elbow < 150) { out.msg = 'straight_arm'; a.hold = null; return; }
              if (a.hold === null) a.hold = t;
              out.msg = 'hold';
              if (t - a.hold >= 2) { out.rep = { amp: up }; a.armed = false; a.hold = null; out.msg = ''; }
            } else if (a.armed && up > 0) { a.hold = null; if (!out.msg) out.msg = 'star'; }
            else if (!a.armed && up < 0) a.armed = true;
          });
        },
        reset() { A.forEach(a => { a.armed = true; a.hold = null; }); }
      };
    },

    // E5 Step to the line (side view): ankle forward displacement >= line x leg length; knee >= 160 deg at landing
    step_line(o) {
      const lineFrac = o.line || 0.4;
      let baseX = null, legLen = 0, moveAt = null;
      const act = [false, false], ext = [0, 0], knee = [180, 180];
      return {
        need: [0, 11, 12, 23, 24, 25, 26, 27, 28],
        step(P, t, out) {
          const f = facingSign(P);
          legLen = Math.max(legLen * 0.9995, dist(P[23], P[27]), dist(P[24], P[28]));
          const ax = [P[27].x, P[28].x];
          if (baseX === null) baseX = (ax[0] + ax[1]) / 2;
          if (!act[0] && !act[1] && Math.abs(ax[0] - ax[1]) < 0.05 * legLen) baseX = baseX * 0.95 + 0.05 * (ax[0] + ax[1]) / 2;
          out.targets.push({ kind: 'vline', x: baseX + f * lineFrac * legLen });
          [0, 1].forEach(i => {
            const H = i ? 24 : 23, K = i ? 26 : 25, An = i ? 28 : 27;
            const d = (ax[i] - baseX) * f / (legLen || 1);
            if (!act[i] && d > 0.15) { act[i] = true; ext[i] = d; knee[i] = angAt(P[H], P[K], P[An]); if (moveAt === null) moveAt = t; }
            if (act[i]) {
              if (d > ext[i]) { ext[i] = d; knee[i] = angAt(P[H], P[K], P[An]); }
              if (d < 0.08) {
                act[i] = false;
                if (ext[i] >= lineFrac) { out.rep = { amp: ext[i] }; if (knee[i] < 160) out.msg = 'straight_leg'; }
                else out.msg = 'big_step';
              }
            }
          });
          if (moveAt !== null) out.moveAt = moveAt;
        },
        mark() { moveAt = null; },
        reset() { moveAt = null; }
      };
    },

    // E6 Weight shift then step (front view): hip midpoint shift >= 0.3 shoulder width each side; after GO, first knee lift
    weight_shift() {
      let center = null, side = 0, rocks = 0, exc = 0, lastSign = 0, go = false, goT = 0;
      const ref = [0, 0];
      return {
        need: [11, 12, 23, 24, 25, 26],
        step(P, t, out) {
          const hm = mid(P[23], P[24]);
          const shW = Math.abs(P[11].x - P[12].x) || 0.1;
          if (center === null) center = hm.x;
          const s = (hm.x - center) / shW;
          [[23, 25], [24, 26]].forEach(([h, k], i) => { ref[i] = Math.max(ref[i] * 0.999, P[k].y - P[h].y); });
          if (!go) {
            if (s > 0.3 && side !== 1) { side = 1; rocks++; }
            if (s < -0.3 && side !== -1) { side = -1; rocks++; }
            if (Math.abs(s) > 0.05) {
              const sg = Math.sign(s);
              if (lastSign && sg !== lastSign) { if (exc > 0.12 && exc < 0.3) out.msg = 'rock'; exc = 0; }
              lastSign = sg; exc = Math.max(exc, Math.abs(s));
            }
            if (Math.abs(s) < 0.08 && rocks === 0) center = center * 0.97 + 0.03 * hm.x;
          } else {
            const lifted = [[23, 25], [24, 26]].some(([h, k], i) => (P[k].y - P[h].y) / (ref[i] || 1) < 0.85);
            if (lifted) { out.rep = { amp: null }; out.startTime = t - goT; go = false; rocks = 0; side = 0; center = null; }
          }
          out.rocks = rocks;
        },
        mark(t) { go = true; goT = t; },
        reset() { go = false; rocks = 0; side = 0; center = null; }
      };
    }
  };

  /* ---------------- common wrapper: decrement rule + trunk-lean safety ---------------- */
  function makeChecker(type, opts) {
    opts = opts || {};
    const C = CHECKERS[type] ? CHECKERS[type](opts) : null;
    const st = { reps: 0, amps: [], leanSince: null, lastT: 0 };
    return {
      update(P, t) {
        st.lastT = t;
        const out = { reps: st.reps, msg: '', targets: [] };
        if (!C) { out.msg = vis(P, [11, 12, 23, 24]) ? '' : 'step_back'; return out; }
        if (!vis(P, C.need)) { out.msg = 'step_back'; return out; }
        C.step(P, t, out);
        if (out.rep) {
          st.reps++;
          const a = out.rep.amp;
          if (a !== null && a !== undefined) {
            st.amps.push(a);
            if (st.amps.length > 3) {
              const base = (st.amps[0] + st.amps[1] + st.amps[2]) / 3;
              if (a < 0.8 * base) { out.msg = 'bigger'; out.decrement = true; }   // sequence effect rule
            }
          }
          if (!out.msg) out.msg = 'good';
        }
        if (opts.standing && vis(P, [11, 12, 23, 24])) {
          if (trunkLean(P) > 20) {
            if (st.leanSince === null) st.leanSince = t;
            if (t - st.leanSince > 1) { out.msg = 'lean'; out.leanAlert = true; }
          } else st.leanSince = null;
        }
        out.reps = st.reps;
        return out;
      },
      mark() { if (C && C.mark) C.mark(st.lastT); },
      reset() { st.reps = 0; st.amps = []; if (C && C.reset) C.reset(); }
    };
  }

  function draw(canvas, lm, type, targets, aspect) {
    const c = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
    c.clearRect(0, 0, w, h);
    (targets || []).forEach(tg => {
      c.save();
      c.strokeStyle = '#f2a93b'; c.fillStyle = '#f2a93b'; c.lineWidth = Math.max(4, w / 120);
      if (tg.kind === 'hline') { c.setLineDash([w / 40, w / 60]); c.beginPath(); c.moveTo(0, tg.y * h); c.lineTo(w, tg.y * h); c.stroke(); }
      if (tg.kind === 'vline') { const x = tg.x / aspect * w; c.setLineDash([w / 40, w / 60]); c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
      if (tg.kind === 'star') {
        const x = tg.x / aspect * w, y = tg.y * h, r = w / 30;
        c.beginPath();
        for (let k = 0; k < 10; k++) { const rr = k % 2 ? r / 2.2 : r, a = -Math.PI / 2 + k * Math.PI / 5; c.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a)); }
        c.closePath(); c.fill();
      }
      c.restore();
    });
    if (!lm) return;
    c.lineWidth = Math.max(3, w / 160);
    c.strokeStyle = 'rgba(255,255,255,0.9)';
    CONNECTIONS.forEach(([a, b]) => {
      if (!vis(lm, [a, b])) return;
      c.beginPath(); c.moveTo(lm[a].x * w, lm[a].y * h); c.lineTo(lm[b].x * w, lm[b].y * h); c.stroke();
    });
    const hi = HIGHLIGHT[type] || [];
    lm.forEach((p, i) => {
      if (i < 11 && i !== 0) return;
      if (!vis(lm, [i])) return;
      const big = hi.includes(i);
      c.beginPath();
      c.arc(p.x * w, p.y * h, big ? w / 45 : w / 90, 0, Math.PI * 2);
      c.fillStyle = big ? '#f2a93b' : '#2fa39d';
      c.fill();
    });
  }

  NC.camera = {
    landmarker: null, stream: null, running: false, checker: null, type: null,

    async load(onStatus) {
      if (this.landmarker) return;
      onStatus && onStatus('Loading body tracking...');
      const vision = await import(NC.config.MEDIAPIPE_CDN + '/vision_bundle.mjs');
      const fileset = await vision.FilesetResolver.forVisionTasks(NC.config.MEDIAPIPE_CDN + '/wasm');
      const mk = delegate => vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: NC.config.POSE_MODEL, delegate }, runningMode: 'VIDEO', numPoses: 1
      });
      try { this.landmarker = await mk('GPU'); } catch (e) { this.landmarker = await mk('CPU'); }
    },

    setChecker(type, opts) { this.type = type; this.checker = makeChecker(type, opts); },
    markCue() { if (this.checker) this.checker.mark(); },

    // onUpdate(out): out = { reps, msg, targets, rep?, leanAlert?, rocks?, startTime?, moveAt? }
    async start(video, canvas, type, opts, onUpdate, onStatus) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
        throw new Error('Camera is not available. Open the app from https or localhost.');
      this.stop();
      onStatus && onStatus('Starting camera...');
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      video.srcObject = this.stream;
      await video.play();
      await this.load(onStatus);
      onStatus && onStatus('');
      this.setChecker(type, opts);
      this.running = true;
      let lastTime = -1;
      const loop = () => {
        if (!this.running) return;
        if (video.readyState >= 2 && video.currentTime !== lastTime) {
          lastTime = video.currentTime;
          if (canvas.width !== video.videoWidth) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
          const aspect = video.videoWidth / video.videoHeight;
          const res = this.landmarker.detectForVideo(video, performance.now());
          const lm = res.landmarks && res.landmarks[0];
          let out = { reps: null, msg: 'no_person', targets: [] };
          if (lm) {
            const P = lm.map(p => ({ x: p.x * aspect, y: p.y, visibility: p.visibility }));
            out = this.checker.update(P, performance.now() / 1000);
          }
          draw(canvas, lm, this.type, out.targets, aspect);
          onUpdate && onUpdate(out);
        }
        requestAnimationFrame(loop);
      };
      loop();
    },

    stop() {
      this.running = false;
      if (this.stream) this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    },

    _test: { makeChecker, trunkLean, angAt }     // for offline testing
  };
})();
