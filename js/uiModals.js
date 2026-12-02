import { state, notify } from './state.js';
import { audioEngine } from './audioEngine.js';

export class UIModals {
  constructor() {
    this.overlay = document.getElementById('modal-overlay');
    this.title = document.getElementById('modal-title');
    this.body = document.getElementById('modal-body');

    document.getElementById('btn-close-modal').addEventListener('click', () => this.close());
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });
  }

  open(title, html) {
    this.title.textContent = title;
    this.body.innerHTML = html;
    this.overlay.classList.remove('hidden');
  }

  close() {
    this.overlay.classList.add('hidden');
  }

  openEffectsModal() {
    const layer = state.layers.find(l => l.id === state.activeLayerId) || state.layers[0];
    const p = layer.effectParams;

    const html = `
      <div class="prop-field">
        <label>Active Layer: <strong>${layer.name}</strong></label>
        <select id="eff-type">
          <option value="none" ${layer.effectType === 'none' ? 'selected' : ''}>1. No Effect (Grand Piano)</option>
          <option value="reverb" ${layer.effectType === 'reverb' ? 'selected' : ''}>2. Reverb</option>
          <option value="delay" ${layer.effectType === 'delay' ? 'selected' : ''}>3. Delay</option>
          <option value="acoustic" ${layer.effectType === 'acoustic' ? 'selected' : ''}>4. Acoustic</option>
          <option value="saxophone" ${layer.effectType === 'saxophone' ? 'selected' : ''}>5. Saxophone</option>
        </select>
      </div>

      <label class="checkbox-row">
        <input type="checkbox" id="eff-enabled" ${p.enabled ? 'checked' : ''}>
        <span>Enable Effect Processing</span>
      </label>

      <div class="effect-card">
        <strong>Reverb Settings</strong>
        <div class="slider-row">
          <span>Decay (s)</span>
          <input type="range" id="sl-rev-decay" min="0.2" max="5" step="0.1" value="${p.reverbDecay}">
          <input type="number" id="num-rev-decay" min="0.2" max="5" step="0.1" value="${p.reverbDecay}">
        </div>
        <div class="slider-row">
          <span>Mix (Wet)</span>
          <input type="range" id="sl-rev-wet" min="0" max="1" step="0.05" value="${p.reverbWet}">
          <input type="number" id="num-rev-wet" min="0" max="1" step="0.05" value="${p.reverbWet}">
        </div>
      </div>

      <div class="effect-card">
        <strong>Delay Settings</strong>
        <div class="slider-row">
          <span>Time (s)</span>
          <input type="range" id="sl-del-time" min="0.05" max="1" step="0.05" value="${p.delayTime}">
          <input type="number" id="num-del-time" min="0.05" max="1" step="0.05" value="${p.delayTime}">
        </div>
        <div class="slider-row">
          <span>Feedback</span>
          <input type="range" id="sl-del-fb" min="0" max="0.85" step="0.05" value="${p.delayFeedback}">
          <input type="number" id="num-del-fb" min="0" max="0.85" step="0.05" value="${p.delayFeedback}">
        </div>
      </div>

      <div class="effect-card">
        <strong>Acoustic & Saxophone Settings</strong>
        <div class="slider-row">
          <span>Acoustic Hz</span>
          <input type="range" id="sl-ac-hz" min="400" max="6000" step="100" value="${p.acousticBrightness}">
          <input type="number" id="num-ac-hz" min="400" max="6000" step="100" value="${p.acousticBrightness}">
        </div>
        <div class="slider-row">
          <span>Sax Vibrato</span>
          <input type="range" id="sl-sax-vib" min="0" max="12" step="0.5" value="${p.saxVibrato}">
          <input type="number" id="num-sax-vib" min="0" max="12" step="0.5" value="${p.saxVibrato}">
        </div>
      </div>
    `;

    this.open('Layer Tone & Effects', html);

    const bindPair = (slId, numId, key) => {
      const sl = document.getElementById(slId);
      const num = document.getElementById(numId);
      const update = (val) => {
        const parsed = parseFloat(val);
        sl.value = parsed;
        num.value = parsed;
        p[key] = parsed;
        audioEngine.syncLayers();
      };
      sl.addEventListener('input', () => update(sl.value));
      num.addEventListener('change', () => update(num.value));
    };

    document.getElementById('eff-type').addEventListener('change', (e) => {
      layer.effectType = e.target.value;
      audioEngine.syncLayers();
      notify();
    });

    document.getElementById('eff-enabled').addEventListener('change', (e) => {
      p.enabled = e.target.checked;
      audioEngine.syncLayers();
    });

    bindPair('sl-rev-decay', 'num-rev-decay', 'reverbDecay');
    bindPair('sl-rev-wet', 'num-rev-wet', 'reverbWet');
    bindPair('sl-del-time', 'num-del-time', 'delayTime');
    bindPair('sl-del-fb', 'num-del-fb', 'delayFeedback');
    bindPair('sl-ac-hz', 'num-ac-hz', 'acousticBrightness');
    bindPair('sl-sax-vib', 'num-sax-vib', 'saxVibrato');
  }

  openJsonModal() {
    const exportData = JSON.stringify({
      projectName: state.projectName,
      bpm: state.bpm,
      bars: state.bars,
      layers: state.layers,
      sections: state.sections,
      notes: state.notes
    }, null, 2);

    this.open('Import / Export JSON', `
      <p>Copy your track JSON or paste valid project JSON below to load:</p>
      <textarea id="json-area" rows="10" style="width:100%; background:#121418; color:#f1f5f9; padding:8px; border-radius:6px;">${exportData}</textarea>
      <div class="row-inputs">
        <button id="btn-download-json" class="btn-small">Download .json</button>
        <button id="btn-load-json" class="btn-small" style="background:#3b82f6;">Load JSON</button>
      </div>
    `);

    document.getElementById('btn-download-json').addEventListener('click', () => {
      const blob = new Blob([exportData], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${state.projectName.replace(/\s+/g, '_')}.json`;
      a.click();
    });

    document.getElementById('btn-load-json').addEventListener('click', () => {
      try {
        const parsed = JSON.parse(document.getElementById('json-area').value);
        Object.assign(state, parsed);
        audioEngine.syncLayers();
        notify();
        this.close();
      } catch {
        alert('Invalid JSON format.');
      }
    });
  }

  openProjectManager() {
    const saved = JSON.parse(localStorage.getItem('music_studio_projects') || '{}');
    const names = Object.keys(saved);

    this.open('Project Manager', `
      <div class="prop-field">
        <label>Current Project Name</label>
        <input type="text" id="proj-name-input" value="${state.projectName}">
      </div>
      <button id="btn-save-proj" class="btn-small" style="background:#3b82f6;">Save to Browser Storage</button>
      <hr>
      <strong>Saved Projects</strong>
      <div class="list-box">
        ${names.length ? names.map(n => `
          <div class="list-item">
            <span>${n}</span>
            <button class="btn-small load-saved-btn" data-name="${n}">Open</button>
          </div>
        `).join('') : '<p class="muted-text">No saved projects yet.</p>'}
      </div>
    `);

    document.getElementById('btn-save-proj').addEventListener('click', () => {
      state.projectName = document.getElementById('proj-name-input').value.trim() || 'Untitled Track';
      saved[state.projectName] = {
        projectName: state.projectName,
        bpm: state.bpm,
        bars: state.bars,
        layers: state.layers,
        sections: state.sections,
        notes: state.notes
      };
      localStorage.setItem('music_studio_projects', JSON.stringify(saved));
      notify();
      this.openProjectManager();
    });

    this.body.querySelectorAll('.load-saved-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        Object.assign(state, saved[btn.dataset.name]);
        audioEngine.syncLayers();
        notify();
        this.close();
      });
    });
  }
}