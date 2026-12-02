/**
 * PulseStudio — Modular Mobile-First DAW & Music Sheet App
 * Architecture:
 *  - State Store (Notes, Layers, Sections, Transport, A-B Loop)
 *  - Lightweight Tone.js Audio Engine + Offline WAV Exporter
 *  - Extensible View Registry (Timeline Canvas + SVG Grand Staff Sheet Music)
 */

(() => {
  // =========================================================================
  // 1. CONSTANTS & PITCH HELPERS
  // =========================================================================
  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const MIN_MIDI = 36; // C2
  const MAX_MIDI = 84; // C6
  const TOTAL_KEYS = MAX_MIDI - MIN_MIDI + 1;
  const STEPS_PER_BEAT = 4; // 16th note resolution
  const BEATS_PER_BAR = 4;
  const STEPS_PER_BAR = STEPS_PER_BEAT * BEATS_PER_BAR;

  const LAYER_COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#8b5cf6"];

  function midiToNoteName(midi) {
    const octave = Math.floor(midi / 12) - 1;
    const name = NOTE_NAMES[midi % 12];
    return `${name}${octave}`;
  }

  function isBlackKey(midi) {
    return [1, 3, 6, 8, 10].includes(midi % 12);
  }

  // =========================================================================
  // 2. APPLICATION STATE
  // =========================================================================
  const state = {
    projectName: "Untitled Composition",
    bpm: 120,
    bars: 8,
    isPlaying: false,
    loopEnabled: true,
    playheadStep: 0,
    abLoop: { enabled: false, startBar: 1, endBar: 3 },
    activeView: "timeline",
    activeTool: "draw", // draw | move | erase | select | pan
    selectedNoteIds: new Set(),
    clipboard: [],
    activeLayerId: "layer-1",
    viewport: {
      scrollX: 0,
      scrollY: 160,
      stepWidth: 28,
      rowHeight: 24,
      hoverStep: -1,
      hoverMidi: -1,
    },
    layers: [
      {
        id: "layer-1",
        name: "Grand Piano",
        color: "#6366f1",
        muted: false,
        effectPreset: "none", // none | reverb | delay | acoustic | saxophone
        fxParams: {
          brightness: 0.7,
          reverbDecay: 2.2,
          reverbWet: 0.4,
          delayTime: 0.25,
          delayFeedback: 0.35,
          delayWet: 0.35,
          acousticResonance: 0.6,
          saxVibrato: 0.4,
          enabled: true,
        },
      },
    ],
    sections: [
      { id: "sec-1", name: "Intro", startBar: 1, endBar: 4, color: "#3b82f6" },
      { id: "sec-2", name: "Main Theme", startBar: 5, endBar: 8, color: "#10b981" },
    ],
    notes: [
      { id: "n1", midi: 60, start: 0, duration: 4, velocity: 0.85, layerId: "layer-1" },
      { id: "n2", midi: 64, start: 4, duration: 4, velocity: 0.85, layerId: "layer-1" },
      { id: "n3", midi: 67, start: 8, duration: 4, velocity: 0.85, layerId: "layer-1" },
      { id: "n4", midi: 72, start: 12, duration: 4, velocity: 0.9, layerId: "layer-1" },
      { id: "n5", midi: 48, start: 0, duration: 8, velocity: 0.75, layerId: "layer-1" },
      { id: "n6", midi: 55, start: 8, duration: 8, velocity: 0.75, layerId: "layer-1" },
    ],
  };

  // =========================================================================
  // 3. LIGHTWEIGHT TONE.JS AUDIO ENGINE & WAV EXPORTER
  // =========================================================================
  class AudioEngine {
    constructor() {
      this.layerChains = new Map();
      this.loopEventId = null;
    }

    buildLayerChain(layer, destination = Tone.getDestination()) {
      const p = layer.fxParams;
      let synth;
      let fxNode = null;

      // 1. Configure oscillator/envelope per preset (lightweight synthesis)
      switch (layer.effectPreset) {
        case "none": // Grand Piano style
          synth = new Tone.PolySynth(Tone.Synth, {
            maxPolyphony: 8,
            oscillator: { type: "triangle8" },
            envelope: { attack: 0.008, decay: 0.65, sustain: 0.18, release: 0.9 },
          });
          break;

        case "reverb":
          synth = new Tone.PolySynth(Tone.Synth, {
            maxPolyphony: 8,
            oscillator: { type: "triangle" },
            envelope: { attack: 0.015, decay: 0.5, sustain: 0.3, release: 1.1 },
          });
          if (p.enabled) {
            fxNode = new Tone.Reverb({ decay: p.reverbDecay, wet: p.reverbWet });
          }
          break;

        case "delay":
          synth = new Tone.PolySynth(Tone.Synth, {
            maxPolyphony: 8,
            oscillator: { type: "sine" },
            envelope: { attack: 0.01, decay: 0.4, sustain: 0.25, release: 0.6 },
          });
          if (p.enabled) {
            fxNode = new Tone.FeedbackDelay({
              delayTime: p.delayTime,
              feedback: p.delayFeedback,
              wet: p.delayWet,
            });
          }
          break;

        case "acoustic":
          synth = new Tone.PolySynth(Tone.Synth, {
            maxPolyphony: 8,
            oscillator: { type: "fatsine", count: 2, spread: 12 },
            envelope: { attack: 0.005, decay: 0.35, sustain: 0.08, release: 0.45 },
          });
          if (p.enabled) {
            fxNode = new Tone.Filter(800 + p.acousticResonance * 2200, "lowpass");
          }
          break;

        case "saxophone":
          synth = new Tone.PolySynth(Tone.FMSynth, {
            maxPolyphony: 6,
            harmonicity: 2,
            modulationIndex: 3.5 + p.saxVibrato * 4,
            oscillator: { type: "sawtooth" },
            envelope: { attack: 0.06, decay: 0.2, sustain: 0.75, release: 0.35 },
          });
          if (p.enabled) {
            fxNode = new Tone.Filter(1400, "lowpass");
          }
          break;
      }

      if (fxNode) {
        synth.connect(fxNode);
        fxNode.connect(destination);
      } else {
        synth.connect(destination);
      }

      return { synth, fxNode };
    }

    rebuildAllChains() {
      this.disposeAll();
      state.layers.forEach((layer) => {
        this.layerChains.set(layer.id, this.buildLayerChain(layer));
      });
    }

    disposeAll() {
      this.layerChains.forEach(({ synth, fxNode }) => {
        synth.dispose();
        if (fxNode) fxNode.dispose();
      });
      this.layerChains.clear();
    }

    triggerPreview(layer, midi = 60) {
      Tone.start();
      if (!this.layerChains.has(layer.id)) {
        this.layerChains.set(layer.id, this.buildLayerChain(layer));
      }
      const chain = this.layerChains.get(layer.id);
      chain.synth.triggerAttackRelease(midiToNoteName(midi), "8n", undefined, 0.85);
    }

    async togglePlay() {
      await Tone.start();
      if (state.isPlaying) {
        this.stop();
        return;
      }

      this.rebuildAllChains();
      Tone.Transport.bpm.value = state.bpm;
      state.isPlaying = true;
      updateTransportUI();

      const stepSeconds = () => 60 / state.bpm / STEPS_PER_BEAT;

      this.loopEventId = Tone.Transport.scheduleRepeat((time) => {
        const startLimit = state.abLoop.enabled
          ? (state.abLoop.startBar - 1) * STEPS_PER_BAR
          : 0;
        const endLimit = state.abLoop.enabled
          ? state.abLoop.endBar * STEPS_PER_BAR
          : state.bars * STEPS_PER_BAR;

        if (state.playheadStep < startLimit || state.playheadStep >= endLimit) {
          state.playheadStep = startLimit;
        }

        // Trigger notes starting on current 16th step
        const currentStep = state.playheadStep;
        state.notes.forEach((note) => {
          if (note.start === currentStep) {
            const layer = state.layers.find((l) => l.id === note.layerId);
            if (layer && !layer.muted) {
              const chain = this.layerChains.get(layer.id);
              if (chain) {
                const durSec = note.duration * stepSeconds();
                chain.synth.triggerAttackRelease(
                  midiToNoteName(note.midi),
                  durSec,
                  time,
                  note.velocity
                );
              }
            }
          }
        });

        Tone.Draw.schedule(() => {
          updateTimeDisplay();
          timelineView.render();
        }, time);

        state.playheadStep++;
        if (state.playheadStep >= endLimit) {
          if (state.loopEnabled || state.abLoop.enabled) {
            state.playheadStep = startLimit;
          } else {
            Tone.Draw.schedule(() => this.stop(), time);
          }
        }
      }, "16n");

      Tone.Transport.start();
    }

    stop() {
      state.isPlaying = false;
      Tone.Transport.stop();
      if (this.loopEventId !== null) {
        Tone.Transport.clear(this.loopEventId);
        this.loopEventId = null;
      }
      updateTransportUI();
      timelineView.render();
    }

    async exportWav() {
      const btn = document.getElementById("btn-wav");
      btn.disabled = true;
      const stepSec = 60 / state.bpm / STEPS_PER_BEAT;
      const totalDuration = state.bars * STEPS_PER_BAR * stepSec + 1.5;

      const buffer = await Tone.Offline(({ transport }) => {
        transport.bpm.value = state.bpm;
        const offlineChains = new Map();
        state.layers.forEach((l) => {
          if (!l.muted) {
            offlineChains.set(l.id, this.buildLayerChain(l, Tone.getDestination()));
          }
        });

        state.notes.forEach((note) => {
          const chain = offlineChains.get(note.layerId);
          if (chain) {
            chain.synth.triggerAttackRelease(
              midiToNoteName(note.midi),
              note.duration * stepSec,
              note.start * stepSec,
              note.velocity
            );
          }
        });
      }, totalDuration);

      const wavBlob = audioBufferToWav(buffer.get());
      const url = URL.createObjectURL(wavBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${state.projectName.replace(/\s+/g, "_")}.wav`;
      a.click();
      URL.revokeObjectURL(url);
      btn.disabled = false;
    }
  }

  // Pure JS 16-bit PCM WAV Encoder
  function audioBufferToWav(buffer) {
    const numChannels = buffer.numberOfChannels;
    const sampleRate = buffer.sampleRate;
    const length = buffer.length * numChannels * 2 + 44;
    const arrayBuffer = new ArrayBuffer(length);
    const view = new DataView(arrayBuffer);

    const writeString = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeString(0, "RIFF");
    view.setUint32(4, length - 8, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * 2, true);
    view.setUint16(32, numChannels * 2, true);
    view.setUint16(34, 16, true);
    writeString(36, "data");
    view.setUint32(40, length - 44, true);

    let offset = 44;
    for (let i = 0; i < buffer.length; i++) {
      for (let ch = 0; ch < numChannels; ch++) {
        let sample = buffer.getChannelData(ch)[i];
        sample = Math.max(-1, Math.min(1, sample));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += 2;
      }
    }
    return new Blob([arrayBuffer], { type: "audio/wav" });
  }

  const audioEngine = new AudioEngine();

  // =========================================================================
  // 4. TIMELINE VIEW (TOUCH & MOUSE CANVAS ENGINE)
  // =========================================================================
  class TimelineView {
    constructor() {
      this.rulerCanvas = document.getElementById("ruler-canvas");
      this.keysCanvas = document.getElementById("keys-canvas");
      this.gridCanvas = document.getElementById("grid-canvas");

      this.rulerCtx = this.rulerCanvas.getContext("2d");
      this.keysCtx = this.keysCanvas.getContext("2d");
      this.gridCtx = this.gridCanvas.getContext("2d");

      this.dragState = null;
      this.selectionBox = null;

      this.bindEvents();
      this.resize();
    }

    resize() {
      const dpr = window.devicePixelRatio || 1;
      const setupCanvas = (canvas, container) => {
        const rect = container.getBoundingClientRect();
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        canvas.style.width = `${rect.width}px`;
        canvas.style.height = `${rect.height}px`;
        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };

      setupCanvas(this.rulerCanvas, document.getElementById("ruler-container"));
      setupCanvas(this.keysCanvas, document.getElementById("keys-container"));
      setupCanvas(this.gridCanvas, document.getElementById("grid-container"));
      this.render();
    }

    screenToGrid(clientX, clientY) {
      const rect = this.gridCanvas.getBoundingClientRect();
      const x = clientX - rect.left + state.viewport.scrollX;
      const y = clientY - rect.top + state.viewport.scrollY;
      const step = Math.floor(x / state.viewport.stepWidth);
      const keyIndex = Math.floor(y / state.viewport.rowHeight);
      const midi = MAX_MIDI - keyIndex;
      return { x, y, step, midi };
    }

    findNoteAt(step, midi) {
      return state.notes.find(
        (n) => n.midi === midi && step >= n.start && step < n.start + n.duration
      );
    }

    bindEvents() {
      window.addEventListener("resize", () => this.resize());

      // Ruler scrubbing (Place playhead anywhere)
      const handleRulerPointer = (e) => {
        const rect = this.rulerCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left + state.viewport.scrollX;
        const step = Math.max(
          0,
          Math.min(state.bars * STEPS_PER_BAR - 1, Math.floor(x / state.viewport.stepWidth))
        );
        state.playheadStep = step;
        updateTimeDisplay();
        this.render();
      };

      this.rulerCanvas.addEventListener("pointerdown", (e) => {
        this.rulerCanvas.setPointerCapture(e.pointerId);
        handleRulerPointer(e);
        const onMove = (ev) => handleRulerPointer(ev);
        const onUp = () => {
          this.rulerCanvas.removeEventListener("pointermove", onMove);
          this.rulerCanvas.removeEventListener("pointerup", onUp);
        };
        this.rulerCanvas.addEventListener("pointermove", onMove);
        this.rulerCanvas.addEventListener("pointerup", onUp);
      });

      // Piano Keys preview tap
      this.keysCanvas.addEventListener("pointerdown", (e) => {
        const rect = this.keysCanvas.getBoundingClientRect();
        const y = e.clientY - rect.top + state.viewport.scrollY;
        const midi = MAX_MIDI - Math.floor(y / state.viewport.rowHeight);
        if (midi >= MIN_MIDI && midi <= MAX_MIDI) {
          const layer = state.layers.find((l) => l.id === state.activeLayerId);
          if (layer) audioEngine.triggerPreview(layer, midi);
        }
      });

      // Main Grid Pointer Interactions (Unified Touch + Mouse)
      this.gridCanvas.addEventListener("pointerdown", (e) => {
        this.gridCanvas.setPointerCapture(e.pointerId);
        const pos = this.screenToGrid(e.clientX, e.clientY);
        const tool = state.activeTool;

        if (tool === "pan") {
          this.dragState = {
            type: "pan",
            startX: e.clientX,
            startY: e.clientY,
            origScrollX: state.viewport.scrollX,
            origScrollY: state.viewport.scrollY,
          };
          return;
        }

        const hitNote = this.findNoteAt(pos.step, pos.midi);

        if (tool === "erase") {
          if (hitNote) {
            state.notes = state.notes.filter((n) => n.id !== hitNote.id);
            state.selectedNoteIds.delete(hitNote.id);
            syncInspectorAndSheet();
          }
          this.dragState = { type: "erase" };
          this.render();
          return;
        }

        if (tool === "select") {
          if (hitNote) {
            if (!e.shiftKey && !state.selectedNoteIds.has(hitNote.id)) {
              state.selectedNoteIds.clear();
            }
            state.selectedNoteIds.add(hitNote.id);
            syncInspectorAndSheet();
            this.render();
          } else {
            state.selectedNoteIds.clear();
            this.selectionBox = { x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y };
            this.dragState = { type: "marquee" };
            syncInspectorAndSheet();
            this.render();
          }
          return;
        }

        if (tool === "move") {
          if (hitNote) {
            if (!state.selectedNoteIds.has(hitNote.id)) {
              state.selectedNoteIds.clear();
              state.selectedNoteIds.add(hitNote.id);
            }
            const noteEndPx = (hitNote.start + hitNote.duration) * state.viewport.stepWidth;
            const isResizeEdge = Math.abs(pos.x - noteEndPx) < 10;

            this.dragState = {
              type: isResizeEdge ? "resize" : "move",
              targetNote: hitNote,
              startStep: pos.step,
              startMidi: pos.midi,
              origPositions: state.notes
                .filter((n) => state.selectedNoteIds.has(n.id))
                .map((n) => ({ id: n.id, start: n.start, midi: n.midi, duration: n.duration })),
            };
            syncInspectorAndSheet();
            this.render();
          }
          return;
        }

        if (tool === "draw") {
          if (hitNote) {
            state.selectedNoteIds.clear();
            state.selectedNoteIds.add(hitNote.id);
            syncInspectorAndSheet();
            this.render();
            return;
          }
          if (
            pos.midi >= MIN_MIDI &&
            pos.midi <= MAX_MIDI &&
            pos.step >= 0 &&
            pos.step < state.bars * STEPS_PER_BAR
          ) {
            const newNote = {
              id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              midi: pos.midi,
              start: pos.step,
              duration: 2,
              velocity: 0.85,
              layerId: state.activeLayerId,
            };
            state.notes.push(newNote);
            state.selectedNoteIds.clear();
            state.selectedNoteIds.add(newNote.id);

            const layer = state.layers.find((l) => l.id === state.activeLayerId);
            if (layer) audioEngine.triggerPreview(layer, pos.midi);

            this.dragState = {
              type: "draw-stretch",
              note: newNote,
              originStep: pos.step,
            };
            syncInspectorAndSheet();
            this.render();
          }
        }
      });

      this.gridCanvas.addEventListener("pointermove", (e) => {
        const pos = this.screenToGrid(e.clientX, e.clientY);
        state.viewport.hoverStep = pos.step;
        state.viewport.hoverMidi = pos.midi;

        if (!this.dragState) {
          this.render();
          return;
        }

        if (this.dragState.type === "pan") {
          const dx = e.clientX - this.dragState.startX;
          const dy = e.clientY - this.dragState.startY;
          this.setScroll(this.dragState.origScrollX - dx, this.dragState.origScrollY - dy);
          return;
        }

        if (this.dragState.type === "erase") {
          const hit = this.findNoteAt(pos.step, pos.midi);
          if (hit) {
            state.notes = state.notes.filter((n) => n.id !== hit.id);
            state.selectedNoteIds.delete(hit.id);
            syncInspectorAndSheet();
          }
        }

        if (this.dragState.type === "draw-stretch") {
          const newDur = Math.max(1, pos.step - this.dragState.originStep + 1);
          this.dragState.note.duration = newDur;
          syncInspectorAndSheet();
        }

        if (this.dragState.type === "marquee" && this.selectionBox) {
          this.selectionBox.x2 = pos.x;
          this.selectionBox.y2 = pos.y;

          const minX = Math.min(this.selectionBox.x1, this.selectionBox.x2);
          const maxX = Math.max(this.selectionBox.x1, this.selectionBox.x2);
          const minY = Math.min(this.selectionBox.y1, this.selectionBox.y2);
          const maxY = Math.max(this.selectionBox.y1, this.selectionBox.y2);

          state.selectedNoteIds.clear();
          state.notes.forEach((n) => {
            const nx1 = n.start * state.viewport.stepWidth;
            const nx2 = (n.start + n.duration) * state.viewport.stepWidth;
            const ny1 = (MAX_MIDI - n.midi) * state.viewport.rowHeight;
            const ny2 = ny1 + state.viewport.rowHeight;
            if (nx1 < maxX && nx2 > minX && ny1 < maxY && ny2 > minY) {
              state.selectedNoteIds.add(n.id);
            }
          });
          syncInspectorAndSheet();
        }

        if (this.dragState.type === "move") {
          const dStep = pos.step - this.dragState.startStep;
          const dMidi = pos.midi - this.dragState.startMidi;
          this.dragState.origPositions.forEach((orig) => {
            const note = state.notes.find((n) => n.id === orig.id);
            if (note) {
              note.start = Math.max(
                0,
                Math.min(state.bars * STEPS_PER_BAR - note.duration, orig.start + dStep)
              );
              note.midi = Math.max(MIN_MIDI, Math.min(MAX_MIDI, orig.midi + dMidi));
            }
          });
          syncInspectorAndSheet();
        }

        if (this.dragState.type === "resize") {
          const dStep = pos.step - this.dragState.startStep;
          this.dragState.origPositions.forEach((orig) => {
            const note = state.notes.find((n) => n.id === orig.id);
            if (note) {
              note.duration = Math.max(1, orig.duration + dStep);
            }
          });
          syncInspectorAndSheet();
        }

        this.render();
      });

      const endPointer = () => {
        this.dragState = null;
        this.selectionBox = null;
        this.render();
      };
      this.gridCanvas.addEventListener("pointerup", endPointer);
      this.gridCanvas.addEventListener("pointercancel", endPointer);

      // Mouse wheel / trackpad scroll
      this.gridCanvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          this.setScroll(state.viewport.scrollX + e.deltaX, state.viewport.scrollY + e.deltaY);
        },
        { passive: false }
      );
    }

    setScroll(sx, sy) {
      const rect = this.gridCanvas.getBoundingClientRect();
      const totalW = state.bars * STEPS_PER_BAR * state.viewport.stepWidth;
      const totalH = TOTAL_KEYS * state.viewport.rowHeight;
      state.viewport.scrollX = Math.max(0, Math.min(Math.max(0, totalW - rect.width + 60), sx));
      state.viewport.scrollY = Math.max(0, Math.min(Math.max(0, totalH - rect.height + 60), sy));
      this.render();
    }

    render() {
      this.renderRuler();
      this.renderKeys();
      this.renderGrid();
    }

    renderRuler() {
      const ctx = this.rulerCtx;
      const { width, height } = this.rulerCanvas.getBoundingClientRect();
      const { scrollX, stepWidth } = state.viewport;
      ctx.clearRect(0, 0, width, height);

      // 1. Render Sections Banner (Top 18px)
      state.sections.forEach((sec) => {
        const x1 = (sec.startBar - 1) * STEPS_PER_BAR * stepWidth - scrollX;
        const x2 = sec.endBar * STEPS_PER_BAR * stepWidth - scrollX;
        ctx.fillStyle = sec.color + "33";
        ctx.fillRect(x1, 0, x2 - x1, 18);
        ctx.strokeStyle = sec.color;
        ctx.strokeRect(x1, 0, x2 - x1, 18);
        ctx.fillStyle = "#f1f5f9";
        ctx.font = "bold 10px sans-serif";
        ctx.fillText(sec.name, x1 + 6, 13);
      });

      // 2. Render A-B Isolation Zone
      if (state.abLoop.enabled) {
        const ax = (state.abLoop.startBar - 1) * STEPS_PER_BAR * stepWidth - scrollX;
        const bx = state.abLoop.endBar * STEPS_PER_BAR * stepWidth - scrollX;
        ctx.fillStyle = "rgba(245, 158, 11, 0.25)";
        ctx.fillRect(ax, 18, bx - ax, height - 18);
        ctx.fillStyle = "#f59e0b";
        ctx.font = "bold 10px sans-serif";
        ctx.fillText("A", ax + 3, 30);
        ctx.fillText("B", bx - 10, 30);
      }

      // 3. Render Bar & Beat Ticks
      const totalSteps = state.bars * STEPS_PER_BAR;
      for (let s = 0; s <= totalSteps; s += STEPS_PER_BEAT) {
        const x = s * stepWidth - scrollX;
        if (x < -40 || x > width + 40) continue;
        const isBar = s % STEPS_PER_BAR === 0;
        ctx.strokeStyle = isBar ? "#64748b" : "#334155";
        ctx.beginPath();
        ctx.moveTo(x, isBar ? 18 : 30);
        ctx.lineTo(x, height);
        ctx.stroke();

        if (isBar && s < totalSteps) {
          const barNum = Math.floor(s / STEPS_PER_BAR) + 1;
          ctx.fillStyle = "#cbd5e1";
          ctx.font = "11px monospace";
          ctx.fillText(`Bar ${barNum}`, x + 4, 34);
        }
      }

      // 4. Playhead Triangle
      const px = state.playheadStep * stepWidth - scrollX;
      ctx.fillStyle = "#ef4444";
      ctx.beginPath();
      ctx.moveTo(px - 6, 18);
      ctx.lineTo(px + 6, 18);
      ctx.lineTo(px, 30);
      ctx.closePath();
      ctx.fill();
    }

    renderKeys() {
      const ctx = this.keysCtx;
      const { width, height } = this.keysCanvas.getBoundingClientRect();
      const { scrollY, rowHeight, hoverMidi } = state.viewport;
      ctx.clearRect(0, 0, width, height);

      for (let midi = MAX_MIDI; midi >= MIN_MIDI; midi--) {
        const idx = MAX_MIDI - midi;
        const y = idx * rowHeight - scrollY;
        if (y + rowHeight < 0 || y > height) continue;

        const black = isBlackKey(midi);
        const isHover = midi === hoverMidi;

        ctx.fillStyle = isHover ? "#4f46e5" : black ? "#1e293b" : "#e2e8f0";
        ctx.fillRect(0, y, width, rowHeight - 1);

        ctx.fillStyle = isHover ? "#ffffff" : black ? "#94a3b8" : "#0f172a";
        ctx.font = midi % 12 === 0 ? "bold 11px monospace" : "10px monospace";
        ctx.fillText(midiToNoteName(midi), 8, y + rowHeight * 0.68);
      }
    }

    renderGrid() {
      const ctx = this.gridCtx;
      const { width, height } = this.gridCanvas.getBoundingClientRect();
      const { scrollX, scrollY, stepWidth, rowHeight, hoverStep, hoverMidi } = state.viewport;
      ctx.clearRect(0, 0, width, height);

      const totalSteps = state.bars * STEPS_PER_BAR;
      const totalWidth = totalSteps * stepWidth;

      // 1. Horizontal Pitch Rows + Row Highlighting
      for (let midi = MAX_MIDI; midi >= MIN_MIDI; midi--) {
        const idx = MAX_MIDI - midi;
        const y = idx * rowHeight - scrollY;
        if (y + rowHeight < 0 || y > height) continue;

        const black = isBlackKey(midi);
        ctx.fillStyle = black ? "#131620" : "#181c28";
        ctx.fillRect(0, y, width, rowHeight);

        // Row Highlight on hover/touch
        if (midi === hoverMidi) {
          ctx.fillStyle = "rgba(99, 102, 241, 0.16)";
          ctx.fillRect(0, y, width, rowHeight);
        }

        ctx.strokeStyle = midi % 12 === 0 ? "#334155" : "#1e2433";
        ctx.beginPath();
        ctx.moveTo(0, y + rowHeight);
        ctx.lineTo(width, y + rowHeight);
        ctx.stroke();
      }

      // 2. Vertical Step/Beat/Bar Lines + Column Highlighting
      for (let s = 0; s <= totalSteps; s++) {
        const x = s * stepWidth - scrollX;
        if (x < -stepWidth || x > width + stepWidth) continue;

        if (s === hoverStep) {
          ctx.fillStyle = "rgba(99, 102, 241, 0.14)";
          ctx.fillRect(x, 0, stepWidth, height);
        }

        const isBar = s % STEPS_PER_BAR === 0;
        const isBeat = s % STEPS_PER_BEAT === 0;
        ctx.strokeStyle = isBar ? "#475569" : isBeat ? "#2b3347" : "#1d2230";
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }

      // 3. A-B Isolation Dimming Outside Zone
      if (state.abLoop.enabled) {
        const ax = (state.abLoop.startBar - 1) * STEPS_PER_BAR * stepWidth - scrollX;
        const bx = state.abLoop.endBar * STEPS_PER_BAR * stepWidth - scrollX;
        ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
        if (ax > 0) ctx.fillRect(0, 0, ax, height);
        if (bx < width) ctx.fillRect(bx, 0, width - bx, height);
      }

      // 4. Render Notes
      state.notes.forEach((note) => {
        const layer = state.layers.find((l) => l.id === note.layerId);
        const color = layer ? layer.color : "#6366f1";
        const isSelected = state.selectedNoteIds.has(note.id);
        const isActiveLayer = note.layerId === state.activeLayerId;

        const x = note.start * stepWidth - scrollX + 1;
        const y = (MAX_MIDI - note.midi) * rowHeight - scrollY + 2;
        const w = note.duration * stepWidth - 2;
        const h = rowHeight - 4;

        if (x + w < 0 || x > width || y + h < 0 || y > height) return;

        ctx.globalAlpha = isActiveLayer ? 1 : 0.45;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(x, y, Math.max(6, w), h, 4);
        ctx.fill();

        if (isSelected) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.lineWidth = 1;
        }

        if (w > 26) {
          ctx.fillStyle = "#ffffff";
          ctx.font = "bold 10px sans-serif";
          ctx.fillText(midiToNoteName(note.midi), x + 5, y + h - 5);
        }
        ctx.globalAlpha = 1;
      });

      // 5. Marquee Selection Rectangle
      if (this.selectionBox) {
        const x = Math.min(this.selectionBox.x1, this.selectionBox.x2) - scrollX;
        const y = Math.min(this.selectionBox.y1, this.selectionBox.y2) - scrollY;
        const w = Math.abs(this.selectionBox.x2 - this.selectionBox.x1);
        const h = Math.abs(this.selectionBox.y2 - this.selectionBox.y1);
        ctx.fillStyle = "rgba(99, 102, 241, 0.2)";
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = "#818cf8";
        ctx.strokeRect(x, y, w, h);
      }

      // 6. Playhead Line
      const px = state.playheadStep * stepWidth - scrollX;
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
  }

  // =========================================================================
  // 5. MUSIC SHEET VIEW (GRAND STAFF: G CLEF + F CLEF, 2 BARS PER ROW)
  // =========================================================================
  class MusicSheetView {
    constructor() {
      this.container = document.getElementById("sheet-canvas-container");
      this.layerFilter = document.getElementById("sheet-layer-filter");
      this.layerFilter.addEventListener("change", () => this.render());
    }

    // Map MIDI pitch to diatonic staff steps relative to C4 (Middle C = 0)
    midiToDiatonicStep(midi) {
      const octave = Math.floor(midi / 12) - 5; // C4 -> octave 0
      const pitchClass = midi % 12;
      const scaleMap = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
      const isSharp = [1, 3, 6, 8, 10].includes(pitchClass);
      return { step: octave * 7 + scaleMap[pitchClass], isSharp };
    }

    render() {
      document.getElementById("sheet-project-title").textContent = state.projectName;
      const filterVal = this.layerFilter.value;
      const filteredNotes =
        filterVal === "all"
          ? state.notes
          : state.notes.filter((n) => n.layerId === filterVal);

      this.container.innerHTML = "";
      const rowsCount = Math.ceil(state.bars / 2);

      for (let r = 0; r < rowsCount; r++) {
        const bar1 = r * 2 + 1;
        const bar2 = r * 2 + 2;
        const card = document.createElement("div");
        card.className = "sheet-row-card";
        card.innerHTML = this.buildGrandStaffSVG(bar1, bar2, filteredNotes);
        this.container.appendChild(card);
      }
    }

    buildGrandStaffSVG(bar1, bar2, notes) {
      const W = 880;
      const H = 220;
      const lineSpacing = 10;
      const trebleTopY = 45; // Top line F5
      const bassTopY = 135; // Top line A3
      const staffStartX = 75;
      const barWidth = (W - staffStartX - 20) / 2;

      let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="auto">`;

      // Grand Staff Left Brace & Barlines
      svg += `<line x1="${staffStartX}" y1="${trebleTopY}" x2="${staffStartX}" y2="${
        bassTopY + 4 * lineSpacing
      }" stroke="#0f172a" stroke-width="2"/>`;

      // Draw 5 lines for Treble (G Clef) and 5 lines for Bass (F Clef)
      for (let i = 0; i < 5; i++) {
        const ty = trebleTopY + i * lineSpacing;
        const by = bassTopY + i * lineSpacing;
        svg += `<line x1="${staffStartX}" y1="${ty}" x2="${W - 20}" y2="${ty}" stroke="#334155" stroke-width="1"/>`;
        svg += `<line x1="${staffStartX}" y1="${by}" x2="${W - 20}" y2="${by}" stroke="#334155" stroke-width="1"/>`;
      }

      // Clef Symbols & Bar Numbers
      svg += `<text x="32" y="${trebleTopY + 34}" font-size="44" fill="#0f172a">𝄞</text>`;
      svg += `<text x="34" y="${bassTopY + 30}" font-size="38" fill="#0f172a">𝄢</text>`;
      svg += `<text x="${staffStartX + 8}" y="26" font-size="12" font-weight="bold" fill="#475569">Bar ${bar1}</text>`;

      // Middle bar divider (between Bar 1 and Bar 2 of row)
      const midX = staffStartX + barWidth;
      svg += `<line x1="${midX}" y1="${trebleTopY}" x2="${midX}" y2="${
        bassTopY + 4 * lineSpacing
      }" stroke="#64748b" stroke-width="1.5"/>`;

      if (bar2 <= state.bars) {
        svg += `<text x="${midX + 8}" y="26" font-size="12" font-weight="bold" fill="#475569">Bar ${bar2}</text>`;
      }
      // End barline
      svg += `<line x1="${W - 20}" y1="${trebleTopY}" x2="${W - 20}" y2="${
        bassTopY + 4 * lineSpacing
      }" stroke="#0f172a" stroke-width="2"/>`;

      // Plot Notes belonging to bar1 and bar2
      const rowStartStep = (bar1 - 1) * STEPS_PER_BAR;
      const rowEndStep = Math.min(state.bars, bar2) * STEPS_PER_BAR;

      notes.forEach((note) => {
        if (note.start < rowStartStep || note.start >= rowEndStep) return;

        const relStep = note.start - rowStartStep;
        const cx = staffStartX + 28 + (relStep / (STEPS_PER_BAR * 2)) * (barWidth * 2 - 40);
        const { step, isSharp } = this.midiToDiatonicStep(note.midi);

        // Split at Middle C (MIDI 60 -> step 0): >=60 on G clef, <60 on F clef
        const isTreble = note.midi >= 60;
        let cy;
        if (isTreble) {
          // Bottom line E4 is step 2 -> y = trebleTopY + 40
          cy = trebleTopY + 40 - (step - 2) * (lineSpacing / 2);
        } else {
          // Top line A3 is step -2 -> y = bassTopY
          cy = bassTopY + (-2 - step) * (lineSpacing / 2);
        }

        const layer = state.layers.find((l) => l.id === note.layerId);
        const noteColor = layer ? layer.color : "#0f172a";
        const isWholeOrHalf = note.duration >= 8;
        const hasStem = note.duration < 16;

        // Middle C ledger line
        if (note.midi === 60 || note.midi === 61) {
          svg += `<line x1="${cx - 11}" y1="${cy}" x2="${cx + 11}" y2="${cy}" stroke="#0f172a" stroke-width="1.2"/>`;
        }

        if (isSharp) {
          svg += `<text x="${cx - 15}" y="${cy + 4}" font-size="13" fill="${noteColor}">♯</text>`;
        }

        // Notehead
        svg += `<ellipse cx="${cx}" cy="${cy}" rx="6" ry="4.3" transform="rotate(-18 ${cx} ${cy})"
                  fill="${isWholeOrHalf ? "#ffffff" : noteColor}" stroke="${noteColor}" stroke-width="1.8"/>`;

        // Stem
        if (hasStem) {
          const stemUp = isTreble ? note.midi < 71 : note.midi < 50;
          const sx = stemUp ? cx + 5.5 : cx - 5.5;
          const sy2 = stemUp ? cy - 28 : cy + 28;
          svg += `<line x1="${sx}" y1="${cy}" x2="${sx}" y2="${sy2}" stroke="${noteColor}" stroke-width="1.5"/>`;
        }
      });

      svg += `</svg>`;
      return svg;
    }
  }

  // =========================================================================
  // 6. EXTENSIBLE VIEW REGISTRY (FUTURE VIEWS PLUG IN HERE)
  // =========================================================================
  const timelineView = new TimelineView();
  const sheetView = new MusicSheetView();

  const ViewRegistry = {
    timeline: {
      elementId: "view-timeline",
      onActivate: () => timelineView.resize(),
      onDataChange: () => timelineView.render(),
    },
    sheet: {
      elementId: "view-sheet",
      onActivate: () => sheetView.render(),
      onDataChange: () => {
        if (state.activeView === "sheet") sheetView.render();
      },
    },
  };

  function switchView(viewName) {
    if (!ViewRegistry[viewName]) return;
    state.activeView = viewName;

    document.querySelectorAll(".view-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    document.querySelectorAll(".view-container").forEach((sec) => {
      sec.classList.remove("active");
    });

    const target = ViewRegistry[viewName];
    document.getElementById(target.elementId).classList.add("active");
    target.onActivate();
  }

  // =========================================================================
  // 7. INSPECTOR, LAYERS, SECTIONS & EFFECTS UI SYNC
  // =========================================================================
  function syncInspectorAndSheet() {
    renderNoteInspector();
    renderLayersList();
    renderSectionsList();
    ViewRegistry[state.activeView].onDataChange();
  }

  function renderNoteInspector() {
    const emptyEl = document.getElementById("note-inspector-empty");
    const formEl = document.getElementById("note-inspector-form");

    if (state.selectedNoteIds.size === 0) {
      emptyEl.classList.remove("hidden");
      formEl.classList.add("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    formEl.classList.remove("hidden");

    const firstId = Array.from(state.selectedNoteIds)[0];
    const note = state.notes.find((n) => n.id === firstId);
    if (!note) return;

    document.getElementById("prop-note-pitch").value = note.midi;
    document.getElementById("prop-note-start").value = note.start;
    document.getElementById("prop-note-duration").value = note.duration;
    document.getElementById("prop-note-velocity").value = note.velocity;
    document.getElementById("prop-note-layer").value = note.layerId;
  }

  function renderLayersList() {
    const list = document.getElementById("layers-list");
    const propLayerSelect = document.getElementById("prop-note-layer");
    const fxLayerSelect = document.getElementById("fx-layer-select");
    const sheetFilter = document.getElementById("sheet-layer-filter");

    const prevSheetFilter = sheetFilter.value;
    list.innerHTML = "";
    propLayerSelect.innerHTML = "";
    fxLayerSelect.innerHTML = "";
    sheetFilter.innerHTML = `<option value="all">All Layers</option>`;

    state.layers.forEach((layer) => {
      // Populate selects
      [propLayerSelect, fxLayerSelect, sheetFilter].forEach((sel) => {
        const opt = document.createElement("option");
        opt.value = layer.id;
        opt.textContent = layer.name;
        sel.appendChild(opt);
      });

      const item = document.createElement("div");
      item.className = `list-item ${layer.id === state.activeLayerId ? "active" : ""}`;
      item.innerHTML = `
        <div>
          <span class="color-dot" style="background:${layer.color}"></span>
          <strong>${layer.name}</strong>
          <div class="muted-text" style="font-size:11px">FX: ${layer.effectPreset}</div>
        </div>
        <div style="display:flex;gap:4px">
          <button class="btn btn-sm mute-btn">${layer.muted ? "🔇" : "🔊"}</button>
          <button class="btn btn-sm fx-btn">FX</button>
        </div>
      `;

      item.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        state.activeLayerId = layer.id;
        renderLayersList();
        timelineView.render();
      });

      item.querySelector(".mute-btn").addEventListener("click", () => {
        layer.muted = !layer.muted;
        renderLayersList();
      });

      item.querySelector(".fx-btn").addEventListener("click", () => {
        state.activeLayerId = layer.id;
        openEffectsModal(layer.id);
      });

      list.appendChild(item);
    });

    sheetFilter.value = prevSheetFilter || "all";
  }

  function renderSectionsList() {
    const list = document.getElementById("sections-list");
    list.innerHTML = "";

    state.sections.forEach((sec) => {
      const item = document.createElement("div");
      item.className = "list-item";
      item.innerHTML = `
        <div>
          <span class="color-dot" style="background:${sec.color}"></span>
          <strong>${sec.name}</strong>
          <span class="muted-text"> (Bars ${sec.startBar}–${sec.endBar})</span>
        </div>
        <button class="btn btn-sm del-sec">✕</button>
      `;

      item.addEventListener("click", (e) => {
        if (e.target.classList.contains("del-sec")) {
          state.sections = state.sections.filter((s) => s.id !== sec.id);
          renderSectionsList();
          timelineView.render();
          return;
        }
        // Jump playhead to section start
        state.playheadStep = (sec.startBar - 1) * STEPS_PER_BAR;
        updateTimeDisplay();
        timelineView.render();
      });

      list.appendChild(item);
    });
  }

  function openEffectsModal(layerId = state.activeLayerId) {
    const modal = document.getElementById("modal-effects");
    const layerSelect = document.getElementById("fx-layer-select");
    const presetSelect = document.getElementById("fx-preset-select");

    layerSelect.value = layerId;
    const layer = state.layers.find((l) => l.id === layerId);
    presetSelect.value = layer.effectPreset;

    renderEffectControls(layer);
    modal.classList.remove("hidden");
  }

  function renderEffectControls(layer) {
    const container = document.getElementById("fx-controls-container");
    const p = layer.fxParams;

    const sliderControl = (label, key, min, max, step) => `
      <div class="fx-control-row">
        <div class="fx-control-header">
          <span>${label}</span>
        </div>
        <div class="fx-control-inputs">
          <input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${p[key]}" />
          <input type="number" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${p[key]}" />
        </div>
      </div>
    `;

    let html = `
      <label class="checkbox-row">
        <input type="checkbox" id="fx-chk-enabled" ${p.enabled ? "checked" : ""} />
        <span>Enable Effect Processing</span>
      </label>
    `;

    if (layer.effectPreset === "none") {
      html += sliderControl("Hammer Brightness", "brightness", 0.1, 1.0, 0.05);
    } else if (layer.effectPreset === "reverb") {
      html += sliderControl("Reverb Decay (s)", "reverbDecay", 0.5, 8.0, 0.1);
      html += sliderControl("Reverb Wet Mix", "reverbWet", 0.0, 1.0, 0.05);
    } else if (layer.effectPreset === "delay") {
      html += sliderControl("Delay Time (s)", "delayTime", 0.05, 1.0, 0.05);
      html += sliderControl("Feedback", "delayFeedback", 0.0, 0.85, 0.05);
      html += sliderControl("Delay Wet Mix", "delayWet", 0.0, 1.0, 0.05);
    } else if (layer.effectPreset === "acoustic") {
      html += sliderControl("Body Resonance", "acousticResonance", 0.1, 1.0, 0.05);
    } else if (layer.effectPreset === "saxophone") {
      html += sliderControl("Reed Expression / Vibrato", "saxVibrato", 0.0, 1.0, 0.05);
    }

    container.innerHTML = html;

    // Bind checkbox + synced slider & number inputs
    container.querySelector("#fx-chk-enabled").addEventListener("change", (e) => {
      layer.fxParams.enabled = e.target.checked;
      audioEngine.rebuildAllChains();
    });

    container.querySelectorAll("input[data-key]").forEach((inp) => {
      inp.addEventListener("input", (e) => {
        const key = e.target.dataset.key;
        const val = parseFloat(e.target.value);
        if (!isNaN(val)) {
          layer.fxParams[key] = val;
          container.querySelectorAll(`input[data-key="${key}"]`).forEach((sibling) => {
            if (sibling !== e.target) sibling.value = val;
          });
          audioEngine.rebuildAllChains();
        }
      });
    });
  }

  // =========================================================================
  // 8. UI EVENT WIRING & KEYBOARD SHORTCUTS
  // =========================================================================
  function updateTimeDisplay() {
    const bar = Math.floor(state.playheadStep / STEPS_PER_BAR) + 1;
    const beat = Math.floor((state.playheadStep % STEPS_PER_BAR) / STEPS_PER_BEAT) + 1;
    const sixteenth = (state.playheadStep % STEPS_PER_BEAT) + 1;
    document.getElementById("current-time-display").textContent = `${bar}:${beat}:${sixteenth}`;
  }

  function updateTransportUI() {
    const playBtn = document.getElementById("btn-play");
    const label = playBtn.querySelector(".btn-label");
    const icon = document.getElementById("icon-play");
    if (state.isPlaying) {
      label.textContent = "Stop";
      icon.innerHTML = `<rect x="6" y="6" width="12" height="12"/>`;
    } else {
      label.textContent = "Play";
      icon.innerHTML = `<path d="M8 5v14l11-7z"/>`;
    }
  }

  function setTool(tool) {
    state.activeTool = tool;
    document.querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tool === tool);
    });
  }

  function copySelectedNotes() {
    if (state.selectedNoteIds.size === 0) return;
    const selected = state.notes.filter((n) => state.selectedNoteIds.has(n.id));
    const minStart = Math.min(...selected.map((n) => n.start));
    state.clipboard = selected.map((n) => ({
      midi: n.midi,
      offset: n.start - minStart,
      duration: n.duration,
      velocity: n.velocity,
      layerId: n.layerId,
    }));
  }

  function pasteClipboardNotes() {
    if (state.clipboard.length === 0) return;
    state.selectedNoteIds.clear();
    state.clipboard.forEach((item) => {
      const id = `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      state.notes.push({
        id,
        midi: item.midi,
        start: state.playheadStep + item.offset,
        duration: item.duration,
        velocity: item.velocity,
        layerId: item.layerId,
      });
      state.selectedNoteIds.add(id);
    });
    syncInspectorAndSheet();
  }

  function initUI() {
    // Populate pitch dropdown in inspector
    const pitchSelect = document.getElementById("prop-note-pitch");
    for (let m = MAX_MIDI; m >= MIN_MIDI; m--) {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = midiToNoteName(m);
      pitchSelect.appendChild(opt);
    }

    // Top Toolbar
    document.getElementById("btn-play").addEventListener("click", () => audioEngine.togglePlay());
    document.getElementById("btn-loop").addEventListener("click", (e) => {
      state.loopEnabled = !state.loopEnabled;
      e.currentTarget.classList.toggle("active", state.loopEnabled);
    });
    document.getElementById("btn-ab-loop").addEventListener("click", (e) => {
      state.abLoop.enabled = !state.abLoop.enabled;
      document.getElementById("chk-ab-enabled").checked = state.abLoop.enabled;
      e.currentTarget.classList.toggle("active", state.abLoop.enabled);
      timelineView.render();
    });

    document.getElementById("input-bpm").addEventListener("change", (e) => {
      state.bpm = Math.max(40, Math.min(240, parseInt(e.target.value, 10) || 120));
      Tone.Transport.bpm.value = state.bpm;
    });

    document.getElementById("input-bars").addEventListener("change", (e) => {
      state.bars = Math.max(2, Math.min(64, parseInt(e.target.value, 10) || 8));
      syncInspectorAndSheet();
    });

    document.getElementById("btn-effects").addEventListener("click", () => openEffectsModal());
    document.getElementById("btn-wav").addEventListener("click", () => audioEngine.exportWav());

    document.getElementById("btn-clear").addEventListener("click", () => {
      if (confirm("Clear all notes from the project?")) {
        audioEngine.stop();
        state.notes = [];
        state.selectedNoteIds.clear();
        syncInspectorAndSheet();
      }
    });

    // View Tabs
    document.querySelectorAll(".view-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    // Floating Timeline Tools
    document.querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => setTool(btn.dataset.tool));
    });

    document.getElementById("btn-zoom-in").addEventListener("click", () => {
      state.viewport.stepWidth = Math.min(64, state.viewport.stepWidth + 6);
      timelineView.render();
    });
    document.getElementById("btn-zoom-out").addEventListener("click", () => {
      state.viewport.stepWidth = Math.max(12, state.viewport.stepWidth - 6);
      timelineView.render();
    });
    document.getElementById("btn-copy").addEventListener("click", copySelectedNotes);
    document.getElementById("btn-paste").addEventListener("click", pasteClipboardNotes);

    // Inspector Collapse Toggle
    const inspector = document.getElementById("inspector-sidebar");
    document.getElementById("btn-toggle-inspector").addEventListener("click", () => {
      inspector.classList.toggle("collapsed");
      setTimeout(() => timelineView.resize(), 260);
    });
    document.getElementById("btn-close-inspector").addEventListener("click", () => {
      inspector.classList.add("collapsed");
      setTimeout(() => timelineView.resize(), 260);
    });

    // Inspector Note Property Edits
    const updateSelectedNotes = (fn) => {
      state.notes.forEach((n) => {
        if (state.selectedNoteIds.has(n.id)) fn(n);
      });
      syncInspectorAndSheet();
    };

    pitchSelect.addEventListener("change", (e) =>
      updateSelectedNotes((n) => (n.midi = parseInt(e.target.value, 10)))
    );
    document.getElementById("prop-note-start").addEventListener("change", (e) =>
      updateSelectedNotes((n) => (n.start = Math.max(0, parseInt(e.target.value, 10) || 0)))
    );
    document.getElementById("prop-note-duration").addEventListener("change", (e) =>
      updateSelectedNotes((n) => (n.duration = Math.max(1, parseInt(e.target.value, 10) || 1)))
    );
    document.getElementById("prop-note-velocity").addEventListener("input", (e) =>
      updateSelectedNotes((n) => (n.velocity = parseFloat(e.target.value)))
    );
    document.getElementById("prop-note-layer").addEventListener("change", (e) =>
      updateSelectedNotes((n) => (n.layerId = e.target.value))
    );
    document.getElementById("btn-delete-selected").addEventListener("click", () => {
      state.notes = state.notes.filter((n) => !state.selectedNoteIds.has(n.id));
      state.selectedNoteIds.clear();
      syncInspectorAndSheet();
    });

    // A-B Loop Inputs
    document.getElementById("ab-start-bar").addEventListener("change", (e) => {
      state.abLoop.startBar = Math.max(1, parseInt(e.target.value, 10) || 1);
      timelineView.render();
    });
    document.getElementById("ab-end-bar").addEventListener("change", (e) => {
      state.abLoop.endBar = Math.max(state.abLoop.startBar + 1, parseInt(e.target.value, 10) || 2);
      timelineView.render();
    });
    document.getElementById("chk-ab-enabled").addEventListener("change", (e) => {
      state.abLoop.enabled = e.target.checked;
      document.getElementById("btn-ab-loop").classList.toggle("active", state.abLoop.enabled);
      timelineView.render();
    });

    // Add Layer & Add Section
    document.getElementById("btn-add-layer").addEventListener("click", () => {
      const idx = state.layers.length;
      const newLayer = {
        id: `layer-${Date.now()}`,
        name: `Layer ${idx + 1}`,
        color: LAYER_COLORS[idx % LAYER_COLORS.length],
        muted: false,
        effectPreset: "none",
        fxParams: {
          brightness: 0.7,
          reverbDecay: 2.2,
          reverbWet: 0.4,
          delayTime: 0.25,
          delayFeedback: 0.35,
          delayWet: 0.35,
          acousticResonance: 0.6,
          saxVibrato: 0.4,
          enabled: true,
        },
      };
      state.layers.push(newLayer);
      state.activeLayerId = newLayer.id;
      syncInspectorAndSheet();
    });

    document.getElementById("btn-add-section").addEventListener("click", () => {
      const name = prompt("Section name (e.g., Verse, Chorus):", "Bridge");
      if (!name) return;
      const startBar = parseInt(prompt("Start Bar:", "1"), 10) || 1;
      const endBar = parseInt(prompt("End Bar:", String(Math.min(state.bars, startBar + 3))), 10) || startBar;
      state.sections.push({
        id: `sec-${Date.now()}`,
        name,
        startBar,
        endBar,
        color: LAYER_COLORS[state.sections.length % LAYER_COLORS.length],
      });
      syncInspectorAndSheet();
    });

    // Effects Modal Controls
    document.getElementById("fx-layer-select").addEventListener("change", (e) => {
      openEffectsModal(e.target.value);
    });
    document.getElementById("fx-preset-select").addEventListener("change", (e) => {
      const layer = state.layers.find(
        (l) => l.id === document.getElementById("fx-layer-select").value
      );
      if (layer) {
        layer.effectPreset = e.target.value;
        renderEffectControls(layer);
        renderLayersList();
        audioEngine.rebuildAllChains();
      }
    });
    document.getElementById("btn-preview-tone").addEventListener("click", () => {
      const layer = state.layers.find(
        (l) => l.id === document.getElementById("fx-layer-select").value
      );
      if (layer) audioEngine.triggerPreview(layer, 60);
    });

    // JSON Import/Export Modal
    document.getElementById("btn-json").addEventListener("click", () => {
      const exportData = {
        projectName: state.projectName,
        bpm: state.bpm,
        bars: state.bars,
        layers: state.layers,
        sections: state.sections,
        notes: state.notes,
      };
      document.getElementById("json-textarea").value = JSON.stringify(exportData, null, 2);
      document.getElementById("modal-json").classList.remove("hidden");
    });

    document.getElementById("btn-download-json").addEventListener("click", () => {
      const blob = new Blob([document.getElementById("json-textarea").value], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${state.projectName.replace(/\s+/g, "_")}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById("file-upload-json").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        document.getElementById("json-textarea").value = ev.target.result;
      };
      reader.readAsText(file);
    });

    document.getElementById("btn-apply-json").addEventListener("click", () => {
      try {
        const parsed = JSON.parse(document.getElementById("json-textarea").value);
        loadProjectData(parsed);
        document.getElementById("modal-json").classList.add("hidden");
      } catch (err) {
        alert("Invalid JSON format.");
      }
    });

    // Project Manager Modal (LocalStorage)
    document.getElementById("btn-projects").addEventListener("click", () => {
      document.getElementById("project-name-input").value = state.projectName;
      renderSavedProjects();
      document.getElementById("modal-projects").classList.remove("hidden");
    });

    document.getElementById("btn-save-project").addEventListener("click", () => {
      state.projectName = document.getElementById("project-name-input").value.trim() || "Untitled";
      const saved = JSON.parse(localStorage.getItem("pulsestudio_projects") || "{}");
      saved[state.projectName] = {
        projectName: state.projectName,
        bpm: state.bpm,
        bars: state.bars,
        layers: state.layers,
        sections: state.sections,
        notes: state.notes,
        updatedAt: new Date().toLocaleString(),
      };
      localStorage.setItem("pulsestudio_projects", JSON.stringify(saved));
      renderSavedProjects();
      syncInspectorAndSheet();
    });

    // Close Modals
    document.querySelectorAll(".close-modal").forEach((btn) => {
      btn.addEventListener("click", () => {
        btn.closest(".modal").classList.add("hidden");
      });
    });

    // Keyboard Bindings
    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;

      const key = e.key.toLowerCase();
      if (e.code === "Space") {
        e.preventDefault();
        audioEngine.togglePlay();
      } else if (key === "d") setTool("draw");
      else if (key === "m") setTool("move");
      else if (key === "e") setTool("erase");
      else if (key === "s") setTool("select");
      else if (key === "h") setTool("pan");
      else if (key === "l") document.getElementById("btn-loop").click();
      else if (key === "i") document.getElementById("btn-toggle-inspector").click();
      else if (key === "=" || key === "+") document.getElementById("btn-zoom-in").click();
      else if (key === "-") document.getElementById("btn-zoom-out").click();
      else if ((e.ctrlKey || e.metaKey) && key === "c") copySelectedNotes();
      else if ((e.ctrlKey || e.metaKey) && key === "v") pasteClipboardNotes();
      else if (key === "backspace" || key === "delete") {
        state.notes = state.notes.filter((n) => !state.selectedNoteIds.has(n.id));
        state.selectedNoteIds.clear();
        syncInspectorAndSheet();
      }
    });

    syncInspectorAndSheet();
  }

  function loadProjectData(data) {
    audioEngine.stop();
    state.projectName = data.projectName || "Loaded Project";
    state.bpm = data.bpm || 120;
    state.bars = data.bars || 8;
    state.layers = data.layers || state.layers;
    state.sections = data.sections || [];
    state.notes = data.notes || [];
    state.activeLayerId = state.layers[0]?.id || "layer-1";
    state.selectedNoteIds.clear();

    document.getElementById("input-bpm").value = state.bpm;
    document.getElementById("input-bars").value = state.bars;
    audioEngine.rebuildAllChains();
    syncInspectorAndSheet();
  }

  function renderSavedProjects() {
    const container = document.getElementById("saved-projects-list");
    const saved = JSON.parse(localStorage.getItem("pulsestudio_projects") || "{}");
    const keys = Object.keys(saved);
    container.innerHTML = keys.length ? "" : `<p class="muted-text">No saved projects yet.</p>`;

    keys.forEach((name) => {
      const item = document.createElement("div");
      item.className = "list-item";
      item.innerHTML = `
        <div>
          <strong>${name}</strong>
          <div class="muted-text" style="font-size:11px">${saved[name].updatedAt || ""}</div>
        </div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-sm btn-primary load-btn">Open</button>
          <button class="btn btn-sm btn-danger del-btn">✕</button>
        </div>
      `;
      item.querySelector(".load-btn").addEventListener("click", () => {
        loadProjectData(saved[name]);
        document.getElementById("modal-projects").classList.add("hidden");
      });
      item.querySelector(".del-btn").addEventListener("click", () => {
        delete saved[name];
        localStorage.setItem("pulsestudio_projects", JSON.stringify(saved));
        renderSavedProjects();
      });
      container.appendChild(item);
    });
  }

  initUI();
})();