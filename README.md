# Fry-Q Monitor

Real-time fryer oil health monitor.  
An Elegoo Uno R3 reads an analog pH probe, computes a 0–100 **Fry-Q (Oil Health Index)** score, shows it on a 16×2 LCD, and streams live JSON over USB to a desktop Electron app.

---

## Wiring Table

| Component | Arduino Pin | Notes |
|---|---|---|
| LCD RS | D12 | |
| LCD E | D11 | |
| LCD D4 | D5 | |
| LCD D5 | D4 | |
| LCD D6 | D3 | |
| LCD D7 | D2 | |
| LCD Backlight (A) | D9 | Via 220 Ω resistor; K → GND |
| LCD Contrast (V0) | Pot wiper | 10 kΩ pot, ends to 5V & GND |
| LCD VSS (pin 1) | GND | |
| LCD VDD (pin 2) | 5V | |
| Push button | D8 | INPUT_PULLUP; other leg → GND |
| pH module signal | A0 | Module VCC → 5V, GND → GND |
| RGB LED Red | D7 | 220 Ω resistor; common cathode → GND |
| RGB LED Green | D6 | 220 Ω resistor |
| RGB LED Blue | D10 | 220 Ω resistor |

---

## Flashing the Arduino

1. Open the Arduino IDE (≥ 2.x).
2. Open `firmware/fryq/fryq.ino`.
3. Select **Tools → Board → Arduino Uno** (works for Elegoo Uno R3).
4. Select **Tools → Port** → your board's COM/tty port.
5. Click **Upload** (→).

The LCD should display `Fry-Q Monitor / Reading...` and the RGB LED turns blue while sampling.

---

## Running the Desktop App

### Prerequisites

- **Node.js 18+** and **npm**
- The app rebuilds `serialport` native bindings automatically on `npm install` via `electron-rebuild`. If you see a native module error, run:
  ```
  npm run rebuild
  ```

### Steps

```bash
cd fryq-monitor
npm install        # installs deps and auto-rebuilds serialport
npm run dev        # launches the Electron app in dev mode
```

For a production build:
```bash
npm run build
npm run preview
```

---

## Picking the Serial Port

1. Plug in the Arduino via USB.
2. Click **↺** to refresh the port list.
3. Ports that look like an Arduino (path contains `usbserial`, `wchusbserial`, `usbmodem`, or manufacturer contains `Arduino`) are marked with **★** and auto-selected.
4. Select the port and click **Connect**.

**macOS** — the port usually looks like `/dev/tty.usbserial-XXXX` or `/dev/tty.usbmodem1101`.  
**Windows** — the port shows as `COM3`, `COM4`, etc.  
**Linux** — the port shows as `/dev/ttyUSB0` or `/dev/ttyACM0` (you may need `sudo usermod -aG dialout $USER`).

---

## pH Probe Calibration (Two-Point)

The default calibration constants in `firmware/fryq/fryq.ino` work for typical 5V analog pH modules, but for accuracy you should calibrate with buffer solutions:

```cpp
#define PH_CAL_LOW    4.0f   // pH of low-point buffer
#define PH_CAL_HIGH   7.0f   // pH of high-point buffer
#define ADC_CAL_PH4   620    // ADC count in pH 4.00 buffer
#define ADC_CAL_PH7   511    // ADC count in pH 7.00 buffer
```

**Steps:**

1. Prepare pH 4.00 and pH 7.00 buffer solutions (available at aquarium/homebrew shops).
2. Rinse the probe with distilled water and immerse in the **pH 4.00** buffer. Wait ~30 seconds for the reading to stabilize.
3. Open the Arduino Serial Monitor at 9600 baud. The JSON lines show the raw state; temporarily add `Serial.print(analogRead(A0))` to read the raw ADC, or read the averaged ADC from a READING→RESULT cycle.
4. Note the ADC value and set `ADC_CAL_PH4` to that value.
5. Rinse the probe, immerse in the **pH 7.00** buffer, and repeat to get `ADC_CAL_PH7`.
6. Re-flash the firmware. Verify that pH reads 4.00 in the pH 4 buffer and 7.00 in the pH 7 buffer.

> **Note:** Higher pH = lower voltage on most analog pH modules (inverse relationship). `ADC_CAL_PH4 > ADC_CAL_PH7` is expected and correct.

---

## Fry-Q Score

| Score | Status | Meaning |
|---|---|---|
| 85–100 | **FRESH** (green) | Oil is in excellent condition |
| 45–84 | **GOOD** (amber) | Oil is usable, monitor closely |
| 0–44 | **BAD** (red) | Oil should be replaced |

The score maps pH linearly: **pH 4.0 → 0**, **pH 7.0 → 100**.  
Fresh cooking oil is near neutral (pH 6–7). As oil degrades through oxidation and hydrolysis, acidity rises and pH falls toward 4.

---

## Demo Mode

Click the **Demo** toggle in the connection panel to enable simulated readings without any hardware.  
A bright amber banner — **"DEMO MODE — Simulated data only"** — is always visible when active so simulated values are never mistaken for live sensor data.  
Demo mode cycles through three representative readings (FRESH → GOOD → BAD) on the same 20 s / 15 s timing as the real firmware.

---

## Serial Protocol

The firmware emits one JSON line per event at 9600 baud. Nothing else is printed.

| Event | JSON |
|---|---|
| Reading phase starts | `{"state":"READING"}` |
| Result computed | `{"ph":6.40,"fryq":72,"status":"GOOD","state":"RESULT"}` |

The desktop app parses each newline-delimited JSON object and ignores any malformed lines.

---

## Project Structure

```
fryq-monitor/
├── firmware/
│   └── fryq/
│       └── fryq.ino          Arduino sketch
├── src/
│   ├── main/
│   │   └── index.ts          Electron main process (serial port, IPC)
│   ├── preload/
│   │   └── index.ts          Context bridge — exposes electronAPI to renderer
│   └── renderer/
│       ├── index.html
│       └── src/
│           ├── main.tsx      React entry point
│           ├── index.css     Tailwind + global styles
│           └── App.tsx       Full dashboard UI
├── electron.vite.config.ts
├── package.json
├── tailwind.config.js
├── postcss.config.js
├── tsconfig.json
├── tsconfig.node.json
├── tsconfig.web.json
└── README.md
```
