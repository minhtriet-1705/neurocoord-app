/* Web Bluetooth: connect to the two ESP32 IMU boards and stream samples into NC.store.
   Works in Chrome / Edge on Android, Windows, macOS, Linux (needs https or localhost).
   Not supported in Safari or any iPhone browser except "Bluefy". */
(function () {
  const C = () => NC.config;

  function parsePacket(dataView, role) {
    const n = Math.floor(dataView.byteLength / C().PACKET_BYTES);   // a notification may carry several samples
    const rt = performance.now();
    for (let k = 0; k < n; k++) {
      const o = k * C().PACKET_BYTES;
      NC.store.push(role, {
        t:  dataView.getUint32(o, true),
        rt: rt - (n - 1 - k) * (1000 / C().FS),
        ax: dataView.getInt16(o + 4, true) * C().ACC_SCALE,
        ay: dataView.getInt16(o + 6, true) * C().ACC_SCALE,
        az: dataView.getInt16(o + 8, true) * C().ACC_SCALE,
        gx: dataView.getInt16(o + 10, true) * C().GYRO_SCALE,
        gy: dataView.getInt16(o + 12, true) * C().GYRO_SCALE,
        gz: dataView.getInt16(o + 14, true) * C().GYRO_SCALE
      });
    }
  }

  NC.ble = {
    devices: {},

    supported() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); },

    // role = 'wrist' or 'shank'. If the board name says WRIST/SHANK, that name wins.
    async connect(role) {
      if (!this.supported()) throw new Error('This browser has no Bluetooth support. Use Chrome or Edge on a computer or Android phone.');
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: C().DEVICE_PREFIX }],
        optionalServices: [C().SERVICE_UUID]
      });
      const name = (device.name || '').toUpperCase();
      if (name.includes('WRIST')) role = 'wrist';
      else if (name.includes('SHANK')) role = 'shank';

      if (NC.sim.running) NC.sim.stop();

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(C().SERVICE_UUID);
      const ch = await service.getCharacteristic(C().CHAR_UUID);
      ch.addEventListener('characteristicvaluechanged', e => parsePacket(e.target.value, role));
      await ch.startNotifications();

      device.addEventListener('gattserverdisconnected', () => {
        NC.store.setStatus(role, { connected: false, rate: 0 });
        NC.bus.emit('toast', (role === 'wrist' ? 'Wrist' : 'Leg') + ' sensor disconnected');
      });

      this.devices[role] = { device, ch };
      NC.store.clear(role);
      NC.store.setStatus(role, { connected: true, source: 'ble', name: device.name || 'IMU' });
      return role;
    },

    disconnect(role) {
      const d = this.devices[role];
      if (d && d.device.gatt.connected) d.device.gatt.disconnect();
      delete this.devices[role];
      NC.store.setStatus(role, { connected: false, source: null, rate: 0 });
    }
  };
})();
