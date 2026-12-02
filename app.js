class PocketDAW {
  constructor() {
    this.state = {
      bars: 8,
      bpm: 120,
      tool: 'draw', // draw, move, erase, select, pan
      isPlaying: false,
      loopEnabled: false,
      loopABEnabled: false,
      loopA: 1,
      loopB: 4,
      playheadBeat: 0,
      scrollX: 0,
      scrollY: 36 * 24, // Start around C4
      beatWidth: 48,
      rowHeight: 24,
      minMidi: 36, // C2
      maxMidi: 84, // C6
      activeLayerId: 'layer-1',
      selectedNoteIds: new Set(),
      clipboard: [],
      layers: [
        { id: 'layer-1', name: 'Grand Piano', color: '#3b82f6', preset: 'none', fxConfig: audioEngine.getDefaultEffectConfig('none'), muted: false }
      ],
      sections: [
        { id: 'sec-1', name: 'Intro', startBar: 1, endBar: 4, color: 'rgba(59, 130, 246, 0.12)' }
      ],
      notes: [
        { id: 'n1', midi: 60, start: 0, duration: 1, velocity: 0.8, layerId: 'layer-1' },
        { id: 'n2', midi: 64, start: 1, duration: 1, velocity: 0.8, layerId: 'layer-1' },
        { id: 'n3', midi: 67, start: 2, duration: 1, velocity: 0.8, layerId: 'layer-1' },
        { id: 'n4', midi: 72, start: 3, duration: 1, velocity: 0.85, layerId: 'layer-1' }
      ]
    };

    // Layout constants for frozen headers
    this.LABEL_W = 54;
    this.RULER_H = 38;

    // Pointer interaction state
    this.pointer = {
      active: false,
      mode: null,
      startX: 0,
      startY: 0,
      curX: 0,
      curY: 0,
      hoverMidi: -1,
      hoverBeat: -1,
      targetNote: null,
      initialNoteStarts: new Map()
    };

    this.canvas = document.getElementById('timeline-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.sheetRenderer = new MusicSheetRenderer(document.getElementById('sheet-container'));

    this.initUI();
    this.initCanvasEvents();
    this.initKeyboardShortcuts();
    this.resizeCanvas();
    this.syncAllViews();
    lucide.createIcons();
  }

  /* ---------------- INITIALIZATION & UI ---------------- */
  initUI() {
    window.addEventListener('resize', () => this.resizeCanvas());

    // View Switcher (Extensible for future views)
    document.getElementById('view-switcher').addEventListener('click', (e) => {
      const btn = e.target.closest('.view-tab');
      if (!btn) return;
      document.querySelectorAll('.view-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.view-container').forEach((v) => v.classList.remove('active'));
      btn.classList.add('active');
      const viewId = `view-${btn.dataset.view}`;
      document.getElementById(viewId)?.classList.add('active');
      if (btn.dataset.view === 'sheet') this.sheetRenderer.render(this.state);
      if (btn.dataset.view === 'timeline') this.resizeCanvas();
    });

    // Transport Controls
    document.getElementById('btn-play').addEventListener('click', () => this.togglePlay());
    document.getElementById('btn-loop').addEventListener('click', (e) => {
      this.state.loopEnabled = !this.state.loopEnabled;
      e.currentTarget.classList.toggle('active', this.state.loopEnabled);
    });

    document.getElementById('input-bars').addEventListener('change', (e) => {
      this.state.bars = Math.max(1, Math.min(64, parseInt(e.target.value, 10) || 8));
      this.syncAllViews();
    });

    document.getElementById('input-bpm').addEventListener('change', (e) => {
      this.state.bpm = Math.max(40, Math.min(240, parseInt(e.target.value, 10) || 120));
      if (this.state.isPlaying) Tone.Transport.bpm.value = this.state.bpm;
    });

    // Floating Tools
    document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => this.setTool(btn.dataset.tool));
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => this.zoomHorizontal(1.25));
    document.getElementById('btn-zoom-out').addEventListener('click', () => this.zoomHorizontal(0.8));
    document.getElementById('btn-copy').addEventListener('click', () => this.copySelected());
    document.getElementById('btn-paste').addEventListener('click', () => this.pasteClipboard());

    // Collapsible Inspector
    const inspector = document.getElementById('inspector-sidebar');
    document.getElementById('btn-toggle-inspector').addEventListener('click', () => inspector.classList.toggle('collapsed'));
    document.getElementById('btn-close-inspector').addEventListener('click', () => inspector.classList.add('collapsed'));

    // Note Property Edits
    ['prop-start', 'prop-duration', 'prop-velocity', 'prop-layer'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => this.applyInspectorNoteEdits());
    });

    // A-B Loop Isolation
    document.getElementById('loop-a').addEventListener('change', (e) => {
      this.state.loopA = Math.max(1, Math.min(this.state.bars, parseInt(e.target.value, 10) || 1));
      this.renderTimeline();
    });
    document.getElementById('loop-b').addEventListener('change', (e) => {
      this.state.loopB = Math.max(this.state.loopA, Math.min(this.state.bars, parseInt(e.target.value, 10) || 4));
      this.renderTimeline();
    });
    document.getElementById('loop-ab-enabled').addEventListener('change', (e) => {
      this.state.loopABEnabled = e.target.checked;
      this.renderTimeline();
    });

    // Layers & Sections
    document.getElementById('btn-add-layer').addEventListener('click', () => this.addLayer());
    document.getElementById('btn-add-section').addEventListener('click', () => this.addSection());

    // Modals & Clear All
    this.initModals();
    document.getElementById('btn-clear').addEventListener('click', () => {
      if (confirm('Clear all notes in the current project?')) {
        this.state.notes = [];
        this.state.selectedNoteIds.clear();
        this.syncAllViews();
      }
    });
  }

  initModals() {
    document.querySelectorAll('.close-modal').forEach((btn) => {
      btn.addEventListener('click', () => btn.closest('.modal').classList.add('hidden'));
    });

    // Effects Modal
    document.getElementById('btn-effects').addEventListener('click', () => {
      this.populateEffectsModal();
      document.getElementById('modal-effects').classList.remove('hidden');
    });

    document.getElementById('fx-layer-select').addEventListener('change', () => this.populateEffectsModal(true));
    document.getElementById('fx-preset-select').addEventListener('change', (e) => {
      const layer = this.getSelectedFxLayer();
      layer.preset = e.target.value;
      layer.fxConfig = audioEngine.getDefaultEffectConfig(layer.preset);
      audioEngine.buildLayerChain(layer);
      this.renderFxSliders(layer);
      this.renderLayersList();
    });

    // JSON Import/Export Modal
    document.getElementById('btn-json').addEventListener('click', () => {
      const exportData = {
        bars: this.state.bars,
        bpm: this.state.bpm,
        layers: this.state.layers,
        sections: this.state.sections,
        notes: this.state.notes
      };
      document.getElementById('json-textarea').value = JSON.stringify(exportData, null, 2);
      document.getElementById('modal-json').classList.remove('hidden');
    });

    document.getElementById('btn-export-json').addEventListener('click', () => {
      const blob = new Blob([document.getElementById('json-textarea').value], { type: 'application/json' });
      this.triggerDownload(blob, 'pocketdaw-project.json');
    });

    document.getElementById('btn-import-json').addEventListener('click', () => {
      try {
        const parsed = JSON.parse(document.getElementById('json-textarea').value);
        Object.assign(this.state, {
          bars: parsed.bars || 8,
          bpm: parsed.bpm || 120,
          layers: parsed.layers || this.state.layers,
          sections: parsed.sections || [],
          notes: parsed.notes || []
        });
        document.getElementById('input-bars').value = this.state.bars;
        document.getElementById('input-bpm').value = this.state.bpm;
        this.state.layers.forEach((l) => audioEngine.buildLayerChain(l));
        document.getElementById('modal-json').classList.add('hidden');
        this.syncAllViews();
      } catch {
        alert('Invalid JSON format.');
      }
    });

    // Export WAV
    document.getElementById('btn-wav').addEventListener('click', async () => {
      const btn = document.getElementById('btn-wav');
      btn.style.opacity = '0.5';
      const blob = await audioEngine.renderWav(this.state);
      this.triggerDownload(blob, 'pocketdaw-mix.wav');
      btn.style.opacity = '1';
    });

    // Project Manager
    document.getElementById('btn-projects').addEventListener('click', () => {
      this.renderSavedProjects();
      document.getElementById('modal-projects').classList.remove('hidden');
    });

    document.getElementById('btn-save-project').addEventListener('click', () => {
      const name = document.getElementById('project-name-input').value.trim() || `Song ${Date.now()}`;
      const projects = JSON.parse(localStorage.getItem('pocketdaw_projects') || '{}');
      projects[name] = {
        bars: this.state.bars,
        bpm: this.state.bpm,
        layers: this.state.layers,
        sections: this.state.sections,
        notes: this.state.notes
      };
      localStorage.setItem('pocketdaw_projects', JSON.stringify(projects));
      this.renderSavedProjects();
    });
  }

  triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  /* ---------------- EFFECTS CONFIGURATION ---------------- */
  getSelectedFxLayer() {
    const id = document.getElementById('fx-layer-select').value || this.state.activeLayerId;
    return this.state.layers.find((l) => l.id === id) || this.state.layers[0];
  }

  populateEffectsModal(keepLayerSelection = false) {
    const select = document.getElementById('fx-layer-select');
    if (!keepLayerSelection) {
      select.innerHTML = this.state.layers.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
      select.value = this.state.activeLayerId;
    }
    const layer = this.getSelectedFxLayer();
    document.getElementById('fx-preset-select').value = layer.preset;
    this.renderFxSliders(layer);
  }

  renderFxSliders(layer) {
    const container = document.getElementById('fx-controls-container');
    container.innerHTML = '';
    const cfg = layer.fxConfig;

    Object.entries(cfg).forEach(([key, val]) => {
      const wrapper = document.createElement('label');
      wrapper.textContent = key.replace(/([A-Z])/g, ' $1').toUpperCase();

      if (typeof val === 'boolean') {
        wrapper.className = 'checkbox-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = val;
        cb.addEventListener('change', () => {
          cfg[key] = cb.checked;
          audioEngine.buildLayerChain(layer);
        });
        wrapper.prepend(cb);
      } else {
        const row = document.createElement('div');
        row.className = 'fx-control-row';
        const max = key.includes('Filter') ? 4000 : key.includes('Rate') ? 15 : key.includes('decay') ? 8 : 1;
        const step = max > 10 ? 50 : 0.05;

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = 0;
        slider.max = max;
        slider.step = step;
        slider.value = val;

        const num = document.createElement('input');
        num.type = 'number';
        num.min = 0;
        num.max = max;
        num.step = step;
        num.value = val;

        const sync = (newVal) => {
          const parsed = parseFloat(newVal) || 0;
          cfg[key] = parsed;
          slider.value = parsed;
          num.value = parsed;
          audioEngine.buildLayerChain(layer);
        };

        slider.addEventListener('input', () => sync(slider.value));
        num.addEventListener('change', () => sync(num.value));
        row.append(slider, num);
        wrapper.appendChild(row);
      }
      container.appendChild(wrapper);
    });
  }

  /* ---------------- PLAYBACK & TRANSPORT ---------------- */
  async togglePlay() {
    await audioEngine.init();
    const btn = document.getElementById('btn-play');

    if (this.state.isPlaying) {
      this.state.isPlaying = false;
      Tone.Transport.stop();
      cancelAnimationFrame(this.playAnimFrame);
      btn.innerHTML = '<i data-lucide="play"></i>';
      lucide.createIcons();
      this.renderTimeline();
      return;
    }

    this.state.layers.forEach((l) => audioEngine.buildLayerChain(l));
    this.state.isPlaying = true;
    btn.innerHTML = '<i data-lucide="square"></i>';
    lucide.createIcons();

    const startBeat = this.state.loopABEnabled ? (this.state.loopA - 1) * 4 : this.state.playheadBeat;
    const endBeat = this.state.loopABEnabled ? this.state.loopB * 4 : this.state.bars * 4;
    this.state.playheadBeat = startBeat;

    let lastTime = performance.now();
    const scheduledNotes = new Set();

    const stepPlayback = (now) => {
      if (!this.state.isPlaying) return;
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const beatsElapsed = dt * (this.state.bpm / 60);
      const prevBeat = this.state.playheadBeat;
      this.state.playheadBeat += beatsElapsed;

      // Trigger notes crossing the playhead
      this.state.notes.forEach((note) => {
        const uid = `${note.id}-${Math.floor(prevBeat / 0.05)}`;
        if (note.start >= prevBeat && note.start < this.state.playheadBeat && !scheduledNotes.has(note.id)) {
          scheduledNotes.add(note.id);
          const layer = this.state.layers.find((l) => l.id === note.layerId);
          if (layer && !layer.muted) {
            const node = audioEngine.layerNodes.get(layer.id);
            const durSec = note.duration * (60 / this.state.bpm);
            node?.synth.triggerAttackRelease(Tone.Frequency(note.midi, 'midi').toFrequency(), durSec, undefined, note.velocity);
          }
        }
      });

      if (this.state.playheadBeat >= endBeat) {
        if (this.state.loopEnabled || this.state.loopABEnabled) {
          this.state.playheadBeat = startBeat;
          scheduledNotes.clear();
        } else {
          this.togglePlay();
          return;
        }
      }

      this.renderTimeline();
      this.playAnimFrame = requestAnimationFrame(stepPlayback);
    };

    this.playAnimFrame = requestAnimationFrame(stepPlayback);
  }

  /* ---------------- TIMELINE INTERACTION & WHEEL ---------------- */
  resizeCanvas() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.renderTimeline();
  }

  setTool(tool) {
    this.state.tool = tool;
    document.querySelectorAll('.tool-btn[data-tool]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === tool);
    });
  }

  zoomHorizontal(factor) {
    this.state.beatWidth = Math.max(20, Math.min(140, this.state.beatWidth * factor));
    this.renderTimeline();
  }

  screenToGrid(x, y) {
    const beat = Math.max(0, (x - this.LABEL_W + this.state.scrollX) / this.state.beatWidth);
    const snappedBeat = Math.floor(beat * 4) / 4; // 1/16th note snap
    const rowIndex = Math.floor((y - this.RULER_H + this.state.scrollY) / this.state.rowHeight);
    const midi = this.state.maxMidi - rowIndex;
    return { beat, snappedBeat, midi };
  }

  findNoteAt(beat, midi) {
    return this.state.notes.find(
      (n) => n.midi === midi && beat >= n.start && beat <= n.start + n.duration
    );
  }

  initCanvasEvents() {
    // Mouse Wheel: Vertical default, Shift+Wheel horizontal, Alt+Wheel zoom
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.altKey) {
        this.zoomHorizontal(e.deltaY < 0 ? 1.12 : 0.88);
      } else if (e.shiftKey) {
        this.state.scrollX = Math.max(0, this.state.scrollX + e.deltaY);
      } else {
        const maxScrollY = (this.state.maxMidi - this.state.minMidi + 1) * this.state.rowHeight - 200;
        this.state.scrollY = Math.max(0, Math.min(maxScrollY, this.state.scrollY + e.deltaY));
      }
      this.renderTimeline();
    }, { passive: false });

    // Unified Pointer Events (Mobile Touch + Mouse)
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      this.pointer.active = true;
      this.pointer.startX = x;
      this.pointer.startY = y;
      this.pointer.curX = x;
      this.pointer.curY = y;

      // 1. Clicking Timeline Ruler places playback start position
      if (y <= this.RULER_H && x > this.LABEL_W) {
        const { snappedBeat } = this.screenToGrid(x, y);
        this.state.playheadBeat = Math.min(this.state.bars * 4, snappedBeat);
        this.pointer.mode = 'ruler';
        this.renderTimeline();
        return;
      }

      if (x <= this.LABEL_W) return;

      const { beat, snappedBeat, midi } = this.screenToGrid(x, y);
      const hitNote = this.findNoteAt(beat, midi);

      if (this.state.tool === 'pan') {
        this.pointer.mode = 'pan';
      } else if (this.state.tool === 'draw') {
        if (hitNote) {
          this.selectSingleNote(hitNote);
        } else if (midi >= this.state.minMidi && midi <= this.state.maxMidi) {
          const newNote = {
            id: `note-${Date.now()}`,
            midi,
            start: snappedBeat,
            duration: 1,
            velocity: 0.8,
            layerId: this.state.activeLayerId
          };
          this.state.notes.push(newNote);
          this.selectSingleNote(newNote);
          const layer = this.state.layers.find((l) => l.id === newNote.layerId);
          if (layer) audioEngine.previewNote(midi, layer);
          this.pointer.mode = 'draw-resize';
          this.pointer.targetNote = newNote;
          this.syncAllViews();
        }
      } else if (this.state.tool === 'erase') {
        this.pointer.mode = 'erase';
        if (hitNote) {
          this.state.notes = this.state.notes.filter((n) => n.id !== hitNote.id);
          this.state.selectedNoteIds.delete(hitNote.id);
          this.syncAllViews();
        }
      } else if (this.state.tool === 'move') {
        if (hitNote) {
          if (!this.state.selectedNoteIds.has(hitNote.id)) this.selectSingleNote(hitNote);
          this.pointer.mode = 'move';
          this.pointer.targetNote = hitNote;
          this.pointer.initialNoteStarts.clear();
          this.state.notes.forEach((n) => {
            if (this.state.selectedNoteIds.has(n.id)) {
              this.pointer.initialNoteStarts.set(n.id, { start: n.start, midi: n.midi });
            }
          });
        }
      } else if (this.state.tool === 'select') {
        if (hitNote) {
          this.selectSingleNote(hitNote);
        } else {
          this.state.selectedNoteIds.clear();
          this.pointer.mode = 'marquee';
          this.updateInspectorPanel();
        }
      }
      this.renderTimeline();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      // Update row & column highlighting
      const gridPos = this.screenToGrid(x, y);
      this.pointer.hoverMidi = gridPos.midi;
      this.pointer.hoverBeat = Math.floor(gridPos.beat);

      if (!this.pointer.active) {
        this.renderTimeline();
        return;
      }

      const dx = x - this.pointer.curX;
      const dy = y - this.pointer.curY;
      this.pointer.curX = x;
      this.pointer.curY = y;

      if (this.pointer.mode === 'ruler') {
        this.state.playheadBeat = Math.max(0, Math.min(this.state.bars * 4, gridPos.snappedBeat));
      } else if (this.pointer.mode === 'pan') {
        this.state.scrollX = Math.max(0, this.state.scrollX - dx);
        this.state.scrollY = Math.max(0, this.state.scrollY - dy);
      } else if (this.pointer.mode === 'draw-resize' && this.pointer.targetNote) {
        const dur = Math.max(0.25, gridPos.snappedBeat - this.pointer.targetNote.start + 0.25);
        this.pointer.targetNote.duration = dur;
        this.syncAllViews();
      } else if (this.pointer.mode === 'erase') {
        const hit = this.findNoteAt(gridPos.beat, gridPos.midi);
        if (hit) {
          this.state.notes = this.state.notes.filter((n) => n.id !== hit.id);
          this.syncAllViews();
        }
      } else if (this.pointer.mode === 'move') {
        const beatDelta = Math.round(((x - this.pointer.startX) / this.state.beatWidth) * 4) / 4;
        const midiDelta = -Math.round((y - this.pointer.startY) / this.state.rowHeight);
        this.state.notes.forEach((n) => {
          const orig = this.pointer.initialNoteStarts.get(n.id);
          if (orig) {
            n.start = Math.max(0, orig.start + beatDelta);
            n.midi = Math.max(this.state.minMidi, Math.min(this.state.maxMidi, orig.midi + midiDelta));
          }
        });
        this.syncAllViews();
      } else if (this.pointer.mode === 'marquee') {
        this.selectNotesInMarquee();
      }

      this.renderTimeline();
    });

    const endPointer = () => {
      this.pointer.active = false;
      this.pointer.mode = null;
      this.renderTimeline();
    };
    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);
  }

  selectNotesInMarquee() {
    const x1 = Math.min(this.pointer.startX, this.pointer.curX);
    const x2 = Math.max(this.pointer.startX, this.pointer.curX);
    const y1 = Math.min(this.pointer.startY, this.pointer.curY);
    const y2 = Math.max(this.pointer.startY, this.pointer.curY);

    const startGrid = this.screenToGrid(x1, y1);
    const endGrid = this.screenToGrid(x2, y2);

    this.state.selectedNoteIds.clear();
    this.state.notes.forEach((n) => {
      const overlapsBeat = n.start + n.duration >= startGrid.beat && n.start <= endGrid.beat;
      const overlapsMidi = n.midi <= startGrid.midi && n.midi >= endGrid.midi;
      if (overlapsBeat && overlapsMidi) this.state.selectedNoteIds.add(n.id);
    });
    this.updateInspectorPanel();
  }

  selectSingleNote(note) {
    this.state.selectedNoteIds.clear();
    this.state.selectedNoteIds.add(note.id);
    this.updateInspectorPanel();
  }

  /* ---------------- COPY, PASTE & KEYBOARD BINDINGS ---------------- */
  copySelected() {
    this.state.clipboard = this.state.notes
      .filter((n) => this.state.selectedNoteIds.has(n.id))
      .map((n) => ({ ...n }));
  }

  pasteClipboard() {
    if (!this.state.clipboard.length) return;
    const minStart = Math.min(...this.state.clipboard.map((n) => n.start));
    const offset = this.state.playheadBeat - minStart;
    this.state.selectedNoteIds.clear();

    this.state.clipboard.forEach((item, idx) => {
      const copy = {
        ...item,
        id: `note-${Date.now()}-${idx}`,
        start: Math.max(0, item.start + offset)
      };
      this.state.notes.push(copy);
      this.state.selectedNoteIds.add(copy.id);
    });
    this.syncAllViews();
  }

  initKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

      if (e.code === 'Space') { e.preventDefault(); this.togglePlay(); }
      else if (e.key.toLowerCase() === 'd') this.setTool('draw');
      else if (e.key.toLowerCase() === 'm') this.setTool('move');
      else if (e.key.toLowerCase() === 'e') this.setTool('erase');
      else if (e.key.toLowerCase() === 's') this.setTool('select');
      else if (e.key.toLowerCase() === 'h') this.setTool('pan');
      else if (e.key === '=' || e.key === '+') this.zoomHorizontal(1.25);
      else if (e.key === '-') this.zoomHorizontal(0.8);
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') this.copySelected();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') this.pasteClipboard();
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        this.state.notes = this.state.notes.filter((n) => !this.state.selectedNoteIds.has(n.id));
        this.state.selectedNoteIds.clear();
        this.syncAllViews();
      }
    });
  }

  /* ---------------- CANVAS RENDERER ---------------- */
  midiName(midi) {
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    return `${names[midi % 12]}${Math.floor(midi / 12) - 1}`;
  }

  renderTimeline() {
    const ctx = this.ctx;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);

    const totalBeats = this.state.bars * 4;
    const totalRows = this.state.maxMidi - this.state.minMidi + 1;

    // 1. Grid Background & Row/Column Highlighting
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.LABEL_W, this.RULER_H, w - this.LABEL_W, h - this.RULER_H);
    ctx.clip();

    // Draw Bar Sections Background
    this.state.sections.forEach((sec) => {
      const sx = this.LABEL_W + (sec.startBar - 1) * 4 * this.state.beatWidth - this.state.scrollX;
      const sw = (sec.endBar - sec.startBar + 1) * 4 * this.state.beatWidth;
      ctx.fillStyle = sec.color;
      ctx.fillRect(sx, this.RULER_H, sw, h - this.RULER_H);
    });

    // Rows (Pitch lanes + active row highlight)
    for (let r = 0; r < totalRows; r++) {
      const midi = this.state.maxMidi - r;
      const y = this.RULER_H + r * this.state.rowHeight - this.state.scrollY;
      if (y + this.state.rowHeight < this.RULER_H || y > h) continue;

      const isBlackKey = [1, 3, 6, 8, 10].includes(midi % 12);
      ctx.fillStyle = isBlackKey ? '#151820' : '#1b1f29';
      ctx.fillRect(this.LABEL_W, y, w - this.LABEL_W, this.state.rowHeight);

      // Row Highlight
      if (midi === this.pointer.hoverMidi) {
        ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
        ctx.fillRect(this.LABEL_W, y, w - this.LABEL_W, this.state.rowHeight);
      }

      ctx.strokeStyle = '#262b36';
      ctx.beginPath();
      ctx.moveTo(this.LABEL_W, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Columns (Beats & Bars + active column highlight)
    for (let b = 0; b <= totalBeats; b++) {
      const x = this.LABEL_W + b * this.state.beatWidth - this.state.scrollX;
      if (x < this.LABEL_W || x > w) continue;

      if (b === this.pointer.hoverBeat) {
        ctx.fillStyle = 'rgba(59, 130, 246, 0.12)';
        ctx.fillRect(x, this.RULER_H, this.state.beatWidth, h - this.RULER_H);
      }

      ctx.strokeStyle = b % 4 === 0 ? '#475569' : '#262b36';
      ctx.lineWidth = b % 4 === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, this.RULER_H);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    // A-B Loop Isolation Shading
    if (this.state.loopABEnabled) {
      const ax = this.LABEL_W + (this.state.loopA - 1) * 4 * this.state.beatWidth - this.state.scrollX;
      const bx = this.LABEL_W + this.state.loopB * 4 * this.state.beatWidth - this.state.scrollX;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
      ctx.fillRect(ax, this.RULER_H, bx - ax, h - this.RULER_H);
    }

    // 2. Render Notes
    this.state.notes.forEach((note) => {
      const layer = this.state.layers.find((l) => l.id === note.layerId);
      const nx = this.LABEL_W + note.start * this.state.beatWidth - this.state.scrollX;
      const nw = Math.max(8, note.duration * this.state.beatWidth - 2);
      const ny = this.RULER_H + (this.state.maxMidi - note.midi) * this.state.rowHeight - this.state.scrollY + 2;
      const nh = this.state.rowHeight - 4;

      ctx.fillStyle = layer ? layer.color : '#3b82f6';
      ctx.globalAlpha = layer?.muted ? 0.35 : 1;
      ctx.beginPath();
      ctx.roundRect(nx, ny, nw, nh, 4);
      ctx.fill();

      if (this.state.selectedNoteIds.has(note.id)) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });

    // Marquee Selection Box
    if (this.pointer.active && this.pointer.mode === 'marquee') {
      ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
      ctx.strokeStyle = '#3b82f6';
      ctx.fillRect(this.pointer.startX, this.pointer.startY, this.pointer.curX - this.pointer.startX, this.pointer.curY - this.pointer.startY);
      ctx.strokeRect(this.pointer.startX, this.pointer.startY, this.pointer.curX - this.pointer.startX, this.pointer.curY - this.pointer.startY);
    }

    // Playhead Vertical Line
    const playX = this.LABEL_W + this.state.playheadBeat * this.state.beatWidth - this.state.scrollX;
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(playX, this.RULER_H);
    ctx.lineTo(playX, h);
    ctx.stroke();
    ctx.restore();

    // 3. Frozen Left Note Labels
    ctx.fillStyle = '#1a1d24';
    ctx.fillRect(0, this.RULER_H, this.LABEL_W, h - this.RULER_H);
    ctx.font = '11px system-ui';
    ctx.textAlign = 'right';
    for (let r = 0; r < totalRows; r++) {
      const midi = this.state.maxMidi - r;
      const y = this.RULER_H + r * this.state.rowHeight - this.state.scrollY;
      if (y + this.state.rowHeight < this.RULER_H || y > h) continue;
      ctx.fillStyle = midi % 12 === 0 ? '#f8fafc' : '#94a3b8';
      ctx.fillText(this.midiName(midi), this.LABEL_W - 8, y + this.state.rowHeight * 0.68);
    }

    // 4. Frozen Top Beat & Bar Ruler
    ctx.fillStyle = '#1a1d24';
    ctx.fillRect(this.LABEL_W, 0, w - this.LABEL_W, this.RULER_H);
    ctx.textAlign = 'left';
    for (let b = 0; b < totalBeats; b++) {
      const x = this.LABEL_W + b * this.state.beatWidth - this.state.scrollX;
      if (x < this.LABEL_W - 20 || x > w) continue;
      if (b % 4 === 0) {
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 12px system-ui';
        ctx.fillText(`Bar ${b / 4 + 1}`, x + 4, 15);
      }
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px system-ui';
      ctx.fillText(`${(b % 4) + 1}`, x + 4, 31);
    }

    // Playhead Marker Triangle on Ruler
    if (playX >= this.LABEL_W) {
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.moveTo(playX - 6, 0);
      ctx.lineTo(playX + 6, 0);
      ctx.lineTo(playX, 12);
      ctx.fill();
    }

    // Top-Left Corner Box
    ctx.fillStyle = '#111318';
    ctx.fillRect(0, 0, this.LABEL_W, this.RULER_H);
  }

  /* ---------------- INSPECTOR, LAYERS & SECTIONS ---------------- */
  updateInspectorPanel() {
    const emptyEl = document.getElementById('note-props-empty');
    const formEl = document.getElementById('note-props-form');

    if (this.state.selectedNoteIds.size !== 1) {
      emptyEl.classList.remove('hidden');
      formEl.classList.add('hidden');
      return;
    }

    const noteId = [...this.state.selectedNoteIds][0];
    const note = this.state.notes.find((n) => n.id === noteId);
    if (!note) return;

    emptyEl.classList.add('hidden');
    formEl.classList.remove('hidden');

    document.getElementById('prop-pitch').value = `${this.midiName(note.midi)} (${note.midi})`;
    document.getElementById('prop-start').value = note.start;
    document.getElementById('prop-duration').value = note.duration;
    document.getElementById('prop-velocity').value = note.velocity;

    const layerSel = document.getElementById('prop-layer');
    layerSel.innerHTML = this.state.layers.map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
    layerSel.value = note.layerId;
  }

  applyInspectorNoteEdits() {
    if (this.state.selectedNoteIds.size !== 1) return;
    const noteId = [...this.state.selectedNoteIds][0];
    const note = this.state.notes.find((n) => n.id === noteId);
    if (!note) return;

    note.start = Math.max(0, parseFloat(document.getElementById('prop-start').value) || 0);
    note.duration = Math.max(0.25, parseFloat(document.getElementById('prop-duration').value) || 0.25);
    note.velocity = parseFloat(document.getElementById('prop-velocity').value) || 0.8;
    note.layerId = document.getElementById('prop-layer').value;
    this.syncAllViews();
  }

  addLayer() {
    const palette = ['#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
    const idx = this.state.layers.length;
    const newLayer = {
      id: `layer-${Date.now()}`,
      name: `Layer ${idx + 1}`,
      color: palette[idx % palette.length],
      preset: 'none',
      fxConfig: audioEngine.getDefaultEffectConfig('none'),
      muted: false
    };
    this.state.layers.push(newLayer);
    this.state.activeLayerId = newLayer.id;
    this.renderLayersList();
  }

  renderLayersList() {
    const list = document.getElementById('layers-list');
    list.innerHTML = '';
    this.state.layers.forEach((layer) => {
      const item = document.createElement('div');
      item.className = `list-item ${layer.id === this.state.activeLayerId ? 'active' : ''}`;
      item.innerHTML = `
        <span style="display:flex;align-items:center;gap:6px;">
          <i style="width:10px;height:10px;border-radius:50%;background:${layer.color};display:inline-block;"></i>
          <strong>${layer.name}</strong> <small class="muted">(${layer.preset})</small>
        </span>
        <button class="btn-mini mute-btn">${layer.muted ? 'Unmute' : 'Mute'}</button>
      `;
      item.addEventListener('click', (e) => {
        if (e.target.classList.contains('mute-btn')) {
          layer.muted = !layer.muted;
          this.renderLayersList();
          return;
        }
        this.state.activeLayerId = layer.id;
        this.renderLayersList();
      });
      list.appendChild(item);
    });
  }

  addSection() {
    const name = prompt('Section Name (e.g., Verse, Chorus):', 'Verse');
    if (!name) return;
    const startBar = parseInt(prompt('Start Bar:', '1'), 10) || 1;
    const endBar = parseInt(prompt('End Bar:', String(Math.min(this.state.bars, startBar + 3))), 10) || startBar;
    this.state.sections.push({
      id: `sec-${Date.now()}`,
      name,
      startBar,
      endBar,
      color: 'rgba(16, 185, 129, 0.12)'
    });
    this.syncAllViews();
  }

  renderSectionsList() {
    const list = document.getElementById('sections-list');
    list.innerHTML = '';
    this.state.sections.forEach((sec) => {
      const item = document.createElement('div');
      item.className = 'list-item';
      item.innerHTML = `<span><strong>${sec.name}</strong> (Bars ${sec.startBar}–${sec.endBar})</span>`;
      item.addEventListener('click', () => {
        // Jump playhead to section start
        this.state.playheadBeat = (sec.startBar - 1) * 4;
        this.renderTimeline();
      });
      list.appendChild(item);
    });
  }

  renderSavedProjects() {
    const list = document.getElementById('saved-projects-list');
    const projects = JSON.parse(localStorage.getItem('pocketdaw_projects') || '{}');
    list.innerHTML = '';
    Object.keys(projects).forEach((name) => {
      const item = document.createElement('div');
      item.className = 'list-item';
      item.innerHTML = `<span>${name}</span><button class="btn-mini">Load</button>`;
      item.addEventListener('click', () => {
        Object.assign(this.state, projects[name]);
        document.getElementById('input-bars').value = this.state.bars;
        document.getElementById('input-bpm').value = this.state.bpm;
        document.getElementById('modal-projects').classList.add('hidden');
        this.syncAllViews();
      });
      list.appendChild(item);
    });
  }

  syncAllViews() {
    this.renderTimeline();
    this.updateInspectorPanel();
    this.renderLayersList();
    this.renderSectionsList();
    if (document.getElementById('view-sheet').classList.contains('active')) {
      this.sheetRenderer.render(this.state);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.daw = new PocketDAW();
});