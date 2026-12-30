const ID = 'mm3e-automations-animations';
const activationJobs = new Map();

export function isActivatablePower(actor, power) {
  if (power?.type !== 'pouvoir' || ['permanent','instantane'].includes(power.system.duree) ||
      power.flags?.[ID]?.resolution?.mode) return false;
  const variants = Object.keys(power.system.listEffectsVariantes ?? {});
  const selected = power.system.effectsVarianteSelected || variants[0];
  return variants.includes(selected) &&
    !Object.values(actor.system.attaque ?? {}).some(attack => attack.links?.pwr === power.id);
}

const activationChange = changes => changes.system?.activate ?? changes['system.activate'];

export function registerActivationVisuals(stopPower, playPower) {
  Hooks.on('preUpdateItem', (power, changes, options) => {
    if (typeof activationChange(changes) !== 'boolean') return;
    const previous = options.mm3ePreviousActivation ??= {};
    previous[power.uuid] = power.system.activate;
  });

  Hooks.on('updateItem', (power, changes, options, userId) => {
    const actor = power.parent;
    const activate = activationChange(changes);
    if (userId !== game.user.id || typeof activate !== 'boolean' ||
        options.mm3ePreviousActivation?.[power.uuid] === activate ||
        actor?.documentName !== 'Actor' || !isActivatablePower(actor,power) || !canvas.scene) return;

    const scene = canvas.scene;
    const tokens = canvas.tokens.placeables.filter(token => token.actor === actor);
    if (!tokens.length) return;
    const controlled = canvas.tokens.controlled.filter(token => tokens.includes(token));
    const source = controlled.length === 1 ? controlled[0] : tokens.length === 1 ? tokens[0] : null;
    const key = power.uuid;
    const canPlay = () => activationJobs.get(key) === job && canvas.scene === scene &&
      power.system.activate === true && source && scene.tokens.get(source.id)?.object === source;
    const previousJob = activationJobs.get(key) ?? Promise.resolve();
    const job = previousJob.then(async () => {
      if (canvas.scene !== scene) return;
      await Promise.all(tokens.map(token => stopPower(actor,token,power)));
      if (activate && canPlay()) await playPower(actor,source,power,options.mm3eActivationModifiers,canPlay);
    }).catch(error => ui.notifications.warn(error.message)).finally(() => {
      if (activationJobs.get(key) === job) activationJobs.delete(key);
    });
    activationJobs.set(key,job);
  });
}
