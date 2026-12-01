// --- AUDIO SYNTHESIZER ENGINE ---
let audioCtx = null;

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

function playTone(freq, duration = 0.5) {
    initAudio();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);

    const now = audioCtx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.3, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(now);
    osc.stop(now + duration);
}

// --- NOTE DEFINITIONS & CONFIG ---
const NOTES_DATA = [];
const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

for (let octave = 5; octave >= 2; octave--) {
    for (let i = noteNames.length - 1; i >= 0; i--) {
        const name = noteNames[i] + octave;
        const isBlack = name.includes('#');
        const freq = 440 * Math.pow(2, (i - 9 + (octave - 4) * 12) / 12);
        NOTES_DATA.push({ name, freq, isBlack });
    }
}

let timelineNotes = [
    { id: 1, note: 'C4', startStep: 0, durationSteps: 4 },
    { id: 2, note: 'E4', startStep: 4, durationSteps: 4 },
    { id: 3, note: 'G4', startStep: 8, durationSteps: 4 },
    { id: 4, note: 'C5', startStep: 12, durationSteps: 8 }
];

let bpm = 120;
let zoomScale = 1;
let isPlaying = false;
let playheadPosition = 0;
let playInterval = null;

// --- DOM INIT & VIEWS ---
document.addEventListener('DOMContentLoaded', () => {
    setupNavigation();
    setupTimeline();
    setupPiano();
    setupControls();
    renderSheetMusic();
});

function setupNavigation() {
    const navBtns = document.querySelectorAll('.nav-btn');
    const viewPanes = document.querySelectorAll('.view-pane');

    navBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const view = btn.getAttribute('data-view');
            
            navBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            if (view === 'split') {
                viewPanes.forEach(pane => pane.classList.remove('active'));
                document.getElementById('timeline-view').classList.add('active');
            } else {
                viewPanes.forEach(pane => pane.classList.remove('active'));
                document.getElementById(`${view}-view`).classList.add('active');
                if (view === 'sheet') renderSheetMusic();
            }
        });
    });
}

// --- TIMELINE VIEW IMPLEMENTATION ---
const STEP_WIDTH = 40;

function setupTimeline() {
    const stickyLabels = document.getElementById('sticky-labels');
    const timelineGrid = document.getElementById('timeline-grid');

    stickyLabels.innerHTML = '';
    timelineGrid.innerHTML = '<div class="playhead" id="playhead"></div>';

    NOTES_DATA.forEach((n, index) => {
        const label = document.createElement('div');
        label.className = `pitch-label ${n.isBlack ? 'black-key-label' : ''}`;
        label.textContent = n.name;
        stickyLabels.appendChild(label);

        const row = document.createElement('div');
        row.className = `timeline-row ${n.isBlack ? 'black-row' : ''}`;
        row.dataset.note = n.name;
        row.dataset.index = index;

        let isDragging = false;
        let startStep = 0;

        row.addEventListener('mousedown', (e) => {
            initAudio();
            playTone(n.freq, 0.3);
            isDragging = true;
            const rect = timelineGrid.getBoundingClientRect();
            const clickX = e.clientX - rect.left;
            const currentStepWidth = STEP_WIDTH * zoomScale;
            startStep = Math.max(0, Math.floor(clickX / currentStepWidth));

            const tempNote = document.createElement('div');
            tempNote.className = 'timeline-note';
            tempNote.style.left = `${startStep * currentStepWidth}px`;
            tempNote.style.width = `${currentStepWidth}px`;
            tempNote.textContent = n.name;
            row.appendChild(tempNote);
            window._tempNoteEl = tempNote;
            window._tempStartStep = startStep;
            window._tempNoteName = n.name;
        });

        timelineGrid.addEventListener('mousemove', (e) => {
            if (!isDragging || !window._tempNoteEl) return;
            const rect = timelineGrid.getBoundingClientRect();
            const currentX = e.clientX - rect.left;
            const currentStepWidth = STEP_WIDTH * zoomScale;
            const currentStep = Math.max(window._tempStartStep + 1, Math.ceil(currentX / currentStepWidth));
            const duration = currentStep - window._tempStartStep;
            window._tempNoteEl.style.width = `${duration * currentStepWidth}px`;
        });

        window.addEventListener('mouseup', () => {
            if (isDragging) {
                isDragging = false;
                if (window._tempNoteEl) {
                    const widthPx = parseFloat(window._tempNoteEl.style.width);
                    const currentStepWidth = STEP_WIDTH * zoomScale;
                    const durationSteps = Math.max(1, Math.round(widthPx / currentStepWidth));
                    
                    timelineNotes.push({
                        id: Date.now(),
                        note: window._tempNoteName,
                        startStep: window._tempStartStep,
                        durationSteps: durationSteps
                    });

                    window._tempNoteEl.remove();
                    window._tempNoteEl = null;
                    renderTimelineNotes();
                    renderSheetMusic();
                }
            }
        });

        timelineGrid.appendChild(row);
    });

    renderTimelineNotes();

    const zoomSlider = document.getElementById('zoom-slider');
    const zoomVal = document.getElementById('zoom-val');
    zoomSlider.addEventListener('input', (e) => {
        zoomScale = e.target.value / 100;
        zoomVal.textContent = e.target.value;
        timelineGrid.style.width = `${1600 * zoomScale}px`;
        renderTimelineNotes();
    });

    document.getElementById('clear-timeline').addEventListener('click', () => {
        timelineNotes = [];
        renderTimelineNotes();
        renderSheetMusic();
    });
}

function renderTimelineNotes() {
    const timelineGrid = document.getElementById('timeline-grid');
    const existingNotes = timelineGrid.querySelectorAll('.timeline-note');
    existingNotes.forEach(n => n.remove());

    const currentStepWidth = STEP_WIDTH * zoomScale;

    timelineNotes.forEach(noteObj => {
        const row = timelineGrid.querySelector(`[data-note="${noteObj.note}"]`);
        if (!row) return;

        const noteEl = document.createElement('div');
        noteEl.className = 'timeline-note';
        noteEl.style.left = `${noteObj.startStep * currentStepWidth}px`;
        noteEl.style.width = `${noteObj.durationSteps * currentStepWidth}px`;
        noteEl.textContent = noteObj.note;

        noteEl.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            timelineNotes = timelineNotes.filter(n => n.id !== noteObj.id);
            renderTimelineNotes();
            renderSheetMusic();
        });

        row.appendChild(noteEl);
    });
}

// --- INSTRUMENT VIEW IMPLEMENTATION ---
function setupPiano() {
    const pianoEl = document.getElementById('full-piano');
    pianoEl.innerHTML = '';

    const pianoRange = NOTES_DATA.filter(n => {
        const oct = parseInt(n.name.slice(-1));
        return oct >= 3 && oct <= 5;
    });

    let whiteKeyOffset = 0;
    const keyboardMap = {
        'a': 'C3', 'w': 'C#3', 's': 'D3', 'e': 'D#3', 'd': 'E3',
        'f': 'F3', 't': 'F#3', 'g': 'G3', 'y': 'G#3', 'h': 'A3', 'u': 'A#3', 'j': 'B3',
        'k': 'C4'
    };

    pianoRange.forEach(n => {
        const key = document.createElement('div');
        key.className = `piano-key ${n.isBlack ? 'black' : 'white'}`;
        key.dataset.note = n.name;

        if (!n.isBlack) {
            key.style.left = `${whiteKeyOffset * 36}px`;
            key.textContent = n.name === 'C4' ? 'K' : '';
            whiteKeyOffset++;
        } else {
            key.style.left = `${(whiteKeyOffset * 36) - 12}px`;
        }

        const triggerNote = () => {
            initAudio();
            playTone(n.freq, 0.6);
            key.classList.add('active');
            setTimeout(() => key.classList.remove('active'), 150);
        };

        key.addEventListener('mousedown', triggerNote);
        pianoEl.appendChild(key);
    });

    window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        const targetNote = keyboardMap[e.key.toLowerCase()];
        if (targetNote) {
            const keyEl = pianoEl.querySelector(`[data-note="${targetNote}"]`);
            if (keyEl) keyEl.dispatchEvent(new Event('mousedown'));
        }
    });
}

// --- TRANSPORT & CONTROLS ---
function setupControls() {
    const playBtn = document.getElementById('master-play-btn');
    const stopBtn = document.getElementById('master-stop-btn');
    const recordBtn = document.getElementById('record-btn');
    const bpmSlider = document.getElementById('bpm-slider');
    const bpmVal = document.getElementById('bpm-val');

    bpmSlider.addEventListener('input', (e) => {
        bpm = e.target.value;
        bpmVal.textContent = bpm;
    });

    playBtn.addEventListener('click', () => {
        if (isPlaying) return;
        initAudio();
        isPlaying = true;
        playBtn.textContent = '⏸ Pause';
        
        const stepTime = (60 / bpm / 4) * 1000;
        let currentStep = playheadPosition;
        const maxSteps = 64;

        playInterval = setInterval(() => {
            const currentStepWidth = STEP_WIDTH * zoomScale;
            const playhead = document.getElementById('playhead');
            playhead.style.transform = `translateX(${currentStep * currentStepWidth}px)`;

            timelineNotes.forEach(n => {
                if (n.startStep === currentStep) {
                    const noteData = NOTES_DATA.find(nd => nd.name === n.note);
                    if (noteData) playTone(noteData.freq, 0.3);
                }
            });

            currentStep++;
            if (currentStep >= maxSteps) {
                currentStep = 0;
            }
            playheadPosition = currentStep;
        }, stepTime);
    });

    stopBtn.addEventListener('click', () => {
        isPlaying = false;
        clearInterval(playInterval);
        playBtn.textContent = '▶ Play';
        playheadPosition = 0;
        document.getElementById('playhead').style.transform = `translateX(0px)`;
    });

    let isRecording = false;
    recordBtn.addEventListener('click', () => {
        isRecording = !isRecording;
        if (isRecording) {
            recordBtn.classList.add('recording');
            recordBtn.textContent = 'Recording...';
        } else {
            recordBtn.classList.remove('recording');
            recordBtn.textContent = '⏺ Record';
        }
    });
}

// --- LIVE MUSIC SHEET VIEW ---
function renderSheetMusic() {
    const svg = document.getElementById('sheet-svg');
    svg.innerHTML = '';

    const staffY = [80, 100, 120, 140, 160];
    staffY.forEach(y => {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', '40');
        line.setAttribute('y1', y);
        line.setAttribute('x2', '960');
        line.setAttribute('y2', y);
        line.setAttribute('stroke', '#a8a29e');
        line.setAttribute('stroke-width', '1.5');
        svg.appendChild(line);
    });

    const clef = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    clef.setAttribute('x', '50');
    clef.setAttribute('y', '150');
    clef.setAttribute('font-size', '75');
    clef.setAttribute('font-family', 'serif');
    clef.textContent = '𝄞';
    svg.appendChild(clef);

    const noteStaffMap = {
        'C5': 160, 'B4': 170, 'A4': 150, 'G4': 130, 'F4': 110, 'E4': 90, 'D4': 70, 'C4': 50
    };

    timelineNotes.forEach((n) => {
        const yPos = noteStaffMap[n.note] || 120;
        const xPos = 150 + (n.startStep * 35);

        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
        circle.setAttribute('cx', xPos);
        circle.setAttribute('cy', yPos);
        circle.setAttribute('rx', '7');
        circle.setAttribute('ry', '5');
        circle.setAttribute('fill', '#1c1917');
        svg.appendChild(circle);

        const stem = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        stem.setAttribute('x1', xPos + 6);
        stem.setAttribute('y1', yPos);
        stem.setAttribute('x2', xPos + 6);
        stem.setAttribute('y2', yPos - 35);
        stem.setAttribute('stroke', '#1c1917');
        stem.setAttribute('stroke-width', '2');
        svg.appendChild(stem);
    });
}