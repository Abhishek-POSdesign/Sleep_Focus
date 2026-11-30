# Shift-Worker Sleep & Focus Audio App — Project Specification

> **Purpose of this document:** This file serves as both the personal project plan and the master technical specification for building a zero-subscription, offline-capable Sleep and Focus Progressive Web App (PWA) inside **Antigravity**.

---

## 1. Project Overview & User Requirements

### Goal
Build a lightweight, personal audio web app that replaces paid brainwave/sleep apps (such as Mind Wave) and ineffective guided sleep meditations (such as CultFit) with a science-backed, zero-subscription alternative.

### Core Functional Requirements
1. **Two Distinct Audio Modes:**
   * **Shift-Worker Deep Sleep Mode:** Helps initiate sleep and maintain deep sleep late at night or early in the morning.
   * **Deep Focus Mode:** Enhances sustained concentration for studying, reading, planning, or deep work.
2. **Phone-First, PC-Independent Operation:**
   * The user shuts down their PC before going to bed; therefore, the app must run natively and reliably on a **mobile phone (Android)** with the **screen locked** and with **zero internet connection** (works in Airplane Mode).
3. **Zero Ongoing Cost:**
   * No monthly app subscriptions and no live streaming AI API costs.
   * Audio music/ambient assets are generated **once** using existing free/included tools and bundled directly inside the app.
   * Brainwave modulation and noise masking (Pink/Brown noise) are synthesized mathematically in real time on the device for free.

### Available Tools & Accounts
* **IDE / Builder:** Antigravity (primary workspace for building and previewing); Claude (optional backup for debugging complex audio code).
* **Music Generation:** Google AI Pro (Gemini with Lyria 3.5) for generating full 2-to-3-minute instrumental tracks.
* **Ambient Loop Generation:** ElevenLabs Free Account (10,000 credits/month) for generating short, seamless nature sound loops.
* **Free Hosting for Mobile Install:** GitHub Pages or Cloudflare Pages.

---

## 2. Research Findings & Acoustic Strategy

### Why Guided Meditations (e.g., CultFit) Fail for Deep Sleep
1. **Cognitive Load from Voice:** Spoken instructions require active mental processing and compliance. While helpful for initial relaxation, human speech prevents the brain from shutting down conscious awareness to transition into deep slow-wave sleep (Stage N3).
2. **Premature Stop Time:** Guided tracks typically end after 15 to 30 minutes, leaving the sleeper in silence right before daytime/morning environmental noise begins.

### Key Challenges of Early-Morning / Shift-Worker Sleep
* **Circadian Wake Pressure:** Sleeping late at night or early in the morning works against the body clock, making sleep lighter and easier to fragment.
* **Acoustic Contrast (Noise Spikes):** Sudden jumps from silence to street traffic, horns, doors, or household chatter trigger micro-arousals that pull the brain out of deep sleep.

### Recommended Audio Architecture

#### Mode A: Shift-Worker Sleep (Two-Phase System)
Instead of a single track that stops after 30 minutes, Sleep Mode runs **two independent audio layers with separate timers**:

1. **Phase 1 — Sleep Initiation Layer (Runs 30 to 60 minutes, then smoothly fades out):**
   * **Music Style:** Ultra-slow instrumental ambient drones or sparse piano (under 60 BPM), zero vocals, zero catchy melodies, and flat dynamics (no sudden loud crescendos).
   * **Speaker-Friendly Brainwave Modulation (No Headphones Needed):** Avoid binaural beats for sleep because headphones are uncomfortable overnight. Use subtle **Amplitude Modulation (gentle rhythmic volume pulsing)** that works directly from a phone speaker. Start in **Theta (5 Hz)** to ease racing thoughts and smoothly ramp down to **Delta (2 Hz)** over 20 minutes.
2. **Phase 2 — Morning Noise Shield Layer (Runs 2 to 7 hours or Continuous):**
   * **Pink Noise or Brown Noise (or Seamless Soft Rain):** Provides a constant acoustic floor that flattens sudden morning noise spikes so external sounds do not jolt the sleeper awake.
   * **Pink Noise:** Best research support for noise masking and slow-wave sleep stability.
   * **Brown Noise:** Deeper, warmer low-frequency rumble with no sharp hiss; often more comfortable for multi-hour playback.
   * *(Lifestyle pairing note: Audio works best alongside a dark room/eye mask and cool room temperature to counter morning circadian signals.)*

#### Mode B: Deep Focus
Uses **Amplitude Modulation** layered subtly onto steady, lyric-free instrumental music to reduce mind-wandering without annoying audible beeps:
* **Calm Focus (Reading, Planning, Learning):** 70 to 90 BPM smooth instrumental track + subtle **10 Hz (Alpha)** amplitude modulation.
* **Active Focus (Building, Analyzing, Deep Work):** 110 to 125 BPM rhythmic instrumental track + subtle **16 Hz (Low-to-Mid Beta)** amplitude modulation.
* **Optional Noise Underlay:** Independent slider (0% to 40%) to blend subtle Brown Noise behind the music to block room distractions.

---

## 3. One-Time Audio Asset Generation Plan

Before (or alongside) coding, generate 6 small MP3 files and place them in the `/audio` directory (target total size: under 25 MB so offline caching is fast).

### A. Instrumental Music via Google AI Pro (Gemini / Lyria 3.5)
Generate 4 instrumental tracks (2 to 3 minutes each) and save them as MP3 files:

1. **`audio/sleep-drone.mp3`**
   > *Prompt:* "3-minute ultra-slow ambient sleep drone, under 55 BPM, warm low analog synth pads, very dark and soothing, zero percussion, zero vocals, no sudden volume changes, flat calm dynamics, designed to loop smoothly."
2. **`audio/sleep-piano.mp3`**
   > *Prompt:* "3-minute minimalist slow ambient piano and soft warm strings, 50 BPM, sparse gentle notes with long soft reverb, zero drums, zero vocals, flat quiet volume throughout for deep sleep."
3. **`audio/focus-alpha.mp3`**
   > *Prompt:* "3-minute steady instrumental lo-fi ambient electronic track, 85 BPM, smooth predictable groove, warm soft electric keys, no vocals, no dramatic drops or loud melodies, calm background study music."
4. **`audio/focus-beta.mp3`**
   > *Prompt:* "3-minute steady rhythmic instrumental minimal ambient electronic focus track, 120 BPM, clean pulsing bassline, subtle soft percussion, zero vocals, no distracting solos, repetitive hypnotic flow for deep work."

### B. Seamless Nature Loops via ElevenLabs Free (Sound Effects)
Enable the **Loop** toggle and generate 15-to-20-second seamless clips (uses roughly 200 to 800 credits per clip):

5. **`audio/loop-rain.mp3`**
   > *Prompt:* "Steady soft rain falling evenly on a distant roof, no thunder, smooth constant texture, calm sleep ambience."
6. **`audio/loop-ocean.mp3`**
   > *Prompt:* "Deep soft distant ocean waves rolling slowly, muffled and warm, no seagulls, no sharp splashes, steady sleep background."

*(Note: Do NOT generate Pink Noise or Brown Noise as MP3 files. They will be synthesized infinitely and glitch-free in code using the Web Audio API for 0 MB of storage.)*

---

## 4. Technical Build Specification (For Antigravity)

### Target Architecture
Build a **mobile-first Progressive Web App (PWA)** using clean, dependency-free **HTML5, CSS3, and Vanilla JavaScript** (no heavy frameworks or backend server required).

### Recommended Folder Structure
```text
sleep-music/
├── PROJECT_SPEC.md        # This specification file
├── index.html             # Single-page mobile-first interface
├── styles.css             # Pure-black OLED dark theme styling
├── app.js                 # UI controls, state, timers, Media Session integration
├── audio-engine.js        # Web Audio API mixer, noise generators, LFO modulation, crossfading
├── manifest.json          # PWA installation metadata (standalone display)
├── service-worker.js      # Offline caching for app shell + /audio/*.mp3 files
├── icons/
│   ├── icon-192.png       # App icon (192x192)
│   └── icon-512.png       # App icon (512x512)
└── audio/
    ├── sleep-drone.mp3
    ├── sleep-piano.mp3
    ├── focus-alpha.mp3
    ├── focus-beta.mp3
    ├── loop-rain.mp3
    ├── loop-ocean.mp3
    └── silence.mp3        # Tiny 1-second silent MP3 for Android lock-screen keep-alive
```

### UI / UX Design Requirements
* **OLED Pure-Black Theme:** Background `#000000`, subtle dark gray cards `#111111`, muted dim accents (warm amber/indigo for Sleep; soft teal/blue for Focus) so opening the app at 4:00 AM emits almost zero blue light.
* **Single-Screen Layout:** Zero nested menus. Everything fits cleanly on a mobile viewport with large, thumb-friendly buttons and sliders.
* **Top Mode Switcher:** Two prominent tabs: **Shift Sleep** and **Deep Focus**.
* **Shift Sleep Controls:**
  * **Music Selector:** Warm Drone / Soft Piano / None (Noise Only) + Music Volume Slider.
  * **Sleep Music Fade Timer:** `30m` | `45m` | `60m` (smoothly fades Phase 1 music + Delta pulse down to 0% over the final 2 minutes).
  * **Delta Pulse Depth Slider (0% to 30%):** Applies gentle amplitude modulation that automatically ramps from $5\text{ Hz}$ (Theta) down to $2\text{ Hz}$ (Delta) over the first 20 minutes of playback, with a small live readout showing current Hz.
  * **Morning Noise Shield Selector:** Off / Pink Noise / Brown Noise / Soft Rain / Distant Ocean + Shield Volume Slider.
  * **Noise Shield Timer:** `2h` | `4h` | `6h` | `Continuous` (runs independently of the Sleep Music timer and fades out over the final 2 minutes if a timer is set).
  * **Primary Action Button:** Large Play / Pause button + subtle countdown display for both active timers.
* **Deep Focus Controls:**
  * **Track Selector:** Calm Focus (Alpha) / Active Focus (Beta) + Music Volume Slider.
  * **Focus Pulse Toggle & Depth:** Off / Calm ($10\text{ Hz}$) / Active ($16\text{ Hz}$) with gentle modulation depth slider (0% to 25%).
  * **Brown Noise Underlay Slider:** 0% to 40%.
  * **Session Timer:** `25m` | `50m` | `Continuous` (gentle chime or smooth fade at end of session).

### Audio Engine Specifications (`audio-engine.js`)
1. **Graceful Missing-File Handling:** If the user tests the app before dropping MP3 files into `/audio`, the app must NOT crash. It should display a subtle notice for missing MP3 tracks while still allowing live Web Audio Pink Noise, Brown Noise, and synthesized ambient drone fallback to work immediately.
2. **Real-Time Noise Synthesis (Web Audio API):**
   * **Pink Noise:** Implement Paul Kellet's refined pink noise filter over a looping 5-second `AudioBuffer` (smoothly crossfaded at buffer edges so there are zero clicks).
   * **Brown Noise:** Implement integrated white noise with a gentle low-pass filter (around $300\text{ Hz}$ to $400\text{ Hz}$) to produce a warm, deep rumble free of harsh hiss.
3. **Smooth Amplitude Modulation (Brainwave Pulse):**
   * Route the music gain node through a dedicated modulation `GainNode` driven by a low-frequency sine `OscillatorNode` (LFO).
   * Keep modulation smooth and subtle (maximum depth 30% so audio never chops abruptly to silence).
   * For Sleep Mode, schedule `lfo.frequency.setValueAtTime(5, now)` followed by `lfo.frequency.linearRampToValueAtTime(2, now + 1200)` (20-minute ramp from $5\text{ Hz}$ down to $2\text{ Hz}$).
4. **Seamless Crossfade Looping for MP3 Tracks:**
   * Do not rely on basic abrupt `<audio loop>` restarts if a track has slight silence at the ends. Implement dual-deck crossfading (3-second overlap fade-out / fade-in) OR Web Audio buffer crossfading so loops transition invisibly.
5. **Gentle Fade-In & Fade-Out:**
   * Fade in smoothly over 2 seconds when pressing Play.
   * Fade out smoothly over 120 seconds (2 minutes) when a sleep timer finishes so sudden silence never startles the user awake.

### CRITICAL: Android Lock-Screen & Background Playback Fix
Mobile browsers (especially Chrome on Android) automatically suspend pure Web Audio API contexts 1 to 2 minutes after the phone screen locks unless an active HTML `<audio>` element is playing.

**Mandatory Implementation Rules:**
1. **Keep-Alive `<audio>` Element:** Always maintain an active HTML `<audio>` playback stream whenever the app is playing—either by routing the main music playback through an `<audio>` element connected to the audio context, or by looping a tiny silent `audio/silence.mp3` (or generated silent WAV Data URI) in an `<audio loop>` tag whenever pure Web Audio noise is running.
2. **Media Session API (`navigator.mediaSession`):**
   * Populate `navigator.mediaSession.metadata` with the active mode name (e.g., *"Shift Sleep — Morning Shield Active"* or *"Deep Focus — Active Beta"*), artist (*"Personal Sleep & Focus"*), and app icon artwork.
   * Bind `play`, `pause`, and `stop` action handlers so the user can pause or resume directly from the Android lock screen and notification shade.
3. **AudioContext Resume Guard:** Listen for `visibilitychange` events and ensure `audioContext.resume()` is safely called if the browser pauses context state on focus shifts.

### Offline PWA Specifications
* **`manifest.json`:** Set `"display": "standalone"`, `"orientation": "portrait"`, `"background_color": "#000000"`, and `"theme_color": "#000000"`.
* **`service-worker.js`:** Use a Cache-First strategy that pre-caches `index.html`, `styles.css`, `app.js`, `audio-engine.js`, `manifest.json`, icons, and all available files in `/audio/` so the app launches and plays reliably in Airplane Mode.

---

## 5. Step-by-Step Build & Deployment Workflow

### Step 1: Prepare Project Folder
1. Create a folder named `sleep-music` on your PC.
2. Save this `PROJECT_SPEC.md` file inside it.
3. Create an `audio/` subfolder and save your generated MP3 files from Google AI Pro (Lyria 3.5) and ElevenLabs inside it (optional: you can also build and test the app first with the live Pink/Brown noise and drop MP3s in right after).

### Step 2: Kickoff Prompt for Antigravity
Open the `sleep-music` folder in **Antigravity** and paste the following prompt:

> *"Read `PROJECT_SPEC.md` carefully and build the complete Shift-Worker Sleep & Focus PWA following every requirement in Section 4. Make sure the OLED pure-black mobile UI, dual independent Sleep timers (Music Fade + Morning Noise Shield), live Web Audio Pink/Brown noise generators, $5\text{ Hz}$ to $2\text{ Hz}$ Theta-to-Delta amplitude modulation ramp, Focus $10\text{ Hz}$ / $16\text{ Hz}$ modulation, seamless crossfade looping, offline Service Worker caching, and the Android lock-screen Media Session + silent keep-alive `<audio>` fix are all properly implemented. Ensure the app works cleanly even if some MP3 files are not yet added to `/audio`."*

### Step 3: Local Testing
1. Preview the app in Antigravity using mobile viewport mode (e.g., 390x844).
2. Test Sleep Mode: verify music fades smoothly while the Morning Noise Shield continues uninterrupted.
3. Test Focus Mode: verify switching between $10\text{ Hz}$ Calm and $16\text{ Hz}$ Active modulation and adjusting Brown Noise underlay produces zero audio clicks.

### Step 4: Free Hosting (So It Works When PC Is Off)
1. Create a free repository on **GitHub** (e.g., `my-sleep-app`) and push the `sleep-music` folder (or drag-and-drop it into **Cloudflare Pages**).
2. Enable **GitHub Pages** (Settings -> Pages -> Deploy from `main` branch). You will receive a permanent HTTPS link (HTTPS is required for PWA offline installation).

### Step 5: Install & Verify on Android Phone
1. Open your HTTPS link in **Chrome** on your Android phone.
2. Wait 5 to 10 seconds for the Service Worker to cache your MP3 files, then tap Chrome's menu (three dots) -> **Add to Home Screen** / **Install App**.
3. Open the installed app icon from your home screen, start **Shift Sleep**, and **lock your phone screen** for 10 minutes to verify audio continues smoothly and lock-screen controls appear.
4. *(Recommended Android tweak)* If your phone aggressively kills background apps overnight, go to Android **Settings -> Apps -> Chrome -> App battery usage** and set it to **Unrestricted**.
5. Optional final test: Turn on **Airplane Mode** and launch the app from your home screen to confirm 100% offline playback.