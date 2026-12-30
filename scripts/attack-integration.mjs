import {supportsFoundry, supportsHudCore, supportsHudMM3} from './compatibility.mjs';
/**
 * Registers the optional HUD Core 2.1.x / MM3 HUD 1.9.x extender and the shared
 * attack assignment API. An assigned Script owns the complete attack once it claims the click.
 * The world Actor stores legacy assignments so they apply to its tokens.
 */
export function registerAttackIntegration() {
(() => {
  const ID = 'mm3e-hud-macros'; // Persistent legacy flag scope: intentionally retained.
  const MODULE_ID = 'mm3e-automations-animations';
  const FLAG = 'attackMacros';
  const attached = new WeakSet();
  const busy = new Set();
  const warn = message => ui.notifications.warn(message);
  const fail = message => { throw new Error(message); };
  const supported = () => game.system.id === 'mutants-and-masterminds-3e' &&
    supportsFoundry(game.version) &&
    game.modules.get('token-action-hud-core')?.active === true &&
    game.modules.get('token-action-hud-mm3')?.active === true &&
    supportsHudCore(game.modules.get('token-action-hud-core')?.version) &&
    supportsHudMM3(game.modules.get('token-action-hud-mm3')?.version);

  function worldActor(actor, token) {
    const actorId = token?.document?.actorId ?? (actor?.isToken ? actor.token?.actorId : actor?.id);
    return game.actors.get(actorId);
  }
  function assignment(actor, token, attackId) {
    // Read preserved document data: getFlag rejects disabled legacy module scopes.
    return worldActor(actor, token)?.flags?.[ID]?.[FLAG]?.[attackId];
  }

  // Shared synchronous decision for both sheet and HUD click listeners.
  function dispatchAssigned({actor, token, attackId, event}) {
    if (!actor || !attackId) return false;
    const resolver = game.modules.get(MODULE_ID)?.api?.powerResolution;
    const linkedPower = resolver && actor?.items?.get(game.mm3.getAtk(actor,attackId)?.data?.links?.pwr);
    if (resolver?.attackConfig(linkedPower)) return false;
    const legacy = assignment(actor, token, attackId);
    const macroUuid = legacy || game.modules.get(MODULE_ID)?.api?.visuals?.assignment(actor,attackId);
    if (macroUuid === undefined || macroUuid === null || macroUuid === '') return false;
    const lock = `${token?.document?.uuid ?? actor?.uuid}:${attackId}`;
    if (busy.has(lock)) { warn('This assigned attack macro is already running.'); return true; }
    busy.add(lock);
    void executeAssignment({actor, token, attackId, macroUuid, event, legacy})
      .catch(error => {
        console.error(`${ID} | Assigned macro failed`, error);
        ui.notifications.error(`${error.message} Normal roll was not also run; check chat before retrying.`);
      })
      .finally(() => busy.delete(lock));
    return true;
  }

  async function executeAssignment({actor, token, attackId, macroUuid, event, legacy}) {
    if (!actor || !token || !actor.testUserPermission(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) {
      fail('You need ownership of the HUD character to run its assigned attack macro.');
    }
    const selected = canvas.tokens.controlled;
    if (selected.length !== 1 || selected[0].document.uuid !== token.document.uuid ||
        token.document.parent.id !== canvas.scene.id) {
      fail('Select only the HUD character’s token on the current scene before using its assigned macro.');
    }
    if (!game.mm3?.getAtk(actor, attackId)) fail('The assigned HUD attack no longer exists on this token.');
    if (typeof macroUuid !== 'string' || !/^Macro\.[A-Za-z0-9]+$/.test(macroUuid)) {
      fail('This attack has an invalid world Script macro assignment. Reassign or clear it.');
    }
    const macro = await fromUuid(macroUuid);
    if (!macro || macro.documentName !== 'Macro' || macro.type !== 'script') fail('The assigned Script macro was not found. Reassign or clear it.');
    if (!macro.canExecute) fail('You do not have permission to execute the assigned macro.');
    // Existing character macros read canvas selection. Do not change selection;
    // recheck it after UUID lookup and supply the documented execution scope too.
    if (canvas.tokens.controlled.length !== 1 || canvas.tokens.controlled[0].document.uuid !== token.document.uuid ||
        canvas.scene.id !== token.document.parent.id) fail('The selected token or scene changed. No macro was executed.');
    console.info(`${ID} | Assigned macro`, {actorUuid: actor.uuid, tokenUuid: token.document.uuid, attackId, macroUuid});
    await macro.execute(legacy ? {actor, token, event} : {actor, token, event, attackId, power:actor.items.get(game.mm3.getAtk(actor,attackId)?.data?.links?.pwr)});
  }

  function makeExtender(rollHandler) {
    return {
      // Deliberately synchronous: Core treats a returned Promise as truthy.
      prehandleActionEvent(event, buttonValue) {
        if (!supported() || rollHandler.isRightClick) return false;
        const power = typeof buttonValue==='string' && /^pouvoir\|([^|]+)$/.exec(buttonValue);
        if (power && rollHandler.actor) {
          const combat = game.modules.get(MODULE_ID)?.api?.combat;
          if (combat?.dispatchPowerToggle?.(rollHandler.actor,rollHandler.token,power[1],event)) return true;
          return combat?.dispatchPowerAttack?.(rollHandler.actor,rollHandler.token,power[1],event) ?? false;
        }
        const match = typeof buttonValue === 'string' && /^attaque\|attaque_([^|]+)$/.exec(buttonValue);
        if (!match) return false;
        const attackId = match[1];
        const actor = rollHandler.actor;
        const token = rollHandler.token;
        if (!actor || !token) {
          const tokens = rollHandler.tokens ?? canvas.tokens.controlled;
          if (!tokens.some(t => assignment(t.actor, t, attackId) || game.modules.get(MODULE_ID)?.api?.visuals?.assignment(t.actor,attackId))) return false;
          warn('Select one character to use an assigned attack macro. No attack was dispatched.');
          return true;
        }
        return dispatchAssigned({actor, token, attackId, event});
      },
      handleActionClick() { return false; }
    };
  }

  Hooks.on('tokenActionHudCoreAddRollHandlerExtenders', rollHandler => {
    if (!supported() || attached.has(rollHandler)) return;
    rollHandler.addRollHandlerExtender(makeExtender(rollHandler));
    attached.add(rollHandler);
  });

  async function setAssignment(actorId, attackId, macroUuid, sourceActor = null) {
    const actor = game.actors.get(actorId);
    if (!actor || !actor.testUserPermission(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) {
      fail('You need ownership of the world character to configure its attack macros.');
    }
    const attackActor = sourceActor ?? actor;
    if (worldActor(attackActor, null)?.id !== actorId ||
        !attackActor.testUserPermission(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER) ||
        !game.mm3?.getAtk(attackActor, attackId)) fail('Choose an existing attack belonging to this character or its token.');
    if (!/^[A-Za-z0-9_-]+$/.test(attackId)) fail('Unsupported attack ID format.');
    if (macroUuid) {
      const macro = await fromUuid(macroUuid);
      if (!/^Macro\.[A-Za-z0-9]+$/.test(macroUuid) || macro?.documentName !== 'Macro' || macro.type !== 'script') {
        fail('Choose a Script macro from this world.');
      }
      if (!macro.canExecute) fail('Choose a macro you have permission to execute.');
      await actor.update({[`flags.${ID}.${FLAG}.${attackId}`]: macroUuid});
    } else {
      await actor.update({[`flags.${ID}.${FLAG}.-=${attackId}`]: null});
    }
    return actor;
  }

  Hooks.once('ready', () => {
    game.modules.get(MODULE_ID).api.attacks = {version: '0.2.0', setAssignment, dispatchAssigned, worldActor, assignment, supported, flagScope: ID, flagKey: FLAG};
  });
})();

}
