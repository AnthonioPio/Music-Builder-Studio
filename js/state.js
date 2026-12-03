const STORAGE_KEY = 'mbs_projects_v2';
const ACTIVE_KEY = 'mbs_active_id_v2';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// 7 octaves: C1 (MIDI 24) to B7 (MIDI 107) => 84 notes
export const MIN_MIDI = 24;
export const MAX_MIDI = 107;
export const TOTAL_NOTES = MAX_MIDI - MIN_MIDI + 1;

export function midiToName(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[midi % 12]}${octave}`;
}

export function isBlackKey(midi) {
  return [1, 3, 6, 8, 10].includes(midi % 12);
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function defaultEffectsConfig() {
  return {
    none: {
      label: 'No Effect (Grand Piano)',
      enabled: true,
      brightness: 0.65,
      release: 0.85,
      volume: -4
    },
    reverb: {
      label: 'Reverb',
      enabled: true,
      wet: 0.45,
      decay: 2.6,
      preDelay: 0.02
    },
    delay: {
      label: 'Delay',
      enabled: true,
      wet: 0.35,
      delayTime: 0.25,
      feedback: 0.35
    },
    acoustic: {
      label: 'Acoustic',
      enabled: true,
      resonance: 0.6,
      damping: 0.4,
      wet: 0.5
    },
    saxophone: {
      label: 'Saxophone',
      enabled: true,
      vibrato: 0.35,
      breath: 0.45,
      warmth: 0.7
    }
  };
}

function createDefaultProject(name = 'Untitled Song') {
  const defaultLayerId = 'layer_main';
  return {
    id: uid('proj'),
    name,
    bars: 8,
    bpm: 120,
    beatsPerBar: 4,
    notes: [
      { id: uid('n'), midi: 60, startBeat: 0, duration: 1, velocity: 0.85, layerId: defaultLayerId },
      { id: uid('n'), midi: 64, startBeat: 1, duration: 1, velocity: 0.85, layerId: defaultLayerId },
      { id: uid('n'), midi: 67, startBeat: 2, duration: 1, velocity: 0.85, layerId: defaultLayerId },
      { id: uid('n'), midi: 72, startBeat: 3, duration: 1, velocity: 0.9, layerId: defaultLayerId }
    ],
    layers: [
      { id: defaultLayerId, name: 'Grand Piano', effect: 'none', color: '#6366f1' },
      { id: 'layer_lead', name: 'Sax Lead', effect: 'saxophone', color: '#10b981' }
    ],
    sections: [
      { id: uid('sec'), name: 'Intro', barFrom: 1, barTo: 4, color: '#3b82f6' },
      { id: uid('sec'), name: 'Verse', barFrom: 5, barTo: 8, color: '#8b5cf6' }
    ],
    effects: defaultEffectsConfig()
  };
}

class Store {
  constructor() {
    this.listeners = new Set();
    const saved = this._loadAllProjects();
    let active = saved.find(p => p.id === localStorage.getItem(ACTIVE_KEY)) || saved[0];
    if (!active) {
      active = createDefaultProject();
      this._saveProjectList([active]);
    }

    this.state = {
      project: active,
      activeView: 'timeline',
      tool: 'select', // draw | move | erase | select | pan
      zoomX: 48, // pixels per beat
      rowHeight: 20,
      selectedNoteIds: new Set(),
      clipboard: [],
      hoveredMidi: null,
      hoveredBeat: null,
      // Playback & Isolation state
      isPlaying: false,
      loop: false,
      playheadBeat: 0,
      playStartBeat: 0,
      isolation: {
        enabled: false,
        pointABeat: 0,
        pointBBeat: 16
      }
    };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(reason = 'update') {
    this._persistCurrent();
    for (const fn of this.listeners) fn(this.state, reason);
  }

  get project() {
    return this.state.project;
  }

  setTool(tool) {
    this.state.tool = tool;
    this.emit('tool');
  }

  setZoomX(px) {
    this.state.zoomX = Math.max(20, Math.min(180, Math.round(px)));
    this.emit('zoom');
  }

  setSongSettings({ bars, bpm, beatsPerBar }) {
    const p = this.project;
    if (bars !== undefined) p.bars = Math.max(1, Math.min(128, Number(bars) || 1));
    if (bpm !== undefined) p.bpm = Math.max(30, Math.min(300, Number(bpm) || 120));
    if (beatsPerBar !== undefined) p.beatsPerBar = Math.max(1, Math.min(16, Number(beatsPerBar) || 4));
    const maxBeat = p.bars * p.beatsPerBar;
    this.state.isolation.pointBBeat = Math.min(maxBeat, Math.max(1, this.state.isolation.pointBBeat));
    this.emit('settings');
  }

  addNote(note) {
    const layerId = note.layerId || this.project.layers[0]?.id || 'layer_main';
    const created = {
      id: uid('n'),
      midi: Math.max(MIN_MIDI, Math.min(MAX_MIDI, note.midi)),
      startBeat: Math.max(0, note.startBeat),
      duration: Math.max(0.25, note.duration || 1),
      velocity: note.velocity ?? 0.85,
      layerId
    };
    this.project.notes.push(created);
    this.emit('notes');
    return created;
  }

  updateNotes(updater) {
    for (const n of this.project.notes) {
      if (this.state.selectedNoteIds.has(n.id)) updater(n);
    }
    this.emit('notes');
  }

  removeNotesByIds(ids) {
    const idSet = new Set(ids);
    this.project.notes = this.project.notes.filter(n => !idSet.has(n.id));
    for (const id of idSet) this.state.selectedNoteIds.delete(id);
    this.emit('notes');
  }

  clearAllNotes() {
    this.project.notes = [];
    this.state.selectedNoteIds.clear();
    this.emit('notes');
  }

  copySelected() {
    const selected = this.project.notes.filter(n => this.state.selectedNoteIds.has(n.id));
    if (!selected.length) return;
    const minBeat = Math.min(...selected.map(n => n.startBeat));
    this.state.clipboard = selected.map(n => ({ ...n, offsetBeat: n.startBeat - minBeat }));
  }

  pasteClipboard() {
    if (!this.state.clipboard.length) return;
    const baseBeat = Math.round(this.state.playheadBeat * 4) / 4;
    this.state.selectedNoteIds.clear();
    for (const item of this.state.clipboard) {
      const created = this.addNote({
        midi: item.midi,
        startBeat: baseBeat + item.offsetBeat,
        duration: item.duration,
        velocity: item.velocity,
        layerId: item.layerId
      });
      this.state.selectedNoteIds.add(created.id);
    }
    this.emit('notes');
  }

  // Layers
  addLayer(name = 'New Layer', effect = 'none') {
    const palette = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4'];
    const layer = {
      id: uid('layer'),
      name,
      effect,
      color: palette[this.project.layers.length % palette.length]
    };
    this.project.layers.push(layer);
    this.emit('layers');
    return layer;
  }

  updateLayer(id, patch) {
    const layer = this.project.layers.find(l => l.id === id);
    if (layer) Object.assign(layer, patch);
    this.emit('layers');
  }

  deleteLayer(id) {
    if (this.project.layers.length <= 1) return;
    this.project.layers = this.project.layers.filter(l => l.id !== id);
    const fallback = this.project.layers[0].id;
    for (const n of this.project.notes) {
      if (n.layerId === id) n.layerId = fallback;
    }
    this.emit('layers');
  }

  // Sections (by bar)
  addSection(name = 'Section', barFrom = 1, barTo = 4) {
    const palette = ['#3b82f6', '#8b5cf6', '#14b8a6', '#f97316', '#e11d48'];
    this.project.sections.push({
      id: uid('sec'),
      name,
      barFrom: Math.max(1, barFrom),
      barTo: Math.max(barFrom, barTo),
      color: palette[this.project.sections.length % palette.length]
    });
    this.emit('sections');
  }

  updateSection(id, patch) {
    const sec = this.project.sections.find(s => s.id === id);
    if (sec) Object.assign(sec, patch);
    this.emit('sections');
  }

  deleteSection(id) {
    this.project.sections = this.project.sections.filter(s => s.id !== id);
    this.emit('sections');
  }

  // Project Manager
  _loadAllProjects() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    } catch {
      return [];
    }
  }

  _saveProjectList(list) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }

  _persistCurrent() {
    const list = this._loadAllProjects();
    const idx = list.findIndex(p => p.id === this.project.id);
    if (idx >= 0) list[idx] = this.project;
    else list.push(this.project);
    this._saveProjectList(list);
    localStorage.setItem(ACTIVE_KEY, this.project.id);
  }

  listProjects() {
    return this._loadAllProjects();
  }

  createNewProject(name) {
    const proj = createDefaultProject(name || `Project ${this.listProjects().length + 1}`);
    this.state.project = proj;
    this.state.selectedNoteIds.clear();
    this.emit('project');
  }

  loadProjectById(id) {
    const found = this._loadAllProjects().find(p => p.id === id);
    if (!found) return;
    found.effects = { ...defaultEffectsConfig(), ...(found.effects || {}) };
    this.state.project = found;
    this.state.selectedNoteIds.clear();
    this.emit('project');
  }

  importProjectJSON(data) {
    if (!data || !Array.isArray(data.notes)) throw new Error('Invalid project JSON');
    const imported = {
      ...createDefaultProject(data.name || 'Imported Project'),
      ...data,
      id: uid('proj'),
      effects: { ...defaultEffectsConfig(), ...(data.effects || {}) }
    };
    this.state.project = imported;
    this.state.selectedNoteIds.clear();
    this.emit('project');
  }
}

export const store = new Store();
