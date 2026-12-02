export const pickJSON=input=>new Promise(resolve=>{input.onchange=()=>resolve(input.files?.[0]);input.click()});
