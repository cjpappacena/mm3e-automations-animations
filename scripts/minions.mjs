const ID = 'mm3e-automations-animations';

export function isMinion(actor) {
  return actor?.type === 'personnage' && actor.flags?.[ID]?.minion === true;
}

export function heroPointRestriction(actor) {
  if (isMinion(actor)) return 'Minions cannot earn or spend hero points.';
  if (actor?.type === 'personnage' && actor.flags?.[ID]?.villain === true &&
      game.settings.get(ID,'allowVillainHeroPoints') === false)
    return 'Villain Hero Points are disabled in this world.';
}

export function registerMinions() {
  Hooks.on('renderActorSheet', (sheet, html) => {
    const actor = sheet.actor;
    if (actor?.type !== 'personnage') return;
    const root = html?.[0] ?? html;
    const restriction = heroPointRestriction(actor);
    if (restriction) {
      for (const input of root.querySelectorAll('[name="system.heroisme"]')) {
        input.disabled = true;
        input.title = restriction;
      }
    }
    const options = root.querySelector('.tab[data-tab="options"] > .inner');
    if (!options) return;
    for (const [key, name] of [['minion','Minion'], ['villain','Villain']]) {
      if (options.querySelector('.mm3e-' + key) || (key === 'villain' && !game.user.isGM)) continue;
      const label = document.createElement('label');
      label.className = 'block mm3e-' + key;
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = actor.flags?.[ID]?.[key] === true;
      checkbox.disabled = !game.user.isGM || !sheet.isEditable;
      label.append(checkbox,' ' + name);
      options.prepend(label);
      checkbox.addEventListener('change', async event => {
        event.stopPropagation();
        checkbox.disabled = true;
        try {
          if (game.user.isGM && sheet.isEditable) await actor.setFlag(ID,key,checkbox.checked);
        } catch (error) {
          ui.notifications.error(error.message);
        } finally {
          checkbox.checked = actor.flags?.[ID]?.[key] === true;
          checkbox.disabled = !game.user.isGM || !sheet.isEditable;
        }
      });
    }
  });

  // Keep any existing balance frozen, including changes from the sheet or a macro.
  function guardPoints(actor, changes) {
    const reason = heroPointRestriction(actor);
    const proposed = changes['system.heroisme'] ?? changes.system?.heroisme;
    if (reason && proposed !== undefined && Number(proposed) !== Number(actor.system.heroisme)) {
      ui.notifications.warn(reason);
      return false;
    }
  }
  Hooks.on('preUpdateActor', guardPoints);
  Hooks.on('preUpdateActorDelta', (delta, changes) => guardPoints(delta.parent?.actor, changes));
}
