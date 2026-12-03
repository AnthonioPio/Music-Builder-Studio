export const INSTRUMENT_CATEGORIES = {
  "Keyboard": ["Piano", "Electric Piano", "Synthesizer", "Organ"],
  "Strings": ["Acoustic Guitar", "Electric Guitar", "Bass Guitar", "Violin", "Cello", "Harp"],
  "Drums & Percussion": ["Drum Kit", "Kick", "Snare", "Hi-Hat", "Cymbals", "Toms", "Drum Machine", "Conga", "Bongo", "Tambourine"],
  "Wind & Brass": ["Flute", "Saxophone", "Trumpet", "Trombone", "Clarinet", "Oboe"],
  "Electronic Instruments": ["Synth Lead", "Synth Pad", "Synth Bass", "Pluck Synth", "Arpeggiator", "Sampler", "Drum Sampler"]
};

export const EFFECTS_LIST = [
  "No Effect", "EQ", "Compressor", "Reverb", "Delay", "Saturation",
  "Distortion", "Limiter", "Gate", "Chorus", "Flanger", "Phaser",
  "Tremolo", "Vibrato", "Stereo Imager", "De-esser", "Filter",
  "Pitch Shifter", "Transient Shaper", "Bitcrusher"
];

export const DEFAULT_EFFECT_PARAMS = {
  "No Effect": {},
  "EQ": { low: 0, mid: 0, high: 0, bypass: false },
  "Compressor": { threshold: -24, ratio: 4, attack: 0.01, release: 0.25, bypass: false },
  "Reverb": { decay: 2.2, wet: 0.35, bypass: false },
  "Delay": { delayTime: 0.25, feedback: 0.35, wet: 0.3, bypass: false },
  "Saturation": { drive: 0.4, wet: 0.5, bypass: false },
  "Distortion": { distortion: 0.5, wet: 0.5, bypass: false },
  "Limiter": { threshold: -3, bypass: false },
  "Gate": { threshold: -40, smoothing: 0.1, bypass: false },
  "Chorus": { frequency: 2.5, delayTime: 3.5, depth: 0.7, wet: 0.4, bypass: false },
  "Flanger": { frequency: 0.5, depth: 0.8, feedback: 0.5, wet: 0.5, bypass: false },
  "Phaser": { frequency: 1.2, octaves: 3, baseFrequency: 350, wet: 0.5, bypass: false },
  "Tremolo": { frequency: 5, depth: 0.7, wet: 0.6, bypass: false },
  "Vibrato": { frequency: 5, depth: 0.2, wet: 0.6, bypass: false },
  "Stereo Imager": { width: 0.75, bypass: false },
  "De-esser": { frequency: 6500, threshold: -25, bypass: false },
  "Filter": { frequency: 1200, Q: 2, type: 0, bypass: false },
  "Pitch Shifter": { pitch: 0, wet: 1, bypass: false },
  "Transient Shaper": { attack: 0.5, sustain: 0.5, bypass: false },
  "Bitcrusher": { bits: 6, wet: 0.5, bypass: false }
};

export function uid(prefix = "id") {
  return `${prefix}_${Math.random().toString(36).substring(2, 9)}`;
}

class Store {
  constructor() {
    this.listeners = new Set();
    this.project = {
      id: "proj_1cz8v9l",
      name: "Untitled Song",
      bars: 32.5,
      bpm: 150,
      beatsPerBar: 4,
      notes: [
        { id: "n_vt2fd86", midi: 67, startBeat: 2, duration: 1, velocity: 0.85, layerId: "layer_main" },
        { id: "n_v8c9bq9", midi: 69, startBeat: 3, duration: 1, velocity: 0.85, layerId: "layer_main" }
      ]
    };

    // Extended DAW Metadata (also preserved/restored cleanly alongside core JSON)
    this.layers = [
      {
        id: "layer_main",
        name: "Main Layer",
        instrument: "Piano",
        effect: "No Effect",
        effectParams: {},
        volume: 0.85,
        muted: false,
        hidden: false,
        color: "#3b82f6"
      }
    ];

    this.sections = [
      { id: "sec_intro", name: "Intro", barFrom: 1, barTo: 8 }
    ];

    // Bar-level fade effects: { [barNumber]: { fadeIn: 0..1, fadeOut: 0..1 } }
    this.barFades = {};

    // UI & Transport state
    this.ui = {
      activeView: "timeline",
      tool: "draw", // draw | move | erase | select | pan
      activeLayerId: "layer_main",
      selectedNoteIds: new Set(),
      clipboard: [],
      isPlaying: false,
      loop: false,
      isolation: false,
      pointA: 0, // in beats
      pointB: 16, // in beats
      playheadBeat: 0, // ruler start position
      currentPlayBeat: 0, // live playback cursor
      masterVolume: 0.9,
      pxPerBeat: 48,
      rowHeight: 18,
      hoverMidi: 60,
      hoverBeat: 0,
      inspectorTab: "note"
    };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(event = "update") {
    this.listeners.forEach(fn => fn(event, this));
  }

  getActiveLayer() {
    return this.layers.find(l => l.id === this.ui.activeLayerId) || this.layers[0];
  }

  exportJSONString() {
    // Outputs exact requested schema + optional DAW metadata if present
    const payload = {
      id: this.project.id,
      name: this.project.name,
      bars: Number(this.project.bars),
      bpm: Number(this.project.bpm),
      beatsPerBar: Number(this.project.beatsPerBar),
      notes: this.project.notes.map(n => ({
        id: n.id,
        midi: Number(n.midi),
        startBeat: Number(n.startBeat),
        duration: Number(n.duration),
        velocity: Number(n.velocity),
        layerId: n.layerId || "layer_main"
      }))
    };
    return JSON.stringify(payload, null, 2);
  }

  importJSONObject(data) {
    if (!data || typeof data !== "object") throw new Error("Invalid JSON object");
    this.project.id = data.id || uid("proj");
    this.project.name = data.name || "Untitled Song";
    this.project.bars = Number(data.bars) || 32;
    this.project.bpm = Number(data.bpm) || 120;
    this.project.beatsPerBar = Number(data.beatsPerBar) || 4;
    this.project.notes = Array.isArray(data.notes)
      ? data.notes.map(n => ({
          id: n.id || uid("n"),
          midi: Number(n.midi) || 60,
          startBeat: Number(n.startBeat) || 0,
          duration: Math.max(0.125, Number(n.duration) || 1),
          velocity: Math.min(1, Math.max(0, Number(n.velocity) ?? 0.85)),
          layerId: n.layerId || "layer_main"
        }))
      : [];

    // Ensure every layerId referenced by notes exists
    const existingIds = new Set(this.layers.map(l => l.id));
    this.project.notes.forEach(n => {
      if (!existingIds.has(n.layerId)) {
        existingIds.add(n.layerId);
        this.layers.push({
          id: n.layerId,
          name: n.layerId,
          instrument: "Piano",
          effect: "No Effect",
          effectParams: {},
          volume: 0.85,
          muted: false,
          hidden: false,
          color: "#10b981"
        });
      }
    });

    this.ui.selectedNoteIds.clear();
    this.emit("projectLoaded");
  }

  saveProjectToStorage() {
    const saved = JSON.parse(localStorage.getItem("web_daw_projects") || "{}");
    saved[this.project.id] = {
      project: JSON.parse(this.exportJSONString()),
      layers: this.layers,
      sections: this.sections,
      barFades: this.barFades,
      updatedAt: new Date().toISOString()
    };
    localStorage.setItem("web_daw_projects", JSON.stringify(saved));
  }
}

export const store = new Store();