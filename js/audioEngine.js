import { store } from "./state.js";

class AudioEngine {
  constructor() {
    this.layerNodes = new Map();
    this.masterGain = null;
    this.rafId = null;
    this.lastStepBeat = -1;
    this.startWallTime = 0;
    this.startBeatOffset = 0;
  }

  async init() {
    if (Tone.context.state !== "running") {
      await Tone.start();
    }
    if (!this.masterGain) {
      this.masterGain = new Tone.Gain(store.ui.masterVolume).toDestination();
    }
  }

  createInstrumentSynth(instrumentName, destination) {
    // "No Effect" default uses "Piano", modeled to sound warm & rich like a Grand Piano
    const isPerc = ["Drum Kit", "Kick", "Snare", "Hi-Hat", "Cymbals", "Toms", "Drum Machine", "Conga", "Bongo", "Tambourine", "Drum Sampler"].includes(instrumentName);

    if (isPerc) {
      const drum = new Tone.MembraneSynth({
        pitchDecay: 0.04,
        octaves: 4,
        envelope: { attack: 0.002, decay: 0.25, sustain: 0.01, release: 0.3 }
      }).connect(destination);
      return drum;
    }

    let oscillatorType = "triangle";
    let envelope = { attack: 0.012, decay: 0.45, sustain: 0.35, release: 0.9 };

    if (instrumentName === "Piano" || instrumentName === "Acoustic Guitar" || instrumentName === "Harp") {
      // Grand piano-inspired rich harmonic triangle + fast hammer attack + natural decay
      oscillatorType = "fmsine";
      envelope = { attack: 0.008, decay: 0.8, sustain: 0.25, release: 1.1 };
    } else if (instrumentName === "Electric Piano" || instrumentName === "Pluck Synth") {
      oscillatorType = "sine";
      envelope = { attack: 0.01, decay: 0.5, sustain: 0.2, release: 0.6 };
    } else if (instrumentName.includes("Synth") || instrumentName === "Arpeggiator") {
      oscillatorType = "sawtooth";
      envelope = { attack: 0.03, decay: 0.3, sustain: 0.6, release: 0.4 };
    } else if (instrumentName === "Organ" || instrumentName.includes("Pad")) {
      oscillatorType = "sine";
      envelope = { attack: 0.15, decay: 0.2, sustain: 0.85, release: 0.8 };
    } else if (["Violin", "Cello", "Flute", "Saxophone", "Trumpet", "Trombone", "Clarinet", "Oboe"].includes(instrumentName)) {
      oscillatorType = "triangle";
      envelope = { attack: 0.08, decay: 0.2, sustain: 0.75, release: 0.45 };
    }

    const poly = new Tone.PolySynth(Tone.Synth, {
      maxPolyphony: 16,
      oscillator: { type: oscillatorType },
      envelope
    }).connect(destination);

    return poly;
  }

  createEffectNode(effectName, params = {}, destination) {
    if (!effectName || effectName === "No Effect" || params.bypass) {
      const pass = new Tone.Gain(1).connect(destination);
      return pass;
    }

    let node;
    switch (effectName) {
      case "EQ":
        node = new Tone.EQ3({ low: params.low ?? 0, mid: params.mid ?? 0, high: params.high ?? 0 });
        break;
      case "Compressor":
        node = new Tone.Compressor({
          threshold: params.threshold ?? -24,
          ratio: params.ratio ?? 4,
          attack: params.attack ?? 0.01,
          release: params.release ?? 0.25
        });
        break;
      case "Reverb":
        node = new Tone.Reverb({ decay: params.decay ?? 2.2, wet: params.wet ?? 0.35 });
        break;
      case "Delay":
        node = new Tone.FeedbackDelay({
          delayTime: params.delayTime ?? 0.25,
          feedback: params.feedback ?? 0.35,
          wet: params.wet ?? 0.3
        });
        break;
      case "Saturation":
      case "Distortion":
        node = new Tone.Distortion({ distortion: params.distortion ?? params.drive ?? 0.4, wet: params.wet ?? 0.5 });
        break;
      case "Limiter":
        node = new Tone.Limiter(params.threshold ?? -3);
        break;
      case "Gate":
        node = new Tone.Gate({ threshold: params.threshold ?? -40, smoothing: params.smoothing ?? 0.1 });
        break;
      case "Chorus":
        node = new Tone.Chorus({
          frequency: params.frequency ?? 2.5,
          delayTime: params.delayTime ?? 3.5,
          depth: params.depth ?? 0.7,
          wet: params.wet ?? 0.4
        }).start();
        break;
      case "Flanger":
      case "Phaser":
        node = new Tone.Phaser({
          frequency: params.frequency ?? 1.2,
          octaves: params.octaves ?? 3,
          baseFrequency: params.baseFrequency ?? 350,
          wet: params.wet ?? 0.5
        });
        break;
      case "Tremolo":
        node = new Tone.Tremolo({ frequency: params.frequency ?? 5, depth: params.depth ?? 0.7, wet: params.wet ?? 0.6 }).start();
        break;
      case "Vibrato":
        node = new Tone.Vibrato({ frequency: params.frequency ?? 5, depth: params.depth ?? 0.2, wet: params.wet ?? 0.6 });
        break;
      case "Stereo Imager":
        node = new Tone.StereoWidener(params.width ?? 0.75);
        break;
      case "De-esser":
      case "Filter":
        node = new Tone.Filter({ frequency: params.frequency ?? 1200, type: "lowpass", Q: params.Q ?? 2 });
        break;
      case "Pitch Shifter":
        node = new Tone.PitchShift({ pitch: params.pitch ?? 0, wet: params.wet ?? 1 });
        break;
      case "Transient Shaper":
        node = new Tone.Compressor({ threshold: -18, ratio: 3, attack: 0.003, release: 0.12 });
        break;
      case "Bitcrusher":
        node = new Tone.BitCrusher({ bits: params.bits ?? 6 });
        break;
      default:
        node = new Tone.Gain(1);
    }

    node.connect(destination);
    return node;
  }

  rebuildLayerChain(layer) {
    if (!this.masterGain) return;
    if (this.layerNodes.has(layer.id)) {
      const old = this.layerNodes.get(layer.id);
      try {
        old.synth.dispose();
        old.fx.dispose();
        old.gain.dispose();
      } catch (_) {}
    }

    const gain = new Tone.Gain(layer.muted ? 0 : layer.volume).connect(this.masterGain);
    const fx = this.createEffectNode(layer.effect, layer.effectParams, gain);
    const synth = this.createInstrumentSynth(layer.instrument, fx);

    this.layerNodes.set(layer.id, { synth, fx, gain, signature: `${layer.instrument}|${layer.effect}|${JSON.stringify(layer.effectParams)}` });
  }

  ensureAllLayers() {
    if (!this.masterGain) return;
    this.masterGain.gain.value = store.ui.masterVolume;

    store.layers.forEach(layer => {
      const sig = `${layer.instrument}|${layer.effect}|${JSON.stringify(layer.effectParams)}`;
      const existing = this.layerNodes.get(layer.id);
      if (!existing || existing.signature !== sig) {
        this.rebuildLayerChain(layer);
      } else {
        existing.gain.gain.value = layer.muted ? 0 : layer.volume;
      }
    });
  }

  computeBarFadeGain(beat) {
    const bpb = store.project.beatsPerBar || 4;
    const barNum = Math.floor(beat / bpb) + 1;
    const barFade = store.barFades[barNum];
    if (!barFade) return 1;

    const beatInBar = beat % bpb;
    const norm = beatInBar / bpb; // 0..1 within bar
    let mult = 1;

    if (barFade.fadeIn > 0 && norm < barFade.fadeIn) {
      mult *= norm / barFade.fadeIn;
    }
    if (barFade.fadeOut > 0 && norm > (1 - barFade.fadeOut)) {
      mult *= (1 - norm) / barFade.fadeOut;
    }
    return Math.max(0.05, Math.min(1, mult));
  }

  async previewNote(midi, layerId = store.ui.activeLayerId, durationBeats = 0.5) {
    await this.init();
    this.ensureAllLayers();
    const layer = store.layers.find(l => l.id === layerId) || store.layers[0];
    if (!layer || layer.muted) return;
    const chain = this.layerNodes.get(layer.id);
    if (!chain) return;

    const freq = Tone.Frequency(midi, "midi").toFrequency();
    const sec = (durationBeats * 60) / store.project.bpm;
    chain.synth.triggerAttackRelease(freq, Math.max(0.08, sec), Tone.now(), 0.8);
  }

  async play() {
    await this.init();
    this.ensureAllLayers();

    store.ui.isPlaying = true;
    const startFrom = store.ui.isolation ? store.ui.pointA : store.ui.playheadBeat;
    store.ui.currentPlayBeat = startFrom;
    this.startBeatOffset = startFrom;
    this.startWallTime = performance.now();
    this.lastStepBeat = startFrom - 0.0001;

    store.emit("transport");
    this.tick();
  }

  stop() {
    store.ui.isPlaying = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;

    // Release active notes
    this.layerNodes.forEach(chain => {
      if (chain.synth && typeof chain.synth.releaseAll === "function") {
        chain.synth.releaseAll();
      }
    });

    // Requirement: return to where timeline ruler was or Point A if isolation is on
    store.ui.currentPlayBeat = store.ui.isolation ? store.ui.pointA : store.ui.playheadBeat;
    store.emit("transport");
  }

  returnToStartWithoutStopping() {
    const targetBeat = store.ui.isolation ? store.ui.pointA : 0;
    store.ui.playheadBeat = targetBeat;
    store.ui.currentPlayBeat = targetBeat;
    if (store.ui.isPlaying) {
      this.startBeatOffset = targetBeat;
      this.startWallTime = performance.now();
      this.lastStepBeat = targetBeat - 0.0001;
    }
    store.emit("transport");
  }

  tick = () => {
    if (!store.ui.isPlaying) return;

    const bpm = store.project.bpm || 120;
    const elapsedSec = (performance.now() - this.startWallTime) / 1000;
    let currentBeat = this.startBeatOffset + (elapsedSec * bpm) / 60;

    const totalBeats = store.project.bars * store.project.beatsPerBar;
    const endBoundary = store.ui.isolation ? store.ui.pointB : totalBeats;
    const loopStart = store.ui.isolation ? store.ui.pointA : 0;

    if (currentBeat >= endBoundary) {
      if (store.ui.loop) {
        currentBeat = loopStart;
        this.startBeatOffset = loopStart;
        this.startWallTime = performance.now();
        this.lastStepBeat = loopStart - 0.0001;
      } else {
        this.stop();
        return;
      }
    }

    // Trigger notes falling inside (lastStepBeat, currentBeat]
    store.project.notes.forEach(note => {
      if (note.startBeat > this.lastStepBeat && note.startBeat <= currentBeat) {
        const layer = store.layers.find(l => l.id === note.layerId);
        if (layer && !layer.muted) {
          const chain = this.layerNodes.get(layer.id);
          if (chain) {
            const fadeMult = this.computeBarFadeGain(note.startBeat);
            const vel = Math.min(1, note.velocity * fadeMult);
            const freq = Tone.Frequency(note.midi, "midi").toFrequency();
            const durSec = (note.duration * 60) / bpm;
            chain.synth.triggerAttackRelease(freq, Math.max(0.05, durSec), Tone.now(), vel);
          }
        }
      }
    });

    this.lastStepBeat = currentBeat;
    store.ui.currentPlayBeat = currentBeat;
    store.emit("playhead");

    this.rafId = requestAnimationFrame(this.tick);
  };
}

export const audioEngine = new AudioEngine();