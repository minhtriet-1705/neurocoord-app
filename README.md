# NeuroCoord-PD web app (prototype)

A web app for Parkinson's gait rehab:

1. Receives wrist and leg IMU signals from two ESP32 boards over Bluetooth.
2. Sends the signals to the signal processing module, which returns the movement problem.
3. Shows the problem in simple words and gives matching exercises.
4. Exercise player: big text, animated stick figure, read-aloud, beat (metronome) and repetition counter.
5. Camera coach: body landmarks on the live camera (MediaPipe Pose) that count repetitions automatically.

Demo mode simulates both sensors, so everything can be tested without hardware.

## How to run

The browser only allows Bluetooth and the camera on `https://` or `localhost`, so don't double-click `index.html`. Start a small local server instead:

```bash
cd neurocoord-app
python -m http.server 8000
```

Then open **http://localhost:8000** in **Chrome or Edge**.

| Feature | Chrome/Edge (Windows, Mac, Android) | Safari / iPhone |
|---|---|---|
| Bluetooth sensors | Yes | No (use the "Bluefy" browser on iPhone) |
| Camera coach | Yes | Yes |
| Demo mode, exercises | Yes | Yes |

The camera coach downloads the MediaPipe model from the internet the first time it starts.

## Files

```
index.html            all screens
css/style.css         large-text, high-contrast design
js/config.js          Bluetooth UUIDs, packet format, sample rate
js/ble.js             Web Bluetooth connection + packet decoding
js/sim.js             demo mode (simulated IMU signals)
js/analysis.js        SIGNAL PROCESSING (your friend's part)
js/exercises.js       problem -> explanation -> exercises, stick figures
js/camera.js          MediaPipe Pose landmarks + repetition counting
js/audio.js           read-aloud and metronome
js/charts.js          live signal plots
js/app.js             screens and user flow
firmware/esp32_imu_ble.ino   ESP32-C3 + MPU6050 sketch that matches the app
```

## Bluetooth protocol (ESP32 -> app)

- Board names: `NeuroCoord-WRIST` and `NeuroCoord-SHANK` (the app uses the name to know which is which)
- Service UUID: `6e1c0001-8d2a-4b8e-9c3f-2a1b5c7d9e01`
- Characteristic UUID (notify): `6e1c0002-8d2a-4b8e-9c3f-2a1b5c7d9e01`
- 50 Hz, 16 bytes per sample, little-endian:

| Bytes | Field | Unit |
|---|---|---|
| 0-3 | t (uint32) | ms since board start |
| 4-9 | ax, ay, az (int16) | milli-g |
| 10-15 | gx, gy, gz (int16) | 0.1 deg/s |

One notification may contain several 16-byte samples back to back; the app reads all of them.

## Problems and exercises (v2, follows the NeuroCoord-PD Exercise Guide)

| Problem | How the IMUs detect it (`js/analysis.js`) | Exercises (E7 warm-up first) |
|---|---|---|
| P1 Arm-leg coordination | Relative phase of wrist peak vs opposite shank peak per stride; SD of phase | E1 Cross march (opposite arm, steady beat), E2 Seated cross touch |
| P2 Reduced arm movement | Wrist swing range per stride (gyro integrated), decrement last/first third | E3 Big arm swings (side view), E4 Reach for the shelf |
| P3 Reduced leg movement | Shank mid-swing peak speed vs reference, swing time, excursion, decrement | E1 Cross march (knee line, beat 90%), E5 Step to the line (side view) |
| P4 Irregular rhythm | Stride time CV > 2.4% (40 s walking check) | E1 Cross march (beat 90%), E1 (slowing beat + STOP signal) |
| P5 Start hesitation | First-step check: GO to first shank swing > 50 deg/s, 5 tries, vs own baseline +20% | E6 Weight shift then step, E5 with countdown |

Thresholds live in `NC.analysis.reference` (analysis.js). Values marked "design" in the guide must be set from healthy-volunteer pilot data (especially `legPeakRef`).

Camera rules (`js/camera.js`) use the guide's thresholds: knee thigh ratio <= 0.5 (about 60 degrees hip flexion), seated knee rise >= 0.3 thigh length, opposite arm within 15% of the step cycle, hand-to-knee < 0.15 torso length, arm swing forward >= target - 10 degrees, elbow >= 150 degrees, reach star at 120 degrees with 2 s hold, step line at 0.4 leg length, knee >= 160 degrees at landing, hip shift >= 0.3 shoulder width, trunk lean > 20 degrees for 1 s switches E1 to seated, and the 80% decrement rule ("Bigger!").

Every session: sets x reps from the guide, 30 s rest between sets, beat from the patient's cadence (last walking check).

## For the signal processing (`js/analysis.js`)

The rest of the app only uses these outputs, so the functions can be replaced or refined.

- `analyze(data, fs)` (walking check) returns `{ ok, problem, problems: [{ id, code, severity }], metrics, notes }`
- `startDelay(samples, cueRt)` returns ms from GO to the first shank swing, or `null`
- `analyzeStart(delays, baselineMs)` returns the P5 result in the same shape

Input samples are `{ t, rt, ax, ay, az (g), gx, gy, gz (deg/s) }` at 50 Hz.
Problem ids: `arm_leg_desync` (P1), `reduced_arm_swing` (P2), `short_steps` (P3), `irregular_rhythm` (P4), `start_hesitation` (P5), `good`.

If the processing is written in Python, run it in the browser with **Pyodide**, or as a small **Flask/FastAPI** server called with `fetch`.

## Known limitations / next steps

- The two boards have separate clocks. The app stores both board time `t` and arrival time `rt`; precise arm-leg timing needs proper synchronization (for example, a sync pulse at connection).
- Real-time cueing (wrist vibration when timing drifts) would mean the app writes back to the board: add a second, writable characteristic in the firmware.
- The exercises follow the NeuroCoord-PD Exercise Guide but are a prototype. A physiotherapist should review them before testing with patients.
- The interface is in English; all patient text is in `js/exercises.js` and `index.html`, so a Romanian version only needs those strings translated.
