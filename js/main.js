import { initAudio } from './modules/audio.js';
import { initTimeline } from './modules/timeline.js';
import { initMusicSheet } from './modules/sheet.js';
import { initTransport } from './modules/transport.js';
import { initUI } from './modules/ui.js';

window.addEventListener('DOMContentLoaded', () => {
    initAudio();
    initTimeline();
    initMusicSheet();
    initTransport();
    initUI();
    console.log("Web Music Studio initialized successfully.");
});
