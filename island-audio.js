(() => {
  'use strict';

  const floor = .0001;
  const seasons = {
    spring: { tone: 530, wind: .05 },
    summer: { tone: 410, wind: .036 },
    autumn: { tone: 480, wind: .062 },
    winter: { tone: 650, wind: .078 },
  };
  const cues = {
    draw: { paper: [.13, .14, 940, 2350], notes: [[440, .036, .13, .049]] },
    place: { paper: [.045, .088, 390, 210], notes: [[330, .007, .15, .14], [494, .029, .12, .052]] },
    move: { paper: [.052, .095, 520, 260], notes: [[294, .012, .094, .078]] },
    season: { notes: [[392, 0, .42, .13], [494, .086, .42, .1], [659, .19, .48, .067]] },
  };

  function texture(context) {
    const length = Math.floor(context.sampleRate * 3.6);
    const wind = context.createBuffer(1, length, context.sampleRate);
    const rain = context.createBuffer(1, length, context.sampleRate);
    const air = wind.getChannelData(0);
    const drops = rain.getChannelData(0);
    const decay = Math.exp(-1 / (context.sampleRate * .004));
    let soft = 0;
    let speck = 0;
    for (let i = 0; i < length; i += 1) {
      const raw = Math.random() * 2 - 1;
      const fade = Math.min(1, i / 320, (length - 1 - i) / 320);
      soft += .12 * (raw - soft);
      const gust = .81 + .19 * Math.cos(2 * Math.PI * i / length);
      if (Math.random() < 145 / context.sampleRate) speck = .24 + .4 * Math.random();
      air[i] = (.8 * soft + .2 * raw) * gust * fade;
      drops[i] = raw * (.085 + speck) * fade;
      speck *= decay;
    }
    return { wind, rain };
  }

  function filteredLoop(context, buffer, high, low, master) {
    const source = context.createBufferSource();
    const highPass = context.createBiquadFilter();
    const lowPass = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    highPass.type = 'highpass';
    highPass.frequency.value = high;
    lowPass.type = 'lowpass';
    lowPass.frequency.value = low;
    gain.gain.value = 0;
    source.connect(highPass);
    highPass.connect(lowPass);
    lowPass.connect(gain);
    gain.connect(master);
    source.start();
    return { gain: gain.gain, tone: lowPass.frequency };
  }

  function create() {
    const browser = window;
    const document = browser.document;
    const Context = browser.AudioContext ?? browser.webkitAudioContext;
    const voices = new Set();
    let enabled = false;
    let disposed = false;
    let sceneVisible = true;
    let pageVisible = true;
    let season = 'spring';
    let rain = 0;
    let engine = null;
    let pending = null;
    let sleeping = false;
    let toggleId = 0;
    let lastCue = -1;

    const foreground = () => pageVisible && !document.hidden;
    const audible = () => enabled && sceneVisible && foreground() && !disposed;

    function close(context) {
      try { void context.close().catch(() => {}); } catch { /* Closing is optional. */ }
    }

    function build() {
      if (!Context) return null;
      let context;
      try {
        context = new Context();
        const master = context.createGain();
        master.gain.value = 0;
        master.connect(context.destination);
        const buffer = texture(context);
        return {
          context, master, buffer,
          wind: filteredLoop(context, buffer.wind, 115, 530, master),
          rain: filteredLoop(context, buffer.rain, 820, 2750, master),
        };
      } catch {
        if (context) close(context);
        return null;
      }
    }

    function quiet() {
      if (!engine || sleeping) return;
      sleeping = true;
      const { context, master } = engine;
      const now = context.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(0, now);
      for (const voice of voices) voice.stop(now);
      try { void context.suspend().catch(() => {}); } catch { /* Master is already muted. */ }
    }

    function requestResume(unlock = false) {
      const { context } = engine;
      const wasSleeping = sleeping;
      if (audible()) sleeping = false;
      if (context.state === 'running' && !wasSleeping) return Promise.resolve(true);
      if (pending && !unlock && !wasSleeping) return pending;
      try {
        // Call resume within the original user gesture on iOS, before any await.
        const request = Promise.resolve(context.resume()).then(() => {
          const running = context.state === 'running';
          if (running && !audible()) {
            sleeping = false;
            quiet();
          }
          return running;
        }, () => false);
        pending = request;
        request.then(() => { if (pending === request) pending = null; });
        return request;
      } catch {
        return Promise.resolve(false);
      }
    }

    function refresh(unlock = false) {
      if (!engine) return Promise.resolve(false);
      if (!audible()) {
        quiet();
        return unlock && foreground() ? requestResume(true) : Promise.resolve(enabled);
      }
      const now = engine.context.currentTime;
      const air = seasons[season];
      engine.master.gain.setTargetAtTime(.47, now, .023);
      engine.wind.gain.setTargetAtTime(air.wind * (1 - rain * .1), now, .28);
      engine.wind.tone.setTargetAtTime(air.tone, now, .48);
      engine.rain.gain.setTargetAtTime(rain * .027, now, .23);
      return requestResume(unlock);
    }

    async function toggle() {
      const id = ++toggleId;
      if (enabled || disposed) {
        enabled = false;
        quiet();
        return false;
      }
      engine ??= build();
      if (!engine) return false;
      enabled = true;
      let timeout;
      const didResume = await Promise.race([
        refresh(true),
        new Promise((resolve) => { timeout = browser.setTimeout(() => resolve(false), 650); }),
      ]);
      browser.clearTimeout(timeout);
      if (!didResume && id === toggleId) {
        enabled = false;
        quiet();
      }
      return enabled;
    }

    function scene({ season: phase, rain: rainfall, visible } = {}) {
      if (Object.hasOwn(seasons, phase)) season = phase;
      if (Number.isFinite(rainfall)) rain = Math.max(0, Math.min(4, rainfall));
      if (typeof visible === 'boolean') sceneVisible = visible;
      if (enabled) void refresh();
    }

    function voice(source, tail, at, attack, duration, level) {
      const { context, master } = engine;
      const envelope = context.createGain();
      const parameter = envelope.gain;
      parameter.setValueAtTime(floor, at);
      parameter.exponentialRampToValueAtTime(level, at + attack);
      parameter.exponentialRampToValueAtTime(floor, at + duration);
      tail.connect(envelope);
      envelope.connect(master);
      source.onended = () => {
        voices.delete(source);
        source.disconnect();
        if (tail !== source) tail.disconnect();
        envelope.disconnect();
      };
      source.start(at);
      voices.add(source);
      source.stop(at + duration + .012);
    }

    function emit(cue) {
      if (!audible() || engine?.context.state !== 'running') return;
      const { context, buffer } = engine;
      const now = context.currentTime + .009;
      if (now - lastCue < .045) return;
      lastCue = now;
      if (cue.paper) {
        const [duration, volume, from, to] = cue.paper;
        const grain = context.createBufferSource();
        const color = context.createBiquadFilter();
        grain.buffer = buffer.rain;
        color.type = 'bandpass';
        color.Q.value = .66;
        color.frequency.setValueAtTime(from, now);
        color.frequency.exponentialRampToValueAtTime(to, now + duration);
        grain.connect(color);
        voice(grain, color, now, .008, duration, volume);
      }
      for (const [pitch, delay, duration, volume] of cue.notes) {
        const note = context.createOscillator();
        note.type = 'sine';
        note.frequency.value = pitch;
        voice(note, note, now + delay, .008, duration, volume);
      }
    }

    function play(kind) {
      if (!audible() || !engine || !Object.hasOwn(cues, kind)) return;
      const feedback = () => {
        try { emit(cues[kind]); } catch { /* A sound failure must not interrupt the game. */ }
      };
      if (engine.context.state === 'running') {
        feedback();
        return;
      }
      const requested = browser.performance.now();
      void refresh().then((running) => {
        if (running && browser.performance.now() - requested < 180) feedback();
      });
    }

    const visibility = () => { if (enabled) void refresh(); };
    const hide = () => { pageVisible = false; visibility(); };
    const show = () => { pageVisible = true; visibility(); };
    document.addEventListener('visibilitychange', visibility);
    browser.addEventListener('pagehide', hide);
    browser.addEventListener('pageshow', show);

    function destroy() {
      if (disposed) return;
      enabled = false;
      disposed = true;
      toggleId += 1;
      quiet();
      document.removeEventListener('visibilitychange', visibility);
      browser.removeEventListener('pagehide', hide);
      browser.removeEventListener('pageshow', show);
      if (engine) close(engine.context);
      engine = null;
      voices.clear();
    }

    return { get enabled() { return enabled; }, toggle, scene, play, destroy };
  }

  if (typeof window !== 'undefined') window.IslandAudio = { create };
})();
