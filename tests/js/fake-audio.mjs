// Stands in for the browser's audio: it plays nothing, and keeps what is asked of it. A param takes its new value at once.
export class FakeAudio {
  constructor() {
    this.made = {}; // how many of each kind of node
    this.turns = 0; // how often a knob was turned
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = 'suspended';
    this.calls = [];
    this.destination = this.node('destination');
    for (const k of [
      'Gain',
      'BiquadFilter',
      'StereoPanner',
      'Convolver',
      'DynamicsCompressor',
      'Oscillator',
      'BufferSource',
    ])
      this[`create${k}`] = () => this.node(k);
  }
  param(value = 0) {
    const turn = (v) => {
      if (!Number.isFinite(v)) throw Error(`A knob was turned to ${v}`);
      this.turns++;
      p.value = v;
    };
    const p = {
      value,
      setTargetAtTime: (v) => turn(v),
      setValueAtTime: (v) => turn(v),
      linearRampToValueAtTime: (v) => turn(v),
      exponentialRampToValueAtTime: (v) => turn(v),
      cancelScheduledValues() {},
    };
    return p;
  }
  node(kind) {
    this.made[kind] = (this.made[kind] ?? 0) + 1;
    const n = { kind, to: [], connect: (o) => (n.to.push(o), o), start() {} };
    for (const p of [
      'gain',
      'frequency',
      'Q',
      'pan',
      'playbackRate',
      'threshold',
      'knee',
      'ratio',
      'attack',
      'release',
    ])
      n[p] = this.param(p === 'gain' || p === 'playbackRate' ? 1 : 0);
    return n;
  }
  createBuffer(sides, length) {
    const data = Array.from({ length: sides }, () => new Float32Array(length));
    return { getChannelData: (i) => data[i] };
  }
  resume() {
    this.calls.push('resume');
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.calls.push('suspend');
    this.state = 'suspended';
    return Promise.resolve();
  }
}
