import {isFoundry14, supportsFoundry} from './compatibility.mjs';
const ID = 'mm3e-automations-animations';
const supported = () => game.system.id === 'mutants-and-masterminds-3e' && supportsFoundry(game.version);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

export function displayPatch(data, definitions, localize, iconModes) {
  const statuses = Array.from(data.statuses ?? []);
  // Don't reinterpret custom/compound effects or match by translated names.
  if (statuses.length !== 1) return {};
  const definition = definitions.find(d => d.id === statuses[0]);
  if (!definition) return {};
  const patch = {};
  // V14's conditional default hides untimed MM3 statuses. Preserve explicit Never.
  const mm3 = definition.origin === 'status' || definition.name?.startsWith('MM3.STATUS.');
  if (iconModes && mm3 && (data.showIcon == null || data.showIcon === iconModes.CONDITIONAL)) {
    patch.showIcon = iconModes.ALWAYS;
  }
  if (!nonempty(data.img)) {
    const image = nonempty(data.icon) ? data.icon : (definition.img || definition.icon);
    if (nonempty(image)) patch.img = image;
  }
  if (!nonempty(data.description) && nonempty(definition.description)) patch.description = definition.description;
  if (!nonempty(data.name) && nonempty(definition.name || definition.label)) patch.name = localize(definition.name || definition.label);
  return patch;
}

function preview(actor) {
  if (!supported() || actor?.documentName !== 'Actor') throw new Error('Choose an MM3 Actor on Foundry 13 or 14.');
  return actor.effects.contents.flatMap(effect => {
    const patch = displayPatch(effect.toObject(), CONFIG.statusEffects, key => game.i18n.localize(key));
    return Object.keys(patch).length ? [{_id: effect.id, ...patch}] : [];
  });
}

export function registerConditionDisplay() {
Hooks.on('preCreateActiveEffect', (effect, data) => {
  if (!supported() || effect.parent?.documentName !== 'Actor') return;
  const patch = displayPatch(data, CONFIG.statusEffects, key => game.i18n.localize(key),
    isFoundry14() ? CONST.ACTIVE_EFFECT_SHOW_ICON : undefined);
  if (Object.keys(patch).length) effect.updateSource(patch);
});

Hooks.once('ready', () => {
  game.modules.get(ID).api.conditions = {version: '0.1.0', preview};
});

}
