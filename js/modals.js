import { store, INSTRUMENT_CATEGORIES, EFFECTS_LIST, DEFAULT_EFFECT_PARAMS, uid } from "./state.js";
import { audioEngine } from "./audioEngine.js";

const backdrop = document.getElementById("modal-backdrop");
const titleEl = document.getElementById("modal-title");
const bodyEl = document.getElementById("modal-body");

document.getElementById("btn-modal-close").addEventListener("click", closeModal);
backdrop.addEventListener("click", (e) => {
  if (e.target === backdrop) closeModal();
});

export function openModal(title, renderFn) {
  titleEl.textContent = title;
  bodyEl.innerHTML = "";
  renderFn(bodyEl);
  backdrop.classList.remove("hidden");
}

export function closeModal() {
  backdrop.classList.add("hidden");
}

export function openInstrumentsModal() {
  const activeLayer = store.getActiveLayer();
  openModal(`Instruments — Active Layer: ${activeLayer.name}`, (container) => {
    Object.entries(INSTRUMENT_CATEGORIES).forEach(([category, items]) => {
      const header = document.createElement("div");
      header.className = "cat-header";
      header.textContent = category;
      container.appendChild(header);

      const grid = document.createElement("div");
      grid.className = "grid-2col";

      items.forEach(inst => {
        const btn = document.createElement("button");
        btn.className = `item-chip ${activeLayer.instrument === inst ? "selected" : ""}`;
        btn.textContent = inst;
        btn.addEventListener("click", () => {
          activeLayer.instrument = inst;
          audioEngine.ensureAllLayers();
          audioEngine.previewNote(60, activeLayer.id, 0.5);
          store.emit("layersChanged");
          openInstrumentsModal();
        });
        grid.appendChild(btn);
      });
      container.appendChild(grid);
    });
  });
}

export function openEffectsModal() {
  const activeLayer = store.getActiveLayer();
  openModal(`Tone Effects — Active Layer: ${activeLayer.name}`, (container) => {
    const grid = document.createElement("div");
    grid.className = "grid-2col";

    EFFECTS_LIST.forEach(fx => {
      const btn = document.createElement("button");
      btn.className = `item-chip ${activeLayer.effect === fx ? "selected" : ""}`;
      btn.textContent = fx;
      btn.addEventListener("click", () => {
        activeLayer.effect = fx;
        activeLayer.effectParams = { ...(DEFAULT_EFFECT_PARAMS[fx] || {}) };
        audioEngine.ensureAllLayers();
        store.emit("layersChanged");
        openEffectsModal();
      });
      grid.appendChild(btn);
    });
    container.appendChild(grid);

    // Effect Parameter Sliders, Number Inputs & Checkboxes
    const configCard = document.createElement("div");
    configCard.className = "insp-card";
    configCard.innerHTML = `<strong>Configure: ${activeLayer.effect}</strong>`;

    const params = activeLayer.effectParams || {};
    const keys = Object.keys(params);

    if (keys.length === 0) {
      const p = document.createElement("p");
      p.style.color = "var(--text-secondary)";
      p.textContent = activeLayer.effect === "No Effect"
        ? "Clean Grand Piano tone active (no DSP coloration)."
        : "No configurable parameters.";
      configCard.appendChild(p);
    } else {
      keys.forEach(key => {
        const row = document.createElement("div");
        row.className = "insp-row";
        const val = params[key];

        if (typeof val === "boolean") {
          row.innerHTML = `<label>${key}</label><input type="checkbox" ${val ? "checked" : ""} />`;
          row.querySelector("input").addEventListener("change", (e) => {
            activeLayer.effectParams[key] = e.target.checked;
            audioEngine.ensureAllLayers();
          });
        } else {
          const min = key === "threshold" ? -60 : key === "pitch" ? -24 : key === "frequency" ? 20 : 0;
          const max = key === "frequency" ? 12000 : key === "ratio" ? 20 : key === "bits" ? 16 : key === "pitch" ? 24 : 5;
          const step = max > 20 ? 1 : 0.01;

          row.innerHTML = `
            <span style="min-width:90px">${key}</span>
            <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" style="flex:1" />
            <input type="number" min="${min}" max="${max}" step="${step}" value="${val}" style="width:68px" />
          `;
          const range = row.querySelector('input[type="range"]');
          const num = row.querySelector('input[type="number"]');

          const sync = (v) => {
            const parsed = parseFloat(v);
            activeLayer.effectParams[key] = parsed;
            range.value = parsed;
            num.value = parsed;
            audioEngine.ensureAllLayers();
          };
          range.addEventListener("input", () => sync(range.value));
          num.addEventListener("change", () => sync(num.value));
        }
        configCard.appendChild(row);
      });
    }
    container.appendChild(configCard);
  });
}

export function openJsonModal() {
  openModal("Import / Export Project JSON", (container) => {
    const textarea = document.createElement("textarea");
    textarea.className = "json-textarea";
    textarea.value = store.exportJSONString();
    container.appendChild(textarea);

    const actions = document.createElement("div");
    actions.className = "modal-actions";

    const btnCopy = document.createElement("button");
    btnCopy.textContent = "Copy JSON";
    btnCopy.addEventListener("click", async () => {
      await navigator.clipboard.writeText(textarea.value);
      btnCopy.textContent = "Copied!";
      setTimeout(() => (btnCopy.textContent = "Copy JSON"), 1500);
    });

    const btnApply = document.createElement("button");
    btnApply.textContent = "Load JSON from Text";
    btnApply.addEventListener("click", () => {
      try {
        store.importJSONObject(JSON.parse(textarea.value));
        closeModal();
      } catch (e) {
        alert("Invalid JSON: " + e.message);
      }
    });

    const btnDownload = document.createElement("button");
    btnDownload.textContent = "Download .JSON";
    btnDownload.addEventListener("click", () => {
      const blob = new Blob([textarea.value], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${store.project.name.replace(/\s+/g, "_")}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    const fileLabel = document.createElement("label");
    fileLabel.className = "file-upload-label";
    fileLabel.innerHTML = `Import .JSON File <input type="file" accept=".json,application/json" style="display:none" />`;
    fileLabel.querySelector("input").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        textarea.value = reader.result;
        try {
          store.importJSONObject(JSON.parse(reader.result));
          closeModal();
        } catch (err) {
          alert("Failed to parse JSON file: " + err.message);
        }
      };
      reader.readAsText(file);
    });

    actions.append(btnCopy, btnApply, btnDownload, fileLabel);
    container.appendChild(actions);
  });
}

export function openProjectManagerModal() {
  openModal("Project Manager", (container) => {
    const nameRow = document.createElement("div");
    nameRow.className = "insp-row";
    nameRow.innerHTML = `
      <span>Current Project Name:</span>
      <input type="text" id="pm-proj-name" value="${store.project.name}" style="flex:1" />
      <button id="pm-save-btn">Save Project</button>
    `;
    nameRow.querySelector("#pm-save-btn").addEventListener("click", () => {
      store.project.name = nameRow.querySelector("#pm-proj-name").value || "Untitled Song";
      store.saveProjectToStorage();
      openProjectManagerModal();
    });
    container.appendChild(nameRow);

    const btnNew = document.createElement("button");
    btnNew.textContent = "+ New Blank Project";
    btnNew.addEventListener("click", () => {
      store.importJSONObject({
        id: uid("proj"),
        name: "New Song",
        bars: 32,
        bpm: 120,
        beatsPerBar: 4,
        notes: []
      });
      closeModal();
    });
    container.appendChild(btnNew);

    const saved = JSON.parse(localStorage.getItem("web_daw_projects") || "{}");
    const list = document.createElement("div");
    list.className = "insp-card";
    list.innerHTML = `<strong>Saved Browser Projects</strong>`;

    Object.entries(saved).forEach(([id, entry]) => {
      const row = document.createElement("div");
      row.className = "insp-row";
      row.innerHTML = `<span>${entry.project.name} (${entry.project.bars} bars, ${entry.project.bpm} BPM)</span>`;
      const loadBtn = document.createElement("button");
      loadBtn.textContent = "Load";
      loadBtn.addEventListener("click", () => {
        store.layers = entry.layers || store.layers;
        store.sections = entry.sections || [];
        store.barFades = entry.barFades || {};
        store.importJSONObject(entry.project);
        closeModal();
      });
      row.appendChild(loadBtn);
      list.appendChild(row);
    });

    container.appendChild(list);
  });
}