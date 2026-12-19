/* Read-aloud (text to speech) and a metronome beat for rhythm exercises */
(function () {
  let ctx = null, beatTimer = null;

  NC.audio = {
    voiceOn: true,

    speak(text, opts) {
      if (!this.voiceOn || !('speechSynthesis' in window)) return;
      const u = new SpeechSynthesisUtterance(text);
      u.rate = (opts && opts.rate) || 0.85;     // slower speech is easier to follow
      u.lang = 'en-US';
      if (opts && opts.onstart) u.onstart = opts.onstart;
      if (opts && opts.onend) u.onend = opts.onend;
      if (!(opts && opts.queue)) window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    },

    stopSpeaking() { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); },

    click(accent) {
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = accent ? 1000 : 750;
        g.gain.setValueAtTime(0.6, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
        o.connect(g); g.connect(ctx.destination);
        o.start(); o.stop(ctx.currentTime + 0.09);
      } catch (e) { /* audio not available */ }
    },

    startBeat(bpm, onBeat) {
      this.stopBeat();
      let n = 0;
      const tick = () => { this.click(n % 2 === 0); if (onBeat) onBeat(n); n++; };
      tick();
      beatTimer = setInterval(tick, 60000 / bpm);
    },

    stopBeat() { if (beatTimer) clearInterval(beatTimer); beatTimer = null; },

    get beating() { return !!beatTimer; }
  };
})();
