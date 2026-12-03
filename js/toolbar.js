import { store, uid } from "./state.js";
import { ICONS } from "./icons.js";
import { audioEngine } from "./audioEngine.js";
import { exportProjectToWav } from "./wavExporter.js";
import { openInstrumentsModal, openEffectsModal, openJsonModal, openProjectManagerModal } from "./modals.js";

export function initToolbar() {
  const btnPlayStop = document.getElementById("btn-play-stop");
  const btnReturn = document.getElementById("btn-return");
  const btnLoop = document.getElementById("btn-loop");
  const btnInstruments = document.getElementById("btn-instruments");
  const btnEffects = document.getElementById("btn-effects");
  const btnJson = document.getElementById("btn-json");
  const btnExportWav = document.getElementById("btn-export-wav");
  const btnProjects = document.getElementById("btn-projects");
  const btnClearAll = document.getElementById("btn-clear-all");

  const inputBars = document.getElementById("input-bars");
  const inputBpm = document.getElementById("input-bpm");
  const inputBeatsPerBar = document.getElementById("input-beats-per-bar");

  // Populate Icons
  btnPlayStop.innerHTML = ICONS.play;
  btnReturn.innerHTML = ICONS.returnStart;
  btnLoop.innerHTML = ICONS.loop;
  btnInstruments.innerHTML = `${ICONS.instruments}<span>Instruments</span>`;
  btnEffects.innerHTML = `${ICONS.effects}<span>Effects</span>`;
  btnJson.innerHTML = `${ICONS.json}<span>JSON</span>`;
  btnExportWav.innerHTML = `${ICONS.wav}<span>Export WAV</span>`;
  btnProjects.innerHTML = `${ICONS.projects}<span>Projects</span>`;
  btnClearAll.innerHTML = ICONS.clear;

  // Transport controls
  btnPlayStop.addEventListener("click", () => {
    if (store.ui.isPlaying) audioEngine.stop();
    else audioEngine.play();
  });

  btnReturn.addEventListener("click", () => {
    audioEngine.returnToStartWithoutStopping();
  });

  btnLoop.addEventListener("click", () => {
    store.ui.loop = !store.ui.loop;
    btnLoop.classList.toggle("active", store.ui.loop);
  });

  // Modals
  btnInstruments.addEventListener("click", openInstrumentsModal);
  btnEffects.addEventListener("click", openEffectsModal);
  btnJson.addEventListener("click", openJsonModal);
  btnProjects.addEventListener("click", openProjectManagerModal);
  btnExportWav.addEventListener("click", exportProjectToWav);

  btnClearAll.addEventListener("click", () => {
    if (confirm("Clear all notes and reset project?")) {
      if (store.ui.isPlaying) audioEngine.stop();
      store.project.notes = [];
      store.ui.selectedNoteIds.clear();
      store.emit("notesChanged");
    }
  });

  // Project settings
  inputBars.addEventListener("change", () => {
    store.project.bars = Math.max(1, parseFloat(inputBars.value) || 32);
    store.emit("settingsChanged");
  });

  inputBpm.addEventListener("change", () => {
    store.project.bpm = Math.max(20, Math.min(400, parseInt(inputBpm.value, 10) || 120));
    store.emit("settingsChanged");
  });

  inputBeatsPerBar.addEventListener("change", () => {
    store.project.beatsPerBar = Math.max(1, Math.min(16, parseInt(inputBeatsPerBar.value, 10) || 4));
    store.emit("settingsChanged");
  });

  // View Switcher
  document.querySelectorAll(".view-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.view;
      store.ui.activeView = target;
      document.querySelectorAll(".view-tab").forEach(t => t.classList.toggle("active", t === tab));
      document.querySelectorAll(".view-container").forEach(v => v.classList.toggle("active", v.id === `view-${target}`));
      store.emit("viewChanged");
    });
  });

  store.subscribe((ev) => {
    if (ev === "transport" || ev === "projectLoaded") {
      btnPlayStop.innerHTML = store.ui.isPlaying ? ICONS.stop : ICONS.play;
      btnPlayStop.classList.toggle("playing", store.ui.isPlaying);
      inputBars.value = store.project.bars;
      inputBpm.value = store.project.bpm;
      inputBeatsPerBar.value = store.project.beatsPerBar;
    }
  });
}