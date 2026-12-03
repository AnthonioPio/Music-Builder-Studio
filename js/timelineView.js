import { store, EFFECT_TYPES, uid } from './state.js';
import { audioEngine } from './audioEngine.js';
import { Icons } from './icons.js';

const MIN_MIDI = 24; // C1 (7 octaves: C1=24 to B7=107)
const MAX_MIDI = 107;
const TOTAL_KEYS = MAX_MIDI - MIN_MIDI + 1;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function midiToName(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[midi % 12]}${octave}`;
}

function isBlackKey(midi) {
  return [1, 3, 6, 8, 10].includes(midi % 12);
}

export class TimelineView {
  constructor() {
    this.rulerContainer = document.getElementById('ruler-scroll-container');
    this.pianoContainer = document.getElementById('piano-scroll-container');
    this.gridContainer = document.getElementById('grid-scroll-container');

    this.rulerCanvas = document.getElementById('ruler-canvas');
    this.pianoCanvas = document.getElementById('piano-canvas');
    this.gridCanvas = document.getElementById('grid-canvas');

    this.rulerCtx = this.rulerCanvas.getContext('2d');
    this.pianoCtx = this.pianoCanvas.getContext('2d');
    this.gridCtx = this.gridCanvas.getContext('2d');

    this.pointerState = null;
    this.marquee = null;
    this.lastTapTime = 0;

    this.initFloatingToolbar();
    this.initInspectorToggle();
    this.bindEvents();
    this.resizeCanvases();
    this.renderInspector();
    this.renderAll();
  }

  initFloatingToolbar() {
    const bar = document.getElementById('floating-toolbar');
    const tools = [
      { id: 'draw', icon: Icons.draw, title: 'Draw Note (1 / D)' },
      { id: 'move', icon: Icons.move, title: 'Move Note (2 / M)' },
      { id: 'erase', icon: Icons.erase, title: 'Erase Note (3 / E)' },
      { id: 'select', icon: Icons.select, title: 'Select Notes (4 / S)' },
      { id: 'pan', icon: Icons.pan, title: 'Pan View (5 / H)' }
    ];

    bar.innerHTML = `
      ${tools.map(t => `<button class="icon-btn" data-tool="${t.id}" title="${t.title}">${t.icon}</button>`).join('')}
      <div class="divider"></div>
      <button class="icon-btn" id="ft-zoom-out" title="Zoom Out Horizontal (-)">${Icons.zoomOut}</button>
      <button class="icon-btn" id="ft-zoom-in" title="Zoom In Horizontal (+)">${Icons.zoomIn}</button>
      <div class="divider"></div>
      <button class="icon-btn" id="ft-copy" title="Copy Selected Notes (Ctrl+C)">${Icons.copy}</button>
      <button class="icon-btn" id="ft-paste" title="Paste Notes at Ruler (Ctrl+V)">${Icons.paste}</button>
    `;

    bar.querySelectorAll('[data-tool]').forEach(btn => {
      btn.onclick = () => this.setTool(btn.dataset.tool);
    });

    document.getElementById('ft-zoom-in').onclick = () => this.zoomHorizontal(1.2);
    document.getElementById('ft-zoom-out').onclick = () => this.zoomHorizontal(0.82);
    document.getElementById('ft-copy').onclick = () => this.copySelection();
    document.getElementById('ft-paste').onclick = () => this.pasteSelection();

    this.updateFloatingToolbarState();
  }

  setTool(tool) {
    store.ui.tool = tool;
    this.updateFloatingToolbarState();
    this.renderInspector();
  }

  updateFloatingToolbarState() {
    document.querySelectorAll('#floating-toolbar [data-tool]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tool === store.ui.tool);
    });
  }

  initInspectorToggle() {
    const sidebar = document.getElementById('inspector-sidebar');
    const btn = document.getElementById('toggle-inspector-btn');
    btn.innerHTML = Icons.chevronRight;

    btn.onclick = () => {
      sidebar.classList.toggle('collapsed');
      btn.innerHTML = sidebar.classList.contains('collapsed') ? Icons.chevronLeft : Icons.chevronRight;
      setTimeout(() => {
        this.resizeCanvases();
        this.renderAll();
      }, 220);
    };
  }

  zoomHorizontal(factor) {
    store.ui.beatWidth = Math.max(16, Math.min(160, store.ui.beatWidth * factor));
    this.resizeCanvases();
    this.renderAll();
  }

  copySelection() {
    const { project, ui } = store;
    const selected = project.notes.filter(n => ui.selectedNoteIds.has(n.id));
    if (!selected.length) return;
    const minBeat = Math.min(...selected.map(n => n.startBeat));
    ui.clipboardNotes = selected.map(n => ({
      ...n,
      relBeat: n.startBeat - minBeat
    }));
  }

  pasteSelection() {
    const { project, ui } = store;
    if (!ui.clipboardNotes.length) return;
    const targetBeat = Math.round(ui.rulerBeat * 4) / 4;
    ui.selectedNoteIds.clear();

    ui.clipboardNotes.forEach(item => {
      const id = uid('n');
      project.notes.push({
        id,
        midi: item.midi,
        startBeat: targetBeat + item.relBeat,
        duration: item.duration,
        velocity: item.velocity,
        layerId: ui.activeLayerId
      });
      ui.selectedNoteIds.add(id);
    });
    store.notify('notes');
  }

  resizeCanvases() {
    const { project, ui } = store;
    const totalBeats = Math.max(1, project.bars * project.beatsPerBar);
    const gridW = Math.max(this.gridContainer.clientWidth, Math.ceil(totalBeats * ui.beatWidth));
    const gridH = TOTAL_KEYS * ui.noteHeight;

    const dpr = window.devicePixelRatio || 1;

    const setup = (canvas, w, h) => {
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    setup(this.gridCanvas, gridW, gridH);
    setup(this.rulerCanvas, gridW, this.rulerContainer.clientHeight || 44);
    setup(this.pianoCanvas, this.pianoContainer.clientWidth || 68, gridH);
  }

  bindEvents() {
    // Sync scrollbars
    this.gridContainer.addEventListener('scroll', () => {
      this.rulerContainer.scrollLeft = this.gridContainer.scrollLeft;
      this.pianoContainer.scrollTop = this.gridContainer.scrollTop;
    });

    // Mouse wheel: Vertical default, Shift+Wheel horizontal, Alt+Wheel zoom
    this.gridContainer.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.altKey) {
        this.zoomHorizontal(e.deltaY < 0 ? 1.12 : 0.88);
      } else if (e.shiftKey) {
        this.gridContainer.scrollLeft += e.deltaY || e.deltaX;
      } else {
        this.gridContainer.scrollTop += e.deltaY;
        this.gridContainer.scrollLeft += e.deltaX;
      }
    }, { passive: false });

    // Ruler interaction: place playhead or point A / B
    this.rulerCanvas.addEventListener('pointerdown', e => {
      const rect = this.rulerCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const beat = Math.max(0, Math.round((x / store.ui.beatWidth) * 4) / 4);

      if (e.shiftKey || e.altKey) {
        if (e.altKey) store.ui.pointBBeat = Math.max(store.ui.pointABeat + 1, beat);
        else store.ui.pointABeat = Math.min(store.ui.pointBBeat - 1, beat);
        store.ui.isolationEnabled = true;
      } else {
        store.ui.rulerBeat = beat;
        store.ui.playStartBeat = beat;
        if (store.ui.isPlaying) audioEngine.startTransportFrom(beat);
      }
      store.notify('ruler');
    });

    // Piano key preview
    this.pianoCanvas.addEventListener('pointerdown', e => {
      const rect = this.pianoCanvas.getBoundingClientRect();
      const y = e.clientY - rect.top;
      const row = Math.floor(y / store.ui.noteHeight);
      const midi = MAX_MIDI - row;
      if (midi >= MIN_MIDI && midi <= MAX_MIDI) {
        audioEngine.previewNote(midi, store.ui.activeLayerId);
      }
    });

    // Grid Pointer Events (Unified Mouse & Touch)
    this.gridCanvas.addEventListener('pointerdown', e => this.onGridPointerDown(e));
    window.addEventListener('pointermove', e => this.onGridPointerMove(e));
    window.addEventListener('pointerup', e => this.onGridPointerUp(e));

    // Keyboard shortcuts
    window.addEventListener('keydown', e => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
      if (e.key === '1' || e.key.toLowerCase() === 'd') this.setTool('draw');
      if (e.key === '2' || e.key.toLowerCase() === 'm') this.setTool('move');
      if (e.key === '3' || e.key.toLowerCase() === 'e') this.setTool('erase');
      if (e.key === '4' || e.key.toLowerCase() === 's') this.setTool('select');
      if (e.key === '5' || e.key.toLowerCase() === 'h') this.setTool('pan');
      if (e.key === '=' || e.key === '+') this.zoomHorizontal(1.2);
      if (e.key === '-') this.zoomHorizontal(0.82);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') this.copySelection();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') this.pasteSelection();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        this.selectAllVisible();
      }
      if (e.key === 'Delete' || e.key === 'Backspace') this.deleteSelectedNotes();
      if (e.code === 'Space') {
        e.preventDefault();
        audioEngine.togglePlayStop();
      }
    });

    window.addEventListener('resize', () => {
      this.resizeCanvases();
      this.renderAll();
    });
  }

  getGridCoords(e) {
    const rect = this.gridCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rawBeat = x / store.ui.beatWidth;
    const snapBeat = Math.max(0, Math.floor(rawBeat * 4) / 4);
    const midi = MAX_MIDI - Math.floor(y / store.ui.noteHeight);
    return { x, y, rawBeat, snapBeat, midi };
  }

  findNoteAt(rawBeat, midi) {
    const { project } = store;
    const hiddenLayers = new Set(project.layers.filter(l => l.hidden).map(l => l.id));
    for (let i = project.notes.length - 1; i >= 0; i--) {
      const n = project.notes[i];
      if (hiddenLayers.has(n.layerId)) continue;
      if (n.midi === midi && rawBeat >= n.startBeat && rawBeat <= n.startBeat + n.duration) {
        return n;
      }
    }
    return null;
  }

  onGridPointerDown(e) {
    this.gridCanvas.setPointerCapture(e.pointerId);
    const { x, y, rawBeat, snapBeat, midi } = this.getGridCoords(e);
    const { project, ui } = store;
    const tool = ui.tool;

    if (tool === 'pan') {
      this.pointerState = {
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: this.gridContainer.scrollLeft,
        scrollTop: this.gridContainer.scrollTop
      };
      return;
    }

    const hitNote = this.findNoteAt(rawBeat, midi);

    if (tool === 'erase') {
      if (hitNote) {
        project.notes = project.notes.filter(n => n.id !== hitNote.id);
        ui.selectedNoteIds.delete(hitNote.id);
        store.notify('notes');
      }
      this.pointerState = { mode: 'erase' };
      return;
    }

    if (tool === 'draw') {
      const activeLayer = project.layers.find(l => l.id === ui.activeLayerId);
      if (activeLayer && activeLayer.hidden) {
        alert('Active layer is hidden. Unhide it or select another layer to draw.');
        return;
      }
      if (hitNote) {
        // Resize edge if near right end, else select
        const isRightEdge = (hitNote.startBeat + hitNote.duration - rawBeat) * ui.beatWidth < 12;
        ui.selectedNoteIds.clear();
        ui.selectedNoteIds.add(hitNote.id);
        this.pointerState = {
          mode: isRightEdge ? 'resize' : 'move',
          noteId: hitNote.id,
          origBeat: hitNote.startBeat,
          origMidi: hitNote.midi,
          origDur: hitNote.duration,
          startRawBeat: rawBeat
        };
        store.notify('selection');
      } else if (midi >= MIN_MIDI && midi <= MAX_MIDI) {
        const newNote = {
          id: uid('n'),
          midi,
          startBeat: snapBeat,
          duration: 1,
          velocity: 0.85,
          layerId: ui.activeLayerId
        };
        project.notes.push(newNote);
        ui.selectedNoteIds.clear();
        ui.selectedNoteIds.add(newNote.id);
        audioEngine.previewNote(midi, ui.activeLayerId);
        this.pointerState = {
          mode: 'draw-stretch',
          noteId: newNote.id,
          anchorBeat: snapBeat
        };
        store.notify('notes');
      }
      return;
    }

    if (tool === 'move') {
      if (hitNote) {
        if (!ui.selectedNoteIds.has(hitNote.id)) {
          ui.selectedNoteIds.clear();
          ui.selectedNoteIds.add(hitNote.id);
        }
        const snapshots = project.notes
          .filter(n => ui.selectedNoteIds.has(n.id))
          .map(n => ({ id: n.id, startBeat: n.startBeat, midi: n.midi }));

        this.pointerState = {
          mode: 'move-group',
          startRawBeat: rawBeat,
          startMidi: midi,
          snapshots
        };
        store.notify('selection');
      }
      return;
    }

    if (tool === 'select') {
      if (hitNote) {
        if (ui.selectMode === 'subtract') {
          ui.selectedNoteIds.delete(hitNote.id);
        } else if (ui.selectMode === 'add' || e.shiftKey) {
          if (ui.selectedNoteIds.has(hitNote.id)) ui.selectedNoteIds.delete(hitNote.id);
          else ui.selectedNoteIds.add(hitNote.id);
        } else {
          ui.selectedNoteIds.clear();
          ui.selectedNoteIds.add(hitNote.id);
        }
        store.notify('selection');
      } else {
        this.marquee = { x1: x, y1: y, x2: x, y2: y };
        this.pointerState = { mode: 'marquee', shiftKey: e.shiftKey };
      }
    }
  }

  onGridPointerMove(e) {
    const { x, y, rawBeat, snapBeat, midi } = this.getGridCoords(e);
    if (store.ui.hoverBeat !== snapBeat || store.ui.hoverMidi !== midi) {
      store.ui.hoverBeat = snapBeat;
      store.ui.hoverMidi = midi;
      this.renderAll();
    }

    if (!this.pointerState) return;
    const { project, ui } = store;

    if (this.pointerState.mode === 'pan') {
      this.gridContainer.scrollLeft = this.pointerState.scrollLeft - (e.clientX - this.pointerState.startX);
      this.gridContainer.scrollTop = this.pointerState.scrollTop - (e.clientY - this.pointerState.startY);
      return;
    }

    if (this.pointerState.mode === 'erase') {
      const hit = this.findNoteAt(rawBeat, midi);
      if (hit) {
        project.notes = project.notes.filter(n => n.id !== hit.id);
        ui.selectedNoteIds.delete(hit.id);
        this.renderAll();
      }
      return;
    }

    if (this.pointerState.mode === 'draw-stretch') {
      const note = project.notes.find(n => n.id === this.pointerState.noteId);
      if (note) {
        const diff = Math.max(0.25, Math.round((rawBeat - this.pointerState.anchorBeat) * 4) / 4);
        note.duration = diff;
        this.renderAll();
      }
      return;
    }

    if (this.pointerState.mode === 'resize') {
      const note = project.notes.find(n => n.id === this.pointerState.noteId);
      if (note) {
        const delta = Math.round((rawBeat - this.pointerState.startRawBeat) * 4) / 4;
        note.duration = Math.max(0.25, this.pointerState.origDur + delta);
        this.renderAll();
      }
      return;
    }

    if (this.pointerState.mode === 'move-group' || this.pointerState.mode === 'move') {
      const deltaBeat = Math.round((rawBeat - this.pointerState.startRawBeat) * 4) / 4;
      const deltaMidi = midi - (this.pointerState.startMidi ?? this.pointerState.origMidi);

      if (this.pointerState.snapshots) {
        this.pointerState.snapshots.forEach(snap => {
          const n = project.notes.find(item => item.id === snap.id);
          if (n) {
            n.startBeat = Math.max(0, snap.startBeat + deltaBeat);
            n.midi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, snap.midi + deltaMidi));
          }
        });
      } else {
        const n = project.notes.find(item => item.id === this.pointerState.noteId);
        if (n) {
          n.startBeat = Math.max(0, this.pointerState.origBeat + deltaBeat);
          n.midi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, midi));
        }
      }
      this.renderAll();
      return;
    }

    if (this.pointerState.mode === 'marquee' && this.marquee) {
      this.marquee.x2 = x;
      this.marquee.y2 = y;
      this.renderAll();
    }
  }

  onGridPointerUp(e) {
    if (!this.pointerState) return;

    if (this.pointerState.mode === 'marquee' && this.marquee) {
      const { project, ui } = store;
      const minX = Math.min(this.marquee.x1, this.marquee.x2);
      const maxX = Math.max(this.marquee.x1, this.marquee.x2);
      const minY = Math.min(this.marquee.y1, this.marquee.y2);
      const maxY = Math.max(this.marquee.y1, this.marquee.y2);

      const hiddenLayers = new Set(project.layers.filter(l => l.hidden).map(l => l.id));
      const mode = this.pointerState.shiftKey ? 'add' : ui.selectMode;

      if (mode === 'replace') ui.selectedNoteIds.clear();

      project.notes.forEach(n => {
        if (hiddenLayers.has(n.layerId)) return;
        const nx1 = n.startBeat * ui.beatWidth;
        const nx2 = (n.startBeat + n.duration) * ui.beatWidth;
        const ny1 = (MAX_MIDI - n.midi) * ui.noteHeight;
        const ny2 = ny1 + ui.noteHeight;

        const overlaps = nx1 <= maxX && nx2 >= minX && ny1 <= maxY && ny2 >= minY;
        if (overlaps) {
          if (mode === 'subtract') ui.selectedNoteIds.delete(n.id);
          else ui.selectedNoteIds.add(n.id);
        }
      });
      this.marquee = null;
    }

    this.pointerState = null;
    store.notify('notes');
  }

  selectAllVisible() {
    const { project, ui } = store;
    const hiddenLayers = new Set(project.layers.filter(l => l.hidden).map(l => l.id));
    ui.selectedNoteIds.clear();
    project.notes.forEach(n => {
      if (!hiddenLayers.has(n.layerId)) ui.selectedNoteIds.add(n.id);
    });
    store.notify('selection');
  }

  deleteSelectedNotes() {
    const { project, ui } = store;
    if (!ui.selectedNoteIds.size) return;
    project.notes = project.notes.filter(n => !ui.selectedNoteIds.has(n.id));
    ui.selectedNoteIds.clear();
    store.notify('notes');
  }

  renderAll() {
    this.renderRuler();
    this.renderPiano();
    this.renderGrid();
  }

  renderRuler() {
    const { project, ui } = store;
    const ctx = this.rulerCtx;
    const w = this.rulerCanvas.width / (window.devicePixelRatio || 1);
    const h = this.rulerCanvas.height / (window.devicePixelRatio || 1);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#1a1d24';
    ctx.fillRect(0, 0, w, h);

    // Sections banner (top 18px)
    project.sections.forEach(sec => {
      const sx = (sec.startBar - 1) * project.beatsPerBar * ui.beatWidth;
      const sw = (sec.endBar - sec.startBar + 1) * project.beatsPerBar * ui.beatWidth;
      ctx.fillStyle = 'rgba(55, 66, 250, 0.28)';
      ctx.fillRect(sx, 0, sw, 18);
      ctx.strokeStyle = '#3742fa';
      ctx.strokeRect(sx, 0, sw, 18);
      ctx.fillStyle = '#f1f2f6';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(sec.name, sx + 5, 13);
    });

    // Isolation A-B Region
    if (ui.isolationEnabled) {
      const ax = ui.pointABeat * ui.beatWidth;
      const bx = ui.pointBBeat * ui.beatWidth;
      ctx.fillStyle = 'rgba(255, 165, 2, 0.25)';
      ctx.fillRect(ax, 18, bx - ax, h - 18);

      ctx.fillStyle = '#ffa502';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('A', ax + 3, 30);
      ctx.fillText('B', bx - 10, 30);
    }

    // Bars & Beats ticks
    const totalBeats = Math.ceil(project.bars * project.beatsPerBar);
    for (let b = 0; b <= totalBeats; b++) {
      const x = b * ui.beatWidth;
      const isBar = b % project.beatsPerBar === 0;
      ctx.strokeStyle = isBar ? '#57606f' : '#2f3542';
      ctx.beginPath();
      ctx.moveTo(x, isBar ? 18 : 30);
      ctx.lineTo(x, h);
      ctx.stroke();

      if (isBar && b < totalBeats) {
        const barNum = Math.floor(b / project.beatsPerBar) + 1;
        ctx.fillStyle = '#a4b0be';
        ctx.font = '11px sans-serif';
        ctx.fillText(`${barNum}`, x + 4, 38);
      }
    }

    // Playhead triangle
    const rx = ui.rulerBeat * ui.beatWidth;
    ctx.fillStyle = '#ff4757';
    ctx.beginPath();
    ctx.moveTo(rx - 6, 18);
    ctx.lineTo(rx + 6, 18);
    ctx.lineTo(rx, 28);
    ctx.closePath();
    ctx.fill();
  }

  renderPiano() {
    const { ui } = store;
    const ctx = this.pianoCtx;
    const w = this.pianoCanvas.width / (window.devicePixelRatio || 1);
    const h = this.pianoCanvas.height / (window.devicePixelRatio || 1);

    ctx.clearRect(0, 0, w, h);

    for (let i = 0; i < TOTAL_KEYS; i++) {
      const midi = MAX_MIDI - i;
      const y = i * ui.noteHeight;
      const black = isBlackKey(midi);
      const isHover = midi === ui.hoverMidi;

      ctx.fillStyle = isHover ? '#3742fa' : black ? '#1e222b' : '#dfe4ea';
      ctx.fillRect(0, y, w, ui.noteHeight);

      ctx.strokeStyle = '#2f3542';
      ctx.strokeRect(0, y, w, ui.noteHeight);

      if (midi % 12 === 0 || isHover) {
        ctx.fillStyle = isHover || black ? '#ffffff' : '#1e272e';
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText(midiToName(midi), 6, y + ui.noteHeight - 5);
      }
    }
  }

  renderGrid() {
    const { project, ui } = store;
    const ctx = this.gridCtx;
    const w = this.gridCanvas.width / (window.devicePixelRatio || 1);
    const h = this.gridCanvas.height / (window.devicePixelRatio || 1);

    ctx.clearRect(0, 0, w, h);

    // Rows (Pitch lanes + Row Highlighting)
    for (let i = 0; i < TOTAL_KEYS; i++) {
      const midi = MAX_MIDI - i;
      const y = i * ui.noteHeight;
      const black = isBlackKey(midi);
      ctx.fillStyle = black ? '#14171d' : '#181b22';
      ctx.fillRect(0, y, w, ui.noteHeight);

      if (midi === ui.hoverMidi) {
        ctx.fillStyle = 'rgba(55, 66, 250, 0.14)';
        ctx.fillRect(0, y, w, ui.noteHeight);
      }

      ctx.strokeStyle = midi % 12 === 0 ? '#353b48' : '#222630';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Column Highlighting (Hovered Beat)
    if (ui.hoverBeat >= 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fillRect(ui.hoverBeat * ui.beatWidth, 0, ui.beatWidth * 0.25, h);
    }

    // Columns (Bars & Beats) + Bar Fade Indicators
    const totalBeats = Math.ceil(project.bars * project.beatsPerBar);
    for (let b = 0; b <= totalBeats; b++) {
      const x = b * ui.beatWidth;
      const isBar = b % project.beatsPerBar === 0;
      ctx.strokeStyle = isBar ? '#3d4454' : '#232732';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      if (isBar && b < totalBeats) {
        const barNum = Math.floor(b / project.beatsPerBar) + 1;
        const fade = project.barFades[barNum];
        const barW = project.beatsPerBar * ui.beatWidth;
        if (fade?.fadeIn) {
          ctx.fillStyle = 'rgba(46, 213, 115, 0.14)';
          ctx.beginPath();
          ctx.moveTo(x, h);
          ctx.lineTo(x + barW, 0);
          ctx.lineTo(x + barW, h);
          ctx.closePath();
          ctx.fill();
        }
        if (fade?.fadeOut) {
          ctx.fillStyle = 'rgba(255, 71, 87, 0.14)';
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x + barW, h);
          ctx.lineTo(x, h);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Isolation Overlay
    if (ui.isolationEnabled) {
      const ax = ui.pointABeat * ui.beatWidth;
      const bx = ui.pointBBeat * ui.beatWidth;
      ctx.fillStyle = 'rgba(255, 165, 2, 0.08)';
      ctx.fillRect(ax, 0, bx - ax, h);
    }

    // Notes
    const layerMap = new Map(project.layers.map(l => [l.id, l]));
    project.notes.forEach(note => {
      const layer = layerMap.get(note.layerId);
      if (layer && layer.hidden) return;

      const x = note.startBeat * ui.beatWidth;
      const y = (MAX_MIDI - note.midi) * ui.noteHeight + 1;
      const nw = Math.max(6, note.duration * ui.beatWidth - 1);
      const nh = ui.noteHeight - 2;
      const selected = ui.selectedNoteIds.has(note.id);

      ctx.fillStyle = selected ? '#2ed573' : (layer?.color || '#3742fa');
      ctx.fillRect(x, y, nw, nh);

      ctx.strokeStyle = selected ? '#ffffff' : 'rgba(0,0,0,0.45)';
      ctx.lineWidth = selected ? 1.5 : 1;
      ctx.strokeRect(x, y, nw, nh);

      if (nw > 26) {
        ctx.fillStyle = '#ffffff';
        ctx.font = '10px sans-serif';
        ctx.fillText(midiToName(note.midi), x + 4, y + nh - 4);
      }
    });

    // Playhead Line
    const rx = ui.rulerBeat * ui.beatWidth;
    ctx.strokeStyle = '#ff4757';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(rx, 0);
    ctx.lineTo(rx, h);
    ctx.stroke();
    ctx.lineWidth = 1;

    // Selection Marquee
    if (this.marquee) {
      const mx = Math.min(this.marquee.x1, this.marquee.x2);
      const my = Math.min(this.marquee.y1, this.marquee.y2);
      const mw = Math.abs(this.marquee.x2 - this.marquee.x1);
      const mh = Math.abs(this.marquee.y2 - this.marquee.y1);
      ctx.fillStyle = 'rgba(46, 213, 115, 0.18)';
      ctx.fillRect(mx, my, mw, mh);
      ctx.strokeStyle = '#2ed573';
      ctx.strokeRect(mx, my, mw, mh);
    }
  }

  renderInspector() {
    const container = document.getElementById('inspector-content');
    const { project, ui } = store;

    const selectedNotes = project.notes.filter(n => ui.selectedNoteIds.has(n.id));
    const singleNote = selectedNotes.length === 1 ? selectedNotes[0] : null;

    // 1. Selection & Note Inspector
    let noteSectionHTML = `
      <div class="inspector-section">
        <div class="inspector-section-header">
          <span>Note & Selection (${selectedNotes.length})</span>
        </div>
        <div style="display:flex;gap:4px;flex-wrap:wrap">
          <button class="mini-btn" id="ins-sel-all">Select All</button>
          <button class="mini-btn ${ui.selectMode === 'replace' ? 'active' : ''}" data-selmode="replace">Replace</button>
          <button class="mini-btn ${ui.selectMode === 'add' ? 'active' : ''}" data-selmode="add">+ Add</button>
          <button class="mini-btn ${ui.selectMode === 'subtract' ? 'active' : ''}" data-selmode="subtract">- Sub</button>
        </div>
    `;

    if (singleNote) {
      const layerOpts = project.layers.map(
        l => `<option value="${l.id}" ${singleNote.layerId === l.id ? 'selected' : ''}>${l.name}</option>`
      ).join('');
      noteSectionHTML += `
        <div class="prop-row"><label>Pitch (MIDI)</label><input type="number" id="note-midi" min="24" max="107" value="${singleNote.midi}"></div>
        <div class="prop-row"><label>Start Beat</label><input type="number" id="note-start" min="0" step="0.25" value="${singleNote.startBeat}"></div>
        <div class="prop-row"><label>Duration</label><input type="number" id="note-dur" min="0.25" step="0.25" value="${singleNote.duration}"></div>
        <div class="prop-row"><label>Velocity</label><input type="number" id="note-vel" min="0.05" max="1" step="0.05" value="${singleNote.velocity}"></div>
        <div class="prop-row"><label>Layer</label><select id="note-layer">${layerOpts}</select></div>
      `;
    } else if (selectedNotes.length > 1) {
      const layerOpts = project.layers.map(l => `<option value="${l.id}">${l.name}</option>`).join('');
      noteSectionHTML += `
        <div class="prop-row">
          <label>Assign All To Layer</label>
          <select id="bulk-note-layer"><option value="">-- Choose --</option>${layerOpts}</select>
        </div>
      `;
    } else {
      noteSectionHTML += `<div style="font-size:11px;color:var(--text-secondary)">Select a note to inspect or edit properties.</div>`;
    }
    noteSectionHTML += `</div>`;

    // 2. Volume Mixer & Master
    const mixerHTML = `
      <div class="inspector-section">
        <div class="inspector-section-header"><span>Volume Mixer</span></div>
        <div class="slider-row">
          <strong style="width:52px;color:var(--text-primary)">Master</strong>
          <input type="range" id="mix-master-vol" min="0" max="1" step="0.01" value="${ui.masterVolume}">
          <span>${Math.round(ui.masterVolume * 100)}%</span>
        </div>
      </div>
    `;

    // 3. Note Layers
    const layersHTML = `
      <div class="inspector-section">
        <div class="inspector-section-header">
          <span>Note Layers</span>
          <button class="mini-btn" id="add-layer-btn" title="Add Layer">${Icons.plus}</button>
        </div>
        ${project.layers.map(layer => {
          const isAct = layer.id === ui.activeLayerId;
          const effOpts = EFFECT_TYPES.map(
            ef => `<option value="${ef.id}" ${layer.effect === ef.id ? 'selected' : ''}>${ef.name}</option>`
          ).join('');
          return `
            <div class="item-card ${isAct ? 'active-layer' : ''}">
              <div class="item-card-top">
                <button class="mini-btn ${isAct ? 'active' : ''}" data-act-layer="${layer.id}" title="Set Active">●</button>
                <input type="text" data-layer-name="${layer.id}" value="${layer.name}">
                <button class="mini-btn ${layer.muted ? 'muted' : ''}" data-mute-layer="${layer.id}" title="Mute">${layer.muted ? Icons.mute : Icons.volume}</button>
                <button class="mini-btn" data-hide-layer="${layer.id}" title="Hide">${layer.hidden ? Icons.eyeOff : Icons.eye}</button>
                <button class="mini-btn" data-copy-layer="${layer.id}" title="Duplicate Layer">${Icons.copy}</button>
              </div>
              <div class="prop-row">
                <label>Tone</label>
                <select data-layer-eff="${layer.id}" style="width:155px">${effOpts}</select>
              </div>
              <div class="slider-row">
                <span>Vol</span>
                <input type="range" data-layer-vol="${layer.id}" min="0" max="1" step="0.01" value="${layer.volume}">
                <span>${Math.round(layer.volume * 100)}%</span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    // 4. Note Sections & Bar Fade Effects
    const currentBar = Math.floor(ui.rulerBeat / project.beatsPerBar) + 1;
    const curFade = project.barFades[currentBar] || { fadeIn: false, fadeOut: false };

    const sectionsHTML = `
      <div class="inspector-section">
        <div class="inspector-section-header">
          <span>Sections & Bar Fades</span>
          <button class="mini-btn" id="add-sec-btn" title="Add Section">${Icons.plus}</button>
        </div>
        <div class="item-card">
          <div style="font-size:11px;font-weight:700">Bar ${currentBar} Fade Effects (At Ruler)</div>
          <div style="display:flex;gap:12px;margin-top:4px">
            <label style="display:flex;align-items:center;gap:4px;font-size:12px">
              <input type="checkbox" id="bar-fade-in" ${curFade.fadeIn ? 'checked' : ''}> Fade In
            </label>
            <label style="display:flex;align-items:center;gap:4px;font-size:12px">
              <input type="checkbox" id="bar-fade-out" ${curFade.fadeOut ? 'checked' : ''}> Fade Out
            </label>
          </div>
        </div>
        ${project.sections.map(sec => `
          <div class="item-card">
            <div class="item-card-top">
              <input type="text" data-sec-name="${sec.id}" value="${sec.name}">
              <button class="mini-btn" data-copy-sec="${sec.id}" title="Copy Section Notes">${Icons.copy}</button>
              <button class="mini-btn" data-del-sec="${sec.id}" title="Remove">${Icons.close}</button>
            </div>
            <div class="prop-row">
              <label>Bars (From / To)</label>
              <div style="display:flex;gap:4px">
                <input type="number" data-sec-from="${sec.id}" min="1" max="${project.bars}" value="${sec.startBar}" style="width:52px">
                <input type="number" data-sec-to="${sec.id}" min="1" max="${project.bars}" value="${sec.endBar}" style="width:52px">
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    // 5. Point A to Point B Isolation Controls
    const isolationHTML = `
      <div class="inspector-section">
        <div class="inspector-section-header">
          <span>A-B Loop Isolation</span>
          <input type="checkbox" id="iso-toggle" ${ui.isolationEnabled ? 'checked' : ''}>
        </div>
        <div class="prop-row">
          <label>Point A (Beat)</label>
          <input type="number" id="iso-a" min="0" step="1" value="${ui.pointABeat}">
        </div>
        <div class="prop-row">
          <label>Point B (Beat)</label>
          <input type="number" id="iso-b" min="1" step="1" value="${ui.pointBBeat}">
        </div>
      </div>
    `;

    container.innerHTML = noteSectionHTML + mixerHTML + layersHTML + sectionsHTML + isolationHTML;
    this.bindInspectorEvents(singleNote, currentBar);
  }

  bindInspectorEvents(singleNote, currentBar) {
    const { project, ui } = store;

    document.getElementById('ins-sel-all').onclick = () => this.selectAllVisible();
    document.querySelectorAll('[data-selmode]').forEach(btn => {
      btn.onclick = () => {
        ui.selectMode = btn.dataset.selmode;
        this.renderInspector();
      };
    });

    if (singleNote) {
      document.getElementById('note-midi').oninput = e => {
        singleNote.midi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, Number(e.target.value)));
        this.renderAll();
      };
      document.getElementById('note-start').oninput = e => {
        singleNote.startBeat = Math.max(0, Number(e.target.value));
        this.renderAll();
      };
      document.getElementById('note-dur').oninput = e => {
        singleNote.duration = Math.max(0.25, Number(e.target.value));
        this.renderAll();
      };
      document.getElementById('note-vel').oninput = e => {
        singleNote.velocity = Math.max(0.05, Math.min(1, Number(e.target.value)));
      };
      document.getElementById('note-layer').onchange = e => {
        singleNote.layerId = e.target.value;
        this.renderAll();
      };
    }

    const bulkLayer = document.getElementById('bulk-note-layer');
    if (bulkLayer) {
      bulkLayer.onchange = e => {
        if (!e.target.value) return;
        project.notes.forEach(n => {
          if (ui.selectedNoteIds.has(n.id)) n.layerId = e.target.value;
        });
        this.renderAll();
      };
    }

    document.getElementById('mix-master-vol').oninput = e => {
      ui.masterVolume = parseFloat(e.target.value);
      audioEngine.syncAudioGraph();
      this.renderInspector();
    };

    document.getElementById('add-layer-btn').onclick = () => {
      const colors = ['#2ed573', '#ffa502', '#ff4757', '#1e90ff', '#a55eea'];
      const newLayer = {
        id: uid('layer'),
        name: `Layer ${project.layers.length + 1}`,
        effect: 'none',
        volume: 0.85,
        muted: false,
        hidden: false,
        color: colors[project.layers.length % colors.length]
      };
      project.layers.push(newLayer);
      ui.activeLayerId = newLayer.id;
      audioEngine.syncAudioGraph();
      store.notify('layers');
    };

    document.querySelectorAll('[data-act-layer]').forEach(btn => {
      btn.onclick = () => {
        ui.activeLayerId = btn.dataset.actLayer;
        store.notify('layers');
      };
    });

    document.querySelectorAll('[data-layer-name]').forEach(inp => {
      inp.oninput = () => {
        const l = project.layers.find(x => x.id === inp.dataset.layerName);
        if (l) l.name = inp.value;
      };
    });

    document.querySelectorAll('[data-layer-eff]').forEach(sel => {
      sel.onchange = () => {
        const l = project.layers.find(x => x.id === sel.dataset.layerEff);
        if (l) {
          l.effect = sel.value;
          audioEngine.syncAudioGraph();
        }
      };
    });

    document.querySelectorAll('[data-layer-vol]').forEach(rng => {
      rng.oninput = () => {
        const l = project.layers.find(x => x.id === rng.dataset.layerVol);
        if (l) {
          l.volume = parseFloat(rng.value);
          audioEngine.syncAudioGraph();
        }
      };
    });

    document.querySelectorAll('[data-mute-layer]').forEach(btn => {
      btn.onclick = () => {
        const l = project.layers.find(x => x.id === btn.dataset.muteLayer);
        if (l) {
          l.muted = !l.muted;
          audioEngine.syncAudioGraph();
          store.notify('layers');
        }
      };
    });

    document.querySelectorAll('[data-hide-layer]').forEach(btn => {
      btn.onclick = () => {
        const l = project.layers.find(x => x.id === btn.dataset.hideLayer);
        if (l) {
          l.hidden = !l.hidden;
          if (l.hidden) {
            project.notes.forEach(n => {
              if (n.layerId === l.id) ui.selectedNoteIds.delete(n.id);
            });
          }
          store.notify('layers');
        }
      };
    });

    document.querySelectorAll('[data-copy-layer]').forEach(btn => {
      btn.onclick = () => {
        const src = project.layers.find(x => x.id === btn.dataset.copyLayer);
        if (!src) return;
        const copyLayer = { ...src, id: uid('layer'), name: `${src.name} (Copy)` };
        project.layers.push(copyLayer);
        const clonedNotes = project.notes
          .filter(n => n.layerId === src.id)
          .map(n => ({ ...n, id: uid('n'), layerId: copyLayer.id }));
        project.notes.push(...clonedNotes);
        ui.activeLayerId = copyLayer.id;
        audioEngine.syncAudioGraph();
        store.notify('layers');
      };
    });

    document.getElementById('bar-fade-in').onchange = e => {
      project.barFades[currentBar] = { ...(project.barFades[currentBar] || {}), fadeIn: e.target.checked };
      this.renderAll();
    };

    document.getElementById('bar-fade-out').onchange = e => {
      project.barFades[currentBar] = { ...(project.barFades[currentBar] || {}), fadeOut: e.target.checked };
      this.renderAll();
    };

    document.getElementById('add-sec-btn').onclick = () => {
      project.sections.push({
        id: uid('sec'),
        name: `Section ${project.sections.length + 1}`,
        startBar: currentBar,
        endBar: Math.min(project.bars, currentBar + 3)
      });
      store.notify('sections');
    };

    document.querySelectorAll('[data-sec-name]').forEach(inp => {
      inp.oninput = () => {
        const s = project.sections.find(x => x.id === inp.dataset.secName);
        if (s) {
          s.name = inp.value;
          this.renderRuler();
        }
      };
    });

    document.querySelectorAll('[data-sec-from]').forEach(inp => {
      inp.oninput = () => {
        const s = project.sections.find(x => x.id === inp.dataset.secFrom);
        if (s) {
          s.startBar = Math.max(1, Number(inp.value));
          this.renderRuler();
        }
      };
    });

    document.querySelectorAll('[data-sec-to]').forEach(inp => {
      inp.oninput = () => {
        const s = project.sections.find(x => x.id === inp.dataset.secTo);
        if (s) {
          s.endBar = Math.max(s.startBar, Number(inp.value));
          this.renderRuler();
        }
      };
    });

    document.querySelectorAll('[data-del-sec]').forEach(btn => {
      btn.onclick = () => {
        project.sections = project.sections.filter(x => x.id !== btn.dataset.delSec);
        store.notify('sections');
      };
    });

    document.querySelectorAll('[data-copy-sec]').forEach(btn => {
      btn.onclick = () => {
        const sec = project.sections.find(x => x.id === btn.dataset.copySec);
        if (!sec) return;
        const startBeat = (sec.startBar - 1) * project.beatsPerBar;
        const endBeat = sec.endBar * project.beatsPerBar;
        const span = endBeat - startBeat;
        const targetStart = Math.round(ui.rulerBeat * 4) / 4;

        const secNotes = project.notes.filter(n => n.startBeat >= startBeat && n.startBeat < endBeat);
        secNotes.forEach(n => {
          project.notes.push({
            ...n,
            id: uid('n'),
            startBeat: targetStart + (n.startBeat - startBeat)
          });
        });

        project.sections.push({
          id: uid('sec'),
          name: `${sec.name} Copy`,
          startBar: Math.floor(targetStart / project.beatsPerBar) + 1,
          endBar: Math.floor((targetStart + span) / project.beatsPerBar)
        });
        store.notify('notes');
      };
    });

    document.getElementById('iso-toggle').onchange = e => {
      ui.isolationEnabled = e.target.checked;
      store.notify('ruler');
    };
    document.getElementById('iso-a').oninput = e => {
      ui.pointABeat = Math.max(0, Number(e.target.value));
      store.notify('ruler');
    };
    document.getElementById('iso-b').oninput = e => {
      ui.pointBBeat = Math.max(ui.pointABeat + 1, Number(e.target.value));
      store.notify('ruler');
    };
  }
}
