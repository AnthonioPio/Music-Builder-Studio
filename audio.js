class AudioEngine {
  constructor() {
    this.layerNodes = new Map();
    this.isInitialized = false;
  }

  async init() {
    if (this.isInitialized) return;
    await Tone.start();
    this.isInitialized = true;
  }

  getDefaultEffectConfig(preset = 'none') {
    const configs = {
      none: { brightness: 0.6, release: 1.2, sustainPedal: true },
      reverb: { decay: 2.5, wet: 0.45, preDelay: 0.02, enabled: true },
      delay: { delayTime: 0.25, feedback: 0.35, wet: 0.35, pingPong: false },
      acoustic: { resonance: 0.7, bodyWarmth: 0.5, pluckAttack: 0.02, stereo: true },
      saxophone: { vibratoRate: 5.2, vibratoDepth: 0.2, reedFilter: 1400, breathiness: true }
    };
    return { ...configs[preset] };
  }

  buildLayerChain(layer) {
    this.disposeLayer(layer.id);
    const cfg = layer.fxConfig || this.getDefaultEffectConfig(layer.preset);
    let synth, effectNode;

    // Lightweight polyphonic synthesis tailored per preset
    switch (layer.preset) {
      case 'none': // Grand Piano approximation (warm triangle + sine overtone + damper)
        synth = new Tone.PolySynth(Tone.Synth, {
          maxPolyphony: 8,
          oscillator: { type: 'fmsine', modulationIndex: 1.8, harmonicity: 2 },
          envelope: {
            attack: 0.008,
            decay: 0.6,
            sustain: cfg.sustainPedal ? 0.35 : 0.1,
            release: cfg.release ?? 1.2
          }
        });
        effectNode = new Tone.Filter((cfg.brightness ?? 0.6) * 4500 + 800, 'lowpass').toDestination();
        break;

      case 'reverb':
        synth = new Tone.PolySynth(Tone.Synth, {
          maxPolyphony: 8,
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.01, decay: 0.4, sustain: 0.3, release: 1.0 }
        });
        effectNode = new Tone.Reverb({
          decay: cfg.decay ?? 2.5,
          preDelay: cfg.preDelay ?? 0.02,
          wet: cfg.enabled === false ? 0 : (cfg.wet ?? 0.45)
        }).toDestination();
        break;

      case 'delay':
        synth = new Tone.PolySynth(Tone.Synth, {
          maxPolyphony: 8,
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.01, decay: 0.3, sustain: 0.25, release: 0.8 }
        });
        const DelayClass = cfg.pingPong ? Tone.PingPongDelay : Tone.FeedbackDelay;
        effectNode = new DelayClass({
          delayTime: cfg.delayTime ?? 0.25,
          feedback: cfg.feedback ?? 0.35,
          wet: cfg.wet ?? 0.35
        }).toDestination();
        break;

      case 'acoustic': // Plucked nylon/steel acoustic guitar body
        synth = new Tone.PolySynth(Tone.AMSynth, {
          maxPolyphony: 8,
          harmonicity: 1.5,
          oscillator: { type: 'triangle' },
          envelope: { attack: cfg.pluckAttack ?? 0.02, decay: 0.5, sustain: 0.15, release: 0.9 }
        });
        effectNode = new Tone.Chorus({
          frequency: 1.5,
          delayTime: 3.5,
          depth: cfg.resonance ?? 0.7,
          wet: cfg.stereo ? 0.4 : 0.1
        }).toDestination().start();
        break;

      case 'saxophone': // Expressive reed sawtooth + bandpass + vibrato
        synth = new Tone.PolySynth(Tone.MonoSynth, {
          maxPolyphony: 6,
          oscillator: { type: 'sawtooth' },
          filter: { Q: 2.5, type: 'lowpass', rolloff: -12 },
          envelope: { attack: 0.06, decay: 0.2, sustain: 0.75, release: 0.25 },
          filterEnvelope: {
            attack: 0.08,
            decay: 0.2,
            sustain: 0.6,
            release: 0.2,
            baseFrequency: 300,
            octaves: (cfg.reedFilter ?? 1400) / 500
          }
        });
        effectNode = new Tone.Vibrato({
          frequency: cfg.vibratoRate ?? 5.2,
          depth: cfg.vibratoDepth ?? 0.2,
          wet: cfg.breathiness ? 0.8 : 0.3
        }).toDestination();
        break;

      default:
        synth = new Tone.PolySynth(Tone.Synth, { maxPolyphony: 8 }).toDestination();
        effectNode = null;
    }

    if (effectNode) synth.connect(effectNode);
    this.layerNodes.set(layer.id, { synth, effectNode });
  }

  disposeLayer(layerId) {
    const existing = this.layerNodes.get(layerId);
    if (existing) {
      existing.synth?.dispose();
      existing.effectNode?.dispose();
      this.layerNodes.delete(layerId);
    }
  }

  previewNote(midi, layer) {
    this.init().then(() => {
      if (!this.layerNodes.has(layer.id)) this.buildLayerChain(layer);
      const node = this.layerNodes.get(layer.id);
      const freq = Tone.Frequency(midi, 'midi').toFrequency();
      node.synth.triggerAttackRelease(freq, '8n', undefined, 0.75);
    });
  }

  async renderWav(state) {
    const secondsPerBeat = 60 / state.bpm;
    const totalDuration = state.bars * 4 * secondsPerBeat + 1.5;

    const buffer = await Tone.Offline(({ transport }) => {
      transport.bpm.value = state.bpm;
      state.layers.forEach((layer) => {
        if (layer.muted) return;
        const synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: layer.preset === 'saxophone' ? 'sawtooth' : 'triangle' }
        }).toDestination();

        state.notes
          .filter((n) => n.layerId === layer.id)
          .forEach((note) => {
            const time = note.start * secondsPerBeat;
            const dur = note.duration * secondsPerBeat;
            const freq = Tone.Frequency(note.midi, 'midi').toFrequency();
            synth.triggerAttackRelease(freq, dur, time, note.velocity);
          });
      });
      transport.start(0);
    }, totalDuration);

    return this.audioBufferToWavBlob(buffer);
  }

  audioBufferToWavBlob(audioBuffer) {
    const numCh = audioBuffer.numberOfChannels;
    const sampleRate = audioBuffer.sampleRate;
    const length = audioBuffer.length * numCh * 2 + 44;
    const buffer = new ArrayBuffer(length);
    const view = new DataView(buffer);

    const writeString = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeString(0, 'RIFF');
    view.setUint32(4, length - 8, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numCh, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numCh * 2, true);
    view.setUint16(32, numCh * 2, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, length - 44, true);

    let offset = 44;
    const channels = Array.from({ length: numCh }, (_, i) => audioBuffer.getChannelData(i));
    for (let i = 0; i < audioBuffer.length; i++) {
      for (let ch = 0; ch < numCh; ch++) {
        const sample = Math.max(-1, Math.min(1, channels[ch][i]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }
}

window.audioEngine = new AudioEngine();