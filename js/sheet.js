import { store, midiToName } from './state.js';

// Diatonic step index relative to C4 (Middle C = step 0)
const STEP_IN_OCTAVE = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const IS_SHARP = [false, true, false, true, false, false, true, false, true, false, true, false];

function midiToDiatonicStep(midi) {
  const octave = Math.floor(midi / 12) - 1;
  const pc = midi % 12;
  return (octave - 4) * 7 + STEP_IN_OCTAVE[pc];
}

export class MusicSheetView {
  constructor(container) {
    this.container = container;
    this.container.innerHTML = `
      <div class="sheet-scroll">
        <div class="sheet-header-bar">
          <strong id="sheet-title">Score</strong>
          <span id="sheet-meta"></span>
        </div>
        <div id="sheet-canvas-stack" class="sheet-canvas-stack"></div>
      </div>
    `;
    this.titleEl = this.container.querySelector('#sheet-title');
    this.metaEl = this.container.querySelector('#sheet-meta');
    this.stackEl = this.container.querySelector('#sheet-canvas-stack');
  }

  render() {
    const p = store.project;
    this.titleEl.textContent = p.name;
    this.metaEl.textContent = `${p.beatsPerBar}/4  •  ${p.bpm} BPM  •  ${p.bars} Bars`;

    const barsPerRow = 4; // Strict rule: max 4 bars per row
    const numRows = Math.ceil(p.bars / barsPerRow);
    this.stackEl.innerHTML = '';

    for (let row = 0; row < numRows; row++) {
      const startBar = row * barsPerRow + 1;
      const endBar = Math.min(p.bars, startBar + barsPerRow - 1);
      const canvas = document.createElement('canvas');
      canvas.className = 'sheet-row-canvas';
      this.stackEl.appendChild(canvas);
      this._renderRow(canvas, startBar, endBar);
    }
  }

  _renderRow(canvas, startBar, endBar) {
    const p = store.project;
    const width = 1040;
    const height = 270;
    const dpr = window.devicePixelRatio || 1;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const lineGap = 10; // 10px between staff lines => 5px per diatonic step
    const halfStep = lineGap / 2;

    // Treble staff lines: E4 (step 2) bottom line to F5 (step 10) top line
    const trebleBottomY = 95;
    // Bass staff lines: G2 (step -12) bottom line to A3 (step -4) top line
    const bassBottomY = 205;

    const leftMargin = 76;
    const rightMargin = width - 24;
    const usableW = rightMargin - leftMargin;
    const barsInThisRow = endBar - startBar + 1;
    const barW = usableW / 4; // Keep consistent 4-bar measure proportions

    // System brace line
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftMargin - 8, trebleBottomY - 4 * lineGap);
    ctx.lineTo(leftMargin - 8, bassBottomY);
    ctx.stroke();
    ctx.lineWidth = 1;

    // Draw 5 lines for Treble and 5 lines for Bass across the active bars
    const staffEndX = leftMargin + barsInThisRow * barW;
    ctx.strokeStyle = '#334155';
    for (let i = 0; i < 5; i++) {
      const ty = trebleBottomY - i * lineGap;
      ctx.beginPath();
      ctx.moveTo(leftMargin - 8, ty);
      ctx.lineTo(staffEndX, ty);
      ctx.stroke();

      const by = bassBottomY - i * lineGap;
      ctx.beginPath();
      ctx.moveTo(leftMargin - 8, by);
      ctx.lineTo(staffEndX, by);
      ctx.stroke();
    }

    // Clef Symbols (Treble & Bass on every row)
    ctx.fillStyle = '#0f172a';
    ctx.font = '46px serif';
    ctx.fillText('𝄞', leftMargin - 4, trebleBottomY - 4);
    ctx.font = '38px serif';
    ctx.fillText('𝄢', leftMargin - 2, bassBottomY - 8);

    // Measure barlines & bar numbers
    for (let b = 0; b <= barsInThisRow; b++) {
      const x = leftMargin + b * barW;
      ctx.strokeStyle = '#0f172a';
      ctx.beginPath();
      ctx.moveTo(x, trebleBottomY - 4 * lineGap);
      ctx.lineTo(x, bassBottomY);
      ctx.stroke();

      if (b < barsInThisRow) {
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(`${startBar + b}`, x + 6, trebleBottomY - 4 * lineGap - 8);
      }
    }

    // Filter notes belonging to bars [startBar .. endBar]
    const rowStartBeat = (startBar - 1) * p.beatsPerBar;
    const rowEndBeat = endBar * p.beatsPerBar;
    const notes = p.notes.filter(n => n.startBeat >= rowStartBeat && n.startBeat < rowEndBeat);

    const layerMap = new Map(p.layers.map(l => [l.id, l]));

    for (const note of notes) {
      const localBeat = note.startBeat - rowStartBeat;
      const barOffset = Math.floor(localBeat / p.beatsPerBar);
      const beatInBar = localBeat % p.beatsPerBar;
      const x =
        leftMargin +
        barOffset * barW +
        36 +
        (beatInBar / p.beatsPerBar) * (barW - 48);

      const step = midiToDiatonicStep(note.midi);
      const sharp = IS_SHARP[note.midi % 12];
      const useTreble = note.midi >= 60; // C4 and above on Treble, below C4 on Bass

      let noteY;
      if (useTreble) {
        // Treble bottom line is E4 (step 2)
        noteY = trebleBottomY - (step - 2) * halfStep;
        this._drawLedgerLines(ctx, x, step, 2, 10, trebleBottomY, halfStep);
      } else {
        // Bass bottom line is G2 (step -12)
        noteY = bassBottomY - (step - -12) * halfStep;
        this._drawLedgerLines(ctx, x, step, -12, -4, bassBottomY, halfStep);
      }

      // Draw Notehead
      const color = layerMap.get(note.layerId)?.color || '#0f172a';
      ctx.fillStyle = color;
      ctx.strokeStyle = color;

      if (sharp) {
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText('♯', x - 14, noteY + 4);
      }

      ctx.beginPath();
      ctx.ellipse(x, noteY, 5.5, 4, -0.25, 0, Math.PI * 2);
      if (note.duration >= 2) {
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.lineWidth = 1;
      } else {
        ctx.fill();
      }

      // Stem (except whole notes >= 4 beats)
      if (note.duration < 4) {
        const stemUp = useTreble ? step < 6 : step < -8;
        ctx.beginPath();
        if (stemUp) {
          ctx.moveTo(x + 5, noteY);
          ctx.lineTo(x + 5, noteY - 26);
        } else {
          ctx.moveTo(x - 5, noteY);
          ctx.lineTo(x - 5, noteY + 26);
        }
        ctx.stroke();
      }
    }
  }

  // Draws horizontal ledger lines for notes outside the 5 staff lines
  _drawLedgerLines(ctx, x, step, bottomStep, topStep, bottomY, halfStep) {
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;

    if (step < bottomStep) {
      for (let s = bottomStep - 2; s >= step; s -= 2) {
        const ly = bottomY - (s - bottomStep) * halfStep;
        ctx.beginPath();
        ctx.moveTo(x - 10, ly);
        ctx.lineTo(x + 10, ly);
        ctx.stroke();
      }
    } else if (step > topStep) {
      for (let s = topStep + 2; s <= step; s += 2) {
        const ly = bottomY - (s - bottomStep) * halfStep;
        ctx.beginPath();
        ctx.moveTo(x - 10, ly);
        ctx.lineTo(x + 10, ly);
        ctx.stroke();
      }
    }
    ctx.lineWidth = 1;
  }
}
