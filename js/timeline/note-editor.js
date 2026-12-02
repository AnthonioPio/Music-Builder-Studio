import{store}from'../core/state.js';export const updateNotes=(ids,patch)=>store.commit('Edit notes',p=>p.notes.filter(n=>ids.includes(n.id)).forEach(n=>Object.assign(n,patch)));
