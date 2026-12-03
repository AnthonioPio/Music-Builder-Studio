import { store, EFFECT_TYPES, uid } from './state.js';
import { audioEngine } from './audioEngine.js';
import { Icons } from './icons.js';

const STORAGE_KEY = 'music_builder_saved_projects';

export function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
}

function openModal(title, bodyHTML, footerHTML = '') {
  const backdrop = document.getElementById('modal-backdrop');
  const box = document.getElementById('modal-box');

  box.innerHTML = `
    <div class="modal-header">
      <span>${title}</span>
      <button class="icon-btn" id="modal-close-btn">${Icons.close}</button>
    </div>
    <div class="modal-body">${bodyHTML}</div>
    ${footerHTML ? `<div class="modal-footer">${footerHTML}</div>` : ''}
  `;

  backdrop.classList.remove('hidden');
  document.getElementById('modal-close-btn').onclick = closeModal;
}

export function openEffectsModal() {
  const { project, ui } = store;
  const s = project.effectSettings;

  const optionsHTML = EFFECT_TYPES.map(
    ef => `<option value="${ef.id}" ${ui.selectedEffectPreset === ef.id ? 'selected' : ''}>${ef.name}</option>`
  ).join('');

  const body = `
    <div class="prop-row">
      <label>Tone / Effect Preset (Active Layer)</label>
      <select id="eff-preset-select" style="width:190px">${optionsHTML}</select>
    </div>
    <hr style="border:0;border-top:1px solid var(--border-color)">
    <div class="prop-row">
      <label>Reverb Wet</label>
      <div style="display:flex;gap:6px;align-items:center">
        <input type="range" id="eff-rev-wet" min="0" max="1" step="0.01" value="${s.reverbWet}">
        <input type="number" id="eff-rev-wet-num" min="0" max="1" step="0.01" value="${s.reverbWet}" style="width:65px">
      </div>
    </div>
    <div class="prop-row">
      <label>Reverb Decay (s)</label>
      <div style="display:flex;gap:6px;align-items:center">
        <input type="range" id="eff-rev-dec" min="0.2" max="8" step="0.1" value="${s.reverbDecay}">
        <input type="number" id="eff-rev-dec-num" min="0.2" max="8" step="0.1" value="${s.reverbDecay}" style="width:65px">
      </div>
    </div>
    <div class="prop-row">
      <label>Delay Wet</label>
      <div style="display:flex;gap:6px;align-items:center">
        <input type="range" id="eff-del-wet" min="0" max="1" step="0.01" value="${s.delayWet}">
        <input type="number" id="eff-del-wet-num" min="0" max="1" step="0.01" value="${s.delayWet}" style="width:65px">
      </div>
    </div>
    <div class="prop-row">
      <label>Delay Time (s)</label>
      <div style="display:flex;gap:6px;align-items:center">
        <input type="range" id="eff-del-time" min="0.05" max="1" step="0.01" value="${s.delayTime}">
        <input type="number" id="eff-del-time-num" min="0.05" max="1" step="0.01" value="${s.delayTime}" style="width:65px">
      </div>
    </div>
    <div class="prop-row">
      <label>Envelope Attack (s)</label>
      <div style="display:flex;gap:6px;align-items:center">
        <input type="range" id="eff-att" min="0.005" max="1" step="0.005" value="${s.attack}">
        <input type="number" id="eff-att-num" min="0.005" max="1" step="0.005" value="${s.attack}" style="width:65px">
      </div>
    </div>
    <div class="prop-row">
      <label>Stereo Chorus</label>
      <input type="checkbox" id="eff-chorus" ${s.chorusEnabled ? 'checked' : ''} style="width:20px;height:20px">
    </div>
  `;

  openModal('Tones & Effects Configuration', body, `<button class="btn-primary" id="eff-done">Done</button>`);

  const bindPair = (rangeId, numId, key) => {
    const r = document.getElementById(rangeId);
    const n = document.getElementById(numId);
    r.oninput = () => {
      n.value = r.value;
      project.effectSettings[key] = parseFloat(r.value);
      audioEngine.syncAudioGraph();
    };
    n.oninput = () => {
      r.value = n.value;
      project.effectSettings[key] = parseFloat(n.value);
      audioEngine.syncAudioGraph();
    };
  };

  bindPair('eff-rev-wet', 'eff-rev-wet-num', 'reverbWet');
  bindPair('eff-rev-dec', 'eff-rev-dec-num', 'reverbDecay');
  bindPair('eff-del-wet', 'eff-del-wet-num', 'delayWet');
  bindPair('eff-del-time', 'eff-del-time-num', 'delayTime');
  bindPair('eff-att', 'eff-att-num', 'attack');

  document.getElementById('eff-chorus').onchange = e => {
    project.effectSettings.chorusEnabled = e.target.checked;
    audioEngine.syncAudioGraph();
  };

  document.getElementById('eff-preset-select').onchange = e => {
    ui.selectedEffectPreset = e.target.value;
    const activeLayer = project.layers.find(l => l.id === ui.activeLayerId);
    if (activeLayer) {
      activeLayer.effect = e.target.value;
      audioEngine.syncAudioGraph();
      store.notify('layers');
    }
  };

  document.getElementById('eff-done').onclick = closeModal;
}

export function openJsonModal() {
  const jsonText = JSON.stringify(store.exportToStrictJSON(), null, 2);

  const body = `
    <label style="font-size:12px;color:var(--text-secondary)">View, Copy, or Paste Project JSON:</label>
    <textarea id="json-textarea" rows="12" style="width:100%;font-family:monospace;font-size:12px;resize:vertical">${jsonText}</textarea>
    <div style="display:flex;gap:8px;align-items:center">
      <input type="file" id="json-file-input" accept=".json,application/json" style="flex:1">
    </div>
  `;

  const footer = `
    <button class="btn-secondary" id="json-copy-btn">Copy JSON</button>
    <button class="btn-secondary" id="json-download-btn">Download .json</button>
    <button class="btn-primary" id="json-apply-btn">Import Text</button>
  `;

  openModal('Import / Export JSON', body, footer);

  document.getElementById('json-copy-btn').onclick = async () => {
    const val = document.getElementById('json-textarea').value;
    await navigator.clipboard.writeText(val);
    alert('JSON copied to clipboard.');
  };

  document.getElementById('json-download-btn').onclick = () => {
    const val = document.getElementById('json-textarea').value;
    const blob = new Blob([val], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${store.project.name.replace(/[^a-z0-9_-]/gi, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  document.getElementById('json-apply-btn').onclick = () => {
    try {
      const parsed = JSON.parse(document.getElementById('json-textarea').value);
      store.importFromJSON(parsed);
      audioEngine.syncAudioGraph();
      closeModal();
    } catch (err) {
      alert('Invalid JSON: ' + err.message);
    }
  };

  document.getElementById('json-file-input').onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      document.getElementById('json-textarea').value = ev.target.result;
    };
    reader.readAsText(file);
  };
}

export function openProjectManagerModal() {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');

  const listHTML = saved.length
    ? saved.map((p, idx) => `
        <div class="item-card" style="flex-direction:row;align-items:center;justify-content:space-between">
          <div>
            <strong>${p.name}</strong>
            <div style="font-size:11px;color:var(--text-secondary)">${p.bars} bars • ${p.bpm} BPM • ${p.notes.length} notes</div>
          </div>
          <div style="display:flex;gap:6px">
            <button class="btn-primary" data-load-idx="${idx}">Load</button>
            <button class="btn-secondary" data-del-idx="${idx}">Delete</button>
          </div>
        </div>
      `).join('')
    : '<p style="color:var(--text-secondary)">No saved projects in browser storage yet.</p>';

  const body = `
    <div class="prop-row">
      <label>Current Project Name</label>
      <input type="text" id="pm-proj-name" value="${store.project.name}" style="width:200px">
    </div>
    <div style="display:flex;gap:8px">
      <button class="btn-primary" id="pm-save-btn" style="flex:1">Save Current Project</button>
      <button class="btn-secondary" id="pm-new-btn" style="flex:1">New Blank Project</button>
    </div>
    <hr style="border:0;border-top:1px solid var(--border-color)">
    <div style="font-weight:700;font-size:12px;color:var(--text-secondary)">SAVED PROJECTS</div>
    <div style="display:flex;flex-direction:column;gap:8px">${listHTML}</div>
  `;

  openModal('Project Manager', body);

  document.getElementById('pm-proj-name').oninput = e => {
    store.project.name = e.target.value;
  };

  document.getElementById('pm-save-btn').onclick = () => {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    const snapshot = store.exportToStrictJSON();
    const existingIdx = list.findIndex(item => item.id === snapshot.id);
    if (existingIdx >= 0) list[existingIdx] = snapshot;
    else list.push(snapshot);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    openProjectManagerModal();
  };

  document.getElementById('pm-new-btn').onclick = () => {
    store.project = store.createDefaultProject();
    store.ui.activeLayerId = store.project.layers[0].id;
    store.ui.selectedNoteIds.clear();
    audioEngine.syncAudioGraph();
    store.notify('project-loaded');
    closeModal();
  };

  document.querySelectorAll('[data-load-idx]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.loadIdx);
      store.importFromJSON(saved[idx]);
      audioEngine.syncAudioGraph();
      closeModal();
    };
  });

  document.querySelectorAll('[data-del-idx]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.delIdx);
      saved.splice(idx, 1);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      openProjectManagerModal();
    };
  });
}
