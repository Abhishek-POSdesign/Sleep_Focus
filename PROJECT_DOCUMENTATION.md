# NightShift Audio — Project Documentation

This document records your original goals, the independent scientific and technical research behind the design, everything built in this folder, the reasoning behind each choice, and practical future upgrades.

---

## 1. Your Original Query & Requirements

Starting from your initial blueprint ([shift_worker_sleep_focus_app_blueprint.md](shift_worker_sleep_focus_app_blueprint.md)), you asked to:
1. **Plan and build the app for both your Android phone and Windows desktop** (replacing paid brainwave/sleep subscriptions and voice-guided sleep meditations with a free, zero-subscription offline app).
2. **Include three focused modes:**
   * **Shift Sleep:** Helps you fall asleep late at night or early morning and stay asleep through daytime noise, without spoken voice instructions.
   * **Deep Focus:** Helps sustain concentration during work/study and includes a science-backed **break / short walk reminder** so you don't sit uninterrupted at your desk.
   * **Binaural Beats (Headphones):** A dedicated tab explaining what science actually says about binaural beats and letting you use them through headphones where they provide real benefit.
3. **Install your custom audio files:** Rename and copy the music tracks you generated with Google Lyria and nature loops from ElevenLabs into the app's `audio/` folder.
4. **Remove slider guesswork:** Provide clear, ideal sound levels, **one-tap presets** for each mode, and an **automatic handoff** where the Morning Noise Shield fades in automatically after your Sleep Music finishes.

---

## 2. Independent Research Findings

### A. Sleep Audio, Pink Noise & Brown Noise
* **No spoken voice for sleep:** Spoken meditations keep language-processing areas of the brain active and usually end after 15–30 minutes, leaving you vulnerable to sudden noise.
* **2026 Sleep Science Caution (Pink Noise Volume):** A 2026 sleep laboratory study from the University of Pennsylvania (published in *Sleep*) found that playing continuous pink noise at moderate volume (~50 dB) all night reduced REM (dream/memory-recovery) sleep.
  * **Takeaway for the app:** Keep overnight noise **soft** (30%–40% device volume, quieter than conversation) and place your phone 2–3 feet from your pillow. When your room is quiet, **Sleep Music fading to silence** is healthiest; when morning street/household noise spikes are unavoidable, a low **Morning Noise Shield** (Brown Noise or Soft Rain) protects you from micro-awakenings.

### B. Amplitude Modulation (Pulsing) vs. Binaural Beats
* **Amplitude Modulation (Speaker-Friendly):** Subtle rhythmic volume pulsing (5 Hz slowing to 2 Hz for sleep; 10 Hz Alpha or 16 Hz Beta for focus) is supported by neuroimaging (EEG/fMRI) studies for nudging brain rhythms without requiring headphones.
* **Binaural Beats (Headphones Required):** Recent 2023–2025 clinical systematic reviews show:
  * **Strongest proven benefit:** Reducing **stress, anxiety, heart rate, and physical tension** (especially in high-stress settings—making a 6 Hz Theta session ideal for decompressing after a shift).
  * **Pre-sleep support:** Meta-analyses show meaningful reductions in insomnia severity, though wearing headphones overnight is uncomfortable, so short 15-minute pre-sleep sessions work best.
  * **Focus & memory claims:** A 2023 systematic review (Ingendoh et al., *PLOS ONE*) found mixed EEG entrainment results across studies—effects vary by person and feel much smoother when blended behind soft Brown/Pink noise.

### C. Desk Sitting & Short Walk Breaks
* Clinical trials (including Columbia University studies and large workplace cohorts in the *British Journal of Sports Medicine*) show the practical sweet spot is standing up every **45 to 60 minutes** for a **3-to-5-minute light walk**. This improves blood sugar control, blood flow, and alertness without breaking deep work momentum.

### D. Android & Windows Offline Web App (PWA) Engineering
* **Android Lock-Screen Survival:** Android Chrome suspends pure Web Audio (`AudioContext`) shortly after the screen locks unless anchored by an active HTML5 `<audio>` stream and registered with the **Media Session API** (`navigator.mediaSession`).
* **Windows Desktop Compatibility:** The original blueprint locked `"orientation": "portrait"`, which restricts desktop windows. Removing that lock and adding a responsive two-column layout lets the app feel native on both a vertical phone and a wide Windows monitor.
* **Offline Audio Caching:** Browsers issue HTTP `Range` (`bytes=...`) requests for MP3s; naive Service Worker caches fail offline unless they slice cached buffers into `206 Partial Content` responses or load buffers cleanly into Web Audio memory.

---

## 3. What Is Built

The app was simplified on purpose: every tab is "pick one thing, press Start", and while something plays the screen shows only the time left and Stop. Sections 1 and 2 above record the original aims and research; some of what they describe (sliders, extra sounds, presets) has since been removed.

* **Sleep:** Deep Calm (music, then silence), Morning Shield (music, then 6 hours of brown noise) and Instant Shield (music and rain together). Music runs 30 or 60 minutes and fades over its last 2.
* **Focus:** the `focus-alpha` track with a 10 Hz pulse and a little brown noise, 25, 45 or 60 minute blocks, then a 5 minute walk break with a chime.
* **Beats:** Unwind (6 Hz, 25 min), Before sleep (3 Hz over the sleep music, 15 min), Calm flow (10 Hz, 30 min). Headphones needed.
* **`index.html`, `styles.css`, `app.js`:** one centred column. Countdowns read the clock, so a locked phone cannot stretch a session. Choices are saved on the device.
* **`audio-engine.js`:** Web Audio mixer. The long sleep track is streamed through two media elements with a 15 s crossfade from end to start; the rain file loops between second 1 and duration minus 1.
* **`service-worker.js`:** offline use. The long track has its own cache, so bump `MUSIC_CACHE` if that file changes.
* **`audio/`:** `sleep-deep.mp3` and `loop-rain.mp3` (composed by `tools/compose/compose.js`), `focus-alpha.mp3`.

---

## 4. Logic Behind the Key Decisions

1. **Plain HTML, CSS and JavaScript:** no build step, nothing to pay for, works offline.
2. **One choice and one button:** fixed, sensible levels instead of sliders; loudness is set with the device's volume buttons.
3. **Music that fades to silence by default:** noise is there only when a shield is chosen.
4. **Network-first app files, cache-first audio:** updates appear on reload while online, and playback works in airplane mode.
