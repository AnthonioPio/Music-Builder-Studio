import { state } from './state.js';
import { updateSynthForPreset, exportWAVAudio } from './audio.js';
import { drawTimeline } from './timeline.js';
import { drawMusicSheet } from './sheet.js';

export function initUI() {
    // View Switcher
    const tabs = document.querySelectorAll('.view-tab');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const targetView = tab.getAttribute('data-view');
            document.querySelectorAll('.view-panel').forEach(panel => panel.classList.remove('active'));
            document.getElementById(`view-${targetView}`).classList.add('active');
            if (targetView === 'sheet') drawMusicSheet();
            if (targetView === 'timeline') drawTimeline();
        });
    });

    // Floating toolbar tools
    const toolBtns = document.querySelectorAll('.tool-btn');
    toolBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const tool = btn.getAttribute('data-tool');
            if (tool === 'zoomin') {
                state.zoomX = Math.min(state.zoomX * 1.25, 4.0);
                drawTimeline();
                return;
            }
            if (tool === 'zoomout') {
                state.zoomX = Math.max(state.zoomX * 0.8, 0.25);
                drawTimeline();
                return;
            }
            toolBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.activeTool = tool;
        });
    });

    // Inspector toggle
    const inspectorToggle = document.getElementById('inspector-toggle');
    const inspectorSidebar = document.getElementById('inspector-sidebar');
    inspectorToggle.addEventListener('click', () => {
        inspectorSidebar.classList.toggle('collapsed');
        inspectorToggle.textContent = inspectorSidebar.classList.contains('collapsed') ? '◀' : '▶';
    });

    // Effects Modal
    const btnEffects = document.getElementById('btn-effects');
    const effectsModal = document.getElementById('effects-modal');
    const closeEffectsModal = document.getElementById('close-effects-modal');
    const effectSelect = document.getElementById('effect-select');

    btnEffects.addEventListener('click', () => effectsModal.classList.remove('hidden'));
    closeEffectsModal.addEventListener('click', () => effectsModal.classList.add('hidden'));

    effectSelect.addEventListener('change', (e) => {
        const preset = e.target.value;
        updateSynthForPreset(preset);
        renderEffectParams(preset);
    });
    renderEffectParams('none');

    // Project Manager Modal
    const btnProj = document.getElementById('btn-project-mgr');
    const projModal = document.getElementById('project-modal');
    const closeProjModal = document.getElementById('close-project-modal');

    btnProj.addEventListener('click', () => projModal.classList.remove('hidden'));
    closeProjModal.addEventListener('click', () => projModal.classList.add('hidden'));

    document.getElementById('proj-save-local').addEventListener('click', () => {
        localStorage.setItem('web_music_project', JSON.stringify(state));
        alert('Project saved to LocalStorage!');
    });

    document.getElementById('proj-load-local').addEventListener('click', () => {
        const saved = localStorage.getItem('web_music_project');
        if (saved) {
            const data = JSON.parse(saved);
            Object.assign(state, data);
            drawTimeline();
            alert('Project loaded successfully!');
        } else {
            alert('No saved project found.');
        }
    });

    document.getElementById('proj-export-json').addEventListener('click', () => {
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(state, null, 2));
        const dlAnchor = document.createElement('a');
        dlAnchor.setAttribute("href", dataStr);
        dlAnchor.setAttribute("download", "music_project.json");
        document.body.appendChild(dlAnchor);
        dlAnchor.click();
        dlAnchor.remove();
    });

    document.getElementById('btn-export-wav').addEventListener('click', () => {
        exportWAVAudio();
    });

    document.getElementById('btn-clear').addEventListener('click', () => {
        if (confirm("Clear all notes?")) {
            state.notes = [];
            drawTimeline();
        }
    });

    // Zoom and Scroll keyboard/mouse bindings
    const gridWrap = document.getElementById('timeline-grid-wrap');
    gridWrap.addEventListener('wheel', (e) => {
        if (e.altKey) {
            e.preventDefault();
            if (e.deltaY < 0) state.zoomX = Math.min(state.zoomX * 1.1, 4.0);
            else state.zoomX = Math.max(state.zoomX * 0.9, 0.25);
            drawTimeline();
        } else if (e.shiftKey) {
            e.preventDefault();
            gridWrap.scrollLeft += e.deltaY;
        }
    }, { passive: false });
}

function renderEffectParams(preset) {
    const container = document.getElementById('effect-parameters');
    container.innerHTML = '';

    if (preset === 'reverb') {
        container.innerHTML = `
            <div class="form-group"><label>Room Size: <input type="range" id="rev-size" min="0.1" max="1" step="0.1" value="${state.effectConfig.reverbRoomSize}"></label></div>
            <div class="form-group"><label>Dampening: <input type="range" id="rev-damp" min="500" max="10000" step="500" value="${state.effectConfig.reverbDampening}"></label></div>
        `;
        document.getElementById('rev-size').addEventListener('input', (e) => state.effectConfig.reverbRoomSize = parseFloat(e.target.value));
    } else if (preset === 'delay') {
        container.innerHTML = `
            <div class="form-group"><label>Feedback: <input type="range" id="del-feedback" min="0.0" max="0.9" step="0.1" value="${state.effectConfig.delayFeedback}"></label></div>
        `;
        document.getElementById('del-feedback').addEventListener('input', (e) => state.effectConfig.delayFeedback = parseFloat(e.target.value));
    } else {
        container.innerHTML = `<p>Configurable sliders for ${preset} effect.</p>`;
    }
}
