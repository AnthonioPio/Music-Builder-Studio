export const EFFECT_TYPES = [
  { id: 'none', name: 'No Effect (Grand Piano)' },
  { id: 'reverb', name: 'Reverb' },
  { id: 'delay', name: 'Delay' },
  { id: 'acoustic', name: 'Acoustic' },
  { id: 'saxophone', name: 'Saxophone' },
  { id: 'guitar', name: 'Guitar' },
  { id: 'strings', name: 'Strings' },
  { id: 'violin', name: 'Violin' },
  { id: 'cello', name: 'Cielo' },
  { id: 'flute', name: 'Flute' },
  { id: 'trumpet', name: 'Trumpet' },
  { id: 'harp', name: 'Harp' },
  { id: 'accordion', name: 'Accordion' },
  { id: 'organ', name: 'Organ' }
];

export const DEFAULT_EFFECT_PARAMS = {
  reverbWet: 0.35,
  reverbDecay: 2.2,
  delayWet: 0.25,
  delayTime: 0.25,
  delayFeedback: 0.3,
  brightness: 0.6,
  attack: 0.02,
  release: 0.5,
  chorusEnabled: false
};

export function uid(prefix) {
  return `${prefix}_${Math.random().toString(36).substring(2, 9)}`;
}

class Store {
  constructor() {
    this.listeners = new Set();
    this.project = this.createDefaultProject();
    this.ui = {
      activeView: 'timeline',
      tool: 'draw', // draw | move | erase | select | pan
      selectMode: 'replace', // replace | add | subtract
      selectedNoteIds: new Set(),
      clipboardNotes: [],
      activeLayerId: 'layer_main',
      isPlaying: false,
      isLooping: false,
      isolationEnabled: false,
      pointABeat: 0,
      pointBBeat: 16,
      rulerBeat: 0,
      playStartBeat: 0,
      beatWidth: 44,
      noteHeight: 18,
      hoverBeat: -1,
      hoverMidi: -1,
      masterVolume: 0.85,
      selectedEffectPreset: 'none'
    };
  }

  createDefaultProject() {
    return {
      id: uid('proj'),
      name: 'Untitled Song',
      bars: 32,
      bpm: 120,
      beatsPerBar: 4,
      layers: [
        {
          id: 'layer_main',
          name: 'Main Piano',
          effect: 'none',
          volume: 0.85,
          muted: false,
          hidden: false,
          color: '#3742fa'
        }
      ],
      sections: [
        {
          id: uid('sec'),
          name: 'Intro',
          startBar: 1,
          endBar: 8
        }
      ],
      barFades: {}, // { [barIndex1Based]: { fadeIn: boolean, fadeOut: boolean } }
      effectSettings: { ...DEFAULT_EFFECT_PARAMS },
      notes: [
        { id: uid('n'), midi: 60, startBeat: 0, duration: 1, velocity: 0.85, layerId: 'layer_main' },
        { id: uid('n'), midi: 64, startBeat: 1, duration: 1, velocity: 0.85, layerId: 'layer_main' },
        { id: uid('n'), midi: 67, startBeat: 2, duration: 1, velocity: 0.85, layerId: 'layer_main' },
        { id: uid('n'), midi: 72, startBeat: 3, duration: 1, velocity: 0.85, layerId: 'layer_main' }
      ]
    };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(reason = 'update') {
    this.listeners.forEach(fn => fn(this.project, this.ui, reason));
  }

  exportToStrictJSON() {
    const p = this.project;
    return {
      id: p.id,
      name: p.name,
      bars: Number(p.bars),
      bpm: Number(p.bpm),
      beatsPerBar: Number(p.beatsPerBar),
      notes: p.notes.map(n => ({
        id: n.id,
        midi: n.midi,
        startBeat: n.startBeat,
        duration: n.duration,
        velocity: n.velocity,
        layerId: n.layerId || 'layer_main'
      })),
      // Extra metadata preserved safely
      layers: p.layers,
      sections: p.sections,
      barFades: p.barFades,
      effectSettings: p.effectSettings
    };
  }

  importFromJSON(data) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.notes)) {
      throw new Error('Invalid JSON structure: missing notes array.');
    }
    const base = this.createDefaultProject();
    const layerIds = new Set();
    data.notes.forEach(n => {
      if (n.layerId) layerIds.add(n.layerId);
    });

    let layers = Array.isArray(data.layers) && data.layers.length > 0
      ? data.layers
      : Array.from(layerIds.size ? layerIds : ['layer_main']).map((lid, idx) => ({
          id: lid,
          name: lid === 'layer_main' ? 'Main Layer' : `Layer ${idx + 1}`,
          effect: 'none',
          volume: 0.85,
          muted: false,
          hidden: false,
          color: ['#3742fa', '#2ed573', '#ffa502', '#ff4757', '#1e90ff'][idx % 5]
        }));

    this.project = {
      id: data.id || uid('proj'),
      name: data.name || 'Imported Song',
      bars: Number(data.bars) || 32,
      bpm: Number(data.bpm) || 120,
      beatsPerBar: Number(data.beatsPerBar) || 4,
      layers,
      sections: Array.isArray(data.sections) ? data.sections : base.sections,
      barFades: data.barFades || {},
      effectSettings: { ...DEFAULT_EFFECT_PARAMS, ...(data.effectSettings || {}) },
      notes: data.notes.map(n => ({
        id: n.id || uid('n'),
        midi: Number(n.midi),
        startBeat: Number(n.startBeat),
        duration: Math.max(0.25, Number(n.duration)),
        velocity: n.velocity !== undefined ? Number(n.velocity) : 0.85,
        layerId: n.layerId || layers[0].id
      }))
    };

    this.ui.activeLayerId = this.project.layers[0].id;
    this.ui.selectedNoteIds.clear();
    this.ui.rulerBeat = 0;
    this.notify('project-loaded');
  }
}

export const store = new Store();
