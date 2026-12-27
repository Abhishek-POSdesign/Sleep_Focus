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

## 3. What Was Built

Every file lives cleanly inside `d:\Sleep & Focus Music App\`:

* **`index.html` & `styles.css`**
  * Pure-black (`#000000`) OLED night theme with dim warm amber (Sleep), calm teal (Focus), and soft lavender (Binaural) accents.
  * Single-column thumb-friendly layout on **Android**; automatic two-column dashboard on **Windows** (controls on the left, sticky Play/Timers card and Track Library on the right).
  * **One-Tap Quick Presets** on every tab (`Morning Shield (Auto)`, `Quiet Room (Music Only)`, `Instant Shield (Noisy Now)`; `Calm Reading`, `Deep Work`, `Noisy Room Blocker`; `Post-Shift Decompress`, `Pre-Sleep Calm`, `Calm Flow`, `Alert Work`, `Sharp Sprint`).
  * **Bedside volume tip** (`30%–40%` device volume, 2–3 ft from pillow) shown in Sleep mode.
* **`audio-engine.js`**
  * **Built-in Live Synthesis:** Paul Kellet **Pink Noise**, leaky-integrated **Brown Noise** (340 Hz lowpass), synthesized **Soft Rain** and **Distant Ocean** fallbacks, and harmonic ambient pads—so the app works with zero MP3s if needed.
  * **Gap-Free MP3 Crossfade Looper:** Loads MP3s into `AudioBuffer` memory and crossfades loop transitions over 2.5 seconds with zero clicks or silence gaps.
  * **LFO Amplitude Modulation:** Smooth 5 Hz &rarr; 2 Hz ramp over 20 minutes for Sleep; 10 Hz / 16 Hz pulsing for Focus.
  * **True Stereo Binaural Generator:** Dedicated left/right `StereoPannerNode` oscillators (`carrier` left, `carrier + beatHz` right) mixable with Brown Noise, Pink Noise, or Ambient Pad.
  * **Two-Phase Sleep Fading & Auto-Handoff:** Supports both starting the shield together OR waiting until the final 2 minutes of Sleep Music to smoothly fade out music while fading in the Morning Shield (`fadeInShieldLayer`).
  * **Android Keep-Alive:** Generates a self-contained 1-second silent WAV Data URI played in a hidden `<audio loop>` element whenever audio is running, plus `visibilitychange` `AudioContext.resume()` recovery.
  * **Gentle Walk Chime:** Synthesizes soft two-note harmonic chimes when Focus walk breaks start and end.
* **`app.js`**
  * Persistent `localStorage` settings, live preset matching/highlighting, independent dual Sleep timers (`Morning Shield (Queued)` countdown until handoff), Focus **45m work / 5m walk (or 15m break)** cycle with break banner & optional browser notifications, Windows keyboard shortcuts (`Space`, `1`, `2`, `3`), Media Session lock-screen & keyboard media-key handlers, and local MP3 file picker fallback.
* **`manifest.json`, `service-worker.js`, `icons/icon-192.png`, `icons/icon-512.png`**
  * Full offline installable PWA setup: Network-First for HTML/CSS/JS (so updates appear on one refresh while online, with instant offline fallback) and Cache-First with HTTP `206` Range slicing for MP3s and icons.
* **`audio/` (6 of 7 tracks installed)**
  * `sleep-deep.mp3` (62 minutes, composed by `tools/compose/compose.js`; streamed, not decoded into memory, with a 15 s crossfade from end to start; saved offline in its own cache, so bump `MUSIC_CACHE` if the file changes)
  * `sleep-drone.mp3` (from `Deep Analog Sleep Drone.mp3`; now used by the binaural "Ambient Pad")
  * `sleep-piano.mp3` (from `Nocturne Sleep Palette.mp3`)
  * `focus-alpha.mp3` (from `Focus Drift.mp3`)
  * `loop-rain.mp3`, `loop-ocean.mp3` (composed by the same script; looped between second 1 and duration minus 1)
  * *(Missing optional track: `focus-beta.mp3` — currently falls back cleanly to built-in Focus synth.)*

---

## 4. Logic Behind the Key Decisions

1. **Zero-Server, Zero-Dependency Vanilla Code:** Using plain HTML/CSS/JavaScript with Web Audio API means no build tools to break, instant loading, tiny file size, and \$0 ongoing hosting or subscription costs.
2. **One-Tap Presets + Full Sliders Underneath:** Beginners shouldn't have to guess `15%` vs `30%` noise mixes, yet power users still want manual control. Highlighting the active preset automatically whenever sliders match gives clarity without removing flexibility.
3. **"After Music Fades" as the Default Sleep Handoff:** Falling asleep to pure slow music (without background noise hiss), then automatically crossfading into low Brown Noise only during the final 2 minutes of the music timer protects deep sleep onset while guarding noisy morning hours.
4. **Keeping Binaural Beats Below the Backdrop Layer:** Pure sine tones at high volume feel fatiguing. Defaulting Binaural Tone Volume to `15%–20%` underneath `30%–35%` Brown/Pink noise keeps sessions comfortable for 15–30 minutes.
5. **Network-First App Shell + Cache-First Audio:** During testing, a pure Cache-First Service Worker kept serving old HTML on reload. Splitting the strategy gives both instant app updates when online and rock-solid Airplane Mode playback offline.

---

## 5. Future Upgrades

1. **Add `audio/focus-beta.mp3`:** Generate the 4th Lyria track (`120 BPM` rhythmic minimal focus electronic track) and drop it into `audio/focus-beta.mp3` so **Alert Focus (16 Hz)** uses a full custom track instead of the built-in synth.
2. **Deploy Online for Free (Android Home-Screen Install):** Upload this folder to **Cloudflare Pages** (drag-and-drop) or **GitHub Pages** to get a free permanent `https://` link so you can install the app onto your Android phone and test **Airplane Mode** + overnight locked-screen playback.
3. **Gentle Dawn Wake-Up Chime:** Optional progressive 60-second soft chime at the end of a 6-hour Morning Noise Shield so you wake up gently after a shift sleep block.
4. **Custom "Save My Mix" Slots:** Let you save your own tweaked slider mixes alongside the built-in science presets.
5. **Simple Settings Share Code:** A small copy/paste text code (or QR code) to mirror your favorite settings between Windows and Android without needing a login server.
