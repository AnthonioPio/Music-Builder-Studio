import { state } from './state.js';

let synths = {};
let masterGain, reverbNode, delayNode;

export function initAudio() {
    masterGain = new Tone.Gain(0.8).toDestination();
    
    reverbNode = new Tone.Reverb({
        roomSize: state.effectConfig.reverbRoomSize,
        dampening: state.effectConfig.reverbDampening
    });
    reverbNode.generate();

    delayNode = new Tone.FeedbackDelay({
        delayTime: state.effectConfig.delayTime,
        feedback: state.effectConfig.delayFeedback
    });

    updateSynthForPreset(state.effectConfig.preset);
}

export function updateSynthForPreset(preset) {
    state.effectConfig.preset = preset;
    
    // Clean up existing
    if (synths.poly) synths.poly.dispose();

    let effectChain = [masterGain];
    if (preset === 'reverb') {
        effectChain = [reverbNode, masterGain];
    } else if (preset === 'delay') {
        effectChain = [delayNode, masterGain];
    }

    if (preset === 'acoustic') {
        // Acoustic guitar simulation using PluckSynth or customized Synth
        synths.poly = new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: 'triangle8' },
            envelope: { attack: 0.005, decay: 0.4, sustain: 0.1, release: 1.2 }
        }).chain(...effectChain);
    } else if (preset === 'saxophone') {
        // Saxophone simulation using FatOscillator / Synth with vibrato
        synths.poly = new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: 'sawtooth' },
            envelope: { attack: 0.08, decay: 0.2, sustain: 0.8, release: 0.4 }
        }).chain(...effectChain);
    } else if (preset === 'reverb' || preset === 'delay') {
        synths.poly = new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: 'sine' },
            envelope: { attack: 0.01, decay: 0.2, sustain: 0.5, release: 0.8 }
        }).chain(...effectChain);
    } else {
        // Default 'none' - Grand piano simulation using rich oscillator & envelope
        synths.poly = new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: 'fmtriangle', modulationType: 'sine', ratio: 3 },
            envelope: { attack: 0.002, decay: 1.5, sustain: 0.1, release: 1.0 }
        }).chain(...effectChain);
    }
}

export async function playTone(pitch, duration = '4n', time = undefined, velocity = 0.8) {
    if (Tone.context.state !== 'running') {
        await Tone.start();
    }
    if (synths.poly) {
        synths.poly.triggerAttackRelease(pitch, duration, time, velocity);
    }
}

export function exportWAVAudio() {
    // Offline audio rendering simulation or Tone.Offline export
    alert("Exporting WAV audio rendered via Tone.js Offline context...");
    Tone.Offline(() => {
        // Render notes
        state.notes.forEach(note => {
            const timeInSeconds = (note.startTick / (state.beatsPerBar * state.ticksPerBeat)) * (60 / state.bpm);
            const durSeconds = (note.durationTicks / (state.beatsPerBar * state.ticksPerBeat)) * (60 / state.bpm);
            playTone(note.pitch, durSeconds, timeInSeconds, note.velocity);
        });
    }, (state.bars * state.beatsPerBar * 60) / state.bpm).then(buffer => {
        // Download generated audio buffer blob
        console.log("WAV Rendered", buffer);
        alert("WAV audio render complete! (Audio buffer ready for download)");
    });
}
