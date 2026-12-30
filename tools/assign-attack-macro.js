// GM Script macro: assign/remove a macro on an attack without changing its schema.
// Requires MM3e Automations & Animations. This consolidated build requires runtime verification.
await (async () => {
  const api = game.modules.get('mm3e-automations-animations')?.api?.attacks;
  if (!game.user.isGM || !api) return ui.notifications.warn('Enable MM3e Automations & Animations and run this as GM.');
  const selected = canvas.tokens.controlled;
  if (selected.length !== 1) return ui.notifications.warn('Select exactly one character token.');
  const actor = game.actors.get(selected[0].document.actorId);
  if (!actor) return ui.notifications.warn('The selected token has no world actor.');
  const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const attacks = Object.values(actor.system.attaque ?? {}).filter(a => a._id);
  if (!attacks.length) return ui.notifications.warn('This character has no attack entries.');
  const macros = game.macros.contents.filter(m => m.type === 'script').sort((a,b) => a.name.localeCompare(b.name));
  const bindings = actor.flags?.[api.flagScope]?.[api.flagKey] ?? {};
  const content = `<p>Actor: <strong>${escape(actor.name)}</strong>. Applies to all its tokens.</p>
    <label>Attack <select name="attack">${attacks.map(a => `<option value="${escape(a._id)}">${escape(a.label || a._id)}</option>`).join('')}</select></label>
    <label>Macro <select name="macro"><option value="">Normal MM3 roll (remove assignment)</option>${macros.map(m => `<option value="${escape(m.uuid)}">${escape(m.name)}</option>`).join('')}</select></label>
    <p>The assigned macro must perform the whole attack, including its roll. Missing assignments use the normal roll.</p>`;
  const choice = await new Promise(resolve => {
    let settled = false;
    const done = value => { if (!settled) { settled = true; resolve(value); } };
    new Dialog({title: 'Assign HUD Attack Macro', content,
      buttons: {
        save: {label: 'Save assignment', callback: html => done({attackId: html.find('[name="attack"]').val(), macroUuid: html.find('[name="macro"]').val()})},
        cancel: {label: 'Cancel', callback: () => done(null)}
      }, default: 'cancel', close: () => done(null),
      render: html => {
        const sync = () => html.find('[name="macro"]').val(bindings[html.find('[name="attack"]').val()] ?? '');
        html.find('[name="attack"]').on('change', sync);
        sync();
      }
    }, {width: 480}).render(true);
  });
  if (!choice) return;
  try {
    await api.setAssignment(actor.id, choice.attackId, choice.macroUuid);
    ui.notifications.info(choice.macroUuid ? 'HUD attack macro assigned.' : 'Assignment removed; HUD uses the normal MM3 roll.');
  } catch (error) {
    console.error(error);
    ui.notifications.error(error.message);
  }
})();
