import { store, midiToName } from './state.js';

class AudioEngine {
  constructor() {
    this.chains = new Map();
    this.scheduledIds = [];
    this.rafId = null;
  }

  async ensureStarted() {
    if (Tone.context.state !== 'running') {
      await Tone.start();
    }
  }

  _disposeChains() {
    for (const { synth, nodes } of this.chains.values()) {
      synth.dispose();
      nodes.forEach(n => n.dispose());
    }
    this.chains.clear();
  }

  // Lightweight per-effect synth + node builder (reused for live & offline rendering)
  _createVoiceChain(effectKey, effectsCfg, destination = Tone.Destination) {
    const cfg = effectsCfg[effectKey] || effectsCfg.none;

    if (effectKey === 'saxophone') {
      const vibrato = new Tone.Vibrato({
        frequency: 5.2,
        depth: cfg.enabled ? cfg.vibrato : 0
      });
      const filter = new Tone.Filter({
        type: 'lowpass',
        frequency: 900 + (cfg.warmth ?? 0.7) * 2200,
        Q: 2.2
      });
      const synth = new Tone.PolySynth(Tone.Synth, {
        maxPolyphony: 8,
        oscillator: { type: 'sawtooth' },
        envelope: {
          attack: 0.06,
          decay: 0.15,
          sustain: 0.78,
          release: 0.22
        }
      });
      synth.volume.value = -7;
      synth.chain(filter, vibrato, destination);
      return { synth, nodes: [filter, vibrato] };
    }

    if (effectKey === 'acoustic') {
      const chorus = new Tone.Chorus({
        frequency: 2.5,
        delayTime: 3.5,
        depth: cfg.enabled ? cfg.resonance : 0,
        wet: cfg.enabled ? cfg.wet : 0
      }).start();
      const filter = new Tone.Filter({
        type: 'lowpass',
        frequency: 3600 - (cfg.damping ?? 0.4) * 1800
      });
      const synth = new Tone.PolySynth(Tone.Synth, {
        maxPolyphony: 10,
        oscillator: { type: 'triangle8' },
        envelope: { attack: 0.012, decay: 0.45, sustain: 0.25, release: 0.7 }
      });
      synth.volume.value = -5;
      synth.chain(filter, chorus, destination);
      return { synth, nodes: [filter, chorus] };
    }

    // Grand Piano harmonic voice for "none", "reverb", and "delay"
    const pianoCfg = effectsCfg.none;
    const brightness = pianoCfg.enabled ? pianoCfg.brightness : 0.65;
    const release = pianoCfg.enabled ? pianoCfg.release : 0.85;

    const pianoFilter = new Tone.Filter({
      type: 'lowpass',
      frequency: 1400 + brightness * 4600,
      rolloff: -12
    });

    const synth = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 12,
      oscillator: {
        type: 'custom',
        partials: [1, 0.55, 0.28, 0.14, 0.06]
      },
      envelope: {
        attack: 0.006,
        decay: 0.65,
        sustain: 0.22,
        release
      }
    });
    synth.volume.value = pianoCfg.volume ?? -4;

    if (effectKey === 'reverb' && cfg.enabled) {
      const rev = new Tone.Reverb({
        decay: cfg.decay ?? 2.6,
        preDelay: cfg.preDelay ?? 0.02,
        wet: cfg.wet ?? 0.45
      });
      synth.chain(pianoFilter, rev, destination);
      return { synth, nodes: [pianoFilter, rev] };
    }

    if (effectKey === 'delay' && cfg.enabled) {
      const dly = new Tone.FeedbackDelay({
        delayTime: cfg.delayTime ?? 0.25,
        feedback: cfg.feedback ?? 0.35,
        wet: cfg.wet ?? 0.35
      });
      synth.chain(pianoFilter, dly, destination);
      return { synth, nodes: [pianoFilter, dly] };
    }

    synth.chain(pianoFilter, destination);
    return { synth, nodes: [pianoFilter] };
  }

  rebuildChains() {
    this._disposeChains();
    const effectsCfg = store.project.effects;
    for (const key of ['none', 'reverb', 'delay', 'acoustic', 'saxophone']) {
      this.chains.set(key, this._createVoiceChain(key, effectsCfg));
    }
  }

  async previewNote(midi, layerId, duration = 0.35) {
    await this.ensureStarted();
    if (!this.chains.size) this.rebuildChains();
    const layer = store.project.layers.find(l => l.id === layerId);
    const effectKey = layer?.effect || 'none';
    const chain = this.chains.get(effectKey) || this.chains.get('none');
    chain.synth.triggerAttackRelease(midiToName(midi), duration, undefined, 0.8);
  }

  _clearScheduled() {
    for (const id of this.scheduledIds) Tone.Transport.clear(id);
    this.scheduledIds = [];
  }

  async togglePlay() {
    if (store.state.isPlaying) {
      this.stop();
    } else {
      await this.play();
    }
  }

  async play() {
    await this.ensureStarted();
    this.rebuildChains();
    this._clearScheduled();

    const p = store.project;
    const iso = store.state.isolation;
    Tone.Transport.bpm.value = p.bpm;

    const totalBeats = p.bars * p.beatsPerBar;
    const startBeat = iso.enabled
      ? Math.max(iso.pointABeat, Math.min(iso.pointBBeat - 0.25, store.state.playheadBeat))
      : Math.min(totalBeats - 0.25, store.state.playheadBeat);

    const endBeat = iso.enabled ? iso.pointBBeat : totalBeats;
    const loopStartBeat = iso.enabled ? iso.pointABeat : 0;

    store.state.playStartBeat = startBeat;
    store.state.isPlaying = true;

    const secPerBeat = 60 / p.bpm;
    Tone.Transport.loop = store.state.loop;
    Tone.Transport.loopStart = loopStartBeat * secPerBeat;
    Tone.Transport.loopEnd = endBeat * secPerBeat;

    const layerMap = new Map(p.layers.map(l => [l.id, l.effect]));

    for (const note of p.notes) {
      if (iso.enabled && (note.startBeat < iso.pointABeat || note.startBeat >= iso.pointBBeat)) {
        continue;
      }
      const effectKey = layerMap.get(note.layerId) || 'none';
      const chain = this.chains.get(effectKey) || this.chains.get('none');
      const timeSec = note.startBeat * secPerBeat;
      const durSec = note.duration * secPerBeat;

      const evId = Tone.Transport.schedule(time => {
        chain.synth.triggerAttackRelease(midiToName(note.midi), durSec, time, note.velocity);
      }, timeSec);
      this.scheduledIds.push(evId);
    }

    if (!store.state.loop) {
      const stopId = Tone.Transport.schedule(() => {
        this.stop();
      }, endBeat * secPerBeat);
      this.scheduledIds.push(stopId);
    }

    Tone.Transport.seconds = startBeat * secPerBeat;
    Tone.Transport.start();
    store.emit('transport');
    this._startPlayheadLoop();
  }

  stop() {
    Tone.Transport.stop();
    this._clearScheduled();
    cancelAnimationFrame(this.rafId);
    store.state.isPlaying = false;
    // Requirement: if play has been stopped, return where the play has started
    store.state.playheadBeat = store.state.playStartBeat;
    store.emit('transport');
  }

  handleReturnButton() {
    if (store.state.isPlaying) {
      this.stop();
      return;
    }
    // Requirement: if isolation is on, return ruler to Point A else return to bar 1 (beat 0)
    store.state.playheadBeat = store.state.isolation.enabled ? store.state.isolation.pointABeat : 0;
    store.state.playStartBeat = store.state.playheadBeat;
    store.emit('transport');
  }

  _startPlayheadLoop() {
    const tick = () => {
      if (!store.state.isPlaying) return;
      const secPerBeat = 60 / store.project.bpm;
      store.state.playheadBeat = Tone.Transport.seconds / secPerBeat;
      store.emit('playhead');
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  async exportWav() {
    const p = store.project;
    const secPerBeat = 60 / p.bpm;
    const durationSec = p.bars * p.beatsPerBar * secPerBeat + 1.2;

    const buffer = await Tone.Offline(({ transport }) => {
      transport.bpm.value = p.bpm;
      const offlineChains = new Map();
      for (const key of ['none', 'reverb', 'delay', 'acoustic', 'saxophone']) {
        offlineChains.set(key, this._createVoiceChain(key, p.effects, Tone.Destination));
      }
      const layerMap = new Map(p.layers.map(l => [l.id, l.effect]));

      for (const note of p.notes) {
        const effectKey = layerMap.get(note.layerId) || 'none';
        const chain = offlineChains.get(effectKey) || offlineChains.get('none');
        transport.schedule(time => {
          chain.synth.triggerAttackRelease(
            midiToName(note.midi),
            note.duration * secPerBeat,
            time,
            note.velocity
          );
        }, note.startBeat * secPerBeat);
      }
      transport.start(0);
    }, durationSec);

    const wavBlob = audioBufferToWav(buffer.get());
    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${p.name.replace(/\s+/g, '_')}.wav`;
    a.click();
    URL.revokeObjectURL(url);
  }
}

function audioBufferToWav(buffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numChannels * 2 + 44;
  const arrayBuffer = new ArrayBuffer(length);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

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
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

export const audio = new AudioEngine();
