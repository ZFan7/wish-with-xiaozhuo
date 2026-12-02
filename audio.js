(() => {
  "use strict";

  const beatLength = 60 / 90;
  const beatsPerBar = 4;
  const lookAhead = 0.15;
  const silence = 0.0001;

  // A sixteen-bar loop in D major with an acoustic-style pluck and bell lead.
  const arrangement = [
    { chord: [50, 57, 62, 66, 69], melody: [[0, 78, 0.8], [1, 76, 0.4], [1.5, 74, 0.7], [2.5, 69, 1.3]] },
    { chord: [47, 54, 59, 62, 66], melody: [[0.5, 71, 0.6], [1.5, 74, 0.6], [2.5, 76, 1.3]] },
    { chord: [43, 55, 59, 62, 66], melody: [[0, 74, 0.7], [1, 71, 0.4], [1.5, 69, 0.8], [3, 66, 0.7]] },
    { chord: [45, 57, 61, 64, 71], melody: [[0, 69, 1.2], [2, 73, 0.6], [3, 76, 0.8]] },
    { chord: [42, 54, 57, 62, 66], melody: [[0, 78, 0.8], [1, 81, 0.4], [1.5, 78, 0.7], [2.5, 74, 1.1]] },
    { chord: [43, 55, 59, 62, 69], melody: [[0, 71, 1], [1.5, 74, 0.6], [3, 76, 0.8]] },
    { chord: [40, 52, 55, 59, 66], melody: [[0.5, 78, 0.7], [1.5, 76, 0.45], [2, 74, 0.75], [3, 71, 0.8]] },
    { chord: [45, 57, 62, 64, 69], melody: [[0, 69, 1], [1.5, 74, 0.6], [2.5, 73, 1.2]] },
    { chord: [47, 54, 59, 62, 69], melody: [[0, 74, 0.7], [1, 78, 0.5], [1.75, 81, 0.7], [3, 83, 0.8]] },
    { chord: [42, 54, 57, 61, 66], melody: [[0, 81, 0.9], [1.25, 78, 0.6], [2, 76, 1.4]] },
    { chord: [43, 55, 59, 62, 66], melody: [[0, 78, 0.65], [1, 81, 0.6], [2, 74, 0.8], [3.25, 71, 0.55]] },
    { chord: [50, 57, 62, 66, 69], melody: [[0, 69, 1], [1.5, 74, 1.25]] },
    { chord: [40, 52, 55, 59, 66], melody: [[0.5, 76, 0.65], [1.5, 78, 0.45], [2.25, 71, 1.3]] },
    { chord: [43, 55, 59, 62, 69], melody: [[0, 74, 0.9], [1.5, 71, 0.55], [2.5, 69, 0.95]] },
    { chord: [45, 57, 61, 64, 71], melody: [[0, 73, 0.6], [1, 76, 0.65], [2, 81, 0.7], [3, 78, 0.75]] },
    { chord: [50, 57, 62, 66, 69], melody: [[0, 74, 1.7], [2.5, 69, 0.9]] },
  ];

  const plucks = [[0, 1], [0.75, 2], [1.5, 4], [2.25, 3], [3, 2], [3.5, 4]];
  const sounds = {
    tap: [[0, 66, 0.100, 0.17]],
    swap: [[0, 60, 0.115, 0.17], [0.050, 66, 0.100, 0.14]],
    invalid: [[0, 59, 0.115, 0.15], [0.075, 55, 0.145, 0.14]],
    match: [[0, 62, 0.135, 0.24], [0.052, 66, 0.105, 0.19], [0.103, 69, 0.125, 0.17]],
    special: [[0, 57, 0.195, 0.24], [0.052, 62, 0.140, 0.20], [0.093, 66, 0.105, 0.17], [0.145, 74, 0.125, 0.15]],
    win: [[0, 62, 0.29, 0.22], [0.16, 66, 0.29, 0.21], [0.32, 69, 0.33, 0.20], [0.5, 74, 0.60, 0.19], [0.5, 66, 0.48, 0.15]],
    lose: [[0, 66, 0.25, 0.17], [0.2, 62, 0.30, 0.17], [0.38, 57, 0.44, 0.15]],
    shuffle: [[0, 62, 0.130, 0.17], [0.06, 67, 0.105, 0.14], [0.102, 64, 0.120, 0.14], [0.161, 69, 0.138, 0.15]],
    hint: [[0, 66, 0.115, 0.15], [0.105, 71, 0.125, 0.14]],
  };
  // Lift only the final note of the match motif, through A, B and D.
  const matchLift = [0, 2, 5];

  let context;
  let softKeys;
  let ruptureBuffer;
  let riverBuffer;
  let stopRiverSound;
  let effectsBus;
  let musicBus;
  let musicEnabled = true;
  let effectsEnabled = true;
  let musicTimer;
  let nextEvent;
  let nextTime;

  const musicEvents = arrangement.flatMap(({ chord, melody }, bar) => {
    const offset = bar * beatsPerBar;
    const voices = [
      [0, chord[0], 1.9, 0.1, "sine"],
      [2.25, chord[1] - 12, 1.25, 0.065, "sine"],
      ...plucks.map(([time, degree]) => [time, chord[degree], 0.68, 0.083, "triangle"]),
      ...melody.map(([time, note, length]) => [time, note, length, 0.14, "sine"]),
    ];
    return voices.sort((first, second) => first[0] - second[0]).map(([time, ...voice]) => [time + offset, ...voice]);
  });

  function makeRuptureBuffer() {
    const rate = context.sampleRate;
    const buffer = context.createBuffer(1, Math.ceil(rate * 0.028), rate);
    const samples = buffer.getChannelData(0);
    const smoothing = 1 - Math.exp(-2 * Math.PI * 1150 / rate);
    const body = 1 - Math.exp(-2 * Math.PI * 380 / rate);
    const attackSamples = rate * 0.0025;
    let seed = 78;
    let edge = 0;
    let rounded = 0;
    let low = 0;
    let peak = 0;
    // Band-limit the noise and taper both ends for a soft, short membrane rupture.
    for (let i = 0; i < samples.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const noise = seed / 2147483648 - 1;
      edge += smoothing * (noise - edge);
      rounded += smoothing * (edge - rounded);
      low += body * (rounded - low);
      const attack = Math.min(1, i / attackSamples);
      const decay = (1 - i / (samples.length - 1)) ** 3;
      samples[i] = (rounded - low) * attack ** 2 * decay;
      peak = Math.max(peak, Math.abs(samples[i]));
    }
    const scale = 0.9 / peak;
    for (let i = 0; i < samples.length; i++) samples[i] *= scale;
    return buffer;
  }

  function playRupture(bus, time, frequency, volume) {
    ruptureBuffer ??= makeRuptureBuffer();
    const source = context.createBufferSource();
    const level = context.createGain();
    source.buffer = ruptureBuffer;
    source.playbackRate.value = (frequency / 370) ** 0.25;
    level.gain.value = volume * 0.24;
    source.connect(level);
    level.connect(bus);
    source.onended = () => {
      source.disconnect();
      level.disconnect();
    };
    source.start(time);
  }

  function makeRiverBuffer() {
    const rate = 24000;
    const buffer = context.createBuffer(1, rate * 3, rate);
    const samples = buffer.getChannelData(0);
    const pole = hz => 1 - Math.exp(-2 * Math.PI * hz / rate);
    const upper = pole(3800);
    const middle = pole(1450);
    const lower = pole(280);
    const swell = pole(9);
    let seed = 411;
    const random = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let edge = 0;
    let stream = 0;
    let bottom = 0;
    let surface = 0.75;
    let target = surface;
    const eddyFrames = rate * 0.025;
    // Coloured noise gives the flowing bed. Uneven swells break up the steady hiss.
    for (let i = 0; i < samples.length; i++) {
      if (i % eddyFrames === 0) target = 0.50 + 0.50 * random();
      const noise = 2 * random() - 1;
      edge += upper * (noise - edge);
      stream += middle * (edge - stream);
      bottom += lower * (stream - bottom);
      surface += swell * (target - surface);
      samples[i] = surface * (1.80 * (stream - bottom) + 0.38 * (edge - stream));
    }

    // Small damped glides give the water occasional rounded gurgles.
    for (let time = 0.09; time < 2.91; time += 0.034 + 0.066 * random()) {
      const first = Math.floor(rate * time);
      const frames = Math.floor(rate * (0.020 + 0.040 * random()));
      const pitch = 320 + 520 * random();
      const gain = 0.09 + 0.13 * random();
      let phase = 0;
      for (let frame = 0; frame < frames; frame++) {
        const t = frame / frames;
        phase += 2 * Math.PI * pitch * (0.78 + 0.62 * t) / rate;
        const envelope = Math.min(1, t / 0.14) * (1 - t) ** 2;
        samples[first + frame] += gain * envelope * Math.sin(phase);
      }
    }
    return buffer;
  }

  function playRiver(duration) {
    if (!effectsEnabled || context?.state !== "running" || document.hidden ||
        !Number.isFinite(duration) || duration <= 0) return;

    stopRiverSound?.();
    riverBuffer ??= makeRiverBuffer();
    const source = context.createBufferSource();
    const envelope = context.createGain();
    const length = Math.min(duration, riverBuffer.duration);
    const start = context.currentTime;
    const end = start + length;
    const attack = Math.min(0.13, length * 0.24);
    const release = Math.min(0.28, length * 0.38);
    const volume = 0.21;
    const gain = envelope.gain;
    gain.setValueAtTime(0, start);
    gain.linearRampToValueAtTime(volume, start + attack);
    gain.setValueAtTime(volume, end - release);
    gain.linearRampToValueAtTime(0, end);
    source.buffer = riverBuffer;
    source.connect(envelope);
    envelope.connect(effectsBus);
    source.onended = () => {
      source.disconnect();
      envelope.disconnect();
      if (stopRiverSound === stop) stopRiverSound = undefined;
    };
    source.start(start);
    source.stop(end);
    stopRiverSound = stop;
    return stop;

    function stop() {
      const now = context.currentTime;
      if (stopRiverSound !== stop || now >= end) return;
      stopRiverSound = undefined;
      // Continue from the current envelope level when the transition is interrupted.
      const level = volume * Math.max(0, Math.min(1, (now - start) / attack, (end - now) / release));
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(level, now);
      const fadeEnd = Math.min(end, now + 0.065);
      gain.linearRampToValueAtTime(0, fadeEnd);
      source.stop(fadeEnd);
    }
  }

  function note(bus, time, pitch, duration, volume, voice) {
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    const frequency = 440 * 2 ** ((pitch - 69) / 12);
    const gain = envelope.gain;
    if (voice === "bubble") {
      oscillator.setPeriodicWave(softKeys);
      const base = frequency / 2;
      const rise = Math.min(0.055, duration * 0.46);
      // A quick upward glissando and a softer settling tail give each pop its rounded sound.
      oscillator.frequency.setValueAtTime(base * 0.66, time);
      oscillator.frequency.exponentialRampToValueAtTime(base * 1.15, time + rise);
      oscillator.frequency.exponentialRampToValueAtTime(base * 0.97, time + duration);
      const attack = Math.min(0.012, duration * 0.11);
      gain.setValueAtTime(0, time);
      gain.linearRampToValueAtTime(volume * 0.22, time + attack * 0.35);
      gain.linearRampToValueAtTime(volume, time + attack);
      gain.exponentialRampToValueAtTime(volume * 0.40, time + rise);
      gain.exponentialRampToValueAtTime(volume * 0.09, time + duration * 0.72);
      playRupture(bus, time + duration * 0.68, frequency, volume);
    } else if (voice === softKeys) {
      oscillator.setPeriodicWave(softKeys);
      oscillator.frequency.value = frequency / 2;
      const attack = Math.min(0.032, duration * 0.18);
      gain.setValueAtTime(0, time);
      gain.linearRampToValueAtTime(volume * 0.15, time + attack * 0.25);
      gain.linearRampToValueAtTime(volume * 0.85, time + attack * 0.75);
      gain.linearRampToValueAtTime(volume, time + attack);
      gain.exponentialRampToValueAtTime(volume * 0.52, time + duration * 0.40);
      gain.exponentialRampToValueAtTime(volume * 0.08, time + duration * 0.75);
    } else {
      oscillator.type = voice;
      oscillator.frequency.value = frequency;
      gain.setValueAtTime(silence, time);
      gain.exponentialRampToValueAtTime(volume, time + 0.018);
      gain.exponentialRampToValueAtTime(Math.max(silence, volume * 0.35), time + duration * 0.42);
    }
    gain.exponentialRampToValueAtTime(silence, time + duration);
    oscillator.connect(envelope);
    envelope.connect(bus);
    oscillator.start(time);
    oscillator.stop(time + duration + 0.015);
    oscillator.onended = () => {
      oscillator.disconnect();
      envelope.disconnect();
    };
  }

  function fade(bus, gain) {
    bus.gain.setTargetAtTime(gain, context.currentTime, 0.028);
  }

  function scheduleMusic() {
    const now = context.currentTime;
    if (nextTime < now - lookAhead) nextTime = now + 0.04;

    while (nextTime < now + lookAhead) {
      const [time, pitch, length, volume, type] = musicEvents[nextEvent];
      note(musicBus, Math.max(nextTime, now + 0.003), pitch, length * beatLength, volume, type);
      nextEvent = (nextEvent + 1) % musicEvents.length;
      const following = musicEvents[nextEvent][0] + (nextEvent === 0 ? arrangement.length * beatsPerBar : 0);
      nextTime += (following - time) * beatLength;
    }
  }

  function syncMusic() {
    if (!context) return;
    const shouldPlay = musicEnabled && !document.hidden && context.state === "running";
    fade(musicBus, shouldPlay ? 0.34 : 0);

    if (shouldPlay && musicTimer === undefined) {
      nextEvent = 0;
      nextTime = context.currentTime + 0.07;
      scheduleMusic();
      musicTimer = window.setInterval(scheduleMusic, 45);
    }
    if (!shouldPlay && musicTimer !== undefined) {
      window.clearInterval(musicTimer);
      musicTimer = undefined;
    }
  }

  function unlock() {
    if (!context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      try {
        context = new AudioContext();
      } catch {
        return;
      }
      effectsBus = context.createGain();
      musicBus = context.createGain();
      // The second harmonic carries the tune. The octave beneath it gives each hit body.
      const harmonics = new Float32Array([0, 0.65, 1, 0.09, 0.10]);
      softKeys = context.createPeriodicWave(new Float32Array(harmonics.length), harmonics);
      effectsBus.gain.value = effectsEnabled ? 0.58 : 0;
      musicBus.gain.value = 0;
      effectsBus.connect(context.destination);
      musicBus.connect(context.destination);
      context.addEventListener("statechange", syncMusic);
      document.addEventListener("visibilitychange", () => {
        syncMusic();
        if (document.hidden) stopRiverSound?.();
      });
    }
    if (context.state === "running") {
      syncMusic();
      return;
    }
    return context.resume().then(syncMusic).catch(() => {});
  }

  function setMusic(enabled) {
    musicEnabled = Boolean(enabled);
    syncMusic();
  }

  function setEffects(enabled) {
    effectsEnabled = Boolean(enabled);
    if (effectsBus) fade(effectsBus, effectsEnabled ? 0.58 : 0);
    if (!effectsEnabled) stopRiverSound?.();
  }

  function play(name, combo = 1) {
    if (!effectsEnabled || context?.state !== "running" || document.hidden) return;
    const pattern = Object.hasOwn(sounds, name) ? sounds[name] : null;
    if (!pattern) return;

    const now = context.currentTime + 0.006;
    const voice = name === "win" || name === "lose" ? softKeys : "bubble";
    const lift = matchLift[Math.min(combo - 1, matchLift.length - 1)] ?? 0;
    for (const [index, [time, pitch, length, volume]] of pattern.entries()) {
      const offset = name === "match" && index === pattern.length - 1 ? lift : 0;
      note(effectsBus, now + time, pitch + offset, length, volume, voice);
    }
  }

  window.TuantuanAudio = { unlock, setMusic, setEffects, play, playRiver };
})();
