import { state } from './state.js';

class AudioEngine {
  constructor() {
    this.layerChains = new Map();
    this.initialized = false;
  }

  async init() {
    if (this.initialized) return;
    await Tone.start();
    this.initialized = true;
    this.syncLayers();
  }

  // Lightweight synth & effect chain per layer
  createChainForLayer(layer) {
    const p = layer.effectParams;
    let synth;

    // 1. No Effect (Grand Piano character) vs 4. Acoustic vs 5. Saxophone
    if (!p.enabled || layer.effectType === 'none') {
      synth = new Tone.PolySynth(Tone.Synth, {
        maxPolyphony: 8,
        oscillator: { type: 'triangle8' },
        envelope: { attack: 0.015, decay: 0.4, sustain: 0.25, release: 1.1 }
      });
    } else if (layer.effectType === 'acoustic') {
      synth = new Tone.PolySynth(Tone.AMSynth, {
        maxPolyphony: 6,
        harmonicity: 2,
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.01, decay: 0.35, sustain: 0.15, release: 0.6 }
      });
    } else if (layer.effectType === 'saxophone') {
      synth = new Tone.PolySynth(Tone.FMSynth, {
        maxPolyphony: 6,
        harmonicity: 1.5,
        modulationIndex: 4,
        oscillator: { type: 'sawtooth' },
        envelope: { attack: p.saxAttack || 0.08, decay: 0.2, sustain: 0.75, release: 0.35 }
      });
    } else {
      synth = new Tone.PolySynth(Tone.Synth, {
        maxPolyphony: 8,
        oscillator: { type: 'triangle8' },
        envelope: { attack: 0.015, decay: 0.4, sustain: 0.25, release: 1.0 }
      });
    }

    const nodes = [synth];

    // 2. Reverb, 3. Delay, 4. Acoustic Filter, 5. Saxophone Vibrato
    if (p.enabled) {
      if (layer.effectType === 'reverb') {
        const rev = new Tone.Freeverb({ roomSize: Math.min(0.95, p.reverbDecay / 5), wet: p.reverbWet });
        nodes.push(rev);
      } else if (layer.effectType === 'delay') {
        const del = new Tone.FeedbackDelay({ delayTime: p.delayTime, feedback: p.delayFeedback, wet: 0.4 });
        nodes.push(del);
      } else if (layer.effectType === 'acoustic') {
        const filter = new Tone.Filter(p.acousticBrightness, 'lowpass');
        filter.Q.value = p.acousticResonance * 10;
        nodes.push(filter);
      } else if (layer.effectType === 'saxophone') {
        const vib = new Tone.Vibrato({ frequency: p.saxVibrato, depth: 0.18 });
        nodes.push(vib);
      }
    }

    nodes.push(Tone.Destination);
    Tone.connectSeries(...nodes);
    return { synth, nodes };
  }

  syncLayers() {
    if (!this.initialized) return;
    this.layerChains.forEach(chain => chain.nodes.forEach(n => {
      if (n !== Tone.Destination && n.dispose) n.dispose();
    }));
    this.layerChains.clear();

    state.layers.forEach(layer => {
      this.layerChains.set(layer.id, this.createChainForLayer(layer));
    });
  }

  previewNote(pitch, layerId) {
    if (!this.initialized) return;
    const chain = this.layerChains.get(layerId);
    if (chain) chain.synth.triggerAttackRelease(pitch, '8n');
  }

  async togglePlay(onTick) {
    await this.init();
    if (state.isPlaying) {
      this.stop();
      return;
    }

    Tone.Transport.cancel();
    Tone.Transport.bpm.value = state.bpm;

    const startBeat = state.isolateAB
      ? (state.loopStartBar - 1) * state.beatsPerBar
      : state.playheadBeat;
    const endBeat = state.isolateAB
      ? state.loopEndBar * state.beatsPerBar
      : state.bars * state.beatsPerBar;

    state.notes.forEach(note => {
      if (note.startBeat >= startBeat && note.startBeat < endBeat) {
        const offsetBeats = note.startBeat - startBeat;
        const startSec = offsetBeats * (60 / state.bpm);
        const durSec = note.duration * (60 / state.bpm);

        Tone.Transport.schedule((time) => {
          const chain = this.layerChains.get(note.layerId);
          if (chain) chain.synth.triggerAttackRelease(note.pitch, durSec, time, note.velocity);
        }, startSec);
      }
    });

    const totalDurationSec = (endBeat - startBeat) * (60 / state.bpm);
    Tone.Transport.loop = state.isLooping || state.isolateAB;
    Tone.Transport.loopStart = 0;
    Tone.Transport.loopEnd = totalDurationSec;

    state.isPlaying = true;
    Tone.Transport.start();

    const updateLoop = () => {
      if (!state.isPlaying) return;
      const elapsedBeats = (Tone.Transport.seconds * state.bpm) / 60;
      state.playheadBeat = startBeat + elapsedBeats;
      if (!Tone.Transport.loop && state.playheadBeat >= endBeat) {
        this.stop();
        state.playheadBeat = startBeat;
      }
      onTick();
      requestAnimationFrame(updateLoop);
    };
    requestAnimationFrame(updateLoop);
  }

  stop() {
    Tone.Transport.stop();
    Tone.Transport.cancel();
    state.isPlaying = false;
  }

  async exportWav() {
    await this.init();
    const totalBeats = state.bars * state.beatsPerBar;
    const durationSec = (totalBeats * 60) / state.bpm + 1.5;

    const buffer = await Tone.Offline(({ transport }) => {
      transport.bpm.value = state.bpm;
      state.layers.forEach(layer => {
        const chain = this.createChainForLayer(layer);
        state.notes
          .filter(n => n.layerId === layer.id)
          .forEach(note => {
            const startSec = (note.startBeat * 60) / state.bpm;
            const durSec = (note.duration * 60) / state.bpm;
            transport.schedule(t => chain.synth.triggerAttackRelease(note.pitch, durSec, t, note.velocity), startSec);
          });
      });
      transport.start();
    }, durationSec);

    const wavBlob = this.audioBufferToWav(buffer.get());
    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${state.projectName.replace(/\s+/g, '_')}.wav`;
    a.click();
  }

  audioBufferToWav(buffer) {
    const numChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const length = buffer.length * numChannels * 2 + 44;
    const out = new ArrayBuffer(length);
    const view = new DataView(out);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

    writeStr(0, 'RIFF');
    view.setUint32(4, length - 8, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * 2, true);
    view.setUint16(32, numChannels * 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, length - 44, true);

    let offset = 44;
    for (let i = 0; i < buffer.length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
        offset += 2;
      }
    }
    return new Blob([out], { type: 'audio/wav' });
  }
}

export const audioEngine = new AudioEngine();