const VOLUME = 0.34;
const INTRO_URL = new URL('./assets/audio/basement-intro.mp3', import.meta.url).href;
const LOOP_URL = new URL('./assets/audio/basement-loop.mp3', import.meta.url).href;

export function createBgmController(onStateChange) {
  let playing = false;
  let loading = false;
  let runId = 0;
  let ctx = null;
  let gain = null;
  let introBuf = null;
  let loopBuf = null;
  let sources = [];
  let fallbackAudio = null;

  const notify = () => onStateChange?.({ playing, loading });

  async function decodeUrl(audioCtx, url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    return audioCtx.decodeAudioData(buf);
  }

  function stopSources(fade = true) {
    if (fallbackAudio) {
      fallbackAudio.pause();
      fallbackAudio.currentTime = 0;
      return;
    }
    if (!ctx || !gain) return;
    const now = ctx.currentTime;
    const active = sources;
    sources = [];
    if (!active.length) return;
    if (fade) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0.0001, now + 0.18);
      setTimeout(() => {
        for (const s of active) { try { s.stop(); s.disconnect(); } catch {} }
      }, 210);
    } else {
      for (const s of active) { try { s.stop(); s.disconnect(); } catch {} }
    }
  }

  async function start() {
    const token = ++runId;
    playing = true;
    loading = !introBuf || !loopBuf;
    notify();

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) throw new Error('No WebAudio');
      if (!ctx) {
        ctx = new AudioCtx();
        gain = ctx.createGain();
        gain.gain.value = 0.0001;
        gain.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') await ctx.resume();

      if (!introBuf) introBuf = await decodeUrl(ctx, INTRO_URL);
      if (token !== runId) return;

      const loopPromise = loopBuf ? Promise.resolve(loopBuf) : decodeUrl(ctx, LOOP_URL).then(b => (loopBuf = b));

      loading = false;
      notify();

      const now = ctx.currentTime;
      const startAt = now + 0.03;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(VOLUME, startAt + 0.35);

      const introSrc = ctx.createBufferSource();
      introSrc.buffer = introBuf;
      introSrc.connect(gain);
      introSrc.start(startAt);
      sources.push(introSrc);

      const loadedLoop = await loopPromise;
      if (token !== runId) return;

      const loopSrc = ctx.createBufferSource();
      loopSrc.buffer = loadedLoop;
      loopSrc.loop = true;
      loopSrc.connect(gain);
      const loopStart = startAt + introBuf.duration;
      if (ctx.currentTime < loopStart) {
        loopSrc.start(loopStart);
      } else {
        const offset = (ctx.currentTime - loopStart) % loadedLoop.duration;
        loopSrc.start(ctx.currentTime, offset);
      }
      sources.push(loopSrc);
    } catch {
      if (token !== runId) return;
      loading = false;
      try {
        if (!fallbackAudio) {
          fallbackAudio = new Audio(LOOP_URL);
          fallbackAudio.loop = true;
          fallbackAudio.volume = VOLUME;
        }
        await fallbackAudio.play();
        notify();
      } catch {
        playing = false;
        notify();
      }
    }
  }

  function stop() {
    runId++;
    playing = false;
    loading = false;
    stopSources(true);
    notify();
  }

  return {
    toggle() {
      if (playing) stop();
      else start();
    },
    isPlaying: () => playing,
  };
}
