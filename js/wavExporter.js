import { store } from "./state.js";
import { audioEngine } from "./audioEngine.js";

export async function exportProjectToWav() {
  if (store.ui.isPlaying) {
    audioEngine.stop();
  }

  const overlay = document.getElementById("render-overlay");
  overlay.classList.remove("hidden");

  // Give browser one paint frame to render overlay before heavy offline render
  await new Promise(r => setTimeout(r, 60));

  try {
    const bpm = store.project.bpm || 120;
    const totalBeats = store.project.bars * store.project.beatsPerBar;
    const totalSeconds = Math.max(1, (totalBeats * 60) / bpm + 1.5);

    const buffer = await Tone.Offline(({ transport }) => {
      const master = new Tone.Gain(store.ui.masterVolume).toDestination();
      const layerSynths = new Map();

      store.layers.forEach(layer => {
        if (layer.muted) return;
        const gain = new Tone.Gain(layer.volume).connect(master);
        const fx = audioEngine.createEffectNode(layer.effect, layer.effectParams, gain);
        const synth = audioEngine.createInstrumentSynth(layer.instrument, fx);
        layerSynths.set(layer.id, synth);
      });

      store.project.notes.forEach(note => {
        const synth = layerSynths.get(note.layerId);
        if (!synth) return;
        const timeSec = (note.startBeat * 60) / bpm;
        const durSec = Math.max(0.05, (note.duration * 60) / bpm);
        const fadeMult = audioEngine.computeBarFadeGain(note.startBeat);
        const vel = Math.min(1, note.velocity * fadeMult);
        const freq = Tone.Frequency(note.midi, "midi").toFrequency();
        synth.triggerAttackRelease(freq, durSec, timeSec, vel);
      });

      transport.start(0);
    }, totalSeconds);

    const wavBlob = audioBufferToWav(buffer.get());
    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${store.project.name.replace(/\s+/g, "_")}.wav`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    alert("WAV Render failed: " + err.message);
  } finally {
    overlay.classList.add("hidden");
  }
}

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
  const channels = [];
  for (let i = 0; i < numChannels; i++) channels.push(buffer.getChannelData(i));

  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([arrayBuffer], { type: "audio/wav" });
}