export function registerSheetIntegration() {
/* MM3 1.40.8 legacy sheet/editor adapter. No system files are modified.
 * Native editAtk is dynamically imported; its public handleDialog is used.
 * Existing native save remains responsible for the attack mechanics.
 */
(() => {
  const ID = 'mm3e-automations-animations';
  const OPTIONS = ['typeAtk','skill','pwr','area','noatk','nocrit','baseDef','save','dmg','affliction','modAtk','modEff','defpassive','ability'];
  const roots = new WeakSet();
  const dialogs = new WeakSet();
  let pending = null;
  let editorImport;
  const api = () => game.modules.get(ID)?.api?.attacks;
  const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const error = problem => { console.error(`${ID} | Sheet`, problem); ui.notifications.error(problem.message); };

  function sheetToken(actor) {
    if (actor.isToken) return actor.token?.object ?? canvas.tokens?.get(actor.token?.id);
    const selected = canvas.tokens?.controlled ?? [];
    return selected.length === 1 && selected[0].document.actorId === actor.id ? selected[0] : null;
  }

  async function openEditor(actor, attackId) {
    if (pending) return ui.notifications.warn('Another attack editor is opening; try again after it appears.');
    const attack = game.mm3.getAtk(actor, attackId)?.data;
    if (!attack) throw new Error('This attack no longer exists. Reopen the character sheet.');
    const request = {actor, attackId, title: attack.label};
    pending = request;
    request.timer = setTimeout(() => {
      if (pending === request) {
        pending = null;
        ui.notifications.warn('The MM3 attack editor was not recognized. No macro assignment was changed.');
      }
    }, 10000);
    try {
      editorImport ??= import('/systems/mutants-and-masterminds-3e/module/helpers/editAtk.mjs');
      const {editAtk} = await editorImport;
      if (pending !== request) return;
      await new editAtk(actor, attackId, OPTIONS).handleDialog();
    } catch (problem) {
      clearTimeout(request.timer);
      if (pending === request) pending = null;
      throw problem;
    }
  }

  Hooks.on('renderActorSheet', (sheet, html) => {
    const moduleApi = api();
    const actor = sheet.actor;
    const root = html?.[0] ?? html;
    if (!moduleApi || actor?.type !== 'personnage' || !sheet.isEditable ||
        !root?.addEventListener || roots.has(root)) return;
    roots.add(root);
    // Capture phase runs before MM3's jQuery click handlers. Claim assigned
    // rolls only; unassigned rolls proceed untouched to the native listener.
    root.addEventListener('click', event => {
      if (event.button !== 0 || event.target.closest('input,select,textarea')) return;
      const edit = event.target.closest('div.attaque i.editAtk[data-id]');
      if (edit && root.contains(edit)) {
        const world = moduleApi.worldActor(actor, sheetToken(actor));
        if (!world?.testUserPermission(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) return;
        event.preventDefault(); event.stopImmediatePropagation();
        void openEditor(actor, edit.dataset.id).catch(error);
        return;
      }
      const roll = event.target.closest('div.attaque a.roll[data-type="attaque"][data-id]');
      if (!roll || !root.contains(roll)) return;
      const token = sheetToken(actor);
      const rollActor = token?.actor ?? actor;
      if (moduleApi.dispatchAssigned({actor: rollActor, token, attackId: roll.dataset.id, event})) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
    }, true);
  });

  Hooks.on('renderDialog', (app, html) => {
    const request = pending;
    if (!request || dialogs.has(app) || !(app.options?.classes ?? []).includes('dialog-edit') || app.title !== request.title) return;
    const root = html?.[0] ?? html;
    const body = root?.querySelector?.('section.body');
    const nativeSave = app.data?.buttons?.one;
    if (!body || typeof nativeSave?.callback !== 'function') return;
    clearTimeout(request.timer); pending = null; dialogs.add(app);
    const moduleApi = api();
    const world = moduleApi.worldActor(request.actor, sheetToken(request.actor));
    if (!world) return;
    const current = moduleApi.assignment(request.actor, sheetToken(request.actor), request.attackId) ?? '';
    const visuals=game.modules.get(ID)?.api?.visuals;
    // Legacy assignments may be cleared even after their folder is no longer selected.
    const macros = visuals?.animationChoices ? visuals.animationChoices().map(([uuid,name,path])=>({uuid,name:path+' / '+name}))
      : game.macros.contents.filter(m => m.type === 'script' && m.canExecute).sort((a,b) => a.name.localeCompare(b.name));
    const section = document.createElement('section');
    section.className = 'mm3e-attack-macro';
    // The native editor gives child sections half-width columns. Span the full row.
    section.style.cssText = 'display:block;box-sizing:border-box;flex:0 0 100%;grid-column:1 / -1;width:100%;min-width:0;max-width:100%;padding:8px;margin-bottom:8px;border:1px solid var(--color-border-light-primary,#888);';
    section.innerHTML = `<label style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;width:100%;max-width:100%;box-sizing:border-box;"><span style="flex:0 0 auto;">Attack macro</span><select class="mm3e-macro-choice" style="flex:1 1 18rem;width:100%;min-width:0;max-width:100%;box-sizing:border-box;"><option value="">Normal MM3 roll</option>${macros.map(m => `<option value="${escape(m.uuid)}">${escape(m.name)}</option>`).join('')}</select></label><p style="display:block;width:100%;max-width:100%;box-sizing:border-box;">Used by sheet and HUD attacks. The macro performs the whole attack. Applies to all tokens of this character.</p>`;
    const select = section.querySelector('select');
    if (current && !macros.some(m => m.uuid === current)) {
      const missing = document.createElement('option'); missing.value = current;
      missing.textContent = 'Current macro unavailable — choose another or Normal MM3 roll'; select.append(missing);
    }
    select.value = current;
    if (visuals) {
      if (!current) {
        section.querySelector('label').hidden=true;
        section.querySelector('label').style.display='none';
        section.querySelector('p').remove();
      } else {
        select.disabled=!!request.actor.isToken;
        section.querySelector('p').textContent='Existing shared macro takes priority. Clear it on the sidebar Actor to use configured animations.';
      }
      const configure=document.createElement('button');
      configure.type='button'; configure.textContent='Configure Animation';
      configure.onclick=()=>visuals.editAttack(request.actor,request.attackId);
      section.append(configure);
    }
    body.prepend(section);
    const original = nativeSave.callback;
    nativeSave.callback = async function(...args) {
      try {
        const next = select.value;
        if (next !== current && next) {
          const chosen = await fromUuid(next);
          if (chosen?.documentName !== 'Macro' || chosen.type !== 'script' || !chosen.canExecute) {
            throw new Error('Choose an available Script macro or Normal MM3 roll.');
          }
        }
        // Native MM3 save initiates its own actor.update without returning it.
        // Flag persistence is separate; report errors rather than imply atomic save.
        const result = await original.apply(this, args);
        if (result === false) return false;
        if (next !== current) {
          try { await moduleApi.setAssignment(world.id, request.attackId, next, request.actor); }
          catch (problem) { throw new Error(`Attack settings may have saved, but macro assignment failed: ${problem.message}`); }
        }
        return result;
      } catch (problem) { error(problem); return false; }
    };
  });
})();

}
