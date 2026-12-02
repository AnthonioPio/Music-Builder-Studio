export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const OCTAVES = [1, 2, 3, 4, 5, 6, 7]; // 7 full octaves (C1 to B7 = 84 keys)

export function buildPitchList() {
  const pitches = [];
  for (let oct = 7; oct >= 1; oct--) {
    for (let i = 11; i >= 0; i--) {
      const name = `${NOTE_NAMES[i]}${oct}`;
      const midi = (oct + 1) * 12 + i;
      pitches.push({ name, midi, isSharp: NOTE_NAMES[i].includes('#') });
    }
  }
  return pitches;
}

export const PITCH_LIST = buildPitchList();

export const state = {
  projectName: 'Untitled Track',
  bpm: 120,
  bars: 8,
  beatsPerBar: 4,
  subdivisions: 4, // 16th note grid
  isPlaying: false,
  isLooping: true,
  playheadBeat: 0,
  isolateAB: false,
  loopStartBar: 1,
  loopEndBar: 4,

  activeView: 'timeline',
  activeTool: 'draw',
  activeLayerId: 'layer-1',

  // Viewport & Grid Geometry
  scrollX: 0,
  scrollY: 360, // Start centered around Octave 4
  beatWidth: 80,
  rowHeight: 22,
  hoverRow: -1,
  hoverCol: -1,

  selectedNoteIds: new Set(),
  clipboard: [],

  layers: [
    {
      id: 'layer-1',
      name: 'Grand Piano',
      color: '#3b82f6',
      effectType: 'none',
      effectParams: {
        reverbDecay: 2.0,
        reverbWet: 0.35,
        delayTime: 0.25,
        delayFeedback: 0.3,
        acousticBrightness: 2200,
        acousticResonance: 0.4,
        saxVibrato: 5,
        saxAttack: 0.08,
        enabled: true
      }
    }
  ],

  sections: [
    { id: 'sec-1', name: 'Intro', startBar: 1, endBar: 4, color: 'rgba(59, 130, 246, 0.14)' }
  ],

  notes: [
    { id: 'n1', pitch: 'C4', startBeat: 0, duration: 1, velocity: 0.85, layerId: 'layer-1' },
    { id: 'n2', pitch: 'E4', startBeat: 1, duration: 1, velocity: 0.85, layerId: 'layer-1' },
    { id: 'n3', pitch: 'G4', startBeat: 2, duration: 2, velocity: 0.9, layerId: 'layer-1' }
  ]
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); }
export function notify() { listeners.forEach(fn => fn(state)); }