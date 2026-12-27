/* NightShift Audio Engine — Web Audio API mixer, noise synthesis, LFO modulation,
 * gap-free MP3 crossfading, true stereo binaural beats, and Android lock-screen keep-alive.
 */

(function (global) {
  'use strict';

  const TRACK_IDS = [
    'sleep-deep',
    'sleep-drone',
    'sleep-piano',
    'focus-alpha',
    'focus-beta',
    'loop-rain',
    'loop-ocean'
  ];

  // Very long tracks are streamed instead of being decoded into memory
  // (62 minutes of decoded stereo would need more than 1 GB).
  // overlap: seconds in which the end of the track crossfades into its beginning.
  const STREAM_TRACKS = {
    'sleep-deep': { url: 'audio/sleep-deep.mp3', overlap: 15 }
  };

  function equalPowerCurve(from, to) {
    const curve = new Float32Array(64);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * (Math.PI / 2);
      curve[i] = to > from ? from + (to - from) * Math.sin(x) : to + (from - to) * Math.cos(x);
    }
    return curve;
  }

  // Create a tiny valid 1-second silent WAV Data URI for Android Chrome keep-alive
  function createSilentWavDataUri() {
    const sampleRate = 8000;
    const numSamples = sampleRate; // 1 second
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    function writeStr(offset, str) {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    }

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM
    view.setUint16(20, 1, true);  // Linear PCM
    view.setUint16(22, 1, true);  // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);
    // Samples default to 0 (silence)

    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return 'data:audio/wav;base64,' + btoa(binary);
  }

  class NightShiftAudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;

      // Primary Music Bus (with LFO amplitude modulation)
      this.musicBusGain = null;
      this.musicFadeGain = null;
      this.modCarrierGain = null;
      this.lfoOsc = null;
      this.lfoDepthGain = null;

      // Shield / Noise Underlay Bus
      this.shieldBusGain = null;
      this.shieldFadeGain = null;

      // Binaural Stereo Bus
      this.binauralBusGain = null;
      this.binauralLeftOsc = null;
      this.binauralRightOsc = null;
      this.binauralLeftPan = null;
      this.binauralRightPan = null;

      // Pre-computed noise buffers
      this.pinkBuffer = null;
      this.brownBuffer = null;

      // Decoded MP3 buffers & availability
      this.trackBuffers = {};
      this.trackSources = {}; // 'mp3' | 'local' | 'synth'
      this.streams = {}; // media elements for STREAM_TRACKS, created on first use

      // Active playback handles
      this.activeMusicStopper = null;
      this.activeShieldStopper = null;
      this.isPlaying = false;
      this.activeMode = 'sleep';

      // Ramp tracking for UI Hz readout
      this.sleepRampStartTime = null;
      this.sleepRampDurationSec = 1200; // 20 minutes

      // Android Chrome background lock-screen keep-alive element
      this.keepAliveEl = document.createElement('audio');
      this.keepAliveEl.src = createSilentWavDataUri();
      this.keepAliveEl.loop = true;
      this.keepAliveEl.volume = 0.01;
      this.keepAliveEl.preload = 'auto';
      this.keepAliveEl.setAttribute('playsinline', '');
      this.keepAliveEl.style.display = 'none';
      document.body.appendChild(this.keepAliveEl);

      this.onLibraryChange = null;

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.isPlaying && this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      });
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 1.0;
        this.masterGain.connect(this.ctx.destination);

        // Music Chain: source -> modCarrierGain -> musicFadeGain -> musicBusGain -> masterGain
        this.modCarrierGain = this.ctx.createGain();
        this.modCarrierGain.gain.value = 1.0;

        this.musicFadeGain = this.ctx.createGain();
        this.musicFadeGain.gain.value = 1.0;

        this.musicBusGain = this.ctx.createGain();
        this.musicBusGain.gain.value = 0.45;

        this.modCarrierGain.connect(this.musicFadeGain);
        this.musicFadeGain.connect(this.musicBusGain);
        this.musicBusGain.connect(this.masterGain);

        // LFO for Amplitude Modulation
        this.lfoOsc = this.ctx.createOscillator();
        this.lfoOsc.type = 'sine';
        this.lfoOsc.frequency.value = 5;
        this.lfoDepthGain = this.ctx.createGain();
        this.lfoDepthGain.gain.value = 0;
        this.lfoOsc.connect(this.lfoDepthGain);
        this.lfoDepthGain.connect(this.modCarrierGain.gain);
        this.lfoOsc.start();

        // Shield / Noise Chain: source -> shieldFadeGain -> shieldBusGain -> masterGain
        this.shieldFadeGain = this.ctx.createGain();
        this.shieldFadeGain.gain.value = 1.0;

        this.shieldBusGain = this.ctx.createGain();
        this.shieldBusGain.gain.value = 0.28;

        this.shieldFadeGain.connect(this.shieldBusGain);
        this.shieldBusGain.connect(this.masterGain);

        // Binaural Stereo Chain
        this.binauralBusGain = this.ctx.createGain();
        this.binauralBusGain.gain.value = 0;
        this.binauralBusGain.connect(this.masterGain);

        this.pinkBuffer = this._buildNoiseBuffer('pink', 6);
        this.brownBuffer = this._buildNoiseBuffer('brown', 6);
      }

      if (this.ctx.state === 'suspended') {
        return this.ctx.resume();
      }
      return Promise.resolve();
    }

    _buildNoiseBuffer(type, durationSec) {
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * durationSec);
      const buffer = this.ctx.createBuffer(2, len, sr);

      for (let ch = 0; ch < 2; ch++) {
        const data = buffer.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        let lastOut = 0;

        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          if (type === 'pink') {
            // Paul Kellet's refined pink noise filter
            b0 = 0.99886 * b0 + white * 0.0555179;
            b1 = 0.99332 * b1 + white * 0.0750759;
            b2 = 0.96900 * b2 + white * 0.1538520;
            b3 = 0.86650 * b3 + white * 0.3104856;
            b4 = 0.55000 * b4 + white * 0.5329522;
            b5 = -0.7616 * b5 - white * 0.0168980;
            data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
            b6 = white * 0.115926;
          } else {
            // Leaky integration brown noise
            lastOut = (lastOut + 0.02 * white) / 1.02;
            data[i] = lastOut * 2.8;
          }
        }

        // Crossfade buffer edges (2048 samples) for completely click-free looping
        const fadeLen = Math.min(2048, Math.floor(len / 8));
        for (let i = 0; i < fadeLen; i++) {
          const t = i / fadeLen;
          const tailIdx = len - fadeLen + i;
          const mixed = data[tailIdx] * (1 - t) + data[i] * t;
          data[i] = mixed;
          data[tailIdx] = mixed;
        }
      }
      return buffer;
    }

    async probeBundledTracks() {
      // Only fetch over http/https; file:// cannot fetch relative MP3s without user file picker
      const canFetch = global.location.protocol === 'http:' || global.location.protocol === 'https:';
      for (const id of TRACK_IDS) {
        if (!this.trackSources[id]) {
          this.trackSources[id] = 'synth';
        }
        if (!canFetch) continue;
        if (STREAM_TRACKS[id]) {
          // Nothing to download up front; it streams when played
          this.trackSources[id] = 'mp3';
          continue;
        }
        try {
          const res = await fetch(`audio/${id}.mp3`);
          if (res.ok) {
            const arr = await res.arrayBuffer();
            await this.ensureContext();
            const decoded = await this.ctx.decodeAudioData(arr);
            this.trackBuffers[id] = decoded;
            this.trackSources[id] = 'mp3';
          }
        } catch (_) {
          // Graceful fallback to synth
        }
      }
      if (typeof this.onLibraryChange === 'function') {
        this.onLibraryChange(this.getTrackSummary());
      }
    }

    async loadLocalFiles(fileList) {
      await this.ensureContext();
      let loadedCount = 0;

      for (const file of fileList) {
        const lower = file.name.toLowerCase();
        const matchedId = TRACK_IDS.find((id) => !STREAM_TRACKS[id] && lower.includes(id));
        if (!matchedId) continue;
        try {
          const arr = await file.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.trackBuffers[matchedId] = decoded;
          this.trackSources[matchedId] = 'local';
          loadedCount++;
        } catch (_) {
          // Ignore invalid file
        }
      }

      if (typeof this.onLibraryChange === 'function') {
        this.onLibraryChange(this.getTrackSummary());
      }
      return loadedCount;
    }

    getTrackSummary() {
      return TRACK_IDS.map((id) => ({
        id,
        source: this.trackSources[id] || 'synth'
      }));
    }

    _startCrossfadedBufferLoop(buffer, destNode, fadeSec = 2.5) {
      let stopped = false;
      let activeSources = [];
      const dur = buffer.duration;
      const overlap = Math.min(fadeSec, dur * 0.25);
      let timerId = null;

      const scheduleNext = (immediate) => {
        if (stopped) return;
        const now = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;

        const g = this.ctx.createGain();
        src.connect(g);
        g.connect(destNode);

        if (immediate) {
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(1.0, now + 1.2);
        } else {
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(1.0, now + overlap);
        }

        const fadeOutStart = now + Math.max(0.5, dur - overlap);
        g.gain.setValueAtTime(1.0, fadeOutStart);
        g.gain.linearRampToValueAtTime(0.0001, now + dur);

        src.start(now);
        src.stop(now + dur + 0.05);
        activeSources.push({ src, g });
        activeSources = activeSources.filter((item) => item.src);

        src.onended = () => {
          try {
            src.disconnect();
            g.disconnect();
          } catch (_) {}
        };

        const waitMs = Math.max(400, (dur - overlap) * 1000);
        timerId = setTimeout(() => scheduleNext(false), waitMs);
      };

      scheduleNext(true);

      return () => {
        stopped = true;
        if (timerId) clearTimeout(timerId);
        const now = this.ctx.currentTime;
        for (const item of activeSources) {
          try {
            item.g.gain.cancelScheduledValues(now);
            item.g.gain.setValueAtTime(item.g.gain.value, now);
            item.g.gain.linearRampToValueAtTime(0.0001, now + 0.35);
            item.src.stop(now + 0.4);
          } catch (_) {}
        }
        activeSources = [];
      };
    }

    // Two "decks" per long track take turns, so the end can crossfade into the start
    _getStream(id) {
      if (!this.streams[id]) {
        const decks = [0, 1].map(() => {
          const el = document.createElement('audio');
          el.src = STREAM_TRACKS[id].url;
          el.preload = 'none';
          el.setAttribute('playsinline', '');
          el.dataset.track = id;
          el.style.display = 'none';
          document.body.appendChild(el);
          const gain = this.ctx.createGain();
          gain.gain.value = 0;
          this.ctx.createMediaElementSource(el).connect(gain);
          gain.connect(this.modCarrierGain);
          return { el, gain, plays: 0 };
        });
        this.streams[id] = { decks, current: 0, session: 0 };
      }
      return this.streams[id];
    }

    _startStreamLoop(id) {
      const { overlap } = STREAM_TRACKS[id];
      const stream = this._getStream(id);
      const session = ++stream.session;
      const live = () => stream.session === session;
      let synthStopper = null;

      // The file could not be played (for example offline before it was saved)
      const fallBack = () => {
        if (!live() || synthStopper) return;
        synthStopper = this._startSynthPad('sleep-drone', this.modCarrierGain);
      };

      const fade = (deck, to, seconds) => {
        const now = this.ctx.currentTime;
        const from = deck.gain.gain.value;
        deck.gain.gain.cancelScheduledValues(0);
        deck.gain.gain.setValueCurveAtTime(equalPowerCurve(from, to), now, seconds);
      };

      // Start the other deck from the beginning while the current one fades away
      const takeOver = (seconds) => {
        const old = stream.decks[stream.current];
        stream.current = 1 - stream.current;
        const deck = stream.decks[stream.current];
        fade(old, 0, seconds);
        deck.plays++;
        if (deck.el.error) deck.el.load();
        deck.el.currentTime = 0;
        fade(deck, 1, seconds);
        deck.el.play().catch((err) => {
          if (err && err.name !== 'AbortError') fallBack();
        });
      };

      const isCurrent = (el) => live() && el === stream.decks[stream.current].el;
      const onTime = (e) => {
        if (!isCurrent(e.target)) return;
        const left = e.target.duration - e.target.currentTime;
        if (left <= overlap) takeOver(Math.max(1, left));
      };
      const onEnded = (e) => { if (isCurrent(e.target)) takeOver(2); };
      const onError = (e) => { if (isCurrent(e.target)) fallBack(); };
      const listeners = [['timeupdate', onTime], ['ended', onEnded], ['error', onError]];
      stream.decks.forEach(({ el }) => listeners.forEach(([name, fn]) => el.addEventListener(name, fn)));

      takeOver(5);

      return () => {
        stream.session++;
        const now = this.ctx.currentTime;
        stream.decks.forEach((deck) => {
          listeners.forEach(([name, fn]) => deck.el.removeEventListener(name, fn));
          const value = deck.gain.gain.value;
          deck.gain.gain.cancelScheduledValues(0);
          deck.gain.gain.setValueAtTime(value, now);
          deck.gain.gain.linearRampToValueAtTime(0, now + 0.35);
          const plays = deck.plays;
          // Pause once silent, unless a new session has taken this deck again
          setTimeout(() => { if (deck.plays === plays) deck.el.pause(); }, 450);
        });
        if (synthStopper) synthStopper();
      };
    }

    // Bundled rain and ocean files hold [last second][loop][first second],
    // so looping between second 1 and duration - 1 has no audible join
    _startPaddedLoop(buffer, destNode) {
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopStart = 1;
      src.loopEnd = buffer.duration - 1;

      const outGain = this.ctx.createGain();
      outGain.gain.setValueAtTime(0.0001, now);
      outGain.gain.linearRampToValueAtTime(1.0, now + 1.8);
      src.connect(outGain);
      outGain.connect(destNode);
      src.start(now, 1);

      return () => {
        const t = this.ctx.currentTime;
        outGain.gain.cancelScheduledValues(t);
        outGain.gain.setValueAtTime(outGain.gain.value, t);
        outGain.gain.linearRampToValueAtTime(0.0001, t + 0.4);
        setTimeout(() => {
          try { src.stop(); src.disconnect(); outGain.disconnect(); } catch (_) {}
        }, 450);
      };
    }

    _startSynthPad(trackId, destNode) {
      const now = this.ctx.currentTime;
      const padGain = this.ctx.createGain();
      padGain.gain.setValueAtTime(0.0001, now);
      padGain.gain.linearRampToValueAtTime(0.28, now + 2.0);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = trackId === 'focus-beta' ? 620 : trackId === 'focus-alpha' ? 480 : 320;
      filter.Q.value = 0.7;

      filter.connect(padGain);
      padGain.connect(destNode);

      // Gentle chord voicings tuned to be soft and non-intrusive
      const chordMap = {
        'sleep-drone': [110, 164.81, 220],      // Warm A2-E3-A3
        'sleep-piano': [130.81, 196.0, 246.94], // Soft Cmaj7 pad
        'focus-alpha': [146.83, 220.0, 261.63], // Calm Dm7 pad
        'focus-beta': [164.81, 246.94, 329.63]  // Crisp E5 open pad
      };
      const freqs = chordMap[trackId] || chordMap['sleep-drone'];
      const oscs = [];

      freqs.forEach((f, idx) => {
        const osc = this.ctx.createOscillator();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        osc.detune.value = idx === 1 ? -4 : idx === 2 ? 4 : 0;

        const voiceGain = this.ctx.createGain();
        voiceGain.gain.value = idx === 0 ? 0.5 : 0.25;
        osc.connect(voiceGain);
        voiceGain.connect(filter);
        osc.start(now);
        oscs.push(osc);
      });

      // Slow breathing filter sweep
      const breathLfo = this.ctx.createOscillator();
      breathLfo.type = 'sine';
      breathLfo.frequency.value = trackId.startsWith('focus') ? 0.12 : 0.07;
      const breathDepth = this.ctx.createGain();
      breathDepth.gain.value = 90;
      breathLfo.connect(breathDepth);
      breathDepth.connect(filter.frequency);
      breathLfo.start(now);

      return () => {
        const t = this.ctx.currentTime;
        padGain.gain.cancelScheduledValues(t);
        padGain.gain.setValueAtTime(padGain.gain.value, t);
        padGain.gain.linearRampToValueAtTime(0.0001, t + 0.4);
        setTimeout(() => {
          oscs.forEach((o) => { try { o.stop(); o.disconnect(); } catch (_) {} });
          try { breathLfo.stop(); breathLfo.disconnect(); filter.disconnect(); padGain.disconnect(); } catch (_) {}
        }, 450);
      };
    }

    _startNoiseOrNature(type, destNode) {
      if (type === 'off') return null;

      // Rain/ocean files: the bundled ones loop exactly, a user's own file is crossfaded
      if ((type === 'loop-rain' || type === 'loop-ocean') && this.trackBuffers[type]) {
        return this.trackSources[type] === 'mp3'
          ? this._startPaddedLoop(this.trackBuffers[type], destNode)
          : this._startCrossfadedBufferLoop(this.trackBuffers[type], destNode, 2.0);
      }

      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = type === 'pink' || type === 'loop-rain' ? this.pinkBuffer : this.brownBuffer;
      src.loop = true;

      const outGain = this.ctx.createGain();
      outGain.gain.setValueAtTime(0.0001, now);
      outGain.gain.linearRampToValueAtTime(1.0, now + 1.8);

      const filter = this.ctx.createBiquadFilter();
      let waveLfo = null;

      if (type === 'brown') {
        filter.type = 'lowpass';
        filter.frequency.value = 340;
      } else if (type === 'pink') {
        filter.type = 'lowpass';
        filter.frequency.value = 2600;
      } else if (type === 'loop-rain') {
        // Soft distant roof rain synthesis fallback
        filter.type = 'bandpass';
        filter.frequency.value = 1150;
        filter.Q.value = 0.45;
      } else if (type === 'loop-ocean') {
        // Slow rolling muffled ocean wave synthesis fallback
        filter.type = 'lowpass';
        filter.frequency.value = 280;
        waveLfo = this.ctx.createOscillator();
        waveLfo.type = 'sine';
        waveLfo.frequency.value = 0.11; // ~9-second wave swell
        const waveDepth = this.ctx.createGain();
        waveDepth.gain.value = 180;
        waveLfo.connect(waveDepth);
        waveDepth.connect(filter.frequency);
        waveLfo.start(now);
      }

      src.connect(filter);
      filter.connect(outGain);
      outGain.connect(destNode);
      src.start(now);

      return () => {
        const t = this.ctx.currentTime;
        outGain.gain.cancelScheduledValues(t);
        outGain.gain.setValueAtTime(outGain.gain.value, t);
        outGain.gain.linearRampToValueAtTime(0.0001, t + 0.4);
        setTimeout(() => {
          try { src.stop(); src.disconnect(); } catch (_) {}
          if (waveLfo) { try { waveLfo.stop(); waveLfo.disconnect(); } catch (_) {} }
          try { filter.disconnect(); outGain.disconnect(); } catch (_) {}
        }, 450);
      };
    }

    _startMusicTrack(trackId) {
      if (this.activeMusicStopper) {
        this.activeMusicStopper();
        this.activeMusicStopper = null;
      }
      if (!trackId || trackId === 'none' || trackId === 'off') return;

      if (STREAM_TRACKS[trackId] && this.trackSources[trackId] === 'mp3') {
        this.activeMusicStopper = this._startStreamLoop(trackId);
      } else if (this.trackBuffers[trackId]) {
        this.activeMusicStopper = this._startCrossfadedBufferLoop(this.trackBuffers[trackId], this.modCarrierGain, 2.5);
      } else {
        this.activeMusicStopper = this._startSynthPad(trackId, this.modCarrierGain);
      }
    }

    _startShieldLayer(type) {
      if (this.activeShieldStopper) {
        this.activeShieldStopper();
        this.activeShieldStopper = null;
      }
      if (!type || type === 'off') return;
      this.activeShieldStopper = this._startNoiseOrNature(type, this.shieldFadeGain);
    }

    _stopBinauralOscs() {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.binauralBusGain.gain.cancelScheduledValues(now);
      this.binauralBusGain.gain.setValueAtTime(this.binauralBusGain.gain.value, now);
      this.binauralBusGain.gain.linearRampToValueAtTime(0.0001, now + 0.25);

      const left = this.binauralLeftOsc;
      const right = this.binauralRightOsc;
      const lp = this.binauralLeftPan;
      const rp = this.binauralRightPan;
      this.binauralLeftOsc = null;
      this.binauralRightOsc = null;
      this.binauralLeftPan = null;
      this.binauralRightPan = null;

      setTimeout(() => {
        [left, right].forEach((o) => { if (o) try { o.stop(); o.disconnect(); } catch (_) {} });
        [lp, rp].forEach((p) => { if (p) try { p.disconnect(); } catch (_) {} });
      }, 300);
    }

    _startBinauralOscs(carrierHz, beatHz, volPercent) {
      this._stopBinauralOscs();
      const now = this.ctx.currentTime;

      this.binauralLeftOsc = this.ctx.createOscillator();
      this.binauralRightOsc = this.ctx.createOscillator();
      this.binauralLeftOsc.type = 'sine';
      this.binauralRightOsc.type = 'sine';
      this.binauralLeftOsc.frequency.setValueAtTime(carrierHz, now);
      this.binauralRightOsc.frequency.setValueAtTime(carrierHz + beatHz, now);

      this.binauralLeftPan = this.ctx.createStereoPanner();
      this.binauralRightPan = this.ctx.createStereoPanner();
      this.binauralLeftPan.pan.value = -1;
      this.binauralRightPan.pan.value = 1;

      this.binauralLeftOsc.connect(this.binauralLeftPan);
      this.binauralRightOsc.connect(this.binauralRightPan);
      this.binauralLeftPan.connect(this.binauralBusGain);
      this.binauralRightPan.connect(this.binauralBusGain);

      this.binauralLeftOsc.start(now);
      this.binauralRightOsc.start(now);

      const target = (volPercent / 100) * 0.35; // Keep pure sine comfortable
      this.binauralBusGain.gain.cancelScheduledValues(now);
      this.binauralBusGain.gain.setValueAtTime(0.0001, now);
      this.binauralBusGain.gain.linearRampToValueAtTime(target, now + 1.5);
    }

    setModulation(mode, depthPercent, fixedHz) {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const depth = Math.max(0, Math.min(0.35, depthPercent / 100));

      // Keep total peak gain <= 1.0 by centering around (1 - depth / 2)
      const base = 1.0 - depth / 2;
      const amp = depth / 2;

      this.modCarrierGain.gain.cancelScheduledValues(now);
      this.modCarrierGain.gain.setTargetAtTime(base, now, 0.08);
      this.lfoDepthGain.gain.cancelScheduledValues(now);
      this.lfoDepthGain.gain.setTargetAtTime(amp, now, 0.08);

      this.lfoOsc.frequency.cancelScheduledValues(now);
      if (mode === 'sleep') {
        this.sleepRampStartTime = now;
        this.lfoOsc.frequency.setValueAtTime(5, now);
        this.lfoOsc.frequency.linearRampToValueAtTime(2, now + this.sleepRampDurationSec);
      } else {
        this.sleepRampStartTime = null;
        this.lfoOsc.frequency.setValueAtTime(fixedHz || 10, now);
      }
    }

    getCurrentSleepHz() {
      if (!this.ctx || this.sleepRampStartTime === null) return 5.0;
      const elapsed = Math.max(0, this.ctx.currentTime - this.sleepRampStartTime);
      const ratio = Math.min(1, elapsed / this.sleepRampDurationSec);
      return 5.0 - 3.0 * ratio;
    }

    async startSession(config) {
      await this.ensureContext();
      this.stopSession(true);

      this.activeMode = config.mode;
      this.isPlaying = true;
      const now = this.ctx.currentTime;

      // Reset fade buses smoothly
      this.musicFadeGain.gain.cancelScheduledValues(now);
      this.musicFadeGain.gain.setValueAtTime(1.0, now);
      this.shieldFadeGain.gain.cancelScheduledValues(now);
      this.shieldFadeGain.gain.setValueAtTime(1.0, now);

      if (config.mode === 'sleep') {
        this.setMusicVolume(config.sleepMusicVol);
        this.setShieldVolume(config.sleepShieldVol);
        this.setModulation('sleep', config.sleepPulseDepth);
        this._startMusicTrack(config.sleepTrack);
        const startShieldNow = config.sleepTrack === 'none' || config.sleepShieldStart !== 'after';
        if (startShieldNow) {
          this._startShieldLayer(config.sleepShieldType);
        }
      } else if (config.mode === 'focus') {
        const hz = config.focusTrack === 'focus-beta' ? 16 : 10;
        this.setMusicVolume(config.focusMusicVol);
        this.setShieldVolume(config.focusNoiseVol);
        this.setModulation('focus', config.focusPulseDepth, hz);
        this._startMusicTrack(config.focusTrack);
        this._startShieldLayer(config.focusNoiseVol > 0 ? 'brown' : 'off');
      } else if (config.mode === 'binaural') {
        this.setModulation('binaural', 0, 10);
        this._startBinauralOscs(config.binauralCarrier, config.binauralPreset, config.binauralVol);

        if (config.binauralBackdrop === 'sleep-drone') {
          this.setMusicVolume(config.binauralBackdropVol);
          this.setShieldVolume(0);
          this._startMusicTrack('sleep-drone');
        } else if (config.binauralBackdrop === 'brown' || config.binauralBackdrop === 'pink') {
          this.setMusicVolume(0);
          this.setShieldVolume(config.binauralBackdropVol);
          this._startShieldLayer(config.binauralBackdrop);
        }
      }

      // Engage Android lock-screen keep-alive anchor
      this.keepAliveEl.play().catch(() => {});
    }

    stopSession(immediate = false) {
      this.isPlaying = false;
      this.sleepRampStartTime = null;

      if (this.activeMusicStopper) {
        this.activeMusicStopper();
        this.activeMusicStopper = null;
      }
      if (this.activeShieldStopper) {
        this.activeShieldStopper();
        this.activeShieldStopper = null;
      }
      this._stopBinauralOscs();

      if (!immediate) {
        try {
          this.keepAliveEl.pause();
        } catch (_) {}
      }
    }

    stopMusicOnly() {
      if (this.activeMusicStopper) {
        this.activeMusicStopper();
        this.activeMusicStopper = null;
      }
      this.sleepRampStartTime = null;
    }

    stopShieldOnly() {
      if (this.activeShieldStopper) {
        this.activeShieldStopper();
        this.activeShieldStopper = null;
      }
    }

    setMusicVolume(percent) {
      if (!this.ctx) return;
      const val = Math.max(0, Math.min(1, percent / 100));
      this.musicBusGain.gain.setTargetAtTime(val, this.ctx.currentTime, 0.05);
    }

    setShieldVolume(percent) {
      if (!this.ctx) return;
      // Keep noise gentle so overnight max isn't jarring
      const val = Math.max(0, Math.min(0.65, (percent / 100) * 0.65));
      this.shieldBusGain.gain.setTargetAtTime(val, this.ctx.currentTime, 0.05);
    }

    setBinauralParams(carrierHz, beatHz, volPercent) {
      if (!this.ctx || !this.isPlaying || this.activeMode !== 'binaural') return;
      const now = this.ctx.currentTime;
      if (this.binauralLeftOsc && this.binauralRightOsc) {
        this.binauralLeftOsc.frequency.setTargetAtTime(carrierHz, now, 0.06);
        this.binauralRightOsc.frequency.setTargetAtTime(carrierHz + beatHz, now, 0.06);
      }
      const target = (volPercent / 100) * 0.35;
      this.binauralBusGain.gain.setTargetAtTime(target, now, 0.06);
    }

    fadeOutMusicLayer(durationSec = 120) {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.musicFadeGain.gain.cancelScheduledValues(now);
      this.musicFadeGain.gain.setValueAtTime(this.musicFadeGain.gain.value, now);
      this.musicFadeGain.gain.linearRampToValueAtTime(0.0001, now + durationSec);
    }

    fadeOutShieldLayer(durationSec = 120) {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.shieldFadeGain.gain.cancelScheduledValues(now);
      this.shieldFadeGain.gain.setValueAtTime(this.shieldFadeGain.gain.value, now);
      this.shieldFadeGain.gain.linearRampToValueAtTime(0.0001, now + durationSec);
    }

    fadeInShieldLayer(type, targetVolPercent, fadeInSec = 120) {
      if (!this.ctx || !type || type === 'off') return;
      const now = this.ctx.currentTime;
      this.setShieldVolume(targetVolPercent);
      this.shieldFadeGain.gain.cancelScheduledValues(now);
      this.shieldFadeGain.gain.setValueAtTime(0.0001, now);
      this.shieldFadeGain.gain.linearRampToValueAtTime(1.0, now + Math.max(2, fadeInSec));
      this._startShieldLayer(type);
    }

    fadeOutBinauralLayer(durationSec = 30) {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      this.binauralBusGain.gain.cancelScheduledValues(now);
      this.binauralBusGain.gain.setValueAtTime(this.binauralBusGain.gain.value, now);
      this.binauralBusGain.gain.linearRampToValueAtTime(0.0001, now + durationSec);
    }

    async playChime(kind = 'break') {
      await this.ensureContext();
      const now = this.ctx.currentTime;
      const notes = kind === 'break' ? [528, 660] : [440, 528];

      notes.forEach((freq, idx) => {
        const t = now + idx * 0.28;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);

        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);

        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 1.85);
      });
    }
  }

  global.NightShiftAudioEngine = NightShiftAudioEngine;
})(window);
