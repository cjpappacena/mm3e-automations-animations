import {heroPointRestriction, isMinion} from './minions.mjs';
import {showCombatDie} from './combat-dice.mjs';
/** Combat decisions only. Other checks are deliberately outside this adapter. */
const ID = 'mm3e-automations-animations';
const actorLocks = new Set();
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function owner(actor, user = game.user) {
  return !!actor?.testUserPermission(user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER);
}
export function controller(actor) {
  // A player making their own roll decides; GM-initiated rolls prefer an online player owner.
  if (!game.user.isGM && owner(actor)) return game.user;
  return game.users.contents.filter(u => u.active && !u.isGM && owner(actor, u))
    .sort((a,b) => Number(b.character?.id === actor.id) - Number(a.character?.id === actor.id) || a.id.localeCompare(b.id))[0] ?? game.user;
}
export async function decision(actor, title, content, buttons) {
  if (!owner(actor)) throw new Error('You need ownership of the rolling actor.');
  const user = controller(actor);
  const config = {window:{title}, content, rejectClose:false, buttons};
  return user.id === game.user.id
    ? foundry.applications.api.DialogV2.wait(config)
    : foundry.applications.api.DialogV2.query(user.id, 'wait', config);
}
/** Check ownership and allow one combat operation per Actor UUID on this client. */
export async function withActorLock(actor, callback) {
  if (!owner(actor)) throw new Error('You need ownership of the rolling actor.');
  if (actorLocks.has(actor.uuid)) throw new Error('Finish this character’s current combat roll first.');
  actorLocks.add(actor.uuid);
  try { return await callback(); } finally { actorLocks.delete(actor.uuid); }
}
export function naturalD20(roll) {
  const dice = roll.dice ?? [];
  const results = dice.length === 1 && dice[0].faces === 20
    ? dice[0].results.filter(r => r.active !== false && !r.discarded) : [];
  return results.length === 1 ? Number(results[0].result) : null;
}
export function attackOutcome(roll, defense, attack, actor) {
  const natural = naturalD20(roll);
  const meets = Number(roll.total) >= Number(defense);
  const hit = (natural !== 1 || roll.options?.mm3eHeroReroll === true) && (natural === 20 || meets);
  return {hit, crit:!isMinion(actor) && hit && meets && !attack.settings.nocrit && natural !== null && natural >= Number(attack.critique)};
}
export async function improveCombatRoll(actor, name, initial, failed, validate = () => {}) {
  const rollMode = game.settings.get('core','rollMode');
  const initialAnimated = await showCombatDie(actor,initial,rollMode);
  const keep = () => ({roll:initial,audit:[],note:'',rollMode,diceAnimated:initialAnimated});
  const points = Number(actor.system.heroisme);
  if (heroPointRestriction(actor) || game.settings.get(ID,'promptHeroRerolls') === false || !failed || naturalD20(initial) === null || !Number.isInteger(points) || points < 1) {
    return keep();
  }
  const choice = await decision(actor, 'Spend a Hero Point?',
    `<p><strong>${escape(actor.name)}</strong>: ${escape(name)} failed with a total of <strong>${initial.total}</strong>.</p><p>Spend 1 hero point to reroll? A new die result of 1–10 gains +10; 11–20 stays unchanged. The original modifiers remain.</p><p>Hero points available: ${points}.</p>`,
    [{action:'keep',label:'Keep result',default:true},{action:'reroll',label:'Spend 1 Hero Point'}]);
  if (choice !== 'reroll') return keep();
  if (!owner(actor)) throw new Error('Ownership changed. No hero point was spent.');
  if (heroPointRestriction(actor)) return keep();
  validate();
  const available = Number(actor.system.heroisme);
  if (!Number.isInteger(available) || available < 1) {
    ui.notifications.warn('No hero points remain. Keeping the original result.');
    return keep();
  }
  // Debit before drawing the replacement die. Never retry after an uncertain update.
  await actor.update({'system.heroisme':available-1});
  const reroll = await initial.reroll();
  const natural = naturalD20(reroll);
  if (natural === null) throw new Error('Hero point spent, but the replacement was not a supported d20. Check the roll before retrying.');
  let final = reroll;
  if (natural <= 10) {
    // Obtain an evaluated operator and constant from a deterministic Roll.
    // This works across V13's already-evaluated OperatorTerm constructor behavior.
    const adjustment = await new Roll('0 + 10').evaluate();
    final = Roll.fromTerms([...reroll.terms,...adjustment.terms.slice(1)]);
    if (!Number.isFinite(final.total)) await final.evaluate();
  }
  const replacementAnimated = await showCombatDie(actor,reroll,rollMode);
  final.options.mm3eHeroReroll = true;
  return {roll:final,audit:[initial],rollMode,diceAnimated:initialAnimated && replacementAnimated,note:`<p class="mm3e-hero-reroll"><strong>Hero Point reroll:</strong> original total ${initial.total}; new d20 ${natural}${natural <= 10 ? ' + 10' : ''}; final total ${final.total}. Spent 1 hero point.</p>`};
}
export async function chooseRoutine(actor, target) {
  if (isMinion(actor) || !isMinion(target.actor)) return false;
  const choice = await decision(actor, 'Attack a minion',
    `<p>Attack ${escape(target.name)} using 10 plus your attack modifiers, or roll normally?</p>`,
    [{action:'routine',label:'Take 10',default:true},{action:'roll',label:'Roll attack'}]);
  if (!choice) throw Error('Attack cancelled before resolving this target.');
  return choice === 'routine';
}

export async function criticalChoice(actor) {
  const choice = await decision(actor, 'Critical Hit',
    `<p>${escape(actor.name)} scored a critical hit. Choose how to resolve it before the target resists.</p>`,
    [{action:'increase',label:'+5 Effect Ranks'},{action:'additional',label:'Additional Effect'},{action:'alternate',label:'Alternate Effect'}]);
  // Closing is cancellation, never an implicit +5 or implicit automatic resistance.
  if (!['increase','additional','alternate'].includes(choice)) throw new Error('Critical-hit choice cancelled. No resistance result was created; resolve this attack with the GM before rolling again.');
  return choice;
}
export async function effectNotice(actor, choice, powerResolution = false) {
  const title = choice === 'additional' ? 'Additional Effect' : 'Alternate Effect';
  return decision(actor, title, choice === 'additional'
    ? '<p>' + (powerResolution ? 'The power resistance prompt follows.' : 'Resolve the normal resistance roll using the attack card.') + ' Resolve the additional effect with the GM separately; it has not been applied automatically.</p>'
    : '<p>The normal effect and its resistance roll have been suppressed. Resolve the alternate effect with the GM separately; it has not been applied automatically.</p>',
    [{action:'ok',label:'OK',default:true}]);
}
