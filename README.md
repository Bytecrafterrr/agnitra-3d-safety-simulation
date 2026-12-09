# AGNITRA
## 11-Layer Predictive Electrical Safety Digital Twin

AGNITRA is a lightweight browser-based Three.js/WebGL research simulation for a low-spec Windows 11 PC. It has two main modes: **Project Only** and **House + Internal Working**. The modest single-floor Indian home, device, sensors, OLED, scenarios, readings, alerts and graphs are generated as a software model; there are no external 3D downloads or high-resolution textures.

> **Research and safety boundary:** All device components, sensor values, voltage context, trend lines, risk scores, alerts and results are simulated or proposed. This is not a built or validated product, a real measurement tool, a protection system or an installation guide. The project contains no usable electrical wiring diagrams or instructions for live equipment.

## What is included

- **Project Only:** project introduction and problem statement, proposed technology, all eleven conceptual software layers, algorithm summary, dashboard, graphs, research status, survey plan and incident evidence. This mode displays no house.
- **House + Internal Working:** a low-poly, furnished middle-class Indian single-floor home with living room, bedroom, kitchen, bathroom, entrance, doors, grill windows, flooring, exterior and roof.
- **Exploration:** orbit camera with smooth movement, room-to-room camera presets, keyboard first-person movement, exterior view, cutaway, removable roof, visible/hidden walls and transparent walls.
- **Compact wall installation concept:** a small enclosure beside a separate switchboard panel. The current-sensor and DS18B20 joint-temperature representations are mounted on the panel, not inside the AGNITRA enclosure. The house view includes a one-click camera focus for the installation.
- **Modular concept device:** separate enclosure base and removable transparent lid; closed, open, exploded and transparent-inspection views; more detailed board, processor, connector, relay, sensor and display geometry; selectable components with an inspection panel; and orbit/zoom controls in the 3D stage.
- **Named proposed components:** ESP32, configurable clamp-on CT or ACS712 representation, switchboard-mounted DS18B20, DHT22, 5 V relay, piezo buzzer, separate green/yellow/red status LEDs, 0.96-inch OLED and 5 V USB adapter representation. The sensor selector changes only the displayed concept, not simulation readings.
- **Synchronized device visuals:** the OLED shows current, actual/expected temperature, ambient temperature, Z-score and status. LEDs, buzzer glow, browser-generated warning/alert beeps, and conceptual sensor-data pulses follow the shared simulation state. The fault demo enables browser audio from the user's click; the manual sound toggle remains available. Dashed signal paths are visual data-flow cues, not physical wiring; no live conductor, household mains wiring or switching is represented.
- **Synchronized simulation:** a deterministic six-hour engine; start/pause/resume, replay, reset, ±15-minute controls, timeline scrubbing, 1×/2×/5×/10×/30× speed, four scenarios, virtual readings, status and OLED updates from the same scenario state. A one-click fault demo starts at T+01:55 so normal operation is visible before the T+02:00 fault. The default 1× pace leaves the warning phase visible.
- **Analysis:** synchronized current, expected/actual temperature, residual Z-score and event-timeline graphs. The primary simulated alert is residual Z-score > 3 for seven continuous virtual minutes; the weighted score is secondary and does not trigger alerts.
- **Research:** CEA annual electrical-accident statistics, reported incident cases, WHO and BIS context, draft household questionnaire marked **not conducted / N = 0**, methodology and model status.

## Run on Windows 11

1. Extract the ZIP to a folder on your C: drive.
2. If Node.js is not installed, install the Windows LTS version from [nodejs.org](https://nodejs.org/en/download/).
3. Double-click `START-AGNITRA.bat`.
4. Keep the small server window open while using the site. It opens the local browser page automatically; press **Ctrl+C** in that window to stop it.

If the project dependencies are installed in `node_modules`, the launcher uses the Vite app. If they are not, it uses a built-in lightweight Node preview that does not require npm. The built-in preview downloads Three.js from its official CDN at first use, so it needs internet access. Research links also need internet.

### Optional offline portable build

With Node.js and npm installed, open Command Prompt in the extracted project folder and run:

```bat
npm install
npm run build
```

The build produces `AGNITRA-Website.html`, a single self-contained offline website file, and `portable\index.html` with adjacent JavaScript and CSS assets. Open the standalone HTML directly in a modern browser, or use `START-AGNITRA.bat` to open the portable build without a local server or internet connection. All 3D geometry and visual elements are generated inside the project.

To run the Vite development server after `npm install`:

```bat
npm run dev
```

## Deploy to GitHub Pages

Push this project to a public GitHub repository, then set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. The workflow in `.github/workflows/pages.yml` runs the simulation tests, builds the portable site and publishes it on pushes to `main`. GitHub displays the public URL under **Settings → Pages** after the first successful workflow run.

## Controls

- Select **Project Only** or **House + Internal Working** above the scene.
- The site opens in **Simple view**. Use **Show full site** in the header to reveal the research, model-details and project-architecture sections.
- In house mode, choose a room, then drag to orbit and scroll to zoom.
- Choose **First person**, click inside the 3D view, and use **W A S D**. Press **Esc** to unlock the mouse; choose **Orbit view** to return.
- Use the view options to show or hide walls and roof, make walls transparent, or switch between cutaway, interior and full exterior views.
- Set a scenario and use the six-hour time slider, start/pause, reset, step and speed controls. All plots, dashboard values and the concept OLED track the same virtual state.
- Use **Run fault demo** to start the main scenario five virtual minutes before the fault. It enables browser audio from that click so the warning and alert beeps can be heard; use the buzzer toggle to mute or re-enable sound. Audio is generated by the browser only.
- Use **View wall installation** in the hardware section to focus the house camera on the compact enclosure and adjacent conceptual switchboard.
- Open the Hardware section and select **Closed**, **Open enclosure**, **Exploded view** or **Transparent inspection**. Select a component to highlight it and show its description; the 3D stage supports orbit and zoom.

At 1×, the full six-hour virtual window takes about 72 seconds. This is accelerated software time, not a real-time electrical measurement.

## Model notes

- `src/simulation.js` is the single source of truth for scenario inputs, expected temperature, a first-order thermal-inertia model, healthy reference residuals, Z-score, persistence state, and computed event milestones. Dashboard cards, graphs, timeline markers, 3D device, and OLED consume this shared deterministic state.
- Expected temperature is `ambient + 0.055 × current²`. Residual is actual minus expected. The anomaly scenario freezes its rolling healthy reference window at the 120-minute onset so anomaly data cannot contaminate the baseline; standard deviation and sample-count safeguards prevent invalid Z-scores.
- In the main software scenario, operation is normal through 119 min; a synthetic switchboard fault and warning begin at 120 min; the persistent alert follows at 127 min after seven continuous virtual minutes above Z = 3. The 65°C project comparison threshold is reached at 155 min / 65.8°C (28 virtual minutes after the alert), with 8.5 A peak current. At 1×, seven virtual minutes take about 1.4 real seconds. These are software-generated outcomes, not measured or validated safety limits. The 65°C comparison value is not a universal electrical-safety threshold.
- A secondary illustrative score uses bounded synthetic features: `100 × (.10 load + .65 surface trend + .10 humidity context + .15 model anomaly)`. The features are normalized to 0–1. The score is not the predictive alert rule or an accident probability.
- Z-score is unitless and calculated from synthetic model data, not measured household observations. It has not been validated for real fault prediction.
- Voltage and leakage values are generated context values; the proposed component list does not include a voltage or leakage sensor.
- The ACS712 is a board-mounted Hall-effect current-sensor IC, while a clamp-on CT is a different sensing concept. The selector offers either as a distinct visual representation; neither option changes generated readings or implies a physical connection. See the [manufacturer ACS712 datasheet](https://www.allegromicro.com/-/media/files/datasheets/acs712-datasheet.pdf) for reference.
- Current and joint-temperature sensor meshes are displayed on a separate conceptual switchboard panel, while the control enclosure is shown beside it. These are visual placements only: the simulation does not show a live conductor or use real sensor data.
- News stories and CEA records provide research context only. They do not verify this model or imply household-only incident counts.

## Project files

```text
agnitra-3d-safety-simulation/
├─ src/
│  ├─ main.js             UI controls, dashboard, graphs and shared-state synchronization
│  ├─ simulation.js       Deterministic thermal model, baseline, Z-score and alert state
│  ├─ scene.js            Procedural 3D house, device, camera and view controls
│  └─ style.css           Responsive interface and low-spec layout
├─ scripts/
│  └─ build-portable.mjs  Writes the offline portable and standalone HTML builds
├─ tests/
│  └─ simulation.test.js  Determinism, milestone and numeric-safety checks
├─ index.html
├─ package.json
├─ preview.mjs            Built-in lightweight local preview server
├─ START-AGNITRA.bat      Windows launcher
└─ vite.portable.config.js
```

The app uses Three.js and Vite only. No Unreal Engine, Arduino, Raspberry Pi, smoke sensor or flame sensor is included.
