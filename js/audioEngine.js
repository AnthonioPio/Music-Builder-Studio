import { store } from './state.js';

class AudioEngine {
  constructor() {
    this.initialized = false;
    this.layerSynths = new Map();
    this.masterGain = null;
    this.reverb = null;
    this.delay = null;
    this.chorus = null;
    this.rafId = null;
    this.scheduledEvents = [];
  }

  async init() {
    if (this.initialized) return;
    await Tone.start();

    this.masterGain = new Tone.Gain(store.ui.masterVolume).toDestination();
    this.reverb = new Tone.Reverb({ decay: 2.2, wet: 0.2 }).connect(this.masterGain);
    this.delay = new Tone.FeedbackDelay({ delayTime: 0.25, feedback: 0.25, wet: 0 }).connect(this.reverb);
    this.chorus = new Tone.Chorus({ frequency: 2.5, delayTime: 3.5, depth: 0.5, wet: 0 }).start().connect(this.delay);

    this.initialized = true;
    this.syncAudioGraph();
  }

  getInstrumentConfig(effectType, settings) {
    const baseAttack = settings.attack ?? 0.02;
    const baseRelease = settings.release ?? 0.5;

    switch (effectType) {
      case 'none': // Grand Piano timbre (lightweight harmonic triangle/sine blend + crisp envelope)
        return {
          oscillator: { type: 'fmsine', harmonicity: 2, modulationIndex: 1.4 },
          envelope: { attack: 0.008, decay: 0.45, sustain: 0.25, release: 0.85 },
          reverbWet: 0.06,
          delayWet: 0
        };
      case 'reverb':
        return {
          oscillator: { type: 'fmsine', harmonicity: 2, modulationIndex: 1.4 },
          envelope: { attack: 0.01, decay: 0.5, sustain: 0.3, release: 1.1 },
          reverbWet: settings.reverbWet ?? 0.5,
          delayWet: 0
        };
      case 'delay':
        return {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.01, decay: 0.3, sustain: 0.3, release: 0.6 },
          reverbWet: 0.1,
          delayWet: settings.delayWet ?? 0.45
        };
      case 'acoustic':
        return {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.015, decay: 0.4, sustain: 0.2, release: 0.7 }
        };
      case 'saxophone':
        return {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.08, decay: 0.2, sustain: 0.75, release: 0.25 }
        };
      case 'guitar':
        return {
          oscillator: { type: 'fmsine', harmonicity: 3, modulationIndex: 2.5 },
          envelope: { attack: 0.005, decay: 0.5, sustain: 0.1, release: 0.6 }
        };
      case 'strings':
        return {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.28, decay: 0.3, sustain: 0.85, release: 0.8 }
        };
      case 'violin':
        return {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.18, decay: 0.2, sustain: 0.85, release: 0.45 }
        };
      case 'cello':
        return {
          oscillator: { type: 'fmsawtooth', harmonicity: 1, modulationIndex: 1.2 },
          envelope: { attack: 0.22, decay: 0.25, sustain: 0.8, release: 0.55 }
        };
      case 'flute':
        return {
          oscillator: { type: 'sine' },
          envelope: { attack: 0.09, decay: 0.15, sustain: 0.8, release: 0.3 }
        };
      case 'trumpet':
        return {
          oscillator: { type: 'square' },
          envelope: { attack: 0.05, decay: 0.15, sustain: 0.8, release: 0.2 }
        };
      case 'harp':
        return {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.004, decay: 0.8, sustain: 0.05, release: 1.2 }
        };
      case 'accordion':
        return {
          oscillator: { type: 'fmsquare', harmonicity: 1.5, modulationIndex: 1.1 },
          envelope: { attack: 0.06, decay: 0.1, sustain: 0.9, release: 0.2 }
        };
      case 'organ':
        return {
          oscillator: { type: 'amsine', harmonicity: 2 },
          envelope: { attack: 0.02, decay: 0.05, sustain: 1.0, release: 0.15 }
        };
      default:
        return {
          oscillator: { type: 'triangle' },
          envelope: { attack: baseAttack, decay: 0.3, sustain: 0.4, release: baseRelease }
        };
    }
  }

  syncAudioGraph() {
    if (!this.initialized) return;
    const { project, ui } = store;
    const settings = project.effectSettings;

    this.masterGain.gain.rampTo(ui.masterVolume, 0.05);
    this.reverb.decay = Math.max(0.2, settings.reverbDecay || 2.2);
    this.reverb.wet.value = settings.reverbWet ?? 0.2;
    this.delay.delayTime.value = settings.delayTime ?? 0.25;
    this.delay.feedback.value = Math.min(0.85, settings.delayFeedback ?? 0.25);
    this.delay.wet.value = settings.delayWet ?? 0;
    this.chorus.wet.value = settings.chorusEnabled ? 0.45 : 0;

    const validIds = new Set(project.layers.map(l => l.id));
    for (const [id, chain] of this.layerSynths.entries()) {
      if (!validIds.has(id)) {
        chain.synth.dispose();
        chain.gain.dispose();
        this.layerSynths.delete(id);
      }
    }

    project.layers.forEach(layer => {
      let entry = this.layerSynths.get(layer.id);
      const cfg = this.getInstrumentConfig(layer.effect, settings);

      if (!entry) {
        const gain = new Tone.Gain(layer.muted ? 0 : layer.volume).connect(this.chorus);
        const synth = new Tone.PolySynth(Tone.Synth, {
          maxPolyphony: 12,
          oscillator: cfg.oscillator,
          envelope: cfg.envelope
        }).connect(gain);
        entry = { synth, gain, effect: layer.effect };
        this.layerSynths.set(layer.id, entry);
      } else {
        entry.gain.gain.rampTo(layer.muted ? 0 : layer.volume, 0.04);
        if (entry.effect !== layer.effect) {
          entry.synth.set({ oscillator: cfg.oscillator, envelope: cfg.envelope });
          entry.effect = layer.effect;
        }
      }
    });
  }

  previewNote(midi, layerId) {
    this.init().then(() => {
      const entry = this.layerSynths.get(layerId) || this.layerSynths.values().next().value;
      if (!entry) return;
      const freq = Tone.Frequency(midi, 'midi').toFrequency();
      entry.synth.triggerAttackRelease(freq, '8n', Tone.now(), 0.75);
    });
  }

  computeBarFadeGain(startBeat, beatsPerBar, barFades) {
    const barNum = Math.floor(startBeat / beatsPerBar) + 1;
    const fade = barFades[barNum];
    if (!fade) return 1.0;
    const posInBar = (startBeat % beatsPerBar) / beatsPerBar; // 0 to 1
    let mult = 1.0;
    if (fade.fadeIn) mult *= Math.max(0.15, posInBar);
    if (fade.fadeOut) mult *= Math.max(0.15, 1 - posInBar);
    return mult;
  }

  async togglePlayStop() {
    await this.init();
    const { ui, project } = store;

    if (ui.isPlaying) {
      this.stopAndReturn();
    } else {
      this.syncAudioGraph();
      const startBeat = ui.isolationEnabled ? ui.pointABeat : ui.rulerBeat;
      ui.playStartBeat = startBeat;
      ui.rulerBeat = startBeat;
      ui.isPlaying = true;
      this.startTransportFrom(startBeat);
      store.notify('transport');
    }
  }

  startTransportFrom(startBeat) {
    Tone.Transport.stop();
    Tone.Transport.cancel();

    const { project, ui } = store;
    const secPerBeat = 60 / project.bpm;
    const totalBeats = project.bars * project.beatsPerBar;
    const endBeat = ui.isolationEnabled ? Math.min(totalBeats, ui.pointBBeat) : totalBeats;

    project.notes.forEach(note => {
      const layer = project.layers.find(l => l.id === note.layerId);
      if (!layer || layer.muted) return;
      if (note.startBeat < startBeat - 0.001 || note.startBeat >= endBeat) return;

      const offsetSec = (note.startBeat - startBeat) * secPerBeat;
      const durSec = Math.max(0.05, note.duration * secPerBeat);
      const fadeMult = this.computeBarFadeGain(note.startBeat, project.beatsPerBar, project.barFades);
      const vel = Math.min(1, Math.max(0.05, note.velocity * fadeMult));

      Tone.Transport.schedule(time => {
        const entry = this.layerSynths.get(layer.id);
        if (entry) {
          const freq = Tone.Frequency(note.midi, 'midi').toFrequency();
          entry.synth.triggerAttackRelease(freq, durSec, time, vel);
        }
      }, offsetSec);
    });

    Tone.Transport.start();
    const startWallTime = performance.now();

    const tick = () => {
      if (!store.ui.isPlaying) return;
      const elapsedSec = (performance.now() - startWallTime) / 1000;
      const currentBeat = startBeat + elapsedSec / secPerBeat;

      if (currentBeat >= endBeat) {
        if (store.ui.isLooping) {
          const loopOrigin = store.ui.isolationEnabled ? store.ui.pointABeat : 0;
          store.ui.rulerBeat = loopOrigin;
          this.startTransportFrom(loopOrigin);
          return;
        } else {
          this.stopAndReturn();
          return;
        }
      }

      store.ui.rulerBeat = currentBeat;
      store.notify('playhead');
      this.rafId = requestAnimationFrame(tick);
    };

    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(tick);
  }

  stopAndReturn() {
    cancelAnimationFrame(this.rafId);
    Tone.Transport.stop();
    Tone.Transport.cancel();
    this.layerSynths.forEach(entry => entry.synth.releaseAll());

    const { ui } = store;
    ui.isPlaying = false;
    ui.rulerBeat = ui.isolationEnabled ? ui.pointABeat : ui.playStartBeat;
    store.notify('transport');
  }

  returnToStartWithoutStopping() {
    const { ui } = store;
    const targetBeat = ui.isolationEnabled ? ui.pointABeat : 0;
    ui.rulerBeat = targetBeat;
    ui.playStartBeat = targetBeat;

    if (ui.isPlaying) {
      this.layerSynths.forEach(entry => entry.synth.releaseAll());
      this.startTransportFrom(targetBeat);
    }
    store.notify('transport');
  }

  async exportWav() {
    const overlay = document.getElementById('render-overlay');
    if (store.ui.isPlaying) this.stopAndReturn();
    overlay.classList.remove('hidden');

    await new Promise(r => setTimeout(r, 60));

    try {
      const { project, ui } = store;
      const secPerBeat = 60 / project.bpm;
      const totalBeats = project.bars * project.beatsPerBar;
      const totalDuration = totalBeats * secPerBeat + 1.5;

      const buffer = await Tone.Offline(({ transport }) => {
        const master = new Tone.Gain(ui.masterVolume).toDestination();
        const rev = new Tone.Reverb({
          decay: Math.max(0.2, project.effectSettings.reverbDecay || 2.2),
          wet: project.effectSettings.reverbWet ?? 0.2
        }).connect(master);

        const synths = new Map();
        project.layers.forEach(layer => {
          if (layer.muted) return;
          const cfg = this.getInstrumentConfig(layer.effect, project.effectSettings);
          const g = new Tone.Gain(layer.volume).connect(rev);
          const s = new Tone.PolySynth(Tone.Synth, {
            maxPolyphony: 16,
            oscillator: cfg.oscillator,
            envelope: cfg.envelope
          }).connect(g);
          synths.set(layer.id, s);
        });

        project.notes.forEach(note => {
          const s = synths.get(note.layerId);
          if (!s) return;
          const time = note.startBeat * secPerBeat;
          const dur = Math.max(0.05, note.duration * secPerBeat);
          const fadeMult = this.computeBarFadeGain(note.startBeat, project.beatsPerBar, project.barFades);
          const vel = Math.min(1, Math.max(0.05, note.velocity * fadeMult));
          const freq = Tone.Frequency(note.midi, 'midi').toFrequency();
          s.triggerAttackRelease(freq, dur, time, vel);
        });

        transport.start();
      }, totalDuration);

      const wavBlob = this.audioBufferToWav(buffer.get());
      const url = URL.createObjectURL(wavBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.replace(/[^a-z0-9_-]/gi, '_')}.wav`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      overlay.classList.add('hidden');
    }
  }

  audioBufferToWav(buffer) {
    const numChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const format = 1; // PCM
    const bitDepth = 16;
    const samples = buffer.length;
    const blockAlign = numChannels * (bitDepth / 8);
    const byteRate = sampleRate * blockAlign;
    const dataSize = samples * blockAlign;
    const arrayBuffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(arrayBuffer);

    const writeString = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, format, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitDepth, true);
    writeString(36, 'data');
    view.setUint32(40, dataSize, true);

    const channels = [];
    for (let c = 0; c < numChannels; c++) channels.push(buffer.getChannelData(c));

    let offset = 44;
    for (let i = 0; i < samples; i++) {
      for (let c = 0; c < numChannels; c++) {
        let sample = Math.max(-1, Math.min(1, channels[c][i]));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([arrayBuffer], { type: 'audio/wav' });
  }
}

export const audioEngine = new AudioEngine();
