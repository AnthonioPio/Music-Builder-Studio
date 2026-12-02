import { state, pitches } from './state.js';
import { playTone } from './audio.js';

let canvas, ctx;
let isInteracting = false;
let startX, startY;
const TICKS_PER_BEAT = 120;

export function initTimeline() {
    canvas = document.getElementById('timeline-canvas');
    ctx = canvas.getContext('2d');

    renderFrozenLabels();
    setupTimelineEvents();
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
}

function renderFrozenLabels() {
    const container = document.getElementById('frozen-labels');
    container.innerHTML = '';
    pitches.forEach(pitch => {
        const div = document.createElement('div');
        div.className = 'frozen-label-item';
        div.style.height = `${state.zoomY}px`;
        div.style.display = 'flex';
        div.style.alignItems = 'center';
        div.style.paddingLeft = '8px';
        div.style.fontSize = '11px';
        div.style.borderBottom = '1px solid #333';
        div.style.color = pitch.includes('#') ? '#888' : '#ccc';
        div.style.backgroundColor = pitch.includes('#') ? '#222' : '#282828';
        div.textContent = pitch;
        container.appendChild(div);
    });
}

function resizeCanvas() {
    const wrap = document.getElementById('timeline-grid-wrap');
    const totalBars = state.bars;
    const ticksPerBar = state.beatsPerBar * TICKS_PER_BEAT;
    const totalTicks = totalBars * ticksPerBar;
    
    canvas.width = totalTicks * 0.5 * state.zoomX;
    canvas.height = pitches.length * state.zoomY;
    renderTimelineRuler();
    drawTimeline();
}

export function renderTimelineRuler() {
    const ruler = document.getElementById('timeline-ruler');
    ruler.innerHTML = '';
    const ticksPerBar = state.beatsPerBar * TICKS_PER_BEAT;
    const barWidth = ticksPerBar * 0.5 * state.zoomX;

    for (let b = 1; b <= state.bars; b++) {
        const marker = document.createElement('div');
        marker.style.position = 'absolute';
        marker.style.left = `${(b - 1) * barWidth}px`;
        marker.style.top = '0';
        marker.style.width = `${barWidth}px`;
        marker.style.height = '100%';
        marker.style.borderLeft = '1px solid #555';
        marker.style.paddingLeft = '4px';
        marker.style.fontSize = '11px';
        marker.style.color = '#aaa';
        marker.textContent = `Bar ${b}`;
        ruler.appendChild(marker);
    }
}

export function drawTimeline() {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const ticksPerBar = state.beatsPerBar * TICKS_PER_BEAT;
    const barWidth = ticksPerBar * 0.5 * state.zoomX;

    // Draw grid lines
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1;
    for (let i = 0; i <= state.bars; i++) {
        const x = i * barWidth;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
    }

    pitches.forEach((pitch, idx) => {
        const y = idx * state.zoomY;
        ctx.strokeStyle = pitch.includes('#') ? '#252525' : '#2a2a2a';
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
    });

    // Draw notes
    state.notes.forEach(note => {
        const pitchIdx = pitches.indexOf(note.pitch);
        if (pitchIdx === -1) return;
        const x = (note.startTick / TICKS_PER_BEAT) * 0.5 * state.zoomX * TICKS_PER_BEAT / TICKS_PER_BEAT * barWidth / state.beatsPerBar;
        const y = pitchIdx * state.zoomY;
        const w = (note.durationTicks / TICKS_PER_BEAT) * 0.5 * state.zoomX * barWidth / state.beatsPerBar;
        const h = state.zoomY - 2;

        const isSelected = state.selectedNoteIds.has(note.id);
        ctx.fillStyle = isSelected ? '#ff9800' : '#007acc';
        ctx.fillRect(x, y + 1, w, h);
        
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.strokeRect(x, y + 1, w, h);

        ctx.fillStyle = '#fff';
        ctx.font = '10px sans-serif';
        ctx.fillText(note.pitch, x + 4, y + h - 4);
    });

    // Draw Playhead & Point A/B markers if isolation is on
    if (state.isolationOn) {
        const ax = (state.pointATick / TICKS_PER_BEAT) * 0.5 * state.zoomX * (barWidth / state.beatsPerBar);
        const bx = (state.pointBTick / TICKS_PER_BEAT) * 0.5 * state.zoomX * (barWidth / state.beatsPerBar);
        ctx.fillStyle = 'rgba(0, 122, 204, 0.15);';
        ctx.fillRect(ax, 0, bx - ax, canvas.height);

        ctx.strokeStyle = '#00ffcc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ax, 0); ctx.lineTo(ax, canvas.height);
        ctx.moveTo(bx, 0); ctx.lineTo(bx, canvas.height);
        ctx.stroke();
    }
}

function setupTimelineEvents() {
    canvas.addEventListener('pointerdown', (e) => {
        const rect = canvas.getBoundingClientRect();
        const clientX = e.clientX - rect.left;
        const clientY = e.clientY - rect.top;

        const ticksPerBar = state.beatsPerBar * TICKS_PER_BEAT;
        const barWidth = ticksPerBar * 0.5 * state.zoomX;

        const tick = Math.floor((clientX / barWidth) * state.beatsPerBar * TICKS_PER_BEAT);
        const pitchIdx = Math.floor(clientY / state.zoomY);
        const pitch = pitches[pitchIdx];

        if (!pitch) return;

        if (state.activeTool === 'draw') {
            const newNote = {
                id: 'note-' + Date.now(),
                pitch: pitch,
                startTick: Math.floor(tick / 120) * 120, // snap to beat
                durationTicks: 120, // default quarter note
                layerId: state.layers[0].id,
                sectionId: state.sections[0].id,
                velocity: 0.8
            };
            state.notes.push(newNote);
            playTone(pitch, '4n');
            drawTimeline();
        } else if (state.activeTool === 'erase') {
            state.notes = state.notes.filter(n => {
                const nx = (n.startTick / TICKS_PER_BEAT) * 0.5 * state.zoomX * (barWidth / state.beatsPerBar);
                const nw = (n.durationTicks / TICKS_PER_BEAT) * 0.5 * state.zoomX * (barWidth / state.beatsPerBar);
                const ny = pitches.indexOf(n.pitch) * state.zoomY;
                return !(clientX >= nx && clientX <= nx + nw && clientY >= ny && clientY <= ny + state.zoomY);
            });
            drawTimeline();
        } else if (state.activeTool === 'select' || state.activeTool === 'move') {
            const clickedNote = state.notes.find(n => {
                const nx = (n.startTick / TICKS_PER_BEAT) * 0.5 * state.zoomX * (barWidth / state.beatsPerBar);
                const nw = (n.durationTicks / TICKS_PER_BEAT) * 0.5 * state.zoomX * (barWidth / state.beatsPerBar);
                const ny = pitches.indexOf(n.pitch) * state.zoomY;
                return clientX >= nx && clientX <= nx + nw && clientY >= ny && clientY <= ny + state.zoomY;
            });
            if (clickedNote) {
                if (e.shiftKey) {
                    state.selectedNoteIds.add(clickedNote.id);
                } else {
                    state.selectedNoteIds.clear();
                    state.selectedNoteIds.add(clickedNote.id);
                }
                playTone(clickedNote.pitch, '4n');
                updateInspector();
            } else {
                state.selectedNoteIds.clear();
                updateInspector();
            }
            drawTimeline();
        }
    });
}

function updateInspector() {
    const details = document.getElementById('inspector-details');
    if (state.selectedNoteIds.size === 1) {
        const noteId = Array.from(state.selectedNoteIds)[0];
        const note = state.notes.find(n => n.id === noteId);
        if (note) {
            details.innerHTML = `
                <p><b>Note ID:</b> ${note.id}</p>
                <p><b>Pitch:</b> <input type="text" id="insp-pitch" value="${note.pitch}"></p>
                <p><b>Start Tick:</b> <input type="number" id="insp-start" value="${note.startTick}"></p>
                <p><b>Duration:</b> <input type="number" id="insp-dur" value="${note.durationTicks}"></p>
                <p><b>Layer:</b> 
                    <select id="insp-layer">
                        ${state.layers.map(l => `<option value="${l.id}" ${l.id === note.layerId ? 'selected' : ''}>${l.name}</option>`).join('')}
                    </select>
                </p>
            `;
            document.getElementById('insp-pitch').addEventListener('change', (e) => { note.pitch = e.target.value; drawTimeline(); });
            document.getElementById('insp-start').addEventListener('change', (e) => { note.startTick = parseInt(e.target.value); drawTimeline(); });
            document.getElementById('insp-dur').addEventListener('change', (e) => { note.durationTicks = parseInt(e.target.value); drawTimeline(); });
            document.getElementById('insp-layer').addEventListener('change', (e) => { note.layerId = e.target.value; });
        }
    } else {
        details.innerHTML = `<p>${state.selectedNoteIds.size} notes selected.</p>`;
    }
}
