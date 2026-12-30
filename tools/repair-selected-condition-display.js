// Optional: repairs missing display fields on EXISTING effects of one selected
// actor only. Shows a preview and asks before writing; no effects are recreated.
await (async () => {
  const api = game.modules.get('mm3e-automations-animations')?.api?.conditions;
  const selected = canvas.tokens?.controlled ?? [];
  if (!api || selected.length !== 1 || !selected[0].actor) {
    return ui.notifications.warn('Enable MM3e Automations & Animations and select one affected token.');
  }
  const actor = selected[0].actor;
  if (!actor.testUserPermission(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) {
    return ui.notifications.warn('You need ownership to repair this character’s condition display.');
  }
  const updates = api.preview(actor);
  if (!updates.length) return ui.notifications.info('No missing condition display fields were found.');
  console.info('Condition display repair preview', {actorUuid: actor.uuid, updates});
  const confirmed = await Dialog.confirm({
    title: 'Repair selected character’s condition display?',
    content: `<p>Fill missing image, description or name on ${updates.length} existing effect(s) on the selected actor. No conditions or mechanical values will be added or removed. The field changes are listed in the console.</p>`,
    defaultYes: false
  });
  if (!confirmed) return;
  // Recalculate after confirmation so intervening edits are preserved.
  const current = api.preview(actor);
  if (!current.length) return;
  console.info('Condition display before repair', actor.effects.contents.filter(e => current.some(u => u._id === e.id)).map(e => e.toObject()));
  await actor.updateEmbeddedDocuments('ActiveEffect', current);
  ui.notifications.info('Missing condition display fields repaired on the selected actor.');
})();
