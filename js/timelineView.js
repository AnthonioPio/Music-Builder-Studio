import { state, PITCH_LIST, notify } from './state.js';
import { audioEngine } from './audioEngine.js';

export class TimelineView {
  constructor() {
    this.rulerCanvas = document.getElementById('ruler-canvas');
    this.pianoCanvas = document.getElementById('piano-canvas');
    this.gridCanvas = document.getElementById('grid-canvas');
    this.rCtx = this.rulerCanvas.getContext('2d');
    this.pCtx = this.pianoCanvas.getContext('2d');
    this.gCtx = this.gridCanvas.getContext('2d');

    this.dragState = null;
    this.selectionBox = null;
    this.bindEvents();
    this.resize();
  }

  resize() {
    const syncSize = (canvas) => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * devicePixelRatio;
      canvas.height = rect.height * devicePixelRatio;
      canvas.getContext('2d').setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    };
    syncSize(this.rulerCanvas);
    syncSize(this.pianoCanvas);
    syncSize(this.gridCanvas);
    this.render();
  }

  bindEvents() {
    window.addEventListener('resize', () => this.resize());

    // Ruler tap/drag sets playhead start position
    this.rulerCanvas.addEventListener('pointerdown', (e) => {
      const rect = this.rulerCanvas.getBoundingClientRect();
      const beat = Math.max(0, (e.clientX - rect.left + state.scrollX) / state.beatWidth);
      state.playheadBeat = Math.round(beat * 4) / 4;
      this.render();
    });

    // Wheel scrolling & zooming:
    // Wheel = Vertical | Shift + Wheel = Horizontal | Alt + Wheel = Horizontal Zoom
    this.gridCanvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.altKey) {
        const factor = e.deltaY < 0 ? 1.12 : 0.88;
        state.beatWidth = Math.max(30, Math.min(240, state.beatWidth * factor));
      } else if (e.shiftKey) {
        state.scrollX = Math.max(0, state.scrollX + e.deltaY);
      } else {
        const maxScrollY = Math.max(0, PITCH_LIST.length * state.rowHeight - this.gridCanvas.clientHeight);
        state.scrollY = Math.max(0, Math.min(maxScrollY, state.scrollY + e.deltaY));
      }
      this.render();
    }, { passive: false });

    // Pointer hover for row & column highlighting
    this.gridCanvas.addEventListener('pointermove', (e) => {
      const pos = this.getGridCoords(e);
      state.hoverRow = pos.row;
      state.hoverCol = pos.step;

      if (!this.dragState) {
        this.render();
        return;
      }

      if (this.dragState.type === 'pan') {
        state.scrollX = Math.max(0, this.dragState.startScrollX - (e.clientX - this.dragState.startX));
        const maxY = Math.max(0, PITCH_LIST.length * state.rowHeight - this.gridCanvas.clientHeight);
        state.scrollY = Math.max(0, Math.min(maxY, this.dragState.startScrollY - (e.clientY - this.dragState.startY)));
      } else if (this.dragState.type === 'draw') {
        const dur = Math.max(0.25, pos.beat - this.dragState.note.startBeat + 0.25);
        this.dragState.note.duration = dur;
      } else if (this.dragState.type === 'move') {
        const dBeat = pos.beat - this.dragState.startBeat;
        const dRow = pos.row - this.dragState.startRow;
        this.dragState.items.forEach(item => {
          item.note.startBeat = Math.max(0, item.origBeat + dBeat);
          const newRow = Math.max(0, Math.min(PITCH_LIST.length - 1, item.origRow + dRow));
          item.note.pitch = PITCH_LIST[newRow].name;
        });
      } else if (this.dragState.type === 'select') {
        this.selectionBox = {
          x1: this.dragState.startX,
          y1: this.dragState.startY,
          x2: e.offsetX,
          y2: e.offsetY
        };
        this.applyBoxSelection();
      }
      this.render();
    });

    this.gridCanvas.addEventListener('pointerdown', (e) => {
      this.gridCanvas.setPointerCapture(e.pointerId);
      const pos = this.getGridCoords(e);
      const hitNote = this.findNoteAt(pos.beat, pos.row);

      if (state.activeTool === 'pan') {
        this.dragState = {
          type: 'pan',
          startX: e.clientX,
          startY: e.clientY,
          startScrollX: state.scrollX,
          startScrollY: state.scrollY
        };
      } else if (state.activeTool === 'draw') {
        if (hitNote) {
          state.selectedNoteIds = new Set([hitNote.id]);
          notify();
        } else if (pos.row >= 0 && pos.row < PITCH_LIST.length) {
          const newNote = {
            id: 'n-' + Date.now(),
            pitch: PITCH_LIST[pos.row].name,
            startBeat: pos.beat,
            duration: 1,
            velocity: 0.85,
            layerId: state.activeLayerId
          };
          state.notes.push(newNote);
          state.selectedNoteIds = new Set([newNote.id]);
          audioEngine.init().then(() => audioEngine.previewNote(newNote.pitch, newNote.layerId));
          this.dragState = { type: 'draw', note: newNote };
          notify();
        }
      } else if (state.activeTool === 'erase') {
        if (hitNote) {
          state.notes = state.notes.filter(n => n.id !== hitNote.id);
          state.selectedNoteIds.delete(hitNote.id);
          notify();
        }
      } else if (state.activeTool === 'move') {
        if (hitNote) {
          if (!state.selectedNoteIds.has(hitNote.id)) {
            state.selectedNoteIds = new Set([hitNote.id]);
          }
          const items = state.notes
            .filter(n => state.selectedNoteIds.has(n.id))
            .map(n => ({
              note: n,
              origBeat: n.startBeat,
              origRow: PITCH_LIST.findIndex(p => p.name === n.pitch)
            }));
          this.dragState = { type: 'move', startBeat: pos.beat, startRow: pos.row, items };
          notify();
        }
      } else if (state.activeTool === 'select') {
        if (hitNote && !e.shiftKey) {
          state.selectedNoteIds = new Set([hitNote.id]);
          notify();
        } else {
          this.dragState = { type: 'select', startX: e.offsetX, startY: e.offsetY };
          this.selectionBox = { x1: e.offsetX, y1: e.offsetY, x2: e.offsetX, y2: e.offsetY };
        }
      }
      this.render();
    });

    this.gridCanvas.addEventListener('pointerup', () => {
      this.dragState = null;
      this.selectionBox = null;
      notify();
      this.render();
    });
  }

  getGridCoords(e) {
    const x = e.offsetX + state.scrollX;
    const y = e.offsetY + state.scrollY;
    const row = Math.floor(y / state.rowHeight);
    const stepWidth = state.beatWidth / 4;
    const step = Math.floor(x / stepWidth);
    const beat = Math.max(0, step * 0.25);
    return { x, y, row, step, beat };
  }

  findNoteAt(beat, row) {
    if (row < 0 || row >= PITCH_LIST.length) return null;
    const pitch = PITCH_LIST[row].name;
    return state.notes.find(n => n.pitch === pitch && beat >= n.startBeat && beat < n.startBeat + n.duration);
  }

  applyBoxSelection() {
    if (!this.selectionBox) return;
    const minX = Math.min(this.selectionBox.x1, this.selectionBox.x2) + state.scrollX;
    const maxX = Math.max(this.selectionBox.x1, this.selectionBox.x2) + state.scrollX;
    const minY = Math.min(this.selectionBox.y1, this.selectionBox.y2) + state.scrollY;
    const maxY = Math.max(this.selectionBox.y1, this.selectionBox.y2) + state.scrollY;

    state.selectedNoteIds.clear();
    state.notes.forEach(n => {
      const row = PITCH_LIST.findIndex(p => p.name === n.pitch);
      const nx1 = n.startBeat * state.beatWidth;
      const nx2 = (n.startBeat + n.duration) * state.beatWidth;
      const ny1 = row * state.rowHeight;
      const ny2 = ny1 + state.rowHeight;

      if (nx2 >= minX && nx1 <= maxX && ny2 >= minY && ny1 <= maxY) {
        state.selectedNoteIds.add(n.id);
      }
    });
  }

  render() {
    this.renderRuler();
    this.renderPiano();
    this.renderGrid();
  }

  renderRuler() {
    const ctx = this.rCtx;
    const w = this.rulerCanvas.clientWidth;
    const h = this.rulerCanvas.clientHeight;
    ctx.clearRect(0, 0, w, h);

    const totalBeats = state.bars * state.beatsPerBar;

    // A-B Isolation Highlight
    if (state.isolateAB) {
      const ax = (state.loopStartBar - 1) * state.beatsPerBar * state.beatWidth - state.scrollX;
      const bx = state.loopEndBar * state.beatsPerBar * state.beatWidth - state.scrollX;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.fillRect(ax, 0, bx - ax, h);
    }

    // Section markers
    state.sections.forEach(sec => {
      const sx = (sec.startBar - 1) * state.beatsPerBar * state.beatWidth - state.scrollX;
      const sw = (sec.endBar - sec.startBar + 1) * state.beatsPerBar * state.beatWidth;
      ctx.fillStyle = sec.color;
      ctx.fillRect(sx, 0, sw, 14);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '10px sans-serif';
      ctx.fillText(sec.name, sx + 4, 11);
    });

    for (let b = 0; b <= totalBeats; b++) {
      const x = b * state.beatWidth - state.scrollX;
      if (x < -50 || x > w + 50) continue;
      const isBar = b % state.beatsPerBar === 0;
      ctx.strokeStyle = isBar ? '#64748b' : '#334155';
      ctx.beginPath();
      ctx.moveTo(x, isBar ? 14 : 24);
      ctx.lineTo(x, h);
      ctx.stroke();

      if (isBar && b < totalBeats) {
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(`Bar ${b / state.beatsPerBar + 1}`, x + 4, 28);
      }
    }

    // Playhead triangle marker
    const px = state.playheadBeat * state.beatWidth - state.scrollX;
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(px - 6, h - 10);
    ctx.lineTo(px + 6, h - 10);
    ctx.lineTo(px, h);
    ctx.fill();
  }

  renderPiano() {
    const ctx = this.pCtx;
    const w = this.pianoCanvas.clientWidth;
    const h = this.pianoCanvas.clientHeight;
    ctx.clearRect(0, 0, w, h);

    PITCH_LIST.forEach((p, idx) => {
      const y = idx * state.rowHeight - state.scrollY;
      if (y < -state.rowHeight || y > h) return;

      ctx.fillStyle = idx === state.hoverRow ? '#3b82f6' : (p.isSharp ? '#1e293b' : '#f1f5f9');
      ctx.fillRect(0, y, w, state.rowHeight - 1);

      if (p.name.startsWith('C') && !p.isSharp || idx === state.hoverRow) {
        ctx.fillStyle = idx === state.hoverRow ? '#fff' : '#0f172a';
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText(p.name, 8, y + state.rowHeight - 6);
      }
    });
  }

  renderGrid() {
    const ctx = this.gCtx;
    const w = this.gridCanvas.clientWidth;
    const h = this.gridCanvas.clientHeight;
    ctx.clearRect(0, 0, w, h);

    const totalBeats = state.bars * state.beatsPerBar;
    const totalSteps = totalBeats * 4;
    const stepWidth = state.beatWidth / 4;

    // Rows & Row Highlight
    PITCH_LIST.forEach((p, idx) => {
      const y = idx * state.rowHeight - state.scrollY;
      if (y < -state.rowHeight || y > h) return;

      ctx.fillStyle = idx === state.hoverRow
        ? 'rgba(59, 130, 246, 0.16)'
        : (p.isSharp ? '#161920' : '#1b2028');
      ctx.fillRect(0, y, w, state.rowHeight);

      ctx.strokeStyle = '#252b36';
      ctx.beginPath();
      ctx.moveTo(0, y + state.rowHeight);
      ctx.lineTo(w, y + state.rowHeight);
      ctx.stroke();
    });

    // Columns & Column Highlight
    for (let s = 0; s <= totalSteps; s++) {
      const x = s * stepWidth - state.scrollX;
      if (x < -stepWidth || x > w) continue;

      if (s === state.hoverCol) {
        ctx.fillStyle = 'rgba(59, 130, 246, 0.12)';
        ctx.fillRect(x, 0, stepWidth, h);
      }

      const isBar = s % (state.beatsPerBar * 4) === 0;
      const isBeat = s % 4 === 0;
      ctx.strokeStyle = isBar ? '#475569' : (isBeat ? '#2e3644' : '#202630');
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    // Notes
    state.notes.forEach(note => {
      const rowIdx = PITCH_LIST.findIndex(p => p.name === note.pitch);
      if (rowIdx === -1) return;

      const x = note.startBeat * state.beatWidth - state.scrollX;
      const y = rowIdx * state.rowHeight - state.scrollY + 1;
      const nw = note.duration * state.beatWidth - 1;
      const nh = state.rowHeight - 2;

      const layer = state.layers.find(l => l.id === note.layerId);
      const isSelected = state.selectedNoteIds.has(note.id);

      ctx.fillStyle = layer ? layer.color : '#3b82f6';
      ctx.globalAlpha = note.layerId === state.activeLayerId ? 1.0 : 0.45;
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(6, nw), nh, 4);
      ctx.fill();
      ctx.globalAlpha = 1.0;

      if (isSelected) {
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.lineWidth = 1;
      }
    });

    // Selection Marquee
    if (this.selectionBox) {
      const { x1, y1, x2, y2 } = this.selectionBox;
      ctx.fillStyle = 'rgba(59, 130, 246, 0.2)';
      ctx.strokeStyle = '#60a5fa';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    }

    // Playhead Vertical Line
    const px = state.playheadBeat * state.beatWidth - state.scrollX;
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
}