import { initToolbar } from "./toolbar.js";
import { initTimelineView } from "./views/timelineView.js";
import { initSheetView } from "./views/sheetView.js";
import { initMixerView } from "./views/mixerView.js";

document.addEventListener("DOMContentLoaded", () => {
  initToolbar();
  initTimelineView();
  initSheetView();
  initMixerView();
});