import { store } from './state.js';
import { audioEngine } from './audioEngine.js';
import { Icons } from './icons.js';
import { TimelineView } from './timelineView.js';
import { openEffectsModal, openJsonModal, openProjectManagerModal } from './modals.js';

class App {
  constructor() {
    this.renderTopToolbar();
    this.bindViewTabs();
    this.timelineView = new TimelineView();

    store.subscribe((project, ui, reason) => {
      this.syncTopToolbarUI();
      if (reason === 'playhead') {
        this.timelineView.renderRuler();
        this.timelineView.renderGrid();
      } else {
        this.timelineView.resizeCanvases();
        this.timelineView.renderAll();
        this.timelineView.renderInspector();
      }
    });
  }

  renderTopToolbar() {
    const toolbar = document.getElementById('top-toolbar');
    const { project } = store;

    toolbar.innerHTML = `
      <div class="toolbar-group">
        <button class="icon-btn" id="tb-play-stop" title="Play / Stop (Space)">${Icons.play}</button>
        <button class="icon-btn" id="tb-return" title="Return to Start / Point A">${Icons.returnStart}</button>
        <button class="icon-btn" id="tb-loop" title="Toggle Loop">${Icons.loop}</button>
      </div>

      <div class="toolbar-group">
        <button class="toolbar-btn-labeled" id="tb-effects" title="Tones & Effects">${Icons.effects}<span>Effects</span></button>
      </div>

      <div class="toolbar-group">
        <div class="toolbar-field">
          <label for="tb-bars">Bars</label>
          <input type="number" id="tb-bars" min="1" max="512" step="0.5" value="${project.bars}">
        </div>
        <div class="toolbar-field">
          <label for="tb-bpm">BPM</label>
          <input type="number" id="tb-bpm" min="20" max="400" step="1" value="${project.bpm}">
        </div>
        <div class="toolbar-field">
          <label for="tb-beats">Beats/Bar</label>
          <input type="number" id="tb-beats" min="1" max="16" step="1" value="${project.beatsPerBar}">
        </div>
      </div>

      <div class="toolbar-group">
        <button class="toolbar-btn-labeled" id="tb-json" title="Import / Export JSON">${Icons.json}<span>JSON</span></button>
        <button class="toolbar-btn-labeled" id="tb-wav" title="Export WAV Audio">${Icons.wav}<span>Export WAV</span></button>
        <button class="toolbar-btn-labeled" id="tb-projects" title="Project Manager">${Icons.folder}<span>Projects</span></button>
        <button class="toolbar-btn-labeled danger" id="tb-clear" title="Clear All Notes">${Icons.trash}<span>Clear All</span></button>
      </div>
    `;

    document.getElementById('tb-play-stop').onclick = () => audioEngine.togglePlayStop();
    document.getElementById('tb-return').onclick = () => audioEngine.returnToStartWithoutStopping();
    document.getElementById('tb-loop').onclick = () => {
      store.ui.isLooping = !store.ui.isLooping;
      this.syncTopToolbarUI();
    };

    document.getElementById('tb-effects').onclick = () => openEffectsModal();
    document.getElementById('tb-json').onclick = () => openJsonModal();
    document.getElementById('tb-wav').onclick = () => audioEngine.exportWav();
    document.getElementById('tb-projects').onclick = () => openProjectManagerModal();

    document.getElementById('tb-clear').onclick = () => {
      if (confirm('Clear all notes from the current project?')) {
        if (store.ui.isPlaying) audioEngine.stopAndReturn();
        store.project.notes = [];
        store.ui.selectedNoteIds.clear();
        store.notify('notes');
      }
    };

    document.getElementById('tb-bars').oninput = e => {
      const val = parseFloat(e.target.value);
      if (val > 0) {
        store.project.bars = val;
        store.notify('settings');
      }
    };

    document.getElementById('tb-bpm').oninput = e => {
      const val = parseInt(e.target.value, 10);
      if (val >= 20 && val <= 400) {
        store.project.bpm = val;
        if (store.ui.isPlaying) {
          audioEngine.startTransportFrom(store.ui.rulerBeat);
        }
      }
    };

    document.getElementById('tb-beats').oninput = e => {
      const val = parseInt(e.target.value, 10);
      if (val >= 1 && val <= 16) {
        store.project.beatsPerBar = val;
        store.notify('settings');
      }
    };
  }

  syncTopToolbarUI() {
    const { project, ui } = store;
    const playBtn = document.getElementById('tb-play-stop');
    playBtn.innerHTML = ui.isPlaying ? Icons.stop : Icons.play;
    playBtn.classList.toggle('active', ui.isPlaying);

    document.getElementById('tb-loop').classList.toggle('active', ui.isLooping);
    document.getElementById('tb-bars').value = project.bars;
    document.getElementById('tb-bpm').value = project.bpm;
    document.getElementById('tb-beats').value = project.beatsPerBar;
  }

  bindViewTabs() {
    document.querySelectorAll('.view-tab').forEach(tab => {
      tab.onclick = () => {
        const target = tab.dataset.view;
        store.ui.activeView = target;

        document.querySelectorAll('.view-tab').forEach(t => t.classList.toggle('active', t.dataset.view === target));
        document.querySelectorAll('.view-container').forEach(v => v.classList.toggle('active', v.id === `view-${target}`));

        if (target === 'timeline') {
          this.timelineView.resizeCanvases();
          this.timelineView.renderAll();
        }
      };
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.musicStudioApp = new App();
});
