/* NightShift Audio App Controller — UI state, dual timers, Focus walk-break cycle,
 * Media Session (Android lock screen + Windows media keys), and PWA install prompt.
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'nightshift_audio_state_v1';

  const DEFAULT_STATE = {
    mode: 'sleep',
    // Sleep
    sleepTrack: 'sleep-deep',
    sleepMusicVol: 45,
    sleepMusicTimer: 30, // minutes
    sleepPulseDepth: 0, // 0..30%
    sleepShieldType: 'off',
    sleepShieldVol: 25,
    sleepShieldStart: 'after', // 'after' | 'together'
    sleepSoundVersion: 2,
    sleepShieldTimer: 360, // minutes (0 = continuous)
    // Focus
    focusTrack: 'focus-alpha',
    focusMusicVol: 55,
    focusPulseDepth: 12, // 0..25%
    focusNoiseVol: 15,   // 0..40%
    focusWorkMins: 45,   // 0 = continuous
    focusBreakMins: 5,   // 0 = no reminder
    // Binaural
    binauralPreset: 6,   // Hz
    binauralCarrier: 170,
    binauralVol: 20,
    binauralBackdrop: 'brown',
    binauralBackdropVol: 35,
    binauralTimer: 25    // minutes (0 = continuous)
  };

  const PRESETS = {
    // Sleep
    'sleep-morning': {
      sleepTrack: 'sleep-deep',
      sleepMusicVol: 45,
      sleepMusicTimer: 30,
      sleepPulseDepth: 0,
      sleepShieldType: 'brown',
      sleepShieldVol: 25,
      sleepShieldStart: 'after',
      sleepShieldTimer: 360
    },
    'sleep-quiet': {
      sleepTrack: 'sleep-deep',
      sleepMusicVol: 45,
      sleepMusicTimer: 30,
      sleepPulseDepth: 0,
      sleepShieldType: 'off',
      sleepShieldStart: 'after'
    },
    'sleep-instant': {
      sleepTrack: 'sleep-deep',
      sleepMusicVol: 40,
      sleepMusicTimer: 30,
      sleepPulseDepth: 0,
      sleepShieldType: 'loop-rain',
      sleepShieldVol: 25,
      sleepShieldStart: 'together',
      sleepShieldTimer: 360
    },
    // Focus
    'focus-reading': {
      focusTrack: 'focus-alpha',
      focusMusicVol: 55,
      focusPulseDepth: 12,
      focusNoiseVol: 15,
      focusWorkMins: 45,
      focusBreakMins: 5
    },
    'focus-deep': {
      focusTrack: 'focus-beta',
      focusMusicVol: 50,
      focusPulseDepth: 16,
      focusNoiseVol: 20,
      focusWorkMins: 45,
      focusBreakMins: 5
    },
    'focus-blocker': {
      focusTrack: 'focus-alpha',
      focusMusicVol: 35,
      focusPulseDepth: 10,
      focusNoiseVol: 30,
      focusWorkMins: 45,
      focusBreakMins: 5
    },
    // Binaural
    'bin-stress': {
      binauralPreset: 6,
      binauralCarrier: 170,
      binauralVol: 20,
      binauralBackdrop: 'brown',
      binauralBackdropVol: 35,
      binauralTimer: 25
    },
    'bin-presleep': {
      binauralPreset: 3,
      binauralCarrier: 140,
      binauralVol: 18,
      binauralBackdrop: 'sleep-drone',
      binauralBackdropVol: 35,
      binauralTimer: 15
    },
    'bin-flow': {
      binauralPreset: 10,
      binauralCarrier: 180,
      binauralVol: 20,
      binauralBackdrop: 'brown',
      binauralBackdropVol: 30,
      binauralTimer: 30
    },
    'bin-alert': {
      binauralPreset: 18,
      binauralCarrier: 200,
      binauralVol: 18,
      binauralBackdrop: 'pink',
      binauralBackdropVol: 25,
      binauralTimer: 30
    },
    'bin-gamma': {
      binauralPreset: 40,
      binauralCarrier: 220,
      binauralVol: 15,
      binauralBackdrop: 'brown',
      binauralBackdropVol: 35,
      binauralTimer: 15
    }
  };

  const TRACK_LABELS = {
    'sleep-deep': 'Deep Pads',
    'sleep-drone': 'Sleep Drone',
    'sleep-piano': 'Sleep Piano',
    'focus-alpha': 'Focus Alpha',
    'focus-beta': 'Focus Beta',
    'loop-rain': 'Soft Rain',
    'loop-ocean': 'Distant Ocean'
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_STATE };
      const saved = JSON.parse(raw);
      const merged = { ...DEFAULT_STATE, ...saved };
      // Version 2 brought the long sleep track: move older saved settings onto it once
      if (!saved.sleepSoundVersion) {
        const { sleepTrack, sleepMusicTimer, sleepPulseDepth, sleepShieldType } = DEFAULT_STATE;
        Object.assign(merged, { sleepTrack, sleepMusicTimer, sleepPulseDepth, sleepShieldType });
      }
      return merged;
    } catch (_) {
      return { ...DEFAULT_STATE };
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function formatDuration(totalSec) {
    if (totalSec === null || totalSec === undefined) return 'Continuous';
    const sec = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  const state = loadState();
  const engine = new window.NightShiftAudioEngine();

  // Runtime session state
  let isPlaying = false;
  let tickInterval = null;
  let deferredInstallPrompt = null;

  // Timer counters (seconds)
  let timer1Remaining = null;
  let timer2Remaining = null;
  let timer1Fading = false;
  let timer2Fading = false;
  let shieldStarted = true;
  let focusPhase = 'work'; // 'work' | 'break'

  // DOM References
  const body = document.body;
  const tabBtns = document.querySelectorAll('.mode-tab');
  const panels = document.querySelectorAll('.mode-panel');
  const masterPlayBtn = document.getElementById('masterPlayBtn');
  const playIcon = document.getElementById('playIcon');
  const playLabel = document.getElementById('playLabel');
  const playerModeLabel = document.getElementById('playerModeLabel');
  const liveFreqBadge = document.getElementById('liveFreqBadge');
  const timersGrid = document.getElementById('timersGrid');
  const timerBox2 = document.getElementById('timerBox2');
  const timer1Label = document.getElementById('timer1Label');
  const timer1Value = document.getElementById('timer1Value');
  const timer2Label = document.getElementById('timer2Label');
  const timer2Value = document.getElementById('timer2Value');
  const walkBanner = document.getElementById('walkBanner');
  const walkBannerSub = document.getElementById('walkBannerSub');
  const skipBreakBtn = document.getElementById('skipBreakBtn');
  const testChimeBtn = document.getElementById('testChimeBtn');
  const notifyPermBtn = document.getElementById('notifyPermBtn');
  const sleepVolumeTip = document.getElementById('sleepVolumeTip');
  const installBtn = document.getElementById('installBtn');
  const offlineBadge = document.getElementById('offlineBadge');
  const audioLibraryStatus = document.getElementById('audioLibraryStatus');
  const trackStatusList = document.getElementById('trackStatusList');
  const localMp3Input = document.getElementById('localMp3Input');

  const SLIDER_KEYS = [
    'sleepMusicVol',
    'sleepPulseDepth',
    'sleepShieldVol',
    'focusMusicVol',
    'focusPulseDepth',
    'focusNoiseVol',
    'binauralCarrier',
    'binauralVol',
    'binauralBackdropVol'
  ];

  function updateSliderBadge(key) {
    const el = document.getElementById(key);
    const valEl = document.getElementById(`${key}Val`);
    if (!el || !valEl) return;
    el.value = state[key];
    valEl.textContent = key === 'binauralCarrier' ? `${state[key]} Hz` : `${state[key]}%`;
  }

  function syncAllControlsFromState() {
    body.setAttribute('data-mode', state.mode);

    tabBtns.forEach((btn) => {
      const active = btn.dataset.tab === state.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    panels.forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${state.mode}`);
    });

    document.querySelectorAll('.segmented').forEach((group) => {
      const key = group.dataset.group;
      if (!key) return;
      group.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.classList.toggle('active', String(state[key]) === String(btn.dataset.value));
      });
    });

    SLIDER_KEYS.forEach(updateSliderBadge);
    updatePresetHighlights();
    refreshPlayerUI();
  }

  function updatePresetHighlights() {
    document.querySelectorAll('.preset-btn').forEach((btn) => {
      const preset = PRESETS[btn.dataset.preset];
      if (!preset) return;
      const matches = Object.keys(preset).every((k) => String(state[k]) === String(preset[k]));
      btn.classList.toggle('active', matches);
    });
  }

  function refreshPlayerUI() {
    const modeNames = {
      sleep: 'Shift Sleep',
      focus: 'Deep Focus',
      binaural: 'Binaural Beats'
    };

    playerModeLabel.textContent = modeNames[state.mode];
    masterPlayBtn.classList.toggle('playing', isPlaying);
    playIcon.innerHTML = isPlaying ? '&#10074;&#10074;' : '&#9654;';
    playLabel.textContent = isPlaying ? `Pause ${modeNames[state.mode]}` : `Start ${modeNames[state.mode]}`;

    // Focus helper buttons & Sleep bedside tip
    const showFocusHelpers = state.mode === 'focus';
    testChimeBtn.classList.toggle('hidden', !showFocusHelpers);
    const canNotify = 'Notification' in window && Notification.permission === 'default';
    notifyPermBtn.classList.toggle('hidden', !showFocusHelpers || !canNotify);
    if (sleepVolumeTip) {
      sleepVolumeTip.classList.toggle('hidden', state.mode !== 'sleep');
    }

    walkBanner.classList.toggle('hidden', !(isPlaying && state.mode === 'focus' && focusPhase === 'break'));

    // Frequency / status badge
    if (!isPlaying) {
      if (state.mode === 'sleep') {
        liveFreqBadge.textContent = state.sleepPulseDepth > 0 ? '5 -> 2 Hz Pulse' : 'Pulse Off';
      } else if (state.mode === 'focus') {
        liveFreqBadge.textContent = state.focusTrack === 'focus-beta' ? '16 Hz Alert Pulse' : '10 Hz Calm Pulse';
      } else {
        liveFreqBadge.textContent = `${state.binauralPreset} Hz Stereo Beat`;
      }
    } else if (state.mode === 'sleep') {
      if (state.sleepTrack === 'none' || timer1Remaining === 0) {
        liveFreqBadge.textContent = 'Noise Shield Active';
      } else if (state.sleepPulseDepth > 0) {
        const hz = engine.getCurrentSleepHz().toFixed(1);
        liveFreqBadge.textContent = `${hz} Hz Pulse`;
      } else {
        liveFreqBadge.textContent = 'Sleep Playing';
      }
    } else if (state.mode === 'focus') {
      if (focusPhase === 'break') {
        liveFreqBadge.textContent = 'Walk Break Active';
      } else {
        liveFreqBadge.textContent = state.focusTrack === 'focus-beta' ? '16 Hz Beta' : '10 Hz Alpha';
      }
    } else {
      liveFreqBadge.textContent = `${state.binauralPreset} Hz (${state.binauralCarrier} / ${state.binauralCarrier + Number(state.binauralPreset)} Hz)`;
    }

    // Timer Boxes
    if (state.mode === 'sleep') {
      timersGrid.classList.remove('single');
      timerBox2.classList.remove('hidden');
      timer1Label.textContent = 'Sleep Music Fade';
      timer2Label.textContent = 'Morning Noise Shield';

      if (state.sleepTrack === 'none') {
        timer1Value.textContent = 'Noise Only';
      } else {
        const t1 = isPlaying ? timer1Remaining : Number(state.sleepMusicTimer) * 60;
        timer1Value.textContent = t1 === 0 && isPlaying ? 'Faded Out' : formatDuration(t1);
      }

      if (state.sleepShieldType === 'off') {
        timer2Value.textContent = 'Off';
      } else if (isPlaying && !shieldStarted && state.sleepShieldStart === 'after' && state.sleepTrack !== 'none') {
        timer2Label.textContent = 'Morning Shield (Queued)';
        timer2Value.textContent = `After ${formatDuration(timer1Remaining)}`;
      } else {
        const mins = Number(state.sleepShieldTimer);
        const t2 = isPlaying ? timer2Remaining : (mins > 0 ? mins * 60 : null);
        timer2Value.textContent = mins === 0 ? 'Continuous' : formatDuration(t2);
      }
    } else if (state.mode === 'focus') {
      timersGrid.classList.remove('single');
      timerBox2.classList.remove('hidden');

      if (isPlaying && focusPhase === 'break') {
        timer1Label.textContent = 'Walk Break Left';
        timer1Value.textContent = formatDuration(timer2Remaining);
        timer2Label.textContent = 'Next Focus Block';
        timer2Value.textContent = `${state.focusWorkMins}m`;
      } else {
        timer1Label.textContent = 'Focus Block';
        const workMins = Number(state.focusWorkMins);
        const t1 = isPlaying ? timer1Remaining : (workMins > 0 ? workMins * 60 : null);
        timer1Value.textContent = workMins === 0 ? 'Continuous' : formatDuration(t1);

        timer2Label.textContent = 'Next Walk Break';
        const brk = Number(state.focusBreakMins);
        timer2Value.textContent = workMins === 0 || brk === 0 ? 'Off' : `${brk}m Walk`;
      }
    } else {
      timersGrid.classList.add('single');
      timerBox2.classList.add('hidden');
      timer1Label.textContent = 'Headphone Session';
      const mins = Number(state.binauralTimer);
      const t1 = isPlaying ? timer1Remaining : (mins > 0 ? mins * 60 : null);
      timer1Value.textContent = mins === 0 ? 'Continuous' : formatDuration(t1);
    }
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;

    const titles = {
      sleep: state.sleepTrack === 'none' ? 'Shift Sleep — Noise Shield' : 'Shift Sleep — Deep Rest',
      focus: focusPhase === 'break' ? 'Deep Focus — Short Walk Break' : 'Deep Focus Session',
      binaural: `Binaural Beats — ${state.binauralPreset} Hz`
    };

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: titles[state.mode],
        artist: 'NightShift Audio',
        album: 'Offline Sleep & Focus',
        artwork: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }
        ]
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch (_) {}
  }

  function initMediaSessionHandlers() {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', () => {
        if (!isPlaying) startPlayback();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (isPlaying) stopPlayback();
      });
      navigator.mediaSession.setActionHandler('stop', () => {
        if (isPlaying) stopPlayback();
      });
    } catch (_) {}
  }

  function sendBreakNotification(title, bodyText) {
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, {
          body: bodyText,
          icon: 'icons/icon-192.png'
        });
      } catch (_) {}
    }
  }

  function resetTimersForMode() {
    timer1Fading = false;
    timer2Fading = false;
    focusPhase = 'work';

    if (state.mode === 'sleep') {
      timer1Remaining = state.sleepTrack === 'none' ? 0 : Number(state.sleepMusicTimer) * 60;
      const shieldMins = Number(state.sleepShieldTimer);
      timer2Remaining = state.sleepShieldType === 'off' ? 0 : (shieldMins > 0 ? shieldMins * 60 : null);
      shieldStarted = state.sleepShieldType !== 'off' && (state.sleepTrack === 'none' || state.sleepShieldStart !== 'after');
    } else if (state.mode === 'focus') {
      const workMins = Number(state.focusWorkMins);
      timer1Remaining = workMins > 0 ? workMins * 60 : null;
      timer2Remaining = Number(state.focusBreakMins) * 60;
    } else {
      const binMins = Number(state.binauralTimer);
      timer1Remaining = binMins > 0 ? binMins * 60 : null;
      timer2Remaining = null;
    }
  }

  async function startPlayback() {
    resetTimersForMode();
    isPlaying = true;
    await engine.startSession(state);
    updateMediaSession();
    refreshPlayerUI();

    if (tickInterval) clearInterval(tickInterval);
    tickInterval = setInterval(onTimerTick, 1000);
  }

  function stopPlayback() {
    isPlaying = false;
    focusPhase = 'work';
    if (tickInterval) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
    engine.stopSession(false);
    updateMediaSession();
    refreshPlayerUI();
  }

  function onTimerTick() {
    if (!isPlaying) return;

    if (state.mode === 'sleep') {
      // Phase 1: Sleep Music countdown + 2-minute fade (and optional Shield auto-handoff)
      if (timer1Remaining !== null && timer1Remaining > 0) {
        timer1Remaining--;
        if (timer1Remaining <= 120 && !timer1Fading) {
          timer1Fading = true;
          const fadeSec = Math.max(5, timer1Remaining);
          engine.fadeOutMusicLayer(fadeSec);
          if (state.sleepShieldStart === 'after' && state.sleepShieldType !== 'off' && !shieldStarted) {
            shieldStarted = true;
            engine.fadeInShieldLayer(state.sleepShieldType, state.sleepShieldVol, fadeSec);
            updateMediaSession();
          }
        }
        if (timer1Remaining === 0) {
          engine.stopMusicOnly();
          if (state.sleepShieldType === 'off' || timer2Remaining === 0) {
            stopPlayback();
            return;
          }
        }
      }

      // Phase 2: Morning Noise Shield countdown + 2-minute fade (runs once shield has started)
      if (shieldStarted && timer2Remaining !== null && timer2Remaining > 0) {
        timer2Remaining--;
        if (timer2Remaining <= 120 && !timer2Fading) {
          timer2Fading = true;
          engine.fadeOutShieldLayer(Math.max(5, timer2Remaining));
        }
        if (timer2Remaining === 0) {
          engine.stopShieldOnly();
          if (timer1Remaining === 0 || state.sleepTrack === 'none') {
            stopPlayback();
            return;
          }
        }
      }
    } else if (state.mode === 'focus') {
      const breakMins = Number(state.focusBreakMins);

      if (focusPhase === 'work' && timer1Remaining !== null && timer1Remaining > 0) {
        timer1Remaining--;
        if (timer1Remaining === 0) {
          if (breakMins > 0) {
            // Transition to Walk Break!
            focusPhase = 'break';
            timer2Remaining = breakMins * 60;
            engine.stopMusicOnly();
            engine.stopShieldOnly();
            engine.playChime('break');
            walkBannerSub.textContent = `Stand up, stretch, and walk lightly for ${breakMins} minutes.`;
            sendBreakNotification('Time for a Short Walk!', `Step away from your desk for ${breakMins} minutes.`);
            updateMediaSession();
          } else {
            // Single block finished with no break reminder
            engine.playChime('break');
            stopPlayback();
            return;
          }
        }
      } else if (focusPhase === 'break' && timer2Remaining !== null && timer2Remaining > 0) {
        timer2Remaining--;
        if (timer2Remaining === 0) {
          resumeFocusAfterBreak();
          return;
        }
      }
    } else if (state.mode === 'binaural') {
      if (timer1Remaining !== null && timer1Remaining > 0) {
        timer1Remaining--;
        if (timer1Remaining <= 30 && !timer1Fading) {
          timer1Fading = true;
          engine.fadeOutBinauralLayer(Math.max(3, timer1Remaining));
          engine.fadeOutMusicLayer(Math.max(3, timer1Remaining));
          engine.fadeOutShieldLayer(Math.max(3, timer1Remaining));
        }
        if (timer1Remaining === 0) {
          stopPlayback();
          return;
        }
      }
    }

    refreshPlayerUI();
  }

  async function resumeFocusAfterBreak() {
    focusPhase = 'work';
    timer1Remaining = Number(state.focusWorkMins) * 60;
    timer2Remaining = Number(state.focusBreakMins) * 60;
    await engine.startSession(state);
    engine.playChime('work');
    sendBreakNotification('Walk Break Complete', 'Starting your next Deep Focus block.');
    updateMediaSession();
    refreshPlayerUI();
  }

  function switchMode(newMode) {
    if (state.mode === newMode) return;
    if (isPlaying) {
      stopPlayback();
    }
    state.mode = newMode;
    saveState(state);
    syncAllControlsFromState();
  }

  // Event Wiring: Tabs
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchMode(btn.dataset.tab));
  });

  // Event Wiring: One-Tap Quick Presets
  document.querySelectorAll('.preset-grid').forEach((grid) => {
    grid.addEventListener('click', (e) => {
      const btn = e.target.closest('.preset-btn');
      if (!btn) return;
      const preset = PRESETS[btn.dataset.preset];
      if (!preset) return;
      Object.assign(state, preset);
      saveState(state);
      syncAllControlsFromState();
      if (isPlaying) {
        startPlayback();
      }
    });
  });

  // Event Wiring: Segmented Buttons
  document.querySelectorAll('.segmented').forEach((group) => {
    const key = group.dataset.group;
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || !key) return;

      const rawVal = btn.dataset.value;
      const numericKeys = [
        'sleepMusicTimer',
        'sleepShieldTimer',
        'focusWorkMins',
        'focusBreakMins',
        'binauralPreset',
        'binauralTimer'
      ];
      state[key] = numericKeys.includes(key) ? Number(rawVal) : rawVal;
      saveState(state);
      syncAllControlsFromState();

      // Seamless live updates if currently playing
      if (isPlaying) {
        if (key === 'binauralPreset') {
          engine.setBinauralParams(state.binauralCarrier, state.binauralPreset, state.binauralVol);
          updateMediaSession();
        } else {
          startPlayback();
        }
      }
    });
  });

  // Event Wiring: Sliders
  SLIDER_KEYS.forEach((key) => {
    const input = document.getElementById(key);
    if (!input) return;
    input.addEventListener('input', () => {
      state[key] = Number(input.value);
      updateSliderBadge(key);
      updatePresetHighlights();
      saveState(state);

      if (!isPlaying) {
        refreshPlayerUI();
        return;
      }

      if (key === 'sleepMusicVol' && state.mode === 'sleep') {
        engine.setMusicVolume(state.sleepMusicVol);
      } else if (key === 'sleepShieldVol' && state.mode === 'sleep') {
        engine.setShieldVolume(state.sleepShieldVol);
      } else if (key === 'sleepPulseDepth' && state.mode === 'sleep') {
        engine.setModulation('sleep', state.sleepPulseDepth);
      } else if (key === 'focusMusicVol' && state.mode === 'focus') {
        engine.setMusicVolume(state.focusMusicVol);
      } else if (key === 'focusPulseDepth' && state.mode === 'focus') {
        const hz = state.focusTrack === 'focus-beta' ? 16 : 10;
        engine.setModulation('focus', state.focusPulseDepth, hz);
      } else if (key === 'focusNoiseVol' && state.mode === 'focus') {
        if (state.focusNoiseVol > 0 && !engine.activeShieldStopper) {
          engine._startShieldLayer('brown');
        }
        engine.setShieldVolume(state.focusNoiseVol);
      } else if ((key === 'binauralCarrier' || key === 'binauralVol') && state.mode === 'binaural') {
        engine.setBinauralParams(state.binauralCarrier, state.binauralPreset, state.binauralVol);
        refreshPlayerUI();
      } else if (key === 'binauralBackdropVol' && state.mode === 'binaural') {
        if (state.binauralBackdrop === 'sleep-drone') {
          engine.setMusicVolume(state.binauralBackdropVol);
        } else {
          engine.setShieldVolume(state.binauralBackdropVol);
        }
      }
    });
  });

  // Play / Pause Button
  masterPlayBtn.addEventListener('click', () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      startPlayback();
    }
  });

  skipBreakBtn.addEventListener('click', () => {
    if (isPlaying && state.mode === 'focus' && focusPhase === 'break') {
      resumeFocusAfterBreak();
    }
  });

  testChimeBtn.addEventListener('click', () => {
    engine.playChime('break');
  });

  notifyPermBtn.addEventListener('click', async () => {
    if ('Notification' in window) {
      await Notification.requestPermission();
      refreshPlayerUI();
    }
  });

  // Local MP3 Picker
  localMp3Input.addEventListener('change', async (e) => {
    const files = e.target.files;
    if (!files || !files.length) return;
    const count = await engine.loadLocalFiles(files);
    if (count > 0 && isPlaying) {
      startPlayback();
    }
    localMp3Input.value = '';
  });

  // Track Library Status Display
  function renderTrackSummary(summary) {
    const mp3Count = summary.filter((t) => t.source !== 'synth').length;
    audioLibraryStatus.textContent =
      mp3Count === 0
        ? 'Built-in live synth & noise active (drop MP3s into audio/ anytime).'
        : `${mp3Count} of ${summary.length} MP3 tracks loaded; others use live synth.`;

    const sleepNote = document.getElementById('sleepTrackNote');
    const focusNote = document.getElementById('focusTrackNote');
    const hasSleepMp3 = summary.some((t) => t.id.startsWith('sleep-') && t.source !== 'synth');
    const hasFocusMp3 = summary.some((t) => t.id.startsWith('focus-') && t.source !== 'synth');

    if (sleepNote) {
      sleepNote.textContent = hasSleepMp3
        ? 'Deep Pads is a 62-minute piece that slows and darkens as it plays.'
        : 'Using built-in warm sleep pad (works offline right away).';
    }
    if (focusNote) {
      focusNote.textContent = hasFocusMp3
        ? 'Custom Focus MP3 ready with gentle pulsing.'
        : 'Calm (Alpha) fits reading; Alert (Beta) fits deep work. Built-in synth active.';
    }

    trackStatusList.innerHTML = '';
    summary.forEach((item) => {
      const li = document.createElement('li');
      const isFile = item.source !== 'synth';
      li.className = `track-item ${isFile ? 'ready' : ''}`;
      li.innerHTML = `
        <span>${TRACK_LABELS[item.id] || item.id}</span>
        <span style="display:flex;align-items:center;gap:5px;">
          <span>${isFile ? 'MP3' : 'Synth'}</span>
          <span class="dot"></span>
        </span>
      `;
      trackStatusList.appendChild(li);
    });
  }

  engine.onLibraryChange = renderTrackSummary;

  // Desktop Keyboard Shortcuts
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.code === 'Space') {
      // Avoid double-firing if focus is already on a button
      if (tag === 'BUTTON') return;
      e.preventDefault();
      if (isPlaying) stopPlayback();
      else startPlayback();
    } else if (e.key === '1') {
      switchMode('sleep');
    } else if (e.key === '2') {
      switchMode('focus');
    } else if (e.key === '3') {
      switchMode('binaural');
    }
  });

  // PWA Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtn.classList.remove('hidden');
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.classList.add('hidden');
  });

  // Online / Offline Indicator & Service Worker Registration
  function updateNetworkBadge() {
    offlineBadge.textContent = navigator.onLine ? 'Offline Ready' : 'Offline Mode';
  }
  window.addEventListener('online', updateNetworkBadge);
  window.addEventListener('offline', updateNetworkBadge);

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('service-worker.js').catch(() => {});
    // Ask for the long sleep track to be saved for offline use, and ask again until
    // it is there: a request made while the service worker is starting can be lost
    const saveLongAudio = async () => {
      for (const seconds of [0, 5, 15, 45, 120]) {
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        if (await caches.match('audio/sleep-deep.mp3', { ignoreVary: true })) return;
        const registration = await navigator.serviceWorker.ready;
        if (registration.active) registration.active.postMessage({ type: 'cache-long-audio' });
      }
    };
    saveLongAudio().catch(() => {});
  }

  // Initialize App
  initMediaSessionHandlers();
  syncAllControlsFromState();
  updateNetworkBadge();
  renderTrackSummary(engine.getTrackSummary());
  engine.probeBundledTracks();
})();
