import { state } from './state.js';

let sheetCanvas, sheetCtx;

export function initMusicSheet() {
    sheetCanvas = document.getElementById('sheet-canvas');
    sheetCtx = sheetCanvas.getContext('2d');
    resizeSheetCanvas();
    window.addEventListener('resize', resizeSheetCanvas);
}

function resizeSheetCanvas() {
    const wrap = document.getElementById('sheet-score-canvas-wrap');
    sheetCanvas.width = wrap.clientWidth;
    sheetCanvas.height = Math.max(wrap.clientHeight, 800);
    drawMusicSheet();
}

export function drawMusicSheet() {
    if (!sheetCtx) return;
    sheetCtx.clearRect(0, 0, sheetCanvas.width, sheetCanvas.height);

    sheetCtx.fillStyle = '#222';
    sheetCtx.font = 'bold 16px sans-serif';
    sheetCtx.fillText("Grand Staff Score (Linked from Timeline)", 40, 40);

    const totalBars = state.bars;
    const barsPerRow = 4;
    const rows = Math.ceil(totalBars / barsPerRow);

    let startY = 80;
    let rowHeight = 180;

    for (let r = 0; r < rows; r++) {
        drawGrandStaffRow(startY, r * barsPerRow, Math.min(barsPerRow, totalBars - r * barsPerRow));
        startY += rowHeight;
    }
}

function drawGrandStaffRow(y, startBarIdx, barCount) {
    const width = sheetCanvas.width - 80;
    const startX = 40;
    const barWidth = width / barCount;

    // Draw Treble Staff (5 lines)
    sheetCtx.strokeStyle = '#444';
    sheetCtx.lineWidth = 1;
    for (let i = 0; i < 5; i++) {
        sheetCtx.beginPath();
        sheetCtx.moveTo(startX, y + i * 10);
        sheetCtx.lineTo(startX + width, y + i * 10);
        sheetCtx.stroke();
    }

    // Draw Bass Staff (5 lines) below treble
    const bassY = y + 70;
    for (let i = 0; i < 5; i++) {
        sheetCtx.beginPath();
        sheetCtx.moveTo(startX, bassY + i * 10);
        sheetCtx.lineTo(startX + width, bassY + i * 10);
        sheetCtx.stroke();
    }

    // Draw Bar lines
    for (let b = 0; b <= barCount; b++) {
        sheetCtx.beginPath();
        sheetCtx.moveTo(startX + b * barWidth, y);
        sheetCtx.lineTo(startX + b * barWidth, bassY + 40);
        sheetCtx.stroke();
    }

    sheetCtx.fillStyle = '#000';
    sheetCtx.font = '14px serif';
    sheetCtx.fillText("𝄞 Treble", startX - 35, y + 30);
    sheetCtx.fillText("𝄢 Bass", startX - 30, bassY + 30);

    // Render linked notes on sheet based on timeline state
    state.notes.forEach(note => {
        const barIndex = Math.floor(note.startTick / (4 * 120));
        if (barIndex >= startBarIdx && barIndex < startBarIdx + barCount) {
            const localBar = barIndex - startBarIdx;
            const noteX = startX + localBar * barWidth + 30;
            
            // Determine if Treble or Bass clef based on pitch octave
            const octave = parseInt(note.pitch.slice(-1));
            let noteY = octave >= 4 ? y + 25 : bassY + 25;

            // Draw note head
            sheetCtx.fillStyle = '#007acc';
            sheetCtx.beginPath();
            sheetCtx.arc(noteX, noteY, 5, 0, Math.PI * 2);
            sheetCtx.fill();

            // If note pitch is outside measure staff range, draw ledger line or pitch indicator line
            if (octave > 5 || octave < 3) {
                sheetCtx.strokeStyle = '#d9534f';
                sheetCtx.beginPath();
                sheetCtx.moveTo(noteX - 8, noteY);
                sheetCtx.lineTo(noteX + 8, noteY);
                sheetCtx.stroke();
            }
        }
    });
}
