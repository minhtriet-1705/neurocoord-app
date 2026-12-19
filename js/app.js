/* NeuroCoord-PD: screens and user flow (v2, follows the Exercise Guide) */
(function () {
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const EX = NC.exercises;

  const S = {
    screen: 'home', stack: [],
    lastResult: null,                 // last walking check or first-step result
    cadence: 90,                      // steps/min from the last walking check (for the beat)
    session: [], idx: 0,              // current session and position
    ex: null, set: 1, reps: 0, total: 0, resting: false, finished: false,
    bpm: 0, bpm0: 0, stopped: false, stopTimer: null, restTimer: null,
    cueToken: 0, awaitingStep: false, cueRt: 0, cueLog: [], camStart: null,
    exStartRt: 0, checkRunning: false, startRunning: false, lastLean: 0
  };

  // restore last results from history
  (function restore() {
    const h = NC.history.load();
    const lastCheck = h.find(e => e.type === 'check');
    if (lastCheck && lastCheck.metrics && lastCheck.metrics['Cadence (steps/min)']) S.cadence = lastCheck.metrics['Cadence (steps/min)'];
    const last = h.find(e => e.type === 'check' || e.type === 'start');
    if (last) S.lastResult = { ok: true, problem: last.problem, problems: last.problems || [], metrics: last.metrics || {} };
  })();

  /* ---------------- navigation ---------------- */
  const onEnter = { home: renderHome, check: renderCheck, start: renderStart, exercises: renderExercises, history: renderHistory, sensors: renderStatus };

  function leave(screen) {
    if (screen === 'check') { S.checkRunning = false; resetCheckUI(); }
    if (screen === 'start') { S.startRunning = false; if (NC.sim.running) NC.sim.setStanding(false); }
    if (screen === 'player') stopPlayer();
    if (screen === 'camera') { NC.camera.stop(); $('#camToggle').textContent = 'Start camera'; }
    NC.audio.stopSpeaking();
  }

  function go(screen, opts) {
    if (screen === S.screen && !(opts && opts.force)) return;
    leave(S.screen);
    if (!(opts && opts.noPush)) S.stack.push(S.screen);
    if (screen === 'home') S.stack = [];
    S.screen = screen;
    $$('.screen').forEach(el => el.classList.toggle('active', el.dataset.screen === screen));
    $('#backBtn').hidden = screen === 'home';
    window.scrollTo(0, 0);
    if (onEnter[screen]) onEnter[screen]();
  }

  $('#backBtn').addEventListener('click', () => go(S.stack.pop() || 'home', { noPush: true }));
  document.addEventListener('click', e => { const t = e.target.closest('[data-go]'); if (t) go(t.dataset.go); });

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, 3500);
  }
  NC.bus.on('toast', toast);

  function banner(el, text, cls) {
    if (!text) { el.hidden = true; return; }
    el.hidden = false; el.textContent = text; el.className = 'banner ' + (cls || '');
  }

  /* ---------------- status ---------------- */
  function renderStatus() {
    const st = NC.store.status;
    $('#statusPills').innerHTML =
      `<span class="pill ${st.wrist.connected ? 'on' : ''}">Wrist</span><span class="pill ${st.shank.connected ? 'on' : ''}">Leg</span>`;
    $$('.sensor-card').forEach(card => {
      const s = st[card.dataset.role];
      const p = $('.s-status', card);
      p.textContent = s.connected ? `${s.name} · ${s.rate} samples/s` : 'Not connected';
      p.classList.toggle('on', s.connected);
      const b = $('.s-connect', card);
      b.textContent = s.connected ? 'Disconnect' : 'Connect';
      b.classList.toggle('primary', !s.connected);
      b.disabled = s.source === 'demo';
    });
    $('#demoToggle').textContent = NC.sim.running ? 'Stop demo' : 'Start demo';
    if (S.screen === 'check') $('#checkNeed').hidden = NC.store.bothConnected() || S.checkRunning;
    if (S.screen === 'start') $('#startNeed').hidden = st.shank.connected || S.startRunning;
  }
  NC.bus.on('status', renderStatus);

  /* ---------------- home ---------------- */
  function renderHome() {
    const h = new Date().getHours();
    $('#greeting').textContent = h < 12 ? 'Good morning!' : h < 18 ? 'Good afternoon!' : 'Good evening!';
  }

  /* ---------------- walking check (P1-P4) ---------------- */
  function resetCheckUI() {
    $('#countdown').textContent = NC.config.CHECK_SECONDS;
    $('#countdown').classList.remove('running');
    $('#countLabel').textContent = 'seconds';
    $('#checkStart').disabled = false;
  }
  function renderCheck() { resetCheckUI(); $('#checkNeed').hidden = NC.store.bothConnected(); }

  $('#checkStart').addEventListener('click', async () => {
    if (!NC.store.bothConnected()) { $('#checkNeed').hidden = false; NC.audio.speak('Please connect both sensors first.'); return; }
    if (NC.sim.running) NC.sim.setStanding(false);
    S.checkRunning = true;
    $('#checkStart').disabled = true; $('#checkNeed').hidden = true;
    const cd = $('#countdown'), lbl = $('#countLabel');
    lbl.textContent = 'Get ready';
    for (const n of [3, 2, 1]) { cd.textContent = n; NC.audio.speak(String(n)); await sleep(1000); if (!S.checkRunning) return; }
    NC.audio.speak('Walk now.');
    const start = performance.now();
    cd.classList.add('running'); lbl.textContent = 'Keep walking';
    for (let s = NC.config.CHECK_SECONDS; s > 0; s--) { cd.textContent = s; await sleep(1000); if (!S.checkRunning) return; }
    cd.textContent = '✓'; lbl.textContent = 'Done';
    NC.audio.speak('Done. You can stop walking.');
    S.checkRunning = false;

    let res;
    try { res = NC.analysis.analyze({ wrist: NC.store.since('wrist', start), shank: NC.store.since('shank', start) }, NC.config.FS); }
    catch (e) { console.error(e); res = { ok: false, error: 'Something went wrong. Please try again.' }; }
    if (res.ok) {
      S.lastResult = res;
      if (res.metrics['Cadence (steps/min)']) S.cadence = res.metrics['Cadence (steps/min)'];
      NC.history.add({ type: 'check', problem: res.problem, problems: res.problems, metrics: res.metrics });
    }
    await sleep(800);
    showResult(res, 'check');
  });

  /* ---------------- first-step test (P5) ---------------- */
  function renderStart() {
    $('#startNeed').hidden = NC.store.status.shank.connected;
    banner($('#startBanner'), '');
    $('#startTrial').textContent = '';
    $('#startBtn').disabled = false;
  }

  $('#startBtn').addEventListener('click', async () => {
    if (!NC.store.status.shank.connected) { $('#startNeed').hidden = false; NC.audio.speak('Please connect the leg sensor first.'); return; }
    S.startRunning = true;
    $('#startBtn').disabled = true;
    const B = $('#startBanner'), delays = [], TRIALS = 5;
    for (let k = 1; k <= TRIALS; k++) {
      $('#startTrial').textContent = `Try ${k} of ${TRIALS}`;
      if (NC.sim.running) NC.sim.setStanding(true);
      banner(B, 'Stand still', 'wait'); NC.audio.speak('Stand still.');
      await sleep(2000 + Math.random() * 2000);
      if (!S.startRunning) return;
      const cueRt = performance.now();
      banner(B, 'GO!', 'go'); NC.audio.click(true); NC.audio.speak('Go!');
      if (NC.sim.running) NC.sim.cue();
      await sleep(3000);
      if (!S.startRunning) return;
      delays.push(NC.analysis.startDelay(NC.store.since('shank', cueRt - 1500), cueRt));
      banner(B, 'Step back', 'wait'); NC.audio.speak('Step back.');
      await sleep(2000);
      if (!S.startRunning) return;
    }
    if (NC.sim.running) NC.sim.setStanding(false);
    S.startRunning = false;
    banner(B, 'Done', '');
    const base = NC.history.load().filter(e => e.type === 'start' && e.meanDelay).pop();   // first (oldest) result = baseline
    const res = NC.analysis.analyzeStart(delays, base ? base.meanDelay : null);
    if (res.ok) {
      S.lastResult = res;
      NC.history.add({ type: 'start', problem: res.problem, problems: res.problems, metrics: res.metrics, meanDelay: res.meanDelay });
    }
    await sleep(600);
    showResult(res, 'start');
  });

  /* ---------------- result ---------------- */
  function exerciseCard(ex, recommended, onClick) {
    const b = document.createElement('button');
    b.className = 'ex-card' + (recommended ? ' rec' : '');
    b.innerHTML = EX.figure(ex) +
      `<div>${recommended ? '<span class="tag">For you</span>' : ''}<h3><span class="code">${ex.code}</span>${esc(ex.title)}</h3>` +
      `<p>${esc(ex.why)}</p>${ex.subtitleText ? `<span class="sub">${esc(ex.subtitleText)}</span>` : ''}</div>`;
    b.addEventListener('click', onClick);
    return b;
  }

  function renderSessionList(box, list) {
    box.innerHTML = '';
    list.forEach((ex, i) => box.appendChild(exerciseCard(ex, i > 0, () => openSession(list, i))));
  }

  function showResult(res, kind) {
    const card = $('#resultCard'), list = $('#resultExercises');
    let title, text;
    $('#resultAlso').innerHTML = ''; $('#metricsNotes').innerHTML = '';
    if (!res.ok) {
      card.className = 'result-card error';
      $('#resultIcon').textContent = '?';
      title = 'Let us try again.'; text = res.error;
      list.innerHTML = '';
      $('#resultStartSession').textContent = 'Try again';
      $('#resultStartSession').onclick = () => go(kind === 'start' ? 'start' : 'check', { force: true });
      $('#metricsTable').innerHTML = '';
    } else {
      const info = EX.PROBLEMS[res.problem] || EX.PROBLEMS.good;
      card.className = 'result-card ' + info.tone;
      $('#resultIcon').textContent = info.tone === 'good' ? '✓' : '!';
      title = info.title; text = info.text;
      (res.problems || []).slice(1).forEach(p => {
        const li = document.createElement('li'); li.textContent = 'Also: ' + EX.PROBLEMS[p.id].title; $('#resultAlso').appendChild(li);
      });
      const sess = EX.session(res.problem);
      renderSessionList(list, sess);
      $('#resultStartSession').textContent = "Start today's session";
      $('#resultStartSession').onclick = () => openSession(sess, 0);
      const rows = Object.entries(res.metrics || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`);
      if (res.problems && res.problems.length)
        rows.unshift(`<tr><td>Problems found</td><td>${res.problems.map(p => esc(p.code) + ' ' + esc(p.id) + ' (' + esc(p.severity) + ')').join(', ')}</td></tr>`);
      if (res.source) rows.push(`<tr><td>Method</td><td>${esc(res.source)}</td></tr>`);
      $('#metricsTable').innerHTML = rows.join('');
      $('#metricsNotes').innerHTML = (res.notes || []).map(n => `<li>${esc(n)}</li>`).join('');
    }
    $('#resultTitle').textContent = title;
    $('#resultText').textContent = text;
    $('#resultSpeak').onclick = () => NC.audio.speak(title + ' ' + text);
    go('result', { noPush: true });
    S.stack = ['home'];
    NC.audio.speak(title + ' ' + text, { queue: true });
  }

  /* ---------------- exercise list ---------------- */
  function renderExercises() {
    const problem = S.lastResult && S.lastResult.ok !== false ? S.lastResult.problem : null;
    $('#exIntro').textContent = problem
      ? 'Based on your last check: ' + EX.PROBLEMS[problem].title
      : 'Do a walking check to get exercises chosen for you.';
    const sess = EX.session(problem || 'good');
    renderSessionList($('#exRecommended'), sess);
    $('#exStartSession').onclick = () => openSession(sess, 0);
    const all = $('#exAll'); all.innerHTML = '';
    Object.keys(EX.LIBRARY).forEach(id => {
      const ex = EX.make(id);
      all.appendChild(exerciseCard(ex, false, () => openSession([EX.make(id)], 0)));
    });
  }

  /* ---------------- exercise player ---------------- */
  function openSession(list, idx) {
    S.session = list; S.idx = idx;
    openExercise(list[idx]);
  }

  function computeBpm(ex) {
    if (ex.bpm) return ex.bpm;
    if (ex.id === 'E1' && ex.settings.beat !== 'off') return Math.round(Math.max(60, Math.min(120, S.cadence * (ex.settings.tempo || 1))));
    return 0;
  }

  function cameraOpts(ex) {
    return Object.assign({}, ex.opts || {}, ex.settings || {}, {
      standing: ex.standing && !(ex.settings && ex.settings.seated),
      cycleSec: S.bpm ? 2 * 60 / S.bpm : null
    });
  }

  function openExercise(ex) {
    S.ex = ex; S.set = 1; S.reps = 0; S.total = 0; S.resting = false; S.finished = false;
    S.cueLog = []; S.stopped = false; S.exStartRt = performance.now();
    S.bpm0 = S.bpm = computeBpm(ex);
    renderPlayer();
    go('player', { force: true });
    NC.audio.speak(ex.title + '. ' + ex.why);
  }

  function renderPlayer() {
    const ex = S.ex;
    $('#plProgress').textContent = S.session.length > 1 ? `Exercise ${S.idx + 1} of ${S.session.length}` : '';
    $('#plTitle').textContent = ex.code + '  ' + ex.title;
    $('#plSubtitle').textContent = ex.subtitleText || '';
    $('#plSafety').textContent = EX.SAFETY;
    const v = $('#plView');
    v.hidden = ex.view !== 'side';
    v.textContent = 'Turn your chair sideways to the camera for this exercise.';
    $('#plFigure').innerHTML = EX.figure(ex);
    $('#plSteps').innerHTML = ex.stepList.map(s => `<li>${esc(s)}</li>`).join('');
    const beat = $('#plBeat');
    beat.disabled = !S.bpm;
    setBeatBtn(NC.audio.beating);
    const cam = $('#plCam');
    cam.disabled = !ex.camera;
    cam.innerHTML = ex.camera ? '&#128247; Camera coach' : 'No camera needed';
    $('#plCueStart').hidden = !ex.cueType;
    banner($('#plBanner'), '');
    $('#plRest').hidden = true;
    $('#plCueInfo').textContent = '';
    updateReps();
  }

  function setBeatBtn(on) {
    const b = $('#plBeat');
    b.classList.toggle('on', on);
    b.innerHTML = !S.bpm ? 'No beat needed' : on ? `&#9835; Beat: ${S.bpm}/min` : '&#9835; Beat: off';
  }

  function startBeat() {
    NC.audio.startBeat(S.bpm);
    setBeatBtn(true);
    if (S.ex.settings && S.ex.settings.stop) scheduleStop();
  }
  function stopBeat() { NC.audio.stopBeat(); setBeatBtn(false); clearTimeout(S.stopTimer); }

  // E1 stop signal: STOP for 3 s at random moments, then GO
  function scheduleStop() {
    clearTimeout(S.stopTimer);
    S.stopTimer = setTimeout(async () => {
      if (S.screen !== 'player' || !NC.audio.beating || S.resting) return;
      S.stopped = true;
      NC.audio.stopBeat();
      banner($('#plBanner'), 'STOP', 'stop'); NC.audio.speak('Stop!');
      await sleep(3000);
      if (S.screen !== 'player') return;
      banner($('#plBanner'), 'GO', 'go'); NC.audio.speak('Go!');
      S.stopped = false;
      NC.audio.startBeat(S.bpm);
      setTimeout(() => { if (!S.stopped) banner($('#plBanner'), ''); }, 1200);
      scheduleStop();
    }, 15000 + Math.random() * 10000);
  }

  function updateReps() {
    const ex = S.ex;
    $('#plSet').textContent = ex.sets > 1 ? `Set ${S.set} of ${ex.sets}` : '';
    $('#plReps').textContent = S.reps;
    $('#plTarget').textContent = ex.reps;
    $('#plRepLabel').textContent = ex.setLabels ? ex.setLabels[S.set - 1] : ex.repLabel;
    $('#plBar').style.width = Math.min(100, S.reps / ex.reps * 100) + '%';
  }

  function addRep(n) {
    if (S.resting || S.finished || S.stopped) return;
    S.reps += n; S.total += n;
    if (S.awaitingStep) S.awaitingStep = false;
    updateReps();
    NC.audio.speak(String(S.reps));
    const st = S.ex.settings || {};
    if (st.beat === 'slowing' && S.total % 10 === 0 && S.bpm > S.bpm0 * 0.8) {
      S.bpm = Math.round(Math.max(S.bpm0 * 0.8, S.bpm * 0.95));
      if (NC.audio.beating) NC.audio.startBeat(S.bpm);
      setBeatBtn(NC.audio.beating);
      $('#plCueInfo').textContent = 'Beat slowed to ' + S.bpm + ' per minute. Keep your steps big.';
    }
    if (S.reps >= S.ex.reps) setComplete();
  }

  function setComplete() {
    S.cueToken++;
    if (S.set < S.ex.sets) {
      S.resting = true;
      stopBeat();
      banner($('#plBanner'), '');
      $('#plRest').hidden = false;
      NC.audio.speak('Well done. Rest now. Sit down.');
      let left = 30;
      $('#plRestCount').textContent = left;
      clearInterval(S.restTimer);
      S.restTimer = setInterval(() => {
        left--; $('#plRestCount').textContent = left;
        if (left <= 0) endRest();
      }, 1000);
    } else {
      S.finished = true;
      stopBeat();
      banner($('#plBanner'), '');
      NC.audio.speak('Great job! You finished. Press I am done.');
    }
  }

  function endRest() {
    clearInterval(S.restTimer);
    S.resting = false; S.set++; S.reps = 0;
    $('#plRest').hidden = true;
    $('#plCueStart').hidden = !S.ex.cueType;
    updateReps();
    NC.audio.speak('Set ' + S.set + '. ' + (S.ex.setLabels ? 'Now ' + S.ex.setLabels[S.set - 1] + '.' : 'Let us go.'));
  }
  $('#plRestSkip').addEventListener('click', endRest);

  function stopPlayer() {
    S.cueToken++;
    stopBeat();
    clearInterval(S.restTimer);
    NC.camera.stop();
    $('#plCamBox').hidden = true;
    if (NC.sim.running) NC.sim.setStanding(false);
  }

  $('#plPlus').addEventListener('click', () => addRep(1));

  $('#plSpeak').addEventListener('click', () => {
    const ex = S.ex, items = $$('#plSteps li');
    NC.audio.speak(ex.title + '.');
    ex.stepList.forEach((s, i) => NC.audio.speak(s, {
      queue: true,
      onstart: () => items.forEach((li, j) => li.classList.toggle('now', i === j)),
      onend: () => { if (i === ex.stepList.length - 1) items.forEach(li => li.classList.remove('now')); }
    }));
  });

  $('#plBeat').addEventListener('click', () => { if (NC.audio.beating) stopBeat(); else startBeat(); });

  /* --- GO cues: E5 countdown and E6 rock-then-go --- */
  $('#plCueStart').addEventListener('click', () => { $('#plCueStart').hidden = true; runCues(); });

  async function runCues() {
    const tok = ++S.cueToken, ex = S.ex, B = $('#plBanner');
    const alive = () => tok === S.cueToken && S.screen === 'player' && !S.resting && !S.finished;
    const wait = async ms => { await sleep(ms); return alive(); };
    while (alive()) {
      if (NC.sim.running) NC.sim.setStanding(true);
      if (ex.cueType === 'rock_go') {
        banner(B, 'Rock side to side', 'wait'); NC.audio.speak('Rock side to side.');
        S.rocks = 0;
        const t0 = Date.now();
        while (alive() && Date.now() - t0 < 10000) {
          if (NC.camera.running ? S.rocks >= 3 : Date.now() - t0 > 5000) break;
          await sleep(200);
        }
      } else {
        banner(B, 'Get ready', 'wait'); if (!(await wait(1000))) return;
        for (const n of ['3', '2', '1']) { banner(B, n, 'wait'); NC.audio.speak(n); if (!(await wait(1000))) return; }
      }
      if (!alive()) return;
      S.cueRt = performance.now(); S.camStart = null;
      banner(B, 'GO!', 'go'); NC.audio.click(true); NC.audio.speak('Go!');
      NC.camera.markCue();
      if (NC.sim.running) NC.sim.cue();
      S.awaitingStep = true;
      const t1 = Date.now();
      while (alive() && S.awaitingStep && Date.now() - t1 < 8000) await sleep(100);
      if (!(await wait(800))) { if (tok === S.cueToken) logCue(); return; }
      logCue();
      banner(B, 'Step back. Stand still.', 'wait'); NC.audio.speak('Step back.');
      if (!(await wait(2500))) return;
    }
  }

  function logCue() {
    const imu = NC.store.status.shank.connected ? NC.analysis.startDelay(NC.store.since('shank', S.cueRt - 1500), S.cueRt) : null;
    S.cueLog.push({ imuMs: imu, camMs: S.camStart });
    const parts = [];
    if (imu !== null) parts.push('sensor ' + imu + ' ms');
    if (S.camStart !== null) parts.push('camera ' + S.camStart + ' ms');
    $('#plCueInfo').textContent = parts.length ? 'Start time: ' + parts.join(', ') : '';
  }

  /* --- camera coach in the player --- */
  const CAM_MSG = {
    good: ['Good!', ''], higher: ['Higher!', 'warn'], together: ['Arm and leg together!', 'warn'],
    reach_knee: ['Reach the knee!', 'warn'], sit_up: ['Sit up tall.', 'warn'], bigger: ['Bigger!', 'warn'],
    back: ['Further back!', 'warn'], straight_arm: ['Straight arm!', 'warn'], star: ['Reach the star!', 'warn'],
    hold: ['Hold...', ''], no_lean: ['Stand up straight.', 'warn'], big_step: ['Bigger step!', 'warn'],
    straight_leg: ['Straight leg!', 'warn'], rock: ['Rock further!', 'warn'], turn_side: ['Turn sideways to the camera.', 'warn'],
    lean: ['Too much lean. Please sit down.', 'stop'], step_back: ['Step back so I can see all of you.', 'warn'],
    no_person: ['I cannot see you.', 'warn']
  };

  function showCamMsg(el, key) {
    const now = Date.now();
    if (!key) { if (now - (el._t || 0) > 1200) el.textContent = ''; return; }
    if ((key === 'step_back' || key === 'no_person' || key === 'star' || key === 'hold') && now - (el._t || 0) < 1200 && el._k !== key) return;
    const [text, cls] = CAM_MSG[key] || ['', ''];
    el.textContent = text; el.className = 'cam-msg ' + cls;
    el._t = now; el._k = key;
  }

  function handleLean() {
    if (Date.now() - S.lastLean < 8000) return;
    S.lastLean = Date.now();
    const ex = S.ex;
    if (ex.id === 'E1' && !ex.settings.seated) {
      ex.settings.seated = true; ex.refresh();
      renderPlayer();
      $('#plCamBox').hidden = false;
      NC.camera.setChecker(ex.camera, cameraOpts(ex));
      S.camPrev = 0;
      NC.audio.speak('Let us sit down and continue.');
      toast('Switched to the seated version for safety.');
    } else if (ex.seatedOk) {
      NC.audio.speak('Please sit down and continue seated.');
    } else {
      NC.audio.speak('Please hold the chair and stand up straight.');
    }
  }

  $('#plCam').addEventListener('click', async () => {
    const box = $('#plCamBox');
    if (!box.hidden) { NC.camera.stop(); box.hidden = true; return; }
    box.hidden = false;
    S.camPrev = 0;
    const msg = $('#plCamMsg');
    try {
      await NC.camera.start($('#plVideo'), $('#plCanvas'), S.ex.camera, cameraOpts(S.ex), out => {
        if (out.rocks !== undefined) S.rocks = out.rocks;
        if (out.moveAt !== undefined && S.awaitingStep && S.camStart === null) S.camStart = Math.round(out.moveAt * 1000 - S.cueRt);
        if (out.startTime !== undefined) S.camStart = Math.round(out.startTime * 1000);
        if (out.reps !== null && out.reps > S.camPrev) { const d = out.reps - S.camPrev; S.camPrev = out.reps; addRep(d); }
        if (out.leanAlert) handleLean();
        showCamMsg(msg, out.msg);
      }, status => { msg.textContent = status; msg.className = 'cam-msg'; });
    } catch (e) {
      console.error(e);
      msg.textContent = 'Camera not available. Use the +1 button.'; msg.className = 'cam-msg warn';
    }
  });

  $('#plDone').addEventListener('click', () => {
    const ex = S.ex;
    let imu = null;
    try {
      if (NC.store.bothConnected() && performance.now() - S.exStartRt > 12000 && ['E1', 'E3'].includes(ex.id)) {
        const r = NC.analysis.analyze({ wrist: NC.store.since('wrist', S.exStartRt), shank: NC.store.since('shank', S.exStartRt) }, NC.config.FS);
        if (r.ok) imu = r.metrics;
      }
    } catch (e) { console.error(e); }
    NC.history.add({
      type: 'exercise', id: ex.id, title: ex.title, subtitle: ex.subtitleText,
      reps: S.total, target: ex.sets * ex.reps, bpm: S.bpm || null, cues: S.cueLog.length ? S.cueLog : undefined, imu: imu || undefined
    });
    const next = S.session[S.idx + 1];
    $('#wdText').textContent = S.total ? `You did ${S.total} ${ex.setLabels ? 'lifts' : ex.repLabel}.` : 'Thank you for practising.';
    const nb = $('#wdNext');
    nb.hidden = !next;
    nb.onclick = () => { S.idx++; openExercise(S.session[S.idx]); };
    go('welldone', { noPush: true });
    NC.audio.speak('Well done! ' + $('#wdText').textContent);
  });

  /* ---------------- camera test ---------------- */
  const CAM_TEST = {
    E1: () => EX.make('E1', { arm: true, line: true }),
    E1s: () => EX.make('E1', { seated: true, arm: true, line: true }),
    E2: () => EX.make('E2'), E3: () => EX.make('E3'), E4: () => EX.make('E4'), E5: () => EX.make('E5')
  };
  $('#camToggle').addEventListener('click', async () => {
    const btn = $('#camToggle'), msg = $('#camMsg');
    if (NC.camera.running) { NC.camera.stop(); btn.textContent = 'Start camera'; return; }
    btn.textContent = 'Stop camera';
    $('#camReps').textContent = '0';
    const ex = CAM_TEST[$('#camType').value]();
    try {
      await NC.camera.start($('#camVideo'), $('#camCanvas'), ex.camera, cameraOpts(ex), out => {
        if (out.reps !== null) $('#camReps').textContent = out.reps;
        showCamMsg(msg, out.msg);
      }, status => { msg.textContent = status; msg.className = 'cam-msg'; });
    } catch (e) {
      console.error(e);
      btn.textContent = 'Start camera';
      msg.textContent = 'Camera not available: ' + e.message; msg.className = 'cam-msg warn';
    }
  });
  $('#camType').addEventListener('change', () => { if (NC.camera.running) { NC.camera.stop(); $('#camToggle').click(); } });

  /* ---------------- sensors ---------------- */
  if (!NC.ble.supported()) {
    const n = $('#bleSupport');
    n.hidden = false;
    n.textContent = 'Bluetooth is not available in this browser. Use Chrome or Edge on a computer or Android phone (on iPhone, the Bluefy browser). Demo mode still works.';
  }
  $$('.sensor-card').forEach(card => {
    $('.s-connect', card).addEventListener('click', async () => {
      const role = card.dataset.role;
      if (NC.store.status[role].connected) { NC.ble.disconnect(role); return; }
      try { const got = await NC.ble.connect(role); toast((got === 'wrist' ? 'Wrist' : 'Leg') + ' sensor connected'); }
      catch (e) { toast(e.name === 'NotFoundError' ? 'No sensor was selected.' : 'Could not connect: ' + e.message); }
    });
  });
  $('#demoToggle').addEventListener('click', () => {
    if (NC.sim.running) NC.sim.stop();
    else { Object.keys(NC.ble.devices).forEach(r => NC.ble.disconnect(r)); NC.sim.start($('#demoMode').value); }
    renderStatus();
  });
  $('#demoMode').addEventListener('change', e => { if (NC.sim.running) NC.sim.setMode(e.target.value); });

  /* ---------------- history ---------------- */
  function renderHistory() {
    const list = NC.history.load();
    $('#historyList').innerHTML = list.length ? list.map(h => {
      const d = new Date(h.date).toLocaleString();
      let what;
      if (h.type === 'check') what = 'Walking check: ' + esc((EX.PROBLEMS[h.problem] || {}).title || h.problem);
      else if (h.type === 'start') what = 'First step check: ' + esc((EX.PROBLEMS[h.problem] || {}).title || h.problem) + ' (' + h.meanDelay + ' ms)';
      else what = esc(h.id || '') + ' ' + esc(h.title) + (h.subtitle ? ' (' + esc(h.subtitle) + ')' : '') + ': ' + h.reps + ' of ' + h.target;
      return `<li><div>${what}</div><div class="d">${esc(d)}</div></li>`;
    }).join('') : '<li>Nothing yet.</li>';
  }
  $('#historyClear').addEventListener('click', () => { NC.history.clear(); renderHistory(); });

  /* ---------------- live charts ---------------- */
  const AX = ['gx', 'gy', 'gz'], COL = ['#23807b', '#c97a10', '#1e3a4c'];
  (function chartLoop() {
    if (S.screen === 'sensors') {
      NC.charts.draw($('#chartWrist'), NC.store.last('wrist', 10), AX, COL, 10);
      NC.charts.draw($('#chartShank'), NC.store.last('shank', 10), AX, COL, 10);
    } else if (S.screen === 'check') {
      NC.charts.draw($('#checkChart'), NC.store.last('shank', 10), AX, COL, 10);
    }
    requestAnimationFrame(chartLoop);
  })();

  /* ---------------- start ---------------- */
  renderHome();
  renderStatus();
  $$('.screen').forEach(el => el.classList.toggle('active', el.dataset.screen === 'home'));
  $('#backBtn').hidden = true;

  NC.app = { go, openSession, showResult, state: S };   // handy for testing in the console
})();
