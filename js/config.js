/* NeuroCoord-PD: shared settings.
   Change the UUIDs here AND in firmware/esp32_imu_ble.ino if you change them. */
window.NC = window.NC || {};

NC.config = {
  // Bluetooth Low Energy (must match the ESP32 firmware)
  DEVICE_PREFIX: 'NeuroCoord',                              // boards advertise "NeuroCoord-WRIST" / "NeuroCoord-SHANK"
  SERVICE_UUID: '6e1c0001-8d2a-4b8e-9c3f-2a1b5c7d9e01',
  CHAR_UUID:    '6e1c0002-8d2a-4b8e-9c3f-2a1b5c7d9e01',

  // Packet format (16 bytes, little-endian):
  //   uint32 t_ms | int16 ax ay az (milli-g) | int16 gx gy gz (0.1 deg/s)
  PACKET_BYTES: 16,
  ACC_SCALE: 1 / 1000,   // packet units -> g
  GYRO_SCALE: 1 / 10,    // packet units -> deg/s

  FS: 50,                // sampling rate (Hz)
  BUFFER_SECONDS: 60,    // how much signal the app keeps in memory
  CHECK_SECONDS: 40,     // length of the walking check (about 30 strides for the CV)

  // MediaPipe Pose (camera coach). Loaded from CDN only when the camera is used.
  MEDIAPIPE_CDN: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14',
  POSE_MODEL: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
};
