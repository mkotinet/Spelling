/**
 * 하루맞춤 (Haru Matchum) - Application Logic
 * 국립국어원 표준국어대사전 연동 & 맞춤법 퀴즈/랭킹/출석 시스템
 * iOS / Android / Web Hybrid Universal Edition
 */

// ============================================================
// 0. API Base URL & Native Hybrid Bridge (Web / iOS / Android)
// ============================================================
const HARU_PROD_API_BASE = 'https://haru.danminlove.com';

function getApiUrl(url) {
  if (typeof url !== 'string') return url;
  if (!url.startsWith('/api/')) return url; // 외부 API(예: emojihub 등)는 유지

  if (typeof window !== 'undefined') {
    // Capacitor 네이티브 앱, 로컬 파일(file://), 또는 로컬 개발 환경(localhost)인 경우 원격 서버 타겟팅
    const isLocalOrHybridApp =
      window.location.protocol === 'file:' ||
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'ionic:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      Boolean(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

    if (isLocalOrHybridApp) {
      return HARU_PROD_API_BASE + url;
    }
  }
  return url;
}

// Global fetch wrapper for transparent API routing between Web & Native Apps
if (typeof window !== 'undefined' && window.fetch) {
  const originalFetch = window.fetch;
  window.fetch = function (resource, init) {
    if (typeof resource === 'string' && resource.startsWith('/api/')) {
      return originalFetch(getApiUrl(resource), init);
    }
    return originalFetch(resource, init);
  };
}
// HTML Escaping Utility (XSS Defense for all user-generated innerHTML sinks)
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

if (typeof window !== 'undefined') {
  window.getApiUrl = getApiUrl;
  window.escapeHtml = escapeHtml;
}

// ============================================================
// 1. Audio Synthesizer (Web Audio API - No External Files)
// ============================================================
class SoundEffects {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.audioUris = {};
    this.audioPool = {};
    this.isUnlocked = false;
    this.isMobile = (typeof navigator !== 'undefined' && (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)));
  }

  init() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx();
        } catch (e) {}
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        this.ctx.resume().catch(() => {});
      } catch (e) {}
    }
    this.initAudioPool();
  }

  initAudioPool() {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    const types = ['correct', 'wrong', 'combo', 'fanfare'];
    types.forEach(type => {
      if (!this.audioPool[type]) {
        const uri = this.getAudioUri(type);
        if (uri) {
          try {
            const a = new Audio(uri);
            a.preload = 'auto';
            a.volume = 0.8;
            this.audioPool[type] = a;
          } catch (e) {}
        }
      }
    });
  }

  unlockAudio() {
    this.init();

    // 1. Unlock Web Audio API
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        try { this.ctx.resume().catch(() => {}); } catch (e) {}
      }
      try {
        const buffer = this.ctx.createBuffer(1, 1, 22050);
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(this.ctx.destination);
        source.start(0);
      } catch (e) {}
    }

    // 2. Unlock HTML5 Audio Pool (Crucial for iOS Safari Silent Switch Bypass)
    if (!this.isUnlocked && typeof window !== 'undefined') {
      Object.values(this.audioPool).forEach(audio => {
        try {
          const playPromise = audio.play();
          if (playPromise !== undefined) {
            playPromise.then(() => {
              audio.pause();
              audio.currentTime = 0;
            }).catch(() => {});
          }
        } catch (e) {}
      });
      this.isUnlocked = true;
    }
  }

  getAudioUri(type) {
    if (!this.audioUris[type]) {
      this.audioUris[type] = this.createWavDataUri(type);
    }
    return this.audioUris[type];
  }

  playHtmlAudio(type, volume = 0.8) {
    if (!this.enabled || typeof window === 'undefined' || typeof Audio === 'undefined') return;
    try {
      let audio = this.audioPool[type];
      if (!audio) {
        const uri = this.getAudioUri(type);
        if (!uri) return;
        audio = new Audio(uri);
        this.audioPool[type] = audio;
      }
      audio.volume = volume;
      audio.currentTime = 0;
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.catch(() => {});
      }
    } catch (e) {}
  }

  playFallbackAudio(type, volume = 0.8) {
    return this.playHtmlAudio(type, volume);
  }

  createFallbackAudioUri(type) {
    return this.createWavDataUri(type);
  }

  createWavDataUri(type) {
    const sampleRate = 11025;
    const samples = [];
    if (type === 'correct') {
      const dur = 0.32;
      const total = Math.floor(sampleRate * dur);
      for (let i = 0; i < total; i++) {
        const t = i / sampleRate;
        let freq = 587.33;
        if (t > 0.08) freq = 739.99;
        if (t > 0.16) freq = 880.00;
        if (t > 0.24) freq = 1174.66;
        const env = Math.max(0, 1 - (t / dur));
        const val = 128 + 90 * env * Math.sin(2 * Math.PI * freq * t);
        samples.push(val);
      }
    } else if (type === 'wrong') {
      const dur = 0.26;
      const total = Math.floor(sampleRate * dur);
      for (let i = 0; i < total; i++) {
        const t = i / sampleRate;
        const freq = 280 - 130 * (t / dur);
        const env = Math.max(0, 1 - (t / dur));
        const val = 128 + 80 * env * (Math.sin(2 * Math.PI * freq * t) > 0 ? 1 : -1);
        samples.push(val);
      }
    } else if (type === 'combo') {
      const dur = 0.32;
      const total = Math.floor(sampleRate * dur);
      for (let i = 0; i < total; i++) {
        const t = i / sampleRate;
        let freq = 880;
        if (t > 0.08) freq = 1174.66;
        if (t > 0.16) freq = 1396.91;
        if (t > 0.24) freq = 1760.00;
        const env = Math.max(0, 1 - (t / dur));
        const val = 128 + 80 * env * Math.sin(2 * Math.PI * freq * t);
        samples.push(val);
      }
    } else if (type === 'fanfare') {
      const dur = 0.65;
      const total = Math.floor(sampleRate * dur);
      const notes = [523.25, 659.25, 783.99, 1046.50, 880, 1046.50];
      const step = dur / notes.length;
      for (let i = 0; i < total; i++) {
        const t = i / sampleRate;
        const noteIdx = Math.min(notes.length - 1, Math.floor(t / step));
        const freq = notes[noteIdx];
        const stepT = t - (noteIdx * step);
        const env = Math.max(0, 1 - (stepT / step));
        const val = 128 + 85 * env * Math.sin(2 * Math.PI * freq * t);
        samples.push(val);
      }
    } else {
      return null;
    }

    const subChunk2Size = samples.length;
    const chunkSize = 36 + subChunk2Size;
    const header = [
      0x52, 0x49, 0x46, 0x46, // "RIFF"
      chunkSize & 0xff, (chunkSize >> 8) & 0xff, (chunkSize >> 16) & 0xff, (chunkSize >> 24) & 0xff,
      0x57, 0x41, 0x56, 0x45, // "WAVE"
      0x66, 0x6d, 0x74, 0x20, // "fmt "
      16, 0, 0, 0, // subchunk1size (16)
      1, 0, // audio format (1: PCM)
      1, 0, // num channels (1)
      sampleRate & 0xff, (sampleRate >> 8) & 0xff, (sampleRate >> 16) & 0xff, (sampleRate >> 24) & 0xff,
      sampleRate & 0xff, (sampleRate >> 8) & 0xff, (sampleRate >> 16) & 0xff, (sampleRate >> 24) & 0xff,
      1, 0, // block align (1)
      8, 0, // bits per sample (8)
      0x64, 0x61, 0x74, 0x61, // "data"
      subChunk2Size & 0xff, (subChunk2Size >> 8) & 0xff, (subChunk2Size >> 16) & 0xff, (subChunk2Size >> 24) & 0xff
    ];
    let binary = '';
    for (let i = 0; i < header.length; i++) binary += String.fromCharCode(header[i]);
    for (let i = 0; i < samples.length; i++) {
      const b = Math.max(0, Math.min(255, Math.floor(samples[i])));
      binary += String.fromCharCode(b);
    }
    return 'data:audio/wav;base64,' + (typeof btoa !== 'undefined' ? btoa(binary) : Buffer.from(binary, 'binary').toString('base64'));
  }

  playTone(freq, type, duration, delay = 0, gainVal = 0.35) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;

    try {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      const rawNow = this.ctx.currentTime || 0;
      // Prevent scheduling in the past when AudioContext was just resumed (iOS Safari fix)
      const now = Math.max(rawNow, 0.04);
      const startTime = now + delay;
      const stopTime = startTime + duration;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);

      gain.gain.setValueAtTime(0.0001, startTime);
      gain.gain.linearRampToValueAtTime(gainVal, startTime + 0.015);
      gain.gain.linearRampToValueAtTime(0.0001, stopTime);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(startTime);
      osc.stop(stopTime);
    } catch (e) {
      console.warn('Audio play error:', e);
    }
  }

  correct() {
    if (!this.enabled) return;
    this.unlockAudio();
    // 1. Play via Web Audio API (Synthesizer)
    this.playTone(587.33, 'triangle', 0.12, 0, 0.35);
    this.playTone(739.99, 'triangle', 0.12, 0.08, 0.38);
    this.playTone(880.00, 'triangle', 0.14, 0.16, 0.40);
    this.playTone(1174.66, 'sine', 0.28, 0.24, 0.45);
    // 2. Play via HTML5 Audio (Guaranteed sound on Mobile Safari / iPhone silent switch)
    this.playHtmlAudio('correct', 0.85);
  }

  wrong() {
    if (!this.enabled) return;
    this.unlockAudio();
    // 1. Play via Web Audio API (sawtooth slide)
    if (this.ctx && this.ctx.state !== 'suspended') {
      try {
        const rawNow = this.ctx.currentTime || 0;
        const now = Math.max(rawNow, 0.04);
        const osc1 = this.ctx.createOscillator();
        const gain1 = this.ctx.createGain();
        osc1.type = 'sawtooth';
        osc1.frequency.setValueAtTime(320, now);
        osc1.frequency.linearRampToValueAtTime(200, now + 0.16);
        gain1.gain.setValueAtTime(0.0001, now);
        gain1.gain.linearRampToValueAtTime(0.35, now + 0.015);
        gain1.gain.linearRampToValueAtTime(0.001, now + 0.16);
        osc1.connect(gain1);
        gain1.connect(this.ctx.destination);
        osc1.start(now);
        osc1.stop(now + 0.16);

        const osc2 = this.ctx.createOscillator();
        const gain2 = this.ctx.createGain();
        osc2.type = 'sawtooth';
        osc2.frequency.setValueAtTime(240, now + 0.14);
        osc2.frequency.linearRampToValueAtTime(140, now + 0.35);
        gain2.gain.setValueAtTime(0.0001, now + 0.14);
        gain2.gain.linearRampToValueAtTime(0.35, now + 0.155);
        gain2.gain.linearRampToValueAtTime(0.001, now + 0.35);
        osc2.connect(gain2);
        gain2.connect(this.ctx.destination);
        osc2.start(now + 0.14);
        osc2.stop(now + 0.35);
      } catch (e) {}
    }
    // 2. Play via HTML5 Audio
    this.playHtmlAudio('wrong', 0.85);
  }

  combo() {
    if (!this.enabled) return;
    this.unlockAudio();
    this.playTone(880, 'sine', 0.12, 0, 0.35);
    this.playTone(1174.66, 'sine', 0.14, 0.08, 0.40);
    this.playTone(1396.91, 'sine', 0.16, 0.16, 0.42);
    this.playTone(1760.00, 'sine', 0.28, 0.24, 0.45);
    this.playHtmlAudio('combo', 0.85);
  }

  fanfare() {
    if (!this.enabled) return;
    this.unlockAudio();
    const notes = [523.25, 659.25, 783.99, 1046.50, 880, 1046.50];
    const delays = [0, 0.10, 0.20, 0.30, 0.42, 0.56];
    notes.forEach((n, i) => this.playTone(n, 'triangle', 0.22, delays[i], 0.38));
    this.playHtmlAudio('fanfare', 0.85);
  }

  applause() {
    if (!this.enabled) return;
    this.unlockAudio();
    const notes = [440, 554.37, 659.25, 880, 1108.73, 1318.51];
    const delays = [0, 0.08, 0.16, 0.24, 0.34, 0.46];
    notes.forEach((n, i) => this.playTone(n, 'triangle', 0.20, delays[i], 0.35));
    this.playHtmlAudio('fanfare', 0.85);
  }

  countdown(isHigh = false) {
    if (!this.enabled) return;
    this.unlockAudio();
    if (isHigh) {
      this.playTone(880, 'sine', 0.28, 0, 0.45);
      this.playTone(1174.66, 'sine', 0.35, 0.08, 0.45);
    } else {
      this.playTone(523.25, 'sine', 0.16, 0, 0.40);
    }
  }

  tap() {
    if (!this.enabled) return;
    this.unlockAudio();
    try {
      this.playTone(880, 'sine', 0.04, 0, 0.15);
    } catch (e) {}
  }

  notification() {
    if (!this.enabled) return;
    this.unlockAudio();
    // Clear pleasant notification chime (E5 -> A5 -> C6)
    this.playTone(659.25, 'sine', 0.16, 0, 0.45);
    this.playTone(880.00, 'sine', 0.28, 0.12, 0.50);
    this.playTone(1046.50, 'sine', 0.40, 0.24, 0.55);
    this.playHtmlAudio('combo', 0.85);
  }
}

// VAPID Public Key Base64 Converter for Web Push
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/\-/g, '+')
    .replace(/_/g, '/');
  const rawData = typeof window !== 'undefined' ? window.atob(base64) : Buffer.from(base64, 'base64').toString('binary');
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const sfx = new SoundEffects();
if (typeof window !== 'undefined') {
  window.sfx = sfx;
  window.triggerConfetti = function(count = 50) {
    if (window.app && window.app.confetti && typeof window.app.confetti.explode === 'function') {
      window.app.confetti.explode();
    }
  };
}

// Global Mobile/Desktop AudioContext & SpeechSynthesis unlocker on user interaction
if (typeof window !== 'undefined') {
  const unlockAudioListener = () => {
    sfx.unlockAudio();
    if (window.englishVoice) {
      window.englishVoice.warmup();
    }
  };
  ['click', 'touchstart', 'touchend', 'pointerdown', 'keydown'].forEach(evt => {
    window.addEventListener(evt, unlockAudioListener, { capture: true, passive: true });
    if (typeof document !== 'undefined') {
      document.addEventListener(evt, unlockAudioListener, { capture: true, passive: true });
    }
  });
}

// ============================================================
// English Speech Synthesis Engine (Native Web Speech API)
// Provides crystal-clear native US/EN pronunciation for English questions & answers
// Optimized for Mobile Safari (iOS), Android Chrome & Desktop
// ============================================================
class EnglishSpeechEngine {
  constructor() {
    this.synth = (typeof window !== 'undefined' && 'speechSynthesis' in window) ? window.speechSynthesis : null;
    this.voice = null;
    this.rate = 0.88; // Optimized clear educational playback speed
    this.pitch = 1.0;
    this.isPlaying = false;
    this.isWarmedUp = false;
    this.activeBtn = null;
    this.initVoices();
    if (this.synth) {
      if (typeof this.synth.addEventListener === 'function') {
        this.synth.addEventListener('voiceschanged', () => this.initVoices());
      } else if (this.synth.onvoiceschanged !== undefined) {
        this.synth.onvoiceschanged = () => this.initVoices();
      }
    }
  }

  warmup() {
    if (!this.synth || this.isWarmedUp) return;
    try {
      if (this.synth.paused) {
        this.synth.resume();
      }
      // Micro subtle word utterance to unlock iOS Webkit Speech Engine without stall
      const silentUtter = new SpeechSynthesisUtterance('hi');
      silentUtter.volume = 0.001;
      silentUtter.rate = 2.0;
      this.synth.speak(silentUtter);
      this.isWarmedUp = true;
    } catch (e) {}
  }

  initVoices() {
    if (!this.synth) return;
    try {
      const voices = this.synth.getVoices();
      if (!Array.isArray(voices) || voices.length === 0) return;
      // Preferred high quality native English voices
      const preferred = ['Google US English', 'Samantha', 'Daniel', 'Karen', 'Microsoft Zira', 'Natural', 'en-US', 'en_US'];
      for (const pref of preferred) {
        const found = voices.find(v => (v.name && v.name.includes(pref)) || (v.lang && v.lang.replace('_', '-').startsWith(pref)));
        if (found) {
          this.voice = found;
          break;
        }
      }
      if (!this.voice) {
        this.voice = voices.find(v => v.lang && v.lang.startsWith('en')) || null;
      }
    } catch (e) {}
  }

  speak(text, btnElement = null, onComplete = null) {
    if (!this.synth || !text) return;
    try {
      // Ensure iOS Webkit is awake and not in paused deadlock
      if (this.synth.paused) {
        this.synth.resume();
      }

      // If already speaking, cancel gracefully
      if (this.synth.speaking || this.isPlaying) {
        this.synth.cancel();
      }

      // Clean bracket notations: [ (     ) ] or [ ( ? ) ] -> "blank" for audio natural flow
      let clean = String(text)
        .replace(/\[\s*\(\s*\?*\s*\)\s*\]/g, ' blank ')
        .replace(/\[\s*\(.*?\)\s*\]/g, ' blank ')
        .replace(/\[(.*?)\]/g, ' $1 ')
        .replace(/[\/\\#_]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (!clean) return;

      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'en-US';
      utter.rate = this.rate;
      utter.pitch = this.pitch;
      utter.volume = 1.0;
      if (this.voice) utter.voice = this.voice;

      this.isPlaying = true;
      if (btnElement) {
        this.activeBtn = btnElement;
        btnElement.classList.add('speaking-animation');
      }

      const finishHandler = () => {
        this.isPlaying = false;
        if (this.activeBtn) {
          this.activeBtn.classList.remove('speaking-animation');
          this.activeBtn = null;
        }
        if (typeof onComplete === 'function') onComplete();
      };

      utter.onend = finishHandler;
      utter.onerror = finishHandler;

      // Slight micro-tick to let cancel event settle on iOS Safari
      setTimeout(() => {
        try {
          if (this.synth.paused) this.synth.resume();
          this.synth.speak(utter);
        } catch (err) {
          finishHandler();
        }
      }, 16);
    } catch (e) {
      this.isPlaying = false;
      if (btnElement) btnElement.classList.remove('speaking-animation');
      console.warn('English Speech error:', e);
    }
  }

  speakAnswer(text, btnElement = null) {
    this.warmup();
    // Prompt playback of correct answer pronunciation on mobile & desktop
    setTimeout(() => {
      this.speak(text, btnElement);
    }, 120);
  }

  stop() {
    if (this.synth) {
      try {
        this.synth.cancel();
      } catch (e) {}
    }
    this.isPlaying = false;
    if (this.activeBtn) {
      this.activeBtn.classList.remove('speaking-animation');
      this.activeBtn = null;
    }
  }
}

const englishVoice = new EnglishSpeechEngine();
if (typeof window !== 'undefined') {
  window.englishVoice = englishVoice;
}

// ============================================================
// 2. Confetti Particle Animation
// ============================================================
class ConfettiManager {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.particles = [];
    this.animating = false;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    if (!this.canvas) return;
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  explode() {
    if (!this.canvas || !this.ctx) return;
    this.resize();
    const colors = ['#ff8fb1', '#ffd6e0', '#c8b6ff', '#b8c0ff', '#ffb703', '#ff6b81', '#bbf2f6'];
    this.particles = [];
    const count = 75;

    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: this.canvas.width / 2 + (Math.random() - 0.5) * 80,
        y: this.canvas.height * 0.4 + (Math.random() - 0.5) * 80,
        vx: (Math.random() - 0.5) * 14,
        vy: (Math.random() - 1.2) * 12,
        size: Math.random() * 8 + 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * 360,
        rotSpeed: (Math.random() - 0.5) * 10,
        opacity: 1
      });
    }

    if (!this.animating) {
      this.animating = true;
      this.loop();
    }
  }

  loop() {
    if (!this.animating) return;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    let activeCount = 0;
    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.35; // gravity
      p.rotation += p.rotSpeed;
      p.opacity -= 0.012;

      if (p.opacity > 0 && p.y < this.canvas.height + 50) {
        activeCount++;
        this.ctx.save();
        this.ctx.translate(p.x, p.y);
        this.ctx.rotate((p.rotation * Math.PI) / 180);
        this.ctx.fillStyle = p.color;
        this.ctx.globalAlpha = Math.max(0, p.opacity);
        this.ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 1.3);
        this.ctx.restore();
      }
    }

    if (activeCount > 0) {
      requestAnimationFrame(() => this.loop());
    } else {
      this.animating = false;
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }
}

// ============================================================
// 3. Game Economy: Item Prices & Avatar Accessories Definitions
// ============================================================
const ITEM_PRICES = {
  hint: { key: 'hint', name: '돋보기 힌트', emoji: '🔍', cost: 200, desc: '정답과 어원 해설 힌트 열람' },
  eraser5050: { key: 'eraser5050', name: '50:50 요술봉', emoji: '🪄', cost: 250, desc: '오답 2개 즉시 지우기' },
  timemachine: { key: 'timemachine', name: '타임머신 시계', emoji: '⌛', cost: 280, desc: '방금 고른 오답 취소 및 시간 되돌리기' },
  magnet: { key: 'magnet', name: '콤보 자석', emoji: '🧲', cost: 300, desc: '연속 정답 시 콤보 점수 4배 흡수' },
  heart: { key: 'heart', name: '하트 수호', emoji: '💖', cost: 350, desc: '틀려도 1회 오답 무효화 찬스' },
  booster2x: { key: 'booster2x', name: '2배 로켓 부스터', emoji: '🚀', cost: 400, desc: '라운드 클리어 점수 2배 적립' },
  clover: { key: 'clover', name: '행운의 클로버', emoji: '🍀', cost: 450, desc: '문제를 즉시 정답으로 통과 (프리패스)' },
  shield: { key: 'shield', name: '수호 방패', emoji: '🛡️', cost: 500, max: 2, desc: '라운드 실패 시 방어하여 통과 (최대 2개)' }
};

const ACCESSORY_DEFINITIONS = {
  pin: [
    // 기존 5종
    { id: 'pin_ribbon', name: '핑크 리본핀', emoji: '🎀', cost: 50, desc: '사랑스러운 핑크색 헤어 리본' },
    { id: 'pin_flower', name: '벚꽃 머리핀', emoji: '🌸', cost: 60, desc: '은은한 봄향기 벚꽃 꽃잎 핀' },
    { id: 'pin_star', name: '반짝이 별핀', emoji: '✨', cost: 70, desc: '밤하늘처럼 빛나는 별빛 헤어핀' },
    { id: 'pin_clover', name: '행운의 클로버핀', emoji: '🍀', cost: 70, desc: '행운을 가져다주는 네잎클로버 핀' },
    { id: 'pin_heart', name: '하트 뿅뿅핀', emoji: '💖', cost: 80, desc: '두근두근 하트 머리핀' },
    // 일반 확장 10종
    { id: 'pin_sun', name: '해바라기 핀', emoji: '🌻', cost: 60, desc: '햇살 가득 화사한 해바라기 핀' },
    { id: 'pin_cherry', name: '달콤 체리 핀', emoji: '🍒', cost: 65, desc: '상큼달콤한 붉은 앵두 머리핀' },
    { id: 'pin_tulip', name: '빨간 튤립 핀', emoji: '🌷', cost: 60, desc: '단아하고 우아한 봄 튤립 핀' },
    { id: 'pin_music', name: '멜로디 음표 핀', emoji: '🎵', cost: 70, desc: '콧노래가 절로 나오는 8분음표' },
    { id: 'pin_moon', name: '초승달 헤어클립', emoji: '🌙', cost: 75, desc: '은은한 달빛의 밤하늘 헤어클립' },
    { id: 'pin_butterfly', name: '푸른 나비 핀', emoji: '🦋', cost: 80, desc: '살포시 내려앉은 푸른빛 나비' },
    { id: 'pin_snowflake', name: '눈꽃 결정 핀', emoji: '❄️', cost: 85, desc: '겨울왕국 얼음 요정의 눈꽃 핀' },
    { id: 'pin_sprout', name: '새싹 헤어핀', emoji: '🌱', cost: 55, desc: '머리 위에 쏙 돋아난 파릇파릇 새싹' },
    { id: 'pin_candy', name: '롤리팝 사탕 핀', emoji: '🍭', cost: 65, desc: '알록달록 달콤한 막대사탕 핀' },
    { id: 'pin_strawberry', name: '딸기 머리핀', emoji: '🍓', cost: 70, desc: '상큼한 과즙이 톡 터질 듯한 딸기' },
    // 마리오 테마 코스튬 5종
    { id: 'pin_mario_star', name: '마리오 무적 슈퍼스타', emoji: '⭐', cost: 160, desc: '오색 찬란한 무적의 슈퍼스타' },
    { id: 'pin_mario_fire', name: '파이어 플라워 핀', emoji: '🌼', cost: 150, desc: '불꽃을 뿜어내는 마리오 불꽃꽃' },
    { id: 'pin_mario_ice', name: '아이스 플라워 핀', emoji: '❄️', cost: 150, desc: '얼음 탄환을 날리는 아이스꽃' },
    { id: 'pin_mario_coin', name: '슈퍼 골드코인 핀', emoji: '🪙', cost: 140, desc: '띠링! 소리가 날 것 같은 황금 코인' },
    { id: 'pin_mario_block', name: '슈퍼 물음표 박스', emoji: '❓', cost: 170, desc: '보너스가 퐁퐁 솟는 물음표 블록' },
    // 동물의 숲 테마 4종
    { id: 'pin_acnl_leaf', name: '동숲 초록 나뭇잎 핀', emoji: '🍃', cost: 160, desc: '동물의 숲 상징 초록 나뭇잎 헤어핀' },
    { id: 'pin_acnl_peach', name: '특산물 복숭아 핀', emoji: '🍑', cost: 140, desc: '섬에서 수확한 달콤한 과일 핀' },
    { id: 'pin_acnl_fossil', name: '신비한 화석 머리핀', emoji: '🐚', cost: 150, desc: '땅속에서 발굴한 미감정 화석 핀' },
    { id: 'pin_acnl_apple', name: '아삭 사과 머리핀', emoji: '🍎', cost: 140, desc: '상큼한 동숲 사과나무 열매 핀' },
    // 귀여운 큐티 동물&디저트 테마 6종
    { id: 'pin_cherry_twins_cute', name: '체리 트윈 리본핀', emoji: '🍒', cost: 200, desc: '앙증맞은 체리 두 알과 초록 잎사귀가 달린 똑딱핀' },
    { id: 'pin_carrot_snack', name: '달콤 당근 똑딱핀', emoji: '🥕', cost: 200, desc: '토끼 친구들이 가장 좋아하는 주황 미니 당근 핀' },
    { id: 'pin_cheese_slice', name: '노랑 치즈 조각핀', emoji: '🧀', cost: 200, desc: '구멍이 숭숭 뚫린 고소한 에멘탈 치즈 핀' },
    { id: 'pin_daisy_spring_bloom', name: '봄빛 데이지 꽃잎핀', emoji: '🌼', cost: 200, desc: '새하얀 꽃잎에 샛노란 수술이 돋보이는 꽃핀' },
    { id: 'pin_cotton_candy_cloud', name: '솜사탕 핑크구름핀', emoji: '☁️', cost: 210, desc: '몽실몽실 달콤한 파스텔 구름 머리핀' },
    { id: 'pin_sparkle_diamond_mini', name: '미니 다이아 별빛핀', emoji: '💎', cost: 220, desc: '햇살 아래 오색 영롱하게 반짝이는 보석핀' }
  ],
  glasses: [
    // 기존 4종
    { id: 'glasses_sun', name: '힙스터 선글라스', emoji: '🕶️', cost: 90, desc: '자신감 넘치는 멋쟁이 블랙 선글라스' },
    { id: 'glasses_nerd', name: '똑똑이 뿔테안경', emoji: '👓', cost: 70, desc: '맞춤법 만점자의 지적인 뿔테안경' },
    { id: 'glasses_goggle', name: '사이버 고글', emoji: '🥽', cost: 90, desc: '미래지향적 네온 사이버 고글' },
    { id: 'glasses_monocle', name: '탐정 모노클', emoji: '🧐', cost: 100, desc: '오답을 매의 눈으로 찾는 외안경' },
    // 일반 확장 10종
    { id: 'glasses_heart', name: '하트 틴트 선글라스', emoji: '🕶️', cost: 85, desc: '로맨틱한 핑크 하트 프레임' },
    { id: 'glasses_round', name: '동글이 골드안경', emoji: '👓', cost: 75, desc: '빈티지 레트로 감성의 동그란 금테' },
    { id: 'glasses_vr', name: '메타버스 VR 고글', emoji: '🥽', cost: 120, desc: '가상세계를 탐험하는 최첨단 헤드셋' },
    { id: 'glasses_swim', name: '돌고래 물안경', emoji: '🤿', cost: 70, desc: '바닷속을 헤엄치는 시원한 물안경' },
    { id: 'glasses_reading', name: '반무테 독서안경', emoji: '👓', cost: 80, desc: '어휘 분석력이 상승하는 학구파 안경' },
    { id: 'glasses_pixel', name: '8비트 픽셀 셰이즈', emoji: '🕶️', cost: 95, desc: '레트로 게이머 감성의 힙스터 셰이즈' },
    { id: 'glasses_safety', name: '연구원 보안경', emoji: '🥽', cost: 85, desc: '실험실 수석 연구원의 안전 보호경' },
    { id: 'glasses_star', name: '스타 옐로우 선글라스', emoji: '🕶️', cost: 90, desc: '아이돌 락스타 감성의 별 선글라스' },
    { id: 'glasses_steampunk', name: '스팀펑크 황동고글', emoji: '🥽', cost: 110, desc: '톱니바퀴가 달린 클래식 황동 고글' },
    { id: 'glasses_aviator', name: '에비에이터 보잉안경', emoji: '👓', cost: 90, desc: '파일럿의 카리스마 보잉 프레임' },
    // 마리오 테마 코스튬 5종
    { id: 'glasses_mario_stache', name: '마리오 콧수염 안경', emoji: '🥸', cost: 160, desc: '풍성한 마리오 콧수염과 레드 안경테' },
    { id: 'glasses_luigi_stache', name: '루이지 콧수염 안경', emoji: '🥸', cost: 160, desc: '매력적인 루이지 콧수염과 그린 안경테' },
    { id: 'glasses_wario_shades', name: '와리오 뾰족 선글라스', emoji: '🕶️', cost: 170, desc: '욕심쟁이 와리오의 개성만점 보라 셰이즈' },
    { id: 'glasses_kamek_spectacles', name: '카멕 마법 돋보기', emoji: '👓', cost: 180, desc: '마귀 카멕의 동그란 뿔테 마법 렌즈' },
    { id: 'glasses_lakitu_goggles', name: '김수한무 구름고글', emoji: '🥽', cost: 165, desc: '구름을 타고 신호등을 든 비행 고글' },
    // 동물의 숲 테마 3종
    { id: 'glasses_acnl_round', name: '동숲 동글이 뿔테', emoji: '👓', cost: 140, desc: '마을 주민들에게 인기 만점인 클래식 뿔테' },
    { id: 'glasses_acnl_dragonfly', name: '잠자리 선글라스', emoji: '🕶️', cost: 150, desc: '잠자리 눈을 닮은 복고풍 틴트 선글라스' },
    { id: 'glasses_acnl_funny', name: '코주부 장난 안경', emoji: '🥸', cost: 150, desc: '주민들과 파티할 때 쓰는 익살스러운 안경' },
    // 귀여운 파스텔 큐티 안경 4종
    { id: 'glasses_heart_tint_rose', name: '로즈 하트 틴트안경', emoji: '💖', cost: 220, desc: '세상이 핑크빛으로 물드는 투명 하트 프레임 안경' },
    { id: 'glasses_flower_petal', name: '꽃잎 프레임 썬글라스', emoji: '🌸', cost: 210, desc: '꽃잎 모양으로 테가 둘러진 봄소풍 선글라스' },
    { id: 'glasses_sparkle_star_shades', name: '별빛 반짝 선글라스', emoji: '⭐', cost: 220, desc: '눈에 쓰면 스타가 된 듯 주목받는 별모양 셰이즈' },
    { id: 'glasses_cat_whiskers_clear', name: '야옹이 투명 귀안경', emoji: '🐱', cost: 230, desc: '안경테 위에 쫑긋 고양이 귀가 솟은 유니크 안경' }
  ],
  hat: [
    // 기존 5종
    { id: 'hat_crown', name: '황금 왕관', emoji: '👑', cost: 150, desc: '랭킹 1위 마스터를 위한 눈부신 왕관' },
    { id: 'hat_grad', name: '학사모', emoji: '🎓', cost: 100, desc: '국어 국문학을 마스터한 지혜의 학사모' },
    { id: 'hat_party', name: '파티 꼬깔모자', emoji: '🎉', cost: 80, desc: '매일매일 즐거운 축제 꼬깔모자' },
    { id: 'hat_witch', name: '마법사 고깔모자', emoji: '🧙', cost: 120, desc: '신비로운 마법의 마녀/마법사 모자' },
    { id: 'hat_helmet', name: '안전 헬멧', emoji: '⛑️', cost: 90, desc: '오답으로부터 뇌를 보호하는 방탄 헬멧' },
    // 일반 확장 10종
    { id: 'hat_chef', name: '마스터 셰프 모자', emoji: '👨‍🍳', cost: 85, desc: '달콤한 디저트를 만드는 최고급 요리사 모자' },
    { id: 'hat_detective', name: '셜록 헌팅캡', emoji: '🕵️', cost: 95, desc: '정답의 단서를 추적하는 명탐정 모자' },
    { id: 'hat_beret', name: '예술가 핑크 베레모', emoji: '🎨', cost: 80, desc: '파리지앵 감성의 감각적인 베레모' },
    { id: 'hat_cowboy', name: '서부 카우보이햇', emoji: '🤠', cost: 90, desc: '광활한 황야를 달리는 멋쟁이 가죽 모자' },
    { id: 'hat_beanie', name: '스트릿 힙스터 비니', emoji: '🧢', cost: 75, desc: '따뜻하고 캐주얼한 스트릿 패션 비니' },
    { id: 'hat_straw', name: '여름 밀짚모자', emoji: '👒', cost: 70, desc: '바람 솔솔 시원한 바캉스 밀짚모자' },
    { id: 'hat_captain', name: '마린 캡틴 모자', emoji: '⚓', cost: 95, desc: '푸른 바다를 항해하는 선장 모자' },
    { id: 'hat_viking', name: '바이킹 뿔투구', emoji: '🪖', cost: 110, desc: '용맹한 북유럽 전사의 뿔 달린 헬멧' },
    { id: 'hat_tiara', name: '반짝이 실버 티아라', emoji: '👑', cost: 130, desc: '우아하고 세련된 크리스탈 미니 왕관' },
    { id: 'hat_tophat', name: '신사 실크햇', emoji: '🎩', cost: 100, desc: '품격 넘치는 클래식 블랙 탑햇' },
    // 마리오 테마 코스튬 5종
    { id: 'hat_mario_cap', name: '슈퍼 마리오 레드캡', emoji: '🧢', cost: 200, desc: '빨간색 M 로고의 전설적인 마리오 모자' },
    { id: 'hat_luigi_cap', name: '슈퍼 루이지 그린캡', emoji: '🧢', cost: 200, desc: '초록색 L 로고의 형제 루이지 모자' },
    { id: 'hat_toad_mushroom', name: '키노피오 버섯 모자', emoji: '🍄', cost: 190, desc: '빨간 도트가 콕콕 박힌 귀여운 버섯 모자' },
    { id: 'hat_peach_crown', name: '피치공주 핑크크라운', emoji: '👑', cost: 220, desc: '버섯 왕국을 다스리는 우아한 보석 왕관' },
    { id: 'hat_bowser_horns', name: '쿠파 대마왕 가시뿔', emoji: '👹', cost: 230, desc: '불을 뿜는 대마왕의 위엄 넘치는 가시 뿔' },
    // 동물의 숲 테마 4종
    { id: 'hat_acnl_nook', name: '너굴 둥근 귀 모자', emoji: '🦝', cost: 180, desc: '너굴 상점 주인의 깜찍한 둥근 너굴 귀' },
    { id: 'hat_acnl_isabelle', name: '여울이 강아지 리본', emoji: '🎀', cost: 190, desc: '여울이 머리 위에 달린 초록 방울 리본' },
    { id: 'hat_acnl_straw_cone', name: '동숲 전통 삿갓', emoji: '👒', cost: 140, desc: '비바람을 막아주는 정겨운 짚 삿갓' },
    { id: 'hat_acnl_explorer', name: '사파리 탐험가 모자', emoji: '🤠', cost: 160, desc: '곤충과 물고기를 찾아 떠나는 탐험 모자' },
    // 귀여운 큐티 베레모&동물모자 6종
    { id: 'hat_frog_green_beret', name: '개구리 퐁당 베레모', emoji: '🐸', cost: 220, desc: '동글동글 개구리 눈이 달린 초록빛 베레모' },
    { id: 'hat_bear_earmuffs_cream', name: '크림 곰돌이 귀마개', emoji: '🐻', cost: 210, desc: '겨울철 양 귀를 따뜻하게 감싸주는 곰돌이 귀마개' },
    { id: 'hat_bunny_ears_beret', name: '토끼귀 쫑긋 베레모', emoji: '🐰', cost: 230, desc: '바람에 살랑살랑 흔들리는 긴 토끼귀가 달린 모자' },
    { id: 'hat_golden_toast', name: '노릇노릇 토스트 모자', emoji: '🍞', cost: 210, desc: '버터가 사르르 녹아내린 갓 구운 식빵 모자' },
    { id: 'hat_strawberry_cake_cap', name: '딸기 생크림 케이크 모자', emoji: '🍓', cost: 240, desc: '생크림과 왕딸기가 얹어진 파티 케이크 모자' },
    { id: 'hat_chick_nest_beanie', name: '삐약이 둥지 비니', emoji: '🐥', cost: 220, desc: '머리 꼭대기에 아기 병아리가 쏙 들어앉은 니트 비니' }
  ],
  blush: [
    // 기존 4종
    { id: 'blush_pink', name: '수줍은 볼터치', emoji: '😊', cost: 60, desc: '발그레 붉어진 귀여운 분홍 볼터치' },
    { id: 'blush_band', name: '깜찍이 반창고', emoji: '🩹', cost: 70, desc: '코나 볼에 붙이는 힙한 스티커 반창고' },
    { id: 'blush_bubble', name: '비눗방울 방울방울', emoji: '🫧', cost: 80, desc: '얼굴 주위를 맴도는 영롱한 거품' },
    { id: 'blush_lipstick', name: '뽀뽀 립마크', emoji: '💄', cost: 80, desc: '사랑을 담은 레드 립스틱 마크' },
    // 일반 확장 10종
    { id: 'blush_peach', name: '복숭아빛 코랄 블러셔', emoji: '🍑', cost: 65, desc: '자연스럽고 화사한 코랄빛 생기 볼터치' },
    { id: 'blush_cat_whiskers', name: '아기고양이 수염', emoji: '🐱', cost: 70, desc: '양 볼에 쏙 그려진 깜찍한 야옹이 수염' },
    { id: 'blush_star_freckles', name: '별빛 글리터 주근깨', emoji: '✨', cost: 75, desc: '코와 볼 위에 흩뿌려진 별빛 글리터' },
    { id: 'blush_clover_tattoo', name: '네잎 타투 스티커', emoji: '🍀', cost: 60, desc: '뺨 위에 새겨진 작은 행운 타투' },
    { id: 'blush_heart_stamp', name: '미니 하트 스탬프', emoji: '💖', cost: 70, desc: '눈 밑에 콕 찍힌 사랑의 미니 하트' },
    { id: 'blush_tears', name: '감동의 글썽 눈물', emoji: '💧', cost: 65, desc: '만점에 벅차올라 흘리는 반짝이는 눈물방울' },
    { id: 'blush_sleepy', name: '새근새근 콧방울', emoji: '💤', cost: 60, desc: '잠이 솔솔 올 때 생기는 몽환적인 콧방울' },
    { id: 'blush_sparkle_eyes', name: '초롱초롱 만화 눈빛', emoji: '🥺', cost: 80, desc: '순정만화 주인공처럼 빛나는 반짝임' },
    { id: 'blush_cherry_mark', name: '체리 페이스 페인팅', emoji: '🍒', cost: 70, desc: '오른쪽 볼에 그려진 상큼한 앵두 마크' },
    { id: 'blush_sweat', name: '당황 땀방울', emoji: '😅', cost: 55, desc: '아슬아슬 오답 위기일 때 솟아나는 땀방울' },
    // 마리오 테마 코스튬 5종
    { id: 'blush_yoshi_egg', name: '요시 알 페이스 마크', emoji: '🥚', cost: 150, desc: '녹색 점박이 요시 알 귀여운 페인팅' },
    { id: 'blush_boo_blush', name: '부끄부끄 수줍음 볼', emoji: '👻', cost: 160, desc: '마주치면 얼굴을 가리는 텔레사 수줍음' },
    { id: 'blush_super_mushroom', name: '미니 1UP 버섯 페이스', emoji: '🍄', cost: 170, desc: '목숨을 늘려주는 앙증맞은 초록 버섯' },
    { id: 'blush_fireball_spark', name: '파이어볼 불꽃 스파크', emoji: '💥', cost: 160, desc: '마리오가 던지는 지글지글 파이어 스파크' },
    { id: 'blush_coin_shine', name: '골드 반짝임 이펙트', emoji: '🪙', cost: 150, desc: '코인을 먹었을 때 팡 터지는 금빛 스파클' },
    // 동물의 숲 테마 3종
    { id: 'blush_acnl_cheeks', name: '동숲 시그니처 주황볼', emoji: '🍊', cost: 130, desc: '동숲 캐릭터 특유의 동글동글 주황빛 볼터치' },
    { id: 'blush_acnl_joy', name: '동숲 기쁨 반짝 리액션', emoji: '✨', cost: 150, desc: '정답을 맞혔을 때 번쩍이는 환호 리액션' },
    { id: 'blush_acnl_sweat', name: '동숲 충격 땀방울', emoji: '💧', cost: 130, desc: '틀렸을 때 흠칫 놀라며 솟는 큼직한 땀방울' },
    // 귀여운 생기 큐티 치크 4종
    { id: 'blush_heart_soft_cheek', name: '뽀송 하트 치크', emoji: '💖', cost: 210, desc: '양 볼에 사랑스런 연분홍 하트가 수줍게 피어나는 볼터치' },
    { id: 'blush_strawberry_glow', name: '딸기 생기 볼터치', emoji: '🍓', cost: 200, desc: '상큼한 딸기 과즙을 톡 바른 듯 자연스러운 붉은기' },
    { id: 'blush_glitter_fairy_dust', name: '요정 글리터 볼터치', emoji: '✨', cost: 220, desc: '빛을 받을 때마다 오색 스파클이 촤르르 빛나는 볼' },
    { id: 'blush_sakura_petal_mark', name: '벚꽃 잎 볼마크', emoji: '🌸', cost: 210, desc: '바람에 날려와 뺨에 살포시 얹힌 벚꽃 꽃잎 스티커' }
  ],
  neck: [
    // 일반 10종
    { id: 'neck_red_scarf', name: '따뜻한 빨간 목도리', emoji: '🧣', cost: 80, desc: '겨울바람을 막아주는 포근한 털목도리' },
    { id: 'neck_bow_tie', name: '신사 보타이 나비넥타이', emoji: '🎀', cost: 85, desc: '단정하고 기품 있는 클래식 블랙 보타이' },
    { id: 'neck_gold_chain', name: '스웨그 골드 체인', emoji: '🥇', cost: 110, desc: '힙합 비트가 들릴 듯한 묵직한 금목걸이' },
    { id: 'neck_pearl', name: '우아한 진주 목걸이', emoji: '🦪', cost: 120, desc: '은은한 광채를 내뿜는 천연 진주 비드' },
    { id: 'neck_school_tie', name: '단정한 교복 넥타이', emoji: '👔', cost: 75, desc: '스마트한 모범생 분위기의 네이비 타이' },
    { id: 'neck_bandana', name: '웨스턴 페이즐리 반다나', emoji: '🧣', cost: 70, desc: '목에 둘러매는 빈티지 서부 반다나' },
    { id: 'neck_bell_choker', name: '딸랑이 방울 초커', emoji: '🔔', cost: 85, desc: '걸을 때마다 맑은 소리가 나는 금방울 초커' },
    { id: 'neck_hawaiian_lei', name: '알로하 꽃목걸이', emoji: '🌺', cost: 90, desc: '열대 꽃잎으로 엮은 트로피컬 레이' },
    { id: 'neck_medal', name: '맞춤법 챔피언 금메달', emoji: '🏅', cost: 130, desc: '전국 맞춤법 대회 1위의 영예 메달' },
    { id: 'neck_heart_pendant', name: '루비 하트 펜던트', emoji: '💖', cost: 100, desc: '심장처럼 반짝이는 루비 보석 펜던트' },
    // 마리오 테마 코스튬 5종
    { id: 'neck_mario_overalls', name: '마리오 데님 멜빵', emoji: '👖', cost: 180, desc: '노란 단추가 돋보이는 마리오 트레이드마크 멜빵' },
    { id: 'neck_luigi_overalls', name: '루이지 블루 멜빵', emoji: '👖', cost: 180, desc: '초록 셔츠와 찰떡인 루이지 작업용 멜빵' },
    { id: 'neck_bowser_spiked_collar', name: '쿠파 대마왕 징목걸이', emoji: '⛓️', cost: 200, desc: '쿠파의 목을 장식하는 철제 스파이크 쵸커' },
    { id: 'neck_donkey_tie', name: '동키콩 시그니처 레드타이', emoji: '👔', cost: 190, desc: 'DK 노란 글씨가 새겨진 정글 동키콩 넥타이' },
    { id: 'neck_daisy_brooch', name: '데이지 꽃 브로치', emoji: '🌼', cost: 190, desc: '사라사랜드의 상징 해바라기 넥 브로치' }
  ],
  outfit: [
    // 신규 카테고리 1: 전신 의상/원피스/멜빵 16종
    { id: 'outfit_acnl_leaf', name: '동숲 알로하 나뭇잎 셔츠', emoji: '🍃', cost: 180, desc: '동물의 숲 시그니처 초록 나뭇잎 하와이안 셔츠' },
    { id: 'outfit_acnl_nook', name: '너굴 상점 청록 에이프런', emoji: '🦝', cost: 200, desc: '콩돌밤돌이와 너굴 사장이 입는 클래식 앞치마' },
    { id: 'outfit_acnl_isabelle', name: '여울이 니트 가디건', emoji: '🧶', cost: 210, desc: '안내소 수석 비서 여울이의 단정한 그린 체크 조끼' },
    { id: 'outfit_acnl_kk', name: 'K.K. 라이브 티셔츠', emoji: '🎸', cost: 190, desc: '토요일 밤 클럽 LOL 콘서트 투어 기념 티셔츠' },
    { id: 'outfit_mario_overalls', name: '슈퍼 마리오 멜빵 작업복', emoji: '👖', cost: 220, desc: '빨간 티셔츠와 파란 데님 멜빵바지의 전설적 조합' },
    { id: 'outfit_luigi_overalls', name: '루이지 그린 멜빵 작업복', emoji: '👖', cost: 220, desc: '초록 티셔츠와 멜빵바지로 완성하는 형제 코스튬' },
    { id: 'outfit_peach_dress', name: '피치공주 로열 핑크드레스', emoji: '👗', cost: 240, desc: '버섯 왕국 공주님의 우아하고 화려한 핑크 드레스' },
    { id: 'outfit_school_uniform', name: '스마트 단정 교복', emoji: '👔', cost: 120, desc: '국어 만점 모범생의 단정하고 깔끔한 교복' },
    { id: 'outfit_hoodie', name: '파스텔 오버핏 후드티', emoji: '🧥', cost: 110, desc: '포근하고 편안한 감성의 파스텔톤 캐주얼 후드' },
    { id: 'outfit_sailor', name: '마린 세일러 원피스', emoji: '👗', cost: 130, desc: '시원한 바다바람이 느껴지는 네이비 세일러복' },
    { id: 'outfit_tuxedo', name: '신사 클래식 턱시도', emoji: '🤵', cost: 160, desc: '특별한 파티와 시상식을 위한 최고급 블랙 정장' },
    { id: 'outfit_hanbok', name: '색동 고운 전통 한복', emoji: '👘', cost: 170, desc: '고운 색동저고리와 풍성한 전통 명절 한복' },
    { id: 'outfit_cheerleader', name: '치어리더 응원복', emoji: '📣', cost: 130, desc: '정답을 맞힐 때마다 힘찬 에너지를 주는 응원복' },
    { id: 'outfit_detective_coat', name: '명탐정 트렌치코트', emoji: '🕵️', cost: 150, desc: '맞춤법의 오류를 쫓는 지적인 베이지 코트' },
    { id: 'outfit_dinosaur', name: '아기공룡 점프수트', emoji: '🦖', cost: 160, desc: '꼬리가 앙증맞게 달린 귀여운 공룡 파자마' },
    { id: 'outfit_bear_overall', name: '곰돌이 코듀로이 멜빵', emoji: '🧸', cost: 140, desc: '가슴에 곰돌이 자수가 새겨진 골덴 멜빵바지' },
    // 귀여운 동물 파자마&원피스&멜빵 12종
    { id: 'outfit_strawberry_milk_pajama', name: '딸기우유 포근 잠옷', emoji: '🍓', cost: 230, desc: '달콤한 딸기우유 프린팅이 들어간 순면 수면잠옷' },
    { id: 'outfit_bunny_fleece_hoodie', name: '토끼귀 뽀글이 후드티', emoji: '🐰', cost: 240, desc: '후드에 쫑긋 토끼귀가 달린 포근한 양털 후드티' },
    { id: 'outfit_ducky_raincoat', name: '노랑 오리 우비 세트', emoji: '🦆', cost: 220, desc: '비 오는 날 물웅덩이에서 찰방찰방 노는 귀여운 오리 비옷' },
    { id: 'outfit_honeybee_dungaree', name: '꿀벌 줄무늬 점프수트', emoji: '🐝', cost: 250, desc: '노랑 검정 줄무늬에 앙증맞은 꼬마 날개가 달린 꿀벌옷' },
    { id: 'outfit_cat_paw_romper', name: '야옹이 발바닥 롬퍼스', emoji: '🐱', cost: 230, desc: '앞주머니에 분홍 젤리 발바닥 자수가 놓인 멜빵롬퍼' },
    { id: 'outfit_macaron_party_dress', name: '마카롱 프릴 파티드레스', emoji: '🧁', cost: 260, desc: '달콤한 파스텔톤 3단 프릴과 레이스가 화사한 드레스' },
    { id: 'outfit_baby_pumpkin_dungaree', name: '꼬마 호박 점프수트', emoji: '🎃', cost: 220, desc: '통통한 주황 호박 실루엣의 귀여운 멜빵 의상' },
    { id: 'outfit_bread_baker_uniform', name: '식빵 요리사 베이커복', emoji: '🍞', cost: 240, desc: '고소한 빵 냄새가 솔솔 풍기는 귀여운 제빵사 앞치마' },
    { id: 'outfit_starlight_night_pajama', name: '별빛 은하수 수면가운', emoji: '🌙', cost: 250, desc: '밤하늘 은하수가 수놓아진 부드럽고 따뜻한 수면가운' },
    { id: 'outfit_cherry_blossom_kinder', name: '벚꽃 병아리 유치원복', emoji: '🌸', cost: 210, desc: '노란 모자와 명찰이 세트인 봄나들이 유치원 원복' },
    { id: 'outfit_pink_ribbon_sailor', name: '핑크 리본 세일러복', emoji: '🎀', cost: 230, desc: '커다란 핑크 리본과 주름 스커트가 사랑스러운 교복' },
    { id: 'outfit_panda_fluffy_onesie', name: '아기팬더 대나무 수면우주복', emoji: '🐼', cost: 260, desc: '팬더 귀와 꼬리가 달린 몽실몽실 겨울 우주복' }
  ],
  shoes: [
    // 신규 카테고리 2: 신발/풋웨어 15종
    { id: 'shoes_red_sneakers', name: '빨간 캔버스 스니커즈', emoji: '👟', cost: 80, desc: '경쾌하게 뛰어다닐 수 있는 올스타 스니커즈' },
    { id: 'shoes_acnl_boots', name: '동숲 탐험가 브라운 워커', emoji: '🥾', cost: 150, desc: '나무 흔들기와 화석 발굴에 딱 맞는 튼튼한 가죽 워커' },
    { id: 'shoes_acnl_rainboots', name: '노란 삐약이 레인부츠', emoji: '👢', cost: 120, desc: '비 오는 날 물웅덩이를 찰방거리는 귀여운 장화' },
    { id: 'shoes_mario_leather', name: '마리오 브라운 가죽구두', emoji: '👞', cost: 190, desc: '벽돌을 쾅쾅 밟아도 끄떡없는 마리오의 둥근 구두' },
    { id: 'shoes_luigi_leather', name: '루이지 클래식 슈즈', emoji: '👞', cost: 190, desc: '높이 점프할 수 있는 루이지의 단단한 갈색 신발' },
    { id: 'shoes_peach_pumps', name: '피치공주 루비 펌프스', emoji: '👠', cost: 200, desc: '걸을 때마다 또각또각 맑은 소리가 나는 핑크 힐' },
    { id: 'shoes_rollerskate', name: '네온 롤러스케이트', emoji: '🛼', cost: 130, desc: '빛나는 바퀴로 씽씽 미끄러지는 레트로 롤러' },
    { id: 'shoes_straw_sandals', name: '자연 볏짚 짚신', emoji: '👡', cost: 70, desc: '가볍고 시원한 옛 선비들의 전통 짚신' },
    { id: 'shoes_bunny_slippers', name: '토끼 털실내화', emoji: '🐰', cost: 90, desc: '귀가 쫑긋 달린 보들보들 포근한 실내화' },
    { id: 'shoes_ballet_flats', name: '로맨틱 발레 플랫슈즈', emoji: '🩰', cost: 110, desc: '발레리나의 사뿐사뿐한 스텝을 닮은 슈즈' },
    { id: 'shoes_soccer_cleats', name: '스트라이커 축구화', emoji: '⚽', cost: 100, desc: '잔디밭을 질주하는 날렵한 스파이크 축구화' },
    { id: 'shoes_hiking_boots', name: '알프스 고성능 등산화', emoji: '🥾', cost: 110, desc: '험준한 산도 거뜬히 오르는 방수 트레킹화' },
    { id: 'shoes_rainbow_shoes', name: '무지개 LED 라이트 슈즈', emoji: '👟', cost: 140, desc: '발을 디딜 때마다 일곱빛깔 불빛이 켜지는 운동화' },
    { id: 'shoes_bear_slippers', name: '곰발바닥 털슬리퍼', emoji: '🐾', cost: 95, desc: '발바닥 젤리가 콕 박힌 따뜻한 겨울 슬리퍼' },
    { id: 'shoes_gold_boots', name: '황금빛 챔피언 부츠', emoji: '🥾', cost: 180, desc: '만점 랭킹 1위의 위엄을 상징하는 골드 윙 부츠' },
    // 귀여운 동물&파스텔 슬리퍼&슈즈 8종
    { id: 'shoes_bear_fluffy_moccasin', name: '아기곰 몽실 모카신', emoji: '🧸', cost: 210, desc: '포근한 양털 안감과 곰돌이 얼굴 자수 모카신' },
    { id: 'shoes_strawberry_jelly_flats', name: '딸기 젤리 플랫슈즈', emoji: '🍓', cost: 200, desc: '달콤한 딸기 향이 날 것 같은 반투명 젤리슈즈' },
    { id: 'shoes_ribbon_maryjane_pink', name: '로즈핑크 리본 메리제인', emoji: '🎀', cost: 220, desc: '발등에 앙증맞은 리본 스트랩이 달린 단화' },
    { id: 'shoes_duck_puddle_boots', name: '아기오리 물웅덩이 장화', emoji: '🌧️', cost: 210, desc: '비 오는 날 신고 달리면 삐약 소리가 날 것 같은 장화' },
    { id: 'shoes_cat_paw_jelly_socks', name: '고양이 핑크젤리 덧신', emoji: '🐱', cost: 200, desc: '바닥에 분홍 고양이 젤리가 미끄럼 방지로 콕 박힌 양말슈즈' },
    { id: 'shoes_star_glow_sneakers', name: '반짝이 별빛 운동화', emoji: '🌟', cost: 230, desc: '달릴 때마다 별가루가 퐁퐁 터지는 마법 스니커즈' },
    { id: 'shoes_cloud_fluffy_slippers', name: '구름 몽실 수면슬리퍼', emoji: '☁️', cost: 200, desc: '구름 위를 걷는 듯 푹신푹신 보드라운 수면 슬리퍼' },
    { id: 'shoes_honey_bee_booties', name: '꿀벌 줄무늬 털부츠', emoji: '🐝', cost: 220, desc: '노랑 검정 줄무늬에 털방울이 달린 따뜻한 꿀벌 부츠' }
  ],
  hand: [
    // 일반 10종
    { id: 'hand_magic_wand', name: '별빛 요술봉', emoji: '🪄', cost: 95, desc: '오답을 뿅 지워줄 듯한 신비로운 요술봉' },
    { id: 'hand_fountain_pen', name: '황금 만년필', emoji: '✒️', cost: 85, desc: '명작을 써내려가는 국어학자의 고급 만년필' },
    { id: 'hand_ice_cream', name: '소프트 바닐라 콘', emoji: '🍦', cost: 60, desc: '달콤하고 시원한 3단 소프트 아이스크림' },
    { id: 'hand_gameboy', name: '레트로 게임기', emoji: '🕹️', cost: 110, desc: '8비트 도트 게임을 즐기는 휴대용 콘솔' },
    { id: 'hand_magnifier', name: '명탐정 돋보기', emoji: '🔍', cost: 80, desc: '미세한 띄어쓰기 오류도 찾아내는 돋보기' },
    { id: 'hand_coffee', name: '아이스 아메리카노', emoji: '☕', cost: 65, desc: '집중력 충전을 위한 시원한 카페인 한 잔' },
    { id: 'hand_shield_mini', name: '수호의 미니 방패', emoji: '🛡️', cost: 120, desc: '한 손에 쏙 들어오는 든든한 가디언 방패' },
    { id: 'hand_bouquet', name: '향기로운 꽃다발', emoji: '💐', cost: 90, desc: '축하와 감사를 전하는 화사한 플라워 부케' },
    { id: 'hand_book', name: '표준국어대사전', emoji: '📖', cost: 95, desc: '모든 맞춤법 해답이 담긴 가죽 양장본 사전' },
    { id: 'hand_lightstick', name: '아이돌 응원봉', emoji: '🪄', cost: 100, desc: '무지갯빛으로 반짝이는 응원봉' },
    // 마리오 테마 코스튬 5종
    { id: 'hand_mario_wrench', name: '배관공 만능 렌치', emoji: '🔧', cost: 170, desc: '하수관 파이프를 척척 고치는 황동 렌치' },
    { id: 'hand_luigi_vacuum', name: '유령청소기 호스', emoji: '🧹', cost: 210, desc: '유령 맨션을 정화하는 폴터가스트 청소기' },
    { id: 'hand_super_hammer', name: '슈퍼 파괴 해머', emoji: '🔨', cost: 190, desc: '오답 블록을 단숨에 부수는 강력한 해머' },
    { id: 'hand_peach_parasol', name: '피치공주 하트 양산', emoji: '⛱️', cost: 200, desc: '공중에서 사뿐히 활강하는 레이스 양산' },
    { id: 'hand_koopa_shell', name: '엉금엉금 등껍질', emoji: '🐢', cost: 180, desc: '앞으로 슝 던질 수 있는 초록 등껍질' },
    // 동물의 숲 테마 5종
    { id: 'hand_acnl_net', name: '동숲 잠자리채', emoji: '🕸️', cost: 170, desc: '희귀 곤충을 휙 낚아채는 동숲 잠자리채' },
    { id: 'hand_acnl_rod', name: '동숲 은 낚싯대', emoji: '🎣', cost: 170, desc: '물고기가 톡톡 건드릴 때 낚아채는 낚싯대' },
    { id: 'hand_acnl_axe', name: '동숲 튼튼한 은도끼', emoji: '🪓', cost: 180, desc: '목재를 모으고 바위를 치는 튼튼한 도끼' },
    { id: 'hand_acnl_can', name: '코끼리 물뿌리개', emoji: '🐘', cost: 160, desc: '꽃밭에 물을 주면 반짝반짝 빛나게 하는 조리개' },
    { id: 'hand_acnl_slingshot', name: '선물 풍선 새총', emoji: '🎯', cost: 160, desc: '하늘에 떠가는 선물 풍선을 팡 터뜨리는 새총' },
    // 귀여운 디저트&장난감 6종
    { id: 'hand_strawberry_candy_pop', name: '딸기 롤리팝 사탕봉', emoji: '🍭', cost: 220, desc: '달콤한 딸기맛 대왕 롤리팝 막대사탕' },
    { id: 'hand_teddy_bear_balloon', name: '곰돌이 둥둥 풍선', emoji: '🎈', cost: 210, desc: '손에 꼭 쥐고 있으면 둥실둥실 떠오를 것 같은 풍선' },
    { id: 'hand_fairy_starlight_wand', name: '별빛 요정 마법봉', emoji: '🪄', cost: 240, desc: '휘두르면 정답 힌트가 쏟아져 나오는 마법의 별봉' },
    { id: 'hand_tapioca_bubble_tea', name: '타피오카 펄 버블티', emoji: '🧋', cost: 200, desc: '쫀득쫀득 펄이 듬뿍 들어간 시원한 밀크티' },
    { id: 'hand_rainbow_cupcake', name: '무지개 크림 컵케이크', emoji: '🧁', cost: 210, desc: '달콤한 버터크림이 소복이 쌓인 파티 컵케이크' },
    { id: 'hand_warm_milk_bottle', name: '따뜻한 꿀우유병', emoji: '🍼', cost: 200, desc: '마시면 잠이 솔솔 오고 힘이 솟는 고소한 우유병' }
  ],
  back: [
    // 일반 10종
    { id: 'back_angel_wings', name: '순백의 천사 날개', emoji: '🪽', cost: 150, desc: '등 뒤에서 은은하게 빛나는 성스러운 날개' },
    { id: 'back_devil_wings', name: '장난꾸러기 악마 날개', emoji: '🦇', cost: 140, desc: '박쥐 모양의 날렵한 흑마법 날개' },
    { id: 'back_hero_cape', name: '진홍빛 영웅 망토', emoji: '🦸', cost: 130, desc: '바람에 펄럭이는 정의의 슈퍼히어로 망토' },
    { id: 'back_backpack', name: '샛노란 피크닉 백팩', emoji: '🎒', cost: 85, desc: '필기도구와 간식이 가득 담긴 소풍 책가방' },
    { id: 'back_fairy_wings', name: '요정 에메랄드 날개', emoji: '🧚', cost: 140, desc: '반짝이는 요정 가루를 날리는 숲의 날개' },
    { id: 'back_guitar', name: '어쿠스틱 통기타', emoji: '🎸', cost: 120, desc: '등에 멘 낭만 가득한 버스킹 통기타' },
    { id: 'back_arrows', name: '로빈후드 화살통', emoji: '🏹', cost: 110, desc: '정답의 과녁을 명중시키는 백발백중 화살통' },
    { id: 'back_jetpack', name: '사이버 제트팩', emoji: '🚀', cost: 160, desc: '등 뒤에서 불꽃을 뿜으며 하늘을 나는 추진기' },
    { id: 'back_balloon_bundle', name: '알록달록 풍선 다발', emoji: '🎈', cost: 95, desc: '하늘 위로 둥실 떠오르게 해주는 헬륨풍선' },
    { id: 'back_wings_gold', name: '황금빛 불사조 날개', emoji: '🪽', cost: 200, desc: '만점자에게만 주어지는 불멸의 골드 윙' },
    // 마리오 테마 코스튬 5종
    { id: 'back_mario_cape', name: '마리오 슈퍼 망토', emoji: '🦸', cost: 210, desc: '달리면 하늘을 활공할 수 있는 노란 슈퍼 망토' },
    { id: 'back_bowser_shell', name: '쿠파 가시 등껍질', emoji: '🐢', cost: 240, desc: '무시무시한 철갑 가시가 돋친 대마왕 등딱지' },
    { id: 'back_tanooki_tail', name: '너구리 마리오 꼬리', emoji: '🦝', cost: 200, desc: '빙글빙글 돌려 낙하속도를 늦추는 너구리 꼬리' },
    { id: 'back_fludd_water', name: '선샤인 펌프 물분사기', emoji: '🔫', cost: 220, desc: '돌픽섬을 청소하던 AI 물대포 F.L.U.D.D.' },
    { id: 'back_propeller_suit', name: '비행 프로펠러 장치', emoji: '🚁', cost: 210, desc: '위로 슝 솟구쳐 오르는 비행 프로펠러 슈트' },
    // 동물의 숲 테마 2종
    { id: 'back_acnl_cage', name: '동숲 곤충채집통 바구니', emoji: '🧺', cost: 170, desc: '잡은 나비와 메뚜기를 안전하게 보관하는 대나무 통' },
    { id: 'back_acnl_backpack', name: '동숲 나뭇잎 슬링백', emoji: '🎒', cost: 180, desc: '초록 나뭇잎 모양의 앙증맞은 가죽 슬링백' }
  ],
  pet: [
    // 일반 10종
    { id: 'pet_chick', name: '삐약이 아기병아리', emoji: '🐥', cost: 90, desc: '발밑에서 종종걸음으로 따라다니는 병아리' },
    { id: 'pet_puppy', name: '꼬리치는 시바견', emoji: '🐕', cost: 110, desc: '주인만 바라보며 반기는 충성스러운 댕댕이' },
    { id: 'pet_kitten', name: '골골송 삼색 아기고양이', emoji: '🐈', cost: 110, desc: '무릎 위를 좋아하는 사랑스러운 냥이' },
    { id: 'pet_bunny', name: '쫑긋 귀 토끼', emoji: '🐇', cost: 95, desc: '당근을 오물거리며 깡충 뛰는 흰토끼' },
    { id: 'pet_hamster', name: '볼빵빵 햄스터', emoji: '🐹', cost: 85, desc: '해바라기씨를 잔뜩 볼에 저장한 미니 햄찌' },
    { id: 'pet_penguin', name: '남극 꼬마 펭귄', emoji: '🐧', cost: 100, desc: '뒤뚱뒤뚱 미끄러지는 시원한 아기 펭귄' },
    { id: 'pet_panda', name: '대나무 아기판다', emoji: '🐼', cost: 120, desc: '데굴데굴 구르며 애교 부리는 귀요미 판다' },
    { id: 'pet_duck', name: '노란 러버덕', emoji: '🦆', cost: 80, desc: '물 위를 둥둥 떠다니는 장난기 많은 오리' },
    { id: 'pet_turtle', name: '느긋한 바다거북', emoji: '🐢', cost: 90, desc: '천천히 침착하게 100점을 돕는 지혜의 거북' },
    { id: 'pet_owl', name: '지혜의 부엉이', emoji: '🦉', cost: 115, desc: '밤샘 공부를 함께해주는 똑똑한 올빼미' },
    // 마리오 테마 코스튬 5종
    { id: 'pet_yoshi_baby', name: '아기 공룡 요시', emoji: '🦖', cost: 230, desc: '사과를 날름 먹는 귀여운 녹색 아기 요시' },
    { id: 'pet_goomba', name: '순둥이 굼바', emoji: '🍄', cost: 180, desc: '언제나 씩씩하게 걸어오는 버섯 왕국의 굼바' },
    { id: 'pet_koopa_troopa', name: '초록 엉금엉금 꼬마', emoji: '🐢', cost: 190, desc: '등껍질에 숨었다 나오는 꼬마 거북 병사' },
    { id: 'pet_chain_chomp', name: '왕멍멍이', emoji: '⛓️', cost: 220, desc: '철사슬에 묶여 컹컹 짖는 무쇠 멍멍이' },
    { id: 'pet_shyguy', name: '가면 쓴 헤이호', emoji: '🎭', cost: 200, desc: '하얀 가면을 쓰고 조용히 돕는 신비한 친구' },
    // 동물의 숲 테마 3종
    { id: 'pet_acnl_timmy', name: '콩돌이&밤돌이 형제', emoji: '🦝', cost: 220, desc: '물건을 사면 꼬리를 살랑거리며 인사하는 너굴 형제' },
    { id: 'pet_acnl_isabelle', name: '미니 마스코트 여울이', emoji: '🐶', cost: 230, desc: '언제나 밝은 미소로 응원해주는 친절한 여울이' },
    { id: 'pet_acnl_kk', name: '기타맨 K.K. 슬라이더', emoji: '🎸', cost: 240, desc: '어쿠스틱 감성 멜로디를 들려주는 방랑 음악가' },
    // 사랑스러운 아기 동물 펫 4종
    { id: 'pet_quacking_baby_duck', name: '쫑쫑 아기 오리', emoji: '🐣', cost: 230, desc: '발걸음을 뗄 때마다 뒤를 졸졸 따라오는 귀여운 아기 오리' },
    { id: 'pet_mochi_white_kitty', name: '찹쌀떡 흰고양이', emoji: '🐱', cost: 240, desc: '옆에 얌전히 웅크려 골골송을 부르는 순백 고양이' },
    { id: 'pet_hopping_baby_bunny', name: '깡총 아기 토끼', emoji: '🐰', cost: 230, desc: '주변을 폴짝폴짝 뛰며 응원해주는 순둥이 토끼' },
    { id: 'pet_rainbow_flutter_butterfly', name: '무지개빛 호랑나비', emoji: '🦋', cost: 220, desc: '꽃향기를 맡고 날아와 곁을 맴도는 화사한 나비' }
  ],
  aura: [
    // 기존 4종
    { id: 'aura_wings', name: '천사의 날개 오라', emoji: '🪽', cost: 200, desc: '등 뒤에서 활짝 펼쳐지는 순백의 날개' },
    { id: 'aura_cape', name: '영웅의 슈퍼망토', emoji: '🦸', cost: 180, desc: '정의의 사도를 상징하는 펄럭이는 망토' },
    { id: 'aura_fire', name: '불꽃 투지 아우라', emoji: '🔥', cost: 220, desc: '온몸을 감싸는 활활 타오르는 열정 불꽃' },
    { id: 'aura_rainbow', name: '환상의 무지개', emoji: '🌈', cost: 190, desc: '머리 위에 떠오르는 찬란한 일곱빛깔 무지개' },
    // 일반 확장 10종
    { id: 'aura_cherry_blossom', name: '흩날리는 벚꽃비', emoji: '🌸', cost: 140, desc: '화사하게 흩날리는 봄날의 벚꽃잎' },
    { id: 'aura_sparkle_galaxy', name: '우주 은하수 오라', emoji: '🌌', cost: 180, desc: '별과 은하가 소용돌이치는 신비한 우주빛' },
    { id: 'aura_music_notes', name: '신나는 댄싱 음표', emoji: '🎶', cost: 120, desc: '경쾌한 리듬에 맞춰 춤추는 알록달록 음표' },
    { id: 'aura_golden_spark', name: '골드 스파클링 오라', emoji: '✨', cost: 160, desc: '황금빛으로 번쩍이며 피어오르는 기운' },
    { id: 'aura_lightning', name: '짜릿한 번개 볼트', emoji: '⚡', cost: 170, desc: '두뇌를 번쩍 깨우는 푸른 번개 이펙트' },
    { id: 'aura_matrix_code', name: '사이버 매트릭스 비', emoji: '💻', cost: 160, desc: '초록 바이너리 코드가 흐르는 사이버펑크' },
    { id: 'aura_flower_field', name: '만발한 꽃밭 배경', emoji: '💐', cost: 130, desc: '발아래로 활짝 피어나는 향기로운 들꽃밭' },
    { id: 'aura_winter_snow', name: '포근한 함박눈', emoji: '❄️', cost: 140, desc: '하늘에서 사뿐사뿐 내리는 새하얀 눈송이' },
    { id: 'aura_bubbles', name: '영롱한 무지개 방울', emoji: '🫧', cost: 130, desc: '빛을 받아 영롱하게 반짝이는 대형 비눗방울' },
    { id: 'aura_heart_field', name: '두근두근 하트 필드', emoji: '💖', cost: 150, desc: '사랑과 행복이 퐁퐁 솟아나는 핑크빛 장막' },
    // 마리오 테마 코스튬 5종
    { id: 'aura_star_invincible', name: '무적 스타 반짝임', emoji: '⭐', cost: 250, desc: '오색 빛으로 발광하는 무적 상태 BGM 효과' },
    { id: 'aura_coin_shower', name: '골드 코인 샤워', emoji: '🪙', cost: 240, desc: '하늘에서 금화가 쏟아져 내리는 대박 효과' },
    { id: 'aura_castle_firework', name: '스테이지 클리어 폭죽', emoji: '🎆', cost: 230, desc: '깃발을 내릴 때 피어오르는 축하 불꽃놀이' },
    { id: 'aura_warp_pipe', name: '초록 워프 파이프', emoji: '🧪', cost: 220, desc: '지하 세계로 쏙 들어가는 상징적인 토관' },
    { id: 'aura_ghost_house', name: '유령의 집 몽환 안개', emoji: '🌫️', cost: 210, desc: '테레사가 숨어있는 신비롭고 몽환적인 밤안개' },
    // 동물의 숲 테마 3종
    { id: 'aura_acnl_leaves', name: '살랑살랑 나뭇잎 비', emoji: '🍃', cost: 200, desc: '바람을 타고 빙글빙글 흩날리는 동숲 나뭇잎' },
    { id: 'aura_acnl_bells', name: '대박 99000벨 샤워', emoji: '💰', cost: 230, desc: '바위를 쳤을 때 쏟아져 나오는 풍요로운 벨 자루' },
    { id: 'aura_acnl_gyroid', name: '흔들흔들 토용 댄스', emoji: '🗿', cost: 210, desc: '비 온 다음 날 발굴되는 귀여운 토용들의 댄스' },
    // 사랑스러운 하트&자연 큐티 이펙트 4종
    { id: 'aura_heart_bubble_pop', name: '퐁퐁 하트 비눗방울', emoji: '💖', cost: 230, desc: '캐릭터 주변에 몽글몽글 피어오르는 핑크 하트 버블' },
    { id: 'aura_sakura_blossom_shower', name: '흩날리는 벚꽃 꽃비', emoji: '🌸', cost: 240, desc: '사방에서 봄바람과 함께 춤추듯 떨어지는 벚꽃잎' },
    { id: 'aura_sparkling_fairy_dust', name: '반짝 요정 금가루', emoji: '✨', cost: 250, desc: '만점자의 머리 위로 쏟아지는 영롱한 요정의 축복 가루' },
    { id: 'aura_pastel_rainbow_arch', name: '파스텔 무지개 후광', emoji: '🌈', cost: 260, desc: '등 뒤에 은은하게 떠오르는 사랑스러운 일곱빛깔 무지개' }
  ]
};

// Ensure minimum price bar of 200P across all accessories (Economy Balance v2.9.3)
Object.values(ACCESSORY_DEFINITIONS).forEach(items => {
  if (Array.isArray(items)) {
    items.forEach(item => {
      if (item && typeof item.cost === 'number') {
        if (item.cost < 200) {
          // Boost 50~190P items to 200~350P range
          item.cost = Math.max(200, Math.round(item.cost * 2.2));
        } else {
          // Scale premium/rare items proportionately
          item.cost = Math.round(item.cost * 1.4);
        }
      }
    });
  }
});

function findAccessoryById(id) {
  for (const cat of Object.keys(ACCESSORY_DEFINITIONS)) {
    const found = ACCESSORY_DEFINITIONS[cat].find(item => item.id === id);
    if (found) return { ...found, category: cat };
  }
  return null;
}

function getHatClass(hatItem) {
  if (!hatItem) return 'acc-layer acc-hat';
  let cls = 'acc-layer acc-hat';
  const id = hatItem.id;
  if (id.includes('mario') || id.includes('luigi')) {
    cls += ' mario-cap';
  } else if (id.includes('grad')) {
    cls += ' hat-grad';
  } else if (id.includes('crown')) {
    cls += ' hat-crown';
  } else if (id.includes('party')) {
    cls += ' hat-party';
  } else if (id.includes('straw') || id.includes('cone') || id.includes('explorer')) {
    cls += ' hat-straw';
  }
  return cls;
}

function renderBlushLayer(blushItem) {
  if (!blushItem) return '';
  const id = blushItem.id;
  if (id.includes('band')) {
    return `<span class="acc-layer acc-blush-bandaid" title="${blushItem.name}">🩹</span>`;
  }
  if (id.includes('bubble')) {
    return `<span class="acc-layer acc-blush-bubble" title="${blushItem.name}">🫧</span>`;
  }
  if (id.includes('lipstick')) {
    return `<span class="acc-layer acc-blush-lipstick" title="${blushItem.name}">💋</span>`;
  }

  let cheekClass = 'blush-pink';
  let cheekEmoji = '';
  if (id.includes('heart') || blushItem.name.includes('하트')) {
    cheekClass = 'blush-heart';
    cheekEmoji = '💖';
  } else if (id.includes('star') || blushItem.name.includes('별')) {
    cheekClass = 'blush-star';
    cheekEmoji = '✨';
  } else if (id.includes('cheeks') || id.includes('acnl') || id.includes('주황')) {
    cheekClass = 'blush-coral';
  } else if (id.includes('rose') || id.includes('장미')) {
    cheekClass = 'blush-rose';
  } else if (id.includes('peach') || id.includes('복숭아')) {
    cheekClass = 'blush-peach';
  }

  return `
    <div class="acc-layer acc-blush-container ${cheekClass}" title="${blushItem.name}">
      <span class="acc-blush-cheek left">${cheekEmoji}</span>
      <span class="acc-blush-cheek right">${cheekEmoji}</span>
    </div>
  `;
}

function getOutfitStyleInfo(outfitItem) {
  if (!outfitItem) {
    return {
      className: 'outfit-default',
      innerHtml: '<div class="outfit-collar"></div>'
    };
  }
  const id = outfitItem.id;
  if (id.includes('leaf')) {
    return {
      className: 'outfit-acnl-leaf',
      innerHtml: '<div class="outfit-collar"></div><span class="outfit-badge-leaf">🍃</span>'
    };
  }
  if (id.includes('mario')) {
    return {
      className: 'outfit-mario-overalls',
      innerHtml: `
        <div class="outfit-straps">
          <span class="strap left"><i class="gold-button"></i></span>
          <span class="strap right"><i class="gold-button"></i></span>
        </div>
      `
    };
  }
  if (id.includes('luigi')) {
    return {
      className: 'outfit-luigi-overalls',
      innerHtml: `
        <div class="outfit-straps">
          <span class="strap left"><i class="gold-button"></i></span>
          <span class="strap right"><i class="gold-button"></i></span>
        </div>
      `
    };
  }
  if (id.includes('nook')) {
    return {
      className: 'outfit-acnl-nook',
      innerHtml: '<div class="outfit-collar"></div><span class="outfit-badge-leaf">🍃</span>'
    };
  }
  if (id.includes('isabelle')) {
    return {
      className: 'outfit-acnl-isabelle',
      innerHtml: '<div class="outfit-collar"></div>'
    };
  }
  if (id.includes('polo')) {
    return {
      className: 'outfit-polo-blue',
      innerHtml: '<div class="outfit-collar"></div>'
    };
  }
  if (id.includes('hoodie')) {
    return {
      className: 'outfit-hoodie',
      innerHtml: '<div class="outfit-collar"></div>'
    };
  }
  if (id.includes('tuxedo')) {
    return {
      className: 'outfit-tuxedo',
      innerHtml: '<div class="outfit-collar"></div><span class="outfit-bowtie">🎀</span>'
    };
  }
  if (id.includes('hanbok')) {
    return {
      className: 'outfit-hanbok',
      innerHtml: '<div class="outfit-collar"></div>'
    };
  }
  if (id.includes('sailor')) {
    return {
      className: 'outfit-sailor',
      innerHtml: '<div class="outfit-collar"></div><span class="outfit-bowtie">🎀</span>'
    };
  }
  if (id.includes('peach') || id.includes('dress')) {
    return {
      className: 'outfit-peach-dress',
      innerHtml: '<div class="outfit-collar"></div>'
    };
  }
  if (id.includes('cheer')) {
    return {
      className: 'outfit-cheerleader',
      innerHtml: '<div class="outfit-collar"></div>'
    };
  }
  if (id.includes('detective')) {
    return {
      className: 'outfit-detective',
      innerHtml: '<div class="outfit-collar"></div>'
    };
  }
  if (id.includes('school')) {
    return {
      className: 'outfit-school',
      innerHtml: '<div class="outfit-collar"></div>'
    };
  }
  return {
    className: 'outfit-default',
    innerHtml: `<div class="outfit-collar"></div><span class="outfit-badge-leaf">${outfitItem.emoji}</span>`
  };
}

function getShoesClass(shoesItem) {
  if (!shoesItem) return 'shoes-default';
  const id = shoesItem.id;
  if (id.includes('sneaker') || id.includes('red_sneakers')) return 'shoes-sneakers';
  if (id.includes('boot') || id.includes('acnl_boots')) return 'shoes-boots';
  if (id.includes('rainboot')) return 'shoes-rainboots';
  if (id.includes('mario') || id.includes('luigi')) return 'shoes-mario-leather';
  if (id.includes('roller')) return 'shoes-rollerskate';
  if (id.includes('straw') || id.includes('jipsin')) return 'shoes-jipsin';
  if (id.includes('peach') || id.includes('pump')) return 'shoes-pumps';
  return 'shoes-default';
}

function renderChibiSvgBody(outfitInfo, outfitItem, uid = 'av') {
  // SVG Organic 2.5D Chibi Body Template
  // Smooth pear silhouette: rounded soft shoulders -> chubby tummy -> rounded hips
  const bodyPath = "M 34,4 C 24,4 16,14 16,28 C 16,42 20,48 16,66 C 12,82 24,98 50,98 C 76,98 88,82 84,66 C 80,48 84,42 84,28 C 84,14 76,4 66,4 Z";
  const id = outfitItem ? outfitItem.id : '';
  const isMario = id.includes('mario');
  const isLuigi = id.includes('luigi');
  const isSailor = id.includes('sailor');
  const isSchool = id.includes('school');

  return `
    <svg class="chibi-body-svg" viewBox="0 0 100 102" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <!-- Chibi Body Skin Gradient -->
        <linearGradient id="chibi-skin-${uid}" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#ffedd5"/>
          <stop offset="70%" stop-color="#fed7aa"/>
          <stop offset="100%" stop-color="#fdba74"/>
        </linearGradient>
        <!-- 3D Chubby Belly Soft Radial Glow -->
        <radialGradient id="chibi-belly-${uid}" cx="50%" cy="62%" r="40%">
          <stop offset="0%" stop-color="rgba(255,255,255,0.42)"/>
          <stop offset="55%" stop-color="rgba(255,255,255,0.08)"/>
          <stop offset="100%" stop-color="rgba(0,0,0,0.08)"/>
        </radialGradient>
        <!-- Organic Chibi Torso ClipPath -->
        <clipPath id="chibi-torso-clip-${uid}">
          <path d="${bodyPath}"/>
        </clipPath>
      </defs>

      <!-- 1. Organic Base Skin Layer -->
      <path class="chibi-svg-skin" d="${bodyPath}" fill="url(#chibi-skin-${uid})"/>

      <!-- 2. Organic Clothing Layer clipped to Chibi Silhouette -->
      <g clip-path="url(#chibi-torso-clip-${uid})" class="chibi-svg-clothes-layer">
        <rect class="chibi-svg-clothes-base" x="0" y="0" width="100" height="102"/>
        ${(isMario || isLuigi) ? `<rect class="chibi-overalls-pants" x="0" y="44" width="100" height="58" fill="#1d4ed8"/>` : ''}
        ${isSailor ? `<rect class="chibi-sailor-skirt" x="0" y="48" width="100" height="54" fill="#1e3a8a"/>` : ''}
        ${isSchool ? `<rect class="chibi-school-pants" x="0" y="46" width="100" height="56" fill="#1e293b"/>` : ''}
        <!-- Soft Chubby Tummy Highlight for true 3D organic feel -->
        <ellipse class="chibi-svg-belly-highlight" cx="50" cy="65" rx="27" ry="19" fill="url(#chibi-belly-${uid})"/>
      </g>

      <!-- 3. Organic Torso Soft Contour -->
      <path class="chibi-svg-outline" d="${bodyPath}" fill="none" stroke="rgba(0,0,0,0.14)" stroke-width="2.5"/>
    </svg>
  `;
}

function renderCompositeAvatar(baseAvatar = '🌸', accessories = {}, size = 48, clickable = false, mode = 'compact') {
  const acc = accessories || {};
  const auraItem = acc.aura ? findAccessoryById(acc.aura) : null;
  const backItem = acc.back ? findAccessoryById(acc.back) : null;
  const neckItem = acc.neck ? findAccessoryById(acc.neck) : null;
  const blushItem = acc.blush ? findAccessoryById(acc.blush) : null;
  const glassesItem = acc.glasses ? findAccessoryById(acc.glasses) : null;
  const pinItem = acc.pin ? findAccessoryById(acc.pin) : null;
  const hatItem = acc.hat ? findAccessoryById(acc.hat) : null;
  const handItem = acc.hand ? findAccessoryById(acc.hand) : null;
  const petItem = acc.pet ? findAccessoryById(acc.pet) : null;
  const outfitItem = acc.outfit ? findAccessoryById(acc.outfit) : null;
  const shoesItem = acc.shoes ? findAccessoryById(acc.shoes) : null;

  const glassesMode = acc.glassesMode || 'eyes';
  const isMarioStache = glassesItem && (glassesItem.id.includes('stache') || glassesItem.id.includes('mario'));
  const hatClass = getHatClass(hatItem);

  let glassesClass = 'acc-layer acc-glasses';
  if (isMarioStache) {
    glassesClass += ' mario-stache';
  } else if (glassesMode === 'head') {
    glassesClass += ' wear-head';
  } else {
    glassesClass += ' wear-eyes';
  }

  if (mode === 'fullbody') {
    const fullHeight = Math.round(size * 1.38);
    const headFontSize = Math.round(size * 0.52);
    const outfitInfo = getOutfitStyleInfo(outfitItem);
    const shoesCls = getShoesClass(shoesItem);
    const avatarUid = 'cb_' + Math.floor(Math.random() * 10000000).toString(36);

    return `
      <div class="composite-avatar fullbody ${clickable ? 'clickable' : ''}" style="width: ${size}px; height: ${fullHeight}px; font-size: ${headFontSize}px;">
        ${auraItem ? `<span class="acc-layer acc-aura">${auraItem.emoji}</span>` : ''}
        ${backItem ? `<span class="acc-layer acc-back">${backItem.emoji}</span>` : ''}
        <div class="avatar-soft-shadow"></div>
        <div class="fullbody-frame">
          <!-- Head Box -->
          <div class="fullbody-head-box">
            <span class="acc-base-face">${baseAvatar || '🌸'}</span>
            ${hatItem ? `<span class="${hatClass}">${hatItem.emoji}</span>` : ''}
            ${glassesItem ? `<span class="${glassesClass}">${glassesItem.emoji}</span>` : ''}
            ${pinItem ? `<span class="acc-layer acc-pin">${pinItem.emoji}</span>` : ''}
            ${renderBlushLayer(blushItem)}
            ${neckItem ? `<span class="acc-layer acc-neck">${neckItem.emoji}</span>` : ''}
          </div>

          <!-- Torso Box (Organic SVG Chibi Body & Clothes Silhouette) -->
          <div class="fullbody-torso-box">
            <div class="torso-inner-chibi ${outfitInfo.className}" title="${outfitItem ? outfitItem.name : '기본 복장'}">
              ${renderChibiSvgBody(outfitInfo, outfitItem, avatarUid)}
              <div class="torso-overlay-content">
                ${outfitInfo.innerHtml}
              </div>
            </div>
            <div class="fullbody-arm left">
              <div class="arm-sleeve"></div>
              <div class="arm-hand"></div>
            </div>
            <div class="fullbody-arm right">
              <div class="arm-sleeve"></div>
              <div class="arm-hand"></div>
            </div>
            ${handItem ? `<span class="acc-layer acc-hand" title="${handItem.name}">${handItem.emoji}</span>` : ''}
          </div>

          <!-- Legs & Shoes Box (3D Chibi Shoes) -->
          <div class="fullbody-legs-box ${shoesCls}">
            <div class="chibi-foot left" title="${shoesItem ? shoesItem.name : '기본 신발'}">
              <div class="chibi-leg-pillar"></div>
              <div class="chibi-shoe-body">
                <div class="shoe-upper"></div>
                <div class="shoe-sole"></div>
              </div>
            </div>
            <div class="chibi-foot right" title="${shoesItem ? shoesItem.name : '기본 신발'}">
              <div class="chibi-leg-pillar"></div>
              <div class="chibi-shoe-body">
                <div class="shoe-upper"></div>
                <div class="shoe-sole"></div>
              </div>
            </div>
          </div>
        </div>
        ${petItem ? `<span class="acc-layer acc-pet">${petItem.emoji}</span>` : ''}
      </div>
    `;
  }

  // Compact Badge Mode
  return `
    <div class="composite-avatar ${clickable ? 'clickable' : ''}" style="width: ${size}px; height: ${size}px; font-size: ${Math.round(size * 0.68)}px;">
      ${auraItem ? `<span class="acc-layer acc-aura">${auraItem.emoji}</span>` : ''}
      ${backItem ? `<span class="acc-layer acc-back">${backItem.emoji}</span>` : ''}
      <span class="acc-base-face">${baseAvatar || '🌸'}</span>
      ${neckItem ? `<span class="acc-layer acc-neck">${neckItem.emoji}</span>` : ''}
      ${renderBlushLayer(blushItem)}
      ${glassesItem ? `<span class="${glassesClass}">${glassesItem.emoji}</span>` : ''}
      ${pinItem ? `<span class="acc-layer acc-pin">${pinItem.emoji}</span>` : ''}
      ${hatItem ? `<span class="${hatClass}">${hatItem.emoji}</span>` : ''}
      ${handItem ? `<span class="acc-layer acc-hand">${handItem.emoji}</span>` : ''}
      ${petItem ? `<span class="acc-layer acc-pet">${petItem.emoji}</span>` : ''}
      ${outfitItem ? `<span class="acc-layer acc-compact-outfit" title="${outfitItem.name}">${outfitItem.emoji}</span>` : ''}
    </div>
  `;
}

// ============================================================
// 4. User & Storage Manager & Date Utilities
// ============================================================
const STORAGE_KEY = 'haru_matchum_data_v1';

function getKSTDateString(dateObj = new Date()) {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    return formatter.format(dateObj);
  } catch (e) {
    const now = dateObj || new Date();
    const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
    const kst = new Date(utc + (9 * 60 * 60000));
    return kst.toISOString().split('T')[0];
  }
}

class DataManager {
  static defaultData() {
    const today = getKSTDateString();
    return {
      currentUser: {
        id: 'user_' + Date.now(),
        name: '맞춤요정',
        avatar: '🌸',
        grade: '중학교 2학년',
        streak: 1,
        totalPoints: 120,
        totalSolved: 10,
        totalCorrect: 9,
        lastActiveDate: today,
        completedDates: [today],
        solvedQuestionMap: { spelling: [], idiom: [], hanja: [], english: [] },
        avatarAccessories: { pin: null, glasses: null, hat: null, blush: null, neck: null, outfit: null, shoes: null, hand: null, back: null, pet: null, aura: null, glassesMode: 'eyes' },
        inventoryAccessories: []
      },
      apiKey: 'C0E0448602CD3B859FDDD29BBD84289C',
      soundEnabled: true,
      wrongQuestions: [],
      badges: ['starter'],
      allUsers: [] // Real users loaded from server leaderboard
    };
  }

  static load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const init = this.defaultData();
        init.allUsers = [{ ...init.currentUser, isMe: true }];
        this.save(init);
        return init;
      }
      const parsed = JSON.parse(raw);
      if (!parsed.apiKey) {
        parsed.apiKey = 'C0E0448602CD3B859FDDD29BBD84289C';
      }
      if (parsed.currentUser && (!parsed.currentUser.solvedQuestionMap || typeof parsed.currentUser.solvedQuestionMap !== 'object')) {
        parsed.currentUser.solvedQuestionMap = { spelling: [], idiom: [], hanja: [], english: [] };
      }
      // Purge any legacy dummy peer users (peer_1 ~ peer_7)
      if (Array.isArray(parsed.allUsers)) {
        parsed.allUsers = parsed.allUsers.filter(u => u && u.id && !u.id.startsWith('peer_'));
      }
      if (!parsed.allUsers || parsed.allUsers.length === 0) {
        parsed.allUsers = [{ ...parsed.currentUser, isMe: true }];
      }
      return parsed;
    } catch (e) {
      return this.defaultData();
    }
  }

  static save(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      console.error('Storage save error', e);
    }
  }
}

// ============================================================
// 4. Badges Definition
// ============================================================
const BADGE_DEFINITIONS = [
  { id: 'starter', name: '첫 발걸음', icon: '🌱', desc: '하루맞춤에 첫 방문하여 맞춤법 여행을 시작했어요!' },
  { id: 'streak_3', name: '3일 연속 열공', icon: '🔥', desc: '3일 연속으로 오늘의 맞춤법 퀴즈에 출석했어요.' },
  { id: 'streak_7', name: '일주일 완주왕', icon: '👑', desc: '7일 연속 출석하여 다이어리를 꽉 채웠어요!' },
  { id: 'perfect_100', name: '퍼펙트 만점러', icon: '💯', desc: '데일리 퀴즈에서 5문제 모두 오답 없이 만점 달성!' },
  { id: 'combo_master', name: '콤보 마스터', icon: '⚡', desc: '퀴즈 중 5연속 콤보를 성공했어요.' },
  { id: 'dict_explorer', name: '사전 탐험가', icon: '📖', desc: '표준국어대사전 상세 뜻을 3회 이상 찾아보았어요.' }
];

// Fallback Gift Catalog (v3.4.3: Guarantee Instant Display across all 5 Categories)
const FALLBACK_GIFT_CATALOG = {
  // 1. 인게임 필수 퀴즈 아이템 선물 (7종)
  gift_heart: { id: "gift_heart", name: "하트수호", icon: "💖", price: 100, itemKey: "heart", itemQty: 1, type: "item", category: "game", desc: "오답 시 소중한 하트를 지켜주는 수호석" },
  gift_eraser5050: { id: "gift_eraser5050", name: "50:50 요술봉", icon: "🪄", price: 150, itemKey: "eraser5050", itemQty: 1, type: "item", category: "game", desc: "오답 보기 2개를 뿅! 지워주는 요술봉" },
  gift_booster2x: { id: "gift_booster2x", name: "2배 로켓", icon: "🚀", price: 200, itemKey: "booster2x", itemQty: 1, type: "item", category: "game", desc: "이번 라운드 획득 포인트를 2배로 쑥쑥!" },
  gift_shield: { id: "gift_shield", name: "황금 방패", icon: "🛡️", price: 300, itemKey: "shield", itemQty: 1, type: "shield", category: "game", desc: "틀려도 연속 만점 스트릭을 안전하게 보호" },
  gift_clover: { id: "gift_clover", name: "클로버 패스", icon: "🍀", price: 250, itemKey: "clover", itemQty: 1, type: "item", category: "game", desc: "어려운 문제를 즉시 통과시켜 주는 패스권" },
  gift_timemachine: { id: "gift_timemachine", name: "타임머신 시계", icon: "⏳", price: 180, itemKey: "timemachine", itemQty: 1, type: "item", category: "game", desc: "고민할 시간을 넉넉하게 연장해주는 시계" },
  gift_magnet: { id: "gift_magnet", name: "정답 자석", icon: "🧲", price: 120, itemKey: "magnet", itemQty: 1, type: "item", category: "game", desc: "정답 보기를 자석처럼 강력하게 끌어당김" },
  
  // 2. 한국 주요 브랜드 패러디 선물: [☕ 카페 & 디저트]
  gift_twosome_cake: { id: "gift_twosome_cake", name: "투쌈플레이스 스초생", icon: "🍰", price: 90, bonusPoints: 45, type: "social", category: "cafe", desc: "초코볼이 톡톡 터지는 투쌈의 시그니처 케이크" },
  gift_starbox_americano: { id: "gift_starbox_americano", name: "스타밥스 별다방 아이스 아메리카노", icon: "☕", price: 50, bonusPoints: 25, type: "social", category: "cafe", desc: "출근·등교길 필수! 시원한 벤티 사이즈 아아" },
  gift_starbox_latte: { id: "gift_starbox_latte", name: "스타밥스 달콤 돌체라떼", icon: "🥛", price: 65, bonusPoints: 32, type: "social", category: "cafe", desc: "달콤하고 부드러운 전설의 돌체라떼" },
  gift_baskin_half: { id: "gift_baskin_half", name: "배씨네라빈스 하프갤런 6가지맛", icon: "🍨", price: 120, bonusPoints: 60, type: "social", category: "cafe", desc: "민초단도 인정하는 6가지맛 골라담기 대용량 아이스크림" },
  gift_paris_croissant: { id: "gift_paris_croissant", name: "파리바게뜨 촉촉 버터크루아상", icon: "🥐", price: 45, bonusPoints: 22, type: "social", category: "cafe", desc: "프랑스 파리의 풍미가 가득 바삭촉촉 크루아상" },
  gift_mega_coffee: { id: "gift_mega_coffee", name: "메가커퓌 1리터 퐁크러쉬", icon: "🥤", price: 40, bonusPoints: 20, type: "social", category: "cafe", desc: "죠리퐁이 가득 올라간 압도적 가성비 대용량 음료" },
  gift_gongcha_bubble: { id: "gift_gongcha_bubble", name: "공차기 타피오카 펄 밀크티", icon: "🧋", price: 55, bonusPoints: 27, type: "social", category: "cafe", desc: "당도 50% 얼음 보통! 쫀득쫀득 펄 추가 밀크티" },
  gift_sulbing_bingsu: { id: "gift_sulbing_bingsu", name: "설빙수 인절미 콩고물 눈꽃빙수", icon: "🍧", price: 85, bonusPoints: 42, type: "social", category: "cafe", desc: "고소한 콩가루와 쫄깃한 인절미가 듬뿍 올라간 눈꽃빙수" },

  // 3. 한국 주요 브랜드 패러디 선물: [🍗 치킨 & 버거 & 피자]
  gift_kyochon_combo: { id: "gift_kyochon_combo", name: "고촌치킨 단짠 허니콤보", icon: "🍗", price: 150, bonusPoints: 75, type: "social", category: "food", desc: "바삭한 튀김옷에 달콤 짭조름한 꿀간장 치킨" },
  gift_bbq_golden: { id: "gift_bbq_golden", name: "비비큐 황금올리브 닭다리", icon: "🍗", price: 160, bonusPoints: 80, type: "social", category: "food", desc: "황금 올리브유로 바삭하게 튀겨낸 육즙 가득 치킨" },
  gift_bhc_purinkle: { id: "gift_bhc_purinkle", name: "비에이치씨 뿌링클 치즈볼 세트", icon: "🧀", price: 140, bonusPoints: 70, type: "social", category: "food", desc: "마법의 치즈 가루 듬뿍 뿌린 치킨과 쫀득 치즈볼" },
  gift_moms_psy: { id: "gift_moms_psy", name: "맘스손길 싸이버거 단품", icon: "🍔", price: 60, bonusPoints: 30, type: "social", category: "food", desc: "두툼한 통다리살 패티가 꽉 찬 가성비 최강 버거" },
  gift_mc_bigmac: { id: "gift_mc_bigmac", name: "맥날드 빅맥 세트", icon: "🍟", price: 75, bonusPoints: 37, type: "social", category: "food", desc: "참깨빵 위에 순쇠고기 패티 두 장 특별한 소스" },
  gift_domino_pizza: { id: "gift_domino_pizza", name: "도미노피자 포테이토 마요 치즈피자", icon: "🍕", price: 180, bonusPoints: 90, type: "social", category: "food", desc: "담백한 감자와 마요네즈가 어우러진 국민 피자" },

  // 4. 한국 주요 브랜드 패러디 선물: [🎁 편의점 & 뷰티 & 쇼핑]
  gift_baemin_voucher: { id: "gift_baemin_voucher", name: "배달의민지 2만원 상품권", icon: "🛵", price: 200, bonusPoints: 100, type: "social", category: "store", desc: "오늘 밤 야식은 내가 쏜다! 배달의민지 상품권" },
  gift_oliveyoung_card: { id: "gift_oliveyoung_card", name: "올리브형 꿀피부 뷰티 상품권", icon: "💄", price: 150, bonusPoints: 75, type: "social", category: "store", desc: "올영세일 필수템 쟁여두는 꿀피부 전용 상품권" },
  gift_cu_voucher: { id: "gift_cu_voucher", name: "씨유어게인 편의점 1만원권", icon: "🏪", price: 100, bonusPoints: 50, type: "social", category: "store", desc: "삼각김밥부터 컵라면까지 편의점 털기 전용권" },
  gift_gs25_voucher: { id: "gift_gs25_voucher", name: "지에스이십오 혜자도시락 교환권", icon: "🍱", price: 70, bonusPoints: 35, type: "social", category: "store", desc: "혜자로운 구성의 인기 편의점 든든한 도시락 교환권" },
  gift_shinsegae_card: { id: "gift_shinsegae_card", name: "신세계로 백화점 5만원 상품권", icon: "🏬", price: 350, bonusPoints: 175, type: "social", category: "store", desc: "명품 쇼핑의 품격! 신세계로 백화점 플렉스 상품권" },
  gift_gold_bar: { id: "gift_gold_bar", name: "순금 하루 골드바 1돈", icon: "🪙", price: 500, bonusPoints: 250, type: "social", category: "store", desc: "진정한 맞춤법 최고수에게 바치는 99.9% 순금 골드바" },

  // 5. 클래식 감성 선물 (5종)
  gift_cake: { id: "gift_cake", name: "딸기 생크림 케이크", icon: "🍰", price: 80, bonusPoints: 40, type: "social", category: "classic", desc: "달콤하고 부드러운 딸기 축하 케이크" },
  gift_bouquet: { id: "gift_bouquet", name: "향기로운 튤립 꽃다발", icon: "💐", price: 100, bonusPoints: 50, type: "social", category: "classic", desc: "응원과 감사의 마음을 담은 화사한 꽃다발" },
  gift_chocolate: { id: "gift_chocolate", name: "응원 수제 초콜릿 세트", icon: "🍫", price: 40, bonusPoints: 20, type: "social", category: "classic", desc: "두뇌 회전 팡팡! 당충전 특급 수제 초콜릿" },
  gift_diamond: { id: "gift_diamond", name: "영롱한 핑크 다이아몬드", icon: "💎", price: 300, bonusPoints: 150, type: "social", category: "classic", desc: "변치 않는 반짝이는 우정의 상징 보석" },
  gift_clover_lucky: { id: "gift_clover_lucky", name: "행운의 황금 네잎클로버", icon: "✨", price: 150, bonusPoints: 75, type: "social", category: "classic", desc: "오늘 시험과 일상에 대박 행운이 깃들길!" }
};
if (typeof window !== 'undefined') window.FALLBACK_GIFT_CATALOG = FALLBACK_GIFT_CATALOG;

// ============================================================
// 5. Main Application Controller
// ============================================================
class HaruMatchumApp {
  constructor() {
    this.data = DataManager.load();
    sfx.enabled = this.data.soundEnabled !== false;
    if (typeof window !== 'undefined') {
      window.haruApp = this;
      window.selectGiftCategory = (cat) => this.selectGiftCategory(cat);
    }

    this.confetti = new ConfettiManager('confettiCanvas');
    this.quizSubject = 'spelling'; // 'spelling' | 'hanja' | 'english'
    this.currentMode = 'daily'; // 'daily' | 'level_daily' | 'practice' | 'review'
    this.selectedLevel = null;
    this.luckyBoxDroppedThisRound = false;
    this.currentRound = 1;
    this.roundCorrectCount = 0;
    this.activeQuestions = [];
    this.currentIndex = 0;
    this.currentScore = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.selectedOption = null;

    // Gamification & Item Mechanics State (Shield Max 2)
    this.shields = Math.min(2, Math.max(0, parseInt(localStorage.getItem('haru_game_shields') || '0', 10)));
    this.perfectRoundStreak = 0;
    this.isReviveQuiz = false;
    this.pointMultiplier = 1;
    this.activeItemHeart = false;
    this.activeItemMagnet = false;
    this.items = {
      eraser5050: parseInt(localStorage.getItem('haru_item_5050') || '2', 10),
      heart: parseInt(localStorage.getItem('haru_item_heart') || '1', 10),
      booster2x: parseInt(localStorage.getItem('haru_item_booster') || '1', 10),
      hint: parseInt(localStorage.getItem('haru_item_hint') || '2', 10),
      clover: parseInt(localStorage.getItem('haru_item_clover') || '1', 10),
      timemachine: parseInt(localStorage.getItem('haru_item_timemachine') || '1', 10),
      magnet: parseInt(localStorage.getItem('haru_item_magnet') || '1', 10)
    };

    this.cloudToken = localStorage.getItem('haru_cloud_token') || '';
    this.authMode = 'login'; // 'login' | 'register'
    this.lastLoadedDate = getKSTDateString();
    this.currentViewName = 'home';
    this._isStartingNextRound = false;
    this.activeItem5050Indices = [];
    this.isHintOpen = false;

    // 1:1 Real-time Messaging & EmojiHub State (v2.9.8)
    this.messagePollingTimer = null;
    this.messageTargetUser = null;
    this.currentEmojiCategory = 'smileys';
    this.emojiHubCache = {};
    this.shownMessageIds = new Set();
    this.cachedInboxMessages = [];

    // App Version & Auto-update State (Mobile auto-refresh on stale version)
    const metaVer = (typeof document !== 'undefined' && document.querySelector)
      ? document.querySelector('meta[name="app-version"]')?.getAttribute?.('content')
      : null;
    this.APP_VERSION = metaVer || '3.8.0';
    this._loadingScripts = {};
    this.isCheckingVersion = false;
    this.lastVersionCheckTime = 0;
    this.swRegistration = null;
    this.isPushSubscribed = false;

    // ⚔️ v3.6.0 Real-time Quiz Battle Arena State
    this.currentBattleRoom = null;
    this.battlePollingTimer = null;
    this.battleTimerInterval = null;
    this.battleQuestionStartTime = 0;
    this.battleCurrentQIndex = 0;
    this.battleSelectedTarget = null;
    this.battleTimerRemaining = 15;
    this.battleItemToUse = null;
    this.battleIsSubmitting = false;

    // 🤖 v3.8.0 AI Daily 10-Question State (Muse 5 + Pickle 5)
    this.aiDailyState = {
      selectedDate: '',
      resolvedDate: '',
      assistant: 'all',
      availableDates: [],
      assistantsSummary: { muse: 0, pickle: 0 },
      totalAccumulatedAi: 0,
      scheduledTimeKst: '03:20',
      questions: [],
      loaded: false
    };

    // Defensive initialization error boundaries
    try { this.initDOM(); } catch (e) { console.error('[HaruApp] initDOM failed:', e); }
    try { this.bindEvents(); } catch (e) { console.error('[HaruApp] bindEvents failed:', e); }
    try { this.renderUserProfile(); } catch (e) { console.error('[HaruApp] renderUserProfile failed:', e); }
    try { this.renderCalendarWeek(); } catch (e) { console.error('[HaruApp] renderCalendarWeek failed:', e); }
    try { this.renderLeaderboard('daily'); } catch (e) { console.error('[HaruApp] renderLeaderboard failed:', e); }
    try { this.renderBadges(); } catch (e) { console.error('[HaruApp] renderBadges failed:', e); }
    try { this.checkCloudAuth(); } catch (e) { console.error('[HaruApp] checkCloudAuth failed:', e); }

    // Anti-Cheat: On fresh app launch/reopen, clear stale mid-quiz session or restore resume banner (v3.4.0)
    this.updateResumeQuizBanner();

    // Initialize Service Worker & Web Push (v3.2.0)
    if (typeof window !== 'undefined') {
      setTimeout(() => this.initServiceWorkerAndPush(), 300);
      setTimeout(() => this.loadAiDailyMeta(), 120);
    }

    // Auto-check What's New Popup (v2.7 update announcement)
    if (typeof window !== 'undefined') {
      setTimeout(() => this.checkWhatsNewPopup(), 600);
    }

    // Auto-check version on app launch (with slight delay for network stabilization)
    if (typeof window !== 'undefined') {
      setTimeout(() => this.checkAppVersionUpdate(), 1200);
      setTimeout(() => this.handleUrlNavigation(), 200);
      window.addEventListener('popstate', () => this.handleUrlNavigation());
    }
  }

  get currentUser() {
    if (!this.data || !this.data.currentUser) return null;
    const u = this.data.currentUser;
    const authUname = (typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '';
    if (!u.username) u.username = authUname || u.name || '맞춤요정';
    if (!u.nickname) u.nickname = u.name || authUname || '맞춤요정';
    return u;
  }

  get token() {
    if (!this.cloudToken && typeof localStorage !== 'undefined') {
      this.cloudToken = localStorage.getItem('haru_cloud_token') || '';
    }
    return this.cloudToken || '';
  }

  initDOM() {
    // Views
    this.viewHome = document.getElementById('viewHome');
    this.viewQuiz = document.getElementById('viewQuiz');
    this.viewResult = document.getElementById('viewResult');
    this.viewLeaderboard = document.getElementById('viewLeaderboard');
    this.viewBadges = document.getElementById('viewBadges');
    this.viewBattle = document.getElementById('viewBattle');

    // Modals
    this.modalBattleLobby = document.getElementById('modalBattleLobby');
    this.modalBattleCreate = document.getElementById('modalBattleCreate');
    this.modalBattleTarget = document.getElementById('modalBattleTarget');
    this.modalBattleResult = document.getElementById('modalBattleResult');
    this.modalProfile = document.getElementById('modalProfile');
    this.modalApi = document.getElementById('modalApi');
    this.modalDictSearch = document.getElementById('modalDictSearch');
    this.modalAuth = document.getElementById('modalAuth');
    this.modalAdminLogs = document.getElementById('modalAdminLogs');
    this.modalGameGuide = document.getElementById('modalGameGuide');
    this.modalShop = document.getElementById('modalShop');
    this.modalAvatarZoom = document.getElementById('modalAvatarZoom');
    this.modalWhatsNew = document.getElementById('modalWhatsNew');
    this.modalSendMessage = document.getElementById('modalSendMessage');
    this.modalIncomingMessage = document.getElementById('modalIncomingMessage');
    this.modalInbox = document.getElementById('modalInbox');
    this.modalPhotoLightbox = document.getElementById('modalPhotoLightbox');
    this.modalPwaGuide = document.getElementById('modalPwaGuide');
    this.btnPwaInstall = document.getElementById('btnPwaInstall');
    this.btnTogglePush = document.getElementById('btnTogglePush');
    this.btnTestPush = document.getElementById('btnTestPush');
    this.pushStatusBadge = document.getElementById('pushStatusBadge');
    this.btnOpenPwaGuideFromInbox = document.getElementById('btnOpenPwaGuideFromInbox');
    this.btnClosePwaGuide = document.getElementById('btnClosePwaGuide');
    this.btnPwaGuideDone = document.getElementById('btnPwaGuideDone');
    this.btnPwaDirectInstall = document.getElementById('btnPwaDirectInstall');
    this.pwaDirectInstallBox = document.getElementById('pwaDirectInstallBox');
    this.emojiPickerContainer = document.getElementById('emojiPickerContainer');
    this.btnToggleEmojiPicker = document.getElementById('btnToggleEmojiPicker');
    this.btnToggleEmojiText = document.getElementById('btnToggleEmojiText');
    this.btnCloseEmojiPicker = document.getElementById('btnCloseEmojiPicker');
    this.messageModalScrollBody = document.getElementById('messageModalScrollBody');
    this.isEmojiPickerOpen = false;
    this.attachedPhotoData = null;
    this.selectedMessageRecipients = [];
    this.currentAccCategory = 'pin';

    // Mascot
    this.mascotBubble = document.getElementById('mascotSpeech');
    this.mascotAvatar = document.getElementById('mascotAvatar');

    // Leaderboard state
    this.rankSubject = 'spelling';
    this.rankType = 'round';

    // Inventory Modal & Version Badge (v3.5.3)
    this.modalInventory = document.getElementById('modalInventory');
    this.quickReloadVersionBadge = document.getElementById('quickReloadVersionBadge') || document.querySelector('.quick-reload-btn .version-badge');
    if (this.quickReloadVersionBadge) {
      this.quickReloadVersionBadge.textContent = 'v' + this.APP_VERSION;
    }

    const soundBtn = document.getElementById('btnToggleSound');
    if (soundBtn) {
      soundBtn.textContent = sfx.enabled ? '🔔' : '🔕';
    }
  }

  bindEvents() {
    // Nav tabs
    document.querySelectorAll('.nav-tab').forEach(tab => {
      tab.addEventListener('click', (e) => {
        const view = e.currentTarget.dataset.view;
        if (!view) return; // Prevent breaking views on action tabs like btnOpenShop
        this.switchView(view);
      });
    });

    // Subject Mode Switch Buttons (Spelling vs Idiom vs Hanja vs English)
    const btnSpelling = document.getElementById('btnModeSpelling');
    const btnIdiom = document.getElementById('btnModeIdiom');
    const btnHanja = document.getElementById('btnModeHanja');
    const btnEnglish = document.getElementById('btnModeEnglish');
    if (btnSpelling) btnSpelling.addEventListener('click', () => this.setQuizSubject('spelling'));
    if (btnIdiom) btnIdiom.addEventListener('click', () => this.setQuizSubject('idiom'));
    if (btnHanja) btnHanja.addEventListener('click', () => this.setQuizSubject('hanja'));
    if (btnEnglish) btnEnglish.addEventListener('click', () => this.setQuizSubject('english'));

    // Start Mode Buttons
    document.getElementById('btnStartDaily').addEventListener('click', () => this.startQuiz('daily'));
    const btnLevelDaily = document.getElementById('btnStartLevelDaily');
    const modalLevel = document.getElementById('modalLevelSelect');
    const btnCloseLevel = document.getElementById('btnCloseLevelModal');
    if (btnLevelDaily && modalLevel) {
      btnLevelDaily.addEventListener('click', () => modalLevel.classList.add('active'));
    }
    if (btnCloseLevel && modalLevel) {
      btnCloseLevel.addEventListener('click', () => modalLevel.classList.remove('active'));
    }
    document.querySelectorAll('.level-opt-card').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const level = e.currentTarget.getAttribute('data-level');
        if (modalLevel) modalLevel.classList.remove('active');
        this.startLevelDailyQuiz(level);
      });
    });

    document.getElementById('btnStartPractice').addEventListener('click', () => this.startQuiz('practice'));
    document.getElementById('btnStartReview').addEventListener('click', () => this.startQuiz('review'));

    // 🤖 v3.8.0 AI Daily 10-Question Card & Zero-Cost Muse Hint Bindings
    document.querySelectorAll('.ai-asst-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const asst = chip.getAttribute('data-asst') || 'all';
        this.aiDailyState.assistant = asst;
        document.querySelectorAll('.ai-asst-chip').forEach(c => {
          c.classList.toggle('active', c.getAttribute('data-asst') === asst);
        });
        this.loadAiDailyMeta(this.aiDailyState.selectedDate || this.aiDailyState.resolvedDate, asst);
      });
    });

    const aiDateSelect = document.getElementById('aiDailyDateSelect');
    if (aiDateSelect) {
      aiDateSelect.addEventListener('change', (e) => {
        const picked = e.target.value || '';
        this.aiDailyState.selectedDate = picked;
        this.loadAiDailyMeta(picked, this.aiDailyState.assistant);
      });
    }

    const btnStartAiDaily = document.getElementById('btnStartAiDaily');
    if (btnStartAiDaily) {
      btnStartAiDaily.addEventListener('click', () => this.startAiDailyQuiz());
    }

    const btnToggleMuseHint = document.getElementById('btnToggleMuseHint');
    if (btnToggleMuseHint) {
      btnToggleMuseHint.addEventListener('click', () => this.toggleMuseHint());
    }

    // ⚔️ v3.6.0 Battle Arena Navigation & Modal Event Bindings
    const btnNavBattle = document.getElementById('btnNavBattle');
    if (btnNavBattle) btnNavBattle.addEventListener('click', () => this.openBattleLobby());

    const btnStartBattleArena = document.getElementById('btnStartBattleArena');
    if (btnStartBattleArena) btnStartBattleArena.addEventListener('click', () => this.openBattleLobby());

    const btnOpenCreateBattle = document.getElementById('btnOpenCreateBattle');
    if (btnOpenCreateBattle) btnOpenCreateBattle.addEventListener('click', () => this.openBattleCreateModal());

    const btnCloseBattleLobby = document.getElementById('btnCloseBattleLobby');
    if (btnCloseBattleLobby) btnCloseBattleLobby.addEventListener('click', () => {
      if (this.modalBattleLobby) this.modalBattleLobby.classList.remove('active');
    });

    const btnCloseBattleCreate = document.getElementById('btnCloseBattleCreate');
    if (btnCloseBattleCreate) btnCloseBattleCreate.addEventListener('click', () => {
      if (this.modalBattleCreate) this.modalBattleCreate.classList.remove('active');
    });

    const btnSubmitCreateBattle = document.getElementById('btnSubmitCreateBattle');
    if (btnSubmitCreateBattle) btnSubmitCreateBattle.addEventListener('click', () => this.submitCreateBattle());

    const btnBattleExit = document.getElementById('btnBattleExit');
    if (btnBattleExit) btnBattleExit.addEventListener('click', () => {
      if (confirm('대결을 종료하고 로비로 나가시겠습니까?')) {
        this.stopBattlePolling();
        this.switchView('home');
      }
    });

    const btnBattleToggleReady = document.getElementById('btnBattleToggleReady');
    if (btnBattleToggleReady) btnBattleToggleReady.addEventListener('click', () => this.toggleBattleReady());

    const btnBattleLeaveRoom = document.getElementById('btnBattleLeaveRoom');
    if (btnBattleLeaveRoom) btnBattleLeaveRoom.addEventListener('click', () => {
      if (confirm('대결 대기실에서 나가시겠습니까?')) {
        this.stopBattlePolling();
        this.switchView('home');
      }
    });

    const btnBattleNextRoundReady = document.getElementById('btnBattleNextRoundReady');
    if (btnBattleNextRoundReady) btnBattleNextRoundReady.addEventListener('click', () => this.toggleBattleReady());

    const btnBattleResultLobby = document.getElementById('btnBattleResultLobby');
    if (btnBattleResultLobby) btnBattleResultLobby.addEventListener('click', () => {
      if (this.modalBattleResult) this.modalBattleResult.classList.remove('active');
      this.openBattleLobby();
    });

    const btnBattleResultRematch = document.getElementById('btnBattleResultRematch');
    if (btnBattleResultRematch) btnBattleResultRematch.addEventListener('click', () => {
      if (this.modalBattleResult) this.modalBattleResult.classList.remove('active');
      const prevMembers = this.currentBattleRoom ? this.currentBattleRoom.members : [];
      this.openBattleCreateModal(prevMembers);
    });

    const btnCloseBattleTarget = document.getElementById('btnCloseBattleTarget');
    if (btnCloseBattleTarget) btnCloseBattleTarget.addEventListener('click', () => {
      if (this.modalBattleTarget) this.modalBattleTarget.classList.remove('active');
    });

    const btnChatHeaderBattle = document.getElementById('btnChatHeaderBattle');
    if (btnChatHeaderBattle) btnChatHeaderBattle.addEventListener('click', () => this.openBattleFromChat());

    const tabRoomBattle = document.getElementById('tabRoomBattle');
    if (tabRoomBattle) tabRoomBattle.addEventListener('click', () => this.openBattleLobby());

    const rankSubjectBattle = document.getElementById('rankSubjectBattle');
    if (rankSubjectBattle) rankSubjectBattle.addEventListener('click', () => this.renderBattleRankings());

    // Lucky Box modal buttons
    const btnOpenLucky = document.getElementById('btnOpenLuckyBox');
    const btnCloseLucky = document.getElementById('btnCloseLuckyBox');
    if (btnOpenLucky) btnOpenLucky.addEventListener('click', () => this.executeLuckyBoxOpen());
    if (btnCloseLucky) btnCloseLucky.addEventListener('click', () => this.closeLuckyBoxModal());

    // Quiz action button
    document.getElementById('btnQuizNext').addEventListener('click', () => this.handleNextQuestion());

    // Result buttons
    document.getElementById('btnResultHome').addEventListener('click', () => this.switchView('home'));
    document.getElementById('btnResultRetry').addEventListener('click', () => {
      if (this.currentMode === 'level_daily') {
        this.startLevelDailyQuiz(this.selectedLevel, this.currentRound);
      } else {
        this.startQuiz(this.currentMode, this.currentRound);
      }
    });
    // Note: btnNextRound, btnReviveQuiz, btnFallbackRound are dynamically wired in showQuizResult() with single handlers
    // to prevent double event firing and round number skipping.
    const btnResumeQuiz = document.getElementById('btnResumeQuiz');
    if (btnResumeQuiz) {
      btnResumeQuiz.addEventListener('click', () => this.restoreActiveQuizSession());
    }
    const btnLevelChange = document.getElementById('btnLevelChange');
    if (btnLevelChange) {
      btnLevelChange.addEventListener('click', () => {
        this.switchView('home');
        const modalLevel = document.getElementById('modalLevelSelect');
        if (modalLevel) modalLevel.classList.add('active');
      });
    }

    // Profile click
    document.getElementById('userBar').addEventListener('click', () => this.openProfileModal());
    document.getElementById('btnEditProfile').addEventListener('click', () => this.openProfileModal());
    document.getElementById('btnCloseProfileModal').addEventListener('click', () => this.closeProfileModal());
    document.getElementById('btnSaveProfile').addEventListener('click', () => this.saveProfileForm());

    // Avatar selector
    document.querySelectorAll('.avatar-opt').forEach(opt => {
      opt.addEventListener('click', (e) => {
        document.querySelectorAll('.avatar-opt').forEach(o => o.classList.remove('selected'));
        e.currentTarget.classList.add('selected');
      });
    });

    // Dictionary search modal
    document.getElementById('btnOpenDictSearch').addEventListener('click', () => this.openDictModal());
    document.getElementById('btnCloseDictModal').addEventListener('click', () => this.closeDictModal());
    document.getElementById('btnDoDictSearch').addEventListener('click', () => this.executeDictSearch());
    document.getElementById('inputDictSearch').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        this.executeDictSearch();
      }
    });

    // Cloud Auth modal
    document.getElementById('btnOpenAuthModal').addEventListener('click', () => this.openAuthModal());
    document.getElementById('btnCloseAuthModal').addEventListener('click', () => this.closeAuthModal());
    document.getElementById('tabAuthLogin').addEventListener('click', () => this.setAuthMode('login'));
    document.getElementById('tabAuthRegister').addEventListener('click', () => this.setAuthMode('register'));
    document.getElementById('btnSubmitAuth').addEventListener('click', () => this.submitAuth());
    document.getElementById('btnLogout').addEventListener('click', () => this.logout());

    // Page Reload (Cache-busting reload)
    const btnReloadPage = document.getElementById('btnReloadPage');
    const btnQuickReload = document.getElementById('btnQuickReload');
    if (btnReloadPage) btnReloadPage.addEventListener('click', () => this.forcePageReload());
    if (btnQuickReload) btnQuickReload.addEventListener('click', () => this.forcePageReload());

    // API settings modal
    document.getElementById('btnOpenApiSettings').addEventListener('click', () => this.openApiModal());
    document.getElementById('btnCloseApiModal').addEventListener('click', () => this.closeApiModal());
    document.getElementById('btnSaveApiSettings').addEventListener('click', () => this.saveApiSettings());

    // Admin Logs modal
    const btnOpenAdmin = document.getElementById('btnOpenAdminLogs');
    const btnCloseAdmin = document.getElementById('btnCloseAdminLogsModal');
    const btnRefreshAdmin = document.getElementById('btnRefreshAdminLogs');
    if (btnOpenAdmin) btnOpenAdmin.addEventListener('click', () => this.openAdminLogsModal());
    if (btnCloseAdmin) btnCloseAdmin.addEventListener('click', () => this.closeAdminLogsModal());
    if (btnRefreshAdmin) btnRefreshAdmin.addEventListener('click', () => this.fetchAdminLogs());

    // Game Guide modal
    const btnOpenGuide = document.getElementById('btnOpenGameGuide');
    const btnCloseGuide = document.getElementById('btnCloseGameGuideModal');
    if (btnOpenGuide) btnOpenGuide.addEventListener('click', () => this.openGameGuideModal());
    if (btnCloseGuide) btnCloseGuide.addEventListener('click', () => this.closeGameGuideModal());

    // Point Shop & Dressing Room modal
    const btnOpenShop = document.getElementById('btnOpenShop');
    const btnQuizShopQuick = document.getElementById('btnQuizShopQuick');
    const btnCloseShop = document.getElementById('btnCloseShop');
    const btnBottomCloseShop = document.getElementById('btnBottomCloseShop');
    const btnResetShopPreview = document.getElementById('btnResetShopPreview');
    const btnToggleGlassesMode = document.getElementById('btnToggleGlassesMode');

    if (btnOpenShop) btnOpenShop.addEventListener('click', () => this.openShopModal());
    if (btnQuizShopQuick) btnQuizShopQuick.addEventListener('click', () => this.openShopModal('items'));
    if (btnCloseShop) btnCloseShop.addEventListener('click', () => this.closeShopModal());
    if (btnBottomCloseShop) btnBottomCloseShop.addEventListener('click', () => this.closeShopModal());
    if (btnResetShopPreview) btnResetShopPreview.addEventListener('click', () => this.resetShopPreview());
    if (btnToggleGlassesMode) btnToggleGlassesMode.addEventListener('click', () => this.toggleGlassesMode());

    if (this.modalShop) {
      this.modalShop.addEventListener('click', (e) => {
        if (e.target === this.modalShop) this.closeShopModal();
      });
    }

    const tabShopItems = document.getElementById('tabShopItems');
    const tabShopAccessories = document.getElementById('tabShopAccessories');
    if (tabShopItems) tabShopItems.addEventListener('click', () => this.switchShopTab('items'));
    if (tabShopAccessories) tabShopAccessories.addEventListener('click', () => this.switchShopTab('accessories'));

    // Avatar Zoom Modal
    const btnCloseAvatarZoom = document.getElementById('btnCloseAvatarZoom');
    const btnZoomToShop = document.getElementById('btnZoomToShop');
    if (btnCloseAvatarZoom) btnCloseAvatarZoom.addEventListener('click', () => this.closeAvatarZoomModal());
    if (btnZoomToShop) btnZoomToShop.addEventListener('click', () => {
      this.closeAvatarZoomModal();
      this.openShopModal('accessories');
    });

    // Dressing room category chips
    document.querySelectorAll('.acc-chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        document.querySelectorAll('.acc-chip').forEach(c => c.classList.remove('active'));
        e.currentTarget.classList.add('active');
        this.currentAccCategory = e.currentTarget.dataset.category || 'pin';
        this.renderShopAccessories();
      });
    });

    // Main Avatar Click to Zoom
    const userAvatarEl = document.getElementById('userAvatar');
    if (userAvatarEl) {
      userAvatarEl.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openAvatarZoomModal();
      });
    }

    // What's New Modal (v2.7 Update)
    const btnOpenWhatsNew = document.getElementById('btnOpenWhatsNew');
    const btnCloseWhatsNew = document.getElementById('btnCloseWhatsNew');
    const btnDismissWhatsNewForever = document.getElementById('btnDismissWhatsNewForever');
    const btnConfirmWhatsNew = document.getElementById('btnConfirmWhatsNew');

    if (btnOpenWhatsNew) btnOpenWhatsNew.addEventListener('click', () => this.openWhatsNewModal());
    if (btnCloseWhatsNew) btnCloseWhatsNew.addEventListener('click', () => this.closeWhatsNewModal());
    if (btnDismissWhatsNewForever) btnDismissWhatsNewForever.addEventListener('click', () => this.dismissWhatsNewForever());
    if (btnConfirmWhatsNew) btnConfirmWhatsNew.addEventListener('click', () => this.closeWhatsNewModal());

    if (this.modalWhatsNew) {
      this.modalWhatsNew.addEventListener('click', (e) => {
        if (e.target === this.modalWhatsNew) this.closeWhatsNewModal();
      });
    }

    // 1:1 Messaging & Inbox Modals (v2.9.8)
    const btnOpenInbox = document.getElementById('btnOpenInbox');
    const btnCloseInbox = document.getElementById('btnCloseInbox');
    const btnNavInbox = document.getElementById('btnNavInbox');
    const btnInboxComposeTop = document.getElementById('btnInboxComposeTop');
    const btnSendUserMsg = document.getElementById('btnSendUserMessage');

    if (btnOpenInbox) btnOpenInbox.addEventListener('click', () => this.openChatAppModal());
    if (btnCloseInbox) btnCloseInbox.addEventListener('click', () => this.closeInboxModal());
    if (btnNavInbox) {
      btnNavInbox.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openChatAppModal();
      });
    }
    if (btnInboxComposeTop) {
      btnInboxComposeTop.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeInboxModal();
        this.openChatAppModal();
      });
    }
    if (btnSendUserMsg) {
      btnSendUserMsg.addEventListener('click', (e) => {
        e.stopPropagation();
        const target = this.currentZoomTargetUser || this.messageTargetUser || null;
        this.closeAvatarZoomModal();
        this.openChatAppModal(null, target);
      });
    }

    document.querySelectorAll('.inbox-tab').forEach(tab => {
      tab.addEventListener('click', (e) => {
        document.querySelectorAll('.inbox-tab').forEach(t => t.classList.remove('active'));
        e.currentTarget.classList.add('active');
        this.renderInboxList(e.currentTarget.dataset.tab || 'all');
      });
    });

    const btnCloseSendMessage = document.getElementById('btnCloseSendMessage');
    const btnCancelSendMessage = document.getElementById('btnCancelSendMessage');
    const btnSubmitSendMessage = document.getElementById('btnSubmitSendMessage');
    const btnToggleSelectAll = document.getElementById('btnToggleSelectAllRecipients');
    if (btnCloseSendMessage) btnCloseSendMessage.addEventListener('click', () => this.closeSendMessageModal());
    if (btnCancelSendMessage) btnCancelSendMessage.addEventListener('click', () => this.closeSendMessageModal());
    if (btnSubmitSendMessage) btnSubmitSendMessage.addEventListener('click', () => this.submitSendMessage());
    if (btnToggleSelectAll) btnToggleSelectAll.addEventListener('click', () => this.toggleSelectAllRecipients());

    // v3.5.3: Inventory Modal Action Listeners
    const btnOpenInv = document.getElementById('btnOpenInventory');
    const btnCloseInv = document.getElementById('btnModalInventoryClose');
    const btnChatHeaderInv = document.getElementById('btnChatHeaderInventory');
    const tabInvGifts = document.getElementById('tabInvGifts');
    const tabInvItems = document.getElementById('tabInvItems');
    const tabInvAcc = document.getElementById('tabInvAcc');
    const btnInvGoShop = document.getElementById('btnInvGoShop');
    const btnInvGoDress = document.getElementById('btnInvGoDress');

    if (btnOpenInv) btnOpenInv.addEventListener('click', () => this.openInventoryModal('gifts'));
    if (btnCloseInv) btnCloseInv.addEventListener('click', () => this.closeInventoryModal());
    if (btnChatHeaderInv) btnChatHeaderInv.addEventListener('click', () => this.openInventoryModal('gifts'));
    if (tabInvGifts) tabInvGifts.addEventListener('click', () => this.switchInventoryTab('gifts'));
    if (tabInvItems) tabInvItems.addEventListener('click', () => this.switchInventoryTab('items'));
    if (tabInvAcc) tabInvAcc.addEventListener('click', () => this.switchInventoryTab('acc'));
    if (btnInvGoShop) {
      btnInvGoShop.addEventListener('click', () => {
        this.closeInventoryModal();
        this.openShopModal();
      });
    }
    if (btnInvGoDress) {
      btnInvGoDress.addEventListener('click', () => {
        this.closeInventoryModal();
        this.openAvatarZoomModal();
      });
    }

    const msgInput = document.getElementById('msgSendInput');
    if (msgInput) {
      msgInput.addEventListener('input', () => this.updateCharCount());
    }

    // Quick cheer chips
    document.querySelectorAll('.cheer-chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        const text = e.currentTarget.dataset.text || '';
        this.insertEmoji(' ' + text);
      });
    });

    // EmojiHub category tabs
    document.querySelectorAll('.emoji-tab').forEach(tab => {
      tab.addEventListener('click', (e) => {
        document.querySelectorAll('.emoji-tab').forEach(t => t.classList.remove('active'));
        e.currentTarget.classList.add('active');
        this.renderEmojiPicker(e.currentTarget.dataset.category || 'smileys');
      });
    });

    // Emoji Picker Toggle & Close Actions (v2.9.13)
    const btnToggleEmoji = document.getElementById('btnToggleEmojiPicker');
    const btnCloseEmoji = document.getElementById('btnCloseEmojiPicker');
    if (btnToggleEmoji) {
      btnToggleEmoji.addEventListener('click', () => this.toggleEmojiPicker());
    }
    if (btnCloseEmoji) {
      btnCloseEmoji.addEventListener('click', () => this.toggleEmojiPicker(false));
    }

    // Realtime incoming message modal actions
    const btnCloseIncoming = document.getElementById('btnCloseIncomingMessage');
    const btnCloseIncomingX = document.getElementById('btnCloseIncomingMessageX');
    const btnReplyIncoming = document.getElementById('btnReplyIncomingMessage');
    if (btnCloseIncoming) btnCloseIncoming.addEventListener('click', () => this.closeIncomingMessageModal(true));
    if (btnCloseIncomingX) btnCloseIncomingX.addEventListener('click', () => this.closeIncomingMessageModal(true));
    if (btnReplyIncoming) btnReplyIncoming.addEventListener('click', () => this.replyToIncomingMessage());

    // Photo attachment and lightbox event bindings
    this.initPhotoAttachment();

    // PWA & Web Push Notification Bindings (v3.2.0)
    if (this.btnPwaInstall) this.btnPwaInstall.addEventListener('click', () => this.openPwaGuideModal());
    if (this.btnOpenPwaGuideFromInbox) this.btnOpenPwaGuideFromInbox.addEventListener('click', () => this.openPwaGuideModal());
    if (this.btnClosePwaGuide) this.btnClosePwaGuide.addEventListener('click', () => this.closePwaGuideModal());
    if (this.btnPwaGuideDone) this.btnPwaGuideDone.addEventListener('click', () => this.closePwaGuideModal());
    if (this.btnTogglePush) this.btnTogglePush.addEventListener('click', () => this.togglePushNotifications());
    if (this.btnTestPush) this.btnTestPush.addEventListener('click', () => this.sendTestPushNotification());
    if (this.btnPwaDirectInstall) this.btnPwaDirectInstall.addEventListener('click', () => this.triggerDirectPwaInstall());

    // v3.3.0 Chat App & Gifts Initialization
    this.initChatApp();

    // Modal background click dismiss
    [this.modalSendMessage, this.modalIncomingMessage, this.modalInbox, this.modalPhotoLightbox, this.modalPwaGuide, this.modalChatApp, this.modalSendGift].forEach(modal => {
      if (modal) {
        modal.addEventListener('click', (e) => {
          if (e.target === modal) {
            if (modal === this.modalSendMessage) this.closeSendMessageModal();
            else if (modal === this.modalIncomingMessage) this.closeIncomingMessageModal(true);
            else if (modal === this.modalInbox) this.closeInboxModal();
            else if (modal === this.modalPhotoLightbox) this.closePhotoLightbox();
            else if (modal === this.modalPwaGuide) this.closePwaGuideModal();
            else if (modal === this.modalChatApp) this.closeChatAppModal();
            else if (modal === this.modalSendGift) this.closeSendGiftModal();
          }
        });
      }
    });

    // Game Items (7 Items)
    const btn5050 = document.getElementById('btnItem5050');
    const btnHeart = document.getElementById('btnItemHeart');
    const btnDouble = document.getElementById('btnItemDouble');
    const btnHint = document.getElementById('btnItemHint');
    const btnClover = document.getElementById('btnItemClover');
    const btnTimemachine = document.getElementById('btnItemTimemachine');
    const btnMagnet = document.getElementById('btnItemMagnet');
    const btnCloseHint = document.getElementById('btnCloseHint');

    if (btn5050) btn5050.addEventListener('click', () => this.useItem5050());
    if (btnHeart) btnHeart.addEventListener('click', () => this.useItemHeart());
    if (btnDouble) btnDouble.addEventListener('click', () => this.useItemDouble());
    if (btnHint) btnHint.addEventListener('click', () => this.useItemHint());
    if (btnClover) btnClover.addEventListener('click', () => this.useItemClover());
    if (btnTimemachine) btnTimemachine.addEventListener('click', () => this.useItemTimemachine());
    if (btnMagnet) btnMagnet.addEventListener('click', () => this.useItemMagnet());
    if (btnCloseHint) {
      btnCloseHint.addEventListener('click', () => {
        const hintBox = document.getElementById('quizHintBox');
        if (hintBox) hintBox.style.display = 'none';
        this.isHintOpen = false;
        this.saveActiveQuizSession();
      });
    }

    // Fail Actions (Revive & Fallback) are dynamically wired in showQuizResult()

    // Leaderboard Subject Switcher (Spelling vs Idiom vs Hanja vs English)
    const rankSubjSpelling = document.getElementById('rankSubjectSpelling');
    const rankSubjIdiom = document.getElementById('rankSubjectIdiom');
    const rankSubjHanja = document.getElementById('rankSubjectHanja');
    const rankSubjEnglish = document.getElementById('rankSubjectEnglish');

    const updateRankSubject = (subj) => {
      this.rankSubject = subj;
      if (rankSubjSpelling) rankSubjSpelling.classList.toggle('active', subj === 'spelling');
      if (rankSubjIdiom) rankSubjIdiom.classList.toggle('active', subj === 'idiom');
      if (rankSubjHanja) rankSubjHanja.classList.toggle('active', subj === 'hanja');
      if (rankSubjEnglish) rankSubjEnglish.classList.toggle('active', subj === 'english');
      this.renderLeaderboard(this.rankType);
    };

    if (rankSubjSpelling) rankSubjSpelling.addEventListener('click', () => updateRankSubject('spelling'));
    if (rankSubjIdiom) rankSubjIdiom.addEventListener('click', () => updateRankSubject('idiom'));
    if (rankSubjHanja) rankSubjHanja.addEventListener('click', () => updateRankSubject('hanja'));
    if (rankSubjEnglish) rankSubjEnglish.addEventListener('click', () => updateRankSubject('english'));

    // Sound toggle
    const soundBtn = document.getElementById('btnToggleSound');
    soundBtn.addEventListener('click', () => {
      sfx.enabled = !sfx.enabled;
      this.data.soundEnabled = sfx.enabled;
      DataManager.save(this.data);
      soundBtn.textContent = sfx.enabled ? '🔔' : '🔕';
      if (sfx.enabled) sfx.combo();
    });

    // Leaderboard filter
    document.querySelectorAll('.rank-filter-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        document.querySelectorAll('.rank-filter-btn').forEach(b => b.classList.remove('active'));
        e.currentTarget.classList.add('active');
        this.rankType = e.currentTarget.dataset.type || 'daily';
        this.renderLeaderboard(this.rankType);
      });
    });

    // Lifecycle & Date Transition Watchers (Mobile app switch / background resume & session persistence)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (this.currentViewName === 'quiz') {
          this.saveActiveQuizSession();
        }
      } else if (document.visibilityState === 'visible') {
        // Automatically check if server version is newer and refresh if needed
        this.checkAppVersionUpdate();
        const transitioned = this.checkDateTransition();
        if (!transitioned) {
          if (this.currentViewName === 'quiz') {
            // Restore session only if active question data was purged from memory
            if (!this.activeQuestions || !this.activeQuestions[this.currentIndex]) {
              const raw = localStorage.getItem('haru_active_quiz_session');
              if (raw) {
                this.restoreActiveQuizSession();
              }
            }
          } else if (this.currentViewName === 'home') {
            // Refresh banner without forcibly abducting the user from the home screen
            this.updateResumeQuizBanner();
          }
        }
      }
    });
    window.addEventListener('pageshow', () => {
      this.checkAppVersionUpdate();
      const transitioned = this.checkDateTransition();
      if (!transitioned) {
        if (this.currentViewName === 'quiz') {
          if (!this.activeQuestions || !this.activeQuestions[this.currentIndex]) {
            const raw = localStorage.getItem('haru_active_quiz_session');
            if (raw) this.restoreActiveQuizSession();
          }
        } else if (this.currentViewName === 'home') {
          this.updateResumeQuizBanner();
        }
      }
    });
    window.addEventListener('focus', () => {
      this.checkAppVersionUpdate();
      const transitioned = this.checkDateTransition();
      if (!transitioned) {
        if (this.currentViewName === 'quiz') {
          if (!this.activeQuestions || !this.activeQuestions[this.currentIndex]) {
            const raw = localStorage.getItem('haru_active_quiz_session');
            if (raw) this.restoreActiveQuizSession();
          }
        } else if (this.currentViewName === 'home') {
          this.updateResumeQuizBanner();
        }
      }
    });
    window.addEventListener('pagehide', () => {
      // v3.4.0: Auto-save mid-quiz session when user switches app or locks screen
      if (this.currentViewName === 'quiz') {
        this.saveActiveQuizSession();
      }
    });
    window.addEventListener('beforeunload', () => {
      // v3.4.0: Auto-save mid-quiz session on tab/browser exit
      if (this.currentViewName === 'quiz') {
        this.saveActiveQuizSession();
      }
    });
    // Re-verify and sync session automatically when mobile device restores network connection
    window.addEventListener('online', () => {
      console.log('[Haru Matchum] Network restored. Validating session and checking version...');
      this.checkAppVersionUpdate(true);
      if (this.cloudToken) {
        this.checkCloudAuth();
      }
    });
    // Check every 60s for midnight date rollover
    setInterval(() => {
      this.checkDateTransition();
    }, 60000);
    // Periodically check for app updates every 3 minutes
    setInterval(() => {
      this.checkAppVersionUpdate();
    }, 180000);
  }

  checkDateTransition(overrideDateStr) {
    const todayStr = overrideDateStr || getKSTDateString();
    if (todayStr !== this.lastLoadedDate) {
      console.log(`[Haru Matchum] Date transitioned: ${this.lastLoadedDate} -> ${todayStr}`);
      const prevDate = this.lastLoadedDate;
      this.lastLoadedDate = todayStr;

      // Clear yesterday's active quiz session
      this.clearActiveQuizSession();

      // 1. If currently in middle of quiz or stale result view from yesterday, return to home
      if (this.currentViewName === 'quiz' || this.currentViewName === 'result') {
        this.switchView('home');
        this.showToastNotice('새로운 하루가 밝았어요! 🌸 오늘의 새로운 퀴즈 5문제가 준비되었습니다.');
      } else {
        this.showToastNotice('오늘의 새로운 퀴즈가 갱신되었습니다! ✨');
      }

      // 2. Reset daily round state & refresh UI
      this.currentRound = 1;
      this.roundCorrectCount = 0;
      this.renderCalendarWeek();
      this.renderUserProfile();
      this.updateMascotMood('happy', `새로운 하루가 시작되었어! 🌸 오늘의 <strong>${this.quizSubject === 'hanja' ? '한자' : '맞춤법'} 5문제</strong> 풀고 출석해볼까? ✨`);

      // 3. Resync leaderboard & cloud auth
      this.renderLeaderboard('daily');
      if (this.cloudToken) {
        this.checkCloudAuth();
      }
      return true;
    }
    return false;
  }

  showToastNotice(msg) {
    let toast = document.getElementById('dailyRefreshToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'dailyRefreshToast';
      toast.className = 'daily-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, 3500);
  }

  switchView(viewName, skipAutoRender = false) {
    if (!viewName || typeof viewName !== 'string') return;
    if (typeof englishVoice !== 'undefined') {
      englishVoice.stop();
    }
    if (this.currentViewName === 'quiz' && viewName !== 'quiz') {
      if (viewName === 'result' || !this.activeQuestions || (typeof this.currentIndex === 'number' && this.currentIndex >= this.activeQuestions.length)) {
        this.clearActiveQuizSession();
      } else {
        this.saveActiveQuizSession();
      }
    }
    this.currentViewName = viewName;
    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
    document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));

    const tab = document.querySelector(`.nav-tab[data-view="${viewName}"]`);
    if (tab) tab.classList.add('active');

    if (viewName === 'home') {
      this.viewHome.classList.add('active');
      this.updateMascotMood('happy');
      this.updateResumeQuizBanner();
    } else if (viewName === 'quiz') {
      this.viewQuiz.classList.add('active');
    } else if (viewName === 'result') {
      this.viewResult.classList.add('active');
    } else if (viewName === 'leaderboard') {
      this.viewLeaderboard.classList.add('active');
      if (!skipAutoRender) this.renderLeaderboard('daily');
    } else if (viewName === 'badges') {
      this.viewBadges.classList.add('active');
      if (!skipAutoRender) this.renderBadges();
    } else if (viewName === 'battle') {
      if (this.viewBattle) this.viewBattle.classList.add('active');
    }
  }

  updateMascotMood(mood, customMsg) {
    if (customMsg) {
      this.mascotBubble.innerHTML = customMsg;
      return;
    }
    const msgs = {
      happy: `안녕, <strong>${this.data.currentUser.name}</strong>야! 오늘도 반짝이는 맞춤법 퀴즈 도전해볼까? ✨`,
      cheer: `틀려도 괜찮아! 하나씩 알아가는 재미가 진짜 실력이 되는 거야! 💕`,
      perfect: `대단해! 오늘 맞춤법 퀴즈를 완벽하게 정복했어! 짱이야! 🎉`,
      review: `오답노트를 복습하면 헷갈리던 단어도 확실하게 내 것이 돼! 📖`
    };
    this.mascotBubble.innerHTML = msgs[mood] || msgs.happy;
  }

  async setQuizSubject(subject) {
    this.quizSubject = subject;
    const btnSpelling = document.getElementById('btnModeSpelling');
    const btnIdiom = document.getElementById('btnModeIdiom');
    const btnHanja = document.getElementById('btnModeHanja');
    const btnEnglish = document.getElementById('btnModeEnglish');
    const dailyCardTitle = document.querySelector('#btnStartDaily h3');
    const dailyCardDesc = document.querySelector('#btnStartDaily p');
    const dailyBadge = document.querySelector('#btnStartDaily .mode-badge');
    const levelCardTitle = document.querySelector('#btnStartLevelDaily h3');

    document.body.classList.remove('theme-idiom', 'theme-hanja', 'theme-english');
    if (btnSpelling) btnSpelling.classList.remove('active');
    if (btnIdiom) btnIdiom.classList.remove('active');
    if (btnHanja) btnHanja.classList.remove('active');
    if (btnEnglish) btnEnglish.classList.remove('active');

    // On-demand script loading
    await this.loadSubjectBank(subject);

    if (subject === 'idiom') {
      document.body.classList.add('theme-idiom');
      if (btnIdiom) btnIdiom.classList.add('active');
      if (dailyCardTitle) dailyCardTitle.textContent = '오늘의 속담·관용구 5제';
      if (dailyCardDesc) dailyCardDesc.textContent = '매일 갱신되는 속담 5문제 풀고 문해력과 어휘력 UP!';
      if (dailyBadge) dailyBadge.textContent = '오늘의 속담 챌린지 🍯';
      if (levelCardTitle) levelCardTitle.textContent = '오늘의 레벨별 속담 5제';
      this.updateMascotMood('happy', `안녕, <strong>${this.data.currentUser.name}</strong>야! 오늘은 지혜가 샘솟는 속담·관용구 퀴즈 도전해볼까? 🍯✨`);
    } else if (subject === 'hanja') {
      document.body.classList.add('theme-hanja');
      if (btnHanja) btnHanja.classList.add('active');
      if (dailyCardTitle) dailyCardTitle.textContent = '오늘의 한자·고사성어 5제';
      if (dailyCardDesc) dailyCardDesc.textContent = '매일 갱신되는 한자 5문제 풀고 실생활 어휘력 UP!';
      if (dailyBadge) dailyBadge.textContent = '오늘의 한자 챌린지 📜';
      if (levelCardTitle) levelCardTitle.textContent = '오늘의 레벨별 한자 5제';
      this.updateMascotMood('happy', `안녕, <strong>${this.data.currentUser.name}</strong>야! 오늘은 지혜가 담긴 한자·고사성어 퀴즈에 도전해볼까? 📜✨`);
    } else if (subject === 'english') {
      document.body.classList.add('theme-english');
      if (btnEnglish) btnEnglish.classList.add('active');
      if (dailyCardTitle) dailyCardTitle.textContent = '오늘의 영단어·스펠링 5제';
      if (dailyCardDesc) dailyCardDesc.textContent = '헷갈리기 쉬운 영단어 철자 5문제 완벽 마스터!';
      if (dailyBadge) dailyBadge.textContent = '오늘의 영어 챌린지 🔤';
      if (levelCardTitle) levelCardTitle.textContent = '오늘의 레벨별 영단어 5제';
      this.updateMascotMood('happy', `Hi, <strong>${this.data.currentUser.name}</strong>! 오늘도 반짝이는 영단어 스펠링 퀴즈 도전해볼까? 🔤✨`);
    } else {
      if (btnSpelling) btnSpelling.classList.add('active');
      if (dailyCardTitle) dailyCardTitle.textContent = '오늘의 맞춤법 5제';
      if (dailyCardDesc) dailyCardDesc.textContent = '매일 갱신되는 5문제 풀고 출석 도장 & 랭킹 포인트 적립!';
      if (dailyBadge) dailyBadge.textContent = '오늘의 데일리 챌린지 🌸';
      if (levelCardTitle) levelCardTitle.textContent = '오늘의 레벨별 맞춤법 5제';
      this.updateMascotMood('happy', `안녕, <strong>${this.data.currentUser.name}</strong>야! 오늘도 반짝이는 맞춤법 퀴즈 도전해볼까? ✨`);
    }
  }

  async loadSubjectBank(subject) {
    const ver = encodeURIComponent(this.APP_VERSION || '3.8.0');
    if (subject === 'spelling') return true;
    if (subject === 'idiom') {
      if (typeof IDIOM_QUESTION_BANK !== 'undefined') return true;
      return this._injectScript(`idiom_questions.js?v=${ver}`);
    }
    if (subject === 'hanja') {
      if (typeof HANJA_QUESTION_BANK !== 'undefined') return true;
      return this._injectScript(`hanja_questions.js?v=${ver}`);
    }
    if (subject === 'english') {
      if (typeof ENGLISH_QUESTION_BANK !== 'undefined') return true;
      return this._injectScript(`english_questions.js?v=${ver}`);
    }
    return true;
  }

  _injectScript(src) {
    if (!this._loadingScripts) this._loadingScripts = {};
    if (this._loadingScripts[src]) return this._loadingScripts[src];
    const p = new Promise((resolve) => {
      if (typeof document === 'undefined' || !document.head) return resolve(false);
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing && existing.dataset.loaded === '1') return resolve(true);
      const s = existing || document.createElement('script');
      if (!existing) {
        s.src = src;
        s.async = true;
      }
      const onLoad = () => {
        s.dataset.loaded = '1';
        resolve(true);
      };
      const onErr = (e) => {
        console.warn('Failed to load bank script dynamically:', src, e);
        delete this._loadingScripts[src];
        resolve(false);
      };
      s.addEventListener('load', onLoad, { once: true });
      s.addEventListener('error', onErr, { once: true });
      if (!existing) document.head.appendChild(s);
    });
    this._loadingScripts[src] = p;
    return p;
  }

  getActiveBank() {
    if (this.quizSubject === 'idiom' && typeof IDIOM_QUESTION_BANK !== 'undefined') {
      return IDIOM_QUESTION_BANK;
    }
    if (this.quizSubject === 'hanja' && typeof HANJA_QUESTION_BANK !== 'undefined') {
      return HANJA_QUESTION_BANK;
    }
    if (this.quizSubject === 'english' && typeof ENGLISH_QUESTION_BANK !== 'undefined') {
      return ENGLISH_QUESTION_BANK;
    }
    return typeof SPELLING_QUESTION_BANK !== 'undefined' ? SPELLING_QUESTION_BANK : [];
  }

  renderUserProfile() {
    const u = this.data.currentUser;
    const userAvatarEl = document.getElementById('userAvatar');
    if (userAvatarEl) {
      userAvatarEl.innerHTML = renderCompositeAvatar(u.avatar || '🌸', u.avatarAccessories || {}, 48, true);
    }
    document.getElementById('userName').textContent = u.name;
    document.getElementById('userGrade').textContent = u.grade;
    document.getElementById('userStreak').textContent = u.streak + '일';
    const userShieldsEl = document.getElementById('userShields');
    if (userShieldsEl) userShieldsEl.textContent = (this.shields || 0) + '/2개';
    document.getElementById('userPoints').textContent = u.totalPoints + 'P';
    document.getElementById('streakBadge').textContent = `🔥 ${u.streak}일 연속`;

    // v3.5.3: Ensure mascot greeting bubble dynamically reflects authenticated user name
    if (this.mascotBubble && u && u.name) {
      const subject = this.quizSubject || 'spelling';
      const safeName = escapeHtml(u.name);
      if (subject === 'idiom') {
        this.updateMascotMood('happy', `안녕, <strong>${safeName}</strong>야! 오늘은 지혜가 샘솟는 속담·관용구 퀴즈 도전해볼까? 🍯✨`);
      } else if (subject === 'hanja') {
        this.updateMascotMood('happy', `안녕, <strong>${safeName}</strong>야! 오늘은 지혜가 담긴 한자·고사성어 퀴즈에 도전해볼까? 📜✨`);
      } else if (subject === 'english') {
        this.updateMascotMood('happy', `Hi, <strong>${safeName}</strong>! 오늘도 반짝이는 영단어 스펠링 퀴즈 도전해볼까? 🔤✨`);
      } else {
        this.updateMascotMood('happy', `안녕, <strong>${safeName}</strong>야! 오늘도 반짝이는 맞춤법 퀴즈 도전해볼까? ✨`);
      }
    }

    // Update inventory header badge if gifts exist
    this.updateInventoryBadges();
  }

  renderCalendarWeek() {
    const calendarContainer = document.getElementById('calendarWeek');
    if (!calendarContainer) return;
    calendarContainer.innerHTML = '';

    const days = ['일', '월', '화', '수', '목', '금', '토'];
    const now = new Date();
    const todayStr = getKSTDateString(now);
    const currentDayOfWeek = now.getDay(); // 0 is Sun

    // Render 7 days of this current week (Sun - Sat)
    for (let i = 0; i < 7; i++) {
      const dayDate = new Date(now);
      dayDate.setDate(now.getDate() - currentDayOfWeek + i);
      const dateStr = getKSTDateString(dayDate);
      const isToday = (dateStr === todayStr);
      const isCompleted = this.data.currentUser.completedDates.includes(dateStr);

      const box = document.createElement('div');
      box.className = `day-box ${isCompleted ? 'completed' : ''} ${isToday ? 'today' : ''}`;
      box.innerHTML = `
        <span class="d-name">${days[i]}</span>
        <span class="d-stamp">${isCompleted ? '🌸' : (isToday ? '✏️' : '🤍')}</span>
      `;
      calendarContainer.appendChild(box);
    }
  }

  // ============================================================
  // 🤖 v3.8.0 AI Daily 10-Question Engine, Zero-Cost Muse Hint & Rich Renderer
  // ============================================================
  normalizeRichText(raw) {
    if (typeof raw !== 'string') return '';
    return raw.replace(/<br\s*\/?>/gi, '\n').replace(/\r\n/g, '\n');
  }

  isSafeImageUrl(url) {
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('/')) return true;
    if (/^https:\/\//i.test(trimmed)) return true;
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
    return false;
  }

  appendInlineFormattedText(parentEl, text) {
    const normalized = this.normalizeRichText(text);
    const lines = normalized.split('\n');
    lines.forEach((line, lineIdx) => {
      if (lineIdx > 0) parentEl.appendChild(document.createElement('br'));
      const tokenRegex = /(\*\*[^*]+\*\*|!\[[^\]]*\]\([^)]+\))/g;
      let lastIdx = 0;
      let match;
      while ((match = tokenRegex.exec(line)) !== null) {
        if (match.index > lastIdx) {
          parentEl.appendChild(document.createTextNode(line.slice(lastIdx, match.index)));
        }
        const tok = match[0];
        if (tok.startsWith('**') && tok.endsWith('**')) {
          const strong = document.createElement('strong');
          strong.textContent = tok.slice(2, -2);
          parentEl.appendChild(strong);
        } else if (tok.startsWith('![')) {
          const imgMatch = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(tok);
          if (imgMatch && this.isSafeImageUrl(imgMatch[2])) {
            const img = document.createElement('img');
            img.className = 'ai-rich-img';
            img.alt = imgMatch[1] || '문항 참고 이미지';
            img.loading = 'lazy';
            img.src = imgMatch[2].trim();
            parentEl.appendChild(img);
          } else {
            parentEl.appendChild(document.createTextNode(tok));
          }
        }
        lastIdx = tokenRegex.lastIndex;
      }
      if (lastIdx < line.length) {
        parentEl.appendChild(document.createTextNode(line.slice(lastIdx)));
      }
    });
  }

  parseRichBlocks(rawText) {
    const text = this.normalizeRichText(rawText);
    const lines = text.split('\n');
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      // Fenced code / ASCII diagram block
      if (/^```/.test(line.trim())) {
        const codeLines = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i].trim())) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        blocks.push({ type: 'code', text: codeLines.join('\n') });
        continue;
      }

      // GFM pipe table
      if (
        line.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?\s*[:\-]{2,}[\s|:\-]*$/.test(lines[i + 1])
      ) {
        const splitCells = (rowStr) => rowStr
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map(c => c.trim());
        const headers = splitCells(line);
        const rows = [];
        i += 2;
        while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
          rows.push(splitCells(lines[i]));
          i++;
        }
        blocks.push({ type: 'table', headers, rows });
        continue;
      }

      // Paragraph lines
      const paraLines = [];
      while (
        i < lines.length &&
        !/^```/.test(lines[i].trim()) &&
        !(
          lines[i].includes('|') &&
          i + 1 < lines.length &&
          /^\s*\|?\s*[:\-]{2,}[\s|:\-]*$/.test(lines[i + 1])
        )
      ) {
        paraLines.push(lines[i]);
        i++;
      }
      const joined = paraLines.join('\n').trim();
      if (joined) blocks.push({ type: 'paragraph', text: joined });
    }
    return blocks;
  }

  renderRichText(containerEl, rawText, images = []) {
    if (!containerEl) return;
    containerEl.textContent = '';
    const wrapper = document.createElement('div');
    wrapper.className = 'ai-rich-content';

    const blocks = this.parseRichBlocks(rawText || '');
    blocks.forEach(block => {
      if (block.type === 'code') {
        const pre = document.createElement('pre');
        pre.className = 'ai-rich-pre';
        pre.textContent = block.text;
        wrapper.appendChild(pre);
      } else if (block.type === 'table') {
        const tableWrap = document.createElement('div');
        tableWrap.className = 'ai-rich-table-wrap';
        const table = document.createElement('table');
        table.className = 'ai-rich-table';
        const thead = document.createElement('thead');
        const trHead = document.createElement('tr');
        block.headers.forEach(h => {
          const th = document.createElement('th');
          this.appendInlineFormattedText(th, h);
          trHead.appendChild(th);
        });
        thead.appendChild(trHead);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        block.rows.forEach(r => {
          const tr = document.createElement('tr');
          r.forEach(cell => {
            const td = document.createElement('td');
            this.appendInlineFormattedText(td, cell);
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        tableWrap.appendChild(table);
        wrapper.appendChild(tableWrap);
      } else {
        const p = document.createElement('p');
        p.className = 'ai-rich-p';
        this.appendInlineFormattedText(p, block.text);
        wrapper.appendChild(p);
      }
    });

    if (Array.isArray(images)) {
      images.forEach(src => {
        if (this.isSafeImageUrl(src)) {
          const img = document.createElement('img');
          img.className = 'ai-rich-img';
          img.alt = 'AI 문항 첨부 이미지';
          img.loading = 'lazy';
          img.src = src.trim();
          wrapper.appendChild(img);
        }
      });
    }

    containerEl.appendChild(wrapper);
  }

  async loadAiDailyMeta(dateStr = '', assistant = '') {
    try {
      const targetDate = dateStr || this.aiDailyState.selectedDate || '';
      const targetAsst = assistant || this.aiDailyState.assistant || 'all';
      const qs = new URLSearchParams();
      if (targetDate) qs.set('date', targetDate);
      if (targetAsst) qs.set('assistant', targetAsst);
      const res = await fetch(`/api/questions/ai-daily?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || !data.success) return;

      this.aiDailyState = {
        selectedDate: targetDate || data.date || '',
        resolvedDate: data.date || '',
        assistant: targetAsst,
        availableDates: Array.isArray(data.availableDates) ? data.availableDates : [],
        assistantsSummary: data.assistantsSummary || { muse: 0, pickle: 0 },
        totalAccumulatedAi: Number(data.totalAccumulatedAi || 0),
        scheduledTimeKst: data.scheduledTimeKst || '03:20',
        questions: Array.isArray(data.questions) ? data.questions : [],
        loaded: true
      };
      this.renderAiDailyCard();
    } catch (e) {
      const metaLine = document.getElementById('aiDailyMetaLine');
      if (metaLine) metaLine.textContent = 'AI 신작을 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.';
    }
  }

  renderAiDailyCard() {
    const st = this.aiDailyState;
    const totalPill = document.getElementById('aiBankTotalPill');
    const countAll = document.getElementById('aiCountAll');
    const countMuse = document.getElementById('aiCountMuse');
    const countPickle = document.getElementById('aiCountPickle');
    const dateSelect = document.getElementById('aiDailyDateSelect');
    const metaLine = document.getElementById('aiDailyMetaLine');
    const startBtn = document.getElementById('btnStartAiDaily');

    const museCnt = (st.assistantsSummary && st.assistantsSummary.muse) || 0;
    const pickleCnt = (st.assistantsSummary && st.assistantsSummary.pickle) || 0;
    const setTotal = museCnt + pickleCnt;

    if (totalPill) totalPill.textContent = `누적 AI ${st.totalAccumulatedAi}문항`;
    if (countAll) countAll.textContent = String(setTotal);
    if (countMuse) countMuse.textContent = String(museCnt);
    if (countPickle) countPickle.textContent = String(pickleCnt);

    if (dateSelect) {
      dateSelect.textContent = '';
      if (st.availableDates.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = '출제 대기 중 (매일 03:20)';
        dateSelect.appendChild(opt);
      } else {
        st.availableDates.forEach(item => {
          const opt = document.createElement('option');
          opt.value = item.date;
          opt.textContent = `${item.date} (${item.total}문항 · 뮤즈 ${item.muse}/피클 ${item.pickle})`;
          if (item.date === st.resolvedDate) opt.selected = true;
          dateSelect.appendChild(opt);
        });
      }
    }

    const filteredCount = st.questions.length;
    if (metaLine) {
      if (filteredCount > 0) {
        const asstLabel = st.assistant === 'muse' ? '📘 뮤즈' : (st.assistant === 'pickle' ? '📙 피클' : '뮤즈·피클');
        metaLine.textContent = `📅 ${st.resolvedDate} 출제 · ${asstLabel} ${filteredCount}문항 (맞춤법·속담·한자·영어 통합, 무료 힌트 포함)`;
      } else {
        metaLine.textContent = `매일 새벽 ${st.scheduledTimeKst} KST에 뮤즈(5제)·피클(5제) 신작이 자동 출제·누적됩니다.`;
      }
    }

    if (startBtn) {
      startBtn.disabled = filteredCount === 0;
      startBtn.textContent = filteredCount > 0 ? `신작 ${filteredCount}제 풀기 ▶` : '출제 대기 중';
    }
  }

  async startAiDailyQuiz() {
    if (!this.aiDailyState.loaded || this.aiDailyState.questions.length === 0) {
      await this.loadAiDailyMeta();
    }
    const questions = this.aiDailyState.questions || [];
    if (questions.length === 0) {
      alert('아직 출제된 AI 신작 문항이 없습니다. 매일 새벽 03:20 KST에 자동 출제됩니다!');
      return;
    }

    this.currentMode = 'ai_daily';
    this.currentRound = 1;
    this.aiDailyActiveSetDate = this.aiDailyState.resolvedDate || getKSTDateString();
    this.roundCorrectCount = 0;
    this.currentIndex = 0;
    this.currentScore = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.selectedOption = null;
    this.luckyBoxDroppedThisRound = false;
    this.activeItemHeart = false;
    this.pointMultiplier = 1;
    this.activeItemMagnet = false;
    this.activeItem5050Indices = [];
    this.isHintOpen = false;

    const roundBadge = document.getElementById('quizRoundBadge');
    if (roundBadge) {
      const asstTag = this.aiDailyState.assistant === 'muse' ? '뮤즈' : (this.aiDailyState.assistant === 'pickle' ? '피클' : 'AI 신작');
      roundBadge.textContent = `🤖 ${asstTag} ${questions.length}제`;
      roundBadge.style.display = 'inline-block';
    }

    // Shuffle options dynamically (Fisher-Yates) while preserving answerIndex
    this.activeQuestions = questions.map(q => this.shuffleQuestionOptions(q));
    this.switchView('quiz');
    this.renderCurrentQuestion();
    this.saveActiveQuizSession();
  }

  toggleMuseHint() {
    const body = document.getElementById('museHintBody');
    const btn = document.getElementById('btnToggleMuseHint');
    const chev = document.getElementById('museHintChevron');
    if (!body || !btn) return;
    const isHidden = body.style.display === 'none';
    body.style.display = isHidden ? 'block' : 'none';
    btn.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
    if (chev) chev.textContent = isHidden ? '▲' : '▼';
  }

  // ============================================================
  // Quiz Flow & Consecutive Round Progression
  // ============================================================
  async startQuiz(mode, round = 1) {
    if (this.quizSubject && this.quizSubject !== 'spelling') {
      await this.loadSubjectBank(this.quizSubject);
    }
    this.currentMode = mode;
    this.currentRound = round;
    this.roundCorrectCount = 0;
    this.currentIndex = 0;
    this.currentScore = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.selectedOption = null;
    this.luckyBoxDroppedThisRound = false;

    const roundBadge = document.getElementById('quizRoundBadge');
    if (roundBadge) {
      roundBadge.textContent = `라운드 ${this.currentRound}`;
      roundBadge.style.display = mode === 'daily' ? 'inline-block' : 'none';
    }

    if (mode === 'daily') {
      this.activeQuestions = this.getDailyQuestions(this.currentRound);
    } else if (mode === 'practice') {
      this.activeQuestions = this.getRandomQuestions(5);
    } else if (mode === 'review') {
      if (!this.data.wrongQuestions || this.data.wrongQuestions.length === 0) {
        alert('아직 오답노트에 저장된 문제가 없어요! 데일리 퀴즈나 연습 퀴즈를 먼저 풀어보세요.');
        return;
      }
      this.activeQuestions = this.shuffleArray([...this.data.wrongQuestions]).slice(0, 5);
    }

    // Shuffle options dynamically so answer position is randomised across 1, 2, 3, 4
    this.activeQuestions = this.activeQuestions.map(q => this.shuffleQuestionOptions(q));
    this.activeItem5050Indices = [];
    this.isHintOpen = false;

    this.switchView('quiz');
    this.renderCurrentQuestion();
    this.saveActiveQuizSession();
  }

  async startLevelDailyQuiz(level, round = 1) {
    if (this.quizSubject && this.quizSubject !== 'spelling') {
      await this.loadSubjectBank(this.quizSubject);
    }
    this.selectedLevel = level;
    this.currentMode = 'level_daily';
    this.currentRound = round;
    this.roundCorrectCount = 0;
    this.currentIndex = 0;
    this.currentScore = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.selectedOption = null;
    this.luckyBoxDroppedThisRound = false;

    // Reset round-specific item active states
    this.activeItemHeart = false;
    this.pointMultiplier = 1;
    this.activeItemMagnet = false;
    this.activeItem5050Indices = [];
    this.isHintOpen = false;

    const roundBadge = document.getElementById('quizRoundBadge');
    if (roundBadge) {
      roundBadge.textContent = `🎯 ${level} · 라운드 ${this.currentRound}`;
      roundBadge.style.display = 'inline-block';
    }

    this.activeQuestions = this.getLevelDailyQuestions(level, this.currentRound);

    // Shuffle options dynamically
    this.activeQuestions = this.activeQuestions.map(q => this.shuffleQuestionOptions(q));

    this.switchView('quiz');
    this.renderCurrentQuestion();
    this.renderShieldStatus();
    this.renderItemBar();
    this.saveActiveQuizSession();
  }

  // ============================================================
  // Randomization & Unsolved-First Question Selection Engine
  // ============================================================
  shuffleArray(arr) {
    if (!Array.isArray(arr) || arr.length <= 1) return arr ? [...arr] : [];
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  getSolvedQuestionIds(subject = this.quizSubject) {
    const sub = subject || 'spelling';
    const u = this.data.currentUser;
    if (!u.solvedQuestionMap || typeof u.solvedQuestionMap !== 'object') {
      u.solvedQuestionMap = { spelling: [], idiom: [], hanja: [], english: [] };
    }
    if (!Array.isArray(u.solvedQuestionMap[sub])) {
      u.solvedQuestionMap[sub] = [];
    }

    // Merge with localStorage if present
    try {
      const localRaw = localStorage.getItem(`haru_solved_${sub}_ids`);
      if (localRaw) {
        const localArr = JSON.parse(localRaw);
        if (Array.isArray(localArr) && localArr.length > 0) {
          const mergedSet = new Set([...u.solvedQuestionMap[sub], ...localArr]);
          u.solvedQuestionMap[sub] = Array.from(mergedSet);
        }
      }
    } catch (e) {}

    return u.solvedQuestionMap[sub];
  }

  recordQuestionSolved(questionId, subject = this.quizSubject) {
    if (!questionId) return;
    const sub = subject || 'spelling';
    const u = this.data.currentUser;
    if (!u.solvedQuestionMap || typeof u.solvedQuestionMap !== 'object') {
      u.solvedQuestionMap = { spelling: [], idiom: [], hanja: [], english: [] };
    }
    if (!Array.isArray(u.solvedQuestionMap[sub])) {
      u.solvedQuestionMap[sub] = [];
    }

    if (!u.solvedQuestionMap[sub].includes(questionId)) {
      u.solvedQuestionMap[sub].push(questionId);
      try {
        localStorage.setItem(`haru_solved_${sub}_ids`, JSON.stringify(u.solvedQuestionMap[sub]));
      } catch (e) {}
      DataManager.save(this.data);
    }
  }

  recordQuestionsSolvedBatch(questionIds, subject = this.quizSubject) {
    if (!Array.isArray(questionIds) || questionIds.length === 0) return;
    const sub = subject || 'spelling';
    const u = this.data.currentUser;
    if (!u.solvedQuestionMap || typeof u.solvedQuestionMap !== 'object') {
      u.solvedQuestionMap = { spelling: [], idiom: [], hanja: [], english: [] };
    }
    if (!Array.isArray(u.solvedQuestionMap[sub])) {
      u.solvedQuestionMap[sub] = [];
    }

    const set = new Set(u.solvedQuestionMap[sub]);
    let added = false;
    for (const qId of questionIds) {
      if (qId && !set.has(qId)) {
        set.add(qId);
        added = true;
      }
    }
    if (added) {
      u.solvedQuestionMap[sub] = Array.from(set);
      try {
        localStorage.setItem(`haru_solved_${sub}_ids`, JSON.stringify(u.solvedQuestionMap[sub]));
      } catch (e) {}
      DataManager.save(this.data);
    }
  }

  resetSolvedQuestionsForPool(pool, subject = this.quizSubject) {
    if (!pool || pool.length === 0) return;
    const sub = subject || 'spelling';
    const poolIds = new Set(pool.map(q => q.id));
    const currentSolved = this.getSolvedQuestionIds(sub);
    const retained = currentSolved.filter(id => !poolIds.has(id));
    const u = this.data.currentUser;
    if (u && u.solvedQuestionMap) {
      u.solvedQuestionMap[sub] = retained;
    }
    try {
      localStorage.setItem(`haru_solved_${sub}_ids`, JSON.stringify(retained));
    } catch (e) {}
    DataManager.save(this.data);
  }

  selectUnsolvedFirstQuestions(pool, count = 5, subject = this.quizSubject, level = null) {
    if (!pool || pool.length === 0) return [];
    if (pool.length <= count) {
      return this.shuffleArray(pool);
    }

    const solvedIds = new Set(this.getSolvedQuestionIds(subject));
    const unseenPool = pool.filter(q => !solvedIds.has(q.id));
    const seenPool = pool.filter(q => solvedIds.has(q.id));

    let selected = [];

    if (unseenPool.length >= count) {
      // 1. Unseen questions are plenty: shuffle unseen pool and take count
      const shuffledUnseen = this.shuffleArray(unseenPool);
      selected = shuffledUnseen.slice(0, count);
    } else if (unseenPool.length > 0) {
      // 2. Unseen questions are fewer than count: take all unseen, fill remainder from seen pool
      const shuffledUnseen = this.shuffleArray(unseenPool);
      const shuffledSeen = this.shuffleArray(seenPool);
      const neededFromSeen = count - shuffledUnseen.length;
      selected = [...shuffledUnseen, ...shuffledSeen.slice(0, neededFromSeen)];
    } else {
      // 3. All questions in this pool have been solved! Reset tracking for this pool and start fresh cycle
      this.resetSolvedQuestionsForPool(pool, subject);
      const shuffledAll = this.shuffleArray(pool);
      selected = shuffledAll.slice(0, count);
    }

    // Final shuffle to guarantee the questions appear in dynamic random order (Q1~Q5)
    return this.shuffleArray(selected);
  }

  getPermutedBlockQuestions(pool, round = 1, seedKey = '') {
    if (!pool || pool.length === 0) return [];
    const questionsPerRound = 5;
    const totalRoundsPerCycle = Math.max(1, Math.floor(pool.length / questionsPerRound));
    const cycleIndex = Math.floor((round - 1) / totalRoundsPerCycle);
    const roundInCycle = (round - 1) % totalRoundsPerCycle;

    // Stable 32-bit FNV-1a hash for seedKey combined with cycleIndex
    const fullSeedStr = `${seedKey}_cycle_${cycleIndex}`;
    let h = 0x811c9dc5;
    for (let i = 0; i < fullSeedStr.length; i++) {
      h ^= fullSeedStr.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    let seed = h >>> 0;

    // Mulberry32 PRNG for deterministic permutation
    const rng = () => {
      let t = seed += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    // Seeded Fisher-Yates shuffle
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    const startIdx = roundInCycle * questionsPerRound;
    return shuffled.slice(startIdx, startIdx + questionsPerRound);
  }

  getLevelDailyQuestions(level, round = 1) {
    const bank = this.getActiveBank();
    const filtered = bank.filter(q => q.level && q.level.includes(level));
    const pool = (filtered.length >= 5) ? filtered : bank;
    return this.selectUnsolvedFirstQuestions(pool, 5, this.quizSubject, level);
  }

  getRandomQuestionsFromPool(pool, count = 1) {
    return this.selectUnsolvedFirstQuestions(pool, count, this.quizSubject);
  }

  shuffleQuestionOptions(q) {
    const copy = { ...q, options: [...q.options] };
    const originalAnswerText = copy.options[copy.answerIndex];
    for (let i = copy.options.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy.options[i], copy.options[j]] = [copy.options[j], copy.options[i]];
    }
    copy.answerIndex = copy.options.indexOf(originalAnswerText);
    return copy;
  }

  getDailyQuestions(round = 1) {
    const bank = this.getActiveBank();
    return this.selectUnsolvedFirstQuestions(bank, 5, this.quizSubject);
  }

  getRandomQuestions(count = 5) {
    const bank = this.getActiveBank();
    return this.selectUnsolvedFirstQuestions(bank, count, this.quizSubject);
  }

  renderQuizCompanionAvatar(reaction = 'idle') {
    const avatarEl = document.getElementById('quizCompanionAvatar');
    const speechEl = document.getElementById('quizCompanionSpeech');
    if (!avatarEl) return;

    const u = this.data.currentUser || { avatar: '🌸', avatarAccessories: {} };
    avatarEl.innerHTML = renderCompositeAvatar(u.avatar || '🌸', u.avatarAccessories || {}, 52, false, 'fullbody');

    // Remove existing reaction classes
    avatarEl.classList.remove('acnl-idle', 'acnl-cheer', 'acnl-shock');

    if (reaction === 'cheer') {
      avatarEl.classList.add('acnl-cheer');
      if (speechEl) {
        const cheers = [
          '정답이야! 정말 대단해! 🎉✨',
          '완벽해! 이 기세로 만점 가자! 💖',
          '우와! 맞춤법 실력 최고야! 🌟',
          '야호! 정답 보너스 팡팡! 🍃'
        ];
        speechEl.textContent = cheers[Math.floor(Math.random() * cheers.length)];
      }
    } else if (reaction === 'shock') {
      avatarEl.classList.add('acnl-shock');
      if (speechEl) {
        const shocks = [
          '앗, 아쉽지만 괜찮아! 다시 집중! 💦',
          '다음 문제에서 꼭 만회해보자! 🥺🍀',
          '설명을 꼼꼼히 읽고 넘어가자! 📖',
          '실수는 성공의 어머니! 힘내! 💪'
        ];
        speechEl.textContent = shocks[Math.floor(Math.random() * shocks.length)];
      }
    } else {
      avatarEl.classList.add('acnl-idle');
      if (speechEl) {
        const idles = [
          '오늘도 만점을 향해 힘내자! 차근차근 풀면 다 맞힐 수 있어! 🍃✨',
          '문제를 꼼꼼히 읽고 신중하게 골라봐! 🌸',
          '동물의 숲 친구가 곁에서 응원하고 있어! 🐾',
          '맞춤법 마스터를 향해 파이팅! 🍀'
        ];
        speechEl.textContent = idles[Math.floor(Math.random() * idles.length)];
      }
    }
  }

  formatConciseQuizPrompt(rawPrompt, q) {
    if (!rawPrompt) return '빈칸에 알맞은 말을 골라보세요.';
    // 1. Remove debugging question index like "(문항 #119)"
    let cleaned = rawPrompt.replace(/\s*\([문항\s]*#\d+\)/g, '').trim();

    // 2. Humanize / Concise Korean phrasing based on subject / question type
    if (this.quizSubject === 'spelling' || (q && q.standardWord)) {
      if (cleaned.includes('표준어 표기') || cleaned.includes('표준어 어휘')) {
        return '빈칸에 올바른 표준어를 골라보세요.';
      }
      if (cleaned.includes('맞춤법') || cleaned.includes('규정')) {
        return '빈칸에 알맞은 맞춤법을 골라보세요.';
      }
      return '빈칸에 들어갈 알맞은 낱말을 고르세요.';
    } else if (this.quizSubject === 'idiom' || (q && q.meaning && !q.hanjaWord && !q.englishWord)) {
      if (cleaned.includes('속담')) {
        return '빈칸에 어울리는 속담을 골라보세요.';
      }
      if (cleaned.includes('관용')) {
        return '빈칸에 알맞은 관용 표현을 고르세요.';
      }
      return '빈칸에 어울리는 속담·관용구를 고르세요.';
    } else if (this.quizSubject === 'hanja' || (q && q.hanjaWord)) {
      if (cleaned.includes('사자성어') || cleaned.includes('한자성어')) {
        return '빈칸에 알맞은 사자성어를 골라보세요.';
      }
      return '빈칸에 들어갈 한자 표기를 고르세요.';
    } else if (this.quizSubject === 'english' || (q && q.englishWord)) {
      return '빈칸에 들어갈 알맞은 영단어를 고르세요.';
    }

    // Default fallback: remove leading noisy qualifiers to keep it concise and clean
    cleaned = cleaned.replace(/^(다음\s*(문장의|글의|제시문의|영어\s*문장의)?\s*)/, '');
    cleaned = cleaned.replace(/^문맥(의\s*어법과|\s*흐름에\s*비추어|\s*상)?\s*/, '');
    if (!cleaned.startsWith('빈칸')) {
      cleaned = '빈칸에 ' + cleaned;
    }
    return cleaned;
  }

  renderCurrentQuestion() {
    if (!this.activeQuestions || !Array.isArray(this.activeQuestions) || this.activeQuestions.length === 0 ||
        typeof this.currentIndex !== 'number' || this.currentIndex < 0 || this.currentIndex >= this.activeQuestions.length ||
        !this.activeQuestions[this.currentIndex]) {
      console.warn('[Quiz] renderCurrentQuestion: Invalid question index or missing activeQuestions', this.currentIndex);
      this.clearActiveQuizSession();
      this.switchView('home');
      return;
    }
    const q = this.activeQuestions[this.currentIndex];
    const total = this.activeQuestions.length;

    // Animal Crossing fullbody quiz companion avatar
    this.renderQuizCompanionAvatar('idle');

    // Progress bar
    const progressPercent = ((this.currentIndex + 1) / total) * 100;
    document.getElementById('quizProgressFill').style.width = `${progressPercent}%`;

    // Category and combo
    document.getElementById('quizCategory').textContent = `${q.category} · ${q.level}${q.id ? ` (#${q.id})` : ''}`;
    const comboEl = document.getElementById('quizCombo');
    if (this.combo > 1) {
      comboEl.style.display = 'inline-block';
      comboEl.textContent = `🔥 ${this.combo} 콤보!`;
    } else {
      comboEl.style.display = 'none';
    }

    // 🤖 v3.8.0 AI Question Meta Bar & Zero-Cost Muse/Pickle Inline Hint Toggle
    const aiMetaBar = document.getElementById('aiQuestionMetaBar');
    if (aiMetaBar) {
      aiMetaBar.textContent = '';
      if (q.ai_meta && (q.ai_meta.assistant === 'muse' || q.ai_meta.assistant === 'pickle')) {
        aiMetaBar.style.display = 'flex';
        const makePill = (cls, text) => {
          const span = document.createElement('span');
          span.className = `ai-q-pill ${cls}`;
          span.textContent = text;
          return span;
        };
        if (q.ai_meta.set_date) {
          aiMetaBar.appendChild(makePill('ai-q-pill-date', `📅 ${q.ai_meta.set_date} AI 신작`));
        }
        const isMuse = q.ai_meta.assistant === 'muse';
        aiMetaBar.appendChild(makePill(
          isMuse ? 'ai-q-pill-muse' : 'ai-q-pill-pickle',
          isMuse ? '📘 뮤즈 출제' : '📙 피클 출제'
        ));
        const subjLabels = { spelling: '🌸 맞춤법', idiom: '🍯 속담', hanja: '📜 한자', english: '🔤 영어' };
        if (q.subject && subjLabels[q.subject]) {
          aiMetaBar.appendChild(makePill('ai-q-pill-subject', subjLabels[q.subject]));
        }
        if (q.ai_meta.verified) {
          aiMetaBar.appendChild(makePill('ai-q-pill-verified', '✓ 정답 검증 완료'));
        }
      } else {
        aiMetaBar.style.display = 'none';
      }
    }

    const museHintWrap = document.getElementById('museHintWrap');
    const museHintBody = document.getElementById('museHintBody');
    const museHintLabel = document.getElementById('museHintBtnLabel');
    const museHintChevron = document.getElementById('museHintChevron');
    const btnToggleMuseHint = document.getElementById('btnToggleMuseHint');
    if (museHintWrap && museHintBody) {
      if (q.hint && q.ai_meta && q.ai_meta.free_hint) {
        museHintWrap.style.display = 'block';
        museHintBody.style.display = 'none';
        if (btnToggleMuseHint) btnToggleMuseHint.setAttribute('aria-expanded', 'false');
        if (museHintChevron) museHintChevron.textContent = '▼';
        const asstName = q.ai_meta.assistant_label || (q.ai_meta.assistant === 'pickle' ? '피클' : '뮤즈');
        if (museHintLabel) museHintLabel.textContent = `${asstName}의 힌트 보기`;
        this.renderRichText(museHintBody, q.hint);
      } else {
        museHintWrap.style.display = 'none';
        museHintBody.style.display = 'none';
        museHintBody.textContent = '';
      }
    }

    // Sentence & Blank highlighting
    const concisePrompt = this.formatConciseQuizPrompt(q.question, q);
    document.getElementById('quizPrompt').textContent = `Q${this.currentIndex + 1}. ${concisePrompt}`;
    let sentenceHtml = q.sentence || '';

    // English Voice Bar visibility & binding
    const isEnglishQuiz = this.quizSubject === 'english' || Boolean(q.englishWord);
    const engVoiceBar = document.getElementById('englishVoiceBar');
    if (engVoiceBar) {
      if (isEnglishQuiz) {
        engVoiceBar.style.display = 'flex';
        const btnVoiceSent = document.getElementById('btnQuizVoiceSentence');
        if (btnVoiceSent) {
          btnVoiceSent.onclick = () => {
            englishVoice.speak(q.sentence || sentenceHtml, btnVoiceSent);
          };
        }
      } else {
        engVoiceBar.style.display = 'none';
      }
    }

    // Runtime guard: 4-choice questions must always use bracket blank format instead of [ A / B ]
    if (q.options && q.options.length >= 4 && /\[\s*[^\]]+\/[^\]]+\]/.test(sentenceHtml)) {
      sentenceHtml = sentenceHtml.replace(/\[\s*[^\]]+\/[^\]]+\]/g, '[ (     ) ]');
    }

    // Runtime guard: Self-heal awkward verb ending collisions if answer word ends in '다' (Prevent double ending collision)
    const ansWord = (q.options && q.options[q.answerIndex !== undefined ? q.answerIndex : 0]) || '';
    if (typeof ansWord === 'string' && ansWord.endsWith('다')) {
      sentenceHtml = sentenceHtml.replace(/\[\s*\(\s*\?*\s*\)\s*\]겠다는/g, "'[ (     ) ]'라는");
      sentenceHtml = sentenceHtml.replace(/\[\s*\(\s*\?*\s*\)\s*\]고\s+/g, "'[ (     ) ]'라며 ");
      sentenceHtml = sentenceHtml.replace(/\[\s*\(\s*\?*\s*\)\s*\]며\s+/g, "'[ (     ) ]'라며 ");
      sentenceHtml = sentenceHtml.replace(/\[\s*\(\s*\?*\s*\)\s*\]은\s+듯/g, "'[ (     ) ]'라는 듯");
      // 명사(체언) 수식 호응 가드: [ ( ? ) ] 결과/일/사람/상황 등 비문 발생 원천 방지
      sentenceHtml = sentenceHtml.replace(/\[\s*\(\s*\?*\s*\)\s*\]\s*(결과|일|사람|경우|상황|판단|선택|생각|모습)/g, "'[ (     ) ]'라는 $1");
    }

    // Runtime guard: Korean postposition (조사) spacing and batchim polish (e.g. "조달청 를 " -> "조달청을 ")
    sentenceHtml = sentenceHtml.replace(/([가-힣])\s+(을|를|이|가|은|는|과|와)([\s,\.!\?])/g, (match, prevChar, josa, nextChar) => {
      const code = prevChar.charCodeAt(0) - 0xAC00;
      if (code < 0 || code > 11171) return match;
      const hasJong = (code % 28) !== 0;
      let correctJosa = josa;
      if (josa === '을' || josa === '를') correctJosa = hasJong ? '을' : '를';
      else if (josa === '이' || josa === '가') correctJosa = hasJong ? '이' : '가';
      else if (josa === '은' || josa === '는') correctJosa = hasJong ? '은' : '는';
      else if (josa === '과' || josa === '와') correctJosa = hasJong ? '과' : '와';
      return prevChar + correctJosa + nextChar;
    });

    const sentenceBox = document.querySelector('.quiz-sentence-box');
    const sentenceEl = document.getElementById('quizSentence');
    if (q.ai_meta) {
      sentenceHtml = escapeHtml(sentenceHtml).replace(/\n/g, '<br>');
    }
    if (sentenceHtml.includes('[ (     ) ]') || sentenceHtml.includes('[ ( ? ) ]')) {
      sentenceHtml = sentenceHtml.replace(
        /\[\s*\(\s*\?*\s*\)\s*\]/g,
        `<span class="highlight quiz-blank" title="빈칸에 들어갈 알맞은 말을 고르세요">( &nbsp;?&nbsp; )</span>`
      );
    } else {
      sentenceHtml = sentenceHtml.replace(
        /\[(.*?)\]/g,
        `<span class="highlight">[ $1 ]</span>`
      );
    }
    if (sentenceBox) {
      sentenceBox.style.display = sentenceHtml.trim() ? '' : 'none';
    }
    if (sentenceEl) {
      sentenceEl.innerHTML = sentenceHtml;
    }

    // Options
    const optionsContainer = document.getElementById('quizOptions');
    optionsContainer.innerHTML = '';
    this.selectedOption = null;

    q.options.forEach((optText, idx) => {
      const safeOpt = escapeHtml(String(optText || ''));
      const btn = document.createElement('button');
      btn.className = 'option-btn';
      if (isEnglishQuiz) {
        btn.innerHTML = `
          <div class="opt-left">
            <span>${idx + 1}. ${safeOpt}</span>
            <button type="button" class="opt-speech-mini-btn" title="'${safeOpt}' 발음 듣기" data-word="${safeOpt}">🔊</button>
          </div>
          <span class="opt-icon">✨</span>
        `;
        const miniBtn = btn.querySelector('.opt-speech-mini-btn');
        if (miniBtn) {
          miniBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            englishVoice.speak(optText, miniBtn);
          });
        }
      } else {
        btn.innerHTML = `<span>${idx + 1}. ${safeOpt}</span><span class="opt-icon">✨</span>`;
      }
      btn.addEventListener('click', () => this.handleOptionSelect(idx, btn));
      optionsContainer.appendChild(btn);
    });

    // Reset Hint Box, Explanation & Next Button
    const hintBox = document.getElementById('quizHintBox');
    if (hintBox) hintBox.style.display = 'none';
    const expCard = document.getElementById('quizExplanation');
    expCard.classList.remove('active');
    const expHanjaArea = document.getElementById('expHanjaArea');
    if (expHanjaArea) expHanjaArea.style.display = 'none';
    const expEnglishArea = document.getElementById('expEnglishArea');
    if (expEnglishArea) expEnglishArea.style.display = 'none';
    const nextBtn = document.getElementById('btnQuizNext');
    nextBtn.disabled = true;
    nextBtn.textContent = (this.currentIndex === total - 1) ? '결과 확인하기 🎉' : '다음 문제로 ✨';

    this.renderShieldStatus();
    this.renderItemBar();
    this.saveActiveQuizSession();
  }

  handleOptionSelect(selectedIndex, clickedBtn) {
    if (this.selectedOption !== null) return; // already answered

    // Synchronously unlock AudioContext & SpeechSynthesis inside user gesture token (Essential for Mobile/iOS)
    sfx.unlockAudio();
    if (typeof englishVoice !== 'undefined') {
      englishVoice.warmup();
    }

    const q = this.activeQuestions[this.currentIndex];
    const isCorrect = selectedIndex === q.answerIndex;

    // Heart Second Chance Item Check
    if (!isCorrect && this.activeItemHeart) {
      this.activeItemHeart = false;
      this.selectedOption = null;
      clickedBtn.disabled = true;
      clickedBtn.style.opacity = '0.35';
      clickedBtn.querySelector('.opt-icon').textContent = '💔 1회 방어';
      sfx.wrong();
      this.showToastNotice('💖 하트 찬스 발동! 오답 1회를 무효화했습니다. 다른 선택지를 골라보세요!');
      this.renderItemBar();
      return;
    }

    this.selectedOption = selectedIndex;
    this.saveActiveQuizSession(); // v3.4.0: Preserve answered state so returning from other apps keeps result
    this.recordQuestionSolved(q.id, this.quizSubject);

    const allButtons = document.querySelectorAll('.option-btn');
    allButtons.forEach((b, i) => {
      b.disabled = true;
      if (i === q.answerIndex) {
        b.classList.add('correct');
        b.querySelector('.opt-icon').textContent = '⭕ 정답!';
      } else if (i === selectedIndex && !isCorrect) {
        b.classList.add('wrong');
        b.querySelector('.opt-icon').textContent = '❌ 오답';
      }
    });

    // Audio & Score & Round correct tracking
    if (isCorrect) {
      this.renderQuizCompanionAvatar('cheer');
      this.roundCorrectCount++;
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      let comboBonus = (this.combo - 1) * 5;
      if (this.activeItemMagnet) {
        comboBonus = (this.combo - 1) * 20; // 🧲 Combo Magnet 4x boost
      }
      this.currentScore += (20 + comboBonus);

      if (this.combo > 2) {
        sfx.combo();
      } else {
        sfx.correct();
      }

      // Remove from wrong questions if it was there
      this.data.wrongQuestions = (this.data.wrongQuestions || []).filter(item => item.id !== q.id);

      // Surprise Lucky Box drop check (approx 28% on correct answer, max 1 per round)
      if (!this.luckyBoxDroppedThisRound && Math.random() < 0.28) {
        this.luckyBoxDroppedThisRound = true;
        setTimeout(() => this.openLuckyBoxModal(), 650);
      }
    } else {
      this.renderQuizCompanionAvatar('shock');
      this.combo = 0;
      sfx.wrong();

      // Add to wrong questions notebook
      if (!this.data.wrongQuestions) this.data.wrongQuestions = [];
      if (!this.data.wrongQuestions.some(item => item.id === q.id)) {
        this.data.wrongQuestions.push(q);
      }
    }

    // Show Explanation & Dictionary
    const expCard = document.getElementById('quizExplanation');
    expCard.classList.add('active');
    const expTextEl = document.getElementById('expText');
    if (q.ai_meta || (typeof q.explanation === 'string' && (q.explanation.includes('\n') || q.explanation.includes('|') || q.explanation.includes('<br')))) {
      this.renderRichText(expTextEl, q.explanation || '', q.images || []);
    } else {
      expTextEl.textContent = q.explanation;
    }
    document.getElementById('expRule').textContent = `규정/출전: ${q.rule || q.category}`;

    // The exact word that fits into the sentence blank is the correct option choice (e.g. 활용형 '가리키고')
    const sentenceAnswerWord = (q.options && q.answerIndex !== undefined && q.options[q.answerIndex]) 
      ? q.options[q.answerIndex] 
      : (q.standardWord || q.hanjaWord || q.englishWord || '');

    // Dictionary headword / citation form (e.g. 기본형 '가리키다')
    const dictHeadword = q.standardWord || q.hanjaWord || q.englishWord || sentenceAnswerWord;

    // If sentence has a blank, fill it with the correct sentence answer word
    const blankEl = document.querySelector('.quiz-blank');
    if (blankEl) {
      blankEl.textContent = ` ${sentenceAnswerWord} `;
      blankEl.classList.add('answered');
    }

    document.getElementById('dictWord').textContent = dictHeadword;
    document.getElementById('dictPos').textContent = q.pos || (q.hanjaWord ? '한자어' : (q.englishWord ? '영단어' : '표준어'));
    document.getElementById('dictDefText').textContent = q.dictDefinition || q.meaning || q.explanation;

    // Dictionary link (Korean Standard vs English Naver)
    const dictLink = document.getElementById('expDictLink');
    if (this.quizSubject === 'english' || q.englishWord) {
      dictLink.href = q.dictLink || `https://en.dict.naver.com/#/search?query=${encodeURIComponent(dictHeadword)}`;
      dictLink.textContent = '네이버 영어사전 상세 검색 ↗';
    } else {
      dictLink.href = q.dictLink || `https://stdict.korean.go.kr/search/searchResult.do?searchKeyword=${encodeURIComponent(dictHeadword)}`;
      dictLink.textContent = '국립국어원 표준국어대사전 ↗';
    }
    dictLink.onclick = () => {
      this.trackDictionarySearch();
    };

    // Hanja specific breakdown
    const expHanjaArea = document.getElementById('expHanjaArea');
    if (expHanjaArea) {
      if (q.hanjaChars && q.hanjaChars.length > 0) {
        expHanjaArea.style.display = 'block';
        document.getElementById('hanjaWordTitle').textContent = q.hanjaWord || targetWord;
        const charsList = document.getElementById('hanjaCharsList');
        charsList.innerHTML = '';
        q.hanjaChars.forEach(c => {
          const pill = document.createElement('div');
          pill.className = 'hanja-char-pill';
          pill.innerHTML = `
            <span class="c-char">${c.char}</span>
            <span class="c-sound">${c.meaning} ${c.sound}</span>
          `;
          charsList.appendChild(pill);
        });

        document.getElementById('hanjaUsageText').textContent = q.usage || '-';
        document.getElementById('hanjaExampleText').textContent = q.exampleSentence || '-';
        const naverLink = document.getElementById('hanjaNaverLink');
        if (naverLink) {
          naverLink.href = q.naverLink || `https://hanja.dict.naver.com/search?query=${encodeURIComponent(q.hanjaWord || targetWord)}`;
        }
      } else {
        expHanjaArea.style.display = 'none';
      }
    }

    // English specific breakdown
    const expEnglishArea = document.getElementById('expEnglishArea');
    if (expEnglishArea) {
      if (q.englishWord || this.quizSubject === 'english') {
        expEnglishArea.style.display = 'block';
        document.getElementById('englishWordTitle').textContent = q.englishWord || targetWord;
        const phoneticEl = document.getElementById('englishPhonetic');
        if (phoneticEl) {
          phoneticEl.textContent = q.phonetic || '';
          phoneticEl.style.display = q.phonetic ? 'inline-block' : 'none';
        }
        document.getElementById('englishMeaning').textContent = q.meaning || q.dictDefinition || q.explanation || '-';

        // Full Sentence with target word highlighted
        const fullSentEl = document.getElementById('englishFullSentence');
        if (fullSentEl) {
          let fullSent = q.sentence || '';
          const wordToInsert = `<span class="highlight-word" style="color: #4338ca; background: #e0e7ff; padding: 2px 6px; border-radius: 6px; font-weight: 800;">${q.englishWord || targetWord}</span>`;
          if (fullSent.includes('[ (     ) ]') || fullSent.includes('[ ( ? ) ]')) {
            fullSent = fullSent.replace(/\[\s*\(\s*\?*\s*\)\s*\]/g, wordToInsert);
          } else if (fullSent.includes('[') && fullSent.includes(']')) {
            fullSent = fullSent.replace(/\[(.*?)\]/g, wordToInsert);
          }
          fullSentEl.innerHTML = fullSent;
        }

        // Sentence Translation
        const transEl = document.getElementById('englishSentenceTranslation');
        if (transEl) {
          transEl.textContent = q.sentenceTranslation || '-';
        }

        // Key Idioms
        const idiomsEl = document.getElementById('englishIdiomsText');
        if (idiomsEl) {
          idiomsEl.textContent = q.keyIdioms || '-';
        }

        // Key Grammar
        const grammarEl = document.getElementById('englishGrammarText');
        if (grammarEl) {
          grammarEl.textContent = q.grammar || q.explanation || '-';
        }

        document.getElementById('englishExampleText').textContent = q.exampleSentence || '-';
        const naverEnglishLink = document.getElementById('englishNaverLink');
        if (naverEnglishLink) {
          naverEnglishLink.href = q.dictLink || `https://en.dict.naver.com/#/search?query=${encodeURIComponent(q.englishWord || targetWord)}`;
        }

        // Voice Listeners for English Explanation
        const btnExpVoiceWord = document.getElementById('btnExpVoiceWord');
        if (btnExpVoiceWord) {
          btnExpVoiceWord.onclick = () => englishVoice.speak(q.englishWord || targetWord, btnExpVoiceWord);
        }
        const btnExpVoiceSentence = document.getElementById('btnExpVoiceSentence');
        if (btnExpVoiceSentence) {
          btnExpVoiceSentence.onclick = () => {
            const cleanSent = (document.getElementById('englishFullSentence').textContent || q.sentence || '').trim();
            englishVoice.speak(cleanSent, btnExpVoiceSentence);
          };
        }
        const btnExpVoiceExample = document.getElementById('btnExpVoiceExample');
        if (btnExpVoiceExample) {
          btnExpVoiceExample.onclick = () => {
            const cleanEx = (document.getElementById('englishExampleText').textContent || q.exampleSentence || '').trim();
            englishVoice.speak(cleanEx, btnExpVoiceExample);
          };
        }

        // Auto-play correct answer pronunciation when answered correctly (gentle delay after sfx)
        if (isCorrect) {
          englishVoice.speakAnswer(q.englishWord || targetWord, btnExpVoiceWord);
        }
      } else {
        expEnglishArea.style.display = 'none';
      }
    }

    document.getElementById('btnQuizNext').disabled = false;
    this.renderItemBar();
    this.saveActiveQuizSession();
  }

  handleNextQuestion() {
    if (typeof englishVoice !== 'undefined') {
      englishVoice.stop();
    }
    this.activeItem5050Indices = [];
    this.isHintOpen = false;
    this.currentIndex++;
    if (this.currentIndex < this.activeQuestions.length) {
      this.renderCurrentQuestion();
    } else {
      this.clearActiveQuizSession();
      this.finishQuiz();
    }
  }

  finishQuiz() {
    this.clearActiveQuizSession();
    const solvedIds = (this.activeQuestions || []).map(q => q.id);
    this.recordQuestionsSolvedBatch(solvedIds, this.quizSubject);
    sfx.fanfare();
    this.confetti.explode();

    const u = this.data.currentUser;
    const btnNextRound = document.getElementById('btnNextRound');
    const resultFailActions = document.getElementById('resultFailActions');

    // Case A: Finished Revive Quiz (1 question)
    if (this.isReviveQuiz) {
      this.isReviveQuiz = false;
      const passedRevive = this.roundCorrectCount === 1;
      const reviveMode = this.reviveMode || 'daily';
      const reviveLevel = this.reviveLevel;
      const levelPrefix = reviveMode === 'level_daily' ? `[${reviveLevel}] ` : '';

      document.getElementById('resultScore').textContent = passedRevive ? '성공 ⭕' : '실패 ❌';
      document.getElementById('resultCombo').textContent = passedRevive ? '1회' : '0회';
      document.getElementById('resultPoints').textContent = passedRevive ? '+50P' : '+0P';

      if (passedRevive) {
        u.totalPoints += 50;
        DataManager.save(this.data);
        this.renderUserProfile();

        document.getElementById('resultTitle').textContent = `💫 부활 찬스 성공!`;
        document.getElementById('resultSubtitle').textContent = `보너스 1문제를 통과하여 ${levelPrefix}라운드 ${this.currentRound} 도전 자격을 회복했습니다! 🔥`;
        document.getElementById('resultMascot').textContent = '🥳';

        if (btnNextRound) {
          btnNextRound.style.display = 'block';
          btnNextRound.textContent = `🔥 ${levelPrefix}라운드 ${this.currentRound} 다시 도전하기!`;
          btnNextRound.onclick = () => {
            if (reviveMode === 'level_daily') {
              this.startLevelDailyQuiz(reviveLevel, this.currentRound);
            } else {
              this.startQuiz('daily', this.currentRound);
            }
          };
        }
        if (resultFailActions) resultFailActions.style.display = 'none';
      } else {
        const targetRound = Math.max(1, this.currentRound - 1);
        document.getElementById('resultTitle').textContent = `부활 실패 😢`;
        document.getElementById('resultSubtitle').textContent = `아쉽지만 전단계 ${levelPrefix}라운드 ${targetRound}에서 기초를 다지고 다시 올라오세요! 💪`;
        document.getElementById('resultMascot').textContent = '🌸';

        if (btnNextRound) {
          btnNextRound.style.display = 'block';
          btnNextRound.textContent = `🔙 ${levelPrefix}라운드 ${targetRound}에서 다시 도전하기`;
          btnNextRound.onclick = () => {
            if (reviveMode === 'level_daily') {
              this.startLevelDailyQuiz(reviveLevel, targetRound);
            } else {
              this.startQuiz('daily', targetRound);
            }
          };
        }
        if (resultFailActions) resultFailActions.style.display = 'none';
      }

      this.clearActiveQuizSession();
      this.switchView('result');
      this.activeQuestions = null;
      this.clearActiveQuizSession();
      return;
    }

    // Case B: Standard Round Quiz
    const totalQuestions = (this.activeQuestions && Array.isArray(this.activeQuestions)) ? this.activeQuestions.length : 5;
    const isPerfect = this.roundCorrectCount === 5;
    const mistakes = totalQuestions - this.roundCorrectCount;
    let isRoundCleared = isPerfect;
    let shieldDefended = false;

    if (isPerfect) {
      this.perfectRoundStreak++;

      // 2 consecutive perfect rounds -> +1 shield (Max 2)
      if (this.perfectRoundStreak % 2 === 0) {
        this.shields = Math.min(2, this.shields + 1);
        localStorage.setItem('haru_game_shields', this.shields);
        this.showToastNotice(`🛡️ 2연속 만점 달성! 방패 1개를 획득했습니다! (보유: ${this.shields}/2개)`);
      }

      // 3 consecutive perfect rounds -> +300P bonus
      if (this.perfectRoundStreak % 3 === 0) {
        this.currentScore += 300;
        this.showToastNotice('👑 3연속 만점 마스터! 보너스 +300P를 획득했습니다! 🥳');
      }
    } else {
      this.perfectRoundStreak = 0;
    }

    u.totalSolved += totalQuestions;
    u.totalCorrect += this.roundCorrectCount;

    let pointsEarned = this.currentScore;
    if (this.currentRound > 1 && isRoundCleared) {
      pointsEarned += 50; // Bonus +50P for round clear
    }
    // Apply 2x booster
    if (this.pointMultiplier > 1) {
      pointsEarned *= this.pointMultiplier;
      this.showToastNotice(`⭐ 2배 부스터 적용! 총 +${pointsEarned}P 적립!`);
      this.pointMultiplier = 1;
    }
    this.activeItemMagnet = false;
    this.activeItemHeart = false;
    u.totalPoints += pointsEarned;

    const todayStr = getKSTDateString();
    if (!u.completedDates.includes(todayStr)) {
      u.completedDates.push(todayStr);
      u.streak = (u.streak || 0) + 1;
      u.lastActiveDate = todayStr;
    }

    if (this.currentRound === 1) {
      u.todayScore = Math.max(u.todayScore || 0, this.currentScore);
      if (this.quizSubject === 'idiom') {
        u.todayScoreIdiom = Math.max(u.todayScoreIdiom || 0, this.currentScore);
      } else if (this.quizSubject === 'hanja') {
        u.todayScoreHanja = Math.max(u.todayScoreHanja || 0, this.currentScore);
      } else if (this.quizSubject === 'english') {
        u.todayScoreEnglish = Math.max(u.todayScoreEnglish || 0, this.currentScore);
      } else {
        u.todayScoreSpelling = Math.max(u.todayScoreSpelling || 0, this.currentScore);
      }
    }
    if (this.quizSubject === 'idiom') {
      u.pointsIdiom = (u.pointsIdiom || 0) + pointsEarned;
    } else if (this.quizSubject === 'hanja') {
      u.pointsHanja = (u.pointsHanja || 0) + pointsEarned;
    } else if (this.quizSubject === 'english') {
      u.pointsEnglish = (u.pointsEnglish || 0) + pointsEarned;
    } else {
      u.pointsSpelling = (u.pointsSpelling || 0) + pointsEarned;
    }

    if (isRoundCleared) {
      u.maxRoundToday = Math.max(u.maxRoundToday || 1, this.currentRound);
      if (this.quizSubject === 'idiom') {
        u.maxRoundIdiom = Math.max(u.maxRoundIdiom || 1, this.currentRound);
      } else if (this.quizSubject === 'hanja') {
        u.maxRoundHanja = Math.max(u.maxRoundHanja || 1, this.currentRound);
      } else if (this.quizSubject === 'english') {
        u.maxRoundEnglish = Math.max(u.maxRoundEnglish || 1, this.currentRound);
      } else {
        u.maxRoundSpelling = Math.max(u.maxRoundSpelling || 1, this.currentRound);
      }
    }

    // Check badges
    if (isRoundCleared && !this.data.badges.includes('perfect_100')) {
      this.data.badges.push('perfect_100');
    }
    if (u.streak >= 3 && !this.data.badges.includes('streak_3')) {
      this.data.badges.push('streak_3');
    }
    if (u.streak >= 7 && !this.data.badges.includes('streak_7')) {
      this.data.badges.push('streak_7');
    }
    if (this.maxCombo >= 5 && !this.data.badges.includes('combo_master')) {
      this.data.badges.push('combo_master');
    }

    // Update peer ranking
    const me = this.data.allUsers.find(p => p.id === u.id);
    if (me) {
      me.totalPoints = u.totalPoints;
      me.streak = u.streak;
      me.todayScore = u.todayScore;
      me.maxRoundToday = u.maxRoundToday;
      if (this.quizSubject === 'idiom') {
        me.maxRoundIdiom = u.maxRoundIdiom;
        me.todayScoreIdiom = u.todayScoreIdiom;
        me.pointsIdiom = u.pointsIdiom;
      } else if (this.quizSubject === 'hanja') {
        me.maxRoundHanja = u.maxRoundHanja;
        me.todayScoreHanja = u.todayScoreHanja;
        me.pointsHanja = u.pointsHanja;
      } else if (this.quizSubject === 'english') {
        me.maxRoundEnglish = u.maxRoundEnglish;
        me.todayScoreEnglish = u.todayScoreEnglish;
        me.pointsEnglish = u.pointsEnglish;
      } else {
        me.maxRoundSpelling = u.maxRoundSpelling;
        me.todayScoreSpelling = u.todayScoreSpelling;
        me.pointsSpelling = u.pointsSpelling;
      }
    }

    DataManager.save(this.data);

    this.syncToCloud(isRoundCleared ? 'ROUND_CLEAR' : 'QUIZ_FINISH', {
      mode: this.quizSubject,
      round: this.currentRound,
      score: this.currentScore,
      pointsEarned,
      maxRoundToday: u.maxRoundToday,
      todayScore: u.todayScore
    });

    this.renderUserProfile();
    this.renderCalendarWeek();

    // Render Result Screen
    document.getElementById('resultScore').textContent = `${this.currentScore}점`;
    document.getElementById('resultCombo').textContent = `${this.maxCombo}회`;
    document.getElementById('resultPoints').textContent = `+${pointsEarned}P`;

    const btnEliminated = document.getElementById('btnEliminatedRestart');

    const isLevelDaily = this.currentMode === 'level_daily';
    const isRoundMode = this.currentMode === 'daily' || isLevelDaily;
    const btnLevelChange = document.getElementById('btnLevelChange');
    if (btnLevelChange) {
      btnLevelChange.style.display = isLevelDaily ? 'block' : 'none';
    }

    const shieldDecisionBox = document.getElementById('shieldDecisionBox');
    if (shieldDecisionBox) shieldDecisionBox.style.display = 'none';

    if (isRoundCleared && isRoundMode) {
      const modePrefix = isLevelDaily ? `[${this.selectedLevel}] ` : '';
      document.getElementById('resultTitle').textContent = shieldDefended 
        ? `🛡️ 방패 방어로 ${modePrefix}라운드 ${this.currentRound} 통과!` 
        : `🎉 ${modePrefix}라운드 ${this.currentRound} 만점 통과!`;
      document.getElementById('resultSubtitle').textContent = shieldDefended
        ? `방패가 ${mistakes}회 오답을 막아주었습니다! 다음 라운드에서 실력을 보여주세요! 🔥`
        : `5문제를 모두 맞히셨어요! 다음 라운드에 도전해 실력을 뽐내보세요! 🔥`;
      document.getElementById('resultMascot').textContent = '🥳';

      if (btnNextRound) {
        btnNextRound.style.display = 'block';
        btnNextRound.disabled = false;
        btnNextRound.textContent = `🎉 ${modePrefix}라운드 ${this.currentRound + 1} (새 5문제) 도전하기 🔥`;
        btnNextRound.onclick = () => {
          btnNextRound.disabled = true;
          this.startNextRound();
        };
      }
      if (resultFailActions) resultFailActions.style.display = 'none';
      if (btnEliminated) btnEliminated.style.display = 'none';
    } else if (isRoundMode) {
      const modePrefix = isLevelDaily ? `[${this.selectedLevel}] ` : '';

      const renderFailureActions = () => {
        if (mistakes >= 3) {
          // Complete Elimination! Drop to Round 1
          document.getElementById('resultTitle').textContent = `💥 ${modePrefix}탈락! (3문제 이상 오답)`;
          document.getElementById('resultSubtitle').textContent = `3문제 이상 틀려 탈락했습니다! 1라운드부터 다시 풀어야 합니다. 힘내서 다시 도전해보세요! 💪`;
          document.getElementById('resultMascot').textContent = '🥺';

          if (btnNextRound) btnNextRound.style.display = 'none';
          if (resultFailActions) resultFailActions.style.display = 'none';
          if (btnEliminated) {
            btnEliminated.style.display = 'block';
            btnEliminated.disabled = false;
            btnEliminated.textContent = `🔁 3문제 이상 탈락! ${modePrefix}1라운드부터 다시 풀기 🔥`;
            btnEliminated.onclick = () => {
              btnEliminated.disabled = true;
              if (isLevelDaily) {
                this.startLevelDailyQuiz(this.selectedLevel, 1);
              } else {
                this.startQuiz('daily', 1);
              }
            };
          }
        } else {
          // 1 or 2 mistakes: Give chance! (Revive or Checkpoint R-1)
          const fallbackRound = Math.max(1, this.currentRound - 1);
          document.getElementById('resultTitle').textContent = `${modePrefix}라운드 ${this.currentRound} 아쉬운 오답 (${mistakes}개) 💫`;
          document.getElementById('resultSubtitle').textContent = `2문제까지는 재도전 기회가 주어집니다! 부활 찬스 1문제를 맞히고 현재 라운드를 유지하거나, 전단계에서 다시 도전해보세요!`;
          document.getElementById('resultMascot').textContent = '🌸';

          if (btnNextRound) btnNextRound.style.display = 'none';
          if (btnEliminated) btnEliminated.style.display = 'none';
          if (resultFailActions) {
            resultFailActions.style.display = 'flex';
            const btnRevive = document.getElementById('btnReviveQuiz');
            const btnFallback = document.getElementById('btnFallbackRound');
            if (btnRevive) {
              btnRevive.disabled = false;
              btnRevive.textContent = `💫 부활 찬스: 보너스 1문제 맞추고 라운드 ${this.currentRound} 유지!`;
              btnRevive.onclick = () => {
                btnRevive.disabled = true;
                this.handleReviveQuiz();
              };
            }
            if (btnFallback) {
              btnFallback.disabled = false;
              btnFallback.textContent = `🔙 전단계 라운드 ${fallbackRound}에서 다시 도전하기`;
              btnFallback.onclick = () => {
                btnFallback.disabled = true;
                if (isLevelDaily) {
                  this.startLevelDailyQuiz(this.selectedLevel, fallbackRound);
                } else {
                  this.startQuiz('daily', fallbackRound);
                }
              };
            }
          }
        }
      };

      // Check if user has shields to defend failure!
      if (this.shields > 0) {
        document.getElementById('resultTitle').textContent = `🛡️ ${modePrefix}라운드 ${this.currentRound} 방패 사용 여부 선택`;
        document.getElementById('resultSubtitle').textContent = `오답(${mistakes}개)이 발생했습니다! 보유 중인 방패를 사용해 다음 라운드로 진출하시겠습니까?`;
        document.getElementById('resultMascot').textContent = '🛡️';

        if (btnNextRound) btnNextRound.style.display = 'none';
        if (resultFailActions) resultFailActions.style.display = 'none';
        if (btnEliminated) btnEliminated.style.display = 'none';

        if (shieldDecisionBox) {
          shieldDecisionBox.style.display = 'block';
          const countEl = document.getElementById('shieldDecisionCount');
          if (countEl) countEl.textContent = this.shields;

          const btnUse = document.getElementById('btnUseShieldDefense');
          const btnDec = document.getElementById('btnDeclineShield');

          if (btnUse) {
            btnUse.disabled = false;
            btnUse.onclick = () => {
              btnUse.disabled = true;
              this.useShield();
              isRoundCleared = true;
              shieldDefended = true;

              // Round clear bonus +50P
              pointsEarned += 50;
              u.totalPoints += 50;
              u.maxRoundToday = Math.max(u.maxRoundToday || 1, this.currentRound);
              if (this.quizSubject === 'idiom') {
                u.maxRoundIdiom = Math.max(u.maxRoundIdiom || 1, this.currentRound);
                u.pointsIdiom = (u.pointsIdiom || 0) + 50;
              } else if (this.quizSubject === 'hanja') {
                u.maxRoundHanja = Math.max(u.maxRoundHanja || 1, this.currentRound);
                u.pointsHanja = (u.pointsHanja || 0) + 50;
              } else if (this.quizSubject === 'english') {
                u.maxRoundEnglish = Math.max(u.maxRoundEnglish || 1, this.currentRound);
                u.pointsEnglish = (u.pointsEnglish || 0) + 50;
              } else {
                u.maxRoundSpelling = Math.max(u.maxRoundSpelling || 1, this.currentRound);
                u.pointsSpelling = (u.pointsSpelling || 0) + 50;
              }

              if (me) {
                me.totalPoints = u.totalPoints;
                me.maxRoundToday = u.maxRoundToday;
                if (this.quizSubject === 'idiom') { me.maxRoundIdiom = u.maxRoundIdiom; me.pointsIdiom = u.pointsIdiom; }
                else if (this.quizSubject === 'hanja') { me.maxRoundHanja = u.maxRoundHanja; me.pointsHanja = u.pointsHanja; }
                else if (this.quizSubject === 'english') { me.maxRoundEnglish = u.maxRoundEnglish; me.pointsEnglish = u.pointsEnglish; }
                else { me.maxRoundSpelling = u.maxRoundSpelling; me.pointsSpelling = u.pointsSpelling; }
              }

              DataManager.save(this.data);
              this.syncToCloud('ROUND_CLEAR', {
                mode: this.quizSubject,
                round: this.currentRound,
                score: this.currentScore,
                pointsEarned,
                maxRoundToday: u.maxRoundToday,
                todayScore: u.todayScore
              });
              this.renderUserProfile();

              shieldDecisionBox.style.display = 'none';
              document.getElementById('resultTitle').textContent = `🛡️ 방패 방어로 ${modePrefix}라운드 ${this.currentRound} 통과!`;
              document.getElementById('resultSubtitle').textContent = `방패를 사용하여 오답을 막고 다음 라운드 진출 자격을 획득했습니다! (남은 방패: ${this.shields}/2개)`;
              document.getElementById('resultMascot').textContent = '🛡️';
              document.getElementById('resultPoints').textContent = `+${pointsEarned}P`;

              if (btnNextRound) {
                btnNextRound.style.display = 'block';
                btnNextRound.disabled = false;
                btnNextRound.textContent = `🎉 ${modePrefix}라운드 ${this.currentRound + 1} (새 5문제) 도전하기 🔥`;
                btnNextRound.onclick = () => {
                  btnNextRound.disabled = true;
                  this.startNextRound();
                };
              }
              this.showToastNotice(`🛡️ 방패를 사용하여 라운드 ${this.currentRound}를 통과했습니다! (남은 방패: ${this.shields}/2개)`);
            };
          }

          if (btnDec) {
            btnDec.disabled = false;
            btnDec.onclick = () => {
              btnDec.disabled = true;
              shieldDecisionBox.style.display = 'none';
              this.showToastNotice(`🏳️ 방패를 아꼈습니다. (보유: ${this.shields}/2개)`);
              renderFailureActions();
            };
          }
        } else {
          renderFailureActions();
        }
      } else {
        renderFailureActions();
      }
    } else if (this.currentMode === 'ai_daily') {
      const setDate = this.aiDailyActiveSetDate || getKSTDateString();
      if (!Array.isArray(u.aiDailyCompletedDates)) u.aiDailyCompletedDates = [];
      const alreadyRewarded = u.aiDailyCompletedDates.includes(setDate);
      const totalQ = (this.activeQuestions && this.activeQuestions.length) || 10;
      const earnedPoints = alreadyRewarded ? 0 : Math.max(30, this.roundCorrectCount * 15);

      if (!alreadyRewarded) {
        u.aiDailyCompletedDates.push(setDate);
        u.totalPoints = (u.totalPoints || 0) + earnedPoints;
        u.todayScore = (u.todayScore || 0) + this.currentScore;
        DataManager.save(this.data);
        this.syncToCloud('AI_DAILY_CLEAR', {
          mode: 'ai_daily',
          setDate,
          correct: this.roundCorrectCount,
          total: totalQ,
          score: this.currentScore,
          pointsEarned: earnedPoints
        });
        this.renderUserProfile();
      }

      document.getElementById('resultScore').textContent = `${this.roundCorrectCount} / ${totalQ}`;
      document.getElementById('resultCombo').textContent = `${this.maxCombo} 콤보`;
      document.getElementById('resultPoints').textContent = alreadyRewarded ? '+0P (완료)' : `+${earnedPoints}P`;
      document.getElementById('resultTitle').textContent = `🤖 ${setDate} AI 신작 완료!`;
      document.getElementById('resultSubtitle').textContent = alreadyRewarded
        ? '이미 완료 보상을 받은 날짜의 AI 신작입니다. 복습까지 완벽해요!'
        : `뮤즈·피클 AI 신작 ${totalQ}문항 중 ${this.roundCorrectCount}문항 정답! +${earnedPoints}P 적립되었습니다.`;
      document.getElementById('resultMascot').textContent = '🤖';
      if (btnNextRound) btnNextRound.style.display = 'none';
      if (resultFailActions) resultFailActions.style.display = 'none';
      if (btnEliminated) btnEliminated.style.display = 'none';
    } else {
      document.getElementById('resultTitle').textContent = '오늘의 퀴즈 완료! 💕';
      document.getElementById('resultSubtitle').textContent = '꾸준히 풀다 보면 우리말과 한자 실력이 쑥쑥 자라나요!';
      document.getElementById('resultMascot').textContent = '🌸';
      if (btnNextRound) btnNextRound.style.display = 'none';
      if (resultFailActions) resultFailActions.style.display = 'none';
      if (btnEliminated) btnEliminated.style.display = 'none';
    }

    this.clearActiveQuizSession();
    this.switchView('result');
    this.activeQuestions = null;
    this.clearActiveQuizSession();
  }

  startNextRound() {
    if (this._isStartingNextRound) return;
    this._isStartingNextRound = true;
    setTimeout(() => { this._isStartingNextRound = false; }, 600);

    const nextRound = (this.currentRound || 1) + 1;
    if (this.currentMode === 'level_daily') {
      this.startLevelDailyQuiz(this.selectedLevel, nextRound);
    } else {
      this.startQuiz('daily', nextRound);
    }
  }

  fallbackRound() {
    if (this._isStartingNextRound) return;
    this._isStartingNextRound = true;
    setTimeout(() => { this._isStartingNextRound = false; }, 600);

    const prev = Math.max(1, (this.currentRound || 1) - 1);
    if (this.currentMode === 'level_daily') {
      this.startLevelDailyQuiz(this.selectedLevel, prev);
    } else {
      this.startQuiz('daily', prev);
    }
  }

  // ============================================================
  // Surprise Lucky Box Methods
  // ============================================================
  openLuckyBoxModal() {
    const modal = document.getElementById('modalLuckyBox');
    if (!modal) return;
    const rewardArea = document.getElementById('luckyBoxRewardArea');
    const btnOpen = document.getElementById('btnOpenLuckyBox');
    const btnClose = document.getElementById('btnCloseLuckyBox');

    if (rewardArea) rewardArea.style.display = 'none';
    if (btnOpen) {
      btnOpen.style.display = 'block';
      btnOpen.disabled = false;
      btnOpen.textContent = '🎁 상자 열어보기!';
    }
    if (btnClose) btnClose.style.display = 'none';

    modal.classList.add('active');
    sfx.combo();
  }

  executeLuckyBoxOpen() {
    const rewardArea = document.getElementById('luckyBoxRewardArea');
    const rewardEmoji = document.getElementById('luckyRewardEmoji');
    const rewardName = document.getElementById('luckyRewardName');
    const rewardDesc = document.getElementById('luckyRewardDesc');
    const btnOpen = document.getElementById('btnOpenLuckyBox');
    const btnClose = document.getElementById('btnCloseLuckyBox');

    // 8 possible rewards (7 items + shield)
    const pool = [
      { key: 'eraser5050', type: 'item', emoji: '🪄', name: '50:50 요술봉', desc: '오답 2개를 즉시 지워주는 요술봉 획득!' },
      { key: 'heart', type: 'item', emoji: '💖', name: '하트 수호', desc: '틀려도 1회 오답 무효화 찬스 획득!' },
      { key: 'booster2x', type: 'item', emoji: '🚀', name: '2배 로켓 부스터', desc: '라운드 클리어 포인트 2배 적립 부스터 획득!' },
      { key: 'hint', type: 'item', emoji: '🔍', name: '돋보기 힌트', desc: '정답과 어원 해설 힌트 열람권 획득!' },
      { key: 'clover', type: 'item', emoji: '🍀', name: '행운의 클로버', desc: '문제를 즉시 정답으로 통과하는 프리패스 획득!' },
      { key: 'timemachine', type: 'item', emoji: '⌛', name: '타임머신 시계', desc: '방금 고른 오답을 취소하고 시간을 되돌리는 시계 획득!' },
      { key: 'magnet', type: 'item', emoji: '🧲', name: '콤보 자석', desc: '연속 정답 시 콤보 점수를 4배로 흡수하는 자석 획득!' },
      { key: 'shield', type: 'shield', emoji: '🛡️', name: '수호 방패', desc: '라운드 실패 시 방어하여 통과시켜 주는 방패 획득! (최대 2개)' }
    ];

    const pick = pool[Math.floor(Math.random() * pool.length)];

    if (pick.type === 'shield') {
      this.shields = Math.min(2, (this.shields || 0) + 1);
      localStorage.setItem('haru_game_shields', this.shields);
    } else {
      this.items[pick.key] = (this.items[pick.key] || 0) + 1;
      const storageKey = {
        eraser5050: 'haru_item_5050',
        heart: 'haru_item_heart',
        booster2x: 'haru_item_booster',
        hint: 'haru_item_hint',
        clover: 'haru_item_clover',
        timemachine: 'haru_item_timemachine',
        magnet: 'haru_item_magnet'
      }[pick.key];
      if (storageKey) {
        localStorage.setItem(storageKey, this.items[pick.key]);
      }
    }

    if (rewardEmoji) rewardEmoji.textContent = pick.emoji;
    if (rewardName) rewardName.textContent = `${pick.emoji} ${pick.name} +1`;
    if (rewardDesc) rewardDesc.textContent = pick.desc;
    if (rewardArea) rewardArea.style.display = 'block';

    if (btnOpen) btnOpen.style.display = 'none';
    if (btnClose) btnClose.style.display = 'block';

    sfx.fanfare();
    if (this.confetti) this.confetti.explode();
    this.renderItemBar();
    this.renderShieldStatus();
    this.renderUserProfile();
    this.showToastNotice(`🎁 럭키 박스 당첨! [${pick.name}]을 획득했습니다! ✨`);
  }

  closeLuckyBoxModal() {
    const modal = document.getElementById('modalLuckyBox');
    if (modal) modal.classList.remove('active');
  }

  // ============================================================
  // Gamification & Item Mechanics (Shields, 50:50, Heart, Booster, Revive)
  // ============================================================
  useShield() {
    if (this.shields > 0) {
      this.shields--;
      localStorage.setItem('haru_game_shields', this.shields);
      this.renderShieldStatus();
      this.renderUserProfile();
      return true;
    }
    return false;
  }

  renderShieldStatus() {
    const shieldBadge = document.getElementById('quizShieldBadge');
    if (shieldBadge) {
      shieldBadge.style.display = 'inline-block';
      shieldBadge.textContent = `🛡️ ${this.shields}개`;
      shieldBadge.title = `1회 오답을 방어해 주는 방패입니다 (보유: ${this.shields}개)`;
    }
  }

  renderItemBar() {
    const btn5050 = document.getElementById('btnItem5050');
    const btnHeart = document.getElementById('btnItemHeart');
    const btnDouble = document.getElementById('btnItemDouble');
    const btnHint = document.getElementById('btnItemHint');
    const btnClover = document.getElementById('btnItemClover');
    const btnTimemachine = document.getElementById('btnItemTimemachine');
    const btnMagnet = document.getElementById('btnItemMagnet');

    const badge5050 = document.getElementById('badgeItem5050');
    const badgeHeart = document.getElementById('badgeItemHeart');
    const badgeDouble = document.getElementById('badgeItemDouble');
    const badgeHint = document.getElementById('badgeItemHint');
    const badgeClover = document.getElementById('badgeItemClover');
    const badgeTimemachine = document.getElementById('badgeItemTimemachine');
    const badgeMagnet = document.getElementById('badgeItemMagnet');

    const banner = document.getElementById('activeItemStatusBanner');

    const q = this.activeQuestions && this.activeQuestions[this.currentIndex];
    const isAnswered = this.selectedOption !== null;
    const isAnsweredWrong = isAnswered && q && this.selectedOption !== q.answerIndex;

    if (btn5050) {
      btn5050.disabled = isAnswered;
      if (badge5050) {
        badge5050.textContent = this.items.eraser5050;
        badge5050.style.background = this.items.eraser5050 <= 0 ? '#ffedd5' : '';
        badge5050.style.color = this.items.eraser5050 <= 0 ? '#c2410c' : '';
      }
    }
    if (btnHeart) {
      btnHeart.disabled = isAnswered;
      if (badgeHeart) {
        badgeHeart.textContent = this.items.heart;
        badgeHeart.style.background = this.items.heart <= 0 ? '#ffedd5' : '';
        badgeHeart.style.color = this.items.heart <= 0 ? '#c2410c' : '';
      }
      if (this.activeItemHeart) btnHeart.classList.add('active');
      else btnHeart.classList.remove('active');
    }
    if (btnDouble) {
      btnDouble.disabled = this.pointMultiplier === 2;
      if (badgeDouble) {
        badgeDouble.textContent = this.items.booster2x;
        badgeDouble.style.background = this.items.booster2x <= 0 ? '#ffedd5' : '';
        badgeDouble.style.color = this.items.booster2x <= 0 ? '#c2410c' : '';
      }
      if (this.pointMultiplier === 2) btnDouble.classList.add('active');
      else btnDouble.classList.remove('active');
    }
    if (btnHint) {
      btnHint.disabled = isAnswered;
      if (badgeHint) {
        badgeHint.textContent = this.items.hint;
        badgeHint.style.background = this.items.hint <= 0 ? '#ffedd5' : '';
        badgeHint.style.color = this.items.hint <= 0 ? '#c2410c' : '';
      }
    }
    if (btnClover) {
      btnClover.disabled = isAnswered;
      if (badgeClover) {
        badgeClover.textContent = this.items.clover;
        badgeClover.style.background = this.items.clover <= 0 ? '#ffedd5' : '';
        badgeClover.style.color = this.items.clover <= 0 ? '#c2410c' : '';
      }
    }
    if (btnTimemachine) {
      btnTimemachine.disabled = !isAnsweredWrong;
      if (badgeTimemachine) {
        badgeTimemachine.textContent = this.items.timemachine;
        badgeTimemachine.style.background = this.items.timemachine <= 0 ? '#ffedd5' : '';
        badgeTimemachine.style.color = this.items.timemachine <= 0 ? '#c2410c' : '';
      }
    }
    if (btnMagnet) {
      btnMagnet.disabled = this.activeItemMagnet;
      if (badgeMagnet) {
        badgeMagnet.textContent = this.items.magnet;
        badgeMagnet.style.background = this.items.magnet <= 0 ? '#ffedd5' : '';
        badgeMagnet.style.color = this.items.magnet <= 0 ? '#c2410c' : '';
      }
      if (this.activeItemMagnet) btnMagnet.classList.add('active');
      else btnMagnet.classList.remove('active');
    }

    // Active Item Intuitive Banner
    if (banner) {
      if (this.activeItemHeart) {
        banner.style.display = 'flex';
        banner.className = 'active-item-banner banner-heart';
        banner.innerHTML = `<span>💖</span> <span><strong>[하트 수호 발동 중]</strong> 틀려도 안심! 1회 무료 재선택 기회가 보호 중이에요!</span>`;
      } else if (this.pointMultiplier === 2) {
        banner.style.display = 'flex';
        banner.className = 'active-item-banner banner-rocket';
        banner.innerHTML = `<span>🚀</span> <span><strong>[2배 로켓 가동 중]</strong> 이번 라운드 획득 포인트가 2배로 적립됩니다!</span>`;
      } else if (this.activeItemMagnet) {
        banner.style.display = 'flex';
        banner.className = 'active-item-banner banner-magnet';
        banner.innerHTML = `<span>🧲</span> <span><strong>[콤보 자석 가동 중]</strong> 연속 정답 시 콤보 점수가 4배로 강력 흡수됩니다!</span>`;
      } else {
        banner.style.display = 'none';
      }
    }
  }

  useItem5050() {
    if (this.selectedOption !== null) return;
    if (this.items.eraser5050 <= 0) {
      this.promptQuickBuyItem('eraser5050', () => this.useItem5050());
      return;
    }
    const q = this.activeQuestions[this.currentIndex];
    const buttons = document.querySelectorAll('.option-btn');
    const wrongIndices = [];
    q.options.forEach((opt, idx) => {
      if (idx !== q.answerIndex) wrongIndices.push(idx);
    });

    wrongIndices.sort(() => 0.5 - Math.random());
    const toHide = wrongIndices.slice(0, 2);
    this.activeItem5050Indices = toHide;
    toHide.forEach(idx => {
      if (buttons[idx]) {
        buttons[idx].classList.add('erased');
        buttons[idx].innerHTML = `
          <span style="text-decoration: line-through; opacity: 0.4;">${idx + 1}. ${q.options[idx]}</span>
          <span class="opt-icon" style="font-size: 0.8rem; color: #94a3b8;">💨 뿅! 지워짐</span>
        `;
      }
    });

    this.items.eraser5050--;
    localStorage.setItem('haru_item_5050', this.items.eraser5050);
    this.renderItemBar();
    this.saveActiveQuizSession();
    sfx.correct();
    this.showToastNotice('🪄 50:50 요술봉 뿅! 오답 2개가 사라졌습니다! ✨');
  }

  useItemHeart() {
    if (this.selectedOption !== null) return;
    if (this.items.heart <= 0) {
      this.promptQuickBuyItem('heart', () => this.useItemHeart());
      return;
    }
    this.activeItemHeart = true;
    this.items.heart--;
    localStorage.setItem('haru_item_heart', this.items.heart);
    this.renderItemBar();
    this.saveActiveQuizSession();
    sfx.combo();
    this.showToastNotice('💖 하트 수호 가동! 오답을 선택해도 1회 다시 선택할 수 있습니다.');
  }

  useItemDouble() {
    if (this.pointMultiplier === 2) return;
    if (this.items.booster2x <= 0) {
      this.promptQuickBuyItem('booster2x', () => this.useItemDouble());
      return;
    }
    this.pointMultiplier = 2;
    this.items.booster2x--;
    localStorage.setItem('haru_item_booster', this.items.booster2x);
    this.renderItemBar();
    this.saveActiveQuizSession();
    sfx.fanfare();
    this.showToastNotice('🚀 2배 로켓 부스터 가동! 이번 라운드 획득 포인트가 2배로 적립됩니다!');
  }

  useItemHint() {
    if (this.selectedOption !== null) return;
    if (this.items.hint <= 0) {
      this.promptQuickBuyItem('hint', () => this.useItemHint());
      return;
    }
    const q = this.activeQuestions[this.currentIndex];
    if (!q) return;

    const hintBox = document.getElementById('quizHintBox');
    const hintText = document.getElementById('quizHintText');
    if (!hintBox || !hintText) return;

    let text = q.dictDefinition || q.meaning || q.explanation || '';
    if (q.standardWord) {
      text = `💡 <strong>[표준어 어원 힌트]</strong> '${q.standardWord}'의 올바른 맞춤법 원리를 생각해보세요!<br>${text}`;
    } else if (q.hanjaWord) {
      text = `💡 <strong>[한자 어휘 힌트]</strong> '${q.hanjaWord}'의 한자 구성과 뜻을 떠올려보세요!<br>${text}`;
    } else if (q.englishWord) {
      text = `💡 <strong>[영어 철자 힌트]</strong> 발음: <code>${q.phonetic || ''}</code> / 뜻: <strong>${q.meaning || ''}</strong><br>${text}`;
    }

    hintText.innerHTML = text;
    hintBox.style.display = 'block';
    this.isHintOpen = true;

    this.items.hint--;
    localStorage.setItem('haru_item_hint', this.items.hint);
    this.renderItemBar();
    this.saveActiveQuizSession();
    sfx.correct();
    this.showToastNotice('🔍 돋보기 힌트 오픈! 문제 해결의 실마리를 확인해보세요! ✨');
  }

  useItemClover() {
    if (this.selectedOption !== null) return;
    if (this.items.clover <= 0) {
      this.promptQuickBuyItem('clover', () => this.useItemClover());
      return;
    }
    const q = this.activeQuestions[this.currentIndex];
    if (!q) return;

    this.items.clover--;
    localStorage.setItem('haru_item_clover', this.items.clover);

    const buttons = document.querySelectorAll('.option-btn');
    const targetBtn = buttons[q.answerIndex];

    this.showToastNotice('🍀 행운의 네잎클로버 발동! 문제를 즉시 정답으로 통과합니다! ✨');
    sfx.fanfare();
    if (this.confetti) {
      this.confetti.explode();
    }

    this.handleOptionSelect(q.answerIndex, targetBtn || document.createElement('button'));
    this.renderItemBar();
    this.saveActiveQuizSession();
  }

  useItemTimemachine() {
    const q = this.activeQuestions[this.currentIndex];
    if (!q || this.selectedOption === null || this.selectedOption === q.answerIndex) return;

    if (this.items.timemachine <= 0) {
      this.promptQuickBuyItem('timemachine', () => this.useItemTimemachine());
      return;
    }

    const wrongIdx = this.selectedOption;
    this.selectedOption = null;

    // Remove from wrong notebook
    this.data.wrongQuestions = (this.data.wrongQuestions || []).filter(item => item.id !== q.id);

    // Re-enable options except the wrong one
    const buttons = document.querySelectorAll('.option-btn');
    buttons.forEach((b, i) => {
      if (i === wrongIdx) {
        b.disabled = true;
        b.classList.remove('wrong');
        b.classList.add('erased');
        b.innerHTML = `
          <span style="text-decoration: line-through; opacity: 0.4;">${i + 1}. ${q.options[i]}</span>
          <span class="opt-icon" style="font-size: 0.8rem; color: #ef4444;">❌ 되돌린 오답</span>
        `;
      } else {
        b.disabled = false;
        b.classList.remove('correct');
        b.querySelector('.opt-icon').textContent = '✨';
      }
    });

    // Hide Explanation Card
    const expCard = document.getElementById('quizExplanation');
    if (expCard) expCard.classList.remove('active');
    const expHanjaArea = document.getElementById('expHanjaArea');
    if (expHanjaArea) expHanjaArea.style.display = 'none';
    const expEnglishArea = document.getElementById('expEnglishArea');
    if (expEnglishArea) expEnglishArea.style.display = 'none';

    // Restore blank if it was filled
    const blankEl = document.querySelector('.quiz-blank');
    if (blankEl) {
      blankEl.innerHTML = `( &nbsp;?&nbsp; )`;
      blankEl.classList.remove('answered');
    }

    // Disable Next Button again
    const nextBtn = document.getElementById('btnQuizNext');
    if (nextBtn) nextBtn.disabled = true;

    this.items.timemachine--;
    localStorage.setItem('haru_item_timemachine', this.items.timemachine);
    this.renderItemBar();
    this.saveActiveQuizSession();
    sfx.combo();
    this.showToastNotice('⌛ 타임머신 가동! 방금 오답을 취소하고 시간을 되돌렸습니다. 다시 풀어보세요!');
  }

  useItemMagnet() {
    if (this.activeItemMagnet) return;
    if (this.items.magnet <= 0) {
      this.promptQuickBuyItem('magnet', () => this.useItemMagnet());
      return;
    }
    this.activeItemMagnet = true;
    this.items.magnet--;
    localStorage.setItem('haru_item_magnet', this.items.magnet);
    this.renderItemBar();
    this.saveActiveQuizSession();
    sfx.combo();
    this.showToastNotice('🧲 콤보 자석 가동! 연속 정답 시 콤보 점수를 강력 흡수합니다!');
  }

  // ============================================================
  // Point Shop & Dressing Room Mechanics
  // ============================================================
  promptQuickBuyItem(itemKey, onSuccess = null) {
    const item = ITEM_PRICES[itemKey];
    if (!item) return;

    const userPoints = this.data.currentUser.totalPoints || 0;
    if (userPoints < item.cost) {
      alert(`[${item.emoji} ${item.name}] 아이템을 구매하기 위한 포인트가 부족합니다.\n\n필요 포인트: ${item.cost} P\n현재 보유: ${userPoints} P\n\n문제를 풀어 포인트를 모아보세요! 💪`);
      return;
    }

    const confirmBuy = confirm(`[${item.emoji} ${item.name}] 아이템이 부족합니다!\n보유 포인트 ${item.cost} P로 즉시 구매하여 바로 사용하시겠습니까?\n\n💰 현재 보유: ${userPoints} P ➔ 구매 후: ${userPoints - item.cost} P`);
    if (!confirmBuy) return;

    // Deduct points
    this.data.currentUser.totalPoints -= item.cost;
    this.items[itemKey] = (this.items[itemKey] || 0) + 1;

    const storageKey = {
      eraser5050: 'haru_item_5050',
      heart: 'haru_item_heart',
      booster2x: 'haru_item_booster',
      hint: 'haru_item_hint',
      clover: 'haru_item_clover',
      timemachine: 'haru_item_timemachine',
      magnet: 'haru_item_magnet'
    }[itemKey];
    if (storageKey) {
      localStorage.setItem(storageKey, this.items[itemKey]);
    }
    DataManager.save(this.data);

    this.renderItemBar();
    this.renderUserProfile();
    this.syncUserData();

    sfx.combo();
    this.showToastNotice(`🛍️ [${item.emoji} ${item.name}] 즉시 구매 완료! (${item.cost}P 사용) ✨`);

    if (typeof onSuccess === 'function') {
      setTimeout(() => onSuccess(), 80);
    }
  }

  openShopModal(initialTab = 'items') {
    if (!this.modalShop) return;
    this.previewAccessories = { ...(this.data.currentUser.avatarAccessories || {}) };
    this.switchShopTab(initialTab);
    const ptsEl = document.getElementById('shopUserPoints');
    if (ptsEl) ptsEl.textContent = `${this.data.currentUser.totalPoints || 0} P`;
    this.modalShop.classList.add('active');
    sfx.combo();
  }

  closeShopModal() {
    if (this.modalShop) this.modalShop.classList.remove('active');
    this.previewAccessories = null;
    this.renderUserProfile();
    this.renderItemBar();
    this.renderLeaderboard(this.rankType || 'daily');

    // Ensure active view section is properly restored (Fix for blank screen bug on shop exit)
    const activeSection = document.querySelector('.view-section.active');
    if (!activeSection) {
      const targetView = (this.currentViewName && this.currentViewName !== 'undefined') ? this.currentViewName : 'home';
      this.switchView(targetView);
    }
  }

  switchShopTab(tab = 'items') {
    const tabItems = document.getElementById('tabShopItems');
    const tabAcc = document.getElementById('tabShopAccessories');
    const areaItems = document.getElementById('shopItemsArea');
    const areaAcc = document.getElementById('shopAccessoriesArea');

    if (tab === 'items') {
      if (tabItems) tabItems.classList.add('active');
      if (tabAcc) tabAcc.classList.remove('active');
      if (areaItems) areaItems.style.display = 'block';
      if (areaAcc) areaAcc.style.display = 'none';
      this.renderShopItems();
    } else {
      if (tabAcc) tabAcc.classList.add('active');
      if (tabItems) tabItems.classList.remove('active');
      if (areaAcc) areaAcc.style.display = 'block';
      if (areaItems) areaItems.style.display = 'none';
      this.renderShopAccessories();
    }
  }

  renderShopItems() {
    const grid = document.getElementById('shopItemsGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const ptsEl = document.getElementById('shopUserPoints');
    if (ptsEl) ptsEl.textContent = `${this.data.currentUser.totalPoints || 0} P`;

    const userPoints = this.data.currentUser.totalPoints || 0;

    Object.values(ITEM_PRICES).forEach(item => {
      const card = document.createElement('div');
      card.className = 'shop-card';

      let ownedText = '';
      let isMax = false;
      if (item.key === 'shield') {
        ownedText = `보유: ${this.shields || 0}/2개`;
        isMax = (this.shields || 0) >= 2;
      } else {
        ownedText = `보유: ${this.items[item.key] || 0}개`;
      }

      card.innerHTML = `
        <div class="shop-card-emoji">${item.emoji}</div>
        <div class="shop-card-name">${item.name}</div>
        <div class="shop-card-desc">${item.desc}</div>
        <div class="shop-card-price">💰 ${item.cost} P</div>
        <div style="font-size: 0.72rem; color: #64748b; margin-bottom: 8px;">${ownedText}</div>
        <button type="button" class="shop-buy-btn ${isMax ? 'disabled' : ''}">${isMax ? '최대 보유' : '구매하기'}</button>
      `;

      const buyBtn = card.querySelector('.shop-buy-btn');
      if (!isMax) {
        buyBtn.addEventListener('click', () => this.buyShopItem(item.key));
      }

      grid.appendChild(card);
    });
  }

  buyShopItem(itemKey) {
    const item = ITEM_PRICES[itemKey];
    if (!item) return;

    if (item.key === 'shield' && (this.shields || 0) >= 2) {
      alert('🛡️ 수호 방패는 최대 2개까지만 보유할 수 있습니다!');
      return;
    }

    const userPoints = this.data.currentUser.totalPoints || 0;
    if (userPoints < item.cost) {
      alert(`포인트가 부족합니다!\n필요 포인트: ${item.cost} P\n현재 보유: ${userPoints} P\n\n문제를 풀어 포인트를 모아보세요! 💪`);
      return;
    }

    this.data.currentUser.totalPoints -= item.cost;
    if (item.key === 'shield') {
      this.shields = Math.min(2, (this.shields || 0) + 1);
      localStorage.setItem('haru_game_shields', this.shields);
    } else {
      this.items[itemKey] = (this.items[itemKey] || 0) + 1;
      const storageKey = {
        eraser5050: 'haru_item_5050',
        heart: 'haru_item_heart',
        booster2x: 'haru_item_booster',
        hint: 'haru_item_hint',
        clover: 'haru_item_clover',
        timemachine: 'haru_item_timemachine',
        magnet: 'haru_item_magnet'
      }[itemKey];
      if (storageKey) localStorage.setItem(storageKey, this.items[itemKey]);
    }

    DataManager.save(this.data);
    this.renderShopItems();
    this.renderUserProfile();
    this.renderItemBar();
    this.renderShieldStatus();
    this.syncUserData();

    sfx.fanfare();
    this.showToastNotice(`🎉 [${item.emoji} ${item.name}] 구매 완료! (${item.cost}P 차감) ✨`);
  }

  renderShopAccessories() {
    const grid = document.getElementById('shopAccGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const ptsEl = document.getElementById('shopUserPoints');
    if (ptsEl) ptsEl.textContent = `${this.data.currentUser.totalPoints || 0} P`;

    // Update Live Virtual Fitting Preview in Shop
    this.renderShopAvatarPreview();

    const cat = this.currentAccCategory || 'pin';
    const list = ACCESSORY_DEFINITIONS[cat] || [];
    const ownedList = this.data.currentUser.inventoryAccessories || [];
    const equipped = this.data.currentUser.avatarAccessories || {};
    const previewId = this.previewAccessories ? this.previewAccessories[cat] : null;

    list.forEach(item => {
      const card = document.createElement('div');
      card.className = 'shop-card';
      card.dataset.itemId = item.id;
      if (item.id === previewId) {
        card.classList.add('is-previewing');
      }

      const isOwned = ownedList.includes(item.id);
      const isEquipped = equipped[cat] === item.id;

      let btnClass = 'shop-buy-btn';
      let btnText = '구매하기';

      if (isEquipped) {
        btnClass += ' unequip';
        btnText = '해제하기';
      } else if (isOwned) {
        btnClass += ' equipped';
        btnText = '착용하기';
      }

      const isMario = item.id.includes('mario') || item.id.includes('luigi') || item.id.includes('toad') || item.id.includes('peach') || item.id.includes('bowser') || item.id.includes('yoshi') || item.id.includes('wario') || item.id.includes('kamek') || item.id.includes('lakitu') || item.id.includes('donkey') || item.id.includes('daisy') || item.id.includes('goomba') || item.id.includes('koopa') || item.id.includes('chain_chomp') || item.id.includes('shyguy') || item.id.includes('boo') || item.id.includes('warp_pipe') || item.id.includes('ghost_house');

      card.innerHTML = `
        ${isMario ? '<div class="mario-badge" style="position: absolute; top: 6px; left: 6px; font-size: 0.68rem; font-weight: 800; background: #fee2e2; color: #dc2626; padding: 2px 6px; border-radius: 9999px; border: 1px solid #fca5a5; z-index: 2;">🍄 마리오</div>' : ''}
        <div class="shop-card-emoji" title="탭하여 실시간 착용 미리보기">${item.emoji}</div>
        <div class="shop-card-name">${item.name}</div>
        <div class="shop-card-desc">${item.desc}</div>
        <div class="shop-card-price">${isOwned ? '✅ 보유 중' : `💰 ${item.cost} P`}</div>
        <div class="shop-card-action-row" style="display: flex; gap: 4px; width: 100%; margin-top: 6px;">
          <button type="button" class="shop-card-preview-btn" style="flex: 1; padding: 6px; font-size: 0.76rem; font-weight: 700; color: #4338ca; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 12px; cursor: pointer;">
            👁️ 피팅
          </button>
          <button type="button" class="${btnClass}" style="flex: 1.4;">${btnText}</button>
        </div>
      `;

      // Preview button click
      const previewBtn = card.querySelector('.shop-card-preview-btn');
      if (previewBtn) {
        previewBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.previewAccessory(cat, item.id);
        });
      }

      // Action button click (buy/equip/unequip)
      const actionBtn = card.querySelector('.shop-buy-btn');
      if (actionBtn) {
        actionBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (isEquipped) {
            this.unequipAccessory(cat);
          } else if (isOwned) {
            this.equipAccessory(cat, item.id);
          } else {
            this.buyAccessory(cat, item.id);
          }
        });
      }

      // Clicking card background triggers preview
      card.addEventListener('click', () => {
        this.previewAccessory(cat, item.id);
      });

      grid.appendChild(card);
    });
  }

  renderShopAvatarPreview() {
    const previewEl = document.getElementById('shopAvatarPreview');
    if (!previewEl) return;

    if (!this.previewAccessories) {
      this.previewAccessories = { ...(this.data.currentUser.avatarAccessories || {}) };
    }

    previewEl.innerHTML = renderCompositeAvatar(
      this.data.currentUser.avatar || '🌸',
      this.previewAccessories,
      90,
      false,
      'fullbody'
    );

    const equipped = this.data.currentUser.avatarAccessories || {};
    const preview = this.previewAccessories;
    const isDifferent = Object.keys(ACCESSORY_DEFINITIONS).some(cat => (equipped[cat] || null) !== (preview[cat] || null));

    const statusEl = document.getElementById('shopPreviewStatusText');
    const resetBtn = document.getElementById('btnResetShopPreview');
    const toggleGlassesBtn = document.getElementById('btnToggleGlassesMode');

    if (isDifferent) {
      if (statusEl) {
        statusEl.innerHTML = `<span style="color: #4f46e5; font-weight: 800;">✨ 동물의 숲 2.5등신 가상 피팅 중!</span>`;
      }
      if (resetBtn) resetBtn.style.display = 'inline-flex';
    } else {
      if (statusEl) {
        statusEl.textContent = '동물의 숲 2.5등신 실시간 착용 미리보기';
      }
      if (resetBtn) resetBtn.style.display = 'none';
    }

    if (toggleGlassesBtn) {
      const currentCat = this.currentAccCategory || 'pin';
      const hasGlasses = (this.previewAccessories && this.previewAccessories.glasses) || (currentCat === 'glasses');
      if (hasGlasses) {
        toggleGlassesBtn.style.display = 'inline-flex';
        const currentMode = (this.previewAccessories && this.previewAccessories.glassesMode) || 'eyes';
        toggleGlassesBtn.innerHTML = currentMode === 'eyes'
          ? '🕶️ 머리에 얹기 ⬆️'
          : '👓 눈에 직접 쓰기 ⬇️';
      } else {
        toggleGlassesBtn.style.display = 'none';
      }
    }
  }

  toggleGlassesMode() {
    if (!this.data.currentUser.avatarAccessories) {
      this.data.currentUser.avatarAccessories = {};
    }
    const currentMode = (this.previewAccessories && this.previewAccessories.glassesMode) || this.data.currentUser.avatarAccessories.glassesMode || 'eyes';
    const nextMode = currentMode === 'eyes' ? 'head' : 'eyes';
    this.data.currentUser.avatarAccessories.glassesMode = nextMode;
    if (this.previewAccessories) {
      this.previewAccessories.glassesMode = nextMode;
    }
    DataManager.save(this.data);
    this.renderShopAvatarPreview();
    this.renderUserProfile();
    this.syncUserData();
    sfx.item();
    this.showToastNotice(nextMode === 'head' ? '🕶️ 안경을 머리 위에 얹었습니다!' : '👓 안경을 눈에 직접 착용했습니다!');
  }

  previewAccessory(category, id) {
    if (!this.previewAccessories) {
      this.previewAccessories = { ...(this.data.currentUser.avatarAccessories || {}) };
    }

    if (this.previewAccessories[category] === id) {
      const equipped = this.data.currentUser.avatarAccessories || {};
      this.previewAccessories[category] = equipped[category] || null;
    } else {
      this.previewAccessories[category] = id;
    }

    this.renderShopAvatarPreview();
    this.updateShopCardsPreviewState();
    sfx.correct();
  }

  resetShopPreview() {
    this.previewAccessories = { ...(this.data.currentUser.avatarAccessories || {}) };
    this.renderShopAvatarPreview();
    this.updateShopCardsPreviewState();
    sfx.wrong();
    this.showToastNotice('↩️ 원래 착용한 악세사리로 복원되었습니다.');
  }

  updateShopCardsPreviewState() {
    const cat = this.currentAccCategory || 'pin';
    const previewId = this.previewAccessories ? this.previewAccessories[cat] : null;
    const cards = document.querySelectorAll('#shopAccGrid .shop-card');
    cards.forEach(card => {
      const cardId = card.dataset.itemId;
      if (cardId === previewId) {
        card.classList.add('is-previewing');
      } else {
        card.classList.remove('is-previewing');
      }
    });
  }

  buyAccessory(category, id) {
    const item = findAccessoryById(id);
    if (!item) return;

    const userPoints = this.data.currentUser.totalPoints || 0;
    if (userPoints < item.cost) {
      alert(`포인트가 부족합니다!\n필요 포인트: ${item.cost} P\n현재 보유: ${userPoints} P\n\n문제를 풀어 포인트를 모아보세요! 💪`);
      return;
    }

    const confirmBuy = confirm(`[${item.emoji} ${item.name}] 악세사리를 ${item.cost} P로 구매하시겠습니까?\n\n💰 현재 보유: ${userPoints} P ➔ 구매 후: ${userPoints - item.cost} P`);
    if (!confirmBuy) return;

    this.data.currentUser.totalPoints -= item.cost;
    if (!this.data.currentUser.inventoryAccessories) {
      this.data.currentUser.inventoryAccessories = [];
    }
    this.data.currentUser.inventoryAccessories.push(id);

    // Auto-equip upon purchase
    if (!this.data.currentUser.avatarAccessories) {
      this.data.currentUser.avatarAccessories = {};
    }
    this.data.currentUser.avatarAccessories[category] = id;
    this.previewAccessories = { ...(this.data.currentUser.avatarAccessories) };

    DataManager.save(this.data);
    this.renderShopAccessories();
    this.renderUserProfile();
    this.syncUserData();

    sfx.fanfare();
    if (this.confetti) this.confetti.explode();
    this.showToastNotice(`✨ [${item.emoji} ${item.name}] 구매 및 착용 완료! (${item.cost}P 차감)`);
  }

  equipAccessory(category, id) {
    const item = findAccessoryById(id);
    if (!item) return;

    if (!this.data.currentUser.avatarAccessories) {
      this.data.currentUser.avatarAccessories = {};
    }
    this.data.currentUser.avatarAccessories[category] = id;
    this.previewAccessories = { ...(this.data.currentUser.avatarAccessories) };

    DataManager.save(this.data);
    this.renderShopAccessories();
    this.renderUserProfile();
    this.syncUserData();

    sfx.combo();
    this.showToastNotice(`👗 [${item.emoji} ${item.name}] 착용 완료!`);
  }

  unequipAccessory(category) {
    if (this.data.currentUser.avatarAccessories) {
      this.data.currentUser.avatarAccessories[category] = null;
    }
    this.previewAccessories = { ...(this.data.currentUser.avatarAccessories || {}) };

    DataManager.save(this.data);
    this.renderShopAccessories();
    this.renderUserProfile();
    this.syncUserData();

    sfx.correct();
    this.showToastNotice(`착용을 해제했습니다.`);
  }

  openAvatarZoomModal(targetUser = null) {
    if (!this.modalAvatarZoom) return;
    const u = targetUser || this.data.currentUser;
    const isMe = !targetUser || targetUser.id === this.data.currentUser.id || targetUser.name === this.data.currentUser.name;

    const titleEl = document.getElementById('avatarZoomTitle');
    if (titleEl) {
      titleEl.textContent = isMe ? '✨ 내 아바타 갤러리' : `✨ ${u.name}님의 아바타 컬렉션`;
    }

    const displayEl = document.getElementById('avatarZoomDisplay');
    if (displayEl) {
      displayEl.innerHTML = renderCompositeAvatar(u.avatar || '🌸', u.avatarAccessories || {}, 120, false, 'fullbody');
    }
    const nameEl = document.getElementById('avatarZoomName');
    if (nameEl) nameEl.textContent = u.name;
    const gradeEl = document.getElementById('avatarZoomGrade');
    if (gradeEl) gradeEl.textContent = `${u.grade || '일반'} · 🔥 ${u.streak || 1}일 연속 · 💎 ${u.totalPoints || 0}P`;

    const tagListEl = document.getElementById('avatarZoomEquippedList');
    if (tagListEl) {
      tagListEl.innerHTML = '';
      const acc = u.avatarAccessories || {};
      let equippedCount = 0;
      Object.keys(acc).forEach(cat => {
        if (acc[cat]) {
          const item = findAccessoryById(acc[cat]);
          if (item) {
            equippedCount++;
            const span = document.createElement('span');
            span.style.background = '#ede9fe';
            span.style.padding = '4px 9px';
            span.style.borderRadius = '12px';
            span.style.border = '1px solid #ddd6fe';
            span.style.fontWeight = '700';
            span.textContent = `${item.emoji} ${item.name}`;
            tagListEl.appendChild(span);
          }
        }
      });
      if (equippedCount === 0) {
        tagListEl.innerHTML = isMe
          ? '<span style="color: var(--text-sub);">착용 중인 악세사리가 없습니다. 상점에서 꾸며보세요! ✨</span>'
          : '<span style="color: var(--text-sub);">기본 아바타로 활동 중인 멋진 친구예요! 🌸</span>';
      }
    }

    const zoomShopBtn = document.getElementById('btnZoomToShop');
    if (zoomShopBtn) {
      zoomShopBtn.textContent = isMe ? '👗 내 아바타 꾸미기 & 상점' : '✨ 나도 악세사리 꾸미러 가기';
      zoomShopBtn.onclick = () => {
        this.closeAvatarZoomModal();
        this.openShopModal();
      };
    }

    this.currentZoomTargetUser = targetUser;

    const btnSendMsg = document.getElementById('btnSendUserMessage');
    const btnSendMsgText = document.getElementById('btnSendUserMessageText');
    if (btnSendMsg) {
      btnSendMsg.style.display = 'flex';
      if (isMe) {
        if (btnSendMsgText) btnSendMsgText.textContent = '💬 하루 광장 대화방 바로가기';
        btnSendMsg.onclick = (e) => {
          e.stopPropagation();
          this.closeAvatarZoomModal();
          this.openChatAppModal('square');
        };
      } else {
        if (btnSendMsgText) btnSendMsgText.textContent = `💬 ${u.name}님과 실시간 대화 & 선물하기`;
        btnSendMsg.onclick = (e) => {
          e.stopPropagation();
          this.closeAvatarZoomModal();
          this.openChatAppModal(null, u);
        };
      }
    }

    this.modalAvatarZoom.classList.add('active');
    sfx.combo();
  }

  closeAvatarZoomModal() {
    if (this.modalAvatarZoom) this.modalAvatarZoom.classList.remove('active');
  }

  // ============================================================
  // v2.9.8: 1:1 Realtime Messaging & EmojiHub API Integration
  // ============================================================

  // Local Curated Fallback Pack (Guarantees instant offline responsiveness)
  getFallbackEmojis(category) {
    const packs = {
      smileys: ['🥰', '🥳', '✨', '💖', '🌸', '⭐', '🎉', '👏', '🍀', '🥺', '😊', '😻', '🤩', '🙌', '💌', '🐰', '💕', '🌟', '🤗', '💐'],
      animals: ['🐶', '🐱', '🐰', '🐻', '🐼', '🐨', '🐯', '🦁', '🐸', '🐵', '🐧', '🐥', '🦄', '🐾', '🦋', '🐝', '🐬', '🦉', '🦊', '🐢'],
      food: ['🍰', '🍩', '🍓', '🍧', '🍪', '🍕', '🍔', '🍦', '🍎', '🍉', '☕', '🧋', '🧁', '🍬', '🍫', '🍒', '🍡', '🥞', '🥐', '🍭'],
      activities: ['🏆', '🥇', '🎯', '🚀', '👑', '🎨', '🎮', '📚', '🎈', '💯', '🔥', '🌈', '☀️', '🌙', '🪄', '🎁', '⚡', '🎪', '🏅', '🔔']
    };
    return packs[category] || packs.smileys;
  }

  // Fetch from EmojiHub Free Public API with caching
  async loadEmojiHubCategory(category) {
    const apiCategoryMap = {
      smileys: 'smileys-and-people',
      animals: 'animals-and-nature',
      food: 'food-and-drink',
      activities: 'travel-and-places'
    };
    const targetCat = apiCategoryMap[category] || 'smileys-and-people';
    const cacheKey = `haru_emojihub_${category}`;

    // 1. Check in-memory or localStorage cache first
    if (this.emojiHubCache[category] && this.emojiHubCache[category].length > 0) {
      return this.emojiHubCache[category];
    }
    try {
      const stored = localStorage.getItem(cacheKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.emojiHubCache[category] = parsed;
          return parsed;
        }
      }
    } catch (e) {}

    // 2. Fetch from EmojiHub API
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(`https://emojihub.yurace.pro/api/all/category/${targetCat}`, {
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const emojis = [];
          data.forEach(item => {
            if (item.unicode && Array.isArray(item.unicode)) {
              try {
                const char = item.unicode
                  .map(u => String.fromCodePoint(parseInt(u.replace('U+', ''), 16)))
                  .join('');
                if (char && !emojis.includes(char)) {
                  emojis.push(char);
                }
              } catch (err) {}
            }
          });

          if (emojis.length > 0) {
            // Keep top 60 emojis to keep DOM ultra-light and 60fps fast
            const trimmed = emojis.slice(0, 60);
            this.emojiHubCache[category] = trimmed;
            try {
              localStorage.setItem(cacheKey, JSON.stringify(trimmed));
            } catch (e) {}
            return trimmed;
          }
        }
      }
    } catch (e) {
      console.warn('[EmojiHub API] Network notice, using high-quality local emoji pack:', e.message);
    }

    // 3. Fallback to curated local emojis
    const fallback = this.getFallbackEmojis(category);
    this.emojiHubCache[category] = fallback;
    return fallback;
  }

  toggleEmojiPicker(forceState) {
    if (!this.emojiPickerContainer) {
      this.emojiPickerContainer = document.getElementById('emojiPickerContainer');
    }
    if (!this.btnToggleEmojiPicker) {
      this.btnToggleEmojiPicker = document.getElementById('btnToggleEmojiPicker');
    }
    if (!this.btnToggleEmojiText) {
      this.btnToggleEmojiText = document.getElementById('btnToggleEmojiText');
    }
    if (!this.emojiPickerContainer) return;

    const isCurrentlyClosed = this.emojiPickerContainer.style.display === 'none' || !this.emojiPickerContainer.style.display;
    const shouldOpen = (forceState !== undefined) ? forceState : isCurrentlyClosed;
    this.isEmojiPickerOpen = shouldOpen;

    if (shouldOpen) {
      this.emojiPickerContainer.style.display = 'block';
      if (this.btnToggleEmojiText) this.btnToggleEmojiText.textContent = '이모지 닫기 🔼';
      if (this.btnToggleEmojiPicker) this.btnToggleEmojiPicker.classList.add('active');
      this.renderEmojiPicker(this.currentEmojiCategory || 'smileys');
      setTimeout(() => {
        if (this.emojiPickerContainer) {
          this.emojiPickerContainer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 60);
      try {
        if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
      } catch (e) {}
    } else {
      this.emojiPickerContainer.style.display = 'none';
      if (this.btnToggleEmojiText) this.btnToggleEmojiText.textContent = '이모지 팩 열기 🔽';
      if (this.btnToggleEmojiPicker) this.btnToggleEmojiPicker.classList.remove('active');
      try {
        if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
      } catch (e) {}
    }
  }

  async renderEmojiPicker(category = 'smileys') {
    this.currentEmojiCategory = category;
    const grid = document.getElementById('emojiPickerGrid');
    if (!grid) return;

    // Show initial fallback fast
    const emojis = await this.loadEmojiHubCategory(category);
    grid.innerHTML = '';
    emojis.forEach(emo => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'emoji-item';
      btn.textContent = emo;
      btn.title = `이모지 ${emo} 추가`;
      btn.onclick = () => this.insertEmoji(emo);
      grid.appendChild(btn);
    });
  }

  insertEmoji(emojiChar) {
    const input = document.getElementById('msgSendInput');
    if (!input) return;

    const start = input.selectionStart || input.value.length;
    const end = input.selectionEnd || input.value.length;
    const before = input.value.substring(0, start);
    const after = input.value.substring(end);

    if ((before + emojiChar + after).length <= 200) {
      input.value = before + emojiChar + after;
      input.selectionStart = input.selectionEnd = start + emojiChar.length;
      input.focus();
      this.updateCharCount();
      try {
        if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
      } catch (e) {}
    } else {
      this.showToastNotice('최대 200자까지 작성할 수 있습니다.');
    }
  }

  updateCharCount() {
    const input = document.getElementById('msgSendInput');
    const counter = document.getElementById('msgSendCharCount');
    if (input && counter) {
      const len = input.value.length;
      counter.textContent = `${len}/200자`;
      counter.style.color = len >= 190 ? '#ef4444' : '#94a3b8';
    }
  }

  // ============================================================
  // Photo Attachment & 24h Expiry Protection Engine (v2.9.11)
  // ============================================================
  initPhotoAttachment() {
    const btnTrigger = document.getElementById('btnTriggerPhotoUpload');
    const inputPhoto = document.getElementById('msgPhotoInput');
    const btnRemove = document.getElementById('btnRemovePhoto');
    const btnCloseLightbox = document.getElementById('btnClosePhotoLightbox');

    if (btnTrigger && inputPhoto) {
      btnTrigger.addEventListener('click', () => {
        inputPhoto.value = '';
        inputPhoto.click();
      });
      inputPhoto.addEventListener('change', (e) => this.handlePhotoSelect(e));
    }
    if (btnRemove) {
      btnRemove.addEventListener('click', () => this.clearAttachedPhoto());
    }
    if (btnCloseLightbox) {
      btnCloseLightbox.addEventListener('click', () => this.closePhotoLightbox());
    }
  }

  async compressImageFile(file, maxWidth = 800, quality = 0.82) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        return reject(new Error('이미지 파일만 첨부할 수 있습니다.'));
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          let width = img.width;
          let height = img.height;
          if (width > maxWidth || height > maxWidth) {
            if (width > height) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            } else {
              width = Math.round((width * maxWidth) / height);
              height = maxWidth;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          // Force JPEG with 0.82 quality for ultra compact mobile performance
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const head = 'data:image/jpeg;base64,';
          const approxKb = Math.round(((dataUrl.length - head.length) * 3 / 4) / 1024);
          resolve({
            base64: dataUrl,
            fileName: (file.name || 'photo.jpg').replace(/\.[^/.]+$/, "") + ".jpg",
            sizeKb: Math.max(1, approxKb)
          });
        };
        img.onerror = () => reject(new Error('이미지 파일을 해석할 수 없습니다.'));
        img.src = e.target.result;
      };
      reader.onerror = () => reject(new Error('파일 읽기 오류가 발생했습니다.'));
      reader.readAsDataURL(file);
    });
  }

  async handlePhotoSelect(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      this.showToastNotice('15MB 이하의 사진만 선택할 수 있습니다.');
      e.target.value = '';
      return;
    }

    try {
      this.showToastNotice('사진 압축 최적화 중... 📸');
      const compressed = await this.compressImageFile(file, 800, 0.82);
      this.attachedPhotoData = compressed;

      const previewBox = document.getElementById('msgPhotoPreviewBox');
      const previewImg = document.getElementById('msgPhotoPreviewImg');
      const fileNameEl = document.getElementById('msgPhotoFileName');
      const sizeEl = document.getElementById('msgPhotoSize');

      if (previewImg) previewImg.src = compressed.base64;
      if (fileNameEl) fileNameEl.textContent = compressed.fileName;
      if (sizeEl) sizeEl.textContent = `${compressed.sizeKb} KB (모바일 최적화)`;
      if (previewBox) previewBox.style.display = 'flex';

      try {
        if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
      } catch (sErr) {}

      this.showToastNotice('사진이 첨부되었습니다! ⏰ 24시간 후 자동 삭제');
    } catch (err) {
      console.error('Photo select error:', err);
      this.showToastNotice(err.message || '사진 처리에 실패했습니다.');
      this.clearAttachedPhoto();
    }
  }

  clearAttachedPhoto() {
    this.attachedPhotoData = null;
    const inputPhoto = document.getElementById('msgPhotoInput');
    if (inputPhoto) inputPhoto.value = '';
    const previewBox = document.getElementById('msgPhotoPreviewBox');
    if (previewBox) previewBox.style.display = 'none';
  }

  openPhotoLightbox(photoUrl) {
    if (!photoUrl) return;
    const targetImg = document.getElementById('lightboxTargetImg');
    if (targetImg) targetImg.src = photoUrl;
    if (this.modalPhotoLightbox) this.modalPhotoLightbox.classList.add('active');
    try {
      if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
    } catch (e) {}
  }

  closePhotoLightbox() {
    if (this.modalPhotoLightbox) this.modalPhotoLightbox.classList.remove('active');
  }

  // ============================================================
  // Multi-Recipient Selection & Photo Messaging Engine (v2.9.12)
  // ============================================================
  async populateAvailableRecipients() {
    const myName = (this.data.currentUser && (this.data.currentUser.username || this.data.currentUser.name)) || '';
    const myId = (this.data.currentUser && this.data.currentUser.id) || '';
    let users = [];

    if (Array.isArray(this.data.allUsers) && this.data.allUsers.length > 0) {
      users = this.data.allUsers.filter(u => !u.isMe && u.name !== myName && u.username !== myName && (!myId || u.id !== myId));
    }

    if (users.length === 0) {
      try {
        const res = await fetch('/api/leaderboard?mode=spelling&type=round');
        if (res.ok) {
          const body = await res.json();
          if (body.success && Array.isArray(body.leaderboard)) {
            users = body.leaderboard.filter(u => u.name !== myName && u.username !== myName && (!myId || u.id !== myId));
          }
        }
      } catch (e) {}
    }

    // Deduplicate by name or username
    const map = new Map();
    users.forEach(u => {
      const key = u.username || u.name;
      if (key && !map.has(key)) {
        map.set(key, u);
      }
    });

    return Array.from(map.values());
  }

  async renderRecipientSelector(targetUser = null) {
    const grid = document.getElementById('msgRecipientSelectorGrid');
    if (!grid) return;

    const availableUsers = await this.populateAvailableRecipients();

    // If a specific targetUser is passed (e.g. clicked on ranking or reply), ensure it's selected
    if (targetUser) {
      const exists = this.selectedMessageRecipients.some(u => 
        (u.id && u.id === targetUser.id) || (u.name === targetUser.name) || (u.username && u.username === targetUser.username)
      );
      if (!exists) {
        this.selectedMessageRecipients = [targetUser];
      }
    } else if (this.selectedMessageRecipients.length === 0 && availableUsers.length > 0) {
      this.selectedMessageRecipients = [availableUsers[0]];
    }

    // If targetUser not in availableUsers, prepend
    const allOptions = [...availableUsers];
    if (targetUser && !allOptions.some(u => u.name === targetUser.name || (u.id && u.id === targetUser.id))) {
      allOptions.unshift(targetUser);
    }

    grid.innerHTML = '';
    allOptions.forEach(user => {
      const isSelected = this.selectedMessageRecipients.some(u => 
        (u.id && u.id === user.id) || (u.name === user.name) || (u.username && u.username === user.username)
      );

      const chip = document.createElement('div');
      chip.className = `msg-recipient-chip ${isSelected ? 'selected' : ''}`;

      const miniAvatarHtml = renderCompositeAvatar(user.avatar || '🌸', user.avatarAccessories || {}, 24, false, 'compact');

      chip.innerHTML = `
        <span class="recipient-chip-check">${isSelected ? '✓' : ''}</span>
        <div class="recipient-chip-avatar">${miniAvatarHtml}</div>
        <span class="recipient-chip-name">${escapeHtml(user.name)}</span>
        <span class="recipient-chip-grade">${escapeHtml(user.grade || '친구')}</span>
      `;

      chip.onclick = () => this.toggleRecipientSelection(user);
      grid.appendChild(chip);
    });

    this.updateRecipientSelectionUI(allOptions);
  }

  toggleRecipientSelection(user) {
    const idx = this.selectedMessageRecipients.findIndex(u => 
      (u.id && u.id === user.id) || (u.name === user.name) || (u.username && u.username === user.username)
    );

    if (idx >= 0) {
      if (this.selectedMessageRecipients.length === 1) {
        this.showToastNotice('최소 1명 이상의 받는 친구를 선택해야 합니다. 👥');
        return;
      }
      this.selectedMessageRecipients.splice(idx, 1);
    } else {
      this.selectedMessageRecipients.push(user);
    }

    this.renderRecipientSelector();
    try {
      if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
    } catch (e) {}
  }

  async toggleSelectAllRecipients() {
    const availableUsers = await this.populateAvailableRecipients();
    if (!availableUsers || availableUsers.length === 0) return;

    if (this.selectedMessageRecipients.length === availableUsers.length) {
      // All selected -> keep only 1
      this.selectedMessageRecipients = [availableUsers[0]];
      this.showToastNotice('선택을 초기화했습니다. (1명 선택)');
    } else {
      // Select all
      this.selectedMessageRecipients = [...availableUsers];
      this.showToastNotice(`모든 친구(${availableUsers.length}명)를 모두 선택했습니다! 👥✨`);
    }

    this.renderRecipientSelector();
    try {
      if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
    } catch (e) {}
  }

  updateRecipientSelectionUI(availableUsers = []) {
    const count = this.selectedMessageRecipients.length;
    const badge = document.getElementById('msgSelectedCountBadge');
    const titleEl = document.getElementById('msgSendTargetTitle');
    const btnSelectAll = document.getElementById('btnToggleSelectAllRecipients');

    if (badge) {
      badge.textContent = `${count}명 선택됨`;
    }

    if (btnSelectAll && availableUsers.length > 0) {
      btnSelectAll.textContent = (count === availableUsers.length) ? '선택 해제' : '전체 선택';
    }

    if (titleEl) {
      if (count === 1) {
        titleEl.textContent = `${this.selectedMessageRecipients[0].name}님에게 응원 메시지 보내기`;
      } else if (count > 1) {
        titleEl.textContent = `${this.selectedMessageRecipients[0].name}님 외 ${count - 1}명에게 응원 메시지 보내기`;
      } else {
        titleEl.textContent = '친구들에게 응원 메시지 보내기';
      }
    }

    // Profile card update
    const profileCard = document.getElementById('msgSendTargetProfileCard');
    const nameEl = document.getElementById('msgSendTargetName');
    const gradeEl = document.getElementById('msgSendTargetGrade');
    const avatarEl = document.getElementById('msgSendTargetAvatar');

    if (count === 1) {
      const u = this.selectedMessageRecipients[0];
      if (profileCard) profileCard.style.display = 'flex';
      if (nameEl) nameEl.textContent = u.name;
      if (gradeEl) gradeEl.textContent = `${u.grade || '일반'} · 💎 ${(u.totalPoints || 0).toLocaleString()}P`;
      if (avatarEl) {
        avatarEl.innerHTML = renderCompositeAvatar(u.avatar || '🌸', u.avatarAccessories || {}, 52, false, 'compact');
      }
    } else if (count > 1) {
      if (profileCard) profileCard.style.display = 'flex';
      if (nameEl) nameEl.textContent = `${this.selectedMessageRecipients[0].name}님 외 ${count - 1}명 (총 ${count}명)`;
      const names = this.selectedMessageRecipients.map(u => u.name).join(', ');
      if (gradeEl) gradeEl.textContent = `받는 친구들: ${names}`;
      if (avatarEl) {
        avatarEl.innerHTML = `<div style="font-size: 2rem; display:flex; align-items:center; justify-content:center; width:100%; height:100%;">👥</div>`;
      }
    }
  }

  async openSendMessageModal(targetUser = null) {
    this.messageTargetUser = targetUser;
    this.clearAttachedPhoto();

    const inputEl = document.getElementById('msgSendInput');
    if (inputEl) {
      inputEl.value = '';
      this.updateCharCount();
    }

    // Toggle guest notice banner inside send message modal
    const guestNotice = document.getElementById('msgGuestNoticeBanner');
    if (guestNotice) {
      guestNotice.style.display = (!this.cloudToken || !this.data.currentUser || this.data.currentUser.isGuest) ? 'block' : 'none';
    }

    // Start with emoji picker cleanly closed for maximum screen space & instant send button visibility
    this.toggleEmojiPicker(false);
    if (this.messageModalScrollBody) this.messageModalScrollBody.scrollTop = 0;

    // Render multi-recipient selector
    await this.renderRecipientSelector(targetUser);

    if (this.modalSendMessage) this.modalSendMessage.classList.add('active');
    sfx.combo();
  }

  closeSendMessageModal() {
    if (this.modalSendMessage) this.modalSendMessage.classList.remove('active');
    this.clearAttachedPhoto();
    this.toggleEmojiPicker(false);
  }

  async submitSendMessage() {
    if (!this.selectedMessageRecipients || this.selectedMessageRecipients.length === 0) {
      this.showToastNotice('받는 친구를 1명 이상 선택해 주세요! 👥');
      return;
    }

    const inputEl = document.getElementById('msgSendInput');
    const content = inputEl ? inputEl.value.trim() : '';

    if (!content && !this.attachedPhotoData) {
      this.showToastNotice('메시지 내용이나 사진을 입력해 주세요! 💌');
      if (inputEl) inputEl.focus();
      return;
    }

    // Ensure cloud token is available
    if (!this.cloudToken) {
      this.cloudToken = localStorage.getItem('haru_cloud_token') || '';
    }
    if (!this.cloudToken || !this.data.currentUser || this.data.currentUser.isGuest) {
      this.pendingMessageToSend = {
        recipients: [...this.selectedMessageRecipients],
        content: content,
        photoData: this.attachedPhotoData,
        targetUser: this.messageTargetUser
      };
      this.showToastNotice('응원 메시지를 전송하려면 3초 간편 로그인이 필요해요! 🔑');
      this.openAuthModal('login');
      return;
    }

    const btnSubmit = document.getElementById('btnSubmitSendMessage');
    if (btnSubmit) {
      btnSubmit.disabled = true;
      btnSubmit.innerHTML = '전송 중... 🚀';
    }

    let photoUrl = null;
    let photoExpiresAt = null;

    // 1. Upload attached photo if present
    if (this.attachedPhotoData) {
      if (btnSubmit) btnSubmit.innerHTML = '사진 업로드 중... 📸';
      try {
        const uploadRes = await fetch('/api/messages/upload-photo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.cloudToken}`
          },
          body: JSON.stringify({
            token: this.cloudToken,
            imageBase64: this.attachedPhotoData.base64,
            fileName: this.attachedPhotoData.fileName
          })
        });
        const uploadData = await uploadRes.json();
        if (!uploadRes.ok || !uploadData.success) {
          throw new Error(uploadData.message || '사진 업로드에 실패했습니다.');
        }
        photoUrl = uploadData.photoUrl;
        photoExpiresAt = uploadData.expiresAt;
      } catch (uploadErr) {
        console.error('Photo upload error:', uploadErr);
        this.showToastNotice(uploadErr.message || '사진 업로드 중 오류가 발생했습니다.');
        if (btnSubmit) {
          btnSubmit.disabled = false;
          btnSubmit.innerHTML = '💌 메시지 전송';
        }
        return;
      }
    }

    if (btnSubmit) btnSubmit.innerHTML = '메시지 전송 중... 🚀';

    try {
      const res = await fetch('/api/messages/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.cloudToken}`
        },
        body: JSON.stringify({
          token: this.cloudToken,
          recipients: this.selectedMessageRecipients.map(u => ({
            name: u.name,
            username: u.username || u.name,
            id: u.id
          })),
          content: content,
          photoUrl: photoUrl,
          photoExpiresAt: photoExpiresAt
        })
      });

      let data = null;
      try {
        data = await res.json();
      } catch (jsonErr) {
        console.warn('JSON parse error from /api/messages/send:', jsonErr);
      }

      if (res.ok && data && data.success) {
        try {
          if (typeof sfx !== 'undefined' && typeof sfx.applause === 'function') {
            sfx.applause();
          } else if (typeof sfx !== 'undefined' && typeof sfx.fanfare === 'function') {
            sfx.fanfare();
          }
        } catch (sfxErr) {}

        this.clearAttachedPhoto();
        this.closeSendMessageModal();

        const count = this.selectedMessageRecipients.length;
        const firstName = this.selectedMessageRecipients[0].name;
        const toastMsg = photoUrl
          ? (count > 1
              ? `💌 ${firstName}님 외 ${count - 1}명에게 메시지와 사진을 모두 보냈어요! (24시간 후 자동 삭제)`
              : `💌 ${firstName}님에게 메시지와 사진을 전달했어요! (24시간 후 자동 삭제)`)
          : (count > 1
              ? `💌 ${firstName}님 외 ${count - 1}명에게 응원 메시지를 모두 전달했어요! ✨`
              : `💌 ${firstName}님에게 응원 메시지를 성공적으로 전달했어요! ✨`);
        this.showToastNotice(toastMsg);

        try {
          if (this.confetti && typeof this.confetti.explode === 'function') {
            this.confetti.explode();
          }
        } catch (cErr) {}
      } else {
        const errorMsg = (data && data.message) ? data.message : `서버 오류 (HTTP ${res.status})`;
        this.showToastNotice(errorMsg);
      }
    } catch (e) {
      console.error('Send message error:', e);
      this.showToastNotice('통신 오류로 메시지를 전송하지 못했습니다.');
    } finally {
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = '💌 메시지 전송';
      }
    }
  }

  // Polling Engine for Real-time Message Alert
  startMessagePolling() {
    if (this.messagePollingTimer) clearInterval(this.messagePollingTimer);

    // Initial check
    this.checkUnreadMessages();

    // Poll every 3.5s when active tab is visible
    this.messagePollingTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' && this.cloudToken) {
        this.checkUnreadMessages();
      }
    }, 3500);
  }

  stopMessagePolling() {
    if (this.messagePollingTimer) {
      clearInterval(this.messagePollingTimer);
      this.messagePollingTimer = null;
    }
  }

  async checkUnreadMessages() {
    if (!this.cloudToken) return;

    try {
      const res = await fetch(`/api/messages/check?token=${encodeURIComponent(this.cloudToken)}`, {
        headers: {
          'Authorization': `Bearer ${this.cloudToken}`
        }
      });
      if (!res.ok) return;

      const data = await res.json();
      if (data.success) {
        const badge = document.getElementById('inboxUnreadBadge');
        if (badge) {
          if (data.unreadCount > 0) {
            badge.textContent = data.unreadCount > 9 ? '9+' : data.unreadCount;
            badge.style.display = 'block';
          } else {
            badge.style.display = 'none';
          }
        }

        // Check if there are newly arrived unread messages that haven't been shown in a popup
        if (data.messages && data.messages.length > 0) {
          const fresh = data.messages.filter(m => !this.shownMessageIds.has(m.id));
          if (fresh.length > 0) {
            const latestMsg = fresh[fresh.length - 1];
            this.shownMessageIds.add(latestMsg.id);
            this.openIncomingMessageModal(latestMsg);
          }
        }
      }
    } catch (e) {
      // Quiet fail in background
    }
  }

  openIncomingMessageModal(msg) {
    if (!this.modalIncomingMessage || !msg) return;

    this.activeIncomingMessage = msg;
    const isBattle = (msg.type === 'battle_invite' || Boolean(msg.battleRoomId));

    const titleEl = this.modalIncomingMessage.querySelector('.modal-title');
    const nameEl = document.getElementById('incomingSenderName');
    const timeEl = document.getElementById('incomingTime');
    const contentEl = document.getElementById('incomingContent');
    const avatarEl = document.getElementById('incomingSenderAvatar');
    const photoContainer = document.getElementById('incomingPhotoContainer');
    const photoImg = document.getElementById('incomingPhotoImg');
    const photoExpiredBox = document.getElementById('incomingPhotoExpiredBox');
    const replyBtn = document.getElementById('btnReplyIncomingMessage');

    if (titleEl) {
      titleEl.innerHTML = isBattle ? '⚔️ 퀴즈대결 도전장 도착!' : '💬 새 대화 메시지 도착!';
    }
    if (replyBtn) {
      if (isBattle) {
        replyBtn.innerHTML = '🔥 퀴즈대결방 바로 입장하기';
        replyBtn.style.background = 'linear-gradient(135deg, #f59e0b 0%, #ec4899 100%)';
        replyBtn.style.boxShadow = '0 4px 14px rgba(245, 158, 11, 0.35)';
      } else {
        replyBtn.innerHTML = '💬 대화창으로 이동';
        replyBtn.style.background = 'linear-gradient(135deg, #ec4899, #8b5cf6)';
        replyBtn.style.boxShadow = 'none';
      }
    }

    if (nameEl) nameEl.textContent = msg.fromName || '친구';
    if (timeEl) timeEl.textContent = msg.kstTime ? `${msg.kstTime.split(' ')[1] || msg.kstTime} 도착` : '방금 전';
    if (contentEl) {
      if (isBattle) {
        contentEl.innerHTML = `
          <div style="font-weight: 800; font-size: 0.98rem; color: #9d174d; margin-bottom: 6px;">
            ${escapeHtml(msg.content || '실시간 퀴즈대결에 도전했습니다!')}
          </div>
          <div style="display: flex; gap: 6px; justify-content: center; flex-wrap: wrap;">
            <span style="background: #fdf2f8; border: 1px solid #fbcfe8; color: #db2777; font-size: 0.75rem; font-weight: 700; padding: 3px 8px; border-radius: 10px;">
              📚 ${escapeHtml(msg.battleSubject || '우리말 맞춤법')}
            </span>
            <span style="background: #eff6ff; border: 1px solid #bfdbfe; color: #2563eb; font-size: 0.75rem; font-weight: 700; padding: 3px 8px; border-radius: 10px;">
              ⚡ ${Number(msg.battleQuestionCount) || 5}문제
            </span>
          </div>
        `;
      } else {
        contentEl.textContent = msg.content || '';
      }
    }
    if (avatarEl) {
      avatarEl.innerHTML = renderCompositeAvatar(msg.fromAvatar || '🌸', msg.fromAccessories || {}, 58, false, 'compact');
    }

    if (photoContainer && photoImg) {
      if (msg.photoUrl && !msg.photoExpired) {
        photoImg.src = msg.photoUrl;
        photoImg.onclick = () => this.openPhotoLightbox(msg.photoUrl);
        photoContainer.style.display = 'block';
        if (photoExpiredBox) photoExpiredBox.style.display = 'none';
      } else if (msg.photoExpired) {
        photoContainer.style.display = 'none';
        if (photoExpiredBox) photoExpiredBox.style.display = 'block';
      } else {
        photoContainer.style.display = 'none';
        if (photoExpiredBox) photoExpiredBox.style.display = 'none';
      }
    }

    const cardEl = this.modalIncomingMessage.querySelector('.incoming-msg-card');
    if (cardEl) {
      cardEl.style.cursor = 'pointer';
      cardEl.title = isBattle ? '탭하여 퀴즈대결방 바로 입장 🔥' : '탭하여 대화창으로 이동 💬';
      cardEl.onclick = (e) => {
        if (e.target && e.target.id === 'incomingPhotoImg') return;
        this.replyToIncomingMessage();
      };
    }

    this.modalIncomingMessage.classList.add('active');
    try {
      if (typeof sfx !== 'undefined' && typeof sfx.applause === 'function') {
        sfx.applause();
      } else if (typeof sfx !== 'undefined' && typeof sfx.fanfare === 'function') {
        sfx.fanfare();
      }
    } catch (sErr) {}

    try {
      if (this.confetti && typeof this.confetti.explode === 'function') {
        this.confetti.explode();
      }
    } catch (cErr) {}
  }

  async closeIncomingMessageModal(markRead = true) {
    if (this.modalIncomingMessage) this.modalIncomingMessage.classList.remove('active');

    if (markRead && this.activeIncomingMessage && this.cloudToken) {
      try {
        await fetch('/api/messages/read', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.cloudToken}`
          },
          body: JSON.stringify({
            token: this.cloudToken,
            messageId: this.activeIncomingMessage.id
          })
        });
        this.checkUnreadMessages();
      } catch (e) {}
    }
  }

  replyToIncomingMessage() {
    const msg = this.activeIncomingMessage;
    this.closeIncomingMessageModal(true);

    if (msg) {
      const isBattle = (msg.type === 'battle_invite' || Boolean(msg.battleRoomId));
      if (isBattle && msg.battleRoomId) {
        // v3.7.2: 퀴즈대결 초대는 일반 대화방이 아니라 즉시 퀴즈대결방으로 다이렉트 직행!
        console.log('[Battle Nav] Direct Entering Battle Room from incoming popup:', msg.battleRoomId);
        setTimeout(() => {
          if (this.chatAppModal && this.chatAppModal.style.display !== 'none') {
            this.closeChatAppModal();
          }
          this.enterBattleRoom(msg.battleRoomId);
        }, 120);
        return;
      }

      const senderUser = {
        name: msg.fromName || msg.fromUsername,
        username: msg.fromUsername,
        avatar: msg.fromAvatar,
        avatarAccessories: msg.fromAccessories || {},
        grade: '친구'
      };
      setTimeout(() => {
        // v3.5.2: 알림 팝업에서 이동 시 쪽지창이 아닌 실시간 대화창(채팅창)으로 직행!
        this.openChatAppModal();
        this.enterChatRoom(null, senderUser);
      }, 150);
    }
  }

  async openInboxModal(tab = 'all') {
    if (this.modalInbox) this.modalInbox.classList.add('active');
    sfx.combo();
    this.updatePushNotificationUI();

    if (!this.cloudToken) {
      this.renderGuestInbox();
      return;
    }

    await this.fetchAndRenderInbox(tab);
  }

  renderGuestInbox() {
    const container = document.getElementById('inboxListContainer');
    if (!container) return;

    container.innerHTML = `
      <div class="inbox-guest-card" style="text-align: center; padding: 26px 16px; background: linear-gradient(135deg, #fdf4ff, #ede9fe); border-radius: 18px; border: 1.5px solid #e9d5ff; margin: 10px 0;">
        <div style="font-size: 2.4rem; margin-bottom: 8px;">📬✨</div>
        <div style="font-weight: 800; font-size: 1.05rem; color: #581c87; margin-bottom: 6px;">나의 응원 메시지 보관함</div>
        <div style="font-size: 0.84rem; color: #6b21a8; line-height: 1.5; margin-bottom: 16px;">
          친구들과 따뜻한 응원 메시지와 귀여운 사진을 실시간으로 주고받아 보세요!<br>
          간편 로그인으로 내 보관함과 친구 목록을 즉시 확인할 수 있습니다.
        </div>
        <div style="display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;">
          <button id="btnGuestInboxLogin" type="button" class="main-action-btn" style="background: linear-gradient(135deg, #8b5cf6, #6366f1); color: white; padding: 10px 18px; border-radius: 14px; font-weight: 800; font-size: 0.88rem; cursor: pointer; border: none; box-shadow: 0 4px 12px rgba(139,92,246,0.3);">
            🔑 3초 간편 로그인하기
          </button>
          <button id="btnGuestInboxCompose" type="button" class="sub-action-btn" style="background: white; color: #7c3aed; border: 1.5px solid #c084fc; padding: 10px 18px; border-radius: 14px; font-weight: 800; font-size: 0.88rem; cursor: pointer;">
            💌 친구에게 메시지 보내기
          </button>
        </div>
      </div>
    `;

    const btnLogin = document.getElementById('btnGuestInboxLogin');
    if (btnLogin) {
      btnLogin.addEventListener('click', () => {
        this.closeInboxModal();
        this.openAuthModal('login');
      });
    }

    const btnCompose = document.getElementById('btnGuestInboxCompose');
    if (btnCompose) {
      btnCompose.addEventListener('click', () => {
        this.closeInboxModal();
        this.openSendMessageModal();
      });
    }
  }

  closeInboxModal() {
    if (this.modalInbox) this.modalInbox.classList.remove('active');
  }

  async fetchAndRenderInbox(tab = 'all') {
    const container = document.getElementById('inboxListContainer');
    if (!container) return;

    container.innerHTML = '<div style="text-align:center; padding: 24px; color: #94a3b8;">메시지 불러오는 중... 💌</div>';

    try {
      const res = await fetch(`/api/messages/inbox?token=${encodeURIComponent(this.cloudToken)}`, {
        headers: { 'Authorization': `Bearer ${this.cloudToken}` }
      });
      const data = await res.json();

      if (data.success) {
        this.cachedInboxMessages = data.messages || [];
        this.renderInboxList(tab);

        // Mark all as read when opening inbox
        fetch('/api/messages/read', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.cloudToken}`
          },
          body: JSON.stringify({ token: this.cloudToken, all: true })
        }).then(() => this.checkUnreadMessages());
      } else {
        container.innerHTML = `<div style="text-align:center; padding: 20px; color: #f43f5e;">${data.message || '메시지를 불러올 수 없습니다.'}</div>`;
      }
    } catch (e) {
      container.innerHTML = '<div style="text-align:center; padding: 20px; color: #f43f5e;">네트워크 오류가 발생했습니다.</div>';
    }
  }

  renderInboxList(tab = 'all') {
    const container = document.getElementById('inboxListContainer');
    if (!container) return;

    const myName = (this.data.currentUser && (this.data.currentUser.username || this.data.currentUser.name)) || '';
    let filtered = this.cachedInboxMessages;

    if (tab === 'received') {
      filtered = filtered.filter(m => m.toUsername === myName || m.toName === myName);
    } else if (tab === 'sent') {
      filtered = filtered.filter(m => m.fromUsername === myName || m.fromName === myName);
    }

    if (!filtered || filtered.length === 0) {
      container.innerHTML = `
        <div class="inbox-empty-banner" style="text-align: center; padding: 28px 16px;">
          <div class="inbox-empty-icon" style="font-size: 2.2rem; margin-bottom: 8px;">📬✨</div>
          <div class="inbox-empty-text" style="font-size: 0.88rem; color: #64748b; line-height: 1.5; margin-bottom: 14px;">
            ${tab === 'sent' ? '아직 보낸 메시지가 없습니다.' : '도착한 응원 메시지가 아직 없습니다.'}<br>
            친구들에게 따뜻한 첫 응원 메시지를 보내보세요! 💌
          </div>
          <button id="btnEmptyInboxCompose" class="main-action-btn" type="button" style="background: linear-gradient(135deg, #ec4899, #8b5cf6); color: white; padding: 10px 18px; border-radius: 14px; font-weight: 800; font-size: 0.88rem; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; border: none; box-shadow: 0 4px 12px rgba(236,72,153,0.3);">
            💌 친구에게 응원 메시지 보내기
          </button>
        </div>
      `;
      const btnEmptyCompose = document.getElementById('btnEmptyInboxCompose');
      if (btnEmptyCompose) {
        btnEmptyCompose.addEventListener('click', () => {
          this.closeInboxModal();
          this.openSendMessageModal();
        });
      }
      return;
    }

    container.innerHTML = '';
    filtered.forEach(m => {
      const isReceived = (m.toUsername === myName || m.toName === myName);
      const card = document.createElement('div');
      card.className = `inbox-item-card ${(!m.read && isReceived) ? 'unread' : ''}`;

      const avatarHtml = renderCompositeAvatar(
        isReceived ? (m.fromAvatar || '🌸') : (m.toAvatar || '🌸'),
        isReceived ? (m.fromAccessories || {}) : {},
        42, false, 'compact'
      );

      let photoSnippet = '';
      if (m.photoUrl && !m.photoExpired) {
        photoSnippet = `
          <div class="inbox-card-photo-box" role="button" tabindex="0" title="사진 크게 보기">
            <img src="${m.photoUrl}" class="inbox-card-photo-thumb" alt="사진">
            <span class="inbox-card-photo-badge">📷 사진 보기 (24시간 만료)</span>
          </div>
        `;
      } else if (m.photoExpired) {
        photoSnippet = `<div class="inbox-card-photo-expired">⏳ 24시간이 경과하여 자동 삭제된 사진입니다</div>`;
      }

      const isBattle = (m.type === 'battle_invite' || Boolean(m.battleRoomId));
      let actionBtnHtml = '';
      if (isReceived) {
        if (isBattle && m.battleRoomId) {
          actionBtnHtml = `<button type="button" class="inbox-card-reply-btn btn-inbox-battle-enter" style="background: linear-gradient(135deg, #f59e0b, #ec4899); color: white; border: none; font-weight: 800; box-shadow: 0 4px 10px rgba(245,158,11,0.3);">🔥 퀴즈대결 바로 입장</button>`;
        } else {
          actionBtnHtml = `<button type="button" class="inbox-card-reply-btn">💌 답신 보내기</button>`;
        }
      }

      card.innerHTML = `
        <div class="inbox-card-avatar" style="width: 42px; height: 42px;">${avatarHtml}</div>
        <div class="inbox-card-meta">
          <div class="inbox-card-header">
            <span class="inbox-card-name">${isReceived ? (isBattle ? `⚔️ 대결 신청: ${escapeHtml(m.fromName)}` : `💌 보낸이: ${escapeHtml(m.fromName)}`) : `📤 받는이: ${escapeHtml(m.toName)}`}</span>
            <span class="inbox-card-time">${escapeHtml(m.kstTime || '')}</span>
          </div>
          <div class="inbox-card-body">${escapeHtml(m.content)}</div>
          ${photoSnippet}
          ${actionBtnHtml}
        </div>
      `;

      if (m.photoUrl && !m.photoExpired) {
        const photoBox = card.querySelector('.inbox-card-photo-box');
        if (photoBox) {
          photoBox.addEventListener('click', () => {
            this.openPhotoLightbox(m.photoUrl);
          });
        }
      }

      if (isReceived) {
        const replyBtn = card.querySelector('.inbox-card-reply-btn');
        if (replyBtn) {
          if (isBattle && m.battleRoomId) {
            replyBtn.onclick = () => {
              this.closeInboxModal();
              this.enterBattleRoom(m.battleRoomId);
            };
          } else {
            replyBtn.onclick = () => {
              this.closeInboxModal();
              this.openChatAppModal();
              this.enterChatRoom(null, {
                name: m.fromName || m.fromUsername,
                username: m.fromUsername,
                avatar: m.fromAvatar,
                avatarAccessories: m.fromAccessories || {},
                grade: '친구'
              });
            };
          }
        }
      }

      container.appendChild(card);
    });
  }

  // ============================================================
  // PWA & Web Push Notification Engine (v3.2.0)
  // ============================================================
  async initServiceWorkerAndPush() {
    if (typeof window === 'undefined') return;

    // 1. Capture beforeinstallprompt for Android / Desktop Chrome
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      window.deferredPwaPrompt = e;
      if (this.pwaDirectInstallBox) this.pwaDirectInstallBox.style.display = 'block';
      console.log('[PWA] beforeinstallprompt captured and ready.');
    });

    // 2. Register Service Worker
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        this.swRegistration = reg;
        console.log('[PWA] Service Worker registered with scope:', reg.scope);

        // Listen for foreground push messages & notification clicks (v3.5.2 & v3.7.1)
        navigator.serviceWorker.addEventListener('message', (event) => {
          if (!event.data) return;

          if (event.data.type === 'OPEN_BATTLE') {
            console.log('[PWA] Notification Click -> Direct Open Battle Room:', event.data);
            const roomId = event.data.roomId;
            if (roomId) {
              if (this.chatAppModal && this.chatAppModal.style.display !== 'none') {
                this.closeChatAppModal();
              }
              this.enterBattleRoom(roomId);
            }
          } else if (event.data.type === 'OPEN_CHAT' || event.data.type === 'OPEN_INBOX') {
            console.log('[PWA] Notification Click -> Direct Open Chat:', event.data);
            const roomId = event.data.roomId;
            const withUser = event.data.withUser;
            this.openChatAppModal();
            if (roomId || withUser) {
              setTimeout(() => this.enterChatRoom(roomId, withUser), 120);
            }
          } else if (event.data.type === 'HARU_PUSH_RECEIVED') {
            console.log('[PWA] Foreground Push Received:', event.data.payload);
            if (sfx && typeof sfx.notification === 'function') {
              sfx.notification();
            }
            const payload = event.data.payload || {};
            if (payload.type === 'BATTLE_INVITE' && payload.roomId) {
              this.showInteractiveBattleInviteToast(payload.roomId, payload.title, payload.body);
            }
            this.checkUnreadMessages();
          }
        });
      } catch (err) {
        console.warn('[PWA] Service Worker registration failed:', err);
      }
    }

    // 3. Update initial push status in UI
    this.updatePushNotificationUI();
  }

  // v3.7.1 포그라운드 대결 초대 알림 토스트 (원터치 다이렉트 입장)
  showInteractiveBattleInviteToast(roomId, title, body) {
    let toast = document.getElementById('interactiveBattleToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'interactiveBattleToast';
      toast.className = 'interactive-battle-toast';
      document.body.appendChild(toast);
    }
    toast.innerHTML = `
      <div class="interactive-battle-toast-content">
        <span class="interactive-battle-toast-icon">⚔️</span>
        <div class="interactive-battle-toast-text-wrap">
          <h5 class="interactive-battle-toast-title">${title || '퀴즈대결 도전장 도착!'}</h5>
          <p class="interactive-battle-toast-text">${body || '친구의 퀴즈 대결 초대가 도착했습니다!'}</p>
        </div>
        <button type="button" class="btn-battle-toast-enter" onclick="window.haruApp.enterBattleRoom('${roomId}')">
          입장 🔥
        </button>
      </div>
    `;
    toast.classList.add('visible');
    clearTimeout(this._battleToastTimer);
    this._battleToastTimer = setTimeout(() => {
      if (toast) toast.classList.remove('visible');
    }, 7000);
  }

  // ============================================================
  // v3.5.2 URL & NOTIFICATION ROUTER: Direct to Chat Window
  // ============================================================
  handleUrlNavigation() {
    try {
      if (typeof window === 'undefined' || !window.location || !window.location.search) return;
      const params = new URLSearchParams(window.location.search);
      const open = params.get('open');
      const openChat = params.get('openChat');
      const openInbox = params.get('openInbox');
      const roomId = params.get('roomId');
      const withUser = params.get('withUser');

      if (open === 'battle') {
        const battleRoomId = params.get('roomId');
        setTimeout(() => {
          if (battleRoomId) {
            this.enterBattleRoom(battleRoomId);
          } else {
            this.openBattleLobby();
          }
        }, 200);

        try {
          const cleanUrl = window.location.pathname;
          window.history.replaceState({}, document.title, cleanUrl);
        } catch (e) {}
        return;
      }

      const isChatTarget = open === 'chat' || openChat === '1' || open === 'inbox' || openInbox === '1' || Boolean(roomId) || Boolean(withUser);

      if (isChatTarget) {
        console.log('[Nav] Opening real-time chat directly from notification/URL:', { open, roomId, withUser });
        setTimeout(() => {
          this.openChatAppModal();
          if (roomId || withUser) {
            setTimeout(() => this.enterChatRoom(roomId, withUser), 150);
          }
        }, 200);

        try {
          const cleanUrl = window.location.pathname;
          window.history.replaceState({}, document.title, cleanUrl);
        } catch (e) {}
      }
    } catch (err) {
      console.warn('[URL Nav] Parameter check error:', err);
    }
  }

  openPwaGuideModal() {
    if (!this.modalPwaGuide) return;
    if (window.deferredPwaPrompt && this.pwaDirectInstallBox) {
      this.pwaDirectInstallBox.style.display = 'block';
    }
    this.modalPwaGuide.classList.add('active');
    sfx.combo();
  }

  closePwaGuideModal() {
    if (this.modalPwaGuide) this.modalPwaGuide.classList.remove('active');
  }

  async triggerDirectPwaInstall() {
    if (!window.deferredPwaPrompt) {
      this.showToastNotice('브라우저 메뉴에서 "홈 화면에 추가"를 선택해주세요! 📲');
      return;
    }
    window.deferredPwaPrompt.prompt();
    const { outcome } = await window.deferredPwaPrompt.userChoice;
    console.log('[PWA] User choice outcome:', outcome);
    window.deferredPwaPrompt = null;
    if (this.pwaDirectInstallBox) this.pwaDirectInstallBox.style.display = 'none';
    if (outcome === 'accepted') {
      this.showToastNotice('하루맞춤 앱이 홈 화면에 추가되었습니다! ✨');
      this.closePwaGuideModal();
    }
  }

  async updatePushNotificationUI() {
    const badge = this.pushStatusBadge || document.getElementById('pushStatusBadge');
    const toggleBtn = this.btnTogglePush || document.getElementById('btnTogglePush');
    const testBtn = this.btnTestPush || document.getElementById('btnTestPush');

    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      if (badge) {
        badge.textContent = '미지원 기기';
        badge.className = 'push-status-badge badge-unsupported';
      }
      if (toggleBtn) {
        toggleBtn.textContent = '지원 불가';
        toggleBtn.disabled = true;
      }
      if (testBtn) testBtn.style.display = 'none';
      return;
    }

    if (Notification.permission === 'denied') {
      if (badge) {
        badge.textContent = '차단됨 (설정 필요)';
        badge.className = 'push-status-badge badge-unsupported';
      }
      if (toggleBtn) {
        toggleBtn.textContent = '권한 차단됨';
        toggleBtn.classList.remove('active');
      }
      if (testBtn) testBtn.style.display = 'none';
      return;
    }

    if (!this.swRegistration && navigator.serviceWorker.ready) {
      try {
        this.swRegistration = await navigator.serviceWorker.ready;
      } catch (e) {}
    }

    let sub = null;
    if (this.swRegistration && this.swRegistration.pushManager) {
      try {
        sub = await this.swRegistration.pushManager.getSubscription();
      } catch (e) {}
    }

    if (sub && Notification.permission === 'granted') {
      this.isPushSubscribed = true;
      if (badge) {
        badge.textContent = '알림 켜짐 ✨';
        badge.className = 'push-status-badge badge-enabled';
      }
      if (toggleBtn) {
        toggleBtn.textContent = '알림 끄기';
        toggleBtn.classList.add('active');
        toggleBtn.disabled = false;
      }
      if (testBtn) testBtn.style.display = 'inline-block';
    } else {
      this.isPushSubscribed = false;
      if (badge) {
        badge.textContent = '알림 꺼짐';
        badge.className = 'push-status-badge badge-disabled';
      }
      if (toggleBtn) {
        toggleBtn.textContent = '알림 켜기';
        toggleBtn.classList.remove('active');
        toggleBtn.disabled = false;
      }
      if (testBtn) testBtn.style.display = 'none';
    }
  }

  async togglePushNotifications() {
    if (!this.cloudToken) {
      this.showToastNotice('알림을 등록하려면 간편 로그인이 필요해요! 🔑');
      this.openAuthModal('login');
      return;
    }

    if (this.isPushSubscribed) {
      await this.unsubscribePushNotifications();
    } else {
      await this.subscribePushNotifications();
    }
  }

  async subscribePushNotifications() {
    sfx.unlockAudio();

    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      this.showToastNotice('이 브라우저는 웹 푸시 알림을 지원하지 않습니다.');
      return;
    }

    // iOS Check: requires standalone PWA installed on Home Screen (iOS 16.4+)
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    if (isIos && !isStandalone) {
      this.openPwaGuideModal();
      this.showToastNotice('아이폰은 홈 화면에 추가된 앱에서만 알림을 켤 수 있습니다! 📲');
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        this.showToastNotice('알림 권한이 허용되지 않았습니다. 브라우저 설정에서 허용해주세요.');
        this.updatePushNotificationUI();
        return;
      }

      if (!this.swRegistration) {
        this.swRegistration = await navigator.serviceWorker.ready;
      }

      // Fetch VAPID public key
      const vapidRes = await fetch('/api/push/vapid-public-key');
      const vapidData = await vapidRes.json();
      if (!vapidData.success || !vapidData.publicKey) {
        throw new Error('VAPID public key fetch failed');
      }

      const convertedVapidKey = urlBase64ToUint8Array(vapidData.publicKey);
      const subscription = await this.swRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedVapidKey
      });

      // Register with backend
      const regRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.cloudToken}`
        },
        body: JSON.stringify({
          token: this.cloudToken,
          subscription: subscription
        })
      });

      const regData = await regRes.json();
      if (regData.success) {
        this.showToastNotice('홈 바로가기 알림이 켜졌습니다! 🔔✨');
        sfx.notification();
      } else {
        this.showToastNotice(regData.message || '푸시 구독 등록 중 오류가 발생했습니다.');
      }
    } catch (err) {
      console.error('[Web Push] Subscribe error:', err);
      this.showToastNotice('푸시 알림 등록 실패: ' + err.message);
    } finally {
      this.updatePushNotificationUI();
    }
  }

  async unsubscribePushNotifications() {
    try {
      if (!this.swRegistration) {
        this.swRegistration = await navigator.serviceWorker.ready;
      }
      const subscription = await this.swRegistration.pushManager.getSubscription();
      if (subscription) {
        await subscription.unsubscribe();
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.cloudToken}`
          },
          body: JSON.stringify({
            token: this.cloudToken,
            endpoint: subscription.endpoint
          })
        });
      }
      this.showToastNotice('홈 바로가기 알림이 꺼졌습니다. 🔕');
      sfx.combo();
    } catch (err) {
      console.error('[Web Push] Unsubscribe error:', err);
      this.showToastNotice('알림 해제 중 오류가 발생했습니다.');
    } finally {
      this.updatePushNotificationUI();
    }
  }

  async sendTestPushNotification() {
    if (!this.cloudToken) {
      this.showToastNotice('로그인이 필요합니다.');
      return;
    }
    sfx.notification();
    try {
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.cloudToken}`
        },
        body: JSON.stringify({ token: this.cloudToken })
      });
      const data = await res.json();
      if (data.success && data.sentCount > 0) {
        this.showToastNotice('🔔 알림 테스트 발송 완료! 상단 알림 배너와 소리를 확인해보세요.');
      } else {
        this.showToastNotice(data.message || '테스트 알림 발송 실패');
      }
    } catch (err) {
      this.showToastNotice('테스트 통신 오류: ' + err.message);
    }
  }

  // ============================================================
  // v3.3.0 REAL-TIME THREAD CHAT CENTER & GIFT CONTROLLER
  // ============================================================
  initChatApp() {
    this.modalChatApp = document.getElementById('modalChatApp');
    this.modalSendGift = document.getElementById('modalSendGift');
    this.chatRoomsView = document.getElementById('chatRoomsView');
    this.chatThreadView = document.getElementById('chatThreadView');
    this.chatMessagesScrollArea = document.getElementById('chatMessagesScrollArea');
    this.chatInputText = document.getElementById('chatInputText');
    this.chatStickerDrawer = document.getElementById('chatStickerDrawer');

    this.currentChatRoomId = null;
    this.currentChatTargetUser = null;
    this.chatThreadPollingTimer = null;
    this.chatAttachedPhotoData = null;
    this.selectedGiftItem = null;
    this.activeStickerPack = 'pokemon_friends'; // v3.4.0 Famous Anime Parody Stickers
    this.giftCatalogCache = null;
    this.cachedChatThreadMessages = [];
    this.chatPageSize = 15;
    this.chatVisibleCount = 15;
    this.isChatArchiveCollapsed = true; // v3.4.0 Compress old messages by default
    this.isChatUserScrolledUp = false; // v3.4.4 Tracks if user manually scrolled up
    this.chatResizeObserver = null;

    // v3.4.4: Auto-scroll tracking and ResizeObserver for 100% bottom pinning
    if (this.chatMessagesScrollArea) {
      this.chatMessagesScrollArea.addEventListener('scroll', () => {
        const el = this.chatMessagesScrollArea;
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        // User manually viewing older history if scrolled > 80px above bottom
        this.isChatUserScrolledUp = (distanceFromBottom > 80);
      }, { passive: true });

      if (typeof window !== 'undefined' && window.ResizeObserver) {
        this.chatResizeObserver = new ResizeObserver(() => {
          if (!this.isChatUserScrolledUp && this.modalChatApp && this.modalChatApp.classList.contains('active')) {
            this.scrollChatToBottom(false);
          }
        });
        this.chatResizeObserver.observe(this.chatMessagesScrollArea);
      }
    }

    // Header buttons
    const btnCloseChatApp = document.getElementById('btnCloseChatApp');
    if (btnCloseChatApp) btnCloseChatApp.addEventListener('click', () => this.closeChatAppModal());

    const btnChatBackToList = document.getElementById('btnChatBackToList');
    if (btnChatBackToList) btnChatBackToList.addEventListener('click', () => this.leaveChatRoom());

    const btnChatToggleArchive = document.getElementById('btnChatToggleArchive');
    if (btnChatToggleArchive) {
      btnChatToggleArchive.addEventListener('click', () => this.toggleChatArchive());
    }

    const btnChatHeaderGift = document.getElementById('btnChatHeaderGift');
    if (btnChatHeaderGift) {
      btnChatHeaderGift.addEventListener('click', () => {
        this.openSendGiftModal(this.currentChatTargetUser);
      });
    }

    // v3.5.0: Quick Invite & Multi-User Group Chat Controls
    const btnChatHeaderInvite = document.getElementById('btnChatHeaderInvite');
    if (btnChatHeaderInvite) {
      btnChatHeaderInvite.addEventListener('click', () => {
        this.openInviteFriendsModal('invite');
      });
    }

    const btnOpenCreateGroup = document.getElementById('btnOpenCreateGroup');
    if (btnOpenCreateGroup) {
      btnOpenCreateGroup.addEventListener('click', () => {
        this.openInviteFriendsModal('create');
      });
    }

    const btnCloseInviteFriends = document.getElementById('btnCloseInviteFriends');
    if (btnCloseInviteFriends) btnCloseInviteFriends.addEventListener('click', () => this.closeInviteFriendsModal());

    const btnCancelInviteFriends = document.getElementById('btnCancelInviteFriends');
    if (btnCancelInviteFriends) btnCancelInviteFriends.addEventListener('click', () => this.closeInviteFriendsModal());

    const btnSubmitInviteFriends = document.getElementById('btnSubmitInviteFriends');
    if (btnSubmitInviteFriends) {
      btnSubmitInviteFriends.addEventListener('click', () => this.submitInviteFriends());
    }

    // Room Tabs (Square vs Direct / Groups)
    const tabRoomSquare = document.getElementById('tabRoomSquare');
    const tabRoomDirect = document.getElementById('tabRoomDirect');
    if (tabRoomSquare) {
      tabRoomSquare.addEventListener('click', () => {
        tabRoomSquare.classList.add('active');
        if (tabRoomDirect) tabRoomDirect.classList.remove('active');
        this.enterChatRoom('square', null, '하루 광장 대화방 (전체)', '💬');
      });
    }
    if (tabRoomDirect) {
      tabRoomDirect.addEventListener('click', () => {
        tabRoomDirect.classList.add('active');
        if (tabRoomSquare) tabRoomSquare.classList.remove('active');
        this.renderChatRooms('direct');
      });
    }

    // Chat Toolbar buttons
    const btnChatSend = document.getElementById('btnChatSend');
    if (btnChatSend) btnChatSend.addEventListener('click', () => this.submitChatMessage());

    // Auto-resizing multi-line textarea with 1~4 lines support (v3.4.3: Compact 1-line default, natural 2-line expansion)
    if (this.chatInputText) {
      const resizeChatInput = () => {
        const el = this.chatInputText;
        if (!el) return;
        if (!el.value || el.value.trim() === '') {
          el.style.height = '22px';
          el.style.overflowY = 'hidden';
        } else {
          el.style.height = 'auto';
          const sh = el.scrollHeight;
          if (sh <= 28) {
            el.style.height = '22px';
            el.style.overflowY = 'hidden';
          } else if (sh <= 50) {
            el.style.height = '44px';
            el.style.overflowY = 'hidden';
          } else if (sh <= 72) {
            el.style.height = '66px';
            el.style.overflowY = 'hidden';
          } else {
            el.style.height = '88px';
            el.style.overflowY = 'auto';
          }
        }
        const counter = document.getElementById('chatCharCounter');
        if (counter) counter.textContent = `${el.value.length}/300`;
      };
      this.chatInputText.addEventListener('input', resizeChatInput);
      this.chatInputText.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          if (e.isComposing || e.keyCode === 229) return;
          this.submitChatMessage();
        }
      });
      this.resizeChatInput = resizeChatInput;
    }

    const btnChatAttachPhoto = document.getElementById('btnChatAttachPhoto');
    const chatFileInput = document.getElementById('chatFileInput');
    if (btnChatAttachPhoto && chatFileInput) {
      btnChatAttachPhoto.addEventListener('click', () => chatFileInput.click());
      chatFileInput.addEventListener('change', (e) => this.handleChatPhotoSelect(e));
    }

    const btnCancelChatPhoto = document.getElementById('btnCancelChatPhoto');
    if (btnCancelChatPhoto) btnCancelChatPhoto.addEventListener('click', () => this.clearChatAttachedPhoto());

    const btnChatOpenGift = document.getElementById('btnChatOpenGift');
    if (btnChatOpenGift) {
      btnChatOpenGift.addEventListener('click', () => {
        this.openSendGiftModal(this.currentChatTargetUser);
      });
    }

    const btnChatToggleSticker = document.getElementById('btnChatToggleSticker');
    if (btnChatToggleSticker) {
      btnChatToggleSticker.addEventListener('click', () => this.toggleChatStickerDrawer(null, 'pokemon_friends'));
    }

    const btnChatToggleEmoji = document.getElementById('btnChatToggleEmoji');
    if (btnChatToggleEmoji) {
      btnChatToggleEmoji.addEventListener('click', () => this.toggleChatStickerDrawer(null, 'popular_emojis'));
    }

    const btnCloseStickerDrawer = document.getElementById('btnCloseStickerDrawer');
    if (btnCloseStickerDrawer) {
      btnCloseStickerDrawer.addEventListener('click', () => this.toggleChatStickerDrawer(false));
    }

    // Sticker Pack Tabs
    document.querySelectorAll('.sticker-pack-tab').forEach(tab => {
      tab.addEventListener('click', (e) => {
        document.querySelectorAll('.sticker-pack-tab').forEach(t => t.classList.remove('active'));
        e.currentTarget.classList.add('active');
        this.renderStickerGrid(e.currentTarget.dataset.pack || 'elementary_girl');
      });
    });

    // Gift Modal Handlers
    const btnCloseSendGift = document.getElementById('btnCloseSendGift');
    const btnCancelSendGift = document.getElementById('btnCancelSendGift');
    if (btnCloseSendGift) btnCloseSendGift.addEventListener('click', () => this.closeSendGiftModal());
    if (btnCancelSendGift) btnCancelSendGift.addEventListener('click', () => this.closeSendGiftModal());

    // 5-Category Dynamic Tabs (v3.4.0)
    document.querySelectorAll('.gift-cat-tab').forEach(tab => {
      tab.addEventListener('click', (e) => {
        document.querySelectorAll('.gift-cat-tab').forEach(t => t.classList.remove('active'));
        e.currentTarget.classList.add('active');
        const cat = e.currentTarget.dataset.cat || 'all';
        this.renderGiftCatalog(cat);
      });
    });

    document.querySelectorAll('.gift-chip').forEach(chip => {
      chip.addEventListener('click', (e) => {
        const input = document.getElementById('giftCustomMessage');
        if (input) input.value = e.currentTarget.dataset.text || '';
      });
    });

    const btnSubmitSendGift = document.getElementById('btnSubmitSendGift');
    if (btnSubmitSendGift) {
      btnSubmitSendGift.addEventListener('click', () => this.submitSendGift());
    }
  }

  async openChatAppModal(targetRoomId = null, targetUser = null) {
    if (!this.modalChatApp) return;

    // Check Cloud Login Status
    if (!this.cloudToken || !this.data.currentUser || this.data.currentUser.isGuest) {
      this.showToastNotice('실시간 대화와 선물 주고받기는 3초 간편 로그인이 필요해요! 🔑');
      this.openAuthModal('login');
      return;
    }

    this.modalChatApp.classList.add('active');
    sfx.combo();

    if (this.chatInputText) {
      this.chatInputText.value = '';
      if (this.resizeChatInput) this.resizeChatInput();
      else this.chatInputText.style.height = '22px';
    }

    if (targetUser) {
      const uName = targetUser.username || targetUser.name;
      const dName = targetUser.name || targetUser.username;
      const rId = (this.data.currentUser && this.data.currentUser.username) 
        ? [this.data.currentUser.username, uName].sort().join('_') 
        : null;
      this.enterChatRoom(rId, uName, dName, targetUser.avatar, targetUser.avatarAccessories);
    } else if (targetRoomId === 'square') {
      this.enterChatRoom('square', null, '하루 광장 대화방 (전체)', '💬');
    } else {
      this.leaveChatRoom();
    }

    // v3.4.4: Ensure instant bottom pin on modal open transition
    setTimeout(() => {
      if (this.currentChatRoomId) this.scrollChatToBottom(false, true);
    }, 120);
    setTimeout(() => {
      if (this.currentChatRoomId) this.scrollChatToBottom(false, true);
    }, 300);
  }

  closeChatAppModal() {
    if (this.modalChatApp) this.modalChatApp.classList.remove('active');
    this.stopChatThreadPolling();
    this.clearChatAttachedPhoto();
    this.toggleChatStickerDrawer(false);
  }

  async renderChatRooms(tab = 'all') {
    const listContainer = document.getElementById('chatRoomsListContainer');
    if (!listContainer) return;

    listContainer.innerHTML = '<div style="text-align: center; padding: 24px; color: #94a3b8;">대화방 목록 불러오는 중... 💬</div>';

    try {
      const res = await fetch(`/api/chat/rooms?token=${encodeURIComponent(this.cloudToken)}`, {
        headers: { 'Authorization': `Bearer ${this.cloudToken}` }
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        listContainer.innerHTML = `<div style="text-align:center; padding: 20px; color: #f43f5e;">${data.message || '대화방을 불러올 수 없습니다.'}</div>`;
        return;
      }

      listContainer.innerHTML = '';
      const rooms = data.rooms || [];

      rooms.forEach(room => {
        if (tab === 'direct' && room.roomId === 'square') return;
        if (tab === 'square' && room.roomId !== 'square') return;

        const card = document.createElement('div');
        const isSquare = (room.roomId === 'square');
        const isCustomGroup = !!room.isCustomGroup;
        card.className = `chat-room-card ${isSquare ? 'is-square' : (isCustomGroup ? 'is-custom-group' : '')}`;
        
        let avatarHtml = '';
        if (isSquare) {
          avatarHtml = `<div class="chat-header-avatar" style="width: 48px; height: 48px; font-size: 1.4rem;">💬</div>`;
        } else if (isCustomGroup) {
          avatarHtml = `<div class="chat-header-avatar" style="width: 48px; height: 48px; font-size: 1.4rem; background: #eef2ff;">👥</div>`;
        } else {
          avatarHtml = typeof renderCompositeAvatar === 'function'
            ? renderCompositeAvatar(room.avatar || '🌸', room.avatarAccessories || {}, 48, false, 'compact')
            : `<div style="font-size: 1.5rem;">${room.avatar || '🌸'}</div>`;
        }

        const lastMsgText = room.lastMessage 
          ? `${(isSquare || isCustomGroup) ? `<strong>${escapeHtml(room.lastMessage.fromName)}:</strong> ` : ''}${escapeHtml(room.lastMessage.content)}` 
          : (isSquare ? '모든 친구들과 자유롭게 실시간으로 대화해보세요!' : (isCustomGroup ? '그룹 친구들과 함께 실시간으로 대화해보세요!' : '첫 메시지를 보내보세요!'));

        const timeText = room.lastMessage && room.lastMessage.kstTime
          ? room.lastMessage.kstTime.split(' ')[1] || room.lastMessage.kstTime
          : '';

        const memberBadge = isCustomGroup
          ? `<span class="chat-group-member-count">👥 ${room.memberCount || (room.members && room.members.length) || 2}명</span>`
          : '';

        card.innerHTML = `
          <div class="chat-room-avatar-wrap">
            ${avatarHtml}
            ${room.unreadCount > 0 ? `<span class="chat-room-badge">${room.unreadCount > 9 ? '9+' : room.unreadCount}</span>` : ''}
          </div>
          <div class="chat-room-meta">
            <div class="chat-room-name-row">
              <span class="chat-room-name">${room.name} ${memberBadge}</span>
              <span class="chat-room-time">${timeText}</span>
            </div>
            <p class="chat-room-last-msg">${lastMsgText}</p>
          </div>
        `;

        card.addEventListener('click', () => {
          this.enterChatRoom(
            room.roomId,
            (isSquare || isCustomGroup) ? null : room.username,
            room.name,
            room.avatar,
            room.avatarAccessories
          );
        });

        listContainer.appendChild(card);
      });
    } catch (e) {
      listContainer.innerHTML = '<div style="text-align:center; padding: 20px; color: #f43f5e;">네트워크 오류가 발생했습니다.</div>';
    }
  }

  enterChatRoom(roomId, targetUsername, targetName, avatar, accessories) {
    this.currentChatRoomId = roomId || 'square';
    this.currentChatTargetUser = targetUsername;
    this.currentGroupMeta = null;
    this.isChatUserScrolledUp = false; // v3.4.4: Force bottom anchor on entering room

    const btnBack = document.getElementById('btnChatBackToList');
    const headerTitle = document.getElementById('chatActiveTitle');
    const headerSub = document.getElementById('chatActiveSub');
    const headerAvatar = document.getElementById('chatActiveAvatar');
    const btnGift = document.getElementById('btnChatHeaderGift');
    const btnInvite = document.getElementById('btnChatHeaderInvite');
    const btnBattle = document.getElementById('btnChatHeaderBattle');

    if (btnBack) btnBack.style.display = 'flex';

    if (this.currentChatRoomId === 'square') {
      if (headerTitle) headerTitle.textContent = '하루 광장 대화방 (전체)';
      if (headerSub) headerSub.textContent = '다자간 실시간 동시 대화 (전체 참여)';
      if (headerAvatar) headerAvatar.innerHTML = '💬';
      if (btnGift) btnGift.style.display = 'none';
      if (btnInvite) btnInvite.style.display = 'none';
      if (btnBattle) btnBattle.style.display = 'none';
    } else if (this.currentChatRoomId.startsWith('group_')) {
      if (headerTitle) headerTitle.textContent = targetName || '그룹 대화방';
      if (headerSub) headerSub.textContent = '👥 멀티 그룹 대화방 (실시간)';
      if (headerAvatar) headerAvatar.innerHTML = '👥';
      if (btnGift) btnGift.style.display = 'inline-flex';
      if (btnInvite) btnInvite.style.display = 'inline-flex';
      if (btnBattle) btnBattle.style.display = 'inline-flex';
    } else {
      if (headerTitle) headerTitle.textContent = targetName || targetUsername || '대화방';
      if (headerSub) headerSub.textContent = '1:1 친근한 대화방 ✨';
      if (headerAvatar) {
        headerAvatar.innerHTML = typeof renderCompositeAvatar === 'function'
          ? renderCompositeAvatar(avatar || '🌸', accessories || {}, 44, false, 'compact')
          : (avatar || '🌸');
      }
      if (btnGift) btnGift.style.display = 'inline-flex';
      if (btnInvite) btnInvite.style.display = 'inline-flex';
      if (btnBattle) btnBattle.style.display = 'inline-flex';
    }

    if (this.chatRoomsView) this.chatRoomsView.style.display = 'none';
    if (this.chatThreadView) this.chatThreadView.style.display = 'flex';

    this.loadChatThread(this.currentChatRoomId, targetUsername);
    this.startChatThreadPolling(this.currentChatRoomId, targetUsername);
  }

  leaveChatRoom() {
    this.stopChatThreadPolling();
    this.currentChatRoomId = null;
    this.currentChatTargetUser = null;
    this.currentGroupMeta = null;

    const btnBack = document.getElementById('btnChatBackToList');
    const headerTitle = document.getElementById('chatActiveTitle');
    const headerSub = document.getElementById('chatActiveSub');
    const headerAvatar = document.getElementById('chatActiveAvatar');
    const btnGift = document.getElementById('btnChatHeaderGift');
    const btnInvite = document.getElementById('btnChatHeaderInvite');
    const btnBattle = document.getElementById('btnChatHeaderBattle');

    if (btnBack) btnBack.style.display = 'none';
    if (headerTitle) headerTitle.textContent = '하루 대화 광장';
    if (headerSub) headerSub.textContent = '다자간 실시간 동시 대화 및 1:1 대화';
    if (headerAvatar) headerAvatar.innerHTML = '💬';
    if (btnGift) btnGift.style.display = 'none';
    if (btnInvite) btnInvite.style.display = 'none';
    if (btnBattle) btnBattle.style.display = 'none';

    if (this.chatThreadView) this.chatThreadView.style.display = 'none';
    if (this.chatRoomsView) this.chatRoomsView.style.display = 'flex';

    this.renderChatRooms('all');
  }

  async loadChatThread(roomId, targetUsername) {
    if (!this.chatMessagesScrollArea) return;
    this.chatMessagesScrollArea.innerHTML = '<div style="text-align: center; padding: 20px; color: #94a3b8;">대화 기록 불러오는 중... ✨</div>';

    // Reset pagination state on opening room (v3.4.0)
    this.chatVisibleCount = this.chatPageSize || 15;
    this.isChatUserScrolledUp = false; // v3.4.4: Always anchor to bottom on fresh load

    try {
      const q = new URLSearchParams();
      if (roomId) q.set('roomId', roomId);
      if (targetUsername) q.set('withUser', targetUsername);

      const res = await fetch(`/api/chat/thread?${q.toString()}`, {
        headers: { 'Authorization': `Bearer ${this.cloudToken}` }
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        this.chatMessagesScrollArea.innerHTML = `<div style="text-align: center; padding: 20px; color: #f43f5e;">${data.message || '대화를 불러올 수 없습니다.'}</div>`;
        return;
      }

      this.cachedChatThreadMessages = data.messages || [];
      this.currentGroupMeta = data.groupMeta || null;

      if (this.currentGroupMeta) {
        const headerTitle = document.getElementById('chatActiveTitle');
        const headerSub = document.getElementById('chatActiveSub');
        if (headerTitle && this.currentGroupMeta.name) {
          headerTitle.textContent = this.currentGroupMeta.name;
        }
        if (headerSub) {
          headerSub.textContent = `👥 ${this.currentGroupMeta.memberCount || this.currentGroupMeta.members.length}명 참여 중 (실시간)`;
        }
      }

      // Initial load: instant jump to bottom without dizzying animation (v3.4.0)
      this.renderChatMessages(this.cachedChatThreadMessages, true, true);
      this.checkUnreadMessages();
    } catch (e) {
      this.chatMessagesScrollArea.innerHTML = '<div style="text-align: center; padding: 20px; color: #f43f5e;">네트워크 오류가 발생했습니다.</div>';
    }
  }

  toggleChatArchive() {
    this.isChatArchiveCollapsed = !this.isChatArchiveCollapsed;
    const btnArchive = document.getElementById('btnChatToggleArchive');
    if (btnArchive) {
      btnArchive.classList.toggle('active', !this.isChatArchiveCollapsed);
      btnArchive.textContent = this.isChatArchiveCollapsed ? '📦 압축' : '📖 펼침';
    }
    this.renderChatMessages(this.cachedChatThreadMessages, false, false);
  }

  loadMoreChatMessages() {
    this.chatVisibleCount += (this.chatPageSize || 15);
    const prevScrollHeight = this.chatMessagesScrollArea ? this.chatMessagesScrollArea.scrollHeight : 0;
    const prevScrollTop = this.chatMessagesScrollArea ? this.chatMessagesScrollArea.scrollTop : 0;
    this.renderChatMessages(this.cachedChatThreadMessages, false, false);
    if (this.chatMessagesScrollArea) {
      const newScrollHeight = this.chatMessagesScrollArea.scrollHeight;
      this.chatMessagesScrollArea.scrollTop = prevScrollTop + (newScrollHeight - prevScrollHeight);
    }
  }

  renderChatMessages(messages, shouldScroll = true, isInitialLoad = false) {
    if (!this.chatMessagesScrollArea) return;
    this.chatMessagesScrollArea.innerHTML = '';

    if (!messages || messages.length === 0) {
      this.chatMessagesScrollArea.innerHTML = `
        <div style="text-align: center; padding: 40px 16px; color: #94a3b8;">
          <div style="font-size: 2.2rem; margin-bottom: 8px;">🌸💬✨</div>
          <div style="font-weight: 700; font-size: 0.92rem; color: #64748b; margin-bottom: 4px;">아직 대화가 없습니다.</div>
          <div style="font-size: 0.8rem;">따뜻한 첫 마디나 귀여운 스티커를 보내보세요!</div>
        </div>
      `;
      return;
    }

    const totalCount = messages.length;
    const visibleLimit = this.chatVisibleCount || 15;
    let messagesToDisplay = messages;

    // Archive and Pagination Support (v3.4.0)
    if (totalCount > visibleLimit) {
      const hiddenCount = totalCount - visibleLimit;
      const banner = document.createElement('div');
      banner.className = 'chat-archive-banner';
      banner.innerHTML = `
        <div class="chat-archive-header" onclick="window.haruApp.toggleChatArchive()">
          <span>📦 이전 대화 <strong>${hiddenCount}건</strong>이 압축 보관되었습니다.</span>
          <span class="chat-archive-badge">${this.isChatArchiveCollapsed ? '터치하여 펼치기 ▼' : '접어두기 ▲'}</span>
        </div>
      `;
      this.chatMessagesScrollArea.appendChild(banner);

      if (!this.isChatArchiveCollapsed) {
        const loadMoreBtn = document.createElement('button');
        loadMoreBtn.className = 'btn-load-more-chat';
        loadMoreBtn.type = 'button';
        loadMoreBtn.innerHTML = `🔼 이전 대화 더보기 (남은 ${hiddenCount}개)`;
        loadMoreBtn.onclick = () => window.haruApp.loadMoreChatMessages();
        this.chatMessagesScrollArea.appendChild(loadMoreBtn);
        messagesToDisplay = messages;
      } else {
        messagesToDisplay = messages.slice(hiddenCount);
      }
    }

    const myUsername = (this.data.currentUser && (this.data.currentUser.username || this.data.currentUser.name)) || '';
    let lastDate = '';

    messagesToDisplay.forEach(msg => {
      // 1. Date Divider
      const msgDate = msg.kstTime ? msg.kstTime.split(' ')[0] : (msg.timestamp ? msg.timestamp.split('T')[0] : '');
      if (msgDate && msgDate !== lastDate) {
        lastDate = msgDate;
        const dateDivider = document.createElement('div');
        dateDivider.className = 'chat-date-divider';
        dateDivider.innerHTML = `<span class="chat-date-chip">📅 ${msgDate}</span>`;
        this.chatMessagesScrollArea.appendChild(dateDivider);
      }

      // 2. Message Bubble
      if (msg.type === 'system') {
        const sysRow = document.createElement('div');
        sysRow.className = 'chat-system-msg-row';
        sysRow.innerHTML = `<span class="chat-system-chip">${escapeHtml(msg.content)}</span>`;
        this.chatMessagesScrollArea.appendChild(sysRow);
        return;
      }

      const isMe = (msg.fromUsername === myUsername);
      const row = document.createElement('div');
      row.className = `chat-msg-row ${isMe ? 'outgoing' : 'incoming'}`;
      row.dataset.msgId = msg.id;

      // Avatar (Incoming only)
      let avatarCol = '';
      if (!isMe) {
        const avHtml = typeof renderCompositeAvatar === 'function'
          ? renderCompositeAvatar(msg.fromAvatar || '🌸', msg.fromAccessories || {}, 36, false, 'compact')
          : `<div style="font-size: 1.3rem;">${msg.fromAvatar || '🌸'}</div>`;
        avatarCol = `<div class="chat-bubble-avatar">${avHtml}</div>`;
      }

      // Bubble Body (Text, Photo, Sticker, Gift)
      let bodyHtml = '';
      if (msg.type === 'gift' && msg.gift) {
        bodyHtml = `
          <div class="chat-gift-bubble">
            <div class="chat-gift-card-header">
              <span class="chat-gift-card-icon">${msg.gift.icon || '🎁'}</span>
              <div class="chat-gift-card-meta">
                <span class="chat-gift-card-title">${msg.gift.name || '특별한 선물'}</span>
                <span class="chat-gift-card-tag">${msg.gift.type === 'item' ? '🎮 퀴즈 필수 아이템' : '🍰 달콤 감성 선물'}</span>
              </div>
            </div>
            <p class="chat-gift-card-msg">${escapeHtml(msg.content || '마음을 담은 선물이 도착했습니다!')}</p>
            <button type="button" class="btn-claim-gift-action" onclick="window.haruApp.claimGift('${escapeHtml(msg.id)}')">
              🎁 선물 수령 완료 (인벤토리 확인)
            </button>
          </div>
        `;
      } else if (msg.type === 'battle_invite' || msg.battleRoomId) {
        bodyHtml = `
          <div class="chat-battle-bubble">
            <div class="chat-battle-title">⚔️ 퀴즈대결 초대장 도착!</div>
            <p class="chat-battle-desc">${escapeHtml(msg.content || '실시간 퀴즈 대결에 초대되었습니다!')}</p>
            <button type="button" class="btn-chat-enter-battle" onclick="window.haruApp.enterBattleRoom('${escapeHtml(msg.battleRoomId)}')">
              🔥 대결방 바로 입장하기
            </button>
          </div>
        `;
      } else if (msg.type === 'sticker' && msg.sticker) {
        let stickerSvg = msg.sticker.svgData || '';
        let stickerImg = msg.sticker.imageUrl || '';
        if (!stickerSvg && !stickerImg && typeof STICKER_PACKS !== 'undefined' && STICKER_PACKS[msg.sticker.packId]) {
          const found = STICKER_PACKS[msg.sticker.packId].stickers.find(s => s.id === msg.sticker.stickerId);
          if (found) {
            stickerSvg = found.svg || '';
            stickerImg = found.imageUrl || '';
          }
        }
        if (stickerImg) {
          bodyHtml = `
            <div class="chat-sticker-bubble chat-sticker-img-bubble" onclick="window.haruApp.openPhotoLightbox('${stickerImg}')" style="width:180px;max-width:min(180px, 55vw);height:180px;max-height:min(180px, 55vw);aspect-ratio:1/1;margin:8px 0;overflow:hidden;border-radius:18px;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.12);cursor:pointer;flex-shrink:0;">
              <img src="${stickerImg}" alt="${msg.sticker.name || '스티커'}" class="chat-sticker-img" loading="lazy" style="width:100%;height:100%;max-width:100%;max-height:100%;aspect-ratio:1/1;object-fit:contain;display:block;border-radius:18px;">
            </div>
          `;
        } else if (stickerSvg) {
          bodyHtml = `<div class="chat-sticker-bubble" style="width:150px;max-width:min(150px, 50vw);height:150px;max-height:min(150px, 50vw);aspect-ratio:1/1;margin:8px 0;overflow:hidden;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${stickerSvg}</div>`;
        } else if (msg.sticker.char) {
          bodyHtml = `<div class="chat-sticker-bubble" style="width:150px;max-width:min(150px, 50vw);height:150px;max-height:min(150px, 50vw);aspect-ratio:1/1;margin:8px 0;font-size:4.5rem;overflow:hidden;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${msg.sticker.char}</div>`;
        } else {
          bodyHtml = `<div class="chat-text-bubble">🎀 ${msg.sticker.name || '스티커'}</div>`;
        }
      } else if (msg.photoUrl && !msg.photoExpired) {
        bodyHtml = `
          <div class="chat-photo-bubble" onclick="window.haruApp.openPhotoLightbox('${escapeHtml(msg.photoUrl)}')">
            <img src="${escapeHtml(msg.photoUrl)}" alt="사진" class="chat-photo-img" loading="eager">
            ${msg.content ? `<div class="chat-text-bubble" style="margin-top: 6px;">${escapeHtml(msg.content)}</div>` : ''}
          </div>
        `;
      } else if (msg.photoExpired) {
        bodyHtml = `
          <div class="chat-text-bubble" style="background: #f1f5f9; color: #94a3b8; font-style: italic;">
            ⏰ 사진이 24시간 지나 안전하게 자동 삭제되었습니다.
          </div>
        `;
      } else {
        bodyHtml = `<div class="chat-text-bubble">${escapeHtml(msg.content || '')}</div>`;
      }

      // Time tag
      const timeStr = msg.kstTime
        ? msg.kstTime.split(' ')[1] || msg.kstTime
        : (msg.timestamp ? msg.timestamp.split('T')[1].substring(0, 5) : '');

      const isMultiRoom = (this.currentChatRoomId === 'square' || (this.currentChatRoomId && this.currentChatRoomId.startsWith('group_')));

      row.innerHTML = `
        ${avatarCol}
        <div class="chat-bubble-content-col">
          ${(!isMe && isMultiRoom) ? `<span class="chat-sender-name">${escapeHtml(msg.fromName || msg.fromUsername)}</span>` : ''}
          <div class="chat-bubble-body-row">
            ${bodyHtml}
            <span class="chat-time-tag">${escapeHtml(timeStr)}</span>
          </div>
        </div>
      `;

      this.chatMessagesScrollArea.appendChild(row);
    });

    // v3.4.4: Always attach rock-solid bottom anchor element at the very end
    let anchor = document.getElementById('chatBottomAnchor');
    if (!anchor) {
      anchor = document.createElement('div');
      anchor.id = 'chatBottomAnchor';
      anchor.className = 'chat-bottom-anchor';
      anchor.style.height = '1px';
      anchor.style.minHeight = '1px';
      anchor.style.width = '100%';
      anchor.style.pointerEvents = 'none';
      anchor.style.visibility = 'hidden';
      anchor.style.flexShrink = '0';
    }
    this.chatMessagesScrollArea.appendChild(anchor);

    // v3.5.3: Debounced image load listener to avoid multiple rapid scroll calls
    let imageScrollDebounce = null;
    const allImgs = this.chatMessagesScrollArea.querySelectorAll('img');
    allImgs.forEach(img => {
      const onImageLoaded = () => {
        img.classList.add('loaded');
        if (!this.isChatUserScrolledUp) {
          clearTimeout(imageScrollDebounce);
          imageScrollDebounce = setTimeout(() => {
            this.scrollChatToBottom(false);
          }, 30);
        }
      };
      if (img.complete && img.naturalHeight !== 0) {
        img.classList.add('loaded');
      } else {
        img.addEventListener('load', onImageLoaded, { once: true });
        img.addEventListener('error', onImageLoaded, { once: true });
      }
    });

    if (shouldScroll) {
      this.scrollChatToBottom(!isInitialLoad, isInitialLoad);
    }
  }

  // v3.5.3: Jitter-free single-pipeline bottom scrolling (prevents scrollIntoView vs scrollTop thrashing)
  scrollChatToBottom(smooth = false, force = false) {
    const container = this.chatMessagesScrollArea;
    if (!container) return;

    if (force) {
      this.isChatUserScrolledUp = false;
    } else if (this.isChatUserScrolledUp) {
      return;
    }

    if (this._chatScrollTimer) {
      cancelAnimationFrame(this._chatScrollTimer);
      this._chatScrollTimer = null;
    }

    this._chatScrollTimer = requestAnimationFrame(() => {
      if (!container) return;
      const anchor = document.getElementById('chatBottomAnchor');
      if (smooth) {
        if (anchor && typeof anchor.scrollIntoView === 'function') {
          try {
            anchor.scrollIntoView({ block: 'end', behavior: 'smooth' });
            return;
          } catch (e) {}
        }
        try {
          container.scrollTo({
            top: container.scrollHeight,
            behavior: 'smooth'
          });
        } catch (e) {
          container.scrollTop = container.scrollHeight;
        }
      } else {
        container.scrollTop = container.scrollHeight;
      }
    });
  }

  startChatThreadPolling(roomId, targetUsername) {
    this.stopChatThreadPolling();

    this.chatThreadPollingTimer = setInterval(async () => {
      if (!this.modalChatApp || !this.modalChatApp.classList.contains('active')) return;
      if (!this.currentChatRoomId) return;

      try {
        const q = new URLSearchParams();
        if (roomId) q.set('roomId', roomId);
        if (targetUsername) q.set('withUser', targetUsername);
        
        const lastMsg = this.cachedChatThreadMessages[this.cachedChatThreadMessages.length - 1];
        if (lastMsg) q.set('sinceId', lastMsg.id);

        const res = await fetch(`/api/chat/thread?${q.toString()}`, {
          headers: { 'Authorization': `Bearer ${this.cloudToken}` }
        });
        const data = await res.json();

        if (res.ok && data.success && data.messages && data.messages.length > 0) {
          const fresh = data.messages.filter(m => !this.cachedChatThreadMessages.some(c => c.id === m.id));
          if (fresh.length > 0) {
            this.cachedChatThreadMessages.push(...fresh);
            this.renderChatMessages(this.cachedChatThreadMessages, true, false);
            sfx.pop();
          }
        }
      } catch (e) {
        // Quiet poll error
      }
    }, 2500);
  }

  stopChatThreadPolling() {
    if (this.chatThreadPollingTimer) {
      clearInterval(this.chatThreadPollingTimer);
      this.chatThreadPollingTimer = null;
    }
  }

  // Submit Text/Photo/Sticker Message in Thread
  async submitChatMessage(extra = {}) {
    const inputEl = this.chatInputText;
    const text = inputEl ? inputEl.value.trim() : '';

    if (!text && !this.chatAttachedPhotoData && !extra.sticker && !extra.gift) {
      if (inputEl) inputEl.focus();
      return;
    }

    const btnSend = document.getElementById('btnChatSend');
    if (btnSend) btnSend.disabled = true;

    let photoUrl = null;
    let photoExpiresAt = null;

    // Upload photo if present
    if (this.chatAttachedPhotoData) {
      try {
        const uploadRes = await fetch('/api/messages/upload-photo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.cloudToken}`
          },
          body: JSON.stringify({
            token: this.cloudToken,
            imageBase64: this.chatAttachedPhotoData.base64,
            fileName: this.chatAttachedPhotoData.fileName
          })
        });
        const uploadData = await uploadRes.json();
        if (uploadRes.ok && uploadData.success) {
          photoUrl = uploadData.photoUrl;
          photoExpiresAt = uploadData.expiresAt;
        }
      } catch (uploadErr) {
        this.showToastNotice('사진 업로드 실패: ' + uploadErr.message);
      }
    }

    try {
      const isGroupRoom = this.currentChatRoomId && this.currentChatRoomId.startsWith('group_');
      const payload = {
        token: this.cloudToken,
        roomId: this.currentChatRoomId || 'square',
        toUsername: this.currentChatTargetUser || (isGroupRoom ? 'group' : 'square'),
        content: text,
        photoUrl: photoUrl,
        photoExpiresAt: photoExpiresAt,
        type: extra.type || (extra.sticker ? 'sticker' : (photoUrl ? 'photo' : 'text')),
        sticker: extra.sticker || null,
        gift: extra.gift || null
      };

      const res = await fetch('/api/chat/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.cloudToken}`
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (res.ok && data.success && data.message) {
        if (inputEl) {
          inputEl.value = '';
          if (this.resizeChatInput) this.resizeChatInput();
          else inputEl.style.height = '22px';
        }
        this.clearChatAttachedPhoto();
        this.cachedChatThreadMessages.push(data.message);
        this.renderChatMessages(this.cachedChatThreadMessages, true, false);
        this.scrollChatToBottom(true, true); // v3.4.4: Force pin to bottom on sending
        sfx.tap();
      } else {
        this.showToastNotice(data.message || '전송 실패');
      }
    } catch (e) {
      this.showToastNotice('통신 오류로 메시지를 전송하지 못했습니다.');
    } finally {
      if (btnSend) btnSend.disabled = false;
    }
  }

  // Photo Attachment in Chat Center
  handleChatPhotoSelect(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      this.showToastNotice('이미지 파일만 첨부할 수 있습니다.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const base64 = event.target.result;
      this.chatAttachedPhotoData = {
        base64: base64,
        fileName: file.name
      };

      const banner = document.getElementById('chatPhotoPreviewBanner');
      const thumb = document.getElementById('chatPhotoPreviewThumb');
      const name = document.getElementById('chatPhotoPreviewName');
      if (banner && thumb && name) {
        thumb.src = base64;
        name.textContent = file.name;
        banner.style.display = 'flex';
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  clearChatAttachedPhoto() {
    this.chatAttachedPhotoData = null;
    const banner = document.getElementById('chatPhotoPreviewBanner');
    if (banner) banner.style.display = 'none';
  }

  // Sticker & Big Emoji Drawer (v3.5.6: elementary_girl, middle_girl, high_girl, minchae_jjanggu, etc.)
  toggleChatStickerDrawer(forcedOpen = null, initialPack = null) {
    if (!this.chatStickerDrawer) return;

    const isOpen = this.chatStickerDrawer.style.display !== 'none';
    const nextOpen = (forcedOpen !== null) ? forcedOpen : !isOpen;

    if (nextOpen) {
      this.chatStickerDrawer.style.display = 'flex';
      const targetPack = initialPack || this.activeStickerPack || 'elementary_girl';
      document.querySelectorAll('.sticker-pack-tab').forEach(t => {
        t.classList.toggle('active', t.dataset.pack === targetPack);
      });
      this.renderStickerGrid(targetPack);
    } else {
      this.chatStickerDrawer.style.display = 'none';
    }
  }

  renderStickerGrid(packId = 'elementary_girl') {
    this.activeStickerPack = packId;
    const grid = document.getElementById('chatStickerGrid');
    if (!grid) return;

    grid.innerHTML = '';
    if (typeof STICKER_PACKS === 'undefined' || !STICKER_PACKS[packId]) {
      grid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #94a3b8; padding: 20px;">스티커를 불러올 수 없습니다.</div>';
      return;
    }

    const pack = STICKER_PACKS[packId];
    pack.stickers.forEach(s => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sticker-item-btn';
      btn.title = s.name;

      if (s.imageUrl) {
        btn.innerHTML = `<img src="${s.imageUrl}" alt="${s.name}" class="sticker-item-img" style="width:100%;height:100%;object-fit:cover;border-radius:12px;"><span class="sticker-item-name">${s.name}</span>`;
      } else if (s.svg) {
        btn.innerHTML = `${s.svg}<span class="sticker-item-name">${s.name}</span>`;
      } else if (s.char) {
        btn.innerHTML = `<span style="font-size: 2.2rem;">${s.char}</span><span class="sticker-item-name">${s.name}</span>`;
      }

      btn.addEventListener('click', () => {
        this.submitChatMessage({
          type: 'sticker',
          sticker: {
            packId: pack.id,
            stickerId: s.id,
            name: s.name,
            imageUrl: s.imageUrl || null,
            svgData: s.svg || null,
            char: s.char || null
          }
        });
        this.toggleChatStickerDrawer(false);
      });

      grid.appendChild(btn);
    });
  }

  // ============================================================
  // v3.3.0 & v3.5.0 SEND GIFT MODAL CONTROLLER
  // ============================================================
  async openSendGiftModal(targetUsername = null) {
    if (!this.modalSendGift) return;

    if (!this.cloudToken || !this.data.currentUser || this.data.currentUser.isGuest) {
      this.showToastNotice('선물 보내기는 3초 간편 로그인이 필요해요! 🔑');
      this.openAuthModal('login');
      return;
    }

    const myUsername = (this.data.currentUser && (this.data.currentUser.username || this.data.currentUser.name)) || '';

    let effTarget = targetUsername || this.currentSendGiftTargetUser || this.currentChatTargetUser;
    if (typeof effTarget === 'object' && effTarget) {
      effTarget = effTarget.username || effTarget.name;
    }
    effTarget = (effTarget || '').trim();

    // If in group room and no target user selected, pick first other member
    if (!effTarget || effTarget === 'square') {
      if (this.currentGroupMeta && Array.isArray(this.currentGroupMeta.members)) {
        const others = this.currentGroupMeta.members.filter(m => m !== myUsername);
        if (others.length > 0) {
          effTarget = others[0];
        }
      }
    }

    if (!effTarget || effTarget === 'square') {
      this.showToastNotice('선물을 받을 친구를 먼저 선택해 주세요! 👥');
      return;
    }

    this.currentSendGiftTargetUser = effTarget;
    this.selectedGiftItem = null;

    const targetTitle = document.getElementById('giftModalTargetTitle');
    const targetNameEl = document.getElementById('giftTargetName');
    const targetAvatarEl = document.getElementById('giftTargetAvatar');
    const myPointsEl = document.getElementById('giftMyPointsDisplay');
    const btnSubmit = document.getElementById('btnSubmitSendGift');
    const customMsgInput = document.getElementById('giftCustomMessage');

    if (targetTitle) targetTitle.textContent = `${effTarget}님에게 선물 보내기`;
    if (targetNameEl) targetNameEl.textContent = effTarget;
    if (targetAvatarEl) targetAvatarEl.innerHTML = '🌸';
    if (myPointsEl) myPointsEl.textContent = `${this.data.currentUser.totalPoints || 0}P`;
    if (customMsgInput) customMsgInput.value = '';
    if (btnSubmit) {
      btnSubmit.disabled = true;
      btnSubmit.innerHTML = '선물을 선택해주세요';
    }

    // Fetch and render gift catalog (v3.4.3: reset to all category and ensure tab consistency)
    this.selectGiftCategory('all');
    this.modalSendGift.classList.add('active');
    sfx.combo();
  }

  closeSendGiftModal() {
    if (this.modalSendGift) this.modalSendGift.classList.remove('active');
    this.selectedGiftItem = null;
  }

  selectGiftCategory(cat) {
    const tabs = document.querySelectorAll('.gift-cat-tab');
    tabs.forEach(t => {
      const tabCat = t.dataset.cat || t.getAttribute('data-cat');
      if (tabCat === cat) {
        t.classList.add('active');
        try {
          t.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        } catch (e) {}
      } else {
        t.classList.remove('active');
      }
    });
    this.renderGiftCatalog(cat);
    try {
      if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
    } catch (e) {}
  }

  async renderGiftCatalog(category = 'all') {
    const grid = document.getElementById('giftCatalogGrid');
    if (!grid) return;

    if (!this.giftCatalogCache) {
      try {
        const res = await fetch('/api/chat/catalog');
        const data = await res.json();
        if (data.success && data.gifts) {
          this.giftCatalogCache = data.gifts;
        }
      } catch (e) {}
    }

    const catalog = this.giftCatalogCache || window.FALLBACK_GIFT_CATALOG || {};
    const myPoints = (this.data.currentUser && this.data.currentUser.totalPoints) || 0;

    grid.innerHTML = '';
    const allGifts = Object.values(catalog);
    const giftEntries = allGifts.filter(g => {
      if (category === 'all') return true;
      if (category === 'game') return g.category === 'game' || g.type === 'item' || g.type === 'shield';
      if (category === 'cafe') return g.category === 'cafe';
      if (category === 'food') return g.category === 'food';
      if (category === 'store') return g.category === 'store';
      return g.category === category || g.type === category;
    });

    if (giftEntries.length === 0) {
      grid.innerHTML = '<div style="grid-column: 1/-1; padding: 24px; text-align: center; color: #94a3b8; font-size: 0.9rem;">선물이 준비 중입니다. 🎁</div>';
      return;
    }

    giftEntries.forEach(gift => {
      const card = document.createElement('div');
      const canAfford = myPoints >= gift.price;
      card.className = `gift-item-card ${canAfford ? '' : 'disabled'}`;
      card.dataset.giftId = gift.id;

      const catBadges = {
        game: '🎮 퀴즈아이템',
        cafe: '☕ 카페·디저트',
        food: '🍗 치킨·버거',
        store: '🎁 편의점·쇼핑',
        classic: '💖 감동선물'
      };
      const catBadge = catBadges[gift.category] || '🎁 선물';

      card.innerHTML = `
        <span class="gift-cat-badge" style="font-size: 0.68rem; font-weight: 700; color: #db2777; background: #fdf2f8; padding: 2px 8px; border-radius: 8px; margin-bottom: 6px;">${catBadge}</span>
        <div class="gift-icon-display">${gift.icon}</div>
        <div class="gift-title-display">${gift.name}</div>
        <div class="gift-desc-display">${gift.desc}</div>
        <div class="gift-price-badge">${gift.price} P</div>
      `;

      if (canAfford) {
        card.addEventListener('click', () => {
          document.querySelectorAll('.gift-item-card').forEach(c => c.classList.remove('selected'));
          card.classList.add('selected');
          this.selectedGiftItem = gift;

          const btnSubmit = document.getElementById('btnSubmitSendGift');
          if (btnSubmit) {
            btnSubmit.disabled = false;
            btnSubmit.innerHTML = `🎁 ${gift.name} 선물하기 (${gift.price}P)`;
          }
          try {
            if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
          } catch (e) {}
        });
      }

      grid.appendChild(card);
    });
  }

  async submitSendGift() {
    if (this.isSendingGift) return; // v3.5.3: Prevent duplicate concurrent gift sends
    if (!this.selectedGiftItem) {
      this.showToastNotice('선물을 먼저 선택해 주세요! 🎁');
      return;
    }

    let targetUser = this.currentSendGiftTargetUser || this.currentChatTargetUser;
    if (typeof targetUser === 'object' && targetUser) {
      targetUser = targetUser.username || targetUser.name;
    }
    targetUser = (targetUser || '').trim();

    if (!targetUser || targetUser === 'square') {
      this.showToastNotice('선물 받을 친구가 올바르지 않습니다.');
      return;
    }

    this.isSendingGift = true;
    const customMsg = (document.getElementById('giftCustomMessage')?.value || '').trim();
    const btnSubmit = document.getElementById('btnSubmitSendGift');
    if (btnSubmit) {
      btnSubmit.disabled = true;
      btnSubmit.innerHTML = '선물 포장 및 전송 중... 🚀';
    }

    try {
      const res = await fetch('/api/chat/send-gift', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.cloudToken}`
        },
        body: JSON.stringify({
          token: this.cloudToken,
          giftId: this.selectedGiftItem.id,
          toUsername: targetUser,
          roomId: this.currentChatRoomId,
          message: customMsg
        })
      });

      let data = null;
      try {
        data = await res.json();
      } catch (parseErr) {
        console.error('[Send Gift] JSON Parse Error:', parseErr);
      }

      if (res.ok && data && data.success) {
        // Update local points
        if (typeof data.remainingPoints === 'number' && this.data.currentUser) {
          this.data.currentUser.totalPoints = data.remainingPoints;
          DataManager.save(this.data);
          this.renderUserProfile();
        }

        try {
          if (this.confetti && typeof this.confetti.explode === 'function') {
            this.confetti.explode();
          }
          if (typeof sfx !== 'undefined' && typeof sfx.applause === 'function') {
            sfx.applause();
          }
        } catch (sErr) {}

        this.closeSendGiftModal();
        this.showToastNotice(`🎁 ${targetUser}님에게 [${this.selectedGiftItem.name}] 선물을 보냈어요! ✨`);

        // If thread is active, safely append message with deduplication
        if (data.message && this.currentChatRoomId) {
          if (!Array.isArray(this.cachedChatThreadMessages)) {
            this.cachedChatThreadMessages = [];
          }
          const alreadyExists = this.cachedChatThreadMessages.some(m => m.id === data.message.id);
          if (!alreadyExists) {
            this.cachedChatThreadMessages.push(data.message);
            this.renderChatMessages(this.cachedChatThreadMessages, true, false);
            this.scrollChatToBottom(false, true);
          }
        }
      } else {
        const errorMsg = (data && data.message) ? data.message : `선물 전송 실패 (${res.status})`;
        this.showToastNotice(errorMsg);
      }
    } catch (e) {
      console.error('[Send Gift Error]', e);
      this.showToastNotice(`선물 전송 실패: ${e.message || '통신 상태를 확인해주세요.'}`);
    } finally {
      this.isSendingGift = false;
      if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = '선물 보내기 🎁';
      }
    }
  }

  async claimGift(messageId) {
    try {
      if (this.confetti && typeof this.confetti.explode === 'function') {
        this.confetti.explode();
      }
      if (typeof sfx !== 'undefined' && typeof sfx.fanfare === 'function') {
        sfx.fanfare();
      }
    } catch (e) {}

    // Tell server and refresh profile
    if (this.cloudToken) {
      try {
        fetch('/api/chat/claim-gift', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.cloudToken}`
          },
          body: JSON.stringify({ token: this.cloudToken, messageId })
        }).catch(() => {});
        await this.refreshCloudUserProfile();
      } catch (err) {}
    }

    this.showToastNotice('🎁 선물이 내 보관함에 안전하게 반영되었습니다! ✨');
    this.openInventoryModal('gifts');
  }

  // ============================================================
  // v3.5.3 INVENTORY / 내 보관함 CONTROLLER
  // ============================================================
  async refreshCloudUserProfile() {
    if (!this.cloudToken) return;
    try {
      const res = await fetch('/api/user/profile', {
        headers: { 'Authorization': `Bearer ${this.cloudToken}` }
      });
      if (res.ok) {
        const body = await res.json();
        if (body.success && body.user) {
          const u = body.user;
          this.data.currentUser.name = u.name || u.username;
          this.data.currentUser.totalPoints = u.totalPoints || this.data.currentUser.totalPoints;
          this.data.currentUser.gifts = Array.isArray(u.gifts) ? u.gifts : (this.data.currentUser.gifts || []);
          if (u.items && typeof u.items === 'object') {
            this.items = Object.assign(this.items || {}, u.items);
          }
          if (typeof u.shields === 'number') {
            this.shields = u.shields;
            localStorage.setItem('haru_game_shields', this.shields);
          }
          DataManager.save(this.data);
          this.renderUserProfile();
        }
      }
    } catch (e) {
      console.warn('[Haru Matchum] Profile refresh error:', e);
    }
  }

  updateInventoryBadges() {
    const gifts = (this.data && this.data.currentUser && Array.isArray(this.data.currentUser.gifts)) 
      ? this.data.currentUser.gifts 
      : [];
    const count = gifts.length;
    const badgeEl = document.getElementById('invGiftsBadgeCount');
    if (badgeEl) badgeEl.textContent = count;

    const headerBadge = document.getElementById('headerInvBadge');
    if (headerBadge) {
      if (count > 0) {
        headerBadge.textContent = count > 99 ? '99+' : count;
        headerBadge.style.display = 'block';
      } else {
        headerBadge.style.display = 'none';
      }
    }
  }

  openInventoryModal(tab = 'gifts') {
    if (!this.modalInventory) {
      this.modalInventory = document.getElementById('modalInventory');
    }
    if (!this.modalInventory) return;

    this.modalInventory.classList.add('active');
    this.switchInventoryTab(tab);
    try {
      if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
    } catch (e) {}
  }

  closeInventoryModal() {
    if (this.modalInventory) {
      this.modalInventory.classList.remove('active');
    }
  }

  switchInventoryTab(tab = 'gifts') {
    const tabGifts = document.getElementById('tabInvGifts');
    const tabItems = document.getElementById('tabInvItems');
    const tabAcc = document.getElementById('tabInvAcc');
    const viewGifts = document.getElementById('invViewGifts');
    const viewItems = document.getElementById('invViewItems');
    const viewAcc = document.getElementById('invViewAcc');

    [tabGifts, tabItems, tabAcc].forEach(t => t && t.classList.remove('active'));
    if (viewGifts) viewGifts.style.display = 'none';
    if (viewItems) viewItems.style.display = 'none';
    if (viewAcc) viewAcc.style.display = 'none';

    if (tab === 'items') {
      if (tabItems) tabItems.classList.add('active');
      if (viewItems) viewItems.style.display = 'block';
      this.renderInventoryItems();
    } else if (tab === 'acc') {
      if (tabAcc) tabAcc.classList.add('active');
      if (viewAcc) viewAcc.style.display = 'block';
      this.renderInventoryAccessories();
    } else {
      if (tabGifts) tabGifts.classList.add('active');
      if (viewGifts) viewGifts.style.display = 'block';
      this.renderInventoryGifts();
    }
    try {
      if (typeof sfx !== 'undefined' && typeof sfx.tap === 'function') sfx.tap();
    } catch (e) {}
  }

  renderInventoryGifts() {
    const container = document.getElementById('invGiftsContainer');
    if (!container) return;

    const gifts = (this.data && this.data.currentUser && Array.isArray(this.data.currentUser.gifts))
      ? this.data.currentUser.gifts
      : [];

    this.updateInventoryBadges();

    if (gifts.length === 0) {
      container.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 40px 16px; color: #64748b;">
          <div style="font-size: 3rem; margin-bottom: 10px;">🎁</div>
          <div style="font-size: 1rem; font-weight: 800; color: #1e293b; margin-bottom: 6px;">아직 받은 선물이 없어요</div>
          <div style="font-size: 0.8rem; color: #94a3b8; line-height: 1.5; margin-bottom: 16px;">
            친구에게 먼저 맛있는 디저트나 치킨 선물을 보내보세요!<br>친구의 답장 선물과 보너스 포인트가 도착합니다 ✨
          </div>
          <button type="button" onclick="window.haruApp.closeInventoryModal(); window.haruApp.openChatAppModal();" style="background: var(--gradient-primary); color: white; border: none; padding: 9px 18px; border-radius: 20px; font-weight: 800; font-size: 0.82rem; cursor: pointer;">
            💬 대화방에서 선물하러 가기
          </button>
        </div>
      `;
      return;
    }

    // Render in reverse chronological order (newest first)
    const reversed = typeof gifts.toReversed === 'function' ? gifts.toReversed() : [...gifts].reverse();
    container.innerHTML = reversed.map(gift => `
      <div class="inv-gift-card">
        <div class="inv-gift-icon">${escapeHtml(gift.icon || '🎁')}</div>
        <div class="inv-gift-title">${escapeHtml(gift.name || '특별한 선물')}</div>
        <div class="inv-gift-from">보낸 사람: ${escapeHtml(gift.fromName || gift.fromUsername || '친구')}</div>
        <div class="inv-gift-date">수령일: ${escapeHtml(gift.kstDate || '최근')}</div>
        ${gift.bonusPoints ? `<div class="inv-gift-bonus">+${Number(gift.bonusPoints)}P 보너스 획득</div>` : ''}
      </div>
    `).join('');
  }

  renderInventoryItems() {
    const shieldCountEl = document.getElementById('invShieldCount');
    if (shieldCountEl) {
      shieldCountEl.textContent = `${this.shields || 0}/2개`;
    }

    const container = document.getElementById('invItemsContainer');
    if (!container) return;

    const gameItems = [
      { key: 'heart', name: '하트수호', emoji: '💖', desc: '오답 시 하트 보호' },
      { key: 'eraser5050', name: '50:50 요술봉', emoji: '🪄', desc: '오답 보기 2개 제거' },
      { key: 'booster2x', name: '2배 로켓', emoji: '🚀', desc: '라운드 획득 포인트 2배' },
      { key: 'clover', name: '클로버 패스', emoji: '🍀', desc: '어려운 문제 통과' },
      { key: 'timemachine', name: '타임머신 시계', emoji: '⏳', desc: '제한 시간 넉넉 연장' },
      { key: 'magnet', name: '정답 자석', emoji: '🧲', desc: '정답 보기 강력 유인' }
    ];

    container.innerHTML = gameItems.map(item => {
      const count = (this.items && this.items[item.key]) || 0;
      return `
        <div class="inv-item-card">
          <div class="inv-item-emoji">${item.emoji}</div>
          <div class="inv-item-name">${item.name}</div>
          <div class="inv-item-desc">${item.desc}</div>
          <div class="inv-item-count">보유: ${count}개</div>
        </div>
      `;
    }).join('');
  }

  renderInventoryAccessories() {
    const container = document.getElementById('invAccContainer');
    if (!container) return;

    const ownedList = (this.data && this.data.currentUser && Array.isArray(this.data.currentUser.inventoryAccessories))
      ? this.data.currentUser.inventoryAccessories
      : [];

    if (ownedList.length === 0) {
      container.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 30px 10px; color: #94a3b8; font-size: 0.85rem;">
          보유한 아바타 치장품이 없습니다.<br>상점에서 모자, 의상, 악세사리를 구매해 보세요! 🎀
        </div>
      `;
      return;
    }

    container.innerHTML = ownedList.map(accId => {
      return `
        <div style="background: white; border: 1.5px solid #f1f5f9; border-radius: 12px; padding: 10px 6px; text-align: center; box-shadow: 0 2px 6px rgba(0,0,0,0.04);">
          <div style="font-size: 1.8rem; margin-bottom: 2px;">👑</div>
          <div style="font-size: 0.76rem; font-weight: 800; color: #1e293b;">${accId}</div>
          <div style="font-size: 0.68rem; color: #10b981; font-weight: 700; margin-top: 2px;">보유중</div>
        </div>
      `;
    }).join('');
  }

  // ============================================================
  // v3.5.0 MULTI-USER CHAT & FRIEND INVITATION CONTROLLER
  // ============================================================
  async openInviteFriendsModal(mode = 'invite') {
    const modal = document.getElementById('modalChatInviteFriends');
    if (!modal) return;

    if (!this.cloudToken || !this.data.currentUser || this.data.currentUser.isGuest) {
      this.showToastNotice('친구 초대 및 그룹 대화는 3초 간편 로그인이 필요해요! 🔑');
      this.openAuthModal('login');
      return;
    }

    this.inviteFriendsMode = mode;
    this.selectedInviteUsernames = new Set();

    const titleEl = document.getElementById('inviteModalTitle');
    const groupNameWrap = document.getElementById('groupNameInputWrap');
    const groupNameInput = document.getElementById('inputCustomGroupName');
    const container = document.getElementById('inviteFriendsListContainer');
    const btnSubmit = document.getElementById('btnSubmitInviteFriends');
    const submitText = document.getElementById('btnSubmitInviteText');

    if (groupNameInput) groupNameInput.value = '';

    const is1on1 = this.currentChatRoomId && !this.currentChatRoomId.startsWith('group_') && this.currentChatRoomId !== 'square' && this.currentChatTargetUser;

    if (mode === 'create') {
      if (titleEl) titleEl.textContent = '새 그룹 대화방 만들기';
      if (groupNameWrap) groupNameWrap.style.display = 'block';
      if (submitText) submitText.textContent = '그룹방 만들기 (0명)';
    } else {
      if (titleEl) titleEl.textContent = '대화방에 친구 초대하기';
      if (groupNameWrap) groupNameWrap.style.display = is1on1 ? 'block' : 'none';
      if (submitText) submitText.textContent = '친구 초대하기 (0명)';
    }

    if (btnSubmit) btnSubmit.disabled = true;
    modal.classList.add('active');
    sfx.combo();

    if (container) {
      container.innerHTML = '<div style="text-align: center; padding: 20px; color: #94a3b8;">친구 목록 불러오는 중... 👥</div>';
    }

    try {
      const res = await fetch('/api/leaderboard?mode=all&type=daily');
      const data = await res.json();
      const myUsername = (this.data.currentUser && (this.data.currentUser.username || this.data.currentUser.name)) || '';

      if (!res.ok || !data.success || !data.leaderboard) {
        if (container) container.innerHTML = '<div style="text-align: center; padding: 20px; color: #f43f5e;">친구 목록을 불러오지 못했습니다.</div>';
        return;
      }

      // Filter out self
      const allUsers = data.leaderboard.filter(u => u.username !== myUsername && u.name !== myUsername);
      if (allUsers.length === 0) {
        if (container) container.innerHTML = '<div style="text-align: center; padding: 20px; color: #94a3b8;">초대 가능한 친구가 없습니다.</div>';
        return;
      }

      container.innerHTML = '';

      // Determine existing members
      const existingMembers = new Set();
      if (mode === 'invite') {
        if (this.currentChatRoomId && this.currentChatRoomId.startsWith('group_') && this.currentGroupMeta && this.currentGroupMeta.members) {
          this.currentGroupMeta.members.forEach(m => existingMembers.add(m));
        } else if (this.currentChatTargetUser) {
          existingMembers.add(this.currentChatTargetUser);
        }
      }

      allUsers.forEach(user => {
        const item = document.createElement('div');
        const isAlreadyMember = existingMembers.has(user.username);
        item.className = `invite-friend-item ${isAlreadyMember ? 'disabled' : ''}`;
        
        const avatarHtml = typeof renderCompositeAvatar === 'function'
          ? renderCompositeAvatar(user.avatar || '🌸', user.avatarAccessories || {}, 38, false, 'compact')
          : `<div style="font-size: 1.4rem;">${user.avatar || '🌸'}</div>`;

        item.innerHTML = `
          <div class="invite-friend-left">
            <div class="invite-friend-avatar">${avatarHtml}</div>
            <div class="invite-friend-info">
              <span class="invite-friend-name">${escapeHtml(user.name || user.username)} ${isAlreadyMember ? '<span style="font-size: 0.72rem; color: #64748b; font-weight: 600;">(참여 중)</span>' : ''}</span>
              <span class="invite-friend-meta">${escapeHtml(user.grade || '일반')} · ${Number(user.totalPoints) || 0}P</span>
            </div>
          </div>
          <input type="checkbox" class="invite-checkbox" data-username="${escapeHtml(user.username)}" ${isAlreadyMember ? 'checked disabled' : ''}>
        `;

        if (!isAlreadyMember) {
          item.addEventListener('click', (e) => {
            if (e.target.tagName.toLowerCase() === 'input') return;
            const cb = item.querySelector('.invite-checkbox');
            if (cb) {
              cb.checked = !cb.checked;
              cb.dispatchEvent(new Event('change'));
            }
          });

          const checkbox = item.querySelector('.invite-checkbox');
          if (checkbox) {
            checkbox.addEventListener('change', () => {
              if (checkbox.checked) {
                this.selectedInviteUsernames.add(user.username);
                item.classList.add('selected');
              } else {
                this.selectedInviteUsernames.delete(user.username);
                item.classList.remove('selected');
              }
              const count = this.selectedInviteUsernames.size;
              if (btnSubmit) btnSubmit.disabled = (count === 0);
              if (submitText) {
                submitText.textContent = (mode === 'create')
                  ? `그룹방 만들기 (${count}명)`
                  : `친구 초대하기 (${count}명)`;
              }
            });
          }
        }

        container.appendChild(item);
      });
    } catch (e) {
      if (container) container.innerHTML = '<div style="text-align: center; padding: 20px; color: #f43f5e;">네트워크 오류가 발생했습니다.</div>';
    }
  }

  closeInviteFriendsModal() {
    const modal = document.getElementById('modalChatInviteFriends');
    if (modal) modal.classList.remove('active');
    this.selectedInviteUsernames = new Set();
  }

  async submitInviteFriends() {
    const selected = Array.from(this.selectedInviteUsernames || []);
    if (selected.length === 0) {
      this.showToastNotice('초대할 친구를 1명 이상 선택해 주세요! 👥');
      return;
    }

    const btnSubmit = document.getElementById('btnSubmitInviteFriends');
    const submitText = document.getElementById('btnSubmitInviteText');
    const customGroupName = (document.getElementById('inputCustomGroupName')?.value || '').trim();

    if (btnSubmit) btnSubmit.disabled = true;
    if (submitText) submitText.textContent = '처리 중... 🚀';

    try {
      if (this.inviteFriendsMode === 'create') {
        const res = await fetch('/api/chat/create-group', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.cloudToken}`
          },
          body: JSON.stringify({
            token: this.cloudToken,
            members: selected,
            name: customGroupName
          })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          this.closeInviteFriendsModal();
          this.showToastNotice(`👥 [${data.group.name}] 그룹 대화방이 생성되었습니다! ✨`);
          this.enterChatRoom(data.roomId, null, data.group.name, '👥', {});
          sfx.fanfare();
        } else {
          this.showToastNotice(data.message || '그룹방 생성 실패');
        }
      } else {
        // invite mode
        const res = await fetch('/api/chat/invite', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.cloudToken}`
          },
          body: JSON.stringify({
            token: this.cloudToken,
            roomId: this.currentChatRoomId,
            otherUser: this.currentChatTargetUser,
            members: selected
          })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          this.closeInviteFriendsModal();
          this.showToastNotice(`👋 친구 ${selected.length}명을 초대했습니다! ✨`);
          this.enterChatRoom(data.roomId, null, data.group.name, '👥', {});
          sfx.combo();
        } else {
          this.showToastNotice(data.message || '친구 초대 실패');
        }
      }
    } catch (e) {
      this.showToastNotice('통신 오류로 처리하지 못했습니다.');
    } finally {
      if (btnSubmit) btnSubmit.disabled = false;
    }
  }

  // ============================================================
  // What's New & Update Notice Modal (Version-Aware Dynamic Engine)
  // ============================================================
  async checkWhatsNewPopup() {
    let currentVer = this.APP_VERSION || '3.3.0';
    try {
      if (!this.versionMeta) {
        const res = await fetch('/api/version');
        if (res.ok) {
          this.versionMeta = await res.json();
          if (this.versionMeta && this.versionMeta.version) {
            currentVer = this.versionMeta.version;
          }
        }
      }
    } catch (e) {}

    // Check if user already dismissed THIS specific version
    const dismissedVersion = localStorage.getItem('haru_dismissed_update_version');
    if (dismissedVersion === currentVer) {
      return; // Already dismissed for this exact version
    }

    // Do not pop up if currently in middle of quiz
    if (this.currentViewName && this.currentViewName !== 'home') return;

    this.openWhatsNewModal();
  }

  openWhatsNewModal() {
    if (!this.modalWhatsNew) return;

    const currentVer = (this.versionMeta && this.versionMeta.version) || this.APP_VERSION || '3.8.0';
    const badge = document.getElementById('whatsNewVersionBadge');
    if (badge) badge.textContent = `v${currentVer}`;

    const headlineEl = document.getElementById('whatsNewHeadline');
    if (headlineEl && this.versionMeta && this.versionMeta.name) {
      headlineEl.textContent = this.versionMeta.name;
    }

    const releaseDesc = document.getElementById('whatsNewReleaseDesc');
    if (releaseDesc && this.versionMeta && this.versionMeta.releaseNotes) {
      releaseDesc.textContent = this.versionMeta.releaseNotes;
    }

    const featureList = document.getElementById('whatsNewFeatureList');
    if (featureList && this.versionMeta && Array.isArray(this.versionMeta.features) && this.versionMeta.features.length > 0) {
      featureList.innerHTML = this.versionMeta.features.map(f => `
        <div class="update-feature-card">
          <div class="update-card-icon">${escapeHtml(f.icon || '✨')}</div>
          <div class="update-card-content">
            <div class="update-card-title">${escapeHtml(f.title || '')}</div>
            <div class="update-card-desc">${escapeHtml(f.desc || '')}</div>
          </div>
        </div>
      `).join('');
    }

    this.modalWhatsNew.classList.add('active');
    if (typeof sfx !== 'undefined' && sfx.combo) sfx.combo();
  }

  closeWhatsNewModal() {
    if (this.modalWhatsNew) {
      this.modalWhatsNew.classList.remove('active');
    }
  }

  dismissWhatsNewForever() {
    const currentVer = (this.versionMeta && this.versionMeta.version) || this.APP_VERSION || '3.2.0';
    try {
      // Store the specific version that the user dismissed!
      localStorage.setItem('haru_dismissed_update_version', currentVer);
    } catch (e) {}
    this.closeWhatsNewModal();
    this.showToastNotice(`📢 v${currentVer} 업데이트 알림을 더 이상 표시하지 않습니다.`);
  }

  handleReviveQuiz() {
    this.isReviveQuiz = true;
    this.reviveMode = this.currentMode;
    this.reviveLevel = this.selectedLevel;
    this.roundCorrectCount = 0;
    this.currentIndex = 0;
    this.currentScore = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.selectedOption = null;

    // Pick 1 random question matching the subject / level
    const bank = this.getActiveBank();
    let pool = bank;
    if (this.reviveMode === 'level_daily' && this.reviveLevel) {
      const filtered = bank.filter(q => q.level && q.level.includes(this.reviveLevel));
      pool = (filtered.length >= 1) ? filtered : bank;
    }
    this.activeQuestions = this.getRandomQuestionsFromPool(pool, 1).map(q => this.shuffleQuestionOptions(q));

    const roundBadge = document.getElementById('quizRoundBadge');
    if (roundBadge) {
      const levelPrefix = (this.reviveMode === 'level_daily' && this.reviveLevel) ? `${this.reviveLevel} ` : '';
      roundBadge.textContent = `💫 ${levelPrefix}부활 퀴즈 (1문제)`;
      roundBadge.style.display = 'inline-block';
    }

    this.switchView('quiz');
    this.renderCurrentQuestion();
    this.renderShieldStatus();
    this.renderItemBar();
    this.saveActiveQuizSession();
  }

  openGameGuideModal() {
    if (this.modalGameGuide) this.modalGameGuide.classList.add('active');
  }

  closeGameGuideModal() {
    if (this.modalGameGuide) this.modalGameGuide.classList.remove('active');
  }

  // ============================================================
  // Active Quiz Session Auto-Save & Mobile Resume (App Switch / KakaoTalk)
  // ============================================================
  saveActiveQuizSession() {
    if (this.currentViewName !== 'quiz' || !this.activeQuestions || !Array.isArray(this.activeQuestions) || this.activeQuestions.length === 0) {
      return;
    }
    if (typeof this.currentIndex !== 'number' || this.currentIndex < 0 || this.currentIndex >= this.activeQuestions.length) {
      this.clearActiveQuizSession();
      return;
    }
    const session = {
      date: getKSTDateString(),
      quizSubject: this.quizSubject || 'spelling',
      currentMode: this.currentMode || 'daily',
      selectedLevel: this.selectedLevel || null,
      currentRound: this.currentRound || 1,
      currentIndex: this.currentIndex || 0,
      roundCorrectCount: this.roundCorrectCount || 0,
      currentScore: this.currentScore || 0,
      combo: this.combo || 0,
      maxCombo: this.maxCombo || 0,
      selectedOption: this.selectedOption !== undefined ? this.selectedOption : null,
      luckyBoxDroppedThisRound: !!this.luckyBoxDroppedThisRound,
      activeItemHeart: !!this.activeItemHeart,
      pointMultiplier: this.pointMultiplier || 1,
      activeItemMagnet: !!this.activeItemMagnet,
      activeItem5050Indices: this.activeItem5050Indices || [],
      isHintOpen: !!this.isHintOpen,
      isReviveQuiz: !!this.isReviveQuiz,
      reviveMode: this.reviveMode || null,
      reviveLevel: this.reviveLevel || null,
      activeQuestions: this.activeQuestions,
      savedAt: Date.now()
    };
    try {
      localStorage.setItem('haru_active_quiz_session', JSON.stringify(session));
    } catch (e) {
      console.warn('[Session] Failed to auto-save active quiz session', e);
    }
  }

  clearActiveQuizSession() {
    try {
      localStorage.removeItem('haru_active_quiz_session');
    } catch (e) {}
    const resumeBanner = document.getElementById('resumeQuizBanner');
    if (resumeBanner) resumeBanner.style.display = 'none';
  }

  restoreActiveQuizSession() {
    try {
      const raw = localStorage.getItem('haru_active_quiz_session');
      if (!raw) return false;
      const session = JSON.parse(raw);
      const today = getKSTDateString();

      // Check date validity (expire on midnight date transition)
      if (session.date !== today) {
        this.clearActiveQuizSession();
        return false;
      }

      if (!session.activeQuestions || !Array.isArray(session.activeQuestions) || session.activeQuestions.length === 0) {
        this.clearActiveQuizSession();
        return false;
      }
      if (typeof session.currentIndex === 'number' && session.currentIndex >= session.activeQuestions.length) {
        this.clearActiveQuizSession();
        return false;
      }

      // Restore session properties
      this.quizSubject = session.quizSubject || 'spelling';
      this.currentMode = session.currentMode || 'daily';
      this.selectedLevel = session.selectedLevel || null;
      this.currentRound = session.currentRound || 1;
      this.currentIndex = session.currentIndex || 0;
      this.roundCorrectCount = session.roundCorrectCount || 0;
      this.currentScore = session.currentScore || 0;
      this.combo = session.combo || 0;
      this.maxCombo = session.maxCombo || 0;
      this.selectedOption = session.selectedOption !== undefined ? session.selectedOption : null;
      this.luckyBoxDroppedThisRound = !!session.luckyBoxDroppedThisRound;
      this.activeItemHeart = !!session.activeItemHeart;
      this.pointMultiplier = session.pointMultiplier || 1;
      this.activeItemMagnet = !!session.activeItemMagnet;
      this.activeItem5050Indices = session.activeItem5050Indices || [];
      this.isHintOpen = !!session.isHintOpen;
      this.isReviveQuiz = !!session.isReviveQuiz;
      this.reviveMode = session.reviveMode || null;
      this.reviveLevel = session.reviveLevel || null;
      this.activeQuestions = session.activeQuestions;

      // Apply subject theme & mode
      this.setQuizSubject(this.quizSubject);

      // Switch to quiz view
      this.switchView('quiz');

      // Update round badge text
      const roundBadge = document.getElementById('quizRoundBadge');
      if (roundBadge) {
        if (this.isReviveQuiz) {
          const levelPrefix = (this.reviveMode === 'level_daily' && this.reviveLevel) ? `${this.reviveLevel} ` : '';
          roundBadge.textContent = `💫 ${levelPrefix}부활 퀴즈 (1문제)`;
        } else if (this.currentMode === 'level_daily') {
          roundBadge.textContent = `🎯 ${this.selectedLevel} · 라운드 ${this.currentRound}`;
        } else {
          roundBadge.textContent = `라운드 ${this.currentRound}`;
        }
        roundBadge.style.display = 'inline-block';
      }

      // Render current question
      this.renderCurrentQuestion();

      // If 50:50 wand was used on this question, re-apply erased styles
      if (this.activeItem5050Indices && this.activeItem5050Indices.length > 0) {
        const buttons = document.querySelectorAll('.option-btn');
        this.activeItem5050Indices.forEach(idx => {
          if (buttons[idx]) {
            buttons[idx].classList.add('erased');
            const q = this.activeQuestions[this.currentIndex];
            if (q && q.options && q.options[idx]) {
              buttons[idx].innerHTML = `
                <span style="text-decoration: line-through; opacity: 0.4;">${idx + 1}. ${q.options[idx]}</span>
                <span class="opt-icon" style="font-size: 0.8rem; color: #94a3b8;">💨 뿅! 지워짐</span>
              `;
            }
          }
        });
      }

      // If hint box was opened, re-display hint box
      if (this.isHintOpen) {
        const hintBox = document.getElementById('quizHintBox');
        const hintText = document.getElementById('quizHintText');
        const q = this.activeQuestions[this.currentIndex];
        if (hintBox && hintText && q) {
          let text = q.dictDefinition || q.meaning || q.explanation || '';
          if (q.standardWord) {
            text = `💡 <strong>[표준어 어원 힌트]</strong> '${q.standardWord}'의 올바른 맞춤법 원리를 생각해보세요!<br>${text}`;
          } else if (q.hanjaWord) {
            text = `💡 <strong>[한자 어휘 힌트]</strong> '${q.hanjaWord}'의 한자 구성과 뜻을 떠올려보세요!<br>${text}`;
          } else if (q.englishWord) {
            text = `💡 <strong>[영어 철자 힌트]</strong> 발음: <code>${q.phonetic || ''}</code> / 뜻: <strong>${q.meaning || ''}</strong><br>${text}`;
          }
          hintText.innerHTML = text;
          hintBox.style.display = 'block';
        }
      }

      // If question was already answered before app switch, re-apply answered UI state
      if (this.selectedOption !== null && this.selectedOption !== undefined) {
        this.restoreAnsweredQuestionState(this.selectedOption);
      }

      const modeTitle = this.currentMode === 'level_daily' ? `[${this.selectedLevel}] ` : '';
      this.showToastNotice(`🌸 진행 중이던 ${modeTitle}라운드 ${this.currentRound} (Q${this.currentIndex + 1})를 이어서 진행합니다!`);
      return true;
    } catch (e) {
      console.error('[Session] Error restoring quiz session:', e);
      this.clearActiveQuizSession();
      return false;
    }
  }

  restoreAnsweredQuestionState(selectedIndex) {
    const q = this.activeQuestions[this.currentIndex];
    if (!q) return;
    const isCorrect = selectedIndex === q.answerIndex;
    const allButtons = document.querySelectorAll('.option-btn');
    allButtons.forEach((b, i) => {
      b.disabled = true;
      if (i === q.answerIndex) {
        b.classList.add('correct');
        const icon = b.querySelector('.opt-icon');
        if (icon) icon.textContent = '⭕ 정답!';
      } else if (i === selectedIndex && !isCorrect) {
        b.classList.add('wrong');
        const icon = b.querySelector('.opt-icon');
        if (icon) icon.textContent = '❌ 오답';
      }
    });

    const expCard = document.getElementById('quizExplanation');
    if (expCard) expCard.classList.add('active');
    const expText = document.getElementById('expText');
    if (expText) expText.textContent = q.explanation;
    const expRule = document.getElementById('expRule');
    if (expRule) expRule.textContent = `규정/출전: ${q.rule || q.category}`;

    const sentenceAnswerWord = (q.options && q.answerIndex !== undefined && q.options[q.answerIndex]) 
      ? q.options[q.answerIndex] 
      : (q.standardWord || q.hanjaWord || q.englishWord || '');
    const blankEl = document.querySelector('.quiz-blank');
    if (blankEl) {
      blankEl.textContent = ` ${sentenceAnswerWord} `;
      blankEl.classList.add('answered');
    }

    const nextBtn = document.getElementById('btnQuizNext');
    if (nextBtn) {
      nextBtn.disabled = false;
      const total = this.activeQuestions.length;
      nextBtn.textContent = (this.currentIndex === total - 1) ? '결과 확인하기 🎉' : '다음 문제로 ✨';
    }
  }

  updateResumeQuizBanner() {
    const banner = document.getElementById('resumeQuizBanner');
    if (!banner) return;
    try {
      const raw = localStorage.getItem('haru_active_quiz_session');
      if (!raw) {
        banner.style.display = 'none';
        return;
      }
      const session = JSON.parse(raw);
      if (session.date !== getKSTDateString() || !session.activeQuestions || !Array.isArray(session.activeQuestions) || session.activeQuestions.length === 0) {
        this.clearActiveQuizSession();
        banner.style.display = 'none';
        return;
      }
      const totalQ = session.activeQuestions.length;
      if (typeof session.currentIndex === 'number' && session.currentIndex >= totalQ) {
        this.clearActiveQuizSession();
        banner.style.display = 'none';
        return;
      }
      const currentQNum = Math.min(totalQ, (session.currentIndex || 0) + 1);
      const titleEl = document.getElementById('resumeBannerTitle');
      const descEl = document.getElementById('resumeBannerDesc');
      const modeLabel = session.currentMode === 'level_daily' ? `[${session.selectedLevel}] ` : '';
      if (titleEl) titleEl.textContent = `진행 중인 ${modeLabel}라운드 ${session.currentRound} 퀴즈 (Q${currentQNum}/${totalQ})`;
      if (descEl) descEl.textContent = '카카오톡 확인 등 다른 앱을 보셨나요? 풀던 문제를 바로 이어서 계속할 수 있어요.';
      banner.style.display = 'flex';
    } catch (e) {
      banner.style.display = 'none';
    }
  }

  // ============================================================
  // Leaderboard / Ranking View (Dual-Subject & Highest-Round)
  // ============================================================
  async renderLeaderboard(type = 'round') {
    const listContainer = document.getElementById('leaderboardList');
    if (!listContainer) return;

    const currentType = type || this.rankType || 'round';
    this.rankType = currentType;
    const currentSubject = this.rankSubject || 'spelling';

    try {
      const res = await fetch(`/api/leaderboard?mode=${currentSubject}&type=${currentType}`);
      if (res.ok) {
        const body = await res.json();
        if (body.success && Array.isArray(body.leaderboard)) {
          const myId = this.data.currentUser.id;
          const myName = this.data.currentUser.name;
          this.data.allUsers = body.leaderboard.map(u => {
            const isMe = (myId && u.id === myId) || (myName && u.name === myName);
            if (isMe) {
              return {
                ...u,
                avatar: this.data.currentUser.avatar || u.avatar || '🌸',
                avatarAccessories: { ...(this.data.currentUser.avatarAccessories || u.avatarAccessories || {}) },
                name: this.data.currentUser.name || u.name,
                grade: this.data.currentUser.grade || u.grade,
                totalPoints: (typeof this.data.currentUser.totalPoints === 'number') ? this.data.currentUser.totalPoints : (u.totalPoints || 0),
                isMe: true
              };
            }
            return {
              ...u,
              avatarAccessories: (u.avatarAccessories && typeof u.avatarAccessories === 'object') ? u.avatarAccessories : {},
              isMe: false
            };
          });

          // If current user is not yet in leaderboard, add locally
          if (!this.data.allUsers.some(u => u.isMe)) {
            this.data.allUsers.push({
              id: myId,
              name: myName,
              avatar: this.data.currentUser.avatar || '🌸',
              avatarAccessories: { ...(this.data.currentUser.avatarAccessories || {}) },
              grade: this.data.currentUser.grade || '중학교 2학년',
              totalPoints: this.data.currentUser.totalPoints || 0,
              streak: this.data.currentUser.streak || 1,
              todayScore: this.data.currentUser.todayScore || 0,
              maxRoundToday: this.data.currentUser.maxRoundToday || 1,
              maxRoundSpelling: this.data.currentUser.maxRoundSpelling || (this.data.currentUser.maxRoundToday || 1),
              maxRoundIdiom: this.data.currentUser.maxRoundIdiom || 1,
              maxRoundHanja: this.data.currentUser.maxRoundHanja || 1,
              maxRoundEnglish: this.data.currentUser.maxRoundEnglish || 1,
              todayScoreSpelling: this.data.currentUser.todayScoreSpelling || 0,
              todayScoreIdiom: this.data.currentUser.todayScoreIdiom || 0,
              todayScoreHanja: this.data.currentUser.todayScoreHanja || 0,
              todayScoreEnglish: this.data.currentUser.todayScoreEnglish || 0,
              pointsSpelling: this.data.currentUser.pointsSpelling || 0,
              pointsIdiom: this.data.currentUser.pointsIdiom || 0,
              pointsHanja: this.data.currentUser.pointsHanja || 0,
              pointsEnglish: this.data.currentUser.pointsEnglish || 0,
              isMe: true
            });
          }
          DataManager.save(this.data);
        }
      }
    } catch (e) {
      // Offline fallback: use local cached allUsers
    }

    listContainer.innerHTML = '';
    const users = [...(this.data.allUsers || [])];

    // Local sort fallback
    if (currentType === 'round') {
      if (currentSubject === 'idiom') {
        users.sort((a, b) => ((b.maxRoundIdiom || 1) - (a.maxRoundIdiom || 1)) || ((b.totalPoints || 0) - (a.totalPoints || 0)));
      } else if (currentSubject === 'hanja') {
        users.sort((a, b) => ((b.maxRoundHanja || 1) - (a.maxRoundHanja || 1)) || ((b.totalPoints || 0) - (a.totalPoints || 0)));
      } else if (currentSubject === 'english') {
        users.sort((a, b) => ((b.maxRoundEnglish || 1) - (a.maxRoundEnglish || 1)) || ((b.totalPoints || 0) - (a.totalPoints || 0)));
      } else {
        users.sort((a, b) => ((b.maxRoundSpelling || b.maxRoundToday || 1) - (a.maxRoundSpelling || a.maxRoundToday || 1)) || ((b.totalPoints || 0) - (a.totalPoints || 0)));
      }
    } else if (currentType === 'total') {
      if (currentSubject === 'idiom') {
        users.sort((a, b) => ((b.pointsIdiom || 0) - (a.pointsIdiom || 0)) || ((b.totalPoints || 0) - (a.totalPoints || 0)));
      } else if (currentSubject === 'hanja') {
        users.sort((a, b) => ((b.pointsHanja || 0) - (a.pointsHanja || 0)) || ((b.totalPoints || 0) - (a.totalPoints || 0)));
      } else if (currentSubject === 'english') {
        users.sort((a, b) => ((b.pointsEnglish || 0) - (a.pointsEnglish || 0)) || ((b.totalPoints || 0) - (a.totalPoints || 0)));
      } else if (currentSubject === 'spelling') {
        users.sort((a, b) => ((b.pointsSpelling || 0) - (a.pointsSpelling || 0)) || ((b.totalPoints || 0) - (a.totalPoints || 0)));
      } else {
        users.sort((a, b) => (b.totalPoints || 0) - (a.totalPoints || 0));
      }
    } else {
      // daily
      if (currentSubject === 'idiom') {
        users.sort((a, b) => ((b.todayScoreIdiom || 0) - (a.todayScoreIdiom || 0)) || ((b.todayScore || 0) - (a.todayScore || 0)));
      } else if (currentSubject === 'hanja') {
        users.sort((a, b) => ((b.todayScoreHanja || 0) - (a.todayScoreHanja || 0)) || ((b.todayScore || 0) - (a.todayScore || 0)));
      } else if (currentSubject === 'english') {
        users.sort((a, b) => ((b.todayScoreEnglish || 0) - (a.todayScoreEnglish || 0)) || ((b.todayScore || 0) - (a.todayScore || 0)));
      } else {
        users.sort((a, b) => ((b.todayScoreSpelling || b.todayScore || 0) - (a.todayScoreSpelling || a.todayScore || 0)));
      }
    }

    users.forEach((user, idx) => {
      const rankNum = idx + 1;
      const rankClass = rankNum === 1 ? 'rank-1' : rankNum === 2 ? 'rank-2' : rankNum === 3 ? 'rank-3' : 'rank-other';
      const rankBadgeIcon = rankNum === 1 ? '👑' : rankNum === 2 ? '🥈' : rankNum === 3 ? '🥉' : rankNum;
      
      let relevantRound = 1;
      if (currentSubject === 'idiom') relevantRound = user.maxRoundIdiom || 1;
      else if (currentSubject === 'hanja') relevantRound = user.maxRoundHanja || 1;
      else if (currentSubject === 'english') relevantRound = user.maxRoundEnglish || 1;
      else relevantRound = user.maxRoundSpelling || user.maxRoundToday || 1;

      const roundTag = relevantRound > 1 
        ? `<span class="rank-tag-round">🔥 ${relevantRound}R</span>`
        : '';

      let scoreDisplay = '';
      if (currentType === 'round') {
        scoreDisplay = `${relevantRound} <span>라운드</span>`;
      } else if (currentType === 'daily') {
        let dScore = 0;
        if (currentSubject === 'idiom') dScore = user.todayScoreIdiom || 0;
        else if (currentSubject === 'hanja') dScore = user.todayScoreHanja || 0;
        else if (currentSubject === 'english') dScore = user.todayScoreEnglish || 0;
        else dScore = user.todayScoreSpelling || user.todayScore || 0;
        scoreDisplay = `${dScore} <span>점</span>`;
      } else {
        let tPoints = 0;
        if (currentSubject === 'idiom') tPoints = user.pointsIdiom || user.totalPoints || 0;
        else if (currentSubject === 'hanja') tPoints = user.pointsHanja || user.totalPoints || 0;
        else if (currentSubject === 'english') tPoints = user.pointsEnglish || user.totalPoints || 0;
        else tPoints = user.pointsSpelling || user.totalPoints || 0;
        scoreDisplay = `${tPoints} <span>P</span>`;
      }

      const safeRankName = escapeHtml(user.name);
      const item = document.createElement('div');
      item.className = `rank-item ${rankClass} ${user.isMe ? 'is-me' : ''}`;
      item.innerHTML = `
        <div class="rank-badge">${rankBadgeIcon}</div>
        <div class="rank-avatar" title="${safeRankName}님의 아바타 크게 보기" aria-label="${safeRankName} 아바타 보기">${renderCompositeAvatar(user.avatar || '🌸', user.avatarAccessories || {}, 36)}</div>
        <div class="rank-info" title="${safeRankName}님의 프로필 크게 보기">
          <div class="rank-name-row">
            <span class="rank-name">${safeRankName}</span>
            ${user.isMe ? '<span class="rank-tag-me">나</span>' : ''}
            ${roundTag}
          </div>
          <div class="rank-sub">${escapeHtml(user.grade || '일반')} · 🔥 ${Number(user.streak) || 1}일 연속</div>
        </div>
        ${!user.isMe ? `<button type="button" class="rank-msg-btn" title="${safeRankName}님에게 응원 메시지 보내기" aria-label="${safeRankName}님에게 응원 메시지 보내기">💌</button>` : ''}
        <div class="rank-score">
          ${scoreDisplay}
        </div>
      `;

      if (!user.isMe) {
        const msgBtn = item.querySelector('.rank-msg-btn');
        if (msgBtn) {
          msgBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openChatAppModal();
            this.enterChatRoom(null, user);
          });
        }
      }

      // Tap on rank avatar or user info opens high-res zoom gallery modal
      const avatarEl = item.querySelector('.rank-avatar');
      const infoEl = item.querySelector('.rank-info');
      if (avatarEl) {
        avatarEl.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openAvatarZoomModal(user);
        });
      }
      if (infoEl) {
        infoEl.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openAvatarZoomModal(user);
        });
      }

      listContainer.appendChild(item);
    });
  }

  // ============================================================
  // Badges View
  // ============================================================
  renderBadges() {
    const grid = document.getElementById('badgesGrid');
    grid.innerHTML = '';

    BADGE_DEFINITIONS.forEach(b => {
      const isUnlocked = this.data.badges.includes(b.id);
      const card = document.createElement('div');
      card.className = `badge-card ${isUnlocked ? 'unlocked' : 'locked'}`;
      card.innerHTML = `
        <div class="badge-icon">${b.icon}</div>
        <div class="badge-name">${b.name}</div>
        <div class="badge-desc">${b.desc}</div>
      `;
      grid.appendChild(card);
    });
  }

  trackDictionarySearch() {
    this.dictSearchCount = (this.dictSearchCount || 0) + 1;
    if (this.dictSearchCount >= 3 && !this.data.badges.includes('dict_explorer')) {
      this.data.badges.push('dict_explorer');
      DataManager.save(this.data);
    }
  }

  // ============================================================
  // Profile & API Modal
  // ============================================================
  openProfileModal() {
    const u = this.data.currentUser;
    document.getElementById('inputNickname').value = u.name;
    document.getElementById('selectGrade').value = u.grade;

    document.querySelectorAll('.avatar-opt').forEach(opt => {
      opt.classList.toggle('selected', opt.dataset.avatar === u.avatar);
    });

    // Check if user is '단민러브'
    const btnAdmin = document.getElementById('btnOpenAdminLogs');
    if (btnAdmin) {
      btnAdmin.style.display = (u.name === '단민러브' || u.username === '단민러브') ? 'block' : 'none';
    }

    this.fetchUserLogs();
    this.modalProfile.classList.add('active');
  }

  async fetchUserLogs() {
    const container = document.getElementById('userLogsContainer');
    if (!container) return;

    if (!this.cloudToken) {
      container.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 10px;">로그인 시 기기 접속 및 퀴즈 활동 이력이 기록됩니다.</div>';
      return;
    }

    container.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 10px;">이력을 불러오는 중...</div>';

    try {
      const res = await fetch('/api/user/logs', {
        headers: { 'Authorization': `Bearer ${this.cloudToken}` }
      });
      if (res.ok) {
        const body = await res.json();
        if (body.success && Array.isArray(body.logs) && body.logs.length > 0) {
          container.innerHTML = body.logs.map(l => {
            const badgeClass = l.action || 'DEFAULT';
            const actionText = l.action === 'LOGIN_SUCCESS' ? '로그인 성공'
              : l.action === 'LOGIN_FAIL' ? '로그인 실패'
              : l.action === 'REGISTER' ? '회원가입'
              : l.action === 'ROUND_CLEAR' ? `라운드 클리어 (${l.details && l.details.round ? l.details.round + 'R' : ''})`
              : '퀴즈 활동';
            return `
              <div class="log-item-row">
                <span class="log-badge ${badgeClass}">${actionText}</span>
                <span class="log-ip">${l.ip || '-'}</span>
                <span class="log-time">${l.kstTime || (l.timestamp ? l.timestamp.substring(5, 16) : '')}</span>
              </div>
            `;
          }).join('');
          return;
        }
      }
      container.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 10px;">기록된 이용 이력이 없습니다.</div>';
    } catch (e) {
      container.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 10px;">이력을 불러올 수 없습니다.</div>';
    }
  }

  openAdminLogsModal() {
    if (this.modalAdminLogs) {
      this.modalAdminLogs.classList.add('active');
      this.fetchAdminLogs();
    }
  }

  closeAdminLogsModal() {
    if (this.modalAdminLogs) {
      this.modalAdminLogs.classList.remove('active');
    }
  }

  async fetchAdminLogs() {
    const container = document.getElementById('adminLogsContainer');
    if (!container) return;

    container.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 20px;">감사 로그를 동기화하는 중...</div>';

    try {
      const res = await fetch('/api/admin/logs', {
        headers: { 'Authorization': `Bearer ${this.cloudToken}` }
      });
      if (res.ok) {
        const body = await res.json();
        if (body.success && Array.isArray(body.logs)) {
          if (body.logs.length === 0) {
            container.innerHTML = '<div style="text-align: center; color: var(--text-muted); padding: 20px;">저장된 감사 로그가 없습니다.</div>';
            return;
          }
          container.innerHTML = body.logs.map(l => {
            const badgeClass = l.action || 'DEFAULT';
            const actionText = l.action === 'LOGIN_SUCCESS' ? '로그인 성공'
              : l.action === 'LOGIN_FAIL' ? '로그인 실패'
              : l.action === 'REGISTER' ? '회원가입'
              : l.action === 'ROUND_CLEAR' ? `라운드 클리어 (${l.details && l.details.round ? l.details.round + 'R' : ''})`
              : '활동 완료';
            return `
              <div class="log-item-row" style="padding: 7px 6px; border-bottom: 1px solid #eee;">
                <div>
                  <strong style="color: var(--text-dark);">${l.username}</strong>
                  <span class="log-badge ${badgeClass}" style="margin-left: 6px;">${actionText}</span>
                  <div style="font-size: 0.68rem; color: #888; margin-top: 2px;">IP: ${l.ip} | ${l.userAgent || '-'}</div>
                </div>
                <div class="log-time" style="white-space: nowrap; text-align: right;">
                  ${l.kstTime || (l.timestamp ? l.timestamp.substring(0, 19).replace('T', ' ') : '')}
                </div>
              </div>
            `;
          }).join('');
          return;
        }
      }
      container.innerHTML = '<div style="text-align: center; color: #ef4444; padding: 20px;">감사 로그 조회 권한이 없거나 오류가 발생했습니다.</div>';
    } catch (e) {
      container.innerHTML = '<div style="text-align: center; color: #ef4444; padding: 20px;">서버와 통신할 수 없습니다.</div>';
    }
  }

  closeProfileModal() {
    this.modalProfile.classList.remove('active');
  }

  saveProfileForm() {
    const newName = document.getElementById('inputNickname').value.trim();
    const newGrade = document.getElementById('selectGrade').value;
    const selectedAvatarEl = document.querySelector('.avatar-opt.selected');
    const newAvatar = selectedAvatarEl ? selectedAvatarEl.dataset.avatar : '🌸';

    if (!newName) {
      alert('닉네임을 입력해 주세요!');
      return;
    }

    this.data.currentUser.name = newName;
    this.data.currentUser.grade = newGrade;
    this.data.currentUser.avatar = newAvatar;

    // Update in allUsers list
    const me = this.data.allUsers.find(u => u.isMe);
    if (me) {
      me.name = newName;
      me.grade = newGrade;
      me.avatar = newAvatar;
      me.avatarAccessories = { ...(this.data.currentUser.avatarAccessories || {}) };
    }

    DataManager.save(this.data);
    this.syncUserData('PROFILE_UPDATE');
    this.renderUserProfile();
    this.renderLeaderboard('daily');
    this.closeProfileModal();
    sfx.combo();
  }

  openApiModal() {
    document.getElementById('inputApiKey').value = this.data.apiKey || '';
    this.modalApi.classList.add('active');
  }

  closeApiModal() {
    this.modalApi.classList.remove('active');
  }

  openDictModal() {
    this.modalDictSearch.classList.add('active');
    document.getElementById('inputDictSearch').focus();
    if (!document.getElementById('dictSearchResults').innerHTML.trim()) {
      this.renderInitialDictExamples();
    }
  }

  closeDictModal() {
    this.modalDictSearch.classList.remove('active');
  }

  renderInitialDictExamples() {
    const container = document.getElementById('dictSearchResults');
    container.innerHTML = `
      <div style="font-size: 0.8rem; color: var(--text-sub); margin-bottom: 8px;">추천 검색어:</div>
      <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px;">
        ${['왠지', '며칠', '금세', '희한하다', '봬요', '어이없다', '등굣길', '설렘'].map(w => 
          `<button class="rank-filter-btn" style="padding: 4px 10px; font-size: 0.78rem; background: #fff; border: 1px solid var(--primary-soft-pink);" onclick="window.app.quickDictSearch('${w}')">${w}</button>`
        ).join('')}
      </div>
    `;
  }

  quickDictSearch(word) {
    document.getElementById('inputDictSearch').value = word;
    this.executeDictSearch();
  }

  executeDictSearch() {
    const rawQuery = document.getElementById('inputDictSearch').value.trim();
    if (!rawQuery) {
      alert('검색할 단어를 입력해 주세요!');
      return;
    }

    const container = document.getElementById('dictSearchResults');
    container.innerHTML = `<div style="text-align: center; padding: 16px; color: var(--text-sub);">국립국어원 표준국어대사전 조회 중... 🌸</div>`;

    this.trackDictionarySearch();

    // Check our enriched question bank first for instant result
    const matched = SPELLING_QUESTION_BANK.find(q => 
      (q.standardWord && q.standardWord.includes(rawQuery)) || 
      (q.sentence && q.sentence.includes(rawQuery)) ||
      q.options.some(opt => opt.includes(rawQuery))
    );

    setTimeout(() => {
      const cleanWord = rawQuery;
      const dictUrl = `https://stdict.korean.go.kr/search/searchResult.do?searchKeyword=${encodeURIComponent(cleanWord)}`;

      if (matched && matched.dictDefinition) {
        container.innerHTML = `
          <div class="dict-def-card" style="margin-top: 4px;">
            <div class="dict-def-header">
              <span class="dict-title-tag">표준국어대사전 공식 표제어</span>
              <strong style="font-size: 1rem; color: var(--accent-coral);">${matched.standardWord || cleanWord}</strong>
              <span class="dict-pos-tag">${matched.pos || '표준어'}</span>
            </div>
            <p class="dict-def-body">${matched.dictDefinition}</p>
            <div style="font-size: 0.78rem; color: var(--text-sub); margin-bottom: 6px;">
              💡 <strong>규정</strong>: ${matched.rule}
            </div>
            <div style="text-align: right;">
              <a class="dict-link-btn" href="${matched.dictLink || dictUrl}" target="_blank" rel="noopener noreferrer">
                국립국어원 공식 사전 상세 보기 ↗
              </a>
            </div>
          </div>
        `;
      } else {
        container.innerHTML = `
          <div class="dict-def-card" style="margin-top: 4px;">
            <div class="dict-def-header">
              <span class="dict-title-tag">국립국어원 검색 결과</span>
              <strong style="font-size: 1rem; color: var(--accent-coral);">${cleanWord}</strong>
            </div>
            <p class="dict-def-body">
              ‘${cleanWord}’에 대한 국립국어원 표준국어대사전 공식 웹 검색 결과입니다.
            </p>
            <div style="text-align: right; margin-top: 8px;">
              <a class="dict-link-btn" href="${dictUrl}" target="_blank" rel="noopener noreferrer" style="font-size: 0.85rem;">
                🏛️ 국립국어원 표준국어대사전 웹에서 '${cleanWord}' 전체 뜻 보기 ↗
              </a>
            </div>
          </div>
        `;
      }
    }, 200);
  }

  saveApiSettings() {
    const key = document.getElementById('inputApiKey').value.trim();
    this.data.apiKey = key;
    DataManager.save(this.data);
    this.closeApiModal();
    alert('국립국어원 표준국어대사전 API 설정이 저장되었습니다! 🌸');
  }

  // ============================================================
  // Cloud Auth & Multi-Device Synchronization
  // ============================================================
  async checkCloudAuth() {
    if (!this.cloudToken) {
      this.updateCloudStatus(false);
      return;
    }

    try {
      const res = await fetch('/api/user/profile', {
        headers: { 'Authorization': `Bearer ${this.cloudToken}` }
      });
      if (res.ok) {
        const body = await res.json();
        if (body.success && body.user) {
          const u = body.user;
          // Apply cloud user to local data
          this.data.currentUser.name = u.name || u.username;
          this.data.currentUser.grade = u.grade || this.data.currentUser.grade;
          this.data.currentUser.avatar = u.avatar || this.data.currentUser.avatar;
          this.data.currentUser.streak = Math.max(this.data.currentUser.streak || 1, u.streak || 1);
          this.data.currentUser.totalPoints = Math.max(this.data.currentUser.totalPoints || 0, u.totalPoints || 0);
          this.data.currentUser.completedDates = Array.from(new Set([...(this.data.currentUser.completedDates || []), ...(u.completedDates || [])]));
          this.data.currentUser.badges = Array.from(new Set([...(this.data.currentUser.badges || []), ...(u.badges || [])]));
          this.data.wrongQuestions = u.wrongQuestions || this.data.wrongQuestions || [];

          // Smart Bidirectional Avatar & Accessory Sync (Never lose equipped accessories)
          const serverAcc = (u.avatarAccessories && typeof u.avatarAccessories === 'object') ? u.avatarAccessories : {};
          const localAcc = (this.data.currentUser.avatarAccessories && typeof this.data.currentUser.avatarAccessories === 'object') ? this.data.currentUser.avatarAccessories : {};

          const hasLocalEquipped = Object.values(localAcc).some(v => v !== null && v !== undefined && v !== 'eyes');
          const hasServerEquipped = Object.values(serverAcc).some(v => v !== null && v !== undefined && v !== 'eyes');

          if (hasLocalEquipped && !hasServerEquipped) {
            // Local has outfit/hat, but server is empty -> push local to server immediately!
            this.syncUserData('AUTO_INITIAL_PUSH_ACCESSORIES');
          } else if (!hasLocalEquipped && hasServerEquipped) {
            // Local is empty, but server has outfit/hat -> pull server accessories into local!
            this.data.currentUser.avatarAccessories = { ...serverAcc };
          } else if (hasLocalEquipped && hasServerEquipped) {
            // Both have accessories -> merge with local priority and persist
            this.data.currentUser.avatarAccessories = { ...serverAcc, ...localAcc };
            this.syncUserData('AUTO_MERGE_ACCESSORIES');
          }

          // Inventory accessories union
          if (Array.isArray(u.inventoryAccessories)) {
            const mergedInv = new Set([...(this.data.currentUser.inventoryAccessories || []), ...u.inventoryAccessories]);
            this.data.currentUser.inventoryAccessories = Array.from(mergedInv);
          }

          // v3.5.3: Sync Social Gifts & Game Items & Shields from Server
          if (Array.isArray(u.gifts)) {
            this.data.currentUser.gifts = u.gifts;
          }
          if (u.items && typeof u.items === 'object') {
            this.items = Object.assign(this.items || {}, u.items);
          }
          if (typeof u.shields === 'number') {
            this.shields = u.shields;
            localStorage.setItem('haru_game_shields', this.shields);
          }

          DataManager.save(this.data);
          localStorage.setItem('haru_auth_username', u.name || u.username);
          this.renderUserProfile();
          this.renderCalendarWeek();
          this.renderLeaderboard('daily');
          this.updateCloudStatus(true, u.name || u.username);
          this.startMessagePolling();
        }
      } else if (res.status === 401) {
        // STRICT: Only clear token if server explicitly confirms token is invalid/deleted
        console.warn('[Haru Matchum] Token rejected with 401 Unauthorized. Clearing session.');
        this.cloudToken = '';
        localStorage.removeItem('haru_cloud_token');
        localStorage.removeItem('haru_auth_username');
        this.stopMessagePolling();
        this.updateCloudStatus(false);
      } else {
        // Temporary server error (500, 502, 503) -> Retain cached session and token!
        console.warn(`[Haru Matchum] Server returned status ${res.status}. Retaining cached login session.`);
        const cachedUser = localStorage.getItem('haru_auth_username') || (this.data.currentUser ? this.data.currentUser.name : null);
        this.updateCloudStatus(true, cachedUser);
      }
    } catch (e) {
      // Network offline or phone wake-up delay -> DO NOT clear token, keep local session
      console.warn('[Haru Matchum] Network offline during wake-up. Retaining cached login session:', e);
      const cachedUser = localStorage.getItem('haru_auth_username') || (this.data.currentUser ? this.data.currentUser.name : null);
      if (this.cloudToken && cachedUser && cachedUser !== '맞춤요정') {
        this.updateCloudStatus(true, cachedUser);
      } else {
        this.updateCloudStatus(false, null, '오프라인');
      }
    }
  }

  updateCloudStatus(isLoggedIn, username, customText) {
    const badge = document.getElementById('cloudSyncBadge');
    if (!badge) return;
    if (isLoggedIn) {
      badge.textContent = `☁️ ${username}`;
      badge.style.color = '#2ec4b6';
      badge.style.background = '#e6f9f5';
    } else {
      badge.textContent = customText || '게스트';
      badge.style.color = '#7d6e83';
      badge.style.background = '#f2edf5';
    }
  }

  syncUserData(action = 'USER_DATA_UPDATE', details = {}) {
    // 1. Immediately reflect currentUser avatar, accessories & profile into local allUsers cache
    if (this.data && this.data.currentUser) {
      if (!this.data.allUsers) this.data.allUsers = [];
      const myId = this.data.currentUser.id;
      const myName = this.data.currentUser.name;
      const me = this.data.allUsers.find(u => (myId && u.id === myId) || (myName && u.name === myName) || u.isMe);
      if (me) {
        me.avatar = this.data.currentUser.avatar || me.avatar || '🌸';
        me.avatarAccessories = { ...(this.data.currentUser.avatarAccessories || {}) };
        me.name = this.data.currentUser.name || me.name;
        me.grade = this.data.currentUser.grade || me.grade;
        if (typeof this.data.currentUser.totalPoints === 'number') {
          me.totalPoints = this.data.currentUser.totalPoints;
        }
        me.isMe = true;
      }
      DataManager.save(this.data);
    }

    // 2. Immediately re-render leaderboard if it is currently visible
    if (this.currentViewName === 'leaderboard') {
      this.renderLeaderboard(this.rankType || 'daily');
    }

    // 3. Persist to server in background
    return this.syncToCloud(action, details);
  }

  async syncToCloud(action = null, details = {}) {
    if (!this.cloudToken) return;
    try {
      await fetch('/api/user/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.cloudToken}`
        },
        body: JSON.stringify({
          token: this.cloudToken,
          userData: this.data.currentUser,
          action: action,
          details: details
        })
      });
    } catch (e) {
      // Ignore background sync errors
    }
  }

  openAuthModal() {
    if (this.cloudToken) {
      document.getElementById('authLoggedInView').style.display = 'block';
      document.getElementById('loggedInUserName').textContent = this.data.currentUser.name;
      document.getElementById('authUsername').parentElement.style.display = 'none';
      document.getElementById('authPassword').parentElement.style.display = 'none';
      document.getElementById('authRegFields').style.display = 'none';
      document.getElementById('btnSubmitAuth').style.display = 'none';
    } else {
      document.getElementById('authLoggedInView').style.display = 'none';
      document.getElementById('authUsername').parentElement.style.display = 'block';
      document.getElementById('authPassword').parentElement.style.display = 'block';
      document.getElementById('btnSubmitAuth').style.display = 'flex';
      this.setAuthMode('login');
    }
    this.modalAuth.classList.add('active');
  }

  closeAuthModal() {
    this.modalAuth.classList.remove('active');
  }

  setAuthMode(mode) {
    this.authMode = mode;
    const tabLogin = document.getElementById('tabAuthLogin');
    const tabReg = document.getElementById('tabAuthRegister');
    const regFields = document.getElementById('authRegFields');
    const submitBtn = document.getElementById('btnSubmitAuth');
    const title = document.getElementById('authModalTitle');

    if (mode === 'login') {
      tabLogin.classList.add('active');
      tabReg.classList.remove('active');
      regFields.style.display = 'none';
      submitBtn.textContent = '로그인하기 💕';
      title.textContent = '🔑 간단 로그인 & 기기 연동';
    } else {
      tabLogin.classList.remove('active');
      tabReg.classList.add('active');
      regFields.style.display = 'block';
      submitBtn.textContent = '1초 가입하고 시작하기 ✨';
      title.textContent = '🌸 1초 간편 회원가입';
    }
  }

  async submitAuth() {
    const username = document.getElementById('authUsername').value.trim();
    const password = document.getElementById('authPassword').value;
    const grade = document.getElementById('authGrade').value;

    if (!username || !password) {
      alert('아이디와 비밀번호를 입력해 주세요!');
      return;
    }

    const endpoint = this.authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
    const payload = {
      username,
      password,
      grade,
      avatar: this.data.currentUser.avatar || '🌸'
    };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        alert(data.message || '로그인/가입 처리에 실패했습니다.');
        return;
      }

      this.cloudToken = data.token;
      localStorage.setItem('haru_cloud_token', data.token);

      const u = data.user;
      localStorage.setItem('haru_auth_username', u.name || u.username);
      this.data.currentUser.name = u.name || u.username;
      this.data.currentUser.grade = u.grade || this.data.currentUser.grade;
      this.data.currentUser.avatar = u.avatar || this.data.currentUser.avatar;
      this.data.currentUser.streak = u.streak || this.data.currentUser.streak;
      this.data.currentUser.totalPoints = u.totalPoints || this.data.currentUser.totalPoints;
      this.data.currentUser.completedDates = u.completedDates || this.data.currentUser.completedDates;
      this.data.currentUser.badges = u.badges || this.data.currentUser.badges;

      // Smart Accessory Sync on Login
      const serverAcc = (u.avatarAccessories && typeof u.avatarAccessories === 'object') ? u.avatarAccessories : {};
      const localAcc = (this.data.currentUser.avatarAccessories && typeof this.data.currentUser.avatarAccessories === 'object') ? this.data.currentUser.avatarAccessories : {};
      const hasLocalEquipped = Object.values(localAcc).some(v => v !== null && v !== undefined && v !== 'eyes');
      const hasServerEquipped = Object.values(serverAcc).some(v => v !== null && v !== undefined && v !== 'eyes');

      if (hasLocalEquipped && !hasServerEquipped) {
        this.syncUserData('LOGIN_PUSH_ACCESSORIES');
      } else if (hasServerEquipped) {
        this.data.currentUser.avatarAccessories = { ...serverAcc, ...(hasLocalEquipped ? localAcc : {}) };
        if (hasLocalEquipped) this.syncUserData('LOGIN_MERGE_ACCESSORIES');
      }

      if (Array.isArray(u.inventoryAccessories)) {
        const mergedInv = new Set([...(this.data.currentUser.inventoryAccessories || []), ...u.inventoryAccessories]);
        this.data.currentUser.inventoryAccessories = Array.from(mergedInv);
      }

      // v3.5.3: Sync Social Gifts & Game Items & Shields on login
      if (Array.isArray(u.gifts)) {
        this.data.currentUser.gifts = u.gifts;
      }
      if (u.items && typeof u.items === 'object') {
        this.items = Object.assign(this.items || {}, u.items);
      }
      if (typeof u.shields === 'number') {
        this.shields = u.shields;
        localStorage.setItem('haru_game_shields', this.shields);
      }

      if (u.solvedQuestionMap && typeof u.solvedQuestionMap === 'object') {
        this.data.currentUser.solvedQuestionMap = u.solvedQuestionMap;
        for (const sub of ['spelling', 'idiom', 'hanja', 'english']) {
          if (Array.isArray(u.solvedQuestionMap[sub])) {
            try {
              localStorage.setItem(`haru_solved_${sub}_ids`, JSON.stringify(u.solvedQuestionMap[sub]));
            } catch (e) {}
          }
        }
      }

      DataManager.save(this.data);
      this.renderUserProfile();
      this.renderCalendarWeek();
      this.renderLeaderboard('daily');
      this.updateCloudStatus(true, u.name || u.username);
      this.closeAuthModal();
      this.startMessagePolling();
      sfx.combo();

      // Seamlessly deliver pending message if user was prompted to login while composing
      if (this.pendingMessageToSend) {
        const pending = this.pendingMessageToSend;
        this.pendingMessageToSend = null;
        setTimeout(() => {
          this.selectedMessageRecipients = pending.recipients || [];
          this.attachedPhotoData = pending.photoData;
          this.messageTargetUser = pending.targetUser;
          const input = document.getElementById('msgSendInput');
          if (input) input.value = pending.content || '';
          this.submitSendMessage();
        }, 500);
      }

      alert(`환영합니다, ${u.name || u.username}님! 🎉\n이제 PC, 스마트폰, 태블릿 어디서든 이 계정으로 접속하시면 내 기록이 유지됩니다.`);
    } catch (e) {
      alert('서버에 연결할 수 없습니다. 시놀로지 서버 상태를 확인해 주세요.');
    }
  }

  logout() {
    this.cloudToken = '';
    localStorage.removeItem('haru_cloud_token');
    localStorage.removeItem('haru_auth_username');
    this.stopMessagePolling();
    this.shownMessageIds.clear();
    const badge = document.getElementById('inboxUnreadBadge');
    if (badge) badge.style.display = 'none';
    this.updateCloudStatus(false);
    this.closeAuthModal();
    alert('로그아웃되었습니다. 로컬 게스트 모드로 전환됩니다.');
  }

  isServerVersionNewer(serverVer, clientVer) {
    if (!serverVer || !clientVer) return false;
    const sClean = String(serverVer).replace(/^v/i, '').trim();
    const cClean = String(clientVer).replace(/^v/i, '').trim();
    if (sClean === cClean) return false;

    const sParts = sClean.split('.').map(n => parseInt(n, 10) || 0);
    const cParts = cClean.split('.').map(n => parseInt(n, 10) || 0);
    const maxLen = Math.max(sParts.length, cParts.length);

    for (let i = 0; i < maxLen; i++) {
      const s = sParts[i] || 0;
      const c = cParts[i] || 0;
      if (s > c) return true;
      if (s < c) return false;
    }
    return false;
  }

  async checkAppVersionUpdate(force = false) {
    if (this.isCheckingVersion) return;
    const now = Date.now();
    if (!force && (now - this.lastVersionCheckTime < 15000)) return;

    this.isCheckingVersion = true;
    this.lastVersionCheckTime = now;

    try {
      const res = await fetch('/api/version?_t=' + now, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (!res.ok) return;

      const data = await res.json();
      if (!data || !data.version) return;

      const serverVersion = data.version;
      const clientVersion = this.APP_VERSION || '3.3.0';

      if (this.isServerVersionNewer(serverVersion, clientVersion)) {
        console.log(`[Haru Matchum] New version detected! Server: v${serverVersion}, Client: v${clientVersion}`);

        // Loop guard: prevent infinite reload if browser cache repeatedly serves stale bundle
        const guardKey = 'haru_auto_reload_to_' + serverVersion;
        const lastReloadAttempt = parseInt(sessionStorage.getItem(guardKey) || '0', 10);
        if (now - lastReloadAttempt < 60000) {
          console.warn('[Haru Matchum] Auto-reload already attempted recently for v' + serverVersion + ', skipping loop.');
          return;
        }
        sessionStorage.setItem(guardKey, String(now));

        // Anti-Cheat: Clear mid-quiz session on auto-update to ensure fresh start
        this.clearActiveQuizSession();

        this.showToastNotice(`🚀 새 버전(v${serverVersion})으로 업데이트되었습니다. 최신 화면으로 새로고침합니다...`);

        setTimeout(() => {
          this.forcePageReload();
        }, 800);
      }
    } catch (err) {
      console.warn('[Haru Matchum] Version check failed (offline or network error):', err.message);
    } finally {
      this.isCheckingVersion = false;
    }
  }

  // ==========================================
  // ⚔️ v3.6.0 실시간 퀴즈대결방(Battle Arena) 클라이언트 엔진
  // ==========================================

  // 1. 대결 로비 열기 및 목록 조회
  async openBattleLobby() {
    if (!this.cloudToken && typeof localStorage !== 'undefined') {
      this.cloudToken = localStorage.getItem('haru_cloud_token') || '';
    }
    const isLoggedIn = !!this.cloudToken && this.data && this.data.currentUser && !this.data.currentUser.isGuest;
    if (!isLoggedIn) {
      this.showToastNotice('친구와 함께하는 퀴즈 대결은 3초 간편 로그인이 필요해요! 🔑');
      this.openAuthModal('login');
      return;
    }

    if (this.modalBattleLobby) this.modalBattleLobby.classList.add('active');
    const roomContainer = document.getElementById('battleLobbyRoomList');
    const userContainer = document.getElementById('battleLobbyUserList');
    if (roomContainer) {
      roomContainer.innerHTML = '<div style="text-align:center; padding: 24px 16px; color:#94a3b8;"><p style="font-size:1.8rem; margin:0 0 8px;">⚔️</p>대결 로비 상태를 불러오는 중...</div>';
    }

    try {
      const res = await fetch(`/api/battle/rooms?token=${encodeURIComponent(this.token)}`, {
        headers: { 'Authorization': `Bearer ${this.token}` }
      });
      const data = await res.json();
      if (data.success) {
        this.renderBattleLobbyUsers(data.users || []);
        this.renderBattleLobbyRooms(data.rooms || []);
      } else {
        if (roomContainer) roomContainer.innerHTML = `<div style="text-align:center; padding:24px; color:#ef4444;">${data.message || '목록을 불러오지 못했습니다.'}</div>`;
      }
    } catch (err) {
      console.error('[Battle] Lobby load failed:', err);
      if (roomContainer) roomContainer.innerHTML = '<div style="text-align:center; padding:24px; color:#ef4444;">통신 오류로 목록을 불러오지 못했습니다.</div>';
    }
  }

  // 1-B. 로비 도전자(회원 및 AI 봇) 목록 렌더링
  renderBattleLobbyUsers(users) {
    const container = document.getElementById('battleLobbyUserList');
    if (!container) return;

    if (!users || users.length === 0) {
      container.innerHTML = '<div style="grid-column: 1/-1; text-align:center; padding:12px; color:#94a3b8; font-size:0.8rem;">대기 중인 도전자가 없습니다.</div>';
      return;
    }

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';

    container.innerHTML = users.map(user => {
      const isMe = (user.username === myUsername || user.name === myUsername);
      const isAI = !!user.isAI || (user.username === '맞춤요정');
      const statusClass = user.status === 'in_battle' ? 'in_battle' : 'ready';
      const statusText = user.statusLabel || (isAI ? '24시간 대결' : (user.status === 'in_battle' ? '대결중' : '대기중'));
      const rp = (user.battleStats && user.battleStats.rp) || 1000;

      let actionHtml = '';
      if (isMe) {
        actionHtml = '<span style="font-size:0.7rem; color:#ec4899; font-weight:800; padding:4px 0;">(나)</span>';
      } else if (isAI) {
        actionHtml = `<button type="button" class="btn-challenge-user" onclick="window.app.startQuickAiBattle()" style="background:#fff1f2; border-color:#f43f5e; color:#be123c;">🤖 즉시 대결</button>`;
      } else {
        actionHtml = `<button type="button" class="btn-challenge-user" onclick="window.app.openBattleCreateModal(['${user.username}'])">⚔️ 대결 신청</button>`;
      }

      return `
        <div class="battle-user-card ${isMe ? 'is-me' : ''}">
          <div class="battle-user-avatar-wrap">
            <span class="battle-user-avatar">${escapeHtml(user.avatar || '🌸')}</span>
            <span class="battle-status-dot ${statusClass}" title="${escapeHtml(statusText)}"></span>
          </div>
          <span class="battle-user-name">${escapeHtml(user.name || user.username)}</span>
          <span class="battle-user-rp">${isAI ? '⭐ 봇 튜터' : `🏆 ${rp} RP`}</span>
          ${actionHtml}
        </div>
      `;
    }).join('');
  }

  // 1-C. AI 맞춤요정과 즉시 1:1 대결 시작 (1-Click Instant AI Battle)
  async startQuickAiBattle(subject = 'spelling', questionCount = 5, allowItems = true) {
    if (!this.cloudToken && typeof localStorage !== 'undefined') {
      this.cloudToken = localStorage.getItem('haru_cloud_token') || '';
    }
    const isLoggedIn = !!this.cloudToken && this.data && this.data.currentUser && !this.data.currentUser.isGuest;
    if (!isLoggedIn) {
      this.showToastNotice('AI 맞춤요정과 대결하려면 3초 간편 로그인이 필요해요! 🔑');
      this.openAuthModal('login');
      return;
    }

    const myName = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '나';

    this.showToastNotice('🤖 AI 맞춤요정과의 1:1 스피드 대결방을 생성 중입니다...');

    try {
      const res = await fetch('/api/battle/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`
        },
        body: JSON.stringify({
          title: `${myName} vs 맞춤요정 AI 맞춤법 대결! ⚔️`,
          invitedUsernames: ['맞춤요정'],
          questionCount: questionCount || 5,
          subject: subject || 'spelling',
          level: 'all',
          allowItems: (allowItems !== false),
          token: this.token
        })
      });

      const data = await res.json();
      if (data.success && (data.roomId || data.room)) {
        const rId = data.roomId || (data.room && (data.room.id || data.room.roomId));
        if (this.modalBattleLobby) this.modalBattleLobby.classList.remove('active');
        if (this.modalBattleCreate) this.modalBattleCreate.classList.remove('active');
        this.enterBattleRoom(rId);
      } else {
        this.showToastNotice(data.message || 'AI 대결방 개설에 실패했습니다.');
      }
    } catch (err) {
      console.error('[Battle] Quick AI Battle Error:', err);
      this.showToastNotice('대결방 개설 중 통신 오류가 발생했습니다.');
    }
  }

  // 1-D. 대결방 삭제 또는 나가기
  async deleteBattleRoom(roomId) {
    if (!confirm('정말 이 대결방을 삭제하시겠습니까?')) return;
    try {
      const res = await fetch('/api/battle/delete-room', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`
        },
        body: JSON.stringify({ roomId, token: this.token })
      });
      const data = await res.json();
      if (data.success) {
        this.showToastNotice('대결방이 삭제되었습니다. 🗑️');
        this.openBattleLobby();
      } else {
        this.showToastNotice(data.message || '방 삭제 실패');
      }
    } catch (e) {
      this.showToastNotice('방 삭제 중 통신 오류가 발생했습니다.');
    }
  }

  // 2. 대결 로비 방 목록 렌더링
  renderBattleLobbyRooms(rooms) {
    const container = document.getElementById('battleLobbyRoomList');
    if (!container) return;

    if (!rooms || rooms.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card" style="text-align:center; padding:28px 16px; color:#94a3b8; background:#f8fafc; border-radius:18px;">
          <p style="font-size:2rem; margin:0 0 8px;">⚔️</p>
          <p style="font-weight:700; color:#334155; font-size:0.95rem; margin-bottom:4px;">현재 열려있는 대결방이 없습니다.</p>
          <p style="font-size:0.8rem; margin:0 0 14px; color:#64748b;">위의 [즉시 대결]이나 [➕ 방 만들기]를 눌러 대결을 시작해보세요!</p>
          <button type="button" class="btn-create-battle-pill" onclick="window.app.openBattleCreateModal()" style="margin:0 auto; padding:8px 18px; font-size:0.85rem;">➕ 새 대결방 만들기</button>
        </div>
      `;
      return;
    }

    const subjectLabels = {
      spelling: '우리말 맞춤법',
      proverb: '속담·관용구',
      idiom: '사자성어',
      english: '영어 어휘',
      all: '올스타전',
      mixed: '올스타전'
    };

    const levelLabels = {
      all: '전체',
      elem: '초등',
      mid: '중등',
      high: '고등',
      csat: '수능',
      general: '일반'
    };

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';

    container.innerHTML = rooms.map(room => {
      const isMember = (room.members || []).includes(myUsername);
      const isCreator = (room.creator === myUsername);
      const isCompleted = room.status === 'completed';
      const myDone = !!room.myCompleted;

      let statusBadge = '<span class="battle-room-status-badge in-progress">대결중</span>';
      if (isCompleted) {
        statusBadge = '<span class="battle-room-status-badge completed">종료됨</span>';
      } else if (room.status === 'waiting') {
        statusBadge = '<span class="battle-room-status-badge waiting">대기중</span>';
      }

      let actionBtnText = '대결 입장 ⚔️';
      let actionBtnClass = 'btn-enter-battle';
      if (isCompleted) {
        actionBtnText = '결과 보기 🏆';
      } else if (myDone) {
        actionBtnText = '대결 현황 ⏱️';
      } else if (!isMember) {
        actionBtnText = '참여하기 ➕';
      }

      const qCount = room.questionCount || (room.settings && room.settings.questionCount) || 5;
      const subj = room.subject || (room.settings && room.settings.subject) || 'spelling';
      const lvl = room.level || (room.settings && room.settings.level) || 'all';
      const itemsAllowed = (room.allowItems !== undefined ? room.allowItems : (room.settings ? room.settings.allowItems : true));

      const membersHtml = (room.members || []).map(mName => {
        const isMe = (mName === myUsername);
        const mAvatar = (mName === '맞춤요정') ? '🌸' : (mName === '단민러브' ? '👑' : (mName === '민지' ? '⭐' : '🐱'));
        return `
          <div class="battle-lobby-member-chip ${isMe ? 'is-me' : ''}" title="${mName}">
            <span class="member-chip-avatar">${mAvatar}</span>
            <span class="member-chip-name">${mName}</span>
          </div>
        `;
      }).join('');

      const deleteBtnHtml = isCreator ? `<button type="button" class="btn-delete-battle-pill" onclick="event.stopPropagation(); window.app.deleteBattleRoom('${room.id || room.roomId}')" title="방 삭제">🗑️</button>` : '';

      return `
        <div class="battle-room-card ${isCompleted ? 'is-completed' : ''}" data-room-id="${room.id || room.roomId}">
          <div class="battle-room-card-header">
            <div class="battle-room-meta-tags">
              <span class="battle-room-subject-pill">${subjectLabels[subj] || '맞춤법'}</span>
              <span class="battle-room-level-pill">${levelLabels[lvl] || lvl || '전체'}</span>
              <span class="battle-room-qcount-pill">${qCount}제</span>
              ${itemsAllowed ? '<span class="battle-room-item-pill">✨ 아이템전</span>' : '<span class="battle-room-item-pill no-item">🎯 노템전</span>'}
            </div>
            ${statusBadge}
          </div>
          <h4 class="battle-room-card-title">${room.title}</h4>
          <div class="battle-room-members-row">
            ${membersHtml}
          </div>
          <div class="battle-room-card-footer">
            <span class="battle-room-time-sub">${new Date(room.createdAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 개설</span>
            <div style="display:flex; align-items:center;">
              <button type="button" class="${actionBtnClass}" onclick="window.app.enterBattleRoom('${room.id || room.roomId}')">${actionBtnText}</button>
              ${deleteBtnHtml}
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // 3. 방 만들기 모달 열기 및 친구 목록 렌더링
  async openBattleCreateModal(defaultMembers = []) {
    if (!this.cloudToken && typeof localStorage !== 'undefined') {
      this.cloudToken = localStorage.getItem('haru_cloud_token') || '';
    }
    const isLoggedIn = !!this.cloudToken && this.data && this.data.currentUser && !this.data.currentUser.isGuest;
    if (!isLoggedIn) {
      this.showToastNotice('대결방을 개설하려면 3초 간편 로그인이 필요해요! 🔑');
      this.openAuthModal('login');
      return;
    }
    if (this.modalBattleCreate) this.modalBattleCreate.classList.add('active');

    const myName = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '나';
    this.battle2v2Teams = { A: [myName], B: [] };

    const inputTitle = document.getElementById('inputBattleTitle');
    if (inputTitle) {
      inputTitle.value = `${myName}님의 스피드 퀴즈대결!`;
    }

    const memberGrid = document.getElementById('battleInviteMemberList');
    if (memberGrid) {
      // 7인 실제 계정 (맞춤요정, 단민러브, 미니미니, 민지, Ljh, 도비사랑녀, 미니미니채)
      const AUTHENTIC_USERS = [
        { username: '맞춤요정', nickname: '맞춤요정 (AI 봇 - 24시간 즉시대결)', avatar: '🧚', grade: '공식 퀴즈요정' },
        { username: '단민러브', nickname: '단민러브', avatar: '👑', grade: '우주최강' },
        { username: '미니미니', nickname: '미니미니', avatar: '🐱', grade: '맞춤법 마스터' },
        { username: '민지', nickname: '민지', avatar: '⭐', grade: '도전자' },
        { username: 'Ljh', nickname: 'Ljh', avatar: '🎮', grade: '게임마스터' },
        { username: '도비사랑녀', nickname: '도비사랑녀', avatar: '🎀', grade: '열혈학습자' },
        { username: '미니미니채', nickname: '미니미니채', avatar: '🌸', grade: '퀴즈탐험가' }
      ];

      const allCandidatesMap = new Map();
      AUTHENTIC_USERS.forEach(u => allCandidatesMap.set(u.username, u));

      if (Array.isArray(this.cachedBattleLobbyUsers)) {
        this.cachedBattleLobbyUsers.forEach(u => {
          const un = u.username || u.name;
          if (un && !allCandidatesMap.has(un)) {
            allCandidatesMap.set(un, {
              username: un,
              nickname: u.nickname || u.name || un,
              avatar: u.avatar || '🌸',
              grade: u.grade || '일반 도전자'
            });
          }
        });
      }

      const candidates = Array.from(allCandidatesMap.values()).filter(u => u.username !== myName);

      memberGrid.innerHTML = candidates.map(user => {
        const isChecked = defaultMembers.includes(user.username);
        return `
          <label class="battle-friend-select-item">
            <input type="checkbox" name="battleFriend" value="${user.username}" ${isChecked ? 'checked' : ''}>
            <span class="friend-item-avatar">${user.avatar}</span>
            <div class="friend-item-text" style="display:flex; flex-direction:column; overflow:hidden;">
              <span class="friend-item-name">${user.nickname}</span>
              <span class="friend-item-grade">${user.grade || ''}</span>
            </div>
          </label>
        `;
      }).join('');

      this.bindBattleCreateEvents();
      this.updateBattleCreateSelectionUI();
    }
  }

  // 3-1. 방 만들기 이벤트 바인딩
  bindBattleCreateEvents() {
    if (this._battleCreateEventsBound) return;
    this._battleCreateEventsBound = true;

    const matchTypeRadios = document.querySelectorAll('input[name="battleMatchType"]');
    matchTypeRadios.forEach(radio => {
      radio.addEventListener('change', () => this.updateBattleCreateSelectionUI());
    });

    const btnSelectAll = document.getElementById('btnBattleSelectAllFriends');
    if (btnSelectAll) {
      btnSelectAll.addEventListener('click', () => {
        const checkboxes = document.querySelectorAll('input[name="battleFriend"]');
        checkboxes.forEach(cb => { cb.checked = true; });
        this.updateBattleCreateSelectionUI();
      });
    }

    const btnDeselect = document.getElementById('btnBattleDeselectFriends');
    if (btnDeselect) {
      btnDeselect.addEventListener('click', () => {
        const checkboxes = document.querySelectorAll('input[name="battleFriend"]');
        checkboxes.forEach(cb => { cb.checked = false; });
        this.updateBattleCreateSelectionUI();
      });
    }

    const memberList = document.getElementById('battleInviteMemberList');
    if (memberList) {
      memberList.addEventListener('change', (e) => {
        if (e.target && e.target.name === 'battleFriend') {
          this.updateBattleCreateSelectionUI();
        }
      });
    }
  }

  // 3-2. 매치 타입 및 선택 인원 실시간 UI 갱신 (2:2 팀전 미리보기 및 자유 팀 배정 포함)
  updateBattleCreateSelectionUI() {
    const matchType = document.querySelector('input[name="battleMatchType"]:checked')?.value || '1v1';
    const checkedFriends = Array.from(document.querySelectorAll('input[name="battleFriend"]:checked')).map(cb => cb.value);
    const countNotice = document.getElementById('battleMemberSelectCountNotice');
    const teamSetupWrap = document.getElementById('battleTeamSetupWrap');
    const blueMembersEl = document.getElementById('battleTeamBlueMembers');
    const redMembersEl = document.getElementById('battleTeamRedMembers');

    let requiredCount = 1;
    if (matchType === '1v1') {
      requiredCount = 1;
    } else if (matchType === '1v1v1') {
      requiredCount = 2;
    } else if (matchType === '1v1v1v1') {
      requiredCount = 3;
    } else if (matchType === '2v2') {
      requiredCount = 3;
    }

    if (countNotice) {
      const isExact = checkedFriends.length === requiredCount;
      countNotice.className = `battle-member-count-badge ${isExact ? 'ok' : 'warn'}`;
      countNotice.textContent = `${checkedFriends.length}/${requiredCount}명 선택됨 (${isExact ? '선택 완료!' : `${requiredCount}명 필요`})`;
    }

    const myName = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '나';

    if (matchType === '2v2') {
      if (!this.battle2v2Teams || !Array.isArray(this.battle2v2Teams.A) || !Array.isArray(this.battle2v2Teams.B)) {
        this.battle2v2Teams = { A: [myName], B: [] };
      }
      // Ensure myName is in A
      if (!this.battle2v2Teams.A.includes(myName)) {
        this.battle2v2Teams.A.unshift(myName);
      }

      // Filter out any members from A and B that are no longer checked
      this.battle2v2Teams.A = this.battle2v2Teams.A.filter(m => m === myName || checkedFriends.includes(m));
      this.battle2v2Teams.B = this.battle2v2Teams.B.filter(m => checkedFriends.includes(m) && m !== myName);

      // Add newly checked friends not yet in A or B
      checkedFriends.forEach(friend => {
        if (!this.battle2v2Teams.A.includes(friend) && !this.battle2v2Teams.B.includes(friend)) {
          if (this.battle2v2Teams.A.length < 2) {
            this.battle2v2Teams.A.push(friend);
          } else {
            this.battle2v2Teams.B.push(friend);
          }
        }
      });

      // Balance teams if total checked friends >= 3
      if (this.battle2v2Teams.A.length > 2) {
        const overflow = this.battle2v2Teams.A.splice(2);
        this.battle2v2Teams.B.push(...overflow);
      }
      if (this.battle2v2Teams.A.length === 1 && this.battle2v2Teams.B.length > 2) {
        const moved = this.battle2v2Teams.B.shift();
        this.battle2v2Teams.A.push(moved);
      }

      if (teamSetupWrap) {
        teamSetupWrap.style.display = 'flex';
        const partner = this.battle2v2Teams.A.find(m => m !== myName);
        const opp1 = this.battle2v2Teams.B[0];
        const opp2 = this.battle2v2Teams.B[1];

        if (blueMembersEl) {
          blueMembersEl.innerHTML = `
            <div class="team-member-pill blue">
              <span>👑 ${myName} (나)</span>
              <span style="font-size:0.68rem; opacity:0.8;">방장</span>
            </div>
            ${partner ? `
              <div class="team-member-pill blue">
                <span>🤝 ${partner}</span>
                <button type="button" class="btn-team-swap" onclick="window.app.swap2v2TeamMember('${partner}')">⇄ 분홍팀</button>
              </div>
            ` : `<div class="team-member-pill empty">(파트너 선택 대기)</div>`}
          `;
        }

        if (redMembersEl) {
          redMembersEl.innerHTML = `
            ${opp1 ? `
              <div class="team-member-pill pink">
                <span>⚔️ ${opp1}</span>
                <button type="button" class="btn-team-swap" onclick="window.app.swap2v2TeamMember('${opp1}')">⇄ 파란팀</button>
              </div>
            ` : `<div class="team-member-pill empty">(상대 1 대기)</div>`}
            ${opp2 ? `
              <div class="team-member-pill pink">
                <span>⚔️ ${opp2}</span>
                <button type="button" class="btn-team-swap" onclick="window.app.swap2v2TeamMember('${opp2}')">⇄ 파란팀</button>
              </div>
            ` : `<div class="team-member-pill empty">(상대 2 대기)</div>`}
          `;
        }
      }

      // Also update badges on friend selection items
      document.querySelectorAll('.battle-friend-select-item').forEach(label => {
        const input = label.querySelector('input[name="battleFriend"]');
        if (!input) return;
        const u = input.value;
        let badgeEl = label.querySelector('.friend-team-badge');
        if (input.checked) {
          const isA = this.battle2v2Teams.A.includes(u);
          if (!badgeEl) {
            badgeEl = document.createElement('span');
            badgeEl.className = 'friend-team-badge';
            label.appendChild(badgeEl);
          }
          badgeEl.className = `friend-team-badge ${isA ? 'blue' : 'pink'}`;
          badgeEl.textContent = isA ? '🔵 파란색팀 ⇄' : '🌸 분홍색팀 ⇄';
          badgeEl.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.swap2v2TeamMember(u);
          };
          badgeEl.style.display = 'inline-flex';
        } else if (badgeEl) {
          badgeEl.style.display = 'none';
        }
      });
    } else {
      if (teamSetupWrap) teamSetupWrap.style.display = 'none';
      document.querySelectorAll('.friend-team-badge').forEach(b => b.style.display = 'none');
    }
  }

  // 3-3. 2:2 팀전 멤버 팀 변경 스왑 (파란색팀 ⇄ 분홍색팀)
  swap2v2TeamMember(username) {
    if (!this.battle2v2Teams) return;
    const myName = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '나';
    if (username === myName) return; // Creator stays in A

    const inA = this.battle2v2Teams.A.includes(username);
    const inB = this.battle2v2Teams.B.includes(username);

    if (inA) {
      // Move from A to B: swap with B[0] if exists
      this.battle2v2Teams.A = this.battle2v2Teams.A.filter(m => m !== username);
      if (this.battle2v2Teams.B.length > 0) {
        const swapped = this.battle2v2Teams.B.shift();
        this.battle2v2Teams.A.push(swapped);
      }
      this.battle2v2Teams.B.push(username);
    } else if (inB) {
      // Move from B to A: swap with partner in A if partner exists
      this.battle2v2Teams.B = this.battle2v2Teams.B.filter(m => m !== username);
      const partner = this.battle2v2Teams.A.find(m => m !== myName);
      if (partner) {
        this.battle2v2Teams.A = this.battle2v2Teams.A.filter(m => m !== partner);
        this.battle2v2Teams.B.unshift(partner);
      }
      this.battle2v2Teams.A.push(username);
    }

    this.updateBattleCreateSelectionUI();
  }

  // 4. 대화방에서 즉시 대결방 열기
  openBattleFromChat() {
    const myName = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '';
    let defaultMembers = [];
    if (this.currentChatTargetUser) {
      defaultMembers = [this.currentChatTargetUser];
    } else if (this.currentGroupMeta && Array.isArray(this.currentGroupMeta.members)) {
      defaultMembers = this.currentGroupMeta.members.filter(u => u !== myName);
    }
    this.openBattleCreateModal(defaultMembers);
  }

  // 5. 방 생성 제출
  async submitCreateBattle() {
    if (!this.cloudToken && typeof localStorage !== 'undefined') {
      this.cloudToken = localStorage.getItem('haru_cloud_token') || '';
    }
    const isLoggedIn = !!this.cloudToken && this.data && this.data.currentUser && !this.data.currentUser.isGuest;
    if (!isLoggedIn) {
      this.showToastNotice('대결방을 개설하려면 3초 간편 로그인이 필요해요! 🔑');
      this.openAuthModal('login');
      return;
    }

    const myName = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '나';
    const inputTitle = document.getElementById('inputBattleTitle');
    const title = inputTitle && inputTitle.value.trim() ? inputTitle.value.trim() : `${myName}님의 퀴즈대결!`;

    const matchTypeRadio = document.querySelector('input[name="battleMatchType"]:checked');
    const matchType = matchTypeRadio ? matchTypeRadio.value : '1v1';

    const checkboxes = document.querySelectorAll('input[name="battleFriend"]:checked');
    const invitedUsernames = Array.from(checkboxes).map(cb => cb.value);

    if (matchType === '1v1' && invitedUsernames.length !== 1) {
      this.showToastNotice('1:1 대결은 함께할 상대방 1명을 선택해주세요!');
      return;
    } else if (matchType === '1v1v1' && invitedUsernames.length !== 2) {
      this.showToastNotice('1:1:1 3인 대결은 상대방 2명을 선택해주세요!');
      return;
    } else if (matchType === '1v1v1v1' && invitedUsernames.length !== 3) {
      this.showToastNotice('1:1:1:1 4인 대결은 상대방 3명을 선택해주세요!');
      return;
    } else if (matchType === '2v2' && invitedUsernames.length !== 3) {
      this.showToastNotice('2:2 팀전은 친구 3명을 선택해주세요! (방장+1번친구 vs 2번+3번친구)');
      return;
    }

    const qCountRadio = document.querySelector('input[name="battleQCount"]:checked');
    const questionCount = qCountRadio ? parseInt(qCountRadio.value, 10) : 5;

    const subjRadio = document.querySelector('input[name="battleSubject"]:checked');
    const subject = subjRadio ? subjRadio.value : 'all';

    const levelSelect = document.getElementById('selectBattleLevel');
    const level = levelSelect ? levelSelect.value : 'all';

    const allowItemsCheck = document.getElementById('checkBattleAllowItems');
    const allowItems = allowItemsCheck ? allowItemsCheck.checked : true;

    try {
      const res = await fetch('/api/battle/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`
        },
        body: JSON.stringify({
          title,
          invitedUsernames,
          questionCount,
          subject,
          level,
          allowItems,
          matchType,
          teams: matchType === '2v2' ? this.battle2v2Teams : null,
          token: this.token
        })
      });
      const data = await res.json();
      if (data.success && (data.roomId || data.room)) {
        const rId = data.roomId || (data.room && (data.room.id || data.room.roomId));
        if (this.modalBattleCreate) this.modalBattleCreate.classList.remove('active');
        if (this.modalBattleLobby) this.modalBattleLobby.classList.remove('active');
        this.showToastNotice('⚔️ 퀴즈대결방이 생성되었습니다! 대결을 시작합니다.');
        this.enterBattleRoom(rId);
      } else {
        this.showToastNotice(data.message || '방 생성에 실패했습니다.');
      }
    } catch (err) {
      console.error('[Battle] Create room error:', err);
      this.showToastNotice('방 생성 중 통신 오류가 발생했습니다.');
    }
  }

  // 6. 대결방 입장 및 화면 초기화 (v3.7.0 동기화 대기실/카운트다운/결과비교 지원)
  async enterBattleRoom(roomId) {
    if (!this.cloudToken && typeof localStorage !== 'undefined') {
      this.cloudToken = localStorage.getItem('haru_cloud_token') || '';
    }
    this.stopBattlePolling();

    if (this.modalBattleLobby) this.modalBattleLobby.classList.remove('active');
    if (this.modalBattleCreate) this.modalBattleCreate.classList.remove('active');
    if (this.modalBattleResult) this.modalBattleResult.classList.remove('active');
    if (this.modalBattleTarget) this.modalBattleTarget.classList.remove('active');

    this.switchView('battle');
    this.lastRenderedQIndex = -1;
    this.lastCountdownSec = -1;

    try {
      const res = await fetch(`/api/battle/room?roomId=${encodeURIComponent(roomId)}&token=${encodeURIComponent(this.token)}`, {
        headers: { 'Authorization': `Bearer ${this.token}` }
      });
      const data = await res.json();
      if (!data.success || !data.room) {
        this.showToastNotice(data.message || '대결방을 찾을 수 없습니다.');
        this.switchView('home');
        return;
      }

      this.currentBattleRoom = data.room;

      const headerTitle = document.getElementById('battleRoomHeaderTitle');
      if (headerTitle) headerTitle.textContent = this.currentBattleRoom.title;

      const subjectBadge = document.getElementById('battleRoomSubjectBadge');
      const subjectLabels = { spelling: '우리말 맞춤법', proverb: '속담·관용구', idiom: '사자성어', english: '영어 어휘', all: '올스타전', mixed: '올스타전' };
      const subj = this.currentBattleRoom.subject || (this.currentBattleRoom.settings && this.currentBattleRoom.settings.subject) || 'spelling';
      if (subjectBadge) subjectBadge.textContent = `⚔️ ${subjectLabels[subj] || '대결'}`;

      const totalQNum = document.getElementById('battleTotalQNum');
      const totalQ = this.currentBattleRoom.questionCount || (this.currentBattleRoom.settings && this.currentBattleRoom.settings.questionCount) || (this.currentBattleRoom.questions && this.currentBattleRoom.questions.length) || 5;
      if (totalQNum) totalQNum.textContent = `/${totalQ}`;

      this.renderBattleRivalsBar(this.currentBattleRoom);
      this.syncBattleViewStatus(this.currentBattleRoom);
      this.startBattlePolling(roomId);
    } catch (err) {
      console.error('[Battle] Enter room error:', err);
      this.showToastNotice('대결방 입장 중 통신 오류가 발생했습니다.');
      this.switchView('home');
    }
  }

  // 7. 실시간 대결 폴링 시작 및 정지
  startBattlePolling(roomId) {
    this.stopBattlePolling();
    this.battlePollingTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/battle/room?roomId=${encodeURIComponent(roomId)}&token=${encodeURIComponent(this.token)}`, {
          headers: { 'Authorization': `Bearer ${this.token}` }
        });
        const data = await res.json();
        if (data.success && data.room) {
          this.currentBattleRoom = data.room;
          this.syncBattleViewStatus(data.room);
          this.renderBattleRivalsBar(data.room);
          this.applyBattleVfx(data.room);

          if (data.room.status === 'completed' && data.room.roundPhase !== 'round_result') {
            this.stopBattlePolling();
            this.renderBattleResult(data.room);
          }
        }
      } catch (e) {
        console.warn('[Battle] Polling error:', e);
      }
    }, 1200);
  }

  stopBattlePolling() {
    if (this.battlePollingTimer) {
      clearInterval(this.battlePollingTimer);
      this.battlePollingTimer = null;
    }
    if (this.battleTimerInterval) {
      clearInterval(this.battleTimerInterval);
      this.battleTimerInterval = null;
    }
  }

  // 8. 현재 문제 렌더링
  renderBattleQuestion() {
    const room = this.currentBattleRoom;
    if (!room) return;

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
    const myMember = (room.members || []).find(m => (typeof m === 'object' && m ? (m.username === myUsername) : m === myUsername));
    const myProg = (room.progress && room.progress[myUsername]) || {};
    const qIndex = (myProg.currentIndex !== undefined) ? myProg.currentIndex : ((myMember && typeof myMember === 'object') ? (myMember.currentQuestionIndex || 0) : 0);
    const totalQ = room.questionCount || (room.settings && room.settings.questionCount) || (room.questions && room.questions.length) || 5;

    const currentQNum = document.getElementById('battleCurrentQNum');
    if (currentQNum) currentQNum.textContent = `Q${Math.min(qIndex + 1, totalQ)}`;

    const promptText = document.getElementById('battlePromptText');
    const sentenceBox = document.getElementById('battleSentenceBox');
    const translationBox = document.getElementById('battleSentenceTranslation');
    const optionsGrid = document.getElementById('battleOptionsGrid');
    const levelBadge = document.getElementById('battleLevelBadge');
    const comboBadge = document.getElementById('battleComboBadge');
    const itemDock = document.getElementById('battleItemDock');

    if (comboBadge) {
      const combo = (myProg.combo !== undefined) ? myProg.combo : ((myMember && typeof myMember === 'object') ? myMember.combo : 0);
      if (combo > 1) {
        comboBadge.style.display = 'inline-block';
        comboBadge.textContent = `🔥 ${combo} 콤보 (+${combo}P)`;
      } else {
        comboBadge.style.display = 'none';
      }
    }

    // 모든 문제를 다 풀었을 때
    if (qIndex >= totalQ || myProg.completed || (myMember && typeof myMember === 'object' && myMember.status === 'completed')) {
      if (this.battleTimerInterval) clearInterval(this.battleTimerInterval);
      const timerFill = document.getElementById('battleTimerBarFill');
      if (timerFill) timerFill.style.width = '100%';
      const timerText = document.getElementById('battleTimerText');
      if (timerText) timerText.textContent = '🏁 완료!';

      if (promptText) promptText.textContent = '🎉 모든 문제를 다 풀었습니다!';
      if (sentenceBox) {
        sentenceBox.innerHTML = `
          <div style="text-align:center; padding: 24px 16px; color:#10b981;">
            <p style="font-size:2rem; margin:0 0 8px;">👑</p>
            <p style="font-size:1.1rem; font-weight:800; color:#0f766e; margin-bottom:4px;">대결 문제 풀이 완료!</p>
            <p style="font-size:0.85rem; color:#64748b;">상대방이 문제를 모두 완료할 때까지 잠시만 기다려주세요.<br>실시간으로 대결 순위가 집계됩니다. ⏱️</p>
          </div>
        `;
      }
      if (translationBox) translationBox.style.display = 'none';
      if (optionsGrid) optionsGrid.innerHTML = '';
      if (itemDock) itemDock.style.display = 'none';
      return;
    }

    const q = room.questions[qIndex];
    if (!q) return;

    if (levelBadge) {
      const levelLabels = { all: '전체', elem: '초등', mid: '중등', high: '고등', csat: '수능', general: '일반' };
      levelBadge.textContent = levelLabels[q.level] || '일반';
    }

    if (promptText) {
      if (q.prompt) {
        promptText.textContent = q.prompt;
      } else if (q.subject === 'english') {
        promptText.textContent = '알맞은 영어 단어나 철자를 선택하세요!';
      } else if (q.subject === 'proverb') {
        promptText.textContent = '빈칸에 들어갈 올바른 속담이나 관용구를 고르세요!';
      } else if (q.subject === 'idiom') {
        promptText.textContent = '상황에 가장 어울리는 사자성어를 고르세요!';
      } else {
        promptText.textContent = '빈칸에 들어갈 올바른 우리말 맞춤법을 고르세요!';
      }
    }

    if (sentenceBox) {
      let sentenceHtml = q.sentence || q.question || '';
      sentenceHtml = sentenceHtml.replace(/\[\s*___*\s*\]|\[\s*\]/g, '<span class="battle-sentence-blank">빈칸</span>');
      sentenceBox.innerHTML = sentenceHtml;
    }

    if (translationBox) {
      if (q.meaning || q.translation) {
        translationBox.style.display = 'block';
        translationBox.textContent = `💡 뜻: ${q.meaning || q.translation}`;
      } else {
        translationBox.style.display = 'none';
      }
    }

    if (optionsGrid) {
      optionsGrid.innerHTML = '';
      (q.options || []).forEach((optText, optIdx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'battle-option-btn';
        btn.innerHTML = `<span class="opt-num">${optIdx + 1}</span> <span class="opt-text">${optText}</span>`;
        btn.addEventListener('click', () => this.handleBattleOptionSelect(optIdx));
        optionsGrid.appendChild(btn);
      });
    }

    if (itemDock && room.allowItems) {
      itemDock.style.display = 'block';
    }

    this.startBattleQuestionTimer();
  }

  // 9. 문제 15초 카운트다운 타이머
  startBattleQuestionTimer() {
    if (this.battleTimerInterval) clearInterval(this.battleTimerInterval);
    this.battleTimerRemaining = 15.0;
    this.battleQuestionStartTime = Date.now();

    const timerText = document.getElementById('battleTimerText');
    const timerFill = document.getElementById('battleTimerBarFill');

    if (timerText) timerText.textContent = '⏱️ 15.0s';
    if (timerFill) {
      timerFill.style.width = '100%';
      timerFill.style.background = 'linear-gradient(90deg, #10b981, #3b82f6)';
    }

    this.battleTimerInterval = setInterval(() => {
      this.battleTimerRemaining -= 0.1;
      if (this.battleTimerRemaining <= 0) {
        this.battleTimerRemaining = 0;
        clearInterval(this.battleTimerInterval);
        this.battleTimerInterval = null;
        if (timerText) timerText.textContent = '⏱️ 0.0s (시간 초과)';
        if (timerFill) timerFill.style.width = '0%';
        this.handleBattleOptionSelect(-1); // 시간 초과 오답 제출
        return;
      }

      if (timerText) timerText.textContent = `⏱️ ${this.battleTimerRemaining.toFixed(1)}s`;
      if (timerFill) {
        const pct = Math.max(0, (this.battleTimerRemaining / 15.0) * 100);
        timerFill.style.width = `${pct}%`;
        if (this.battleTimerRemaining < 4.0) {
          timerFill.style.background = '#ef4444';
        } else if (this.battleTimerRemaining < 8.0) {
          timerFill.style.background = '#f59e0b';
        }
      }
    }, 100);
  }

  // 10. 보기 선택 및 정답 제출
  async handleBattleOptionSelect(selectedOptionIndex) {
    if (this.battleIsSubmitting) return;

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
    const myProg = (this.currentBattleRoom && this.currentBattleRoom.progress && this.currentBattleRoom.progress[myUsername]) || {};
    const myMember = this.currentBattleRoom ? (this.currentBattleRoom.members || []).find(m => (typeof m === 'object' && m ? (m.username === myUsername) : m === myUsername)) : null;

    // 얼음 효과 확인
    const activeEffects = (myProg && Array.isArray(myProg.activeEffects)) ? myProg.activeEffects : ((myMember && typeof myMember === 'object' && Array.isArray(myMember.activeEffects)) ? myMember.activeEffects : []);
    if (activeEffects.length > 0) {
      const now = Date.now();
      const freezeEffect = activeEffects.find(e => (e.effect === 'freeze' || e.type === 'freeze') && (e.expiresAt > now || e.expireAt > now));
      if (freezeEffect) {
        const expTime = freezeEffect.expiresAt || freezeEffect.expireAt;
        const leftSec = Math.ceil((expTime - now) / 1000);
        this.showToastNotice(`❄️ 꽁꽁 얼음에 얼어붙어 ${leftSec}초간 보기를 누를 수 없습니다!`);
        return;
      }
    }

    this.battleIsSubmitting = true;
    if (this.battleTimerInterval) {
      clearInterval(this.battleTimerInterval);
      this.battleTimerInterval = null;
    }

    const timeSpent = Math.min(15.0, (Date.now() - this.battleQuestionStartTime) / 1000);
    const qIndex = (myProg.currentIndex !== undefined) ? myProg.currentIndex : ((myMember && typeof myMember === 'object') ? (myMember.currentQuestionIndex || 0) : 0);

    const optionButtons = document.querySelectorAll('.battle-option-btn');
    optionButtons.forEach(btn => btn.disabled = true);

    try {
      const res = await fetch('/api/battle/submit-answer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`
        },
        body: JSON.stringify({
          roomId: this.currentBattleRoom.id || this.currentBattleRoom.roomId,
          questionIndex: qIndex,
          selectedOptionIndex,
          timeSpent,
          token: this.token
        })
      });

      const data = await res.json();
      if (!data.success) {
        this.showToastNotice(data.message || '답안 제출 중 오류가 발생했습니다.');
        this.battleIsSubmitting = false;
        return;
      }

      // 시각적 피드백
      if (data.isCorrect) {
        if (selectedOptionIndex >= 0 && optionButtons[selectedOptionIndex]) {
          optionButtons[selectedOptionIndex].classList.add('battle-opt-correct');
        }
        if (window.sfx && typeof window.sfx.correct === 'function') {
          try { window.sfx.correct(); } catch (e) {}
        }
        this.showToastNotice(`🎉 정답! +${data.pointsEarned}P (콤보 ${data.combo}배)`);
      } else {
        if (selectedOptionIndex >= 0 && optionButtons[selectedOptionIndex]) {
          optionButtons[selectedOptionIndex].classList.add('battle-opt-wrong');
        }
        if (data.correctIndex !== undefined && optionButtons[data.correctIndex]) {
          optionButtons[data.correctIndex].classList.add('battle-opt-correct');
        }
        if (window.sfx && typeof window.sfx.wrong === 'function') {
          try { window.sfx.wrong(); } catch (e) {}
        }
        if (selectedOptionIndex === -1) {
          this.showToastNotice('⏱️ 시간 초과! 아쉽게도 0점 처리되었습니다.');
        } else {
          this.showToastNotice('❌ 아쉬워요! 오답입니다.');
        }
      }

      this.currentBattleRoom = data.room;
      this.renderBattleRivalsBar(data.room);

      setTimeout(() => {
        this.battleIsSubmitting = false;
        this.syncBattleViewStatus(data.room);
      }, 700);
    } catch (err) {
      console.error('[Battle] Submit error:', err);
      this.showToastNotice('답안 제출 중 통신 오류가 발생했습니다.');
      this.battleIsSubmitting = false;
    }
  }

  // 11. 실시간 라이벌 진행 바 렌더링
  renderBattleRivalsBar(room) {
    const rivalsBar = document.getElementById('battleRivalsBar');
    if (!rivalsBar || !room || !room.members) return;

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
    const qCount = room.questionCount || (room.settings && room.settings.questionCount) || (room.questions && room.questions.length) || 5;

    let teamBannerHtml = '';
    if (room.matchType === '2v2' && room.teams) {
      const teamA = room.teams.A || [];
      const teamB = room.teams.B || [];
      const scoreA = teamA.reduce((sum, u) => sum + ((room.progress && room.progress[u]) ? (room.progress[u].score || 0) : 0), 0);
      const scoreB = teamB.reduce((sum, u) => sum + ((room.progress && room.progress[u]) ? (room.progress[u].score || 0) : 0), 0);
      teamBannerHtml = `
        <div class="battle-team-score-banner" style="grid-column: 1 / -1; width: 100%;">
          <div class="team-banner-side blue">
            <span class="team-banner-badge blue">🔵 파란색팀</span>
            <span class="team-banner-score">${scoreA}P</span>
          </div>
          <div class="team-banner-vs">VS</div>
          <div class="team-banner-side pink">
            <span class="team-banner-score">${scoreB}P</span>
            <span class="team-banner-badge pink" style="background:#db2777; color:#fff;">🌸 분홍색팀</span>
          </div>
        </div>
      `;
    }

    const cardsHtml = room.members.map(member => {
      const mName = typeof member === 'object' && member ? (member.nickname || member.name || member.username) : member;
      const mAvatar = (mName === '맞춤요정') ? '🧚' : (typeof member === 'object' && member ? (member.avatar || '🌸') : '🌸');
      const prog = (room.progress && room.progress[mName]) || {};
      const mScore = (prog.score !== undefined) ? prog.score : ((typeof member === 'object' && member) ? (member.score || 0) : 0);
      const mIdx = (prog.currentIndex !== undefined) ? prog.currentIndex : ((typeof member === 'object' && member) ? (member.currentQuestionIndex || 0) : 0);
      const isDone = (prog.completed !== undefined) ? prog.completed : ((typeof member === 'object' && member) ? (member.status === 'completed') : false);
      const isMe = (mName === myUsername);
      const progress = Math.min(100, Math.round((mIdx / qCount) * 100));

      let effectBadges = '';
      const activeEffects = prog.activeEffects || ((typeof member === 'object' && member && member.activeEffects) ? member.activeEffects : []);
      if (Array.isArray(activeEffects)) {
        const now = Date.now();
        const activeList = activeEffects.filter(e => (e.expiresAt > now || e.expireAt > now));
        if (activeList.some(e => e.effect === 'freeze' || e.type === 'freeze')) effectBadges += '❄️';
        if (activeList.some(e => e.effect === 'ink' || e.type === 'ink')) effectBadges += '🦑';
        if (activeList.some(e => e.effect === 'wind' || e.type === 'wind')) effectBadges += '🌪️';
        if (activeList.some(e => e.effect === 'bomb' || e.type === 'bomb')) effectBadges += '💣';
        if (activeList.some(e => e.effect === 'reflect' || e.type === 'reflect')) effectBadges += '🛡️';
      }

      const mCombo = (prog.combo !== undefined) ? prog.combo : ((typeof member === 'object' && member) ? member.combo : 0);

      let teamBadgeHtml = '';
      if (room.matchType === '2v2' && room.teams) {
        if ((room.teams.A || []).includes(mName)) {
          teamBadgeHtml = '<span class="rival-team-badge blue">🔵 파란팀</span>';
        } else if ((room.teams.B || []).includes(mName)) {
          teamBadgeHtml = '<span class="rival-team-badge pink" style="background:#fce7f3; color:#be185d;">🌸 분홍팀</span>';
        }
      }

      return `
        <div class="battle-rival-card ${isMe ? 'is-me' : ''}">
          <div class="rival-card-header">
            <span class="rival-avatar">${mAvatar}</span>
            <span class="rival-name">${mName} ${teamBadgeHtml} ${isMe ? '(나)' : ''}</span>
            <span class="rival-score">${mScore}P</span>
            ${effectBadges ? `<span class="rival-effects">${effectBadges}</span>` : ''}
          </div>
          <div class="rival-progress-bar-bg">
            <div class="rival-progress-fill" style="width: ${progress}%;"></div>
          </div>
          <div class="rival-card-footer">
            <span class="rival-prog-text">${isDone ? '🏁 완료' : `Q${mIdx + 1}/${qCount}`}</span>
            ${(mCombo > 1) ? `<span class="rival-combo-text">🔥 ${mCombo}연속</span>` : ''}
          </div>
        </div>
      `;
    }).join('');

    rivalsBar.innerHTML = teamBannerHtml + cardsHtml;
  }

  // 12. 배틀 아이템 도크 렌더링
  renderBattleItemDock(room) {
    const dock = document.getElementById('battleItemDock');
    const buttonsRow = document.getElementById('battleItemButtonsRow');
    if (!dock || !buttonsRow || !room) return;

    if (!room.allowItems && !(room.settings && room.settings.allowItems)) {
      dock.style.display = 'none';
      return;
    }
    dock.style.display = 'block';

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
    const myMember = (room.members || []).find(m => (typeof m === 'object' && m ? (m.username === myUsername) : m === myUsername));
    const myProg = (room.progress && room.progress[myUsername]) || {};
    const myItems = myProg.inventory || (myMember && myMember.items) || {};

    const BATTLE_ITEMS_DEF = [
      { key: 'battle_hint', icon: '💡', name: '오답 지우개', desc: '다음 문제 오답 1개 즉시 제거' },
      { key: 'battle_double', icon: '💎', name: '점수 2배', desc: '다음 문제 정답 시 점수 2배' },
      { key: 'battle_freeze', icon: '❄️', name: '꽁꽁 얼음', desc: '상대방 화면 3초간 동결' },
      { key: 'battle_ink', icon: '墨', name: '먹물 구름', desc: '상대 화면에 3.5초간 먹물 테러' },
      { key: 'battle_wind', icon: '🌪️', name: '휘몰이 바람', desc: '상대 선택지 순서를 마구 뒤섞음' },
      { key: 'battle_reflect', icon: '🛡️', name: '반사 방패', desc: '나에게 오는 공격을 상대에게 역공' },
      { key: 'battle_lightning', icon: '⚡', name: '점수 뺏기', desc: '1위 상대 점수 25점을 내 점수로 스틸' },
      { key: 'battle_sight', icon: '👁️', name: '정답 엿보기', desc: '1위 라이벌의 선택 보기를 몰래 엿봄' },
      { key: 'battle_bomb', icon: '💣', name: '째깍 폭탄', desc: '상대에게 폭탄 투척! 6초 내 못 풀면 감점' },
      { key: 'battle_rainbow', icon: '🌈', name: '무조건 정답', desc: '오답을 골라도 무조건 정답 인정' }
    ];

    buttonsRow.innerHTML = BATTLE_ITEMS_DEF.map(item => {
      const count = myItems[item.key] || myItems[item.key.replace('lightning', 'steal').replace('sight', 'peek')] || 0;
      const isDisabled = count <= 0;
      return `
        <button type="button" class="btn-battle-item ${isDisabled ? 'disabled' : ''}" 
          title="${item.name}: ${item.desc} (남은 수량: ${count}개)"
          onclick="window.app.handleUseBattleItem('${item.key}')" ${isDisabled ? 'disabled' : ''}>
          <span class="battle-item-icon">${item.icon}</span>
          <span class="battle-item-label">${item.name}</span>
          <span class="battle-item-badge">${count}</span>
        </button>
      `;
    }).join('');
  }

  // 13. 아이템 사용 버튼 클릭 핸들러
  handleUseBattleItem(itemKey) {
    if (!this.currentBattleRoom) return;
    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
    const myMember = (this.currentBattleRoom.members || []).find(m => (typeof m === 'object' && m ? (m.username === myUsername) : m === myUsername));
    const myProg = (this.currentBattleRoom.progress && this.currentBattleRoom.progress[myUsername]) || {};
    const myItems = myProg.inventory || (myMember && myMember.items) || {};

    const count = myItems[itemKey] || myItems[itemKey.replace('lightning', 'steal').replace('sight', 'peek')] || 0;
    if (count <= 0) {
      this.showToastNotice('보유한 아이템이 없습니다!');
      return;
    }

    const selfItems = ['battle_reflect', 'battle_sight', 'battle_peek', 'battle_rainbow'];
    if (selfItems.includes(itemKey)) {
      this.submitUseBattleItem(itemKey, null);
      return;
    }

    let rivals = [];
    if (this.currentBattleRoom.matchType === '2v2' && this.currentBattleRoom.teams) {
      const myTeam = (this.currentBattleRoom.teams.A || []).includes(myUsername) ? 'A' : 'B';
      const oppTeamKey = (myTeam === 'A') ? 'B' : 'A';
      const oppMembers = this.currentBattleRoom.teams[oppTeamKey] || [];
      rivals = (this.currentBattleRoom.members || []).filter(m => {
        const mName = typeof m === 'object' && m ? (m.username || m.name) : m;
        return oppMembers.includes(mName);
      });
    } else {
      rivals = (this.currentBattleRoom.members || []).filter(m => {
        const mName = typeof m === 'object' && m ? (m.username || m.name) : m;
        return mName !== myUsername;
      });
    }

    if (rivals.length === 0) {
      this.showToastNotice('공격할 상대방이 없습니다.');
      return;
    }

    if (rivals.length === 1) {
      const rivalName = typeof rivals[0] === 'object' && rivals[0] ? (rivals[0].username || rivals[0].name) : rivals[0];
      this.submitUseBattleItem(itemKey, rivalName);
    } else {
      this.openBattleTargetModal(itemKey);
    }
  }

  // 14. 2인 이상 다자간 공격 대상 선택 모달
  openBattleTargetModal(itemKey) {
    this.battleItemToUse = itemKey;
    if (this.modalBattleTarget) this.modalBattleTarget.classList.add('active');

    const list = document.getElementById('battleTargetCandidateList');
    if (!list || !this.currentBattleRoom) return;

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
    
    let rivals = [];
    if (this.currentBattleRoom.matchType === '2v2' && this.currentBattleRoom.teams) {
      const myTeam = (this.currentBattleRoom.teams.A || []).includes(myUsername) ? 'A' : 'B';
      const oppTeamKey = (myTeam === 'A') ? 'B' : 'A';
      const oppMembers = this.currentBattleRoom.teams[oppTeamKey] || [];
      rivals = (this.currentBattleRoom.members || []).filter(m => {
        const mName = typeof m === 'object' && m ? (m.username || m.name) : m;
        return oppMembers.includes(mName);
      });
    } else {
      rivals = (this.currentBattleRoom.members || []).filter(m => {
        const mName = typeof m === 'object' && m ? (m.username || m.name) : m;
        return mName !== myUsername;
      });
    }

    list.innerHTML = rivals.map(rival => {
      const rName = typeof rival === 'object' && rival ? (rival.nickname || rival.name || rival.username) : rival;
      const rAvatar = typeof rival === 'object' && rival ? (rival.avatar || '🌸') : '🌸';
      const rScore = typeof rival === 'object' && rival ? (rival.score || 0) : ((this.currentBattleRoom.progress && this.currentBattleRoom.progress[rName]) ? this.currentBattleRoom.progress[rName].score : 0);
      
      let teamBadge = '';
      if (this.currentBattleRoom.matchType === '2v2' && this.currentBattleRoom.teams) {
        const isTeamA = (this.currentBattleRoom.teams.A || []).includes(rName);
        teamBadge = isTeamA ? '<span class="rival-team-badge blue">🔵 파란색팀</span>' : '<span class="rival-team-badge pink" style="background:#fce7f3; color:#be185d;">🌸 분홍색팀</span>';
      }

      return `
        <div class="battle-target-item" onclick="window.app.submitUseBattleItem('${itemKey}', '${rName}')">
          <span class="target-item-avatar">${rAvatar}</span>
          <div class="target-item-info">
            <span class="target-item-nick">${rName} ${teamBadge}</span>
            <span class="target-item-sub">현재 ${rScore}P</span>
          </div>
          <button type="button" class="btn-target-fire">발사! 🚀</button>
        </div>
      `;
    }).join('');
  }

  // 15. 아이템 사용 요청 전송
  async submitUseBattleItem(itemKey, targetUsername) {
    if (this.modalBattleTarget) this.modalBattleTarget.classList.remove('active');
    if (!this.currentBattleRoom) return;

    try {
      const res = await fetch('/api/battle/use-item', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`
        },
        body: JSON.stringify({
          roomId: this.currentBattleRoom.id || this.currentBattleRoom.roomId,
          itemKey,
          targetUsername,
          token: this.token
        })
      });

      const data = await res.json();
      if (!data.success) {
        this.showToastNotice(data.message || '아이템 사용에 실패했습니다.');
        return;
      }

      if (data.reflected) {
        this.showToastNotice(`🛡️ [거울방패 역반사!] ${data.message}`);
      } else {
        this.showToastNotice(`✨ ${data.message}`);
      }

      // 셀프 찬스 아이템 즉시 UI 적용
      if (itemKey === 'battle_sight' || itemKey === 'battle_peek') {
        const optionButtons = document.querySelectorAll('.battle-option-btn');
        const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
        const myProg = (this.currentBattleRoom.progress && this.currentBattleRoom.progress[myUsername]) || {};
        const myMember = (this.currentBattleRoom.members || []).find(m => (typeof m === 'object' && m ? (m.username === myUsername) : m === myUsername));
        const qIndex = (myProg.currentIndex !== undefined) ? myProg.currentIndex : ((myMember && typeof myMember === 'object') ? (myMember.currentQuestionIndex || 0) : 0);
        const q = this.currentBattleRoom.questions[qIndex];
        const corIdx = q ? (q.correctIndex !== undefined ? q.correctIndex : q.answerIndex) : 0;
        if (q && optionButtons.length > 2) {
          let hiddenCount = 0;
          optionButtons.forEach((btn, idx) => {
            if (idx !== corIdx && hiddenCount < 2) {
              btn.style.opacity = '0.2';
              btn.style.pointerEvents = 'none';
              hiddenCount++;
            }
          });
        }
      } else if (itemKey === 'battle_rainbow') {
        const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
        const myProg = (this.currentBattleRoom.progress && this.currentBattleRoom.progress[myUsername]) || {};
        const myMember = (this.currentBattleRoom.members || []).find(m => (typeof m === 'object' && m ? (m.username === myUsername) : m === myUsername));
        const qIndex = (myProg.currentIndex !== undefined) ? myProg.currentIndex : ((myMember && typeof myMember === 'object') ? (myMember.currentQuestionIndex || 0) : 0);
        const q = this.currentBattleRoom.questions[qIndex];
        const corIdx = q ? (q.correctIndex !== undefined ? q.correctIndex : q.answerIndex) : 0;
        if (corIdx !== undefined) {
          this.handleBattleOptionSelect(corIdx);
          return;
        }
      }

      this.currentBattleRoom = data.room;
      this.renderBattleItemDock(data.room);
      this.renderBattleRivalsBar(data.room);
    } catch (err) {
      console.error('[Battle] Use item error:', err);
      this.showToastNotice('아이템 사용 중 통신 오류가 발생했습니다.');
    }
  }

  // 16. 실시간 VFX 시각 효과 적용
  applyBattleVfx(room) {
    const vfxContainer = document.getElementById('battleVfxContainer');
    if (!vfxContainer || !room) return;

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
    const myMember = (room.members || []).find(m => (typeof m === 'object' && m ? (m.username === myUsername) : m === myUsername));
    const activeEffects = (myMember && myMember.activeEffects) || ((room.progress && room.progress[myUsername]) ? room.progress[myUsername].activeEffects : []);

    if (!Array.isArray(activeEffects)) {
      vfxContainer.innerHTML = '';
      return;
    }

    const now = Date.now();
    const activeList = activeEffects.filter(e => (e.expiresAt > now || e.expireAt > now));

    let html = '';
    activeList.forEach(effectObj => {
      const eType = effectObj.effect || effectObj.type;
      const expTime = effectObj.expiresAt || effectObj.expireAt;
      if (eType === 'ink') {
        html += '<div class="vfx-ink-layer"></div>';
      } else if (eType === 'freeze') {
        html += '<div class="vfx-freeze-layer"></div>';
      } else if (eType === 'wind') {
        html += '<div class="vfx-wind-layer"></div>';
      } else if (eType === 'bomb') {
        const leftSec = Math.max(0, Math.ceil((expTime - now) / 1000));
        html += `
          <div class="vfx-bomb-banner">
            <span class="bomb-icon">💣</span>
            <span class="bomb-text">째깍 시한폭탄 작동 중! (${leftSec}초 내 정답 제출하지 못하면 -50P)</span>
          </div>
        `;
      }
    });

    vfxContainer.innerHTML = html;
  }

  // 17. 대결 결과 포디움 모달 렌더링
  renderBattleResult(room) {
    this.stopBattlePolling();
    if (this.modalBattleResult) this.modalBattleResult.classList.add('active');

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';

    const memberList = (room.members || []).map(m => {
      const mName = typeof m === 'object' && m ? (m.nickname || m.name || m.username) : m;
      const mAvatar = typeof m === 'object' && m ? (m.avatar || '🌸') : '🌸';
      const mScore = typeof m === 'object' && m ? (m.score || 0) : ((room.progress && room.progress[mName]) ? room.progress[mName].score : 0);
      return { username: mName, nickname: mName, avatar: mAvatar, score: mScore };
    });

    const sortedMembers = memberList.sort((a, b) => (b.score || 0) - (a.score || 0));
    const trophy = document.getElementById('battleResultTrophy');
    const headline = document.getElementById('battleResultHeadline');
    const rpBadge = document.getElementById('battleResultRpBadge');
    const rankListContainer = document.getElementById('battleResultRankings');

    // 2:2 팀전 특별 결과 판정
    if (room.matchType === '2v2' && room.teams) {
      const teamA = room.teams.A || [];
      const teamB = room.teams.B || [];
      const scoreA = teamA.reduce((sum, u) => sum + ((room.progress && room.progress[u]) ? (room.progress[u].score || 0) : 0), 0);
      const scoreB = teamB.reduce((sum, u) => sum + ((room.progress && room.progress[u]) ? (room.progress[u].score || 0) : 0), 0);

      const myTeam = teamA.includes(myUsername) ? 'A' : 'B';
      const myTeamName = myTeam === 'A' ? '🔵 파란색팀' : '🌸 분홍색팀';
      const myScore = myTeam === 'A' ? scoreA : scoreB;
      const oppScore = myTeam === 'A' ? scoreB : scoreA;

      const isWin = myScore > oppScore;
      const isDraw = myScore === oppScore;

      if (isWin) {
        if (trophy) trophy.textContent = '🏆';
        if (headline) {
          headline.textContent = `🎉 ${myTeamName} 승리! (${scoreA}P vs ${scoreB}P)`;
          headline.style.color = myTeam === 'A' ? '#2563eb' : '#db2777';
        }
        if (rpBadge) {
          rpBadge.textContent = '+30 RP 팀전 승리 보너스 획득!';
          rpBadge.className = 'podium-rp-badge win';
        }
        if (window.sfx && typeof window.sfx.levelup === 'function') {
          try { window.sfx.levelup(); } catch (e) {}
        }
      } else if (isDraw) {
        if (trophy) trophy.textContent = '🤝';
        if (headline) {
          headline.textContent = `🤝 무승부! (${scoreA}P vs ${scoreB}P)`;
          headline.style.color = '#64748b';
        }
        if (rpBadge) {
          rpBadge.textContent = '+10 RP 무승부 포인트!';
          rpBadge.className = 'podium-rp-badge draw';
        }
      } else {
        if (trophy) trophy.textContent = '🥈';
        if (headline) {
          headline.textContent = `아쉬운 패배! (${scoreA}P vs ${scoreB}P)`;
          headline.style.color = '#64748b';
        }
        if (rpBadge) {
          rpBadge.textContent = '-15 RP (다음엔 이길 수 있어요!)';
          rpBadge.className = 'podium-rp-badge lose';
        }
      }

      if (rankListContainer) {
        rankListContainer.innerHTML = `
          <div class="battle-team-score-banner" style="margin-bottom:12px;">
            <div class="team-banner-side blue">
              <span class="team-banner-badge blue">🔵 파란색팀</span>
              <span class="team-banner-score">${scoreA}P</span>
            </div>
            <div class="team-banner-vs">VS</div>
            <div class="team-banner-side pink">
              <span class="team-banner-score">${scoreB}P</span>
              <span class="team-banner-badge pink" style="background:#db2777; color:#fff;">🌸 분홍색팀</span>
            </div>
          </div>
        ` + sortedMembers.map((member, idx) => {
          const isMe = member.username === myUsername;
          const memberTeam = teamA.includes(member.username) ? 'A' : 'B';
          const teamBadge = memberTeam === 'A' 
            ? '<span class="rival-team-badge blue">🔵 파란팀</span>' 
            : '<span class="rival-team-badge pink" style="background:#fce7f3; color:#be185d;">🌸 분홍팀</span>';
          const memberRp = (memberTeam === 'A' ? (scoreA > scoreB ? '+30 RP' : (scoreA === scoreB ? '+10 RP' : '-15 RP')) : (scoreB > scoreA ? '+30 RP' : (scoreA === scoreB ? '+10 RP' : '-15 RP')));
          return `
            <div class="battle-podium-rank-item ${isMe ? 'is-me' : ''}">
              <span class="podium-rank-medal">${idx + 1}위</span>
              <span class="podium-rank-avatar">${member.avatar || '🌸'}</span>
              <div class="podium-rank-details">
                <span class="podium-rank-name">${member.nickname} ${teamBadge} ${isMe ? '(나)' : ''}</span>
                <span class="podium-rank-score">${member.score || 0}점</span>
              </div>
              <span class="podium-rank-rp">${memberRp}</span>
            </div>
          `;
        }).join('');
      }
      return;
    }

    // 1:1 및 개인전 결과 판정
    const myRank = sortedMembers.findIndex(m => m.username === myUsername) + 1;
    const isWinner = myRank === 1;

    if (isWinner) {
      if (trophy) trophy.textContent = '👑';
      if (headline) {
        headline.textContent = '승리! VICTORY!';
        headline.style.color = '#f59e0b';
      }
      if (rpBadge) {
        rpBadge.textContent = '+30 RP 획득! (배틀 랭킹 상승)';
        rpBadge.className = 'podium-rp-badge win';
      }
      if (window.sfx && typeof window.sfx.levelup === 'function') {
        try { window.sfx.levelup(); } catch (e) {}
      }
    } else {
      if (trophy) trophy.textContent = myRank === 2 ? '🥈' : '🥉';
      if (headline) {
        headline.textContent = '대결 완료!';
        headline.style.color = '#64748b';
      }
      if (rpBadge) {
        rpBadge.textContent = '-15 RP (다음엔 이길 수 있어요!)';
        rpBadge.className = 'podium-rp-badge lose';
      }
    }

    if (rankListContainer) {
      const medals = ['🥇', '🥈', '🥉', '4위'];
      rankListContainer.innerHTML = sortedMembers.map((member, idx) => {
        const isMe = member.username === myUsername;
        const rankMedal = medals[idx] || `${idx + 1}위`;
        return `
          <div class="battle-podium-rank-item ${isMe ? 'is-me' : ''}">
            <span class="podium-rank-medal">${rankMedal}</span>
            <span class="podium-rank-avatar">${member.avatar || '🌸'}</span>
            <div class="podium-rank-details">
              <span class="podium-rank-name">${member.nickname} ${isMe ? '(나)' : ''}</span>
              <span class="podium-rank-score">${member.score || 0}점</span>
            </div>
            <span class="podium-rank-rp">${idx === 0 ? '+30 RP' : (sortedMembers.length > 2 && idx === 1 ? '+10 RP' : '-15 RP')}</span>
          </div>
        `;
      }).join('');
    }
  }

  // 17-A. v3.7.0 대결 화면 상태 동기화 디스패처 (Waiting, Countdown, Answering, Round Result, Completed)
  syncBattleViewStatus(room) {
    if (!room) return;
    this.currentBattleRoom = room;

    const waitingScreen = document.getElementById('battleWaitingScreen');
    const countdownOverlay = document.getElementById('battleCountdownOverlay');
    const activePlayArea = document.getElementById('battleActivePlayArea');
    const roundResultModal = document.getElementById('battleRoundResultModal');
    const waitingNotice = document.getElementById('battleWaitingOpponentNotice');

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';

    // 1) 대기실 상태 (room.status === 'waiting')
    if (room.status === 'waiting') {
      if (waitingScreen) waitingScreen.style.display = 'flex';
      if (countdownOverlay) countdownOverlay.style.display = 'none';
      if (activePlayArea) activePlayArea.style.display = 'none';
      if (roundResultModal) roundResultModal.style.display = 'none';
      this.renderBattleWaitingScreen(room);
      return;
    }

    // 2) 카운트다운 상태 (room.status === 'countdown')
    if (room.status === 'countdown') {
      if (waitingScreen) waitingScreen.style.display = 'none';
      if (roundResultModal) roundResultModal.style.display = 'none';
      if (activePlayArea) activePlayArea.style.display = 'none';
      this.triggerBattleCountdown(room);
      return;
    }

    // 3) 대결 진행 중 (room.status === 'in_progress')
    if (room.status === 'in_progress') {
      if (waitingScreen) waitingScreen.style.display = 'none';
      if (countdownOverlay) countdownOverlay.style.display = 'none';

      // 1문제 단위 결과 비교 페이즈
      if (room.roundPhase === 'round_result' || room.roundPhase === 'item_select') {
        if (activePlayArea) activePlayArea.style.display = 'none';
        this.renderBattleRoundResult(room);
      } else {
        // 문제 풀이 페이즈 (answering)
        if (roundResultModal) roundResultModal.style.display = 'none';
        if (activePlayArea) activePlayArea.style.display = 'block';

        const qIndex = room.currentQuestionIndex || 0;
        const mySub = room.roundSubmissions && room.roundSubmissions[qIndex] && room.roundSubmissions[qIndex][myUsername];

        if (mySub) {
          // 내가 이미 제출했으면 상대방 대기 안내 표시
          if (waitingNotice) waitingNotice.style.display = 'flex';
          const optBtns = document.querySelectorAll('.battle-option-btn');
          optBtns.forEach(b => b.disabled = true);
        } else {
          // 아직 풀지 않았으면 문제 렌더링
          if (waitingNotice) waitingNotice.style.display = 'none';
          if (this.lastRenderedQIndex !== qIndex) {
            this.lastRenderedQIndex = qIndex;
            this.renderBattleQuestion();
          }
        }
      }
      return;
    }

    // 4) 경기 완료 (room.status === 'completed')
    if (room.status === 'completed') {
      if (waitingScreen) waitingScreen.style.display = 'none';
      if (countdownOverlay) countdownOverlay.style.display = 'none';

      // 만약 아직 1문제 결과 모달을 보고 있는 중이라면 유지, 사용자가 닫으면 최종 결과 표시
      if (room.roundPhase === 'round_result' && roundResultModal && roundResultModal.style.display === 'flex') {
        this.renderBattleRoundResult(room);
        return;
      }

      if (roundResultModal) roundResultModal.style.display = 'none';
      if (activePlayArea) activePlayArea.style.display = 'none';
      this.stopBattlePolling();
      this.renderBattleResult(room);
      return;
    }
  }

  // 17-B. 동기화 대기실 렌더링
  renderBattleWaitingScreen(room) {
    const waitingScreen = document.getElementById('battleWaitingScreen');
    if (!waitingScreen || !room) return;

    const subjectBadge = document.getElementById('battleWaitingSubjectBadge');
    const titleEl = document.getElementById('battleWaitingTitle');
    const metaEl = document.getElementById('battleWaitingMeta');
    const rosterList = document.getElementById('battleWaitingRosterList');
    const toggleBtn = document.getElementById('btnBattleToggleReady');

    const subjectLabels = { spelling: '우리말 맞춤법', proverb: '속담·관용구', idiom: '사자성어', english: '영어 어휘', all: '올스타전', mixed: '올스타전' };
    const subj = room.subject || (room.settings && room.settings.subject) || 'spelling';
    if (subjectBadge) subjectBadge.textContent = `⚔️ ${subjectLabels[subj] || '대결'}`;

    if (titleEl) titleEl.textContent = room.title || '대결 대기실';

    const totalQ = room.questionCount || (room.settings && room.settings.questionCount) || 5;
    const matchLabel = room.matchType === '2v2' ? '2:2 팀전' : (room.matchType === '1v1v1' ? '1:1:1 3인전' : (room.matchType === '1v1v1v1' ? '1:1:1:1 4인전' : '1:1 대결'));
    if (metaEl) metaEl.textContent = `${totalQ}문제 · ${matchLabel} · 실시간 동기화 대결`;

    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
    const readyStatus = room.readyStatus || {};

    if (rosterList) {
      rosterList.innerHTML = (room.members || []).map(m => {
        const mName = typeof m === 'object' && m ? (m.nickname || m.name || m.username) : m;
        const isMe = (mName === myUsername);
        const isMemberHost = (room.host === mName || room.creator === mName);
        const isReady = !!readyStatus[mName];
        const avatar = (mName === '맞춤요정') ? '🧚' : (typeof m === 'object' && m ? (m.avatar || '🌸') : '🌸');

        let teamBadge = '';
        if (room.matchType === '2v2' && room.teams) {
          const team = (room.teams.A && room.teams.A.includes(mName)) ? 'A' : 'B';
          const isTeamA = (team === 'A');
          const isHost = (room.host === myUsername || room.creator === myUsername);
          const canChange = (room.status === 'waiting') && (isMe || isHost);
          teamBadge = `
            <div style="font-size:0.75rem; margin-top:3px; font-weight:800; color:${isTeamA ? '#2563eb' : '#db2777'};">
              ${isTeamA ? '🔵 파란색팀' : '🌸 분홍색팀'}
            </div>
            ${canChange ? `
              <button type="button" class="btn-waiting-change-team" onclick="window.app.changeBattleWaitingTeam('${mName}')" style="margin-top:3px; font-size:0.68rem; padding:2px 7px; border-radius:6px; background:#fff; border:1px solid ${isTeamA ? '#93c5fd' : '#fbcfe8'}; color:${isTeamA ? '#1d4ed8' : '#be185d'}; font-weight:700; cursor:pointer;">
                ⇄ 팀 변경
              </button>
            ` : ''}
          `;
        }

        return `
          <div class="waiting-player-card ${isReady ? 'is-ready' : ''}">
            <span class="waiting-player-avatar">${avatar}</span>
            <div class="waiting-player-name">${mName} ${isMe ? '(나)' : ''} ${isMemberHost ? '👑' : ''}</div>
            ${teamBadge}
            <div style="margin-top:8px;">
              <span class="waiting-ready-badge ${isReady ? 'ready' : 'wait'}">
                ${isReady ? '준비 완료 ✅' : '대기 중 ⏳'}
              </span>
            </div>
          </div>
        `;
      }).join('');
    }

    if (toggleBtn) {
      const isMyReady = !!readyStatus[myUsername];
      if (isMyReady) {
        toggleBtn.textContent = '❌ 준비 취소';
        toggleBtn.style.background = '#64748b';
      } else {
        toggleBtn.textContent = '🔥 대결 시작 준비 완료';
        toggleBtn.style.background = 'linear-gradient(135deg, #ec4899 0%, #8b5cf6 100%)';
      }
    }
  }

  // 17-C2. 2:2 대기실 팀 실시간 변경 요청 (POST /api/battle/change-team)
  async changeBattleWaitingTeam(targetUser) {
    if (!this.currentBattleRoom) return;
    const roomId = this.currentBattleRoom.id || this.currentBattleRoom.roomId;
    try {
      const res = await fetch('/api/battle/change-team', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`
        },
        body: JSON.stringify({ roomId, targetUser, token: this.token })
      });
      const data = await res.json();
      if (data.success && data.room) {
        this.currentBattleRoom = data.room;
        this.renderBattleWaitingScreen(data.room);
        this.showToastNotice(data.message || `${targetUser}님의 팀이 변경되었습니다! ✨`);
      } else {
        this.showToastNotice(data.message || '팀 변경에 실패했습니다.');
      }
    } catch (e) {
      console.error('[Battle] Change team error:', e);
      this.showToastNotice('팀 변경 중 통신 오류가 발생했습니다.');
    }
  }

  // 17-C. 대결 준비 상태 토글 (POST /api/battle/ready)
  async toggleBattleReady() {
    if (!this.currentBattleRoom) return;
    const roomId = this.currentBattleRoom.id || this.currentBattleRoom.roomId;

    // 만약 마지막 문제 결과 화면에서 사용자가 '최종 대결 결과 보기'를 누른 경우
    if (this.currentBattleRoom.status === 'completed' && this.currentBattleRoom.roundPhase === 'round_result') {
      const roundResultModal = document.getElementById('battleRoundResultModal');
      if (roundResultModal) roundResultModal.style.display = 'none';
      this.renderBattleResult(this.currentBattleRoom);
      return;
    }

    try {
      const res = await fetch('/api/battle/ready', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`
        },
        body: JSON.stringify({ roomId, token: this.token })
      });
      const data = await res.json();
      if (data.success && data.room) {
        this.currentBattleRoom = data.room;
        this.syncBattleViewStatus(data.room);
      } else {
        this.showToastNotice(data.message || '준비 상태 변경에 실패했습니다.');
      }
    } catch (e) {
      console.error('[Battle] Toggle ready error:', e);
      this.showToastNotice('준비 상태 전송 중 통신 오류가 발생했습니다.');
    }
  }

  // 17-D. 3·2·1 동시 카운트다운 오버레이 애니메이션
  triggerBattleCountdown(room) {
    const overlay = document.getElementById('battleCountdownOverlay');
    const numEl = document.getElementById('battleCountdownNumber');
    const subEl = document.getElementById('battleCountdownSub');
    if (!overlay || !numEl) return;

    overlay.style.display = 'flex';

    const now = Date.now();
    const start = room.countdownStartTime || now;
    const elapsed = now - start;
    const remainingSec = Math.max(0, 3 - Math.floor(elapsed / 1000));

    if (remainingSec > 0) {
      numEl.textContent = remainingSec;
      numEl.className = 'countdown-big-number';
      if (subEl) subEl.textContent = '대결 시작 준비 중! 🔥';
      if (this.lastCountdownSec !== remainingSec) {
        this.lastCountdownSec = remainingSec;
        if (window.sfx && typeof window.sfx.countdown === 'function') {
          window.sfx.countdown(false);
        }
      }
    } else {
      numEl.textContent = '대결 시작!';
      numEl.className = 'countdown-big-number countdown-go';
      if (subEl) subEl.textContent = '집중해서 빠르게 정답을 맞춰보세요! 🚀';
      if (this.lastCountdownSec !== 0) {
        this.lastCountdownSec = 0;
        if (window.sfx && typeof window.sfx.countdown === 'function') {
          window.sfx.countdown(true);
        }
      }
    }
  }

  // 17-E. 1문제 단위 실시간 대결 결과 비교 & 다음 라운드 전술 아이템 선택 모달
  renderBattleRoundResult(room) {
    const modal = document.getElementById('battleRoundResultModal');
    if (!modal || !room) return;

    const qIndex = room.currentQuestionIndex || 0;
    const totalQ = room.questionCount || (room.settings && room.settings.questionCount) || (room.questions && room.questions.length) || 5;
    const roundRes = (room.roundResults && room.roundResults[qIndex]) || null;
    const q = (roundRes && roundRes.question) || (room.questions && room.questions[qIndex]) || {};

    const qBadge = document.getElementById('roundResultQBadge');
    if (qBadge) qBadge.textContent = `Q${qIndex + 1} 결과 (${qIndex + 1}/${totalQ})`;

    const ansBanner = document.getElementById('roundResultAnswerBanner');
    if (ansBanner) {
      const correctText = (q.options && q.answerIndex !== undefined) ? q.options[q.answerIndex] : (q.answer || '');
      ansBanner.innerHTML = `🎯 정답: <strong style="color:#10b981; font-size:1.05rem;">${correctText}</strong>`;
    }

    const versusGrid = document.getElementById('roundResultVersusGrid');
    const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
    const submissions = (roundRes && roundRes.submissions) || (room.roundSubmissions && room.roundSubmissions[qIndex]) || {};

    if (versusGrid) {
      versusGrid.innerHTML = (room.members || []).map(m => {
        const mName = typeof m === 'object' && m ? (m.nickname || m.name || m.username) : m;
        const isMe = (mName === myUsername);
        const sub = submissions[mName];
        const isCorrect = sub && sub.isCorrect;
        const timeSpent = sub ? Number(sub.timeSpent || 0).toFixed(1) : '-';
        const avatar = (mName === '맞춤요정') ? '🧚' : (typeof m === 'object' && m ? (m.avatar || '🌸') : '🌸');

        let outcomeText = isCorrect ? '⭕ 정답 (+10P)' : (sub ? '❌ 오답 (+0P)' : '⏳ 미제출');
        if (sub && sub.speedBonus) outcomeText += ' ⚡+5P';

        let choiceLabel = '-';
        if (sub && q.options && sub.selectedIndex >= 0 && q.options[sub.selectedIndex]) {
          choiceLabel = q.options[sub.selectedIndex];
        } else if (sub && sub.selectedIndex === -1) {
          choiceLabel = '시간 초과';
        }

        let teamBadge = '';
        if (room.matchType === '2v2' && room.teams) {
          const isTeamA = (room.teams.A || []).includes(mName);
          teamBadge = isTeamA
            ? '<span class="rival-team-badge blue" style="font-size:0.65rem; padding:1px 5px; border-radius:4px; margin-left:4px;">🔵 파란팀</span>'
            : '<span class="rival-team-badge pink" style="font-size:0.65rem; padding:1px 5px; border-radius:4px; margin-left:4px; background:#fce7f3; color:#be185d;">🌸 분홍팀</span>';
        }

        return `
          <div class="round-player-box ${isCorrect ? 'is-correct' : (sub ? 'is-wrong' : '')}">
            <div class="round-player-name">${avatar} ${mName} ${teamBadge} ${isMe ? '(나)' : ''}</div>
            <div class="round-player-outcome ${isCorrect ? 'win' : 'lose'}">${outcomeText}</div>
            <div style="font-size:0.75rem; color:#cbd5e1; margin:2px 0;">선택: ${choiceLabel}</div>
            <div class="round-player-time">⏱️ ${timeSpent}초</div>
          </div>
        `;
      }).join('');
    }

    // 스피드 보너스 콜아웃
    const speedCallout = document.getElementById('roundResultSpeedCallout');
    if (speedCallout) {
      if (roundRes && roundRes.fastestUser && submissions[roundRes.fastestUser] && submissions[roundRes.fastestUser].speedBonus) {
        speedCallout.style.display = 'block';
        speedCallout.textContent = `⚡ [${roundRes.fastestUser}]님이 가장 빠르게 정답을 맞춰 스피드 보너스 +5P를 획득했습니다!`;
      } else {
        speedCallout.style.display = 'none';
      }
    }

    // 다음 문제 대비 전술 아이템 선택 영역
    const itemSection = document.getElementById('roundResultItemSection');
    const itemButtonsRow = document.getElementById('roundItemSelectButtons');
    const nextBtn = document.getElementById('btnBattleNextRoundReady');

    const isLastRound = (qIndex >= totalQ - 1) || room.status === 'completed';

    if (isLastRound) {
      if (itemSection) itemSection.style.display = 'none';
      if (nextBtn) {
        nextBtn.textContent = '🏆 최종 대결 결과 보기';
        nextBtn.style.background = 'linear-gradient(135deg, #f59e0b 0%, #ec4899 100%)';
      }
    } else {
      if (itemSection) itemSection.style.display = 'block';
      if (itemButtonsRow) {
        const myProg = (room.progress && room.progress[myUsername]) || {};
        const inv = myProg.inventory || {};
        const availableItems = Object.entries(inv).filter(([k, count]) => count > 0);

        if (availableItems.length === 0) {
          itemButtonsRow.innerHTML = '<div style="color:#94a3b8; font-size:0.8rem; padding:8px;">사용 가능한 배틀 아이템이 없습니다.</div>';
        } else {
          const itemDefs = {
            battle_hint: { name: '오답 지우개', icon: '💡' },
            battle_double: { name: '점수 2배 보석', icon: '💎' },
            battle_freeze: { name: '꽁꽁 얼음', icon: '❄️' },
            battle_ink: { name: '먹물 구름', icon: '墨' },
            battle_wind: { name: '휘몰이 바람', icon: '🌪️' },
            battle_reflect: { name: '반사 방패', icon: '🛡️' },
            battle_steal: { name: '점수 뺏기 번개', icon: '⚡' },
            battle_lightning: { name: '점수 뺏기 번개', icon: '⚡' },
            battle_peek: { name: '정답 엿보기', icon: '👁️' },
            battle_sight: { name: '정답 엿보기', icon: '👁️' },
            battle_bomb: { name: '째깍 시한폭탄', icon: '💣' },
            battle_rainbow: { name: '무조건 정답 무지개', icon: '🌈' }
          };

          const isReserved = room.nextRoundEffects && Object.values(room.nextRoundEffects).some(arr => arr.some(e => e.from === myUsername));

          itemButtonsRow.innerHTML = availableItems.map(([itemKey, count]) => {
            const def = itemDefs[itemKey] || { name: itemKey, icon: '✨' };
            return `
              <button type="button" class="btn-round-item-pill ${isReserved ? 'selected' : ''}" onclick="window.app.selectBattleRoundItem('${itemKey}')" ${isReserved ? 'disabled' : ''}>
                <span class="item-icon">${def.icon}</span>
                <span class="item-name">${def.name}</span>
                <span class="item-cnt">${count}개</span>
              </button>
            `;
          }).join('');
        }
      }

      if (nextBtn) {
        const readyStatus = room.readyStatus || {};
        const isReady = !!readyStatus[myUsername];
        if (isReady) {
          nextBtn.textContent = '✅ 다음 문제 준비 완료 (상대방 대기 중...)';
          nextBtn.style.background = '#64748b';
        } else {
          nextBtn.textContent = '다음 문제 준비 완료! 🔥';
          nextBtn.style.background = 'linear-gradient(135deg, #ec4899 0%, #8b5cf6 100%)';
        }
      }
    }

    modal.style.display = 'flex';
  }

  // 17-F. 다음 라운드 대비 전술 아이템 선택 (POST /api/battle/select-round-item)
  async selectBattleRoundItem(itemKey) {
    if (!this.currentBattleRoom) return;
    const roomId = this.currentBattleRoom.id || this.currentBattleRoom.roomId;
    try {
      const res = await fetch('/api/battle/select-round-item', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.token}`
        },
        body: JSON.stringify({ roomId, itemKey, token: this.token })
      });
      const data = await res.json();
      if (data.success && data.room) {
        this.currentBattleRoom = data.room;
        this.showToastNotice(data.message || '다음 라운드 전술 아이템이 장착되었습니다! ⚔️');
        this.renderBattleRoundResult(data.room);
      } else {
        this.showToastNotice(data.message || '아이템 선택에 실패했습니다.');
      }
    } catch (e) {
      console.error('[Battle] Select item error:', e);
    }
  }

  // 18. 배틀 전용 랭킹 집계 렌더링
  async renderBattleRankings() {
    this.switchView('leaderboard', true);

    // 과목 버튼 활성화 상태 갱신
    const modeBtns = document.querySelectorAll('.mode-switch-btn');
    modeBtns.forEach(btn => btn.classList.remove('active'));
    const btnBattleRank = document.getElementById('rankSubjectBattle');
    if (btnBattleRank) btnBattleRank.classList.add('active');

    const rankingList = document.getElementById('leaderboardList');
    if (rankingList) {
      rankingList.innerHTML = '<div style="text-align:center; padding: 32px 16px; color:#64748b;"><p style="font-size:1.8rem; margin:0 0 8px;">⚔️</p>배틀 아레나 실시간 랭킹을 집계하는 중...</div>';
    }

    try {
      const res = await fetch(`/api/battle/rankings?token=${encodeURIComponent(this.token)}`, {
        headers: { 'Authorization': `Bearer ${this.token}` }
      });
      const data = await res.json();
      if (!data.success || !rankingList) return;

      const myUsername = (this.data && this.data.currentUser && (this.data.currentUser.name || this.data.currentUser.username)) || ((typeof localStorage !== 'undefined') ? localStorage.getItem('haru_auth_username') : '') || '맞춤요정';
      const medals = ['🥇', '🥈', '🥉'];

      const tierNames = {
        master: '🟣 마스터',
        diamond: '💎 다이아',
        gold: '🥇 골드',
        silver: '🥈 실버',
        bronze: '🥉 브론즈'
      };

      if (!data.rankings || data.rankings.length === 0) {
        rankingList.innerHTML = '<div style="text-align:center; padding:32px; color:#64748b;">아직 대결 전적이 없습니다. 첫 대결을 시작해보세요!</div>';
        return;
      }

      rankingList.innerHTML = data.rankings.map(item => {
        const isMe = item.username === myUsername;
        const medal = medals[item.rank - 1] || `<span style="font-weight:700; color:#64748b;">${Number(item.rank)}</span>`;
        return `
          <div class="rank-item ${isMe ? 'is-me' : ''}" style="display:flex; align-items:center; padding:12px 16px; border-bottom:1px solid rgba(148,163,184,0.2); gap:12px;">
            <div style="font-size:1.2rem; min-width:32px; text-align:center;">${medal}</div>
            <div style="font-size:1.4rem;">${escapeHtml(item.avatar || '🌸')}</div>
            <div style="flex:1;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <span style="font-weight:800; font-size:0.95rem; color:var(--text-dark, #1e293b);">${escapeHtml(item.nickname || item.username)}</span>
                ${isMe ? '<span class="rank-tag-me">나</span>' : ''}
                <span class="tier-badge tier-${escapeHtml(item.tier)}" style="font-size:0.7rem; padding:2px 6px; border-radius:6px; font-weight:700;">${tierNames[item.tier] || escapeHtml(item.tier)}</span>
                ${item.streak > 1 ? `<span style="font-size:0.7rem; background:#ef4444; color:white; padding:1px 5px; border-radius:6px; font-weight:800;">🔥 ${Number(item.streak)}연승</span>` : ''}
              </div>
              <div style="font-size:0.78rem; color:#64748b; margin-top:2px;">
                ${Number(item.wins) || 0}승 ${Number(item.losses) || 0}패 (승률 ${Number(item.winRate) || 0}%)
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-weight:900; font-size:1.05rem; color:#d97706;">${Number(item.rp) || 0} RP</div>
            </div>
          </div>
        `;
      }).join('');
    } catch (err) {
      console.error('[Battle] Rankings error:', err);
      if (rankingList) rankingList.innerHTML = '<div style="text-align:center; padding:24px; color:#ef4444;">랭킹 집계 중 오류가 발생했습니다.</div>';
    }
  }

  async forcePageReload() {
    const btnReload = document.getElementById('btnReloadPage');
    const btnQuick = document.getElementById('btnQuickReload');
    if (btnReload) btnReload.classList.add('spinning');
    if (btnQuick) btnQuick.classList.add('spinning');

    if (window.sfx && typeof window.sfx.combo === 'function') {
      try { window.sfx.combo(); } catch (e) {}
    }

    this.showToastNotice('🔄 최신 버전을 불러오는 중입니다... 잠시만 기다려주세요!');

    // Purge browser CacheStorage if supported
    if ('caches' in window) {
      try {
        const cacheNames = await window.caches.keys();
        await Promise.all(cacheNames.map(name => window.caches.delete(name)));
      } catch (err) {
        console.warn('Cache purge failed:', err);
      }
    }

    setTimeout(() => {
      try {
        const url = new URL(window.location.origin + window.location.pathname);
        url.searchParams.set('_v', this.APP_VERSION || '3.8.0');
        url.searchParams.set('_t', Date.now());
        window.location.replace(url.toString());
      } catch (e) {
        window.location.reload();
      }
    }, 450);
  }
}

// Start app on DOM ready with readyState fallback
function startHaruApp() {
  if (typeof window !== 'undefined' && !window.app) {
    try {
      window.app = new HaruMatchumApp();
      window.haruApp = window.app;
    } catch (err) {
      console.error('[HaruMatchumApp] Fatal initialization error:', err);
    }
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startHaruApp);
  } else {
    // DOM already loaded or interactive
    startHaruApp();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { HaruMatchumApp, EnglishSpeechEngine, englishVoice };
}
