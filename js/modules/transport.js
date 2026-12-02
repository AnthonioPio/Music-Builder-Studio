import { state } from './state.js';
import { playTone } from './audio.js';
import { drawTimeline } from './timeline.js';

let playInterval = null;

export function initTransport() {
    const btnPlay = document.getElementById('btn-play');
    const btnReturn = document.getElementById('btn-return');
    const btnLoop = document.getElementById('btn-loop');
    const inpBars = document.getElementById('inp-bars');
    const inpBpm = document.getElementById('inp-bpm');
    const inpBeats = document.getElementById('inp-beats');

    btnPlay.addEventListener('click', togglePlay);
    btnReturn.addEventListener('click', handleReturn);
    btnLoop.addEventListener('click', () => {
        state.isLooping = !state.isLooping;
        btnLoop.style.backgroundColor = state.isLooping ? '#007acc' : '#3c3c3c';
    });

    inpBars.addEventListener('change', (e) => {
        state.bars = parseInt(e.target.value) || 8;
        state.pointBTick = state.bars * state.beatsPerBar * state.ticksPerBeat;
        drawTimeline();
    });

    inpBpm.addEventListener('change', (e) => {
        state.bpm = parseInt(e.target.value) || 120;
        Tone.Transport.bpm.value = state.bpm;
    });

    inpBeats.addEventListener('change', (e) => {
        state.beatsPerBar = parseInt(e.target.value) || 4;
    });
}

function togglePlay() {
    state.isPlaying = !state.isPlaying;
    const btnPlay = document.getElementById('btn-play');
    if (state.isPlaying) {
        btnPlay.textContent = '⏸';
        state.playStartTick = state.currentTick;
        startPlaybackLoop();
    } else {
        btnPlay.textContent = '▶';
        stopPlaybackLoop();
    }
}

function handleReturn() {
    if (state.isolationOn) {
        state.currentTick = state.pointATick;
    } else {
        state.currentTick = state.playStartTick;
    }
    drawTimeline();
}

function startPlaybackLoop() {
    const tickDurationMs = (60 / state.bpm / state.ticksPerBeat) * 1000;
    
    playInterval = setInterval(() => {
        // Trigger notes at current tick
        state.notes.forEach(note => {
            if (note.startTick === state.currentTick) {
                playTone(note.pitch, '4n', undefined, note.velocity);
            }
        });

        state.currentTick += 10; // advance ticks
        
        const maxTick = state.isolationOn ? state.pointBTick : (state.bars * state.beatsPerBar * state.ticksPerBeat);
        const minTick = state.isolationOn ? state.pointATick : 0;

        if (state.currentTick >= maxTick) {
            if (state.isLooping) {
                state.currentTick = minTick;
            } else {
                togglePlay();
                state.currentTick = minTick;
            }
        }
        drawTimeline();
    }, tickDurationMs * 10);
}

function stopPlaybackLoop() {
    if (playInterval) clearInterval(playInterval);
}
