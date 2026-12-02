export const OCTAVES=7, PITCHES=84, LOW_MIDI=24;
const colors=['#8b7cff','#43c6ac','#ff9f43','#f368e0','#54a0ff','#ee5253'];
export const defaultProject=()=>({version:1,name:'Untitled',bars:8,bpm:120,beatsPerBar:4,subdivisions:4,notes:[],layers:[{id:'layer-1',name:'Piano',effect:'none',color:colors[0],settings:{wet:0.35,decay:1.8,delay:0.25,feedback:0.3,brightness:0.6}}],sections:[{id:'section-1',name:'Section 1',from:1,to:4}],isolation:{enabled:false,a:1,b:4},playhead:0});
export const store={project:defaultProject(),selected:new Set(),tool:'draw',zoomX:1,zoomY:1,clipboard:[],listeners:new Set(),emit(){this.listeners.forEach(f=>f(this.project));},on(f){this.listeners.add(f);return()=>this.listeners.delete(f)},setProject(p){this.project={...defaultProject(),...p};this.selected.clear();this.emit()}};
export const midiToName=m=>{const n=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];return n[m%12]+(Math.floor(m/12)-1)};
export const uid=p=>`${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}`;
export const addLayer=()=>{const i=store.project.layers.length;store.project.layers.push({id:uid('layer'),name:`Layer ${i+1}`,effect:'none',color:colors[i%colors.length],settings:{wet:.35,decay:1.8,delay:.25,feedback:.3,brightness:.6}});store.emit()};
export const addSection=()=>{const i=store.project.sections.length;store.project.sections.push({id:uid('section'),name:`Section ${i+1}`,from:1,to:Math.min(4,store.project.bars)});store.emit()};
