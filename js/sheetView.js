import { state } from './state.js';

const DIATONIC_MAP = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

export class SheetView {
  constructor() {
    this.canvas = document.getElementById('sheet-canvas');
    this.ctx = this.canvas.getContext('2d');
  }

  pitchToStep(pitch) {
    const match = pitch.match(/^([A-G])(#?)(\d)$/);
    if (!match) return { step: 28, isSharp: false };
    const [, letter, sharp, octStr] = match;
    const oct = parseInt(octStr, 10);
    return { step: oct * 7 + DIATONIC_MAP[letter], isSharp: sharp === '#' };
  }

  render() {
    const barsPerRow = 4; // Strict rule: max 4 bars per grand staff row
    const totalRows = Math.ceil(state.bars / barsPerRow);
    const rowSystemHeight = 230;
    const width = Math.min(960, window.innerWidth - 32);
    const height = Math.max(400, totalRows * rowSystemHeight + 60);

    this.canvas.width = width * devicePixelRatio;
    this.canvas.height = height * devicePixelRatio;
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);

    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 18px Georgia, serif';
    ctx.fillText(state.projectName, 40, 32);

    const marginLeft = 75;
    const usableWidth = width - marginLeft - 30;
    const lineSpacing = 10;

    for (let r = 0; r < totalRows; r++) {
      const startBar = r * barsPerRow;
      const barsInThisRow = Math.min(barsPerRow, state.bars - startBar);
      const barWidth = usableWidth / barsPerRow;

      const trebleTopY = 65 + r * rowSystemHeight;
      const bassTopY = trebleTopY + 95;

      // Grand Staff Brace Line
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(marginLeft - 10, trebleTopY);
      ctx.lineTo(marginLeft - 10, bassTopY + 4 * lineSpacing);
      ctx.stroke();
      ctx.lineWidth = 1;

      // Draw 5 lines for Treble (G Clef) and 5 lines for Bass (F Clef)
      for (let i = 0; i < 5; i++) {
        const ty = trebleTopY + i * lineSpacing;
        const by = bassTopY + i * lineSpacing;
        ctx.beginPath();
        ctx.moveTo(marginLeft - 10, ty);
        ctx.lineTo(marginLeft + barsInThisRow * barWidth, ty);
        ctx.moveTo(marginLeft - 10, by);
        ctx.lineTo(marginLeft + barsInThisRow * barWidth, by);
        ctx.stroke();
      }

      // Draw G Clef & F Clef symbols on every row
      ctx.font = '44px serif';
      ctx.fillStyle = '#0f172a';
      ctx.fillText('𝄞', marginLeft - 4, trebleTopY + 36);
      ctx.font = '34px serif';
      ctx.fillText('𝄢', marginLeft - 2, bassTopY + 32);

      // Bar lines & Bar numbers
      for (let b = 0; b <= barsInThisRow; b++) {
        const bx = marginLeft + 36 + b * ((usableWidth - 36) / barsPerRow);
        ctx.beginPath();
        ctx.moveTo(bx, trebleTopY);
        ctx.lineTo(bx, bassTopY + 4 * lineSpacing);
        ctx.stroke();

        if (b < barsInThisRow) {
          ctx.font = '11px sans-serif';
          ctx.fillStyle = '#64748b';
          ctx.fillText(`${startBar + b + 1}`, bx + 4, trebleTopY - 8);
        }
      }

      // Auto-link notes from Timeline View within this row's bar range
      const rowStartBeat = startBar * state.beatsPerBar;
      const rowEndBeat = (startBar + barsInThisRow) * state.beatsPerBar;
      const innerWidth = usableWidth - 36;

      state.notes
        .filter(n => n.startBeat >= rowStartBeat && n.startBeat < rowEndBeat)
        .forEach(note => {
          const { step, isSharp } = this.pitchToStep(note.pitch);
          const relBeat = note.startBeat - rowStartBeat;
          const nx = marginLeft + 46 + (relBeat / (barsPerRow * state.beatsPerBar)) * innerWidth;

          // C4 (Middle C) is diatonic step 28
          let ny;
          if (step >= 28) {
            // Treble Staff: bottom line E4 is step 30
            const stepsAboveE4 = step - 30;
            ny = (trebleTopY + 4 * lineSpacing) - stepsAboveE4 * (lineSpacing / 2);
          } else {
            // Bass Staff: top line A3 is step 26
            const stepsBelowA3 = 26 - step;
            ny = bassTopY + stepsBelowA3 * (lineSpacing / 2);
          }

          // Ledger line for Middle C4
          if (step === 28) {
            ctx.beginPath();
            ctx.moveTo(nx - 10, ny);
            ctx.lineTo(nx + 10, ny);
            ctx.stroke();
          }

          // Notehead (open for >= 2 beats, filled for < 2 beats)
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.ellipse(nx, ny, 6, 4.2, -0.25, 0, Math.PI * 2);
          if (note.duration >= 2) {
            ctx.stroke();
          } else {
            ctx.fill();
          }

          // Stem for notes shorter than whole note (< 4 beats)
          if (note.duration < 4) {
            ctx.beginPath();
            ctx.moveTo(nx + 5.5, ny);
            ctx.lineTo(nx + 5.5, ny - 26);
            ctx.stroke();
          }

          // Sharp accidental
          if (isSharp) {
            ctx.font = 'bold 13px sans-serif';
            ctx.fillText('♯', nx - 16, ny + 4);
          }
        });
    }
  }
}