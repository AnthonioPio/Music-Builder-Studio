import { store } from './state.js';
import { audio } from './audio.js';
import { TimelineView } from './timeline.js';
import { MusicSheetView } from './sheet.js';
import { InspectorPanel } from './inspector.js';

class ViewRegistry {
  constructor(hostEl, switcherEl) {
    this.hostEl = hostEl;
    this.switcherEl = switcherEl;
    this.views = new Map();
  }

  register(id, label, FactoryClass) {
    const panel = document.createElement('section');
    panel.className = 'view-panel';
    panel.dataset.view = id;
    this.hostEl.appendChild(panel);

    const btn = document.createElement('button');
    btn.className = 'view-tab';
    btn.type = 'button';
    btn.textContent = label;
    btn.addEventListener('click', () => this.activate(id));
    this.switcherEl.appendChild(btn);

    const instance = new FactoryClass(panel);
    this.views.set(id, { panel, btn, instance });
  }

  activate(id) {
    store.state.activeView = id;
    for (const [key, item] of this.views.entries()) {
      const active = key === id;
      item.panel.classList.toggle('active', active);
      item.btn.classList.toggle('active', active);
      if (active) item.instance.render();
    }
    document
      .getElementById('timeline-floating-toolbar')
      .classList.toggle('hidden', id !== 'timeline');
  }

  renderActive() {
    this.views.get(store.state.activeView)?.instance.render();
  }
}

const registry = new ViewRegistry(
  document.getElementById('view-host'),
  document.getElementById('view-switcher')
);

registry.register('timeline', 'Timeline', TimelineView);
registry.register('sheet', 'Music Sheet', MusicSheetView);
// Future views can be registered here via registry.register('mixer', 'Mixer', MixerView)

const inspector = new InspectorPanel();

// Top Toolbar Controls
const btnPlay = document.getElementById('btn-play');
const btnReturn = document.getElementById('btn-return');
const btnLoop = document.getElementById('btn-loop');
const inputBars = document.getElementById('input-bars');
const inputBpm = document.getElementById('input-bpm');
const inputBeats = document.getElementById('input-beats');

btnPlay.addEventListener('click', () => audio.togglePlay());
btnReturn.addEventListener('click', () => audio.handleReturnButton());
btnLoop.addEventListener('click', () => {
  store.state.loop = !store.state.loop;
  btnLoop.classList.toggle('active', store.state.loop);
});

inputBars.addEventListener('change', () => store.setSongSettings({ bars: inputBars.value }));
inputBpm.addEventListener('change', () => store.setSongSettings({ bpm: inputBpm.value }));
inputBeats.addEventListener('change', () => store.setSongSettings({ beatsPerBar: inputBeats.value }));

document.getElementById('btn-export-wav').addEventListener('click', () => audio.exportWav());

document.getElementById('btn-clear-all').addEventListener('click', () => {
  if (confirm('Clear all notes in the current project?')) store.clearAllNotes();
});

// JSON Export & Import
document.getElementById('btn-export-json').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(store.project, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${store.project.name.replace(/\s+/g, '_')}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

const jsonInput = document.getElementById('json-file-input');
document.getElementById('btn-import-json').addEventListener('click', () => jsonInput.click());
jsonInput.addEventListener('change', async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    store.importProjectJSON(parsed);
  } catch (err) {
    alert(err.message);
  }
  jsonInput.value = '';
});

// Tones & Effects Modal (5 effects with sliders, number inputs, and checkboxes)
const effectsModal = document.getElementById('effects-modal');
const effectsBody = document.getElementById('effects-modal-body');

function renderEffectsModal() {
  const effects = store.project.effects;
  const schema = {
    none: [
      ['brightness', 'Brightness', 0, 1, 0.05],
      ['release', 'Release (s)', 0.1, 3, 0.05],
      ['volume', 'Volume (dB)', -24, 6, 1]
    ],
    reverb: [
      ['wet', 'Mix', 0, 1, 0.05],
      ['decay', 'Decay (s)', 0.2, 8, 0.1],
      ['preDelay', 'Pre-Delay', 0, 0.2, 0.01]
    ],
    delay: [
      ['wet', 'Mix', 0, 1, 0.05],
      ['delayTime', 'Time (s)', 0.05, 1, 0.05],
      ['feedback', 'Feedback', 0, 0.9, 0.05]
    ],
    acoustic: [
      ['resonance', 'Resonance', 0, 1, 0.05],
      ['damping', 'Damping', 0, 1, 0.05],
      ['wet', 'Mix', 0, 1, 0.05]
    ],
    saxophone: [
      ['vibrato', 'Vibrato', 0, 1, 0.05],
      ['breath', 'Breath', 0, 1, 0.05],
      ['warmth', 'Warmth', 0, 1, 0.05]
    ]
  };

  effectsBody.innerHTML = Object.entries(schema)
    .map(([key, params]) => {
      const cfg = effects[key];
      return `
        <div class="effect-block" data-eff="${key}">
          <div class="effect-block-header">
            <span>${cfg.label}</span>
            <label><input type="checkbox" class="eff-enabled" ${cfg.enabled ? 'checked' : ''} /> Active</label>
          </div>
          ${params
            .map(
              ([param, label, min, max, step]) => `
            <div class="param-row">
              <span>${label}</span>
              <input type="range" data-param="${param}" min="${min}" max="${max}" step="${step}" value="${cfg[param]}" />
              <input type="number" data-param="${param}" min="${min}" max="${max}" step="${step}" value="${cfg[param]}" />
            </div>
          `
            )
            .join('')}
        </div>
      `;
    })
    .join('');

  for (const block of effectsBody.querySelectorAll('[data-eff]')) {
    const key = block.dataset.eff;
    block.querySelector('.eff-enabled').addEventListener('change', e => {
      effects[key].enabled = e.target.checked;
      audio.rebuildChains();
      store.emit('effects');
    });

    for (const row of block.querySelectorAll('.param-row')) {
      const range = row.querySelector('input[type="range"]');
      const num = row.querySelector('input[type="number"]');
      const param = range.dataset.param;

      const sync = val => {
        const parsed = Number(val);
        effects[key][param] = parsed;
        range.value = parsed;
        num.value = parsed;
        audio.rebuildChains();
        store.emit('effects');
      };
      range.addEventListener('input', e => sync(e.target.value));
      num.addEventListener('change', e => sync(e.target.value));
    }
  }
}

document.getElementById('btn-effects').addEventListener('click', () => {
  renderEffectsModal();
  effectsModal.classList.remove('hidden');
});
document.getElementById('btn-close-effects').addEventListener('click', () => {
  effectsModal.classList.add('hidden');
});

// Project Manager Modal
const projectModal = document.getElementById('project-modal');
const projectListEl = document.getElementById('project-list');

function renderProjectList() {
  projectListEl.innerHTML = store
    .listProjects()
    .map(
      proj => `
      <li class="project-item">
        <span><strong>${proj.name}</strong> (${proj.bars} bars, ${proj.bpm} BPM)</span>
        <button class="text-btn" data-open-id="${proj.id}" type="button">
          ${proj.id === store.project.id ? 'Active' : 'Open'}
        </button>
      </li>
    `
    )
    .join('');

  for (const btn of projectListEl.querySelectorAll('[data-open-id]')) {
    btn.addEventListener('click', () => {
      store.loadProjectById(btn.dataset.openId);
      projectModal.classList.add('hidden');
    });
  }
}

document.getElementById('btn-projects').addEventListener('click', () => {
  renderProjectList();
  projectModal.classList.remove('hidden');
});
document.getElementById('btn-close-modal').addEventListener('click', () => {
  projectModal.classList.add('hidden');
});
document.getElementById('btn-create-project').addEventListener('click', () => {
  const input = document.getElementById('new-project-name');
  store.createNewProject(input.value.trim());
  input.value = '';
  renderProjectList();
});

// Bottom Floating Toolbar Bindings
const floatingBar = document.getElementById('timeline-floating-toolbar');
floatingBar.addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.tool) store.setTool(btn.dataset.tool);
  else if (btn.dataset.action === 'zoom-in') store.setZoomX(store.state.zoomX + 10);
  else if (btn.dataset.action === 'zoom-out') store.setZoomX(store.state.zoomX - 10);
  else if (btn.dataset.action === 'copy') store.copySelected();
  else if (btn.dataset.action === 'paste') store.pasteClipboard();
});

// Keyboard Bindings
window.addEventListener('keydown', e => {
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

  if (e.code === 'Space') {
    e.preventDefault();
    audio.togglePlay();
  } else if (e.key === 'Home') {
    audio.handleReturnButton();
  } else if (e.key.toLowerCase() === 'l') {
    btnLoop.click();
  } else if (e.key.toLowerCase() === 'd') {
    store.setTool('draw');
  } else if (e.key.toLowerCase() === 'm') {
    store.setTool('move');
  } else if (e.key.toLowerCase() === 'e') {
    store.setTool('erase');
  } else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey) {
    store.setTool('select');
  } else if (e.key.toLowerCase() === 'h') {
    store.setTool('pan');
  } else if (e.key === '=' || e.key === '+') {
    store.setZoomX(store.state.zoomX + 10);
  } else if (e.key === '-') {
    store.setZoomX(store.state.zoomX - 10);
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
    store.copySelected();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
    store.pasteClipboard();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    store.removeNotesByIds([...store.state.selectedNoteIds]);
  }
});

// Reactive Sync
store.subscribe((state, reason) => {
  inputBars.value = state.project.bars;
  inputBpm.value = state.project.bpm;
  inputBeats.value = state.project.beatsPerBar;

  btnPlay.innerHTML = state.isPlaying
    ? `<svg viewBox="0 0 24 24" class="icon"><rect x="6" y="6" width="12" height="12"></rect></svg>`
    : `<svg viewBox="0 0 24 24" class="icon"><polygon points="6,4 20,12 6,20"></polygon></svg>`;

  for (const btn of floatingBar.querySelectorAll('[data-tool]')) {
    btn.classList.toggle('active', btn.dataset.tool === state.tool);
  }

  registry.renderActive();
  if (reason !== 'playhead') inspector.render();
});

// Initial Render
registry.activate('timeline');
inspector.render();
