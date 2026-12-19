/* Problems P1-P5 -> simple explanations -> exercises E1-E7 (NeuroCoord-PD Exercise Guide).
   Each exercise: dose (sets x reps), short instructions, camera checker + options, stick-figure frames.
   NOTE: prototype exercises; a physiotherapist should review them before use with patients. */
(function () {

  const PROBLEMS = {
    good: { title: 'Your walking looks good today!', text: 'Keep it up. Do your daily practice to stay strong.', tone: 'good' },
    reduced_arm_swing: { code: 'P2', title: 'Your arms are not swinging enough.', text: 'Big arm movements help your balance. Let us practise them.', tone: 'warn' },
    arm_leg_desync: { code: 'P1', title: 'Your arm and leg are out of rhythm.', text: 'Your arm should swing with the opposite leg. Let us practise them together.', tone: 'warn' },
    short_steps: { code: 'P3', title: 'Your steps are small.', text: 'Bigger steps help you walk safely. Let us practise lifting your legs.', tone: 'warn' },
    irregular_rhythm: { code: 'P4', title: 'Your steps are uneven.', text: 'A steady beat will help you keep an even rhythm.', tone: 'warn' },
    start_hesitation: { code: 'P5', title: 'You take time to start walking.', text: 'Rocking your weight first helps you start. Let us practise.', tone: 'warn' }
  };

  const SAFETY = 'Stand next to a sturdy chair. Stop if you feel dizzy or have pain.';

  /* ---------- stick figure poses ----------
     Side view: angles in degrees from straight down, positive = forward.
     la/ra = far/near arm, lt/ls = far thigh/shin, rt/rs = near thigh/shin.
     Front view: { front: true, shift, lift } */
  const STAND = { la: 0, ra: 0, lt: 0, ls: 0, rt: 0, rs: 0 };
  const P = o => Object.assign({}, STAND, o);
  const SEAT = { seated: true, lt: 90, ls: 0, rt: 90, rs: 0 };
  const PS = o => P(Object.assign({}, SEAT, o));

  const LIBRARY = {
    E1: {
      title: 'Cross march',
      why: 'Lift your knees high and swing the opposite arm.',
      view: 'front', camera: 'knee_lift', standing: true, seatedOk: true,
      sets: 2, reps: 20, repLabel: 'steps',
      defaults: { seated: false, arm: true, line: false, beat: 'steady', tempo: 1.0, stop: false },
      subtitle(s) {
        const p = [s.seated ? 'seated' : 'standing'];
        if (s.arm) p.push('opposite arm');
        if (s.line) p.push('knee line');
        if (s.beat === 'steady') p.push('steady beat'); else if (s.beat === 'slowing') p.push('slowing beat');
        if (s.stop) p.push('stop signal');
        return p.join(' · ');
      },
      steps(s) {
        const out = s.seated ? ['Sit tall on a chair.'] : ['Hold the chair with one hand.', 'Stand up tall.'];
        out.push(s.line ? 'Lift your right knee to the line.' : 'Lift your right knee high.');
        if (s.arm) out.push(s.seated ? 'Swing your left arm forward at the same time.' : 'Swing your free arm forward at the same time.');
        out.push('Put your foot down.');
        out.push('Lift your left knee.' + (s.beat === 'off' ? ' Keep going.' : ' Keep going with the beat.'));
        if (s.stop) out.push('When you see STOP, stop. Start again on GO.');
        return out;
      },
      frames(s) {
        if (s.seated) return [PS({ rt: 70, rs: 10, la: s.arm ? 55 : 0, ra: 0 }), PS({ lt: 70, ls: 10, ra: s.arm ? 55 : 0, la: 0 })];
        return [P({ rt: 85, rs: 0, la: s.arm ? 60 : 0, ra: s.arm ? -30 : 0 }), P({ lt: 85, ls: 0, ra: s.arm ? 60 : 0, la: s.arm ? -30 : 0 })];
      }
    },
    E2: {
      title: 'Seated cross touch',
      why: 'Safe way to practise arm and opposite leg together.',
      view: 'front', camera: 'cross_touch', standing: false,
      sets: 2, reps: 10, repLabel: 'touches', bpm: 50,
      steps: () => ['Sit on a chair.', 'Touch your right hand to your left knee.', 'Sit up tall.', 'Touch your left hand to your right knee.', 'Go slowly with the beat.'],
      frames: () => [PS({ rt: 75, rs: 10, la: 45, ra: 0, lean: 15 }), PS({ lt: 75, ls: 10, ra: 45, la: 0, lean: 15 })]
    },
    E3: {
      title: 'Big arm swings',
      why: 'Makes your arm swing bigger.',
      view: 'side', camera: 'arm_swing', standing: true, seatedOk: true,
      sets: 2, reps: 10, repLabel: 'swings', bpm: 50,
      opts: { fwd: 60, back: 20 },
      steps: () => ['Sit or stand tall.', 'Swing one arm forward. Reach the line.', 'Swing the other arm back.', 'Make it big.', 'Keep going.'],
      frames: () => [P({ ra: 90, la: -35 }), P({ ra: -35, la: 90 })]
    },
    E4: {
      title: 'Reach for the shelf',
      why: 'Stretches your arms up high.',
      view: 'front', camera: 'reach', standing: true, seatedOk: true,
      sets: 2, reps: 16, repLabel: 'reaches (8 each arm)',
      opts: { star: 120 },
      steps: () => ['Sit or stand tall.', 'Look at the star.', 'Reach one arm up to the star.', 'Hold it there.', 'Bring it down slowly. Now the other arm.'],
      frames: () => [P({ ra: 5, la: 5 }), P({ ra: 150, la: 5 })]
    },
    E5: {
      title: 'Step to the line',
      why: 'Helps you take bigger steps.',
      view: 'side', camera: 'step_line', standing: true,
      sets: 2, reps: 8, repLabel: 'steps',
      defaults: { countdown: false },
      opts: { line: 0.4 },
      subtitle: s => (s.countdown ? 'with countdown' : ''),
      steps: s => ['Hold the chair.', s.countdown ? 'Wait for "Go".' : 'Stand tall.', 'Step one foot forward over the line.', 'Bring it back.', 'Switch feet.'],
      frames: () => [P({ rt: 35, rs: 25, lt: -8, ls: -8, la: 30, ra: -20 }), P({})],
      cue: s => (s.countdown ? 'countdown' : null)
    },
    E6: {
      title: 'Weight shift then step',
      why: 'Rocking your weight first helps you start walking.',
      view: 'front', camera: 'weight_shift', standing: true,
      sets: 2, reps: 5, repLabel: 'starts',
      steps: () => ['Hold the chair.', 'Rock to the left.', 'Rock to the right.', 'Rock again.', 'When you see "Go", take one step.'],
      frames: () => [{ front: true, shift: -12 }, { front: true, shift: 12 }],
      cue: () => 'rock_go'
    },
    E7: {
      title: 'Seated heel and toe lifts',
      why: 'Warm-up for your ankles.',
      view: null, camera: null, standing: false,
      sets: 2, reps: 10, setLabels: ['heel lifts', 'toe lifts'], repLabel: 'lifts',
      steps: () => ['Sit tall on a chair.', 'Keep your feet flat.', 'Lift your heels. Put them down.', 'Lift your toes. Put them down.', 'Keep going.'],
      frames: () => [PS({}), PS({ ls: -12, rs: -12 })]
    }
  };

  // Problem -> exercises (with settings). E7 warm-up is added at the start of every session.
  const PLAN = {
    arm_leg_desync: [{ id: 'E1', s: { arm: true, beat: 'steady', tempo: 1.0 } }, { id: 'E2' }],
    reduced_arm_swing: [{ id: 'E3' }, { id: 'E4' }],
    short_steps: [{ id: 'E1', s: { arm: false, line: true, beat: 'steady', tempo: 0.9 } }, { id: 'E5' }],
    irregular_rhythm: [{ id: 'E1', s: { arm: true, beat: 'steady', tempo: 0.9 } }, { id: 'E1', s: { arm: true, beat: 'slowing', tempo: 1.0, stop: true } }],
    start_hesitation: [{ id: 'E6' }, { id: 'E5', s: { countdown: true } }],
    good: [{ id: 'E1', s: { arm: true, beat: 'steady', tempo: 1.0 } }, { id: 'E3' }]
  };

  /* ---------- build a ready-to-play exercise ---------- */
  function make(id, s) {
    const L = LIBRARY[id];
    if (!L) return null;
    const settings = Object.assign({}, L.defaults || {}, s || {});
    const ex = Object.assign({}, L, {
      id,
      code: id,
      settings,
      subtitleText: L.subtitle ? L.subtitle(settings) : '',
      stepList: L.steps(settings),
      frameList: L.frames(settings),
      cueType: L.cue ? L.cue(settings) : null
    });
    ex.refresh = function () {          // call after changing settings (e.g. switch to seated)
      this.subtitleText = L.subtitle ? L.subtitle(this.settings) : '';
      this.stepList = L.steps(this.settings);
      this.frameList = L.frames(this.settings);
    };
    return ex;
  }

  function session(problemId) {
    return [make('E7')].concat((PLAN[problemId] || PLAN.good).map(p => make(p.id, p.s)));
  }

  /* ---------- stick figure drawing ---------- */
  function seg(x, y, angleDeg, len) {
    const r = angleDeg * Math.PI / 180;
    return [x + len * Math.sin(r), y + len * Math.cos(r)];
  }
  const line = (a, b, cls) => `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" class="${cls}"/>`;

  function poseSide(p) {
    const hip = [95, p.seated ? 150 : 108];
    const lean = p.lean || 0;
    const sh = seg(hip[0], hip[1], 180 - lean, 56);
    const head = seg(sh[0], sh[1], 180 - lean, 20);
    const leg = (t, s, cls) => { const k = seg(hip[0], hip[1], t, 44); const f = seg(k[0], k[1], s, 44); return line(hip, k, cls) + line(k, f, cls); };
    const arm = (a, cls) => { const e = seg(sh[0], sh[1], a * 0.9, 26); const h = seg(e[0], e[1], a, 26); return line(sh, e, cls) + line(e, h, cls); };
    const chair = p.seated ? '<path d="M60 152 H125 M68 152 V196 M118 152 V196 M62 152 V90" class="chair"/>' : '';
    return chair + leg(p.lt, p.ls, 'limb far') + arm(p.la, 'limb far') + line(hip, sh, 'limb body') +
      leg(p.rt, p.rs, 'limb near') + arm(p.ra, 'limb near') +
      `<circle cx="${head[0].toFixed(1)}" cy="${head[1].toFixed(1)}" r="14" class="head"/>`;
  }

  function poseFront(p) {
    const s = p.shift || 0;
    const hip = [100 + s, 110], sh = [100 + s * 0.5, 54], head = [100 + s * 0.4, 34];
    const hl = [hip[0] - 14, hip[1]], hr = [hip[0] + 14, hip[1]];
    const sl = [sh[0] - 22, sh[1]], sr = [sh[0] + 22, sh[1]];
    return line(hl, [80, 196], 'limb near') + line(hr, [120, 196], 'limb near') +
      line(hl, hr, 'limb body') + line(sl, sr, 'limb body') + line(sh, [hip[0], hip[1]], 'limb body') +
      line(sl, [sl[0] - 6, 108], 'limb near') + line(sr, [sr[0] + 6, 108], 'limb near') +
      `<circle cx="${head[0]}" cy="${head[1]}" r="14" class="head"/>` +
      `<path d="M100 200 V176" class="axis"/>`;
  }

  const pose = p => (p.front ? poseFront(p) : poseSide(p));

  function figure(ex) {
    const [a, b] = ex.frameList || ex.frames(ex.settings || {});
    return `<svg viewBox="0 0 200 205" class="figure" role="img" aria-label="${ex.title}">
      <line x1="10" y1="197" x2="190" y2="197" class="ground"/>
      <g class="frame-a">${pose(a)}</g>
      <g class="frame-b">${pose(b)}</g>
    </svg>`;
  }

  NC.exercises = { PROBLEMS, LIBRARY, PLAN, SAFETY, make, session, figure };
})();
