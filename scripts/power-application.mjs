import {applyChatMode, isFoundry14} from './compatibility.mjs';
import {decision, owner, withActorLock} from './combat-decisions.mjs';
import {chooseCheck} from './action-resistances.mjs';
import {getDices} from '/systems/mutants-and-masterminds-3e/module/helpers/common.mjs';

const ID = 'mm3e-automations-animations';
const recovery = [['dying','Dying'],['neutralized','Incapacitated'],['chanceling','Staggered'],['dazed','Dazed']];
const abilities = {force:'Strength', agilite:'Agility', combativite:'Fighting',
  sensibilite:'Awareness', endurance:'Stamina', dexterite:'Dexterity', intelligence:'Intellect', presence:'Presence'};

// MM3 tags dependent conditions with an origin of "status". V14 moves non-UUID
// origins into core.originText. Only genuinely unmarked effects need a GM decision.
function unmarked(effect) {
  return effect.flags?.[ID]?.damageCondition == null && !effect.origin && !effect.flags?.core?.originText;
}

export async function applyRecovery(actor, degrees, includeLegacy) {
  if (!owner(actor)) return 'An actor owner or GM must apply recovery.';
  if (actor.system.caracteristique?.endurance?.absente)
    return 'This recipient lacks Stamina and needs a Healing effect that affects objects.';
  let remaining = degrees;
  const removed = [];
  for (const [status,label] of recovery) {
    if (!remaining) break;
    // Removing a combined condition can also remove its dependent conditions.
    const matching = Array.from(actor.effects).filter(effect => !effect.disabled && effect.statuses?.size === 1 && effect.statuses.has(status));
    const damage = matching.filter(effect => effect.flags?.[ID]?.damageCondition === true ||
      (includeLegacy && unmarked(effect)));
    if (damage.length) {
      await actor.deleteEmbeddedDocuments('ActiveEffect', damage.map(effect => effect.id));
      removed.push(label);
      remaining--;
    } else if (matching.some(unmarked)) {
      const done = removed.length ? 'Recovered ' + removed.join(', ') + '. ' : '';
      return done + label + ' has no Damage source recorded. Check it before spending the remaining ' + remaining + ' degree(s).';
    }
  }
  const wounds = Number(actor.system.blessure);
  const healed = Number.isSafeInteger(wounds) ? Math.min(Math.max(0,wounds),remaining) : 0;
  if (healed) {
    await actor.update({'system.blessure':wounds-healed});
    removed.push(healed + ' Toughness penalty point(s)');
  }
  return removed.length ? 'Recovered ' + removed.join(', ') + '.' : 'No eligible Damage conditions to recover.';
}

function weakenChanges(key, points) {
  const change = {key:'system.caracteristique.' + key + '.base', value:String(-Math.floor(points / 2))};
  if (isFoundry14()) return {system:{changes:[{...change, type:'add', phase:'initial'}]}};
  return {changes:[{...change, mode:CONST.ACTIVE_EFFECT_MODES.ADD}]};
}

export async function applyWeaken(actor, power, trait, loss, cap) {
  const key = Object.keys(abilities).find(key => trait.toLowerCase() === abilities[key].toLowerCase() || trait.toLowerCase() === key);
  const stat = key && actor.system.caracteristique?.[key];
  if (!stat || stat.absente) return 'Apply this trait manually.';
  if (!owner(actor)) return 'An actor owner or GM must apply the loss.';
  const source = power.uuid;
  const effect = Array.from(actor.effects).find(effect => {
    const state = effect.flags?.[ID]?.weaken;
    return state?.source === source && state.key === key;
  });
  const previous = effect?.flags[ID].weaken.points ?? 0;
  const total = Math.min(cap, previous + loss);
  const points = Math.max(previous,total);
  if (points === previous) return 'This effect is already at its cumulative cap.';
  const newRanks = Math.floor(points / 2) - Math.floor(previous / 2);
  if (Number(stat.total) - newRanks < -5) return 'Apply debilitation and any remaining loss manually.';
  const change = {...weakenChanges(key,points), flags:{[ID]:{weaken:{key,source,points}}}};
  if (effect) await effect.update(change);
  else await actor.createEmbeddedDocuments('ActiveEffect',[{name:'Weaken · ' + abilities[key], img:'icons/svg/downgrade.svg', ...change}]);
  return 'Applied ' + (points-previous) + ' character point(s). Total outstanding from this power: ' + points + '.';
}

const pendingAffliction = new Set();
async function recoverAffliction(actor,state) {
  const condition = entry => entry.flags?.[ID]?.afflictionRecovery?.group === state.group;
  const active = () => Array.from(actor.effects).filter(entry =>
    !entry.disabled && condition(entry));
  const clear = () => actor.update({[`flags.${ID}.afflictions.-=${state.group}`]:null});
  if (!Array.from(actor.effects).some(condition)) return clear();
  if (!active().length || state.degree > 2) return;
  const name = state.label || 'Affliction';
  const text = foundry.utils.escapeHTML(actor.name)+' · '+foundry.utils.escapeHTML(name)+' · DC '+state.dc;
  const response = await decision(actor,'Affliction Recovery','<p>'+text+'</p>',
    [{action:'later',label:'Later',default:true},{action:'roll',label:'Roll recovery'}]);
  if (response !== 'roll' || !active().length) return;
  const check = await chooseCheck(actor,state.trait);
  if (!check || !active().length) return;
  await withActorLock(actor,async () => {
    const dice = getDices();
    const roll = await new Roll(dice.dices+' + @bonus',{bonus:check.score}).evaluate();
    const passed = roll.total >= state.dc || roll.dice[0]?.total === Number(dice.critique);
    const content = await foundry.applications.handlebars.renderTemplate(
      'systems/mutants-and-masterminds-3e/templates/roll/std.html', {
        flavor: name+' Recovery · '+check.name,
        formula: roll.formula,
        tooltip: await roll.getTooltip(),
        result: String(roll.total),
        vs: state.dc,
        isSuccess: passed,
        text: passed ? 'Recovered' : 'Affliction remains'
      });
    const effects = active();
    if (passed && effects.length) {
      await actor.deleteEmbeddedDocuments('ActiveEffect',effects.map(entry => entry.id));
      if (!Array.from(actor.effects).some(condition)) await clear();
    }
    const message = {speaker:ChatMessage.getSpeaker({actor}),rolls:[roll],content};
    await ChatMessage.create(applyChatMode(message, game.settings.get('core', 'rollMode')));
  });
}

async function promptAfflictionRecovery(actor) {
  if (game.settings.get(ID,'promptAfflictionRecovery') !== true || pendingAffliction.has(actor.uuid)) return;
  pendingAffliction.add(actor.uuid);
  try {
    for (const state of Object.values(actor.flags?.[ID]?.afflictions ?? {})) {
      if (!/^[A-Za-z0-9]+$/.test(state?.group ?? '') || !state.trait || !Number.isFinite(state.dc) ||
          !Number.isInteger(state.degree)) continue;
      await recoverAffliction(actor,state).catch(error => ui.notifications.warn(error.message));
    }
  } finally {
    pendingAffliction.delete(actor.uuid);
  }
}

export function registerWeakenRecovery() {
  Hooks.on('combatTurnChange', (combat, prior, current) => {
    const gm = game.users.activeGM;
    if (!prior?.round ||
        current.round < prior.round || (current.round === prior.round && current.turn <= prior.turn)) return;
    const actor = combat.combatants.get(prior.combatantId)?.actor;
    if (!actor) return;
    if (gm ? gm.id === game.user.id : game.users.contents.find(user => user.active && owner(actor,user))?.id === game.user.id)
      void promptAfflictionRecovery(actor);
    if (gm?.id !== game.user.id) return;
    for (const effect of actor.effects) {
      const state = effect.flags?.[ID]?.weaken;
      if (!state || !Object.hasOwn(abilities,state.key)) continue;
      const last = state.lastRecovered;
      if (last && last.combat === combat.id && (last.round > prior.round ||
          (last.round === prior.round && last.turn >= prior.turn))) continue;
      const points = state.points - 1;
      const recovery = points > 0
        ? effect.update({[`flags.${ID}.weaken.points`]:points,
          [`flags.${ID}.weaken.lastRecovered`]:{combat:combat.id,round:prior.round,turn:prior.turn},
          ...weakenChanges(state.key,points)})
        : effect.delete();
      void recovery.catch(error => ui.notifications.warn(error.message));
    }
  });
}
