import { store, uid } from "../state.js";
import { ICONS } from "../icons.js";
import { audioEngine } from "../audioEngine.js";

const MIDI_MIN = 24;  // C1 (7 octaves: C1..B7)
const MIDI_MAX = 107; // B7
const TOTAL_KEYS = MIDI_MAX - MIDI_MIN + 1;
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

function midiToName(midi) {
  const name = NOTE_NAMES[midi % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${octave}`;
}

function isBlackKey(midi) {
  return [1, 3, 6, 8, 10].includes(midi % 12);
}

export function initTimelineView() {
  const viewport = document.getElementById("timeline-grid-viewport");
  const spacer = document.getElementById("timeline-scroll-spacer");
  const gridCanvas = document.getElementById("timeline-grid-canvas");
  const keysCanvas = document.getElementById("timeline-keys-canvas");
  const rulerCanvas = document.getElementById("timeline-ruler-canvas");

  const gridCtx = gridCanvas.getContext("2d");
  const keysCtx = keysCanvas.getContext("2d");
  const rulerCtx = rulerCanvas.getContext("2d");

  // Floating Dock Icons & Tool Selection
  const toolIcons = {
    draw: ICONS.draw,
    move: ICONS.move,
    erase: ICONS.erase,
    select: ICONS.select,
    pan: ICONS.pan
  };
  document.querySelectorAll(".tool-btn[data-tool]").forEach(btn => {
    btn.innerHTML = toolIcons[btn.dataset.tool];
    btn.addEventListener("click", () => setTool(btn.dataset.tool));
  });

  document.getElementById("btn-zoom-in").innerHTML = ICONS.zoomIn;
  document.getElementById("btn-zoom-out").innerHTML = ICONS.zoomOut;
  document.getElementById("btn-copy").innerHTML = ICONS.copy;
  document.getElementById("btn-paste").innerHTML = ICONS.paste;

  document.getElementById("btn-zoom-in").addEventListener("click", () => zoomHorizontal(1.25));
  document.getElementById("btn-zoom-out").addEventListener("click", () => zoomHorizontal(0.8));
  document.getElementById("btn-copy").addEventListener("click", copySelection);
  document.getElementById("btn-paste").addEventListener("click", pasteClipboard);

  // Isolation Toggle
  const btnIsolation = document.getElementById("btn-toggle-isolation");
  btnIsolation.addEventListener("click", () => {
    store.ui.isolation = !store.ui.isolation;
    btnIsolation.textContent = store.ui.isolation ? "A-B On" : "A-B Off";
    btnIsolation.classList.toggle("active", store.ui.isolation);
    render();
  });

  // Select Mode Bar
  document.getElementById("btn-select-all").addEventListener("click", selectAllVisibleNotes);
  document.querySelectorAll('input[name="sel-op"]').forEach(radio => {
    radio.addEventListener("change", (e) => {
      store.ui.selectModeOp = e.target.value;
    });
  });

  // Collapsible Right Inspector
  const sidebar = document.getElementById("inspector-sidebar");
  document.getElementById("btn-toggle-inspector").addEventListener("click", () => {
    sidebar.classList.toggle("collapsed");
    setTimeout(resizeCanvases, 210);
  });

  document.querySelectorAll(".insp-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      store.ui.inspectorTab = tab.dataset.tab;
      document.querySelectorAll(".insp-tab").forEach(t => t.classList.toggle("active", t === tab));
      renderInspector();
    });
  });

  function setTool(tool) {
    store.ui.tool = tool;
    document.querySelectorAll(".tool-btn[data-tool]").forEach(b => b.classList.toggle("active", b.dataset.tool === tool));
    document.getElementById("select-mode-bar").classList.toggle("hidden", tool !== "select");
    render();
  }

  function zoomHorizontal(factor) {
    store.ui.pxPerBeat = Math.max(16, Math.min(200, store.ui.pxPerBeat * factor));
    updateScrollBounds();
    render();
  }

  function selectAllVisibleNotes() {
    const hiddenLayers = new Set(store.layers.filter(l => l.hidden).map(l => l.id));
    store.ui.selectedNoteIds.clear();
    store.project.notes.forEach(n => {
      if (!hiddenLayers.has(n.layerId)) store.ui.selectedNoteIds.add(n.id);
    });
    render();
    renderInspector();
  }

  function copySelection() {
    const selected = store.project.notes.filter(n => store.ui.selectedNoteIds.has(n.id));
    if (selected.length === 0) return;
    const minBeat = Math.min(...selected.map(n => n.startBeat));
    store.ui.clipboard = selected.map(n => ({
      ...n,
      offsetBeat: n.startBeat - minBeat
    }));
  }

  function pasteClipboard() {
    if (!store.ui.clipboard.length) return;
    const baseBeat = store.ui.playheadBeat;
    const activeLayerId = store.ui.activeLayerId;
    store.ui.selectedNoteIds.clear();

    store.ui.clipboard.forEach(item => {
      const newNote = {
        id: uid("n"),
        midi: item.midi,
        startBeat: baseBeat + item.offsetBeat,
        duration: item.duration,
        velocity: item.velocity,
        layerId: activeLayerId
      };
      store.project.notes.push(newNote);
      store.ui.selectedNoteIds.add(newNote.id);
    });
    render();
    renderInspector();
  }

  // Wheel Controls: Vertical, Shift+Horizontal, Alt+Zoom
  viewport.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.altKey) {
      zoomHorizontal(e.deltaY < 0 ? 1.15 : 0.87);
    } else if (e.shiftKey) {
      viewport.scrollLeft += e.deltaY;
    } else {
      viewport.scrollTop += e.deltaY;
      viewport.scrollLeft += e.deltaX;
    }
    render();
  }, { passive: false });

  viewport.addEventListener("scroll", render);

  // Ruler Interaction: Place Playhead or Drag Point A / Point B
  let draggingRulerMode = null; // "playhead" | "A" | "B"
  rulerCanvas.addEventListener("pointerdown", (e) => {
    const rect = rulerCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left + viewport.scrollLeft;
    const beat = Math.max(0, Math.round((x / store.ui.pxPerBeat) * 4) / 4);

    if (store.ui.isolation) {
      const distA = Math.abs(beat - store.ui.pointA);
      const distB = Math.abs(beat - store.ui.pointB);
      if (distA < 0.6) draggingRulerMode = "A";
      else if (distB < 0.6) draggingRulerMode = "B";
      else draggingRulerMode = "playhead";
    } else {
      draggingRulerMode = "playhead";
    }

    updateRulerDrag(beat);
    rulerCanvas.setPointerCapture(e.pointerId);
  });

  rulerCanvas.addEventListener("pointermove", (e) => {
    if (!draggingRulerMode) return;
    const rect = rulerCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left + viewport.scrollLeft;
    const beat = Math.max(0, Math.round((x / store.ui.pxPerBeat) * 4) / 4);
    updateRulerDrag(beat);
  });

  rulerCanvas.addEventListener("pointerup", () => {
    draggingRulerMode = null;
  });

  function updateRulerDrag(beat) {
    if (draggingRulerMode === "A") {
      store.ui.pointA = Math.min(beat, store.ui.pointB - 0.5);
    } else if (draggingRulerMode === "B") {
      store.ui.pointB = Math.max(beat, store.ui.pointA + 0.5);
    } else {
      store.ui.playheadBeat = beat;
      if (!store.ui.isPlaying) store.ui.currentPlayBeat = beat;
    }
    render();
  }

  // Grid Pointer Interaction (Touch + Mouse)
  let pointerState = null;

  gridCanvas.addEventListener("pointerdown", (e) => {
    const rect = gridCanvas.getBoundingClientRect();
    const vx = e.clientX - rect.left;
    const vy = e.clientY - rect.top;
    const worldX = vx + viewport.scrollLeft;
    const worldY = vy + viewport.scrollTop;

    const beat = worldX / store.ui.pxPerBeat;
    const snappedBeat = Math.floor(beat * 4) / 4;
    const midi = MIDI_MAX - Math.floor(worldY / store.ui.rowHeight);

    const hiddenLayers = new Set(store.layers.filter(l => l.hidden).map(l => l.id));
    const hitNote = [...store.project.notes].reverse().find(n =>
      !hiddenLayers.has(n.layerId) &&
      n.midi === midi &&
      beat >= n.startBeat &&
      beat <= n.startBeat + n.duration
    );

    const tool = store.ui.tool;

    if (tool === "pan") {
      pointerState = {
        mode: "pan",
        startX: e.clientX,
        startY: e.clientY,
        origScrollLeft: viewport.scrollLeft,
        origScrollTop: viewport.scrollTop
      };
    } else if (tool === "draw") {
      if (hitNote) {
        // Resize right edge or select
        const isEdge = beat >= hitNote.startBeat + hitNote.duration - 0.25;
        store.ui.selectedNoteIds = new Set([hitNote.id]);
        pointerState = {
          mode: isEdge ? "resize" : "move",
          note: hitNote,
          origStart: hitNote.startBeat,
          origMidi: hitNote.midi,
          origDur: hitNote.duration,
          startBeat: beat
        };
      } else {
        const newNote = {
          id: uid("n"),
          midi,
          startBeat: snappedBeat,
          duration: 1,
          velocity: 0.85,
          layerId: store.ui.activeLayerId
        };
        store.project.notes.push(newNote);
        store.ui.selectedNoteIds = new Set([newNote.id]);
        audioEngine.previewNote(midi, newNote.layerId, 0.5);
        pointerState = {
          mode: "resize",
          note: newNote,
          origDur: 1,
          startBeat: snappedBeat
        };
      }
    } else if (tool === "erase") {
      if (hitNote) {
        store.project.notes = store.project.notes.filter(n => n.id !== hitNote.id);
        store.ui.selectedNoteIds.delete(hitNote.id);
      }
      pointerState = { mode: "erase" };
    } else if (tool === "move") {
      if (hitNote) {
        if (!store.ui.selectedNoteIds.has(hitNote.id)) {
          store.ui.selectedNoteIds = new Set([hitNote.id]);
        }
        const snapshots = store.project.notes
          .filter(n => store.ui.selectedNoteIds.has(n.id))
          .map(n => ({ note: n, origStart: n.startBeat, origMidi: n.midi }));
        pointerState = { mode: "moveGroup", snapshots, startBeat: beat, startMidi: midi };
      }
    } else if (tool === "select") {
      const op = e.shiftKey ? "add" : e.altKey ? "subtract" : (store.ui.selectModeOp || "replace");
      if (hitNote) {
        if (op === "add") store.ui.selectedNoteIds.add(hitNote.id);
        else if (op === "subtract") store.ui.selectedNoteIds.delete(hitNote.id);
        else store.ui.selectedNoteIds = new Set([hitNote.id]);
      } else if (op === "replace") {
        store.ui.selectedNoteIds.clear();
      }
      pointerState = {
        mode: "marquee",
        op,
        x0: worldX,
        y0: worldY,
        x1: worldX,
        y1: worldY
      };
    }

    gridCanvas.setPointerCapture(e.pointerId);
    render();
    renderInspector();
  });

  gridCanvas.addEventListener("pointermove", (e) => {
    const rect = gridCanvas.getBoundingClientRect();
    const vx = e.clientX - rect.left;
    const vy = e.clientY - rect.top;
    const worldX = vx + viewport.scrollLeft;
    const worldY = vy + viewport.scrollTop;

    store.ui.hoverBeat = Math.floor(worldX / store.ui.pxPerBeat);
    store.ui.hoverMidi = MIDI_MAX - Math.floor(worldY / store.ui.rowHeight);

    if (!pointerState) {
      render();
      return;
    }

    if (pointerState.mode === "pan") {
      viewport.scrollLeft = pointerState.origScrollLeft - (e.clientX - pointerState.startX);
      viewport.scrollTop = pointerState.origScrollTop - (e.clientY - pointerState.startY);
    } else if (pointerState.mode === "resize") {
      const beat = worldX / store.ui.pxPerBeat;
      const newDur = Math.max(0.25, Math.round((beat - pointerState.note.startBeat) * 4) / 4);
      pointerState.note.duration = newDur;
    } else if (pointerState.mode === "move") {
      const deltaBeat = Math.round(((worldX / store.ui.pxPerBeat) - pointerState.startBeat) * 4) / 4;
      pointerState.note.startBeat = Math.max(0, pointerState.origStart + deltaBeat);
      pointerState.note.midi = Math.max(MIDI_MIN, Math.min(MIDI_MAX, store.ui.hoverMidi));
    } else if (pointerState.mode === "moveGroup") {
      const deltaBeat = Math.round(((worldX / store.ui.pxPerBeat) - pointerState.startBeat) * 4) / 4;
      const deltaMidi = store.ui.hoverMidi - pointerState.startMidi;
      pointerState.snapshots.forEach(s => {
        s.note.startBeat = Math.max(0, s.origStart + deltaBeat);
        s.note.midi = Math.max(MIDI_MIN, Math.min(MIDI_MAX, s.origMidi + deltaMidi));
      });
    } else if (pointerState.mode === "erase") {
      const beat = worldX / store.ui.pxPerBeat;
      const hiddenLayers = new Set(store.layers.filter(l => l.hidden).map(l => l.id));
      store.project.notes = store.project.notes.filter(n =>
        hiddenLayers.has(n.layerId) ||
        !(n.midi === store.ui.hoverMidi && beat >= n.startBeat && beat <= n.startBeat + n.duration)
      );
    } else if (pointerState.mode === "marquee") {
      pointerState.x1 = worldX;
      pointerState.y1 = worldY;
    }

    render();
  });

  gridCanvas.addEventListener("pointerup", () => {
    if (pointerState && pointerState.mode === "marquee") {
      const minX = Math.min(pointerState.x0, pointerState.x1);
      const maxX = Math.max(pointerState.x0, pointerState.x1);
      const minY = Math.min(pointerState.y0, pointerState.y1);
      const maxY = Math.max(pointerState.y0, pointerState.y1);

      const minBeat = minX / store.ui.pxPerBeat;
      const maxBeat = maxX / store.ui.pxPerBeat;
      const maxMidi = MIDI_MAX - Math.floor(minY / store.ui.rowHeight);
      const minMidi = MIDI_MAX - Math.floor(maxY / store.ui.rowHeight);

      const hiddenLayers = new Set(store.layers.filter(l => l.hidden).map(l => l.id));
      store.project.notes.forEach(n => {
        if (hiddenLayers.has(n.layerId)) return;
        const overlaps =
          n.midi >= minMidi &&
          n.midi <= maxMidi &&
          n.startBeat + n.duration >= minBeat &&
          n.startBeat <= maxBeat;

        if (overlaps) {
          if (pointerState.op === "subtract") store.ui.selectedNoteIds.delete(n.id);
          else store.ui.selectedNoteIds.add(n.id);
        }
      });
    }

    pointerState = null;
    render();
    renderInspector();
  });

  // Keyboard Shortcuts
  window.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;

    if (e.code === "Space") {
      e.preventDefault();
      store.ui.isPlaying ? audioEngine.stop() : audioEngine.play();
    } else if (e.key === "Enter") {
      audioEngine.returnToStartWithoutStopping();
    } else if (e.key.toLowerCase() === "l") {
      document.getElementById("btn-loop").click();
    } else if (e.key === "1" || e.key.toLowerCase() === "d") {
      setTool("draw");
    } else if (e.key === "2" || e.key.toLowerCase() === "m") {
      setTool("move");
    } else if (e.key === "3" || e.key.toLowerCase() === "e") {
      setTool("erase");
    } else if (e.key === "4" || e.key.toLowerCase() === "s") {
      setTool("select");
    } else if (e.key === "5" || e.key.toLowerCase() === "h") {
      setTool("pan");
    } else if (e.key === "=" || e.key === "+") {
      zoomHorizontal(1.2);
    } else if (e.key === "-") {
      zoomHorizontal(0.85);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      setTool("select");
      selectAllVisibleNotes();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      copySelection();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
      pasteClipboard();
    } else if (e.key === "Delete" || e.key === "Backspace") {
      store.project.notes = store.project.notes.filter(n => !store.ui.selectedNoteIds.has(n.id));
      store.ui.selectedNoteIds.clear();
      render();
      renderInspector();
    }
  });

  function updateScrollBounds() {
    const totalBeats = Math.max(1, store.project.bars * store.project.beatsPerBar);
    spacer.style.width = `${totalBeats * store.ui.pxPerBeat}px`;
    spacer.style.height = `${TOTAL_KEYS * store.ui.rowHeight}px`;
  }

  function resizeCanvases() {
    const dpr = window.devicePixelRatio || 1;
    const gw = viewport.clientWidth;
    const gh = viewport.clientHeight;
    gridCanvas.width = gw * dpr;
    gridCanvas.height = gh * dpr;
    gridCanvas.style.width = `${gw}px`;
    gridCanvas.style.height = `${gh}px`;
    gridCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const kw = 74;
    keysCanvas.width = kw * dpr;
    keysCanvas.height = gh * dpr;
    keysCanvas.style.width = `${kw}px`;
    keysCanvas.style.height = `${gh}px`;
    keysCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const rh = 42;
    rulerCanvas.width = gw * dpr;
    rulerCanvas.height = rh * dpr;
    rulerCanvas.style.width = `${gw}px`;
    rulerCanvas.style.height = `${rh}px`;
    rulerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    render();
  }

  function render() {
    const gw = viewport.clientWidth;
    const gh = viewport.clientHeight;
    const scrollX = viewport.scrollLeft;
    const scrollY = viewport.scrollTop;
    const pxBeat = store.ui.pxPerBeat;
    const rowH = store.ui.rowHeight;
    const bpb = store.project.beatsPerBar || 4;
    const totalBeats = store.project.bars * bpb;

    // 1. CLEAR & DRAW GRID ROWS (WITH HOVER ROW HIGHLIGHT)
    gridCtx.clearRect(0, 0, gw, gh);
    for (let m = MIDI_MAX; m >= MIDI_MIN; m--) {
      const idx = MIDI_MAX - m;
      const y = idx * rowH - scrollY;
      if (y + rowH < 0 || y > gh) continue;

      const isHoverRow = m === store.ui.hoverMidi;
      gridCtx.fillStyle = isHoverRow
        ? "rgba(59, 130, 246, 0.14)"
        : isBlackKey(m)
          ? "#15181e"
          : "#191d24";
      gridCtx.fillRect(0, y, gw, rowH);

      gridCtx.strokeStyle = "#232832";
      gridCtx.beginPath();
      gridCtx.moveTo(0, y + rowH);
      gridCtx.lineTo(gw, y + rowH);
      gridCtx.stroke();
    }

    // 2. DRAW BEAT & BAR COLUMNS (WITH HOVER COLUMN HIGHLIGHT & BAR FADES)
    const startBeatVis = Math.floor(scrollX / pxBeat);
    const endBeatVis = Math.min(Math.ceil(totalBeats), Math.ceil((scrollX + gw) / pxBeat));

    for (let b = startBeatVis; b <= endBeatVis; b++) {
      const x = b * pxBeat - scrollX;
      const isBarStart = b % bpb === 0;

      if (b === store.ui.hoverBeat) {
        gridCtx.fillStyle = "rgba(59, 130, 246, 0.08)";
        gridCtx.fillRect(x, 0, pxBeat, gh);
      }

      gridCtx.strokeStyle = isBarStart ? "#3b4454" : "#222731";
      gridCtx.lineWidth = isBarStart ? 1.5 : 1;
      gridCtx.beginPath();
      gridCtx.moveTo(x, 0);
      gridCtx.lineTo(x, gh);
      gridCtx.stroke();
    }

    // 3. DRAW A-B ISOLATION SHADING
    if (store.ui.isolation) {
      const ax = store.ui.pointA * pxBeat - scrollX;
      const bx = store.ui.pointB * pxBeat - scrollX;
      gridCtx.fillStyle = "rgba(245, 158, 11, 0.08)";
      gridCtx.fillRect(ax, 0, bx - ax, gh);
    }

    // 4. DRAW NOTES
    const layerMap = new Map(store.layers.map(l => [l.id, l]));
    store.project.notes.forEach(note => {
      const layer = layerMap.get(note.layerId);
      if (layer && layer.hidden) return;

      const x = note.startBeat * pxBeat - scrollX;
      const w = Math.max(4, note.duration * pxBeat - 1);
      const y = (MIDI_MAX - note.midi) * rowH - scrollY + 1;
      const h = rowH - 2;

      if (x + w < 0 || x > gw || y + h < 0 || y > gh) return;

      const isSelected = store.ui.selectedNoteIds.has(note.id);
      gridCtx.fillStyle = layer ? layer.color : "#3b82f6";
      gridCtx.globalAlpha = layer && layer.muted ? 0.35 : 0.92;
      gridCtx.beginPath();
      gridCtx.roundRect(x, y, w, h, 3);
      gridCtx.fill();
      gridCtx.globalAlpha = 1;

      if (isSelected) {
        gridCtx.strokeStyle = "#ffffff";
        gridCtx.lineWidth = 2;
        gridCtx.stroke();
      }
    });

    // 5. DRAW MARQUEE SELECTION BOX
    if (pointerState && pointerState.mode === "marquee") {
      const mx = Math.min(pointerState.x0, pointerState.x1) - scrollX;
      const my = Math.min(pointerState.y0, pointerState.y1) - scrollY;
      const mw = Math.abs(pointerState.x1 - pointerState.x0);
      const mh = Math.abs(pointerState.y1 - pointerState.y0);
      gridCtx.fillStyle = "rgba(59, 130, 246, 0.2)";
      gridCtx.strokeStyle = "#3b82f6";
      gridCtx.lineWidth = 1;
      gridCtx.fillRect(mx, my, mw, mh);
      gridCtx.strokeRect(mx, my, mw, mh);
    }

    // 6. DRAW PLAYHEAD CURSOR ON GRID
    const playX = store.ui.currentPlayBeat * pxBeat - scrollX;
    gridCtx.strokeStyle = "#10b981";
    gridCtx.lineWidth = 2;
    gridCtx.beginPath();
    gridCtx.moveTo(playX, 0);
    gridCtx.lineTo(playX, gh);
    gridCtx.stroke();

    // 7. DRAW FROZEN LEFT PIANO KEYS
    keysCtx.clearRect(0, 0, 74, gh);
    for (let m = MIDI_MAX; m >= MIDI_MIN; m--) {
      const y = (MIDI_MAX - m) * rowH - scrollY;
      if (y + rowH < 0 || y > gh) continue;

      const black = isBlackKey(m);
      keysCtx.fillStyle = m === store.ui.hoverMidi ? "#3b82f6" : black ? "#1e222b" : "#e2e8f0";
      keysCtx.fillRect(0, y, 74, rowH - 1);

      keysCtx.fillStyle = m === store.ui.hoverMidi || black ? "#f8fafc" : "#0f172a";
      keysCtx.font = m % 12 === 0 ? "bold 11px sans-serif" : "10px sans-serif";
      keysCtx.fillText(midiToName(m), 8, y + rowH - 5);
    }

    // 8. DRAW FROZEN TOP RULER (SECTIONS + BAR/BEAT NUMBERS + A-B MARKERS + PLAYHEAD)
    rulerCtx.clearRect(0, 0, gw, 42);
    // Sections strip (top 16px)
    store.sections.forEach(sec => {
      const sx = (sec.barFrom - 1) * bpb * pxBeat - scrollX;
      const sw = (sec.barTo - sec.barFrom + 1) * bpb * pxBeat;
      rulerCtx.fillStyle = "rgba(59, 130, 246, 0.25)";
      rulerCtx.fillRect(sx, 0, sw, 16);
      rulerCtx.strokeStyle = "#3b82f6";
      rulerCtx.strokeRect(sx, 0, sw, 16);
      rulerCtx.fillStyle = "#f1f5f9";
      rulerCtx.font = "bold 10px sans-serif";
      rulerCtx.fillText(sec.name, sx + 4, 12);
    });

    for (let b = startBeatVis; b <= endBeatVis; b++) {
      const x = b * pxBeat - scrollX;
      const isBar = b % bpb === 0;
      const barNum = Math.floor(b / bpb) + 1;
      const beatInBar = (b % bpb) + 1;

      rulerCtx.strokeStyle = isBar ? "#64748b" : "#334155";
      rulerCtx.beginPath();
      rulerCtx.moveTo(x, isBar ? 18 : 28);
      rulerCtx.lineTo(x, 42);
      rulerCtx.stroke();

      if (isBar || pxBeat >= 36) {
        rulerCtx.fillStyle = isBar ? "#f1f5f9" : "#94a3b8";
        rulerCtx.font = isBar ? "bold 11px sans-serif" : "10px sans-serif";
        rulerCtx.fillText(isBar ? `${barNum}` : `${barNum}.${beatInBar}`, x + 3, 36);
      }
    }

    if (store.ui.isolation) {
      const ax = store.ui.pointA * pxBeat - scrollX;
      const bx = store.ui.pointB * pxBeat - scrollX;
      rulerCtx.fillStyle = "#f59e0b";
      rulerCtx.fillRect(ax - 5, 18, 10, 24);
      rulerCtx.fillRect(bx - 5, 18, 10, 24);
      rulerCtx.fillStyle = "#000";
      rulerCtx.font = "bold 10px sans-serif";
      rulerCtx.fillText("A", ax - 3, 34);
      rulerCtx.fillText("B", bx - 3, 34);
    }

    // Playhead triangle on ruler
    rulerCtx.fillStyle = "#10b981";
    rulerCtx.beginPath();
    rulerCtx.moveTo(playX - 6, 18);
    rulerCtx.lineTo(playX + 6, 18);
    rulerCtx.lineTo(playX, 28);
    rulerCtx.closePath();
    rulerCtx.fill();
  }

  function renderInspector() {
    const body = document.getElementById("inspector-body");
    const tab = store.ui.inspectorTab;
    body.innerHTML = "";

    if (tab === "note") {
      const selected = store.project.notes.filter(n => store.ui.selectedNoteIds.has(n.id));
      if (selected.length === 0) {
        body.innerHTML = `<p style="color:var(--text-secondary)">Select a note to inspect and edit its properties.</p>`;
        return;
      }
      const n = selected[0];
      const card = document.createElement("div");
      card.className = "insp-card";
      card.innerHTML = `
        <strong>${selected.length > 1 ? `${selected.length} Notes Selected` : `Note (${midiToName(n.midi)})`}</strong>
        <div class="insp-row"><span>MIDI Pitch</span><input type="number" id="insp-midi" min="24" max="107" value="${n.midi}"/></div>
        <div class="insp-row"><span>Start Beat</span><input type="number" id="insp-start" step="0.25" min="0" value="${n.startBeat}"/></div>
        <div class="insp-row"><span>Duration</span><input type="number" id="insp-dur" step="0.25" min="0.125" value="${n.duration}"/></div>
        <div class="insp-row"><span>Velocity</span><input type="number" id="insp-vel" step="0.05" min="0" max="1" value="${n.velocity}"/></div>
        <div class="insp-row"><span>Layer</span><select id="insp-layer">${store.layers.map(l => `<option value="${l.id}" ${l.id === n.layerId ? "selected" : ""}>${l.name}</option>`).join("")}</select></div>
      `;
      card.querySelector("#insp-midi").addEventListener("change", e => { selected.forEach(item => item.midi = +e.target.value); render(); });
      card.querySelector("#insp-start").addEventListener("change", e => { selected.forEach(item => item.startBeat = +e.target.value); render(); });
      card.querySelector("#insp-dur").addEventListener("change", e => { selected.forEach(item => item.duration = Math.max(0.125, +e.target.value)); render(); });
      card.querySelector("#insp-vel").addEventListener("change", e => { selected.forEach(item => item.velocity = +e.target.value); render(); });
      card.querySelector("#insp-layer").addEventListener("change", e => { selected.forEach(item => item.layerId = e.target.value); render(); });
      body.appendChild(card);

    } else if (tab === "layers") {
      const addBtn = document.createElement("button");
      addBtn.textContent = "+ Add Note Layer";
      addBtn.addEventListener("click", () => {
        const colors = ["#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#06b6d4"];
        const newLayer = {
          id: uid("layer"),
          name: `Layer ${store.layers.length + 1}`,
          instrument: "Piano",
          effect: "No Effect",
          effectParams: {},
          volume: 0.85,
          muted: false,
          hidden: false,
          color: colors[store.layers.length % colors.length]
        };
        store.layers.push(newLayer);
        store.ui.activeLayerId = newLayer.id;
        renderInspector();
      });
      body.appendChild(addBtn);

      store.layers.forEach(layer => {
        const isActive = store.ui.activeLayerId === layer.id;
        const card = document.createElement("div");
        card.className = "insp-card";
        card.style.borderColor = isActive ? layer.color : "var(--border-color)";
        card.innerHTML = `
          <div class="insp-row">
            <input type="text" value="${layer.name}" class="layer-name-inp" style="flex:1;font-weight:600" />
            <button class="layer-act-btn ${isActive ? "active" : ""}">${isActive ? "Active" : "Use"}</button>
          </div>
          <div class="insp-row">
            <span>Instrument: ${layer.instrument}</span>
            <span>FX: ${layer.effect}</span>
          </div>
          <div class="insp-row">
            <label><input type="checkbox" class="layer-mute" ${layer.muted ? "checked" : ""}/> Mute</label>
            <label><input type="checkbox" class="layer-hide" ${layer.hidden ? "checked" : ""}/> Hide</label>
            <button class="layer-dup">Copy Layer</button>
          </div>
        `;
        card.querySelector(".layer-name-inp").addEventListener("change", e => { layer.name = e.target.value; });
        card.querySelector(".layer-act-btn").addEventListener("click", () => { store.ui.activeLayerId = layer.id; renderInspector(); });
        card.querySelector(".layer-mute").addEventListener("change", e => { layer.muted = e.target.checked; audioEngine.ensureAllLayers(); render(); });
        card.querySelector(".layer-hide").addEventListener("change", e => {
          layer.hidden = e.target.checked;
          if (layer.hidden) {
            store.project.notes.forEach(n => { if (n.layerId === layer.id) store.ui.selectedNoteIds.delete(n.id); });
          }
          render();
        });
        card.querySelector(".layer-dup").addEventListener("click", () => {
          const copyLayer = { ...layer, id: uid("layer"), name: `${layer.name} (Copy)` };
          store.layers.push(copyLayer);
          const notesToCopy = store.project.notes.filter(n => n.layerId === layer.id);
          notesToCopy.forEach(n => store.project.notes.push({ ...n, id: uid("n"), layerId: copyLayer.id }));
          render();
          renderInspector();
        });
        body.appendChild(card);
      });

    } else if (tab === "sections") {
      const addSec = document.createElement("button");
      addSec.textContent = "+ Add Section";
      addSec.addEventListener("click", () => {
        store.sections.push({ id: uid("sec"), name: `Section ${store.sections.length + 1}`, barFrom: 1, barTo: 4 });
        render();
        renderInspector();
      });
      body.appendChild(addSec);

      store.sections.forEach(sec => {
        const card = document.createElement("div");
        card.className = "insp-card";
        card.innerHTML = `
          <div class="insp-row"><input type="text" class="sec-name" value="${sec.name}" style="flex:1"/><button class="sec-dup">Copy Section</button></div>
          <div class="insp-row">
            <span>From Bar</span><input type="number" class="sec-from" min="1" value="${sec.barFrom}" style="width:55px"/>
            <span>To Bar</span><input type="number" class="sec-to" min="1" value="${sec.barTo}" style="width:55px"/>
          </div>
        `;
        card.querySelector(".sec-name").addEventListener("change", e => { sec.name = e.target.value; render(); });
        card.querySelector(".sec-from").addEventListener("change", e => { sec.barFrom = Math.max(1, +e.target.value); render(); });
        card.querySelector(".sec-to").addEventListener("change", e => { sec.barTo = Math.max(sec.barFrom, +e.target.value); render(); });
        card.querySelector(".sec-dup").addEventListener("click", () => {
          const bpb = store.project.beatsPerBar;
          const spanBars = sec.barTo - sec.barFrom + 1;
          const startBeat = (sec.barFrom - 1) * bpb;
          const endBeat = sec.barTo * bpb;
          const shiftBeats = spanBars * bpb;

          const newSec = { id: uid("sec"), name: `${sec.name} Copy`, barFrom: sec.barTo + 1, barTo: sec.barTo + spanBars };
          store.sections.push(newSec);
          if (newSec.barTo > store.project.bars) store.project.bars = newSec.barTo;

          const inRange = store.project.notes.filter(n => n.startBeat >= startBeat && n.startBeat < endBeat);
          inRange.forEach(n => store.project.notes.push({ ...n, id: uid("n"), startBeat: n.startBeat + shiftBeats }));
          updateScrollBounds();
          render();
          renderInspector();
        });
        body.appendChild(card);
      });

    } else if (tab === "bars") {
      const card = document.createElement("div");
      card.className = "insp-card";
      card.innerHTML = `
        <strong>Bar Volume Fade In / Fade Out</strong>
        <div class="insp-row"><span>Bar #</span><input type="number" id="fade-bar-num" min="1" max="${Math.ceil(store.project.bars)}" value="1" style="width:65px"/></div>
        <div class="insp-row"><span>Fade In (0-1)</span><input type="range" id="fade-in-val" min="0" max="1" step="0.05" value="0"/></div>
        <div class="insp-row"><span>Fade Out (0-1)</span><input type="range" id="fade-out-val" min="0" max="1" step="0.05" value="0"/></div>
      `;
      const barInp = card.querySelector("#fade-bar-num");
      const inInp = card.querySelector("#fade-in-val");
      const outInp = card.querySelector("#fade-out-val");

      const loadBar = () => {
        const f = store.barFades[+barInp.value] || { fadeIn: 0, fadeOut: 0 };
        inInp.value = f.fadeIn;
        outInp.value = f.fadeOut;
      };
      const saveBar = () => {
        store.barFades[+barInp.value] = { fadeIn: +inInp.value, fadeOut: +outInp.value };
      };
      barInp.addEventListener("change", loadBar);
      inInp.addEventListener("input", saveBar);
      outInp.addEventListener("input", saveBar);
      loadBar();
      body.appendChild(card);

    } else if (tab === "mixer") {
      const masterCard = document.createElement("div");
      masterCard.className = "insp-card";
      masterCard.innerHTML = `
        <strong>Master Volume</strong>
        <input type="range" min="0" max="1" step="0.01" value="${store.ui.masterVolume}" />
      `;
      masterCard.querySelector("input").addEventListener("input", e => {
        store.ui.masterVolume = +e.target.value;
        audioEngine.ensureAllLayers();
      });
      body.appendChild(masterCard);

      store.layers.forEach(layer => {
        const lCard = document.createElement("div");
        lCard.className = "insp-card";
        lCard.innerHTML = `
          <div class="insp-row"><strong>${layer.name}</strong><span>${Math.round(layer.volume * 100)}%</span></div>
          <input type="range" min="0" max="1" step="0.01" value="${layer.volume}" />
        `;
        lCard.querySelector("input").addEventListener("input", e => {
          layer.volume = +e.target.value;
          lCard.querySelector("span").textContent = `${Math.round(layer.volume * 100)}%`;
          audioEngine.ensureAllLayers();
        });
        body.appendChild(lCard);
      });
    }
  }

  window.addEventListener("resize", resizeCanvases);
  store.subscribe((ev) => {
    if (["projectLoaded", "settingsChanged", "notesChanged"].includes(ev)) {
      updateScrollBounds();
      render();
      renderInspector();
    } else if (ev === "layersChanged") {
      render();
      renderInspector();
    } else if (ev === "playhead" || ev === "transport") {
      render();
    }
  });

  // Initial layout & scroll to Middle C (C4 = MIDI 60)
  updateScrollBounds();
  resizeCanvases();
  viewport.scrollTop = (MIDI_MAX - 72) * store.ui.rowHeight;
  renderInspector();
}