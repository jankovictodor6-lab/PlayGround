// Tiny procedural sound engine. No external audio assets.
/* ---------------- SOUND ---------------- */
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
  }
  context() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }
  ensure() {
    if (this.muted) return false;
    try {
      if (!this.context()) return false;
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    } catch (e) { return false; }
  }
  tone(freq, dur = 0.12, type = 'sine', gain = 0.16, delay = 0, slideTo = null) {
    if (this.muted || !this.ensure()) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.03);
  }
  noise(dur = 0.12, gain = 0.08, delay = 0, freq = 900) {
    if (this.muted || !this.ensure()) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 0.8;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + dur);
  }
  click() { this.tone(620, 0.055, 'triangle', 0.08); }
  hover() { this.tone(980, 0.03, 'sine', 0.025); }
  cash() {
    this.tone(880, 0.1, 'triangle', 0.11, 0);
    this.tone(1174, 0.12, 'triangle', 0.1, 0.075);
    this.tone(1568, 0.18, 'sine', 0.09, 0.15);
    this.noise(0.07, 0.035, 0.02, 2400);
  }
  ding() {
    this.tone(1046, 0.22, 'sine', 0.12);
    this.tone(1568, 0.32, 'sine', 0.075, 0.07);
  }
  serve() {
    this.tone(740, 0.08, 'triangle', 0.08);
    this.tone(988, 0.1, 'triangle', 0.07, 0.06);
  }
  build() {
    this.tone(150, 0.14, 'square', 0.10, 0, 90);
    this.noise(0.15, 0.07, 0.02, 500);
    this.tone(520, 0.09, 'triangle', 0.06, 0.12);
  }
  error() {
    this.tone(220, 0.12, 'sawtooth', 0.07);
    this.tone(170, 0.18, 'sawtooth', 0.06, 0.08);
  }
  clean() { this.noise(0.22, 0.05, 0, 1600); this.tone(880, 0.07, 'sine', 0.04, 0.08); }
  hire() { this.tone(523, 0.1, 'triangle', 0.08); this.tone(659, 0.1, 'triangle', 0.08, 0.08); this.tone(784, 0.18, 'sine', 0.08, 0.16); }
  angry() { this.tone(320, 0.14, 'sawtooth', 0.06, 0, 200); }
  day() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.26, 'sine', 0.085, i * 0.12));
  }
}
/* ---------------- PROCEDURAL MUSIC ---------------- */
// Eleven short, loopable pieces generated at runtime. The first one belongs to
// the start screen and every paused menu; the other ten rotate during service.
// No audio files are downloaded, which keeps the offline PWA self-contained.
const MUSIC_SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  minorPentatonic: [0, 3, 5, 7, 10]
};
const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const musicSeq = (text) => text.trim().split(/\s+/).map((token) => (token === '-' ? null : Number(token)));
const musicRhythm = (text) => text.replace(/\s+/g, '').split('').map((cell) => cell === 'x' || cell === 'X' || cell === 'o');
const musicTrack = (data) => ({
  stepsPerBar: 16, bars: 4, swing: 0, seventh: false,
  leadType: 'triangle', padType: 'sine', bassType: 'sine', arpType: 'triangle',
  leadGain: 0.036, padGain: 0.018, bassGain: 0.05, arpGain: 0.02, drumGain: 0.8,
  arpRate: 2, arpOrder: [0, 1, 2, 3],
  ...data
});

const MUSIC_TRACKS = [
  musicTrack({
    id: 'menu', name: 'Bistrô ao Entardecer', mode: 'menu',
    bpm: 72, root: 50, scale: 'dorian', stepsPerBar: 12, bars: 4, swing: 0.18, seventh: true,
    chords: [0, 5, 3, 4],
    melody: musicSeq('0 - 2 4 - 3 2 - 4 - 5 7 - 6 4 - 2 - 3 5 - 4 3 - 0 - 2 3 - 2 0 -'),
    leadType: 'triangle', leadGain: 0.03,
    padType: 'sine', padGain: 0.021,
    bassType: 'sine', bassGain: 0.045,
    arpType: 'sine', arpRate: 3, arpOrder: [0, 1, 2, 3], arpGain: 0.014,
    bassRhythm: musicRhythm('x..x..x..x..'),
    kick: musicRhythm('x...........'), snare: musicRhythm('............'),
    hat: musicRhythm('..x...x...x.'), drumGain: 0.55
  }),
  musicTrack({
    id: 'morning', name: 'Manhã na Cozinha', mode: 'game',
    bpm: 96, root: 60, scale: 'major', swing: 0.05,
    chords: [0, 4, 5, 3],
    melody: musicSeq('0 2 4 5 - 4 2 0 2 4 7 5 - 4 2 0'),
    leadType: 'triangle', leadGain: 0.038,
    padType: 'sine', padGain: 0.016,
    bassType: 'triangle', bassGain: 0.05,
    arpRate: 2, arpOrder: [0, 2, 1, 3], arpGain: 0.019,
    bassRhythm: musicRhythm('x...x...x...x...'),
    kick: musicRhythm('x...x...x...x...'), snare: musicRhythm('....x.......x...'),
    hat: musicRhythm('..x...x...x...x.'), drumGain: 0.8
  }),
  musicTrack({
    id: 'lunch', name: 'Correria do Almoço', mode: 'game',
    bpm: 124, root: 55, scale: 'mixolydian', swing: 0.08,
    chords: [0, 3, 4, 3],
    melody: musicSeq('4 4 5 7 5 4 2 4 0 2 4 5 7 5 4 2'),
    leadType: 'square', leadGain: 0.026,
    padType: 'triangle', padGain: 0.013,
    bassType: 'sawtooth', bassGain: 0.04,
    arpType: 'square', arpRate: 2, arpOrder: [0, 2, 1, 3], arpGain: 0.017,
    bassRhythm: musicRhythm('x.x.x.x.x.x.x.x.'),
    kick: musicRhythm('x...x...x...x...'), snare: musicRhythm('....x.......x...'),
    hat: musicRhythm('x.x.x.x.x.x.x.x.'), drumGain: 1
  }),
  musicTrack({
    id: 'dinner', name: 'Salão Cheio', mode: 'game',
    bpm: 104, root: 57, scale: 'minor', swing: 0.12, seventh: true,
    chords: [0, 5, 3, 4],
    melody: musicSeq('0 - 2 3 - 2 0 - 4 - 5 4 - 3 2 -'),
    leadType: 'sine', leadGain: 0.034,
    padType: 'triangle', padGain: 0.019,
    bassType: 'sine', bassGain: 0.052,
    arpRate: 3, arpOrder: [0, 1, 2, 3], arpGain: 0.017,
    bassRhythm: musicRhythm('x..x..x...x..x..'),
    kick: musicRhythm('x.....x...x.....'), snare: musicRhythm('....x.......x...'),
    hat: musicRhythm('..x...x...x...x.'), drumGain: 0.8
  }),
  musicTrack({
    id: 'sushi', name: 'Noite de Sushi', mode: 'game',
    bpm: 84, root: 52, scale: 'minorPentatonic', swing: 0.02,
    chords: [0, 3, 4, 3],
    melody: musicSeq('0 - 3 - 2 - 4 - 3 - 2 - 0 - - -'),
    leadType: 'sine', leadGain: 0.03,
    padType: 'sine', padGain: 0.017,
    bassType: 'sine', bassGain: 0.045,
    arpType: 'triangle', arpRate: 4, arpOrder: [0, 2, 1, 3], arpGain: 0.018,
    bassRhythm: musicRhythm('x.......x.......'),
    kick: musicRhythm('x.......x.......'), snare: musicRhythm('........x.......'),
    hat: musicRhythm('..x...x...x...x.'), shaker: musicRhythm('x.x.x.x.x.x.x.x.'), drumGain: 0.6
  }),
  musicTrack({
    id: 'french', name: 'Café Parisiense', mode: 'game',
    bpm: 108, root: 53, scale: 'major', stepsPerBar: 12, bars: 4, swing: 0.16, seventh: true,
    chords: [0, 4, 5, 3],
    melody: musicSeq('0 2 4 - 5 4 2 - 0 - 3 2'),
    leadType: 'triangle', leadGain: 0.034,
    padType: 'sine', padGain: 0.02,
    bassType: 'triangle', bassGain: 0.048,
    arpRate: 3, arpOrder: [0, 2, 1, 3], arpGain: 0.019,
    bassRhythm: musicRhythm('x..x..x..x..'),
    kick: musicRhythm('x.....x.....'), snare: musicRhythm('....x.......'),
    hat: musicRhythm('..x...x...x.'), drumGain: 0.7
  }),
  musicTrack({
    id: 'varanda', name: 'Varanda Gourmet', mode: 'game',
    bpm: 92, root: 55, scale: 'major', swing: 0.2, seventh: true,
    chords: [0, 5, 1, 4],
    melody: musicSeq('0 - 2 4 - 5 4 - 2 - 4 3 - 2 0 -'),
    leadType: 'sine', leadGain: 0.032,
    padType: 'triangle', padGain: 0.018,
    bassType: 'sine', bassGain: 0.05,
    arpRate: 2, arpOrder: [0, 2, 1, 3], arpGain: 0.016,
    bassRhythm: musicRhythm('x...x...x...x...'),
    kick: musicRhythm('x.......x.......'), snare: musicRhythm('....x.......x...'),
    hat: musicRhythm('..x...x...x...x.'), shaker: musicRhythm('x.x.x.x.x.x.x.x.'), drumGain: 0.65
  }),
  musicTrack({
    id: 'jardim', name: 'Jardim de Inverno', mode: 'game',
    bpm: 70, root: 60, scale: 'lydian', seventh: true,
    chords: [0, 4, 5, 3],
    melody: musicSeq('4 - - 2 - - 0 - 2 - - 4 - - 5 -'),
    leadType: 'sine', leadGain: 0.028,
    padType: 'sine', padGain: 0.024,
    bassType: 'sine', bassGain: 0.04,
    arpType: 'sine', arpRate: 4, arpOrder: [0, 1, 2, 3], arpGain: 0.012,
    bassRhythm: musicRhythm('x.......x.......'),
    kick: musicRhythm('x...............'), snare: musicRhythm('................'),
    hat: musicRhythm('....x.......x...'), drumGain: 0.45
  }),
  musicTrack({
    id: 'terraco', name: 'Terraço ao Pôr do Sol', mode: 'game',
    bpm: 100, root: 52, scale: 'major', swing: 0.06,
    chords: [0, 4, 5, 3],
    melody: musicSeq('0 4 5 7 - 5 4 2 4 5 7 9 - 7 5 4'),
    leadType: 'triangle', leadGain: 0.036,
    padType: 'triangle', padGain: 0.018,
    bassType: 'sine', bassGain: 0.05,
    arpRate: 2, arpOrder: [0, 1, 2, 3], arpGain: 0.018,
    bassRhythm: musicRhythm('x...x...x...x...'),
    kick: musicRhythm('x...x...x...x...'), snare: musicRhythm('....x.......x...'),
    hat: musicRhythm('..x...x...x...x.'), drumGain: 0.8
  }),
  musicTrack({
    id: 'nobre', name: 'Salão Nobre', mode: 'game',
    bpm: 80, root: 58, scale: 'major', stepsPerBar: 12, bars: 4, swing: 0.08, seventh: true,
    chords: [0, 3, 4, 0],
    melody: musicSeq('0 - 2 4 - 3 2 - 5 - 4 2'),
    leadType: 'triangle', leadGain: 0.032,
    padType: 'sine', padGain: 0.022,
    bassType: 'triangle', bassGain: 0.048,
    arpType: 'sine', arpRate: 3, arpOrder: [0, 1, 2, 3], arpGain: 0.018,
    bassRhythm: musicRhythm('x..x..x..x..'),
    kick: musicRhythm('x.....x.....'), snare: musicRhythm('....x.......'),
    hat: musicRhythm('..x...x...x.'), drumGain: 0.55
  }),
  musicTrack({
    id: 'praca', name: 'Praça Externa', mode: 'game',
    bpm: 112, root: 50, scale: 'major', swing: 0.1,
    chords: [0, 4, 5, 3],
    melody: musicSeq('0 2 4 5 7 5 4 2 0 4 5 7 9 7 5 4'),
    leadType: 'square', leadGain: 0.03,
    padType: 'triangle', padGain: 0.016,
    bassType: 'triangle', bassGain: 0.05,
    arpType: 'square', arpRate: 2, arpOrder: [0, 2, 1, 3], arpGain: 0.02,
    bassRhythm: musicRhythm('x.x.x.x.x.x.x.x.'),
    kick: musicRhythm('x...x...x...x...'), snare: musicRhythm('....x.......x...'),
    hat: musicRhythm('x.x.x.x.x.x.x.x.'), shaker: musicRhythm('x.x.x.x.x.x.x.x.'), drumGain: 1
  })
];
const MUSIC_TRACK_BY_ID = Object.fromEntries(MUSIC_TRACKS.map((track) => [track.id, track]));

class MusicEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.filter = null;
    this.bus = null;
    this.current = null;
    this.desiredTrack = null;
    this.timer = null;
    this.step = 0;
    this.nextTime = 0;
    this.stepDur = 0.12;
    this.loopSteps = 64;
    this.startedAt = 0;
    this.playing = false;
    this.muted = false;
    this.noiseCache = new Map();
  }
  ensure() {
    if (this.muted) return false;
    try {
      const ctx = sfx.context();
      if (!ctx) return false;
      this.ctx = ctx;
      if (!this.master) {
        this.master = ctx.createGain();
        this.master.gain.value = 0.3;
        this.filter = ctx.createBiquadFilter();
        this.filter.type = 'lowpass';
        this.filter.frequency.value = 5200;
        this.filter.Q.value = 0.35;
        this.filter.connect(this.master);
        this.master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') {
        ctx.resume().then(() => {
          if (!this.muted && this.desiredTrack && !this.playing) this.play(this.desiredTrack);
        }).catch(() => {});
        return false;
      }
      return true;
    } catch (e) { return false; }
  }
  setMuted(muted) {
    this.muted = !!muted;
    if (this.muted) this._stop();
  }
  play(trackId) {
    this.desiredTrack = trackId;
    if (this.muted) return;
    if (!trackId) { this._stop(); return; }
    const track = MUSIC_TRACK_BY_ID[trackId];
    if (!track) return;
    if (this.playing && this.current && this.current.id === trackId) return;
    if (!this.ensure()) return;
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._start(track);
  }
  pause() { this._stop(); }
  stop() { this.desiredTrack = null; this._stop(); }
  // Seconds since the current track started, used by the game to rotate the
  // playlist once it has looped a few times. Returns 0 when nothing plays.
  elapsed() {
    if (!this.ctx || !this.playing || !this.startedAt) return 0;
    return Math.max(0, this.ctx.currentTime - this.startedAt);
  }
  // Length of one full pass of the current arrangement.
  loopDuration() {
    return this.playing ? this.stepDur * this.loopSteps : 0;
  }
  _start(track) {
    this._stop();
    if (!this.ctx || this.muted) return;
    this.current = track;
    this.playing = true;
    this.bus = this.ctx.createGain();
    const now = this.ctx.currentTime;
    this.bus.gain.setValueAtTime(0.0001, now);
    this.bus.gain.exponentialRampToValueAtTime(1, now + 0.45);
    this.bus.connect(this.filter);
    this.stepDur = 60 / track.bpm / 4;
    this.loopSteps = track.bars * track.stepsPerBar;
    this.startedAt = now;
    this.step = 0;
    this.nextTime = now + 0.12;
    this._schedule();
    this.timer = setInterval(() => this._schedule(), 32);
  }
  _stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    const bus = this.bus;
    const ctx = this.ctx;
    if (bus && ctx) {
      try {
        const now = ctx.currentTime;
        bus.gain.cancelScheduledValues(now);
        bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), now);
        bus.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        setTimeout(() => { try { bus.disconnect(); } catch (e) { /* already gone */ } }, 360);
      } catch (e) { /* context may be closed */ }
    }
    this.bus = null;
    this.current = null;
    this.playing = false;
    this.step = 0;
  }
  _schedule() {
    if (!this.playing || !this.ctx || !this.current) return;
    const now = this.ctx.currentTime;
    if (this.nextTime < now - 0.4) this.nextTime = now + 0.05;
    let guard = 0;
    while (this.nextTime < now + 0.22 && guard++ < 64) {
      this._step(this.current, this.step, this.nextTime);
      this.step = (this.step + 1) % this.loopSteps;
      this.nextTime += this.stepDur;
    }
  }
  _note(track, degree, octave = 0) {
    const scale = MUSIC_SCALES[track.scale] || MUSIC_SCALES.major;
    const size = scale.length;
    const index = ((degree % size) + size) % size;
    const octaveShift = Math.floor(degree / size);
    return track.root + octave * 12 + octaveShift * 12 + scale[index];
  }
  _chord(track, degree) {
    const notes = [degree, degree + 2, degree + 4];
    if (track.seventh) notes.push(degree + 6);
    return notes.map((d) => this._note(track, d, 0));
  }
  _step(track, step, time) {
    const bar = Math.floor(step / track.stepsPerBar);
    const beat = step % track.stepsPerBar;
    const chordDegree = track.chords[bar % track.chords.length];
    const chord = this._chord(track, chordDegree);
    const swing = beat % 2 ? track.swing * this.stepDur * 0.5 : 0;
    const swung = time + swing;

    if (beat === 0) this._pad(track, chord, time, this.stepDur * track.stepsPerBar);
    if (this._hit(track.bassRhythm, beat)) {
      this._tone(midiToFreq(this._note(track, chordDegree, -1)), time, this.stepDur * 1.65, track.bassType, track.bassGain, { attack: 0.012 });
    }
    if (beat % track.arpRate === 0) {
      const order = track.arpOrder;
      const chordIndex = order[Math.floor(beat / track.arpRate) % order.length] || 0;
      const degree = chordDegree + chordIndex * 2;
      this._tone(midiToFreq(this._note(track, degree, 1)), swung, this.stepDur * 1.25, track.arpType, track.arpGain, { attack: 0.008 });
    }
    const melodyDegree = track.melody[step % track.melody.length];
    if (melodyDegree !== null && melodyDegree !== undefined) {
      this._tone(midiToFreq(this._note(track, melodyDegree, 1)), swung, this.stepDur * 1.7, track.leadType, track.leadGain, { attack: 0.014 });
    }
    if (this._hit(track.kick, beat)) this._kick(time, 0.075 * track.drumGain);
    if (this._hit(track.snare, beat)) this._snare(time, 0.045 * track.drumGain);
    if (this._hit(track.hat, beat)) this._hat(swung, 0.018 * track.drumGain);
    if (this._hit(track.shaker, beat)) this._shaker(swung, 0.013 * track.drumGain);
  }
  _hit(pattern, index) {
    return Array.isArray(pattern) && pattern.length > 0 && !!pattern[index % pattern.length];
  }
  _pad(track, notes, time, duration) {
    const gain = track.padGain / Math.sqrt(notes.length);
    for (const midi of notes) {
      const freq = midiToFreq(midi);
      this._tone(freq, time, duration * 1.04, track.padType, gain * 0.62, { attack: 0.3, detune: -5 });
      this._tone(freq, time, duration * 1.04, track.padType, gain * 0.45, { attack: 0.4, detune: 5 });
    }
  }
  _tone(freq, time, dur, type, gain, { attack = 0.008, detune = 0 } = {}) {
    if (!this.ctx || !this.bus) return;
    const when = Math.max(time, this.ctx.currentTime + 0.001);
    const osc = this.ctx.createOscillator();
    const envelope = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freq), when);
    if (detune) osc.detune.setValueAtTime(detune, when);
    const length = Math.max(attack + 0.03, dur);
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), when + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + length);
    osc.connect(envelope);
    envelope.connect(this.bus);
    osc.start(when);
    osc.stop(when + length + 0.04);
  }
  _noiseBuffer(duration) {
    const key = Math.max(1, Math.round(duration * 1000));
    if (this.noiseCache.has(key)) return this.noiseCache.get(key);
    const length = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseCache.set(key, buffer);
    return buffer;
  }
  _noise(time, duration, gain, frequency, q, type = 'bandpass') {
    if (!this.ctx || !this.bus) return;
    const when = Math.max(time, this.ctx.currentTime + 0.001);
    const source = this.ctx.createBufferSource();
    source.buffer = this._noiseBuffer(duration);
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(Math.max(0.0002, gain), when);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.bus);
    source.start(when);
    source.stop(when + duration + 0.02);
  }
  _kick(time, gain) {
    if (!this.ctx || !this.bus) return;
    const when = Math.max(time, this.ctx.currentTime + 0.001);
    const osc = this.ctx.createOscillator();
    const envelope = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, when);
    osc.frequency.exponentialRampToValueAtTime(45, when + 0.13);
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.exponentialRampToValueAtTime(gain, when + 0.006);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + 0.16);
    osc.connect(envelope);
    envelope.connect(this.bus);
    osc.start(when);
    osc.stop(when + 0.18);
  }
  _snare(time, gain) {
    this._noise(time, 0.13, gain, 1900, 0.7);
    this._tone(180, time, 0.1, 'triangle', gain * 0.55, { attack: 0.004 });
  }
  _hat(time, gain) {
    this._noise(time, 0.035, gain, 7600, 0.5, 'highpass');
  }
  _shaker(time, gain) {
    this._noise(time, 0.06, gain, 5200, 1.3);
  }
}

const sfx = new SoundEngine();
const music = new MusicEngine();
export { SoundEngine, MusicEngine, sfx, music, MUSIC_TRACKS, MUSIC_TRACK_BY_ID };
