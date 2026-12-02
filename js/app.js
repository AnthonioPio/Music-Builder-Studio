import { state, PITCH_LIST, subscribe, notify } from './state.js';
import { audioEngine } from './audioEngine.js';
import { TimelineView } from './timelineView.js';
import { SheetView } from './sheetView.js';
import { UIModals } from './uiModals.js';

lucide.createIcons();

const timelineView = new TimelineView();
const sheetView = new SheetView();
const modals = new UIModals();

// --- VIEW SWITCHER (Extensible for future views) ---
document.querySelectorAll('.view-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.view-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.view-container').forEach(v => v.classList.remove('active'));

    tab.classList.add('active');
    state.activeView = tab.dataset.view;
    document.getElementById(`view-${state.activeView}`).classList.add('active');

    if (state.activeView === 'timeline') timelineView.resize();
    if (state.activeView === 'sheet') sheetView.render();
  });
});

// --- TOP TOOLBAR CONTROLS ---
const btnPlay = document.getElementById('btn-play');
btnPlay.addEventListener('click', async () => {
  await audioEngine.togglePlay(() => timelineView.render());
  btnPlay.innerHTML = state.isPlaying ? '<i data-lucide="square"></i>' : '<i data-lucide="play"></i>';
  lucide.createIcons();
});

const btnLoop = document.getElementById('btn-loop');
btnLoop.classList.toggle('active', state.isLooping);
btnLoop.addEventListener('click', () => {
  state.isLooping = !state.isLooping;
  btnLoop.classList.toggle('active', state.isLooping);
});

document.getElementById('btn-effects').addEventListener('click', () => modals.openEffectsModal());
document.getElementById('btn-json').addEventListener('click', () => modals.openJsonModal());
document.getElementById('btn-wav').addEventListener('click', () => audioEngine.exportWav());
document.getElementById('btn-projects').addEventListener('click', () => modals.openProjectManager());

document.getElementById('btn-clear').addEventListener('click', () => {
  state.notes = [];
  state.selectedNoteIds.clear();
  notify();
});

document.getElementById('input-bars').addEventListener('change', (e) => {
  state.bars = Math.max(1, Math.min(64, parseInt(e.target.value, 10) || 8));
  notify();
});

document.getElementById('input-bpm').addEventListener('change', (e) => {
  state.bpm = Math.max(40, Math.min(240, parseInt(e.target.value, 10) || 120));
  Tone.Transport.bpm.value = state.bpm;
});

// --- FLOATING TOOLBAR & KEYBOARD SHORTCUTS ---
function setActiveTool(tool) {
  state.activeTool = tool;
  document.querySelectorAll('.tool-btn[data-tool]').forEach(b => {
    b.classList.toggle('active', b.dataset.tool === tool);
  });
}

document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
  btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
});

document.getElementById('btn-zoom-in').addEventListener('click', () => {
  state.beatWidth = Math.min(240, state.beatWidth * 1.2);
  timelineView.render();
});

document.getElementById('btn-zoom-out').addEventListener('click', () => {
  state.beatWidth = Math.max(30, state.beatWidth * 0.8);
  timelineView.render();
});

function copySelectedNotes() {
  state.clipboard = state.notes
    .filter(n => state.selectedNoteIds.has(n.id))
    .map(n => ({ ...n }));
}

function pasteNotes() {
  if (!state.clipboard.length) return;
  const minBeat = Math.min(...state.clipboard.map(n => n.startBeat));
  state.selectedNoteIds.clear();

  state.clipboard.forEach((n, idx) => {
    const copy = {
      ...n,
      id: `n-${Date.now()}-${idx}`,
      startBeat: state.playheadBeat + (n.startBeat - minBeat),
      layerId: state.activeLayerId
    };
    state.notes.push(copy);
    state.selectedNoteIds.add(copy.id);
  });
  notify();
}

document.getElementById('btn-copy').addEventListener('click', copySelectedNotes);
document.getElementById('btn-paste').addEventListener('click', pasteNotes);

window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;

  if (e.code === 'Space') { e.preventDefault(); btnPlay.click(); }
  else if (e.key.toLowerCase() === 'l') btnLoop.click();
  else if (e.key.toLowerCase() === 'd') setActiveTool('draw');
  else if (e.key.toLowerCase() === 'm') setActiveTool('move');
  else if (e.key.toLowerCase() === 'e') setActiveTool('erase');
  else if (e.key.toLowerCase() === 's') setActiveTool('select');
  else if (e.key.toLowerCase() === 'h') setActiveTool('pan');
  else if (e.key === '+' || e.key === '=') { state.beatWidth = Math.min(240, state.beatWidth * 1.2); timelineView.render(); }
  else if (e.key === '-') { state.beatWidth = Math.max(30, state.beatWidth * 0.8); timelineView.render(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') copySelectedNotes();
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') pasteNotes();
  else if (e.key === 'Delete' || e.key === 'Backspace') {
    state.notes = state.notes.filter(n => !state.selectedNoteIds.has(n.id));
    state.selectedNoteIds.clear();
    notify();
  }
});

// --- RIGHT SIDEBAR: COLLAPSE, LAYERS, SECTIONS, A-B & INSPECTOR ---
const sidebar = document.getElementById('inspector-sidebar');
document.getElementById('btn-toggle-inspector').addEventListener('click', () => {
  sidebar.classList.toggle('collapsed');
  setTimeout(() => timelineView.resize(), 220);
});

document.getElementById('btn-add-layer').addEventListener('click', () => {
  const palette = ['#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];
  const idx = state.layers.length;
  const newLayer = {
    id: `layer-${Date.now()}`,
    name: `Layer ${idx + 1}`,
    color: palette[idx % palette.length],
    effectType: 'none',
    effectParams: { ...state.layers[0].effectParams }
  };
  state.layers.push(newLayer);
  state.activeLayerId = newLayer.id;
  audioEngine.syncLayers();
  notify();
});

document.getElementById('btn-add-section').addEventListener('click', () => {
  const lastEnd = state.sections.length ? state.sections[state.sections.length - 1].endBar : 0;
  const startBar = Math.min(state.bars, lastEnd + 1);
  const endBar = Math.min(state.bars, startBar + 3);
  state.sections.push({
    id: `sec-${Date.now()}`,
    name: `Section ${state.sections.length + 1}`,
    startBar,
    endBar,
    color: 'rgba(16, 185, 129, 0.16)'
  });
  notify();
});

document.getElementById('input-loop-a').addEventListener('change', (e) => {
  state.loopStartBar = Math.max(1, parseInt(e.target.value, 10) || 1);
  timelineView.render();
});

document.getElementById('input-loop-b').addEventListener('change', (e) => {
  state.loopEndBar = Math.max(state.loopStartBar, parseInt(e.target.value, 10) || 4);
  timelineView.render();
});

document.getElementById('chk-isolate-ab').addEventListener('change', (e) => {
  state.isolateAB = e.target.checked;
  timelineView.render();
});

function renderSidebarUI() {
  // Render Layers
  const layersEl = document.getElementById('layers-list');
  layersEl.innerHTML = state.layers.map(l => `
    <div class="list-item ${l.id === state.activeLayerId ? 'active' : ''}" data-layer="${l.id}">
      <span><strong style="color:${l.color}">●</strong> ${l.name}</span>
      <small>${l.effectType}</small>
    </div>
  `).join('');

  layersEl.querySelectorAll('.list-item').forEach(item => {
    item.addEventListener('click', () => {
      state.activeLayerId = item.dataset.layer;
      notify();
    });
  });

  // Render Sections
  const secEl = document.getElementById('sections-list');
  secEl.innerHTML = state.sections.map(s => `
    <div class="list-item">
      <span>${s.name}</span>
      <small>Bars ${s.startBar}–${s.endBar}</small>
    </div>
  `).join('');

  // Render Selected Note Properties
  const inspEl = document.getElementById('note-inspector-fields');
  if (state.selectedNoteIds.size !== 1) {
    inspEl.innerHTML = `<p class="muted-text">${state.selectedNoteIds.size} note(s) selected.</p>`;
    return;
  }

  const [noteId] = state.selectedNoteIds;
  const note = state.notes.find(n => n.id === noteId);
  if (!note) return;

  inspEl.innerHTML = `
    <div class="prop-field">
      <label>Pitch</label>
      <select id="prop-pitch">
        ${PITCH_LIST.map(p => `<option value="${p.name}" ${p.name === note.pitch ? 'selected' : ''}>${p.name}</option>`).join('')}
      </select>
    </div>
    <div class="row-inputs">
      <div class="prop-field">
        <label>Start Beat</label>
        <input type="number" id="prop-start" step="0.25" min="0" value="${note.startBeat}">
      </div>
      <div class="prop-field">
        <label>Duration</label>
        <input type="number" id="prop-dur" step="0.25" min="0.25" value="${note.duration}">
      </div>
    </div>
    <div class="prop-field">
      <label>Velocity (0.1 - 1.0)</label>
      <input type="number" id="prop-vel" step="0.05" min="0.1" max="1" value="${note.velocity}">
    </div>
  `;

  document.getElementById('prop-pitch').addEventListener('change', (e) => { note.pitch = e.target.value; notify(); });
  document.getElementById('prop-start').addEventListener('change', (e) => { note.startBeat = Math.max(0, parseFloat(e.target.value) || 0); notify(); });
  document.getElementById('prop-dur').addEventListener('change', (e) => { note.duration = Math.max(0.25, parseFloat(e.target.value) || 0.25); notify(); });
  document.getElementById('prop-vel').addEventListener('change', (e) => { note.velocity = Math.max(0.1, Math.min(1, parseFloat(e.target.value) || 0.8)); notify(); });
}

subscribe(() => {
  renderSidebarUI();
  if (state.activeView === 'timeline') timelineView.render();
  if (state.activeView === 'sheet') sheetView.render();
});

renderSidebarUI();
timelineView.render();