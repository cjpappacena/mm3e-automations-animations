export function readTint(value) {
  const text=value.trim();
  if (!text) return null;
  const hex=/^(?:#|0x)?([0-9a-f]{6})$/i.exec(text)?.[1];
  if (!hex) throw Error('Enter a six-digit tint such as #FFCC98, or clear the field.');
  return '#'+hex.toUpperCase();
}

export function tintControls(prefix) {
  return `<div data-tint-controls="${prefix}">
    <label>Tint <input data-tint-picker type="color" value="#ffffff"></label>
    <label>Tint hex <input data-tint-hex type="text" placeholder="None" maxlength="8"></label>
    <button data-tint-clear type="button">Clear tint</button>
  </div>`;
}

export function bindTintControls(root,prefix,initial) {
  const controls=root.querySelector(`[data-tint-controls="${prefix}"]`);
  const picker=controls.querySelector('[data-tint-picker]');
  const hex=controls.querySelector('[data-tint-hex]');
  hex.value=initial ?? '';
  function sync() {
    try {picker.value=readTint(hex.value) ?? '#ffffff';}
    catch { /* Keep the last valid swatch while the hex value is edited. */ }
  }
  sync();
  picker.oninput=()=>{hex.value=picker.value.toUpperCase();};
  hex.oninput=sync;
  controls.querySelector('[data-tint-clear]').onclick=()=>{hex.value='';sync();};
  return ()=>readTint(hex.value);
}

export function applyVisualTint(visual,{tint}) {
  if (tint) visual.tint(tint);
  return visual;
}
