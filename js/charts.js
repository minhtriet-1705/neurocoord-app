/* Small live line chart for IMU signals (no libraries) */
(function () {
  NC.charts = {
    draw(canvas, samples, keys, colors, seconds) {
      const dpr = window.devicePixelRatio || 1;
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (!W || !H) return;
      if (canvas.width !== W * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
      const c = canvas.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, W, H);

      const n = (seconds || 10) * NC.config.FS;
      const data = samples.slice(-n);
      let maxAbs = 50;
      data.forEach(s => keys.forEach(k => { maxAbs = Math.max(maxAbs, Math.abs(s[k])); }));

      c.strokeStyle = '#d5dde2'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(0, H / 2); c.lineTo(W, H / 2); c.stroke();

      keys.forEach((k, ki) => {
        c.strokeStyle = colors[ki]; c.lineWidth = 2; c.beginPath();
        data.forEach((s, i) => {
          const x = (i + n - data.length) / (n - 1) * W;
          const y = H / 2 - s[k] / maxAbs * (H / 2 - 4);
          i ? c.lineTo(x, y) : c.moveTo(x, y);
        });
        c.stroke();
      });

      c.fillStyle = '#5b6b75'; c.font = '12px system-ui, sans-serif';
      c.fillText('±' + Math.round(maxAbs) + ' deg/s', 6, 14);
    }
  };
})();
