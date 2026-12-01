// --- 1. STATE & MUSIC DATA ---
const OCTAVES = [6, 5, 4, 3, 2];
const NOTE_NAMES = ['B', 'A#', 'A', 'G#', 'G', 'F#', 'F', 'E', 'D#', 'D', 'C#', 'C'];

let numBars = 4;
let beatsPerBar = 4;
let stepsPerBeat = 4;
let stepsPerBar = beatsPerBar * stepsPerBeat;
let TOTAL_STEPS = numBars * stepsPerBar;
let stepWidth = 35;

let composition = [
  { pitch: 'C4', step: 0, duration: 4 },
  { pitch: 'E4', step: 4, duration: 4 },
  { pitch: 'G4', step: 8, duration: 4 },
  { pitch: 'C5', step: 12, duration: 4 }
];

let currentStartStep = 0;
let isDragging = false;
let dragPitch = null;
let dragStartStep = null;
let dragCurrentStep = null;
let animationFrameId = null;

// --- 2. ADVANCED ACOUSTIC PIANO SYNTHESIS ENGINE ---
const pianoReverb = new Tone.Reverb({ decay: 2.2, wet: 0.25 }).toDestination();
const pianoFilter = new Tone.Filter({ frequency: 3500, type: "lowpass" }).connect(pianoReverb);

const pianoSynth = new Tone.PolySynth(Tone.Synth, {
  oscillator: { type: "triangle8" },
  envelope: { attack: 0.005, decay: 1.8, sustain: 0.1, release: 1.2 },
  volume: -6
}).connect(pianoFilter);

function playNote(pitch, durationSteps = 4) {
  Tone.start();
  const durationMap = { 1: '16n', 2: '8n', 4: '4n', 8: '2n', 16: '1n' };
  const dur = durationMap[durationSteps] || '4n';
  pianoSynth.triggerAttackRelease(pitch, dur, undefined, 0.85);
  highlightKey(pitch, durationSteps * 120);
}

// --- 3. VIEW 1: TIMELINE & ALIGNED HEADERS ---
function initTimeline() {
  const labelsContainer = document.getElementById('pitch-labels');
  const gridContainer = document.getElementById('timeline-grid');
  const rulerContainer = document.getElementById('timeline-ruler');
  
  labelsContainer.innerHTML = '';
  gridContainer.innerHTML = '';
  rulerContainer.innerHTML = '';

  stepsPerBar = beatsPerBar * stepsPerBeat;
  TOTAL_STEPS = numBars * stepsPerBar;

  const columnTemplate = `repeat(${TOTAL_STEPS}, ${stepWidth}px)`;
  const totalRows = OCTAVES.length * NOTE_NAMES.length;
  const rowTemplate = `repeat(${totalRows}, 22px)`;

  // Apply synchronized grid layouts
  gridContainer.style.gridTemplateColumns = columnTemplate;
  gridContainer.style.gridTemplateRows = rowTemplate;
  rulerContainer.style.gridTemplateColumns = columnTemplate;
  labelsContainer.style.gridTemplateRows = rowTemplate;

  // Sync inputs with state
  document.getElementById('bars-input').value = numBars;
  document.getElementById('time-sig-select').value = beatsPerBar;

  // Ruler markers & Bar labels
  for (let step = 0; step < TOTAL_STEPS; step++) {
    const marker = document.createElement('div');
    marker.className = 'ruler-marker';
    if (step % stepsPerBar === 0) {
      marker.textContent = `Bar ${(step / stepsPerBar) + 1}`;
      marker.style.fontWeight = 'bold';
      marker.style.color = '#60a5fa';
    }
    marker.addEventListener('click', () => setPlayheadPosition(step));
    rulerContainer.appendChild(marker);
  }

  // Grid rows & cells
  OCTAVES.forEach(oct => {
    NOTE_NAMES.forEach(name => {
      const pitch = `${name}${oct}`;
      const isSharp = name.includes('#');

      const label = document.createElement('div');
      label.className = `pitch-label ${isSharp ? 'black-key' : ''}`;
      label.textContent = pitch;
      
      label.addEventListener('mouseenter', () => setRowHover(pitch, true));
      label.addEventListener('mouseleave', () => setRowHover(pitch, false));

      labelsContainer.appendChild(label);

      for (let step = 0; step < TOTAL_STEPS; step++) {
        const cell = document.createElement('div');
        cell.className = 'grid-cell';
        
        if (step > 0 && step % stepsPerBeat === 0) {
          cell.classList.add('beat-boundary');
        }
        if (step % stepsPerBar === 0) {
          cell.classList.add('bar-boundary');
        }

        cell.dataset.pitch = pitch;
        cell.dataset.step = step;

        cell.addEventListener('mouseenter', () => setRowHover(pitch, true));
        cell.addEventListener('mouseleave', () => setRowHover(pitch, false));

        cell.addEventListener('mousedown', (e) => startDrag(pitch, step, e));
        cell.addEventListener('mouseover', () => updateDrag(pitch, step));

        gridContainer.appendChild(cell);
      }
    });
  });

  if (!window.hasGlobalMouseUp) {
    document.addEventListener('mouseup', endDrag);
    window.hasGlobalMouseUp = true;
  }

  renderTimelineNotes();
  updatePlayheadVisual(currentStartStep);
}

function setRowHover(pitch, active) {
  const labels = document.querySelectorAll('.pitch-label');
  labels.forEach(lbl => {
    if (lbl.textContent === pitch) {
      lbl.classList.toggle('row-hover', active);
    }
  });

  const cells = document.querySelectorAll(`.grid-cell[data-pitch="${pitch}"]`);
  cells.forEach(cell => {
    cell.classList.toggle('row-hover', active);
  });
}

function startDrag(pitch, step, event) {
  event.preventDefault();
  isDragging = true;
  dragPitch = pitch;
  dragStartStep = step;
  dragCurrentStep = step;

  const existingIdx = composition.findIndex(n => n.pitch === pitch && step >= n.step && step < n.step + n.duration);
  if (existingIdx > -1) {
    composition.splice(existingIdx, 1);
    isDragging = false;
    renderTimelineNotes();
  } else {
    playNote(pitch, 1);
  }
}

function updateDrag(pitch, step) {
  if (!isDragging || pitch !== dragPitch) return;
  if (step >= dragStartStep) {
    dragCurrentStep = step;
    renderTimelineNotesDuringDrag();
  }
}

function endDrag() {
  if (!isDragging) return;
  isDragging = false;

  const duration = (dragCurrentStep - dragStartStep) + 1;
  composition.push({
    pitch: dragPitch,
    step: dragStartStep,
    duration: Math.max(1, duration)
  });

  playNote(dragPitch, duration);
  renderTimelineNotes();
}

function renderTimelineNotesDuringDrag() {
  renderTimelineNotes();
  if (isDragging) {
    const cell = document.querySelector(`.grid-cell[data-pitch="${dragPitch}"][data-step="${dragStartStep}"]`);
    if (cell) {
      const duration = (dragCurrentStep - dragStartStep) + 1;
      const block = document.createElement('div');
      block.className = 'note-block';
      block.style.width = `calc(${duration * 100}% + ${duration - 1}px)`;
      cell.appendChild(block);
    }
  }
}

function renderTimelineNotes() {
  document.querySelectorAll('.note-block').forEach(el => el.remove());

  composition.forEach(note => {
    const cell = document.querySelector(`.grid-cell[data-pitch="${note.pitch}"][data-step="${note.step}"]`);
    if (cell) {
      const block = document.createElement('div');
      block.className = 'note-block';
      block.style.width = `calc(${note.duration * 100}% + ${note.duration - 1}px)`;
      cell.appendChild(block);
    }
  });
}

function setPlayheadPosition(step) {
  currentStartStep = step;
  updatePlayheadVisual(step);
}

function updatePlayheadVisual(step) {
  const playhead = document.getElementById('playhead');
  playhead.style.display = 'block';
  playhead.style.left = `${60 + (step * stepWidth)}px`;
}

// --- JSON Import / Export Logic ---
document.getElementById('export-json-btn').addEventListener('click', () => {
  const projectData = {
    bpm: parseInt(document.getElementById('bpm-input').value, 10) || 120,
    numBars: numBars,
    beatsPerBar: beatsPerBar,
    composition: composition
  };

  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(projectData, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute("href", dataStr);
  downloadAnchor.setAttribute("download", "piano_composition.json");
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
});

document.getElementById('import-json-btn').addEventListener('click', () => {
  document.getElementById('import-file-input').click();
});

document.getElementById('import-file-input').addEventListener('change', (event) => {
  const fileReader = new FileReader();
  if (event.target.files[0]) {
    fileReader.readAsText(event.target.files[0], "UTF-8");
  }
  fileReader.onload = (e) => {
    try {
      const importedData = JSON.parse(e.target.result);
      if (importedData.composition && importedData.numBars) {
        numBars = importedData.numBars;
        beatsPerBar = importedData.beatsPerBar || 4;
        composition = importedData.composition;
        if (importedData.bpm) {
          document.getElementById('bpm-input').value = importedData.bpm;
        }
        currentStartStep = 0;
        initTimeline();
        alert("Project imported successfully!");
      } else {
        alert("Invalid project file format.");
      }
    } catch (err) {
      alert("Error parsing JSON file.");
    }
    // Reset file input value so re-importing the same file works
    event.target.value = '';
  };
});

// --- Event Listeners for Controls ---
document.getElementById('zoom-select').addEventListener('change', (e) => {
  stepWidth = parseInt(e.target.value, 10);
  initTimeline();
});

document.getElementById('time-sig-select').addEventListener('change', (e) => {
  beatsPerBar = parseInt(e.target.value, 10);
  initTimeline();
});

document.getElementById('bars-input').addEventListener('input', (e) => {
  const val = parseInt(e.target.value, 10);
  if (val && val > 0) {
    numBars = val;
    if (currentStartStep >= numBars * stepsPerBar) {
      currentStartStep = 0;
    }
    initTimeline();
  }
});

document.getElementById('clear-btn').addEventListener('click', () => {
  composition = [];
  renderTimelineNotes();
});

// --- 4. VIEW 2: MUSIC SHEET GENERATOR (VEXFLOW) ---
function renderSheetMusic() {
  const output = document.getElementById('sheet-output');
  output.innerHTML = '';

  const { Renderer, Stave, StaveNote, Voice, Formatter, Accidental } = Vex.Flow;
  
  const barsPerRow = 4;
  const numRows = Math.ceil(numBars / barsPerRow);
  const rendererWidth = 750;
  const rowHeight = 130;
  const rendererHeight = Math.max(200, numRows * rowHeight + 40);

  const renderer = new Renderer(output, Renderer.Backends.SVG);
  renderer.resize(rendererWidth, rendererHeight);
  const context = renderer.getContext();

  const durationMap = { 16: 'w', 8: 'h', 4: 'q', 2: '8', 1: '16' };

  // Loop through each row (system)
  for (let r = 0; r < numRows; r++) {
    const startBar = r * barsPerRow;
    const endBar = Math.min(numBars, startBar + barsPerRow);
    const barCountInRow = endBar - startBar;

    const startX = 10;
    const availableWidth = rendererWidth - 20;
    const barWidth = availableWidth / barCountInRow;

    let currentX = startX;
    const yCoord = 20 + (r * rowHeight);

    // Loop through each bar in the current row
    for (let b = startBar; b < endBar; b++) {
      const isFirstBarOverall = (b === 0);
      const isFirstBarOfRow = (b === startBar);

      const stave = new Stave(currentX, yCoord, barWidth);

      // Add clef and time signature on the first bar, and treble clef on the start of new rows
      if (isFirstBarOverall) {
        stave.addClef('treble').addTimeSignature(`${beatsPerBar}/4`);
      } else if (isFirstBarOfRow) {
        stave.addClef('treble');
      }

      stave.setContext(context).draw();

      // Filter notes belonging to this specific bar
      const barStartStep = b * stepsPerBar;
      const barEndStep = (b + 1) * stepsPerBar;

      const barNotes = composition
        .filter(n => n.step >= barStartStep && n.step < barEndStep)
        .sort((a, b) => a.step - b.step);

      if (barNotes.length > 0) {
        const vexNotes = barNotes.map(n => {
          const keyName = n.pitch.slice(0, -1).toLowerCase();
          const octave = n.pitch.slice(-1);
          const vfDuration = durationMap[n.duration] || 'q';

          const staveNote = new StaveNote({
            keys: [`${keyName}/${octave}`],
            duration: vfDuration
          });

          if (keyName.includes('#')) {
            staveNote.addModifier(new Accidental('#'));
          }
          return staveNote;
        });

        const voice = new Voice({ num_beats: beatsPerBar, beat_value: 4 }).setStrict(false);
        voice.addTickables(vexNotes);

        new Formatter().joinVoices([voice]).format([voice], barWidth - 40);
        voice.draw(context, stave);
      }

      currentX += barWidth;
    }
  }
}


// --- 5. VIEW 3: INSTRUMENT VIEW (PIANO) ---
function initPiano() {
  const keyboard = document.getElementById('piano-keyboard');
  const ascendingOctaves = [...OCTAVES].reverse();
  const ascendingNotes = [...NOTE_NAMES].reverse();

  ascendingOctaves.forEach(oct => {
    ascendingNotes.forEach(name => {
      const pitch = `${name}${oct}`;
      const isSharp = name.includes('#');
      const key = document.createElement('div');

      key.className = isSharp ? 'key-black' : 'key-white';
      key.dataset.pitch = pitch;
      if (!isSharp) key.textContent = pitch;

      key.addEventListener('mousedown', () => playNote(pitch, 4));
      keyboard.appendChild(key);
    });
  });
}

function highlightKey(pitch, durationMs) {
  const key = document.querySelector(`[data-pitch="${pitch}"]`);
  if (!key) return;
  key.classList.add('playing');
  setTimeout(() => key.classList.remove('playing'), durationMs);
}

// Add this with your other state variables at the top of the file:
let isLooping = false;

// --- 6. NAVIGATION & PLAYBACK CONTROLS ---
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn, .view').forEach(el => el.classList.remove('active'));
    btn.classList.add('active');
    const targetView = btn.dataset.view;
    document.getElementById(targetView).classList.add('active');

    if (targetView === 'sheet-view') {
      renderSheetMusic();
    }
  });
});

// Helper function to schedule notes and run playback from any starting step
async function startPlayback(startStep) {
  await Tone.start();
  Tone.Transport.stop();
  Tone.Transport.cancel();
  if (animationFrameId) cancelAnimationFrame(animationFrameId);

  const bpm = parseInt(document.getElementById('bpm-input').value, 10) || 120;
  Tone.Transport.bpm.value = bpm;

  const playhead = document.getElementById('playhead');
  playhead.style.display = 'block';

  const secondsPerBeat = 60 / bpm;
  const secondsPerStep = secondsPerBeat / 4;

  // Schedule all notes from startStep to the end of the timeline
  composition.forEach(note => {
    if (note.step >= startStep) {
      const relativeStep = note.step - startStep;
      const time = `0:0:${relativeStep}`;
      const durationMap = { 1: '16n', 2: '8n', 4: '4n', 8: '2n', 16: '1n' };
      const dur = durationMap[note.duration] || '4n';

      Tone.Transport.schedule((t) => {
        pianoSynth.triggerAttackRelease(note.pitch, dur, t, 0.85);
        Tone.Draw.schedule(() => {
          highlightKey(note.pitch, note.duration * 120);
        }, t);
      }, time);
    }
  });

  const startOffsetSeconds = startStep * secondsPerStep;
  const startTimePerf = performance.now();

  function updateSmoothPlayhead() {
    if (Tone.Transport.state !== 'started') return;

    const elapsedRealTime = (performance.now() - startTimePerf) / 1000;
    const currentElapsedSteps = (startOffsetSeconds + elapsedRealTime) / secondsPerStep;

    // Check if the playhead has reached the end of the last bar
    if (currentElapsedSteps >= TOTAL_STEPS) {
      if (isLooping) {
        // Restart playback from Step 0 (1st Bar)
        startPlayback(0);
      } else {
        // Stop playback and reset playhead to the user's chosen start position
        Tone.Transport.stop();
        Tone.Transport.cancel();
        updatePlayheadVisual(currentStartStep);
      }
      return;
    }

    const pixelPosition = 60 + (currentElapsedSteps * stepWidth);
    playhead.style.left = `${pixelPosition}px`;

    animationFrameId = requestAnimationFrame(updateSmoothPlayhead);
  }

  Tone.Transport.start();
  animationFrameId = requestAnimationFrame(updateSmoothPlayhead);
}

// Play Button
document.getElementById('play-btn').addEventListener('click', () => {
  startPlayback(currentStartStep);
});

// Stop Button
document.getElementById('stop-btn').addEventListener('click', () => {
  Tone.Transport.stop();
  Tone.Transport.cancel();
  if (animationFrameId) cancelAnimationFrame(animationFrameId);
  updatePlayheadVisual(currentStartStep);
});

// Loop Button Toggle
const loopBtn = document.getElementById('loop-btn');
if (loopBtn) {
  loopBtn.addEventListener('click', () => {
    isLooping = !isLooping;
    loopBtn.classList.toggle('active', isLooping);
  });
}

// Initialize
initTimeline();
initPiano();
