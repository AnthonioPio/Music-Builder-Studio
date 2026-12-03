import { store, MIN_MIDI, MAX_MIDI, TOTAL_NOTES, midiToName, isBlackKey } from './state.js';
import { audio } from './audio.js';

export class TimelineView {
  constructor(container) {
    this.container = container;
    this.dragState = null;
    this.marquee = null;
    this._buildDOM();
    this._bindEvents();
    this.render();
  }

  _buildDOM() {
    this.container.innerHTML = `
      <div class="timeline-layout">
        <div class="tl-corner">
          <button id="btn-iso-toggle" class="iso-btn" type="button" title="Toggle A/B Isolation">A-B</button>
        </div>
        <div class="tl-ruler-wrap" id="tl-ruler-wrap">
          <canvas id="tl-ruler-canvas"></canvas>
        </div>
        <div class="tl-labels-wrap" id="tl-labels-wrap">
          <canvas id="tl-labels-canvas"></canvas>
        </div>
        <div class="tl-grid-wrap" id="tl-grid-wrap">
          <canvas id="tl-grid-canvas"></canvas>
        </div>
      </div>
    `;

    this.isoBtn = this.container.querySelector('#btn-iso-toggle');
    this.rulerWrap = this.container.querySelector('#tl-ruler-wrap');
    this.labelsWrap = this.container.querySelector('#tl-labels-wrap');
    this.gridWrap = this.container.querySelector('#tl-grid-wrap');

    this.rulerCanvas = this.container.querySelector('#tl-ruler-canvas');
    this.labelsCanvas = this.container.querySelector('#tl-labels-canvas');
    this.gridCanvas = this.container.querySelector('#tl-grid-canvas');
  }

  _bindEvents() {
    // Sync scroll positions between frozen headers and grid
    this.gridWrap.addEventListener('scroll', () => {
      this.rulerWrap.scrollLeft = this.gridWrap.scrollLeft;
      this.labelsWrap.scrollTop = this.gridWrap.scrollTop;
    });

    // Mouse wheel: Shift+Wheel = horizontal, Alt+Wheel = zoom, Wheel = vertical
    this.gridWrap.addEventListener(
      'wheel',
      e => {
        if (e.altKey) {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 6 : -6;
          store.setZoomX(store.state.zoomX + delta);
        } else if (e.shiftKey) {
          e.preventDefault();
          this.gridWrap.scrollLeft += e.deltaY;
        }
      },
      { passive: false }
    );

    // Isolation toggle
    this.isoBtn.addEventListener('click', () => {
      const iso = store.state.isolation;
      iso.enabled = !iso.enabled;
      if (iso.enabled && iso.pointBBeat <= iso.pointABeat) {
        iso.pointABeat = 0;
        iso.pointBBeat = Math.min(store.project.bars * store.project.beatsPerBar, 4);
      }
      store.emit('isolation');
    });

    // Ruler interaction: place playhead or drag Point A / Point B
    this.rulerCanvas.addEventListener('pointerdown', e => {
      const rect = this.rulerCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const beat = Math.max(0, Math.round((x / store.state.zoomX) * 4) / 4);
      const iso = store.state.isolation;

      if (iso.enabled) {
        const ax = iso.pointABeat * store.state.zoomX;
        const bx = iso.pointBBeat * store.state.zoomX;
        if (Math.abs(x - ax) < 14) {
          this.dragState = { type: 'isoA' };
          this.rulerCanvas.setPointerCapture(e.pointerId);
          return;
        }
        if (Math.abs(x - bx) < 14) {
          this.dragState = { type: 'isoB' };
          this.rulerCanvas.setPointerCapture(e.pointerId);
          return;
        }
      }

      store.state.playheadBeat = beat;
      store.state.playStartBeat = beat;
      this.dragState = { type: 'ruler' };
      this.rulerCanvas.setPointerCapture(e.pointerId);
      store.emit('transport');
    });

    this.rulerCanvas.addEventListener('pointermove', e => {
      if (!this.dragState) return;
      const rect = this.rulerCanvas.getBoundingClientRect();
      const x = Math.max(0, e.clientX - rect.left);
      const maxBeat = store.project.bars * store.project.beatsPerBar;
      const beat = Math.min(maxBeat, Math.round((x / store.state.zoomX) * 4) / 4);
      const iso = store.state.isolation;

      if (this.dragState.type === 'isoA') {
        iso.pointABeat = Math.min(beat, iso.pointBBeat - 0.5);
        store.emit('isolation');
      } else if (this.dragState.type === 'isoB') {
        iso.pointBBeat = Math.max(beat, iso.pointABeat + 0.5);
        store.emit('isolation');
      } else if (this.dragState.type === 'ruler') {
        store.state.playheadBeat = beat;
        store.state.playStartBeat = beat;
        store.emit('transport');
      }
    });

    this.rulerCanvas.addEventListener('pointerup', () => {
      this.dragState = null;
    });

    // Grid pointer gestures
    this.gridCanvas.addEventListener('pointerdown', e => this._onGridDown(e));
    this.gridCanvas.addEventListener('pointermove', e => this._onGridMove(e));
    this.gridCanvas.addEventListener('pointerup', () => this._onGridUp());
    this.gridCanvas.addEventListener('pointerleave', () => {
      store.state.hoveredMidi = null;
      store.state.hoveredBeat = null;
      this.render();
    });
  }

  _coordsToPitchBeat(e) {
    const rect = this.gridCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rowIdx = Math.floor(y / store.state.rowHeight);
    const midi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, MAX_MIDI - rowIdx));
    const exactBeat = Math.max(0, x / store.state.zoomX);
    const snapBeat = Math.floor(exactBeat * 4) / 4;
    return { x, y, midi, exactBeat, snapBeat };
  }

  _hitTestNote(midi, exactBeat) {
    return store.project.notes.find(
      n => n.midi === midi && exactBeat >= n.startBeat && exactBeat <= n.startBeat + n.duration
    );
  }

  _onGridDown(e) {
    const tool = store.state.tool;
    if (tool === 'pan') return; // handled natively by touch-action: pan-x pan-y

    const { x, y, midi, exactBeat, snapBeat } = this._coordsToPitchBeat(e);
    const hit = this._hitTestNote(midi, exactBeat);
    this.gridCanvas.setPointerCapture(e.pointerId);

    if (tool === 'draw') {
      if (hit) {
        store.state.selectedNoteIds = new Set([hit.id]);
        this.dragState = {
          type: 'resize',
          note: hit,
          origDur: hit.duration,
          startX: x
        };
      } else {
        const created = store.addNote({ midi, startBeat: snapBeat, duration: 1 });
        store.state.selectedNoteIds = new Set([created.id]);
        audio.previewNote(midi, created.layerId);
        this.dragState = {
          type: 'resize',
          note: created,
          origDur: 1,
          startX: x
        };
      }
      store.emit('selection');
      return;
    }

    if (tool === 'erase') {
      if (hit) store.removeNotesByIds([hit.id]);
      this.dragState = { type: 'erase' };
      return;
    }

    if (tool === 'move') {
      if (hit) {
        if (!store.state.selectedNoteIds.has(hit.id)) {
          store.state.selectedNoteIds = new Set([hit.id]);
        }
        const origins = new Map();
        for (const n of store.project.notes) {
          if (store.state.selectedNoteIds.has(n.id)) {
            origins.set(n.id, { midi: n.midi, startBeat: n.startBeat });
          }
        }
        this.dragState = { type: 'move', startMidi: midi, startBeat: snapBeat, origins };
        audio.previewNote(hit.midi, hit.layerId);
        store.emit('selection');
      }
      return;
    }

    if (tool === 'select') {
      if (hit) {
        if (!store.state.selectedNoteIds.has(hit.id)) {
          store.state.selectedNoteIds = new Set([hit.id]);
        }
        audio.previewNote(hit.midi, hit.layerId);
        store.emit('selection');
      } else {
        store.state.selectedNoteIds.clear();
        this.marquee = { x1: x, y1: y, x2: x, y2: y };
        this.dragState = { type: 'marquee' };
        store.emit('selection');
      }
    }
  }

  _onGridMove(e) {
    const { x, y, midi, exactBeat, snapBeat } = this._coordsToPitchBeat(e);
    store.state.hoveredMidi = midi;
    store.state.hoveredBeat = Math.floor(exactBeat);

    if (!this.dragState) {
      this.render();
      return;
    }

    if (this.dragState.type === 'erase') {
      const hit = this._hitTestNote(midi, exactBeat);
      if (hit) store.removeNotesByIds([hit.id]);
      return;
    }

    if (this.dragState.type === 'resize') {
      const deltaBeats = Math.round(((x - this.dragState.startX) / store.state.zoomX) * 4) / 4;
      this.dragState.note.duration = Math.max(0.25, this.dragState.origDur + deltaBeats);
      store.emit('notes');
      return;
    }

    if (this.dragState.type === 'move') {
      const dMidi = midi - this.dragState.startMidi;
      const dBeat = snapBeat - this.dragState.startBeat;
      for (const n of store.project.notes) {
        const orig = this.dragState.origins.get(n.id);
        if (!orig) continue;
        n.midi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, orig.midi + dMidi));
        n.startBeat = Math.max(0, orig.startBeat + dBeat);
      }
      store.emit('notes');
      return;
    }

    if (this.dragState.type === 'marquee' && this.marquee) {
      this.marquee.x2 = x;
      this.marquee.y2 = y;
      const minX = Math.min(this.marquee.x1, x);
      const maxX = Math.max(this.marquee.x1, x);
      const minY = Math.min(this.marquee.y1, y);
      const maxY = Math.max(this.marquee.y1, y);

      const nextSel = new Set();
      for (const n of store.project.notes) {
        const nx1 = n.startBeat * store.state.zoomX;
        const nx2 = (n.startBeat + n.duration) * store.state.zoomX;
        const ny1 = (MAX_MIDI - n.midi) * store.state.rowHeight;
        const ny2 = ny1 + store.state.rowHeight;
        if (nx2 >= minX && nx1 <= maxX && ny2 >= minY && ny1 <= maxY) {
          nextSel.add(n.id);
        }
      }
      store.state.selectedNoteIds = nextSel;
      store.emit('selection');
    }
  }

  _onGridUp() {
    this.dragState = null;
    this.marquee = null;
    this.render();
  }

  render() {
    const p = store.project;
    const zoomX = store.state.zoomX;
    const rowH = store.state.rowHeight;
    const totalBeats = p.bars * p.beatsPerBar;
    const gridW = Math.max(600, totalBeats * zoomX);
    const gridH = TOTAL_NOTES * rowH;

    this.gridWrap.classList.toggle('pan-mode', store.state.tool === 'pan');
    this.isoBtn.classList.toggle('active', store.state.isolation.enabled);

    this._sizeCanvas(this.rulerCanvas, gridW, 44);
    this._sizeCanvas(this.labelsCanvas, 64, gridH);
    this._sizeCanvas(this.gridCanvas, gridW, gridH);

    this._drawRuler(gridW, totalBeats);
    this._drawLabels(gridH);
    this._drawGrid(gridW, gridH, totalBeats);
  }

  _sizeCanvas(canvas, w, h) {
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  _drawRuler(gridW, totalBeats) {
    const ctx = this.rulerCanvas.getContext('2d');
    const p = store.project;
    const zoomX = store.state.zoomX;
    ctx.clearRect(0, 0, gridW, 44);

    // Section color banners at top of ruler
    for (const sec of p.sections) {
      const x1 = (sec.barFrom - 1) * p.beatsPerBar * zoomX;
      const x2 = sec.barTo * p.beatsPerBar * zoomX;
      ctx.fillStyle = sec.color + '44';
      ctx.fillRect(x1, 0, x2 - x1, 16);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText(sec.name, x1 + 4, 12);
    }

    // Bar & Beat ticks
    for (let b = 0; b <= totalBeats; b++) {
      const x = b * zoomX;
      const isBar = b % p.beatsPerBar === 0;
      ctx.strokeStyle = isBar ? '#64748b' : '#2e3446';
      ctx.beginPath();
      ctx.moveTo(x, isBar ? 16 : 28);
      ctx.lineTo(x, 44);
      ctx.stroke();

      if (isBar && b < totalBeats) {
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(`${Math.floor(b / p.beatsPerBar) + 1}`, x + 4, 34);
      }
    }

    // Point A & Point B Isolation Markers
    const iso = store.state.isolation;
    if (iso.enabled) {
      const ax = iso.pointABeat * zoomX;
      const bx = iso.pointBBeat * zoomX;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.fillRect(ax, 16, bx - ax, 28);

      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(ax - 7, 16, 14, 16);
      ctx.fillRect(bx - 7, 16, 14, 16);
      ctx.fillStyle = '#111';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillText('A', ax - 4, 28);
      ctx.fillText('B', bx - 4, 28);
    }

    // Playhead Marker
    const px = store.state.playheadBeat * zoomX;
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.moveTo(px - 6, 18);
    ctx.lineTo(px + 6, 18);
    ctx.lineTo(px, 28);
    ctx.closePath();
    ctx.fill();
  }

  _drawLabels(gridH) {
    const ctx = this.labelsCanvas.getContext('2d');
    const rowH = store.state.rowHeight;
    ctx.clearRect(0, 0, 64, gridH);

    for (let midi = MAX_MIDI; midi >= MIN_MIDI; midi--) {
      const idx = MAX_MIDI - midi;
      const y = idx * rowH;
      const black = isBlackKey(midi);
      const active = store.state.hoveredMidi === midi;

      ctx.fillStyle = active ? '#4f46e5' : black ? '#141720' : '#1e222d';
      ctx.fillRect(0, y, 64, rowH);

      ctx.strokeStyle = '#2a3040';
      ctx.strokeRect(0, y, 64, rowH);

      ctx.fillStyle = active || midi % 12 === 0 ? '#ffffff' : '#94a3b8';
      ctx.font = midi % 12 === 0 ? 'bold 11px sans-serif' : '10px sans-serif';
      ctx.fillText(midiToName(midi), 8, y + rowH - 6);
    }
  }

  _drawGrid(gridW, gridH, totalBeats) {
    const ctx = this.gridCanvas.getContext('2d');
    const p = store.project;
    const zoomX = store.state.zoomX;
    const rowH = store.state.rowHeight;
    ctx.clearRect(0, 0, gridW, gridH);

    // 1. Pitch Rows + Row Highlighting
    for (let midi = MAX_MIDI; midi >= MIN_MIDI; midi--) {
      const idx = MAX_MIDI - midi;
      const y = idx * rowH;
      const black = isBlackKey(midi);
      const isHoveredRow = store.state.hoveredMidi === midi;

      ctx.fillStyle = isHoveredRow
        ? 'rgba(99, 102, 241, 0.22)'
        : black
          ? '#12151e'
          : '#161a24';
      ctx.fillRect(0, y, gridW, rowH);

      ctx.strokeStyle = midi % 12 === 0 ? '#333b50' : '#202534';
      ctx.beginPath();
      ctx.moveTo(0, y + rowH);
      ctx.lineTo(gridW, y + rowH);
      ctx.stroke();
    }

    // 2. Column Highlighting (hovered beat column)
    if (store.state.hoveredBeat !== null) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.fillRect(store.state.hoveredBeat * zoomX, 0, zoomX, gridH);
    }

    // 3. Vertical Beat & Bar Lines
    for (let b = 0; b <= totalBeats; b++) {
      const x = b * zoomX;
      const isBar = b % p.beatsPerBar === 0;
      ctx.strokeStyle = isBar ? '#3b435c' : '#222838';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, gridH);
      ctx.stroke();
    }

    // 4. Isolation Shading outside [Point A, Point B]
    const iso = store.state.isolation;
    if (iso.enabled) {
      const ax = iso.pointABeat * zoomX;
      const bx = iso.pointBBeat * zoomX;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(0, 0, ax, gridH);
      ctx.fillRect(bx, 0, gridW - bx, gridH);
    }

    // 5. Render Notes colored by assigned Layer
    const layerMap = new Map(p.layers.map(l => [l.id, l]));
    for (const note of p.notes) {
      const layer = layerMap.get(note.layerId);
      const x = note.startBeat * zoomX;
      const w = Math.max(8, note.duration * zoomX);
      const y = (MAX_MIDI - note.midi) * rowH + 1;
      const h = rowH - 2;
      const selected = store.state.selectedNoteIds.has(note.id);

      ctx.fillStyle = layer?.color || '#6366f1';
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 4);
      ctx.fill();

      if (selected) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.lineWidth = 1;
      }

      if (w > 28) {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText(midiToName(note.midi), x + 4, y + h - 5);
      }
    }

    // 6. Marquee Selection Box
    if (this.marquee) {
      const rx = Math.min(this.marquee.x1, this.marquee.x2);
      const ry = Math.min(this.marquee.y1, this.marquee.y2);
      const rw = Math.abs(this.marquee.x2 - this.marquee.x1);
      const rh = Math.abs(this.marquee.y2 - this.marquee.y1);
      ctx.fillStyle = 'rgba(99, 102, 241, 0.2)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#818cf8';
      ctx.strokeRect(rx, ry, rw, rh);
    }

    // 7. Playhead Vertical Line
    const px = store.state.playheadBeat * zoomX;
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, gridH);
    ctx.stroke();
    ctx.lineWidth = 1;
  }
}
