export const state = {
    isPlaying: false,
    isLooping: false,
    isolationOn: false,
    playStartTick: 0,
    currentTick: 0,
    pointATick: 0,
    pointBTick: 1920, // 4 bars * 480 ticks/bar
    bars: 8,
    bpm: 120,
    beatsPerBar: 4,
    ticksPerBeat: 120,
    activeTool: 'draw', // draw, move, erase, select, pan, zoomin, zoomout, copy, paste
    selectedNoteIds: new Set(),
    copiedNotes: [],
    hoveredNoteId: null,
    dragState: null,
    selectBox: null,
    panX: 0,
    panY: 0,
    zoomX: 1.0, // horizontal zoom
    zoomY: 24,  // row height in pixels
    
    // Notes structure: { id, pitch, startTick, durationTicks, layerId, sectionId, velocity }
    notes: [
        { id: 'note-1', pitch: 'C4', startTick: 0, durationTicks: 480, layerId: 'layer-1', sectionId: 'sec-1', velocity: 0.8 },
        { id: 'note-2', pitch: 'E4', startTick: 480, durationTicks: 480, layerId: 'layer-1', sectionId: 'sec-1', velocity: 0.8 },
        { id: 'note-3', pitch: 'G4', startTick: 960, durationTicks: 480, layerId: 'layer-1', sectionId: 'sec-1', velocity: 0.8 },
        { id: 'note-4', pitch: 'B4', startTick: 1440, durationTicks: 480, layerId: 'layer-1', sectionId: 'sec-1', velocity: 0.8 }
    ],

    layers: [
        { id: 'layer-1', name: 'Main Melody', effectPreset: 'none' },
        { id: 'layer-2', name: 'Harmony', effectPreset: 'reverb' }
    ],

    sections: [
        { id: 'sec-1', name: 'Verse 1', fromBar: 1, toBar: 4 },
        { id: 'sec-2', name: 'Chorus', fromBar: 5, toBar: 8 }
    ],

    effectConfig: {
        preset: 'none', // none, reverb, delay, acoustic, saxophone
        reverbRoomSize: 0.5,
        reverbDampening: 3000,
        delayTime: '8n',
        delayFeedback: 0.3,
        acousticBrightness: 1200,
        saxToneMod: 500
    }
};

export const pitches = [];
const octaveNames = ['B', 'A#', 'A', 'G#', 'G', 'F#', 'F', 'E', 'D#', 'D', 'C#', 'C'];
// 7 octaves from C1 to B7
for (let oct = 7; oct >= 1; oct--) {
    for (const name of ['B', 'A#', 'A', 'G#', 'G', 'F#', 'F', 'E', 'D#', 'D', 'C#', 'C']) {
        // Correct order check
    }
}

// Re-generating strict 7 octaves from C7 down to C1 or C1 to C7 (standard piano rolls go high to low or low to high)
// Let's do C1 up to B7 (7 octaves: C1, C#1 ... B7)
const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
for (let oct = 7; oct >= 1; oct--) {
    for (let i = noteNames.length - 1; i >= 0; i--) {
        pitches.push(`${noteNames[i]}${oct}`);
    }
}
