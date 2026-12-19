/* =====================================================================
   SIGNAL PROCESSING MODULE  (follows "How the IMUs detect each problem"
   in the NeuroCoord-PD Exercise Guide). Your friend can replace or refine
   any function here; the app only uses the outputs described below.
   =====================================================================

   analyze(data, fs)            walking check, problems P1 to P4
     data = { wrist: [sample], shank: [sample] }, sample = { t, rt, ax, ay, az (g), gx, gy, gz (deg/s) }
     returns { ok, problem, problems: [{ id, code, severity }], metrics, notes }

   startDelay(samples, cueRt)   first-step test, one trial: ms from GO to first shank swing (or null)
   analyzeStart(delays, baseline) first-step test, problem P5

   Problem ids: 'reduced_arm_swing' (P2), 'arm_leg_desync' (P1), 'short_steps' (P3),
                'irregular_rhythm' (P4), 'start_hesitation' (P5), 'good'
   ===================================================================== */
(function () {
  // Reference values. "design" = prototype value to be set from healthy-volunteer pilot data.
  const R = {
    minSeconds: 10,
    armAmpMin: 20,        // deg, arm swing range per stride (design)
    decrementMin: 0.8,    // last third / first third (sequence effect)
    phaseMax: 30,         // deg from in-phase (design)
    phaseSdMax: 20,       // deg, stride-to-stride SD of phase (design)
    legPeakRef: 230,      // deg/s, healthy reference mid-swing shank speed (design, set from pilot)
    legRatioMin: 0.8,     // fraction of reference (design)
    strideCvMax: 2.4,     // % (Konig et al. 2016)
    swingOnset: 50,       // deg/s, first swing after GO (design)
    startRefMs: 700,      // ms, used only when the patient has no baseline yet (design)
    startSlower: 1.2      // 20% slower than own baseline (design)
  };

  const CODES = { reduced_arm_swing: 'P2', arm_leg_desync: 'P1', short_steps: 'P3', irregular_rhythm: 'P4', start_hesitation: 'P5' };

  const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
  const std = a => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / a.length); };
  const round = (x, d) => +x.toFixed(d || 0);

  function smooth(a, w) {
    const h = Math.floor(w / 2), out = new Array(a.length);
    for (let i = 0; i < a.length; i++) {
      let s = 0, c = 0;
      for (let j = i - h; j <= i + h; j++) if (j >= 0 && j < a.length) { s += a[j]; c++; }
      out[i] = s / c;
    }
    return out;
  }

  // Step 1-2: remove offset, project the 3-axis gyroscope on its main swing direction (PCA)
  function swingAxis(samples) {
    const X = samples.map(s => [s.gx, s.gy, s.gz]);
    const m = [0, 1, 2].map(k => mean(X.map(r => r[k])));
    const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    X.forEach(r => { for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += (r[i] - m[i]) * (r[j] - m[j]); });
    let v = [1, 1, 1];
    for (let it = 0; it < 50; it++) {          // power iteration -> first principal component
      const w = [0, 1, 2].map(i => C[i][0] * v[0] + C[i][1] * v[1] + C[i][2] * v[2]);
      const n = Math.hypot(w[0], w[1], w[2]) || 1;
      v = w.map(x => x / n);
    }
    let sig = X.map(r => (r[0] - m[0]) * v[0] + (r[1] - m[1]) * v[1] + (r[2] - m[2]) * v[2]);
    // the mid-swing peak is the largest excursion: make it positive
    if (Math.abs(Math.min(...sig)) > Math.abs(Math.max(...sig))) sig = sig.map(x => -x);
    return sig;
  }

  function findPeaks(sig, fs, minDistSec, k) {
    const thr = mean(sig) + (k === undefined ? 0.5 : k) * std(sig), minDist = Math.round(minDistSec * fs), idx = [];
    for (let i = 1; i < sig.length - 1; i++) {
      if (sig[i] > thr && sig[i] >= sig[i - 1] && sig[i] > sig[i + 1]) {
        const last = idx[idx.length - 1];
        if (last !== undefined && i - last < minDist) { if (sig[i] > sig[last]) idx[idx.length - 1] = i; }
        else idx.push(i);
      }
    }
    return idx;
  }

  const thirdsRatio = a => {
    const n = Math.floor(a.length / 3);
    if (n < 2) return 1;
    return mean(a.slice(-n)) / mean(a.slice(0, n));
  };

  // arm swing range per stride: integrate gyro to angle, remove drift inside the window, take max - min
  function swingRange(sig, a, b, fs) {
    let ang = 0; const seg = [];
    for (let i = a; i < b; i++) { ang += sig[i] / fs; seg.push(ang); }
    const n = seg.length, slope = (seg[n - 1] - seg[0]) / Math.max(1, n - 1);
    const d = seg.map((y, i) => y - slope * i);
    return Math.max(...d) - Math.min(...d);
  }

  function phasesFor(wrist, peaks) {
    const out = [];
    for (let i = 0; i < peaks.length - 1; i++) {
      const T = peaks[i + 1] - peaks[i], ts = peaks[i];
      const a = Math.max(0, ts - Math.floor(T / 2)), b = Math.min(wrist.length, ts + Math.floor(T / 2));
      let best = a;
      for (let j = a; j < b; j++) if (wrist[j] > wrist[best]) best = j;
      let ph = (best - ts) / T * 360;
      if (ph > 180) ph -= 360; if (ph < -180) ph += 360;
      out.push(ph);
    }
    return out;
  }

  function analyze(data, fs) {
    const w = data.wrist || [], s = data.shank || [];
    const n = Math.min(w.length, s.length);
    if (n < fs * R.minSeconds) return { ok: false, error: 'Not enough walking data. Please walk a little longer.' };

    const wrist = smooth(swingAxis(w.slice(-n)), 5);
    const shank = smooth(swingAxis(s.slice(-n)), 5);

    // Step 4: strides from shank mid-swing peaks
    const peaks = findPeaks(shank, fs, 0.5);
    if (peaks.length < 6) return { ok: false, error: 'I could not find enough steps. Please walk at your normal speed.' };
    const strides = [];
    for (let i = 1; i < peaks.length; i++) strides.push((peaks[i] - peaks[i - 1]) / fs);
    const strideTime = mean(strides);
    const strideCv = std(strides) / strideTime * 100;

    // P2 arm movement
    const armAmps = [];
    for (let i = 0; i < peaks.length - 1; i++) armAmps.push(swingRange(wrist, peaks[i], peaks[i + 1], fs));
    const armAmp = mean(armAmps), armDec = thirdsRatio(armAmps);
    const armPeakVel = mean(findPeaks(wrist, fs, 0.3).map(i => wrist[i]).concat([0]));

    // P1 coordination: relative phase of wrist peak vs opposite shank peak, per stride
    const wristPeaks = findPeaks(wrist, fs, 0.3).length;
    const freqRatio = wristPeaks / Math.max(1, peaks.length);
    let ph = phasesFor(wrist, peaks);
    const phFlip = phasesFor(wrist.map(x => -x), peaks);          // sensor may be worn the other way round
    if (mean(phFlip.map(Math.abs)) < mean(ph.map(Math.abs))) ph = phFlip;
    const phaseMean = mean(ph), phaseSd = std(ph);

    // P3 leg movement: mid-swing peak speed, swing time, excursion
    const legPeaks = peaks.map(i => shank[i]);
    const legPeak = mean(legPeaks), legDec = thirdsRatio(legPeaks);
    const swingTimes = [], excursions = [];
    for (let i = 0; i < peaks.length - 1; i++) {
      const T = peaks[i + 1] - peaks[i], pk = peaks[i];
      const a = Math.max(0, pk - Math.floor(0.4 * T)), b = Math.min(shank.length - 1, pk + Math.floor(0.4 * T));
      let to = a, ic = pk;
      for (let j = a; j <= pk; j++) if (shank[j] < shank[to]) to = j;      // toe-off: minimum before mid-swing
      for (let j = pk; j <= b; j++) if (shank[j] < shank[ic]) ic = j;      // heel strike: minimum after
      swingTimes.push((ic - to) / fs);
      let ex = 0; for (let j = to; j < ic; j++) ex += shank[j] / fs;
      excursions.push(ex);
    }

    const problems = [], notes = [];
    const sev = (bad) => (bad ? 'moderate' : 'mild');

    // order of checks: P2, P1, P3, P4
    const armLow = armAmp < R.armAmpMin;
    if (armLow || armDec < R.decrementMin)
      problems.push({ id: 'reduced_arm_swing', severity: sev(armAmp < R.armAmpMin * 0.6) });

    if (armLow) notes.push('Arm-leg coordination not measured: the arm swing is too small.');
    else if (freqRatio > 1.6) notes.push('Arm-leg coordination not measured: two arm swings per stride (slow walking).');
    else if (Math.abs(phaseMean) > R.phaseMax || phaseSd > R.phaseSdMax)
      problems.push({ id: 'arm_leg_desync', severity: sev(Math.abs(phaseMean) > R.phaseMax * 1.5) });

    const legRatio = legPeak / R.legPeakRef;
    if (legRatio < R.legRatioMin || legDec < R.decrementMin)
      problems.push({ id: 'short_steps', severity: sev(legRatio < R.legRatioMin * 0.6) });

    if (strideCv > R.strideCvMax)
      problems.push({ id: 'irregular_rhythm', severity: sev(strideCv > R.strideCvMax * 2) });
    if (strides.length < 25) notes.push('Fewer than 25 strides: rhythm (CV) result is less reliable.');

    problems.forEach(p => { p.code = CODES[p.id]; });

    return {
      ok: true,
      problem: problems.length ? problems[0].id : 'good',
      problems,
      notes,
      metrics: {
        'Strides': peaks.length - 1,
        'Stride time (s)': round(strideTime, 2),
        'Cadence (steps/min)': round(120 / strideTime),
        'P2 Arm swing range (deg)': round(armAmp, 1),
        'P2 Arm decrement (last/first third)': round(armDec, 2),
        'P2 Wrist peak speed (deg/s)': round(armPeakVel),
        'P1 Arm-leg phase (deg)': armLow ? 'not measured' : round(phaseMean, 1),
        'P1 Phase SD (deg)': armLow ? 'not measured' : round(phaseSd, 1),
        'P1 Arm swings per stride': round(freqRatio, 2),
        'P3 Shank mid-swing speed (deg/s)': round(legPeak),
        'P3 Speed vs reference': round(legRatio, 2),
        'P3 Leg decrement (last/first third)': round(legDec, 2),
        'P3 Swing time (s)': round(mean(swingTimes), 2),
        'P3 Shank excursion (deg)': round(mean(excursions), 1),
        'P4 Stride time CV (%)': round(strideCv, 1)
      },
      source: 'IMU pipeline v2 (thresholds marked design in the guide)'
    };
  }

  // P5, one trial: first time the shank gyro magnitude (offset removed) passes the onset threshold
  function startDelay(samples, cueRt) {
    const pre = samples.filter(s => s.rt < cueRt && s.rt > cueRt - 1500);
    const post = samples.filter(s => s.rt >= cueRt && s.rt < cueRt + 5000);
    if (pre.length < 10 || post.length < 10) return null;
    const off = ['gx', 'gy', 'gz'].map(k => mean(pre.map(s => s[k])));
    for (const s of post) {
      const m = Math.hypot(s.gx - off[0], s.gy - off[1], s.gz - off[2]);
      if (m > R.swingOnset) return Math.round(s.rt - cueRt);
    }
    return null;
  }

  function analyzeStart(delays, baselineMs) {
    const v = delays.filter(d => d !== null && d !== undefined);
    if (v.length < 3) return { ok: false, error: 'I could not see your first steps. Please try again.' };
    const m = mean(v);
    const ref = baselineMs ? baselineMs * R.startSlower : R.startRefMs;
    const slow = m > ref;
    return {
      ok: true,
      kind: 'start',
      problem: slow ? 'start_hesitation' : 'good',
      problems: slow ? [{ id: 'start_hesitation', code: 'P5', severity: m > ref * 1.5 ? 'moderate' : 'mild' }] : [],
      notes: baselineMs ? [] : ['No personal baseline yet: compared with the default reference. This result becomes the baseline.'],
      meanDelay: Math.round(m),
      metrics: {
        'Trials detected': v.length + ' of ' + delays.length,
        'P5 Mean delay GO to first swing (ms)': Math.round(m),
        'Fastest (ms)': Math.min(...v),
        'Slowest (ms)': Math.max(...v),
        'Compared with (ms)': Math.round(ref) + (baselineMs ? ' (own baseline +20%)' : ' (default reference)')
      },
      source: 'IMU first-step test'
    };
  }

  NC.analysis = { analyze, startDelay, analyzeStart, reference: R };
})();
