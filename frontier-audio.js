(() => {
  'use strict';

  const STORAGE_KEY = 'frontier_audio_muted';
  const SHAKE_CLASSES = ['frontier-shake-light', 'frontier-shake-medium', 'frontier-shake-heavy'];
  const VIBRATE_PATTERNS = { light: 15, medium: 35, heavy: [45, 30, 60] };

  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let sfxGain = null;
  let unlocked = false;
  let muted = false;
  let phase = 'intro'; // 'intro' | 'day' | 'night'
  let bgmTimer = null;
  let stepIndex = 0;
  let noiseBuffer = null;
  let breezeNode = null;
  let breezeGain = null;
  let rainNode = null;
  let rainGain = null;
  let weather = 'clear';
  let lastHoverSnapAt = 0;

  try {
    muted = localStorage.getItem(STORAGE_KEY) === '1';
  } catch {}

  function AudioCtxClass() {
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function ensureContext() {
    if (ctx) return ctx;
    const Ctor = AudioCtxClass();
    if (!Ctor) return null;
    ctx = new Ctor();
    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 0.85;
    masterGain.connect(ctx.destination);

    bgmGain = ctx.createGain();
    bgmGain.gain.value = 0.78;
    bgmGain.connect(masterGain);

    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.9;
    sfxGain.connect(masterGain);

    noiseBuffer = buildNoiseBuffer(ctx);
    return ctx;
  }

  function buildNoiseBuffer(audioCtx) {
    const len = Math.floor(audioCtx.sampleRate * 2.5);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    let smooth = 0;
    for (let i = 0; i < len; i += 1) {
      const raw = Math.random() * 2 - 1;
      smooth += 0.08 * (raw - smooth);
      const fade = Math.min(1, i / 400, (len - 1 - i) / 400);
      data[i] = (0.75 * smooth + 0.25 * raw) * fade;
    }
    return buf;
  }

  function startBreezeBed() {
    // Removed continuous noise bed to prevent radio-static hiss on mobile speakers.
  }

  function startRainBed() {
    // Removed continuous noise bed to prevent radio-static hiss on mobile speakers.
  }

  function unlockAudio() {
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    const startWhenRunning = () => {
      if (audioCtx.state !== 'running') return;
      if (!unlocked) {
        try {
          const buf = audioCtx.createBuffer(1, 1, 22050);
          const src = audioCtx.createBufferSource();
          src.buffer = buf;
          src.connect(audioCtx.destination);
          src.start(0);
        } catch {}
        unlocked = true;
      }
      startBgmLoop();
    };
    if (audioCtx.state !== 'running') {
      audioCtx.resume().then(startWhenRunning).catch(() => {});
    } else {
      startWhenRunning();
    }
  }

  function humanize(val, pct = 0.045) {
    return val * (1 + (Math.random() * 2 - 1) * pct);
  }

  function canPlay() {
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return Boolean(ctx && ctx.state === 'running' && unlocked && !muted && !document.hidden);
  }

  // --- Instruments (Style B: Marimba/Kalimba/MusicBox + Fantasy Epic Pad/Harp) ---

  function playMarimba(freq, dur = 0.75, amp = 0.16, when = 0, dest = sfxGain) {
    if (!ctx || !dest) return;
    const t = ctx.currentTime + when;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq * 4, t);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(amp * 0.25, t);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(g);
    osc2.connect(g2);
    g2.connect(g);
    g.connect(dest);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.02);
    osc2.stop(t + 0.11);
  }

  function playMusicBox(freq, dur = 1.4, amp = 0.13, when = 0, dest = sfxGain) {
    if (!ctx || !dest) return;
    const t = ctx.currentTime + when;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();
    const g2 = ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, t);
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(freq * 2.756, t);

    g2.gain.setValueAtTime(amp * 0.32, t);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(g);
    osc2.connect(g2);
    g2.connect(g);
    g.connect(dest);

    osc1.start(t);
    osc2.start(t);
    osc1.stop(t + dur + 0.02);
    osc2.stop(t + 0.2);
  }

  function playFantasyPad(freqs, dur = 3.2, amp = 0.055, when = 0, dest = bgmGain) {
    if (!ctx || !dest) return;
    const t = ctx.currentTime + when;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1250, t);
    lp.connect(dest);

    freqs.forEach((f) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(amp / freqs.length, t + 0.55);
      g.gain.setValueAtTime(amp / freqs.length, Math.max(t + 0.6, t + dur - 0.85));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(g);
      g.connect(lp);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    });
  }

  function playThud(fStart = 170, fEnd = 52, dur = 0.16, amp = 0.26, when = 0) {
    if (!ctx || !sfxGain) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(fStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, fEnd), t + dur * 0.85);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(g);
    g.connect(sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function playNoiseBurst(dur = 0.09, hpFreq = 900, lpFreq = 3200, amp = 0.12, when = 0) {
    if (!ctx || !sfxGain || !noiseBuffer) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(hpFreq, t);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(lpFreq, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(g);
    g.connect(sfxGain);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // --- Adaptive BGM Sequencer (Style B + Fantasy Epic String/Choir Pad) ---

  const DAY_CHORDS = [
    { pad: [174.61, 261.63, 329.63], arp: [349.23, 440.0, 523.25, 659.25] }, // Fmaj7
    { pad: [146.83, 220.0, 293.66], arp: [293.66, 392.0, 440.0, 587.33] },  // Dm7
    { pad: [116.54, 174.61, 293.66], arp: [349.23, 440.0, 587.33, 698.46] }, // Bbmaj7
    { pad: [130.81, 196.0, 261.63], arp: [329.63, 392.0, 523.25, 659.25] },  // C
  ];

  const NIGHT_CHORDS = [
    { pad: [146.83, 220.0, 261.63], arp: [587.33, 698.46, 880.0, 659.25] },  // Dm7
    { pad: [116.54, 174.61, 261.63], arp: [523.25, 698.46, 880.0, 783.99] }, // Bbmaj7
    { pad: [130.81, 196.0, 293.66], arp: [523.25, 659.25, 783.99, 587.33] }, // Csus2
    { pad: [110.0, 164.81, 261.63], arp: [440.0, 523.25, 659.25, 523.25] },  // Am
  ];

  function tickBgm() {
    if (!canPlay()) return;
    const isNight = phase === 'night';
    const chords = isNight ? NIGHT_CHORDS : DAY_CHORDS;
    const bar = stepIndex % chords.length;
    const chord = chords[bar];

    // Epic Fantasy Pad sustain
    playFantasyPad(chord.pad, 3.3, isNight ? 0.12 : 0.15, 0, bgmGain);

    if (phase === 'intro') {
      playMusicBox(chord.arp[0] * 1.5, 1.8, 0.14, 0.1, bgmGain);
      playMusicBox(chord.arp[2] * 1.5, 1.8, 0.12, 1.35, bgmGain);
    } else if (isNight) {
      // Dreamy music-box lullaby + twinkling high star chime
      chord.arp.forEach((f, i) => {
        playMusicBox(f, 1.35, 0.15, i * 0.62, bgmGain);
      });
      if (bar % 2 === 0) {
        playMusicBox(chord.arp[2] * 2, 1.5, 0.08, 2.2, bgmGain);
      }
    } else {
      // Bright Kalimba/Marimba + Celtic Harp sweep
      chord.arp.forEach((f, i) => {
        playMarimba(f, 0.85, 0.17, i * 0.42, bgmGain);
      });
      playMarimba(chord.arp[2], 0.8, 0.14, 1.85, bgmGain);
      playMusicBox(chord.arp[3] * 1.5, 1.2, 0.09, 2.35, bgmGain);
    }

    stepIndex += 1;
  }

  function startBgmLoop() {
    if (bgmTimer) return;
    tickBgm();
    bgmTimer = window.setInterval(tickBgm, 3000);
  }

  // --- Public SFX API ---

  const SFX = {
    uiClick() {
      unlockAudio();
      if (!canPlay()) return;
      playMarimba(humanize(784), 0.16, 0.11);
    },
    dialogOpen() {
      unlockAudio();
      if (!canPlay()) return;
      playMusicBox(humanize(659.25), 0.65, 0.09);
      playMusicBox(humanize(987.77), 0.75, 0.07, 0.06);
    },
    cardPickup() {
      unlockAudio();
      if (!canPlay()) return;
      playNoiseBurst(0.075, 1200, 4200, 0.11);
      playMarimba(humanize(659.25), 0.22, 0.11);
    },
    cardHoverSnap() {
      if (!canPlay()) return;
      const now = performance.now();
      if (now - lastHoverSnapAt < 180) return;
      lastHoverSnapAt = now;
      playMusicBox(humanize(1046.5), 0.24, 0.055);
    },
    cardPlace() {
      unlockAudio();
      if (!canPlay()) return;
      playThud(humanize(215), 88, 0.11, 0.24);
      playMarimba(humanize(523.25), 0.65, 0.17, 0);
      playMusicBox(humanize(783.99), 0.95, 0.13, 0.055);
    },
    cardCancel() {
      if (!canPlay()) return;
      playThud(humanize(140), 70, 0.1, 0.14);
      playMarimba(humanize(329.63), 0.2, 0.08, 0.02);
    },
    buildTap() {
      if (!canPlay()) return;
      const now = performance.now();
      if (now - lastHoverSnapAt < 320) return;
      lastHoverSnapAt = now;
      playThud(humanize(240, 0.08), 95, 0.06, 0.16);
      playNoiseBurst(0.035, 1100, 3200, 0.05);
    },
    buildComplete() {
      if (!canPlay()) return;
      playThud(165, 62, 0.18, 0.24);
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        playMusicBox(humanize(f, 0.02), 0.9, 0.11, i * 0.06);
      });
    },
    packOpen() {
      unlockAudio();
      if (!canPlay()) return;
      playFantasyPad([261.63, 392.0, 523.25], 1.8, 0.14, 0, sfxGain);
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        playMusicBox(humanize(f, 0.02), 1.1, 0.11, i * 0.065);
      });
    },
    packFlip() {
      unlockAudio();
      if (!canPlay()) return;
      playNoiseBurst(0.06, 1500, 4800, 0.09);
      playMusicBox(humanize(880), 0.75, 0.13);
      playMarimba(humanize(587.33), 0.35, 0.1, 0.03);
    },
    altarPray() {
      unlockAudio();
      if (!canPlay()) return;
      playFantasyPad([220.0, 329.63, 440.0], 2.1, 0.15, 0, sfxGain);
      [440.0, 554.37, 659.25, 880.0].forEach((f, i) => {
        playMusicBox(f, 1.3, 0.11, i * 0.08);
      });
    },
    chopHit() {
      if (!canPlay()) return;
      playThud(humanize(255), 110, 0.09, 0.24);
      playMarimba(humanize(311.13), 0.15, 0.12);
      playNoiseBurst(0.045, 700, 2600, 0.09);
    },
    treeFall() {
      if (!canPlay()) return;
      playThud(145, 48, 0.25, 0.32);
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        playMusicBox(f, 1.0, 0.11, 0.06 + i * 0.07);
      });
    },
    buildComplete() {
      if (!canPlay()) return;
      playThud(185, 75, 0.14, 0.24);
      [392.0, 493.88, 587.33, 783.99].forEach((f, i) => {
        playMarimba(f, 0.85, 0.13, i * 0.06);
      });
      playFantasyPad([196.0, 293.66, 392.0], 1.5, 0.12, 0.05, sfxGain);
    },
    forage() {
      if (!canPlay()) return;
      playNoiseBurst(0.06, 1400, 4000, 0.07);
      playMarimba(humanize(587.33), 0.32, 0.11);
      playMusicBox(humanize(880.0), 0.55, 0.08, 0.05);
    },
    waterSplash() {
      if (!canPlay()) return;
      playNoiseBurst(0.09, 900, 2800, 0.08);
      playMusicBox(humanize(783.99), 0.65, 0.09, 0.02);
      playMusicBox(humanize(1174.66), 0.75, 0.07, 0.07);
    },
    mine() {
      if (!canPlay()) return;
      playThud(humanize(220), 90, 0.09, 0.2);
      playMusicBox(humanize(1318.51), 0.35, 0.1, 0.01);
    },
    discovery() {
      unlockAudio();
      if (!canPlay()) return;
      playFantasyPad([261.63, 392.0, 523.25], 2.0, 0.13, 0, sfxGain);
      [523.25, 659.25, 783.99, 987.77, 1318.51].forEach((f, i) => {
        playMusicBox(f, 1.3, 0.1, i * 0.07);
      });
    },
  };

  function syncVisibility() {
    if (!ctx || !masterGain) return;
    const target = muted || document.hidden ? 0 : 0.85;
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
  }

  function syncToggleButton() {
    const btn = document.getElementById('frontier-audio-toggle');
    if (btn) {
      btn.setAttribute('aria-pressed', String(!muted));
      btn.dataset.muted = String(muted);
      btn.setAttribute('aria-label', muted ? '开启声音' : '静音');
      btn.title = muted ? '开启声音' : '静音';
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    try { localStorage.setItem(STORAGE_KEY, muted ? '1' : '0'); } catch {}
    if (!muted) unlockAudio();
    syncVisibility();
    syncToggleButton();
    return muted;
  }

  function setPhase(nextPhase) {
    const normalized = nextPhase === 'night' ? 'night' : nextPhase === 'day' ? 'day' : 'intro';
    if (phase === normalized) return;
    phase = normalized;
    if (breezeGain && ctx) {
      breezeGain.gain.setTargetAtTime(phase === 'night' ? 0.025 : 0.045, ctx.currentTime, 0.6);
    }
  }

  function setWeather(nextWeather) {
    const w = typeof nextWeather === 'string' ? nextWeather : 'clear';
    if (weather === w) return;
    weather = w;
    if (rainGain && ctx) {
      const target = w === 'storm' ? 0.2 : w === 'rain' ? 0.13 : 0.0001;
      rainGain.gain.setTargetAtTime(target, ctx.currentTime, 0.8);
    }
  }

  // --- Haptics (Native Android vibrate + iOS/WeChat/Desktop visual micro-shake fallback) ---

  function triggerShake(level = 'medium') {
    const target = document.getElementById('scene') || document.querySelector('.frontier-shell');
    if (!target) return;
    const cls = level === 'heavy' ? 'frontier-shake-heavy' : level === 'light' ? 'frontier-shake-light' : 'frontier-shake-medium';
    SHAKE_CLASSES.forEach((c) => target.classList.remove(c));
    void target.offsetWidth;
    target.classList.add(cls);
    window.clearTimeout(target._frontierShakeTimer);
    target._frontierShakeTimer = window.setTimeout(() => {
      target.classList.remove(cls);
    }, 180);
  }

  const Haptics = {
    impact(level = 'medium') {
      const pattern = VIBRATE_PATTERNS[level] || VIBRATE_PATTERNS.medium;
      let vibrated = false;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
          && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) {
          vibrated = navigator.vibrate(pattern);
        }
      } catch {}
      // Always provide visual micro-shake when native vibrate is unsupported (iOS / WeChat / desktop)
      if (!vibrated) {
        triggerShake(level);
      }
    },
  };

  ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown'].forEach((evt) => {
    window.addEventListener(evt, unlockAudio, { passive: true });
  });
  document.addEventListener('visibilitychange', syncVisibility);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncToggleButton, { once: true });
  } else {
    syncToggleButton();
  }

  window.FrontierAudio = {
    unlock: unlockAudio,
    play: (name) => {
      if (typeof SFX[name] === 'function') SFX[name]();
    },
    setPhase,
    setWeather,
    setMuted,
    toggleMute: () => setMuted(!muted),
    isMuted: () => muted,
  };
  window.FrontierHaptics = Haptics;
})();
