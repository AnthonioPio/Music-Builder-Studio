class MusicSheetRenderer {
  constructor(containerEl) {
    this.container = containerEl;
  }

  // Convert MIDI pitch to diatonic step relative to C4 (Middle C = step 0)
  midiToDiatonicStep(midi) {
    const pitchClasses = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]; // C, C#, D, D#, E, F, F#, G, G#, A, A#, B
    const sharps = [false, true, false, true, false, false, true, false, true, false, true, false];
    const octave = Math.floor(midi / 12) - 1;
    const pc = midi % 12;
    const step = (octave - 4) * 7 + pitchClasses[pc];
    return { step, isSharp: sharps[pc] };
  }

  render(state) {
    this.container.innerHTML = '';
    const totalBars = state.bars;
    const barsPerRow = 2; // Requirement: 2 bars per row, 1 row includes F clef & G clef
    const rowCount = Math.ceil(totalBars / barsPerRow);

    for (let r = 0; r < rowCount; r++) {
      const startBar = r * barsPerRow;
      const svg = this.createGrandStaffRow(startBar, barsPerRow, state);
      this.container.appendChild(svg);
    }
  }

  createGrandStaffRow(startBar, barsPerRow, state) {
    const width = 860;
    const height = 230;
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.classList.add('sheet-row-svg');

    const leftMargin = 65;
    const staffWidth = width - leftMargin - 20;
    const trebleTop = 45;
    const bassTop = 145;
    const lineGap = 10;

    const addEl = (tag, attrs) => {
      const el = document.createElementNS(svgNS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.appendChild(el);
      return el;
    };

    // System Brace & Left Barline
    addEl('line', { x1: leftMargin, y1: trebleTop, x2: leftMargin, y2: bassTop + 4 * lineGap, stroke: '#0f172a', 'stroke-width': 2 });

    // Draw 5 lines for G Clef (Treble) and 5 lines for F Clef (Bass)
    for (let i = 0; i < 5; i++) {
      const ty = trebleTop + i * lineGap;
      const by = bassTop + i * lineGap;
      addEl('line', { x1: leftMargin, y1: ty, x2: width - 20, y2: ty, stroke: '#334155', 'stroke-width': 1 });
      addEl('line', { x1: leftMargin, y1: by, x2: width - 20, y2: by, stroke: '#334155', 'stroke-width': 1 });
    }

    // Clef Symbols (Unicode musical symbols)
    const gClef = addEl('text', { x: leftMargin + 6, y: trebleTop + 34, 'font-size': '44', fill: '#0f172a' });
    gClef.textContent = '𝄞';
    const fClef = addEl('text', { x: leftMargin + 6, y: bassTop + 30, 'font-size': '38', fill: '#0f172a' });
    fClef.textContent = '𝄢';

    // Barlines & Bar Numbers (2 bars per row)
    const usableStart = leftMargin + 48;
    const usableWidth = staffWidth - 48;
    const barWidth = usableWidth / barsPerRow;

    for (let b = 0; b < barsPerRow; b++) {
      const barIndex = startBar + b;
      const barX = usableStart + b * barWidth;

      // Bar number label
      const numText = addEl('text', { x: barX + 4, y: 24, 'font-size': '12', fill: '#64748b', 'font-weight': 'bold' });
      numText.textContent = `Bar ${barIndex + 1}`;

      // End barline
      const endX = barX + barWidth;
      addEl('line', { x1: endX, y1: trebleTop, x2: endX, y2: bassTop + 4 * lineGap, stroke: '#0f172a', 'stroke-width': 1.5 });

      if (barIndex >= state.bars) continue;

      // Filter notes in this bar (4 beats per bar)
      const barStartBeat = barIndex * 4;
      const barEndBeat = barStartBeat + 4;
      const notesInBar = state.notes.filter((n) => n.start >= barStartBeat && n.start < barEndBeat);

      notesInBar.forEach((note) => {
        const layer = state.layers.find((l) => l.id === note.layerId);
        const color = layer ? layer.color : '#2563eb';
        const beatOffset = note.start - barStartBeat;
        const nx = barX + 16 + (beatOffset / 4) * (barWidth - 28);
        const { step, isSharp } = this.midiToDiatonicStep(note.midi);

        // Middle C (step 0) is one ledger line below Treble (E4 = step 2 -> bottom line trebleTop + 40)
        // Bass top line is A3 (step -2 -> bassTop)
        let ny;
        if (note.midi >= 60) {
          // Treble staff: E4 (step 2) is at trebleTop + 40
          ny = trebleTop + 40 - (step - 2) * (lineGap / 2);
          if (step === 0) {
            // Middle C ledger line
            addEl('line', { x1: nx - 10, y1: ny, x2: nx + 10, y2: ny, stroke: '#0f172a', 'stroke-width': 1.2 });
          }
        } else {
          // Bass staff: A3 (step -2) is at bassTop
          ny = bassTop + (-2 - step) * (lineGap / 2);
        }

        // Sharp accidental
        if (isSharp) {
          const sharpEl = addEl('text', { x: nx - 14, y: ny + 4, 'font-size': '13', fill: color, 'font-weight': 'bold' });
          sharpEl.textContent = '♯';
        }

        // Notehead (open for half/whole notes >= 2 beats, filled otherwise)
        const isOpen = note.duration >= 2;
        addEl('ellipse', {
          cx: nx,
          cy: ny,
          rx: 5.5,
          ry: 4,
          transform: `rotate(-18 ${nx} ${ny})`,
          fill: isOpen ? '#ffffff' : color,
          stroke: color,
          'stroke-width': 1.8
        });

        // Stem (omit for whole notes >= 4 beats)
        if (note.duration < 4) {
          const stemUp = step < 6 && (note.midi >= 60 || step < -6);
          const sx = stemUp ? nx + 5 : nx - 5;
          const sy2 = stemUp ? ny - 26 : ny + 26;
          addEl('line', { x1: sx, y1: ny, x2: sx, y2: sy2, stroke: color, 'stroke-width': 1.5 });
        }
      });
    }

    return svg;
  }
}

window.MusicSheetRenderer = MusicSheetRenderer;