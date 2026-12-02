// Initialize Icons
lucide.createIcons();

/* =========================================
   1. APPLICATION STATE & PITCH DEFINITIONS
   ========================================= */
const PITCHES = [];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
for (let oct = 6; oct >= 2; oct--) {
  for (let i = 11; i >= 0; i--) {
    PITCHES.push(`${NOTE_NAMES[i]}${oct}`);
  }
}

const state = {
  bpm: 120,
  bars: 8,
  stepsPerBar: 16, // 16th note resolution
  stepWidth: 28,   // Horizontal zoom (px per 16th note)
  rowHeight: 26,   // Touch-friendly row height
  tool: 'draw',    // draw | select | move | erase | pan
  notes: [],       // { id, pitch, start, duration, velocity }
  selectedIds: new Set(),
  clipboard: [],
  activeRow: -1,   // For row highlighting
  isPlaying: false,
  loopEnabled: false,
  loopA: 0,        // Step index
  loopB: 16,       // Step index (1 bar default)
  playheadStep: 0,
  effectType: 'none',
  fxParams: {
    reverb: { decay: 2.5, wet: 0.35 },
    delay: { time: '8n', feedback: 0.3, wet: 0.3 }
  }
};

/* =========================================
   2. TONE.JS GRAND PIANO & EFFECTS ENGINE
   ========================================= */
let pianoSynth, pianoFilter, reverbNode, delayNode, masterLimiter;

function initAudioEngine() {
  if (pianoSynth) return;

  masterLimiter = new Tone.Limiter(-1).toDestination();
  pianoFilter = new Tone.Filter({ frequency: 2600, type: 'lowpass', rolloff: -12 });

  // Lightweight Grand Piano Acoustic Emulation
  pianoSynth = new Tone.PolySynth(Tone.Synth, {
    maxPolyphony: 16,
    oscillator: {
      type: 'fmsine',
      modulationType: 'triangle',
      modulationIndex: 1.4,
      harmonicity: 2
    },
    envelope: {
      attack: 0.008,
      decay: 1.4,
      sustain: 0.15,
      release: 1.2
    }
  });

  reverbNode = new Tone.Reverb({
    decay: state.fxParams.reverb.decay,
    wet: state.fxParams.reverb.wet
  });

  delayNode = new Tone.PingPongDelay({
    delayTime: state.fxParams.delay.time,
    feedback: state.fxParams.delay.feedback,
    wet: state.fxParams.delay.wet
  });

  routeEffects();
}

function routeEffects() {
  if (!pianoSynth) return;
  pianoSynth.disconnect();
  pianoFilter.disconnect();
  reverbNode.disconnect();
  delayNode.disconnect();

  pianoSynth.connect(pianoFilter);

  if (state.effectType === 'reverb') {
    pianoFilter.connect(reverbNode);
    reverbNode.connect(masterLimiter);
  } else if (state.effectType === 'delay') {
    pianoFilter.connect(delayNode);
    delayNode.connect(masterLimiter);
  } else {
    pianoFilter.connect(masterLimiter);
  }
}

function previewPitch(pitch) {
  initAudioEngine();
  if (Tone.context.state !== 'running') Tone.start();
  pianoSynth.triggerAttackRelease(pitch, '16n', undefined, 0.7);
}

/* =========================================
   3. CANVAS SETUP & RENDERING
   ========================================= */
const gridContainer = document.getElementById('grid-container');
const rulerContainer = document.getElementById('ruler-container');
const keysContainer = document.getElementById('keys-container');

const gridCanvas = document.getElementById('grid-canvas');
const rulerCanvas = document.getElementById('ruler-canvas');
const keysCanvas = document.getElementById('keys-canvas');

const gridCtx = gridCanvas.getContext('2d');
const rulerCtx = rulerCanvas.getContext('2d');
const keysCtx = keysCanvas.getContext('2d');

function resizeCanvases() {
  const totalSteps = state.bars * state.stepsPerBar;
  const totalWidth = totalSteps * state.stepWidth;
  const totalHeight = PITCHES.length * state.rowHeight;

  gridCanvas.width = totalWidth;
  gridCanvas.height = totalHeight;

  rulerCanvas.width = totalWidth;
  rulerCanvas.height = 36;

  keysCanvas.width = 64;
  keysCanvas.height = totalHeight;

  document.getElementById('playhead-line').style.height = `${totalHeight}px`;

  renderAll();
}

function renderAll() {
  renderKeys();
  renderRuler();
  renderGrid();
  updatePlayheadDOM();
  updateLoopRegionDOM();
}

function renderKeys() {
  const w = keysCanvas.width;
  const h = keysCanvas.height;
  keysCtx.clearRect(0, 0, w, h);

  PITCHES.forEach((pitch, idx) => {
    const y = idx * state.rowHeight;
    const isBlack = pitch.includes('#');
    const isHighlighted = idx === state.activeRow;

    keysCtx.fillStyle = isHighlighted ? '#3b82f6' : (isBlack ? '#1e222a' : '#e2e8f0');
    keysCtx.fillRect(0, y, w, state.rowHeight);

    keysCtx.strokeStyle = '#323846';
    keysCtx.strokeRect(0, y, w, state.rowHeight);

    keysCtx.fillStyle = isHighlighted ? '#fff' : (isBlack ? '#94a3b8' : '#1e293b');
    keysCtx.font = '600 11px sans-serif';
    keysCtx.fillText(pitch, 8, y + state.rowHeight / 2 + 4);
  });
}

function renderRuler() {
  const w = rulerCanvas.width;
  const h = rulerCanvas.height;
  const totalSteps = state.bars * state.stepsPerBar;

  rulerCtx.fillStyle = '#1b1f26';
  rulerCtx.fillRect(0, 0, w, h);

  for (let s = 0; s < totalSteps; s++) {
    const x = s * state.stepWidth;
    const isBar = s % 16 === 0;
    const isBeat = s % 4 === 0;

    if (isBar || isBeat) {
      rulerCtx.strokeStyle = isBar ? '#64748b' : '#334155';
      rulerCtx.beginPath();
      rulerCtx.moveTo(x, isBar ? 4 : 18);
      rulerCtx.lineTo(x, h);
      rulerCtx.stroke();

      if (isBar) {
        rulerCtx.fillStyle = '#f1f5f9';
        rulerCtx.font = '700 11px sans-serif';
        rulerCtx.fillText(`Bar ${s / 16 + 1}`, x + 4, 15);
      } else if (state.stepWidth >= 22) {
        rulerCtx.fillStyle = '#94a3b8';
        rulerCtx.font = '10px sans-serif';
        rulerCtx.fillText(`${(s % 16) / 4 + 1}`, x + 3, 28);
      }
    }
  }
}

function renderGrid() {
  const w = gridCanvas.width;
  const h = gridCanvas.height;
  const totalSteps = state.bars * state.stepsPerBar;

  gridCtx.clearRect(0, 0, w, h);

  // 1. Row Backgrounds & Row Highlighting
  PITCHES.forEach((pitch, idx) => {
    const y = idx * state.rowHeight;
    const isBlack = pitch.includes('#');
    if (idx === state.activeRow) {
      gridCtx.fillStyle = 'rgba(59, 130, 246, 0.18)';
    } else {
      gridCtx.fillStyle = isBlack ? '#15181e' : '#191d24';
    }
    gridCtx.fillRect(0, y, w, state.rowHeight);

    gridCtx.strokeStyle = '#242933';
    gridCtx.beginPath();
    gridCtx.moveTo(0, y);
    gridCtx.lineTo(w, y);
    gridCtx.stroke();
  });

  // 2. Vertical Beat/Bar Lines
  for (let s = 0; s <= totalSteps; s++) {
    const x = s * state.stepWidth;
    gridCtx.strokeStyle = s % 16 === 0 ? '#475569' : (s % 4 === 0 ? '#2e3543' : '#202530');
    gridCtx.beginPath();
    gridCtx.moveTo(x, 0);
    gridCtx.lineTo(x, h);
    gridCtx.stroke();
  }

  // 3. Draw Notes
  state.notes.forEach(note => {
    const rowIdx = PITCHES.indexOf(note.pitch);
    if (rowIdx === -1) return;

    const x = note.start * state.stepWidth + 1;
    const y = rowIdx * state.rowHeight + 2;
    const nw = note.duration * state.stepWidth - 2;
    const nh = state.rowHeight - 4;
    const isSelected = state.selectedIds.has(note.id);

    gridCtx.fillStyle = isSelected ? '#60a5fa' : '#3b82f6';
    gridCtx.beginPath();
    gridCtx.roundRect(x, y, Math.max(nw, 6), nh, 4);
    gridCtx.fill();

    if (isSelected) {
      gridCtx.strokeStyle = '#ffffff';
      gridCtx.lineWidth = 2;
      gridCtx.stroke();
      gridCtx.lineWidth = 1;
    }

    if (nw > 26) {
      gridCtx.fillStyle = '#fff';
      gridCtx.font = '600 10px sans-serif';
      gridCtx.fillText(note.pitch, x + 5, y + nh / 2 + 3);
    }
  });
}

/* =========================================
   4. SCROLL SYNC & PLAYHEAD / A-B LOOP
   ========================================= */
gridContainer.addEventListener('scroll', () => {
  rulerContainer.scrollLeft = gridContainer.scrollLeft;
  keysContainer.scrollTop = gridContainer.scrollTop;
});

function updatePlayheadDOM() {
  const px = state.playheadStep * state.stepWidth;
  document.getElementById('playhead-head').style.transform = `translateX(${px - gridContainer.scrollLeft}px)`;
  document.getElementById('playhead-line').style.transform = `translateX(${px}px)`;
}

function updateLoopRegionDOM() {
  const loopEl = document.getElementById('loop-region');
  if (!state.loopEnabled) {
    loopEl.classList.add('hidden');
    return;
  }
  loopEl.classList.remove('hidden');
  const startPx = Math.min(state.loopA, state.loopB) * state.stepWidth - gridContainer.scrollLeft;
  const widthPx = Math.abs(state.loopB - state.loopA) * state.stepWidth;
  loopEl.style.left = `${startPx}px`;
  loopEl.style.width = `${Math.max(widthPx, state.stepWidth)}px`;
}

// Tap Ruler to Place Start Position
rulerCanvas.addEventListener('pointerdown', (e) => {
  const rect = rulerCanvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  state.playheadStep = Math.max(0, Math.floor(x / state.stepWidth));
  updatePlayheadDOM();
});

// Drag Point A & Point B Handles
function setupLoopHandle(handleId, pointKey) {
  const handle = document.getElementById(handleId);
  handle.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    handle.setPointerCapture(e.pointerId);

    const onMove = (ev) => {
      const rect = rulerContainer.getBoundingClientRect();
      const x = ev.clientX - rect.left + gridContainer.scrollLeft;
      const step = Math.max(0, Math.min(state.bars * 16, Math.round(x / state.stepWidth)));
      state[pointKey] = step;
      updateLoopRegionDOM();
    };

    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
    };

    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
  });
}
setupLoopHandle('handle-a', 'loopA');
setupLoopHandle('handle-b', 'loopB');

/* =========================================
   5. TOUCH & POINTER INTERACTIONS ON GRID
   ========================================= */
let pointerState = null;

function getGridCoords(e) {
  const rect = gridCanvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const step = Math.max(0, Math.min(state.bars * 16 - 1, Math.floor(x / state.stepWidth)));
  const row = Math.max(0, Math.min(PITCHES.length - 1, Math.floor(y / state.rowHeight)));
  return { x, y, step, row };
}

function findNoteAt(step, row) {
  const pitch = PITCHES[row];
  return state.notes.find(n => n.pitch === pitch && step >= n.start && step < n.start + n.duration);
}

gridCanvas.addEventListener('pointerdown', (e) => {
  gridCanvas.setPointerCapture(e.pointerId);
  const { x, y, step, row } = getGridCoords(e);
  state.activeRow = row;

  if (state.tool === 'pan') {
    pointerState = {
      type: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: gridContainer.scrollLeft,
      scrollTop: gridContainer.scrollTop
    };
  } else if (state.tool === 'draw') {
    const existing = findNoteAt(step, row);
    if (existing) {
      state.selectedIds = new Set([existing.id]);
      syncInspector();
    } else {
      const newNote = {
        id: crypto.randomUUID(),
        pitch: PITCHES[row],
        start: step,
        duration: 2,
        velocity: 0.8
      };
      state.notes.push(newNote);
      state.selectedIds = new Set([newNote.id]);
      previewPitch(newNote.pitch);
      pointerState = { type: 'draw-stretch', note: newNote, originStep: step };
      syncInspector();
    }
  } else if (state.tool === 'erase') {
    const hit = findNoteAt(step, row);
    if (hit) {
      state.notes = state.notes.filter(n => n.id !== hit.id);
      state.selectedIds.delete(hit.id);
      syncInspector();
    }
    pointerState = { type: 'erase' };
  } else if (state.tool === 'select') {
    const hit = findNoteAt(step, row);
    if (hit) {
      if (!state.selectedIds.has(hit.id)) state.selectedIds = new Set([hit.id]);
      syncInspector();
    } else {
      state.selectedIds.clear();
      syncInspector();
      const box = document.getElementById('selection-box');
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = '0px';
      box.style.height = '0px';
      box.classList.remove('hidden');
      pointerState = { type: 'box-select', startX: x, startY: y };
    }
  } else if (state.tool === 'move') {
    const hit = findNoteAt(step, row);
    if (hit) {
      if (!state.selectedIds.has(hit.id)) state.selectedIds = new Set([hit.id]);
      const snapshots = state.notes
        .filter(n => state.selectedIds.has(n.id))
        .map(n => ({ id: n.id, start: n.start, row: PITCHES.indexOf(n.pitch) }));
      pointerState = { type: 'move', originStep: step, originRow: row, snapshots };
      syncInspector();
    }
  }

  renderAll();
});

gridCanvas.addEventListener('pointermove', (e) => {
  const { x, y, step, row } = getGridCoords(e);
  if (state.activeRow !== row) {
    state.activeRow = row;
    renderKeys();
    renderGrid();
  }

  if (!pointerState) return;

  if (pointerState.type === 'pan') {
    gridContainer.scrollLeft = pointerState.scrollLeft - (e.clientX - pointerState.startX);
    gridContainer.scrollTop = pointerState.scrollTop - (e.clientY - pointerState.startY);
    updateLoopRegionDOM();
  } else if (pointerState.type === 'draw-stretch') {
    pointerState.note.duration = Math.max(1, step - pointerState.originStep + 1);
    syncInspector();
    renderGrid();
  } else if (pointerState.type === 'erase') {
    const hit = findNoteAt(step, row);
    if (hit) {
      state.notes = state.notes.filter(n => n.id !== hit.id);
      renderGrid();
    }
  } else if (pointerState.type === 'box-select') {
    const left = Math.min(pointerState.startX, x);
    const top = Math.min(pointerState.startY, y);
    const width = Math.abs(x - pointerState.startX);
    const height = Math.abs(y - pointerState.startY);

    const box = document.getElementById('selection-box');
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
    box.style.width = `${width}px`;
    box.style.height = `${height}px`;

    state.selectedIds.clear();
    state.notes.forEach(n => {
      const nx = n.start * state.stepWidth;
      const nw = n.duration * state.stepWidth;
      const ny = PITCHES.indexOf(n.pitch) * state.rowHeight;
      const nh = state.rowHeight;
      if (nx < left + width && nx + nw > left && ny < top + height && ny + nh > top) {
        state.selectedIds.add(n.id);
      }
    });
    syncInspector();
    renderGrid();
  } else if (pointerState.type === 'move') {
    const dStep = step - pointerState.originStep;
    const dRow = row - pointerState.originRow;
    pointerState.snapshots.forEach(snap => {
      const note = state.notes.find(n => n.id === snap.id);
      if (note) {
        note.start = Math.max(0, Math.min(state.bars * 16 - note.duration, snap.start + dStep));
        const newRow = Math.max(0, Math.min(PITCHES.length - 1, snap.row + dRow));
        note.pitch = PITCHES[newRow];
      }
    });
    syncInspector();
    renderGrid();
  }
});

gridCanvas.addEventListener('pointerup', () => {
  if (pointerState?.type === 'box-select') {
    document.getElementById('selection-box').classList.add('hidden');
  }
  pointerState = null;
});

/* =========================================
   6. PLAYBACK LOOP & A-B ISOLATION
   ========================================= */
let playbackTimer = null;

function togglePlayback() {
  initAudioEngine();
  if (Tone.context.state !== 'running') Tone.start();

  state.isPlaying = !state.isPlaying;
  const playBtn = document.getElementById('btn-play');
  playBtn.innerHTML = state.isPlaying ? '<i data-lucide="square"></i>' : '<i data-lucide="play"></i>';
  lucide.createIcons();

  if (state.isPlaying) {
    const loopStart = Math.min(state.loopA, state.loopB);
    const loopEnd = Math.max(state.loopA, state.loopB);

    if (state.loopEnabled && (state.playheadStep < loopStart || state.playheadStep >= loopEnd)) {
      state.playheadStep = loopStart;
    }

    const stepMs = (60 / state.bpm / 4) * 1000;
    triggerStepNotes(state.playheadStep);

    playbackTimer = setInterval(() => {
      state.playheadStep++;
      const maxStep = state.loopEnabled ? loopEnd : state.bars * 16;
      const resetStep = state.loopEnabled ? loopStart : 0;

      if (state.playheadStep >= maxStep) {
        state.playheadStep = resetStep;
      }
      updatePlayheadDOM();
      triggerStepNotes(state.playheadStep);
    }, stepMs);
  } else {
    clearInterval(playbackTimer);
    pianoSynth.releaseAll();
  }
}

function triggerStepNotes(step) {
  const stepSec = 60 / state.bpm / 4;
  state.notes.forEach(n => {
    if (n.start === step) {
      pianoSynth.triggerAttackRelease(n.pitch, n.duration * stepSec, undefined, n.velocity);
    }
  });
}

/* =========================================
   7. COLLAPSIBLE INSPECTOR & COPY/PASTE
   ========================================= */
const inspPitch = document.getElementById('insp-pitch');
PITCHES.forEach(p => {
  const opt = document.createElement('option');
  opt.value = p;
  opt.textContent = p;
  inspPitch.appendChild(opt);
});

function syncInspector() {
  const emptyEl = document.getElementById('inspector-empty');
  const formEl = document.getElementById('inspector-form');

  if (state.selectedIds.size === 0) {
    emptyEl.classList.remove('hidden');
    formEl.classList.add('hidden');
    return;
  }

  emptyEl.classList.add('hidden');
  formEl.classList.remove('hidden');

  const firstId = Array.from(state.selectedIds)[0];
  const note = state.notes.find(n => n.id === firstId);
  if (!note) return;

  inspPitch.value = note.pitch;
  document.getElementById('insp-start').value = note.start;
  document.getElementById('insp-duration').value = note.duration;
  document.getElementById('insp-velocity').value = note.velocity;
}

['insp-pitch', 'insp-start', 'insp-duration', 'insp-velocity'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    state.selectedIds.forEach(nid => {
      const n = state.notes.find(item => item.id === nid);
      if (!n) return;
      if (id === 'insp-pitch') n.pitch = inspPitch.value;
      if (id === 'insp-start') n.start = Math.max(0, parseInt(document.getElementById(id).value) || 0);
      if (id === 'insp-duration') n.duration = Math.max(1, parseInt(document.getElementById(id).value) || 1);
      if (id === 'insp-velocity') n.velocity = parseFloat(document.getElementById(id).value);
    });
    renderGrid();
  });
});

document.getElementById('insp-delete').addEventListener('click', () => {
  state.notes = state.notes.filter(n => !state.selectedIds.has(n.id));
  state.selectedIds.clear();
  syncInspector();
  renderGrid();
});

document.getElementById('btn-toggle-inspector').addEventListener('click', () => {
  document.getElementById('inspector-sidebar').classList.toggle('collapsed');
});

document.getElementById('btn-copy').addEventListener('click', () => {
  const selected = state.notes.filter(n => state.selectedIds.has(n.id));
  if (!selected.length) return;
  const minStart = Math.min(...selected.map(n => n.start));
  state.clipboard = selected.map(n => ({ ...n, offset: n.start - minStart }));
});

document.getElementById('btn-paste').addEventListener('click', () => {
  if (!state.clipboard.length) return;
  state.selectedIds.clear();
  state.clipboard.forEach(item => {
    const pasted = {
      id: crypto.randomUUID(),
      pitch: item.pitch,
      start: Math.min(state.bars * 16 - item.duration, state.playheadStep + item.offset),
      duration: item.duration,
      velocity: item.velocity
    };
    state.notes.push(pasted);
    state.selectedIds.add(pasted.id);
  });
  syncInspector();
  renderGrid();
});

/* =========================================
   8. TOOLBAR CONTROLS, MODALS & WAV EXPORT
   ========================================= */
document.getElementById('btn-play').addEventListener('click', togglePlayback);

document.getElementById('btn-loop').addEventListener('click', (e) => {
  state.loopEnabled = !state.loopEnabled;
  e.currentTarget.classList.toggle('active-loop', state.loopEnabled);
  updateLoopRegionDOM();
});

document.getElementById('input-bpm').addEventListener('change', (e) => {
  state.bpm = Math.max(40, Math.min(240, parseInt(e.target.value) || 120));
});

document.getElementById('input-bars').addEventListener('change', (e) => {
  state.bars = Math.max(1, Math.min(64, parseInt(e.target.value) || 8));
  resizeCanvases();
});

document.getElementById('btn-clear').addEventListener('click', () => {
  if (confirm('Clear all notes in the current project?')) {
    state.notes = [];
    state.selectedIds.clear();
    syncInspector();
    renderGrid();
  }
});

// Floating Dock Tools & Zoom
document.querySelectorAll('.tool-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.tool = btn.dataset.tool;
  });
});

document.getElementById('btn-zoom-in').addEventListener('click', () => {
  state.stepWidth = Math.min(64, state.stepWidth + 6);
  resizeCanvases();
});

document.getElementById('btn-zoom-out').addEventListener('click', () => {
  state.stepWidth = Math.max(12, state.stepWidth - 6);
  resizeCanvases();
});

// View Switcher
document.querySelectorAll('.view-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.view-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.view-container').forEach(v => v.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`view-${tab.dataset.view}`).classList.add('active');
  });
});

// Modal Helpers
document.querySelectorAll('.close-modal').forEach(btn => {
  btn.addEventListener('click', () => btn.closest('dialog').close());
});

// Effects Modal
document.getElementById('btn-effects').addEventListener('click', () => {
  initAudioEngine();
  document.getElementById('modal-effects').showModal();
});

document.getElementById('effect-selector').addEventListener('change', (e) => {
  state.effectType = e.target.value;
  document.getElementById('config-reverb').classList.toggle('hidden', state.effectType !== 'reverb');
  document.getElementById('config-delay').classList.toggle('hidden', state.effectType !== 'delay');
  routeEffects();
});

document.getElementById('fx-rev-decay').addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  state.fxParams.reverb.decay = val;
  document.getElementById('val-rev-decay').textContent = val;
  if (reverbNode) reverbNode.decay = val;
});

document.getElementById('fx-rev-wet').addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  state.fxParams.reverb.wet = val;
  document.getElementById('val-rev-wet').textContent = val;
  if (reverbNode) reverbNode.wet.value = val;
});

document.getElementById('fx-del-time').addEventListener('change', (e) => {
  state.fxParams.delay.time = e.target.value;
  if (delayNode) delayNode.delayTime.value = e.target.value;
});

document.getElementById('fx-del-fb').addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  state.fxParams.delay.feedback = val;
  document.getElementById('val-del-fb').textContent = val;
  if (delayNode) delayNode.feedback.value = val;
});

document.getElementById('fx-del-wet').addEventListener('input', (e) => {
  const val = parseFloat(e.target.value);
  state.fxParams.delay.wet = val;
  document.getElementById('val-del-wet').textContent = val;
  if (delayNode) delayNode.wet.value = val;
});

// JSON Modal
document.getElementById('btn-json').addEventListener('click', () => {
  document.getElementById('json-textarea').value = JSON.stringify({
    bpm: state.bpm,
    bars: state.bars,
    effectType: state.effectType,
    fxParams: state.fxParams,
    notes: state.notes
  }, null, 2);
  document.getElementById('modal-json').showModal();
});

document.getElementById('btn-load-json').addEventListener('click', () => {
  try {
    const data = JSON.parse(document.getElementById('json-textarea').value);
    state.bpm = data.bpm || 120;
    state.bars = data.bars || 8;
    state.notes = data.notes || [];
    document.getElementById('input-bpm').value = state.bpm;
    document.getElementById('input-bars').value = state.bars;
    resizeCanvases();
    document.getElementById('modal-json').close();
  } catch {
    alert('Invalid JSON format.');
  }
});

document.getElementById('btn-download-json').addEventListener('click', () => {
  const blob = new Blob([document.getElementById('json-textarea').value], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'music-project.json';
  a.click();
});

// Project Manager (LocalStorage)
function renderProjectList() {
  const projects = JSON.parse(localStorage.getItem('mbs_projects') || '{}');
  const list = document.getElementById('project-list');
  list.innerHTML = '';
  Object.keys(projects).forEach(name => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${name}</span><div><button class="load-proj">Load</button> <button class="del-proj">X</button></div>`;
    li.querySelector('.load-proj').onclick = () => {
      const p = projects[name];
      state.bpm = p.bpm;
      state.bars = p.bars;
      state.notes = p.notes;
      document.getElementById('input-bpm').value = state.bpm;
      document.getElementById('input-bars').value = state.bars;
      resizeCanvases();
      document.getElementById('modal-projects').close();
    };
    li.querySelector('.del-proj').onclick = () => {
      delete projects[name];
      localStorage.setItem('mbs_projects', JSON.stringify(projects));
      renderProjectList();
    };
    list.appendChild(li);
  });
}

document.getElementById('btn-projects').addEventListener('click', () => {
  renderProjectList();
  document.getElementById('modal-projects').showModal();
});

document.getElementById('btn-save-project').addEventListener('click', () => {
  const name = document.getElementById('project-name-input').value.trim();
  if (!name) return;
  const projects = JSON.parse(localStorage.getItem('mbs_projects') || '{}');
  projects[name] = { bpm: state.bpm, bars: state.bars, notes: state.notes };
  localStorage.setItem('mbs_projects', JSON.stringify(projects));
  renderProjectList();
});

// Offline WAV Audio Export
document.getElementById('btn-wav').addEventListener('click', async () => {
  const stepSec = 60 / state.bpm / 4;
  const totalDuration = state.bars * 16 * stepSec + 1.5;

  const buffer = await Tone.Offline(({ transport }) => {
    const filter = new Tone.Filter({ frequency: 2600, type: 'lowpass' }).toDestination();
    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fmsine', modulationType: 'triangle', modulationIndex: 1.4, harmonicity: 2 },
      envelope: { attack: 0.008, decay: 1.4, sustain: 0.15, release: 1.2 }
    }).connect(filter);

    state.notes.forEach(n => {
      synth.triggerAttackRelease(n.pitch, n.duration * stepSec, n.start * stepSec, n.velocity);
    });
    transport.start();
  }, totalDuration);

  const wavBlob = audioBufferToWav(buffer.get());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(wavBlob);
  a.download = 'piano-composition.wav';
  a.click();
});

function audioBufferToWav(buffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numChannels * 2 + 44;
  const arrayBuffer = new ArrayBuffer(length);
  const view = new DataView(arrayBuffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeString(0, 'RIFF');
  view.setUint32(4, length - 8, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, length - 44, true);

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7FFF, true);
      offset += 2;
    }
  }
  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

// Initial Boot
resizeCanvases();