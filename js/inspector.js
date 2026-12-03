import { store, MIN_MIDI, MAX_MIDI, midiToName } from './state.js';

export class InspectorPanel {
  constructor() {
    this.sidebar = document.getElementById('inspector-sidebar');
    this.content = document.getElementById('inspector-content');
    this.activeTab = 'note';

    document.getElementById('btn-toggle-inspector').addEventListener('click', () => {
      this.sidebar.classList.toggle('collapsed');
    });
    document.getElementById('btn-close-inspector').addEventListener('click', () => {
      this.sidebar.classList.add('collapsed');
    });

    for (const btn of this.sidebar.querySelectorAll('.insp-tab')) {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab;
        this.sidebar.querySelectorAll('.insp-tab').forEach(b => b.classList.toggle('active', b === btn));
        this.render();
      });
    }
  }

  render() {
    if (this.activeTab === 'note') this._renderNoteTab();
    else if (this.activeTab === 'layers') this._renderLayersTab();
    else if (this.activeTab === 'sections') this._renderSectionsTab();
  }

  _renderNoteTab() {
    const selected = store.project.notes.filter(n => store.state.selectedNoteIds.has(n.id));
    if (!selected.length) {
      this.content.innerHTML = `<p class="empty-state">Select a note in the Timeline to inspect or assign its layer.</p>`;
      return;
    }

    const primary = selected[0];
    const layerOptions = store.project.layers
      .map(l => `<option value="${l.id}" ${l.id === primary.layerId ? 'selected' : ''}>${l.name}</option>`)
      .join('');

    this.content.innerHTML = `
      <div class="insp-card">
        <strong>${selected.length > 1 ? `${selected.length} Notes Selected` : `Note (${midiToName(primary.midi)})`}</strong>
        <div class="insp-row">
          <label>Pitch (MIDI)</label>
          <input id="insp-midi" type="number" min="${MIN_MIDI}" max="${MAX_MIDI}" value="${primary.midi}" />
        </div>
        <div class="insp-row">
          <label>Start Beat</label>
          <input id="insp-start" type="number" min="0" step="0.25" value="${primary.startBeat}" />
        </div>
        <div class="insp-row">
          <label>Duration</label>
          <input id="insp-dur" type="number" min="0.25" step="0.25" value="${primary.duration}" />
        </div>
        <div class="insp-row">
          <label>Velocity</label>
          <input id="insp-vel" type="number" min="0.1" max="1" step="0.05" value="${primary.velocity}" />
        </div>
        <div class="insp-row">
          <label>Note Layer</label>
          <select id="insp-layer">${layerOptions}</select>
        </div>
        <button id="insp-delete-note" class="text-btn" type="button">Delete Selected</button>
      </div>
    `;

    this.content.querySelector('#insp-midi').addEventListener('change', e => {
      const val = Math.max(MIN_MIDI, Math.min(MAX_MIDI, Number(e.target.value)));
      store.updateNotes(n => (n.midi = val));
    });
    this.content.querySelector('#insp-start').addEventListener('change', e => {
      const val = Math.max(0, Number(e.target.value));
      store.updateNotes(n => (n.startBeat = val));
    });
    this.content.querySelector('#insp-dur').addEventListener('change', e => {
      const val = Math.max(0.25, Number(e.target.value));
      store.updateNotes(n => (n.duration = val));
    });
    this.content.querySelector('#insp-vel').addEventListener('change', e => {
      const val = Math.max(0.1, Math.min(1, Number(e.target.value)));
      store.updateNotes(n => (n.velocity = val));
    });
    this.content.querySelector('#insp-layer').addEventListener('change', e => {
      store.updateNotes(n => (n.layerId = e.target.value));
    });
    this.content.querySelector('#insp-delete-note').addEventListener('click', () => {
      store.removeNotesByIds([...store.state.selectedNoteIds]);
    });
  }

  _renderLayersTab() {
    const effects = [
      ['none', 'No Effect (Grand Piano)'],
      ['reverb', 'Reverb'],
      ['delay', 'Delay'],
      ['acoustic', 'Acoustic'],
      ['saxophone', 'Saxophone']
    ];

    const cards = store.project.layers
      .map(
        layer => `
        <div class="insp-card" data-layer-id="${layer.id}">
          <div class="insp-row">
            <label>Name</label>
            <input class="layer-name" type="text" value="${layer.name}" />
          </div>
          <div class="insp-row">
            <label>Tone Effect</label>
            <select class="layer-effect">
              ${effects.map(([k, lbl]) => `<option value="${k}" ${layer.effect === k ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </div>
          ${store.project.layers.length > 1 ? `<button class="text-btn layer-del" type="button">Remove Layer</button>` : ''}
        </div>
      `
      )
      .join('');

    this.content.innerHTML = `
      <button id="btn-add-layer" class="text-btn primary-btn" type="button">+ Add Note Layer</button>
      ${cards}
    `;

    this.content.querySelector('#btn-add-layer').addEventListener('click', () => {
      store.addLayer(`Layer ${store.project.layers.length + 1}`, 'none');
    });

    for (const card of this.content.querySelectorAll('[data-layer-id]')) {
      const id = card.dataset.layerId;
      card.querySelector('.layer-name').addEventListener('change', e => {
        store.updateLayer(id, { name: e.target.value });
      });
      card.querySelector('.layer-effect').addEventListener('change', e => {
        store.updateLayer(id, { effect: e.target.value });
      });
      card.querySelector('.layer-del')?.addEventListener('click', () => {
        store.deleteLayer(id);
      });
    }
  }

  _renderSectionsTab() {
    const maxBars = store.project.bars;
    const cards = store.project.sections
      .map(
        sec => `
        <div class="insp-card" data-sec-id="${sec.id}">
          <div class="insp-row">
            <label>Section Name</label>
            <input class="sec-name" type="text" value="${sec.name}" />
          </div>
          <div class="insp-row">
            <label>Bar From</label>
            <input class="sec-from" type="number" min="1" max="${maxBars}" value="${sec.barFrom}" />
          </div>
          <div class="insp-row">
            <label>Bar To</label>
            <input class="sec-to" type="number" min="1" max="${maxBars}" value="${sec.barTo}" />
          </div>
          <button class="text-btn sec-del" type="button">Remove Section</button>
        </div>
      `
      )
      .join('');

    this.content.innerHTML = `
      <button id="btn-add-section" class="text-btn primary-btn" type="button">+ Add Bar Section</button>
      ${cards}
    `;

    this.content.querySelector('#btn-add-section').addEventListener('click', () => {
      store.addSection(`Section ${store.project.sections.length + 1}`, 1, Math.min(4, maxBars));
    });

    for (const card of this.content.querySelectorAll('[data-sec-id]')) {
      const id = card.dataset.secId;
      card.querySelector('.sec-name').addEventListener('change', e => {
        store.updateSection(id, { name: e.target.value });
      });
      card.querySelector('.sec-from').addEventListener('change', e => {
        store.updateSection(id, { barFrom: Math.max(1, Number(e.target.value)) });
      });
      card.querySelector('.sec-to').addEventListener('change', e => {
        store.updateSection(id, { barTo: Math.max(1, Number(e.target.value)) });
      });
      card.querySelector('.sec-del').addEventListener('click', () => {
        store.deleteSection(id);
      });
    }
  }
}
