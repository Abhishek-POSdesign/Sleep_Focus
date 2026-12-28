/* NightShift Audio app controller: choose one thing, press Start.
 * Countdowns, the focus walk break, lock-screen controls and offline saving.
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'nightshift_audio_state_v1';
  const SHIELD_MINUTES = 360;
  const BREAK_MINUTES = 5;

  const SLEEP = {
    calm: { name: 'Deep Calm', volume: 45, shield: 'off', start: 'after' },
    morning: { name: 'Morning Shield', volume: 45, shield: 'brown', start: 'after' },
    instant: { name: 'Instant Shield', volume: 40, shield: 'loop-rain', start: 'together' }
  };

  const BEATS = {
    unwind: {
      name: 'Unwind', minutes: 25,
      sound: { binauralPreset: 6, binauralCarrier: 170, binauralVol: 20, binauralBackdrop: 'brown', binauralBackdropVol: 35 }
    },
    presleep: {
      name: 'Before sleep', minutes: 15,
      sound: { binauralPreset: 3, binauralCarrier: 140, binauralVol: 18, binauralBackdrop: 'sleep-deep', binauralBackdropVol: 35 }
    },
    flow: {
      name: 'Calm flow', minutes: 30,
      sound: { binauralPreset: 10, binauralCarrier: 180, binauralVol: 20, binauralBackdrop: 'brown', binauralBackdropVol: 30 }
    }
  };

  const FOCUS_SOUND = { focusTrack: 'focus-alpha', focusMusicVol: 55, focusPulseDepth: 12, focusNoiseVol: 15 };

  // ---- saved choices --------------------------------------------------------

  function loadState() {
    const state = { mode: 'sleep', sleep: 'calm', sleepMinutes: 30, focusMinutes: 45, beats: 'unwind' };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
      if (['sleep', 'focus', 'binaural'].includes(saved.mode)) state.mode = saved.mode;
      if (SLEEP[saved.sleep]) state.sleep = saved.sleep;
      if (BEATS[saved.beats]) state.beats = saved.beats;
      // The second name in each line is what older versions of the app saved
      const sleepMinutes = saved.sleepMinutes || saved.sleepMusicTimer;
      const focusMinutes = saved.focusMinutes || saved.focusWorkMins;
      if ([30, 60].includes(sleepMinutes)) state.sleepMinutes = sleepMinutes;
      if ([25, 45, 60].includes(focusMinutes)) state.focusMinutes = focusMinutes;
    } catch (_) {}
    return state;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function formatDuration(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  const state = loadState();
  const engine = new window.NightShiftAudioEngine();

  // The running session, or null. Times are clock times, so a phone that slows
  // the app down while locked cannot stretch a session.
  let session = null;
  let tickInterval = null;
  let deferredInstallPrompt = null;

  const byId = (id) => document.getElementById(id);
  const show = (el, visible) => el.classList.toggle('hidden', !visible);

  const playBtn = byId('masterPlayBtn');
  const notifyPermBtn = byId('notifyPermBtn');
  const skipBreakBtn = byId('skipBreakBtn');
  const installBtn = byId('installBtn');

  const secondsUntil = (time) => Math.max(0, Math.ceil((time - Date.now()) / 1000));
  const minutesFromNow = (minutes) => Date.now() + minutes * 60000;

  // ---- what is on screen ----------------------------------------------------

  function playingText() {
    if (session.mode === 'sleep') {
      const choice = SLEEP[session.choice];
      const music = secondsUntil(session.musicEnds);
      const shield = session.shieldEnds ? secondsUntil(session.shieldEnds) : 0;
      if (music > 0) {
        const after = { calm: 'then silence', morning: 'then brown noise for 6 hours', instant: 'with rain' };
        return [choice.name, music, after[session.choice]];
      }
      return [choice.name, shield, session.choice === 'instant' ? 'rain' : 'brown noise'];
    }
    if (session.mode === 'focus') {
      return session.onBreak
        ? ['Walk break', secondsUntil(session.ends), 'Stand up and walk a little']
        : ['Focus', secondsUntil(session.ends), `then a ${BREAK_MINUTES}-minute walk`];
    }
    return [BEATS[session.choice].name, secondsUntil(session.ends), 'Use headphones'];
  }

  function render() {
    const playing = session !== null;
    document.body.setAttribute('data-mode', state.mode);

    document.querySelectorAll('.mode-tab').forEach((tab) => {
      const active = tab.dataset.tab === state.mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.panel').forEach((panel) => show(panel, panel.dataset.panel === state.mode));
    const mark = (selector, key, value) => document.querySelectorAll(selector).forEach((btn) => {
      const active = btn.dataset[key] === String(value);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    mark('[data-sleep]', 'sleep', state.sleep);
    mark('[data-beats]', 'beats', state.beats);
    mark('#sleepLength .seg-btn', 'value', state.sleepMinutes);
    mark('#focusLength .seg-btn', 'value', state.focusMinutes);
    byId('focusPreview').textContent = formatDuration(state.focusMinutes * 60);

    show(byId('modeTabs'), !playing);
    show(byId('setup'), !playing);
    show(byId('playing'), playing);
    show(byId('sleepLength'), !playing && state.mode === 'sleep');
    show(byId('focusLength'), !playing && state.mode === 'focus');
    show(skipBreakBtn, playing && session.mode === 'focus' && session.onBreak);
    show(notifyPermBtn, state.mode === 'focus' && 'Notification' in window && Notification.permission === 'default');

    playBtn.textContent = playing ? 'Stop' : 'Start';
    playBtn.classList.toggle('playing', playing);

    if (playing) {
      const [name, seconds, sub] = playingText();
      byId('playName').textContent = name;
      byId('playTime').textContent = formatDuration(seconds);
      byId('playSub').textContent = sub;
    }
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const title = !session ? 'NightShift' : playingText()[0];
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: 'NightShift Audio',
        artwork: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }
        ]
      });
      navigator.mediaSession.playbackState = session ? 'playing' : 'paused';
    } catch (_) {}
  }

  function notify(title, text) {
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body: text, icon: 'icons/icon-192.png' });
      } catch (_) {}
    }
  }

  // ---- sessions -------------------------------------------------------------

  function engineConfig() {
    if (state.mode === 'sleep') {
      const choice = SLEEP[state.sleep];
      return {
        mode: 'sleep',
        sleepTrack: 'sleep-deep',
        sleepMusicVol: choice.volume,
        sleepPulseDepth: 0,
        sleepShieldType: choice.shield,
        sleepShieldVol: 25,
        sleepShieldStart: choice.start
      };
    }
    if (state.mode === 'focus') return { mode: 'focus', ...FOCUS_SOUND };
    return { mode: 'binaural', ...BEATS[state.beats].sound };
  }

  function newSession() {
    if (state.mode === 'sleep') {
      return {
        mode: 'sleep',
        choice: state.sleep,
        musicEnds: minutesFromNow(state.sleepMinutes),
        // Rain starts with the music; the brown noise starts as the music fades
        shieldEnds: state.sleep === 'instant' ? minutesFromNow(SHIELD_MINUTES) : null,
        musicFading: false,
        musicDone: false,
        shieldFading: false
      };
    }
    if (state.mode === 'focus') {
      return { mode: 'focus', onBreak: false, ends: minutesFromNow(state.focusMinutes) };
    }
    return { mode: 'binaural', choice: state.beats, ends: minutesFromNow(BEATS[state.beats].minutes), fading: false };
  }

  async function startPlayback() {
    const mine = newSession();
    session = mine;
    render();
    await engine.startSession(engineConfig());
    if (session !== mine) {
      // Stopped again while the sound was still loading
      if (session === null) engine.stopSession(false);
      return;
    }
    updateMediaSession();
    clearInterval(tickInterval);
    tickInterval = setInterval(tick, 1000);
  }

  function stopPlayback() {
    session = null;
    clearInterval(tickInterval);
    engine.stopSession(false);
    updateMediaSession();
    render();
  }

  function tickSleep() {
    const music = secondsUntil(session.musicEnds);

    if (!session.musicDone && music <= 120 && !session.musicFading) {
      session.musicFading = true;
      const fade = Math.max(5, music);
      engine.fadeOutMusicLayer(fade);
      if (session.choice === 'morning') {
        session.shieldEnds = minutesFromNow(SHIELD_MINUTES);
        engine.fadeInShieldLayer('brown', 25, fade);
      }
    }
    if (!session.musicDone && music === 0) {
      session.musicDone = true;
      engine.stopMusicOnly();
      if (!session.shieldEnds) return stopPlayback();
      updateMediaSession();
    }
    if (session.shieldEnds) {
      const shield = secondsUntil(session.shieldEnds);
      if (shield <= 120 && !session.shieldFading) {
        session.shieldFading = true;
        engine.fadeOutShieldLayer(Math.max(5, shield));
      }
      if (shield === 0 && session.musicDone) return stopPlayback();
    }
    render();
  }

  function tickFocus() {
    if (secondsUntil(session.ends) > 0) return render();
    if (session.onBreak) return endBreak();
    session.onBreak = true;
    session.ends = minutesFromNow(BREAK_MINUTES);
    engine.stopMusicOnly();
    engine.stopShieldOnly();
    engine.playChime('break');
    notify('Time for a short walk', `Step away from your desk for ${BREAK_MINUTES} minutes.`);
    updateMediaSession();
    render();
  }

  async function endBreak() {
    const mine = session;
    mine.onBreak = false;
    mine.ends = minutesFromNow(state.focusMinutes);
    render();
    await engine.startSession(engineConfig());
    if (session !== mine) {
      if (session === null) engine.stopSession(false);
      return;
    }
    engine.playChime('work');
    notify('Walk break over', 'Starting your next focus block.');
    updateMediaSession();
  }

  function tickBeats() {
    const left = secondsUntil(session.ends);
    if (left <= 30 && !session.fading) {
      session.fading = true;
      const fade = Math.max(3, left);
      engine.fadeOutBinauralLayer(fade);
      engine.fadeOutMusicLayer(fade);
      engine.fadeOutShieldLayer(fade);
    }
    if (left === 0) return stopPlayback();
    render();
  }

  function tick() {
    if (!session) return;
    if (session.mode === 'sleep') tickSleep();
    else if (session.mode === 'focus') tickFocus();
    else tickBeats();
  }

  // ---- controls -------------------------------------------------------------

  function choose(key, value) {
    if (session) return;
    state[key] = value;
    saveState();
    render();
  }

  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => choose('mode', tab.dataset.tab));
  });
  document.querySelectorAll('[data-sleep]').forEach((btn) => {
    btn.addEventListener('click', () => choose('sleep', btn.dataset.sleep));
  });
  document.querySelectorAll('[data-beats]').forEach((btn) => {
    btn.addEventListener('click', () => choose('beats', btn.dataset.beats));
  });
  document.querySelectorAll('#sleepLength .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => choose('sleepMinutes', Number(btn.dataset.value)));
  });
  document.querySelectorAll('#focusLength .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => choose('focusMinutes', Number(btn.dataset.value)));
  });

  playBtn.addEventListener('click', () => (session ? stopPlayback() : startPlayback()));

  skipBreakBtn.addEventListener('click', () => {
    if (session && session.mode === 'focus' && session.onBreak) endBreak();
  });

  notifyPermBtn.addEventListener('click', async () => {
    if ('Notification' in window) {
      await Notification.requestPermission();
      render();
    }
  });

  // Catch up at once when the screen comes back on
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') tick();
  });

  // Desktop keyboard: Space starts or stops, 1 2 3 switch tabs
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      // A focused button already reacts to Space by itself
      if (e.target && e.target.tagName === 'BUTTON') return;
      e.preventDefault();
      if (session) stopPlayback();
      else startPlayback();
    } else if (['1', '2', '3'].includes(e.key)) {
      choose('mode', ['sleep', 'focus', 'binaural'][Number(e.key) - 1]);
    }
  });

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => { if (!session) startPlayback(); });
      navigator.mediaSession.setActionHandler('pause', () => { if (session) stopPlayback(); });
      navigator.mediaSession.setActionHandler('stop', () => { if (session) stopPlayback(); });
    } catch (_) {}
  }

  // ---- install and offline --------------------------------------------------

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    show(installBtn, true);
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    show(installBtn, false);
  });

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

  render();
  engine.probeBundledTracks();
})();
