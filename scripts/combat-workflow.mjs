/** Routes sheet, HUD, and macro attacks into Automations & Animations and intercepts supported resistance cards. */
import {isAreaAttack, isAreaPower, selectArea, playArea} from './area-powers.mjs';
import {isMinion} from './minions.mjs';
import {targetedAttack, resistanceRoll} from './combat-native.mjs';
import {withActorLock, owner} from './combat-decisions.mjs';
import {getDices, rollAtk, rollAtkTgt} from '/systems/mutants-and-masterminds-3e/module/helpers/common.mjs';
import {resistanceReceipt, resistanceResolved, resistanceUsed, setResistanceUsed} from './action-resistances.mjs';
import {registerCloudEffects, scheduleCloud} from './cloud-effects.mjs';
import {runAttack} from './attacks.mjs';
import {isActivatablePower} from './power-activation.mjs';

const ID = 'mm3e-automations-animations';
const boundSheets = new WeakSet(), boundChat = new WeakSet();
const error = e => {
  console.error(`${ID} | Combat workflow`, e);
  ui.notifications.error(`${e.message} No automatic fallback roll was made. Check chat and hero points before retrying.`);
};
const d20Mode = () => /^1d20$/i.test(getDices().dices);
const perceptionAttack = (attack, actor) => !!attack?.links?.pwr &&
  actor?.items?.get(attack.links.pwr)?.system?.portee === 'perception';
const supportedAttack = (attack, actor) => isAreaAttack(actor, attack) || perceptionAttack(attack, actor) ||
  (!!attack && attack.settings?.noatk === false && !attack.area?.has && d20Mode());
const attackTargets = () => Array.from(game.user.targets).map(t => t.id);
const powerResolver = () => game.modules.get(ID)?.api?.powerResolution;

function attackScore(actor, attack) {
  if (isAreaAttack(actor, attack) || perceptionAttack(attack, actor)) return {name:attack.label};
  if (attack.type === 'other') return {name:attack.label,score:Number(attack.attaque)};
  if (['combatcontact','combatdistance'].includes(attack.type) && attack.links.skill) {
    const skill = game.mm3.getDataSubSkill(actor, attack.type, attack.links.skill);
    if (skill) return {name:skill.label,score:Number(skill.total)};
  }
  throw new Error('This attack does not have a supported attack-score link.');
}
/**
 * Resolve the claimed Action against targets on the current scene. The sourceToken, when
 * supplied, is a canvas Token. Results are keyed by target token ID. For an Area, the results
 * record the posted cards. The defender's checks take place on later chat clicks.
 */
async function resolveTargets(actor, name, score, attack, strategy, event = {}, sourceToken = null, visual) {
  return withActorLock(actor, async () => {
    const perception = perceptionAttack(attack, actor);
    const scene = canvas.scene;
    const power = actor.items?.get(attack.links?.pwr);
    const resolver = powerResolver();
    const effect = resolver?.attackConfig(power);
    if (effect) {
      if (!d20Mode() || !sourceToken || sourceToken.actor !== actor || sourceToken.document.parent !== scene)
        throw Error('Use the attacker’s token on the current scene with d20 rolls.');
      resolver.validateAttack(power, attack, effect, attackTargets(), {area:isAreaAttack(actor, attack), perception});
    }
    if (isAreaAttack(actor, attack)) {
      const placement = await selectArea(actor, sourceToken, power, attack, visual?.config);
      if (!placement) return {};
      try {
        if (visual) await visual.animate({source:sourceToken,attackId:attack._id,sceneId:scene.id,
          area:placement.area,targets:placement.ids.map(id=>canvas.tokens.get(id)).filter(Boolean)});
        else await playArea(sourceToken,attack._id,placement);
      } catch (err) {ui.notifications.warn('Area animation failed. Resolving resistance checks. '+err.message);}
      const results = {};
      const areaAttack = foundry.utils.deepClone(attack);
      areaAttack.area = {...areaAttack.area, has:true};
      for (const targetTokenId of placement.ids) {
        const targetTokenDocument = scene.tokens.get(targetTokenId);
        if (canvas.scene !== scene || !targetTokenDocument?.actor) throw Error('Area target or scene changed.');
        const targetActor = targetTokenDocument.actor;
        if (effect && targetActor.type !== 'personnage') continue;
        results[targetTokenId] = await targetedAttack(actor, name, score, {attaque:areaAttack, strategie:strategy}, targetTokenId,
          {area:true, perception, powerResolution:!!effect});
        if (effect) await resolver.afterHit({actor,token:sourceToken,target:targetTokenDocument,power,config:effect,scene,targetActor,
          area:true,perception});
      }
      if (!effect && !perception)
        await scheduleCloud({actor,source:sourceToken,power,attack:areaAttack,strategy,area:placement.area,scene});
      return results;
    }
    let targets = attackTargets();
    const penalties = new Map();
    if (!perception) {
      if (!targets.length) throw Error('Target at least one token before this attack.');
      if (!Number.isFinite(score)) throw Error('The attack score is not a number.');
      const rangeApi = game.modules.get(ID).api.range;
      for (const id of targets) {
        const target = scene.tokens.get(id);
        const range = rangeApi?.measure(actor,power,sourceToken,target?.object);
        if (range?.penalty === null) throw Error((target?.name ?? 'Target')+' is out of range ('+range.distanceFeet+' ft).');
        penalties.set(id,range?.penalty ?? 0);
      }
    }
    // The fan system lets an optional area-template integration finish selecting the targets.
    Hooks.call('rollAttack', attack, sourceToken, strategy, !!event.altKey);
    if (perception && attack.area?.has) {
      await game.waitForTemplatePlacementLater?.();
      targets = attackTargets();
    }
    if (!targets.length) {
      ui.notifications.warn('Target at least one token before this Perception attack.');
      return {};
    }
    const results = {};
    for (const id of targets) {
      const target = scene.tokens.get(id);
      if (canvas.scene !== scene || !target?.actor) throw new Error('Scene or target changed. Finish resolving the existing roll with the GM.');
      const targetActor = target.actor;
      results[id] = await targetedAttack(actor, name, score,
        {attaque:foundry.utils.deepClone(attack),strategie:foundry.utils.deepClone(strategy)}, id,
        {perception, alt:!!event.altKey, rangePenalty:penalties.get(id), powerResolution:!!effect});
      if (effect && results[id]?.hit && results[id].criticalChoice !== 'alternate') {
        await resolver.afterHit({actor, token:sourceToken, target, power, config:effect,
          criticalChoice:results[id].criticalChoice, scene, targetActor});
      }
    }
    return results;
  });
}

// Native untargeted, area and alternate-dice attacks use their own roll functions.
function needsMinionNativeAttack(actor, attack) {
  return isMinion(actor) && attack?.settings?.noatk === false && !isAreaAttack(actor, attack) && !perceptionAttack(attack, actor) &&
    (!attackTargets().length || attack.area?.has || !d20Mode());
}
async function nativeMinionAttack(actor, name, score, attack, strategy, event, token) {
  const data = {attaque:foundry.utils.deepClone(attack), strategie:strategy};
  data.attaque.settings.nocrit = true;
  Hooks.call('rollAttack', data.attaque, token, strategy, !!event.altKey);
  if (attack.area?.has) await game.waitForTemplatePlacementLater?.();
  const targets = attackTargets();
  const keys = {alt:!!event.altKey};
  if (!targets.length) return rollAtk(actor, name, score, data, keys);
  const results = {};
  for (const target of targets) results[target] = await rollAtkTgt(actor, name, score, data, target, keys);
  return results;
}

// A targeted power click can use a linked attack from either sheet or HUD.
const pendingPowerClicks = new Set();
function dispatchPowerToggle(actor,token,powerId,event) {
  const power = actor.items?.get(powerId);
  if (!isActivatablePower(actor,power)) return false;
  if (!owner(actor) || !token || token.actor !== actor || token.document.parent !== canvas.scene) {
    ui.notifications.warn('Select the power’s character token on this scene.');
    return true;
  }
  const key = token.document.uuid+':'+powerId;
  if (!pendingPowerClicks.has(key)) {
    pendingPowerClicks.add(key);
    void (async () => {
      const activate = !power.system.activate;
      const modifiers = Object.fromEntries(['altKey','ctrlKey','metaKey','shiftKey']
        .map(key => [key,Boolean(event?.[key])]));
      await power.update({'system.activate':activate},{mm3eActivationModifiers:modifiers});
      if (power.system.activate !== activate) throw Error('The power activation did not save.');
    })().catch(error).finally(() => pendingPowerClicks.delete(key));
  }
  return true;
}

function dispatchPowerAttack(actor, token, powerId, event) {
  if (!actor || !powerId) return false;
  const power=actor.items?.get(powerId);
  const resolver = powerResolver();
  if (resolver?.dispatch(actor,token,power,error)) return true;
  const effect = resolver?.attackConfig(power);
  if (!effect && game.modules.get(ID).api.visuals?.dispatchTravel?.(actor,token,power)) return true;
  if (!effect && game.modules.get(ID).api.visuals?.dispatchRecipient?.(actor,token,power,event)) return true;
  const options = Object.values(actor.system.attaque ?? {}).filter(a =>
    a.links?.pwr === powerId && supportedAttack(a, actor) && (game.user.targets.size || isAreaAttack(actor,a) || perceptionAttack(a, actor)));
  if (!options.length) {
    if (effect) {
      ui.notifications.warn('Link a supported attack to this power and target one character.');
      return true;
    }
    if (!isAreaPower(power)) return false;
    ui.notifications.warn('Link this area power to an attack to configure its resistance check.');
    return true;
  }
  if (!owner(actor) || !token || token.actor !== actor || token.document.parent !== canvas.scene) {
    ui.notifications.warn('Select the attacking token on this scene.');
    return true;
  }
  const key = token.document.uuid+':'+powerId;
  if (pendingPowerClicks.has(key)) return true;
  pendingPowerClicks.add(key);
  const originalTargets = Array.from(game.user.targets);
  void (async()=>{
    let id=options[0]._id;
    if (options.length>1) {
      const esc=foundry.utils.escapeHTML;
      id=await foundry.applications.api.DialogV2.prompt({window:{title:'Choose attack'},
        content:'<label>Attack<select name="attack">'+options.map(a=>'<option value="'+esc(a._id)+'">'+esc(a.label)+'</option>').join('')+'</select></label>',
        ok:{label:'Attack',callback:(e,b)=>b.form.elements.attack.value},rejectClose:false});
      if (!id) return;
    }
    const attack=game.mm3.getAtk(actor,id)?.data;
    if (!owner(actor) || token.actor!==actor || canvas.tokens.get(token.id)!==token ||
        originalTargets.length!==game.user.targets.size || originalTargets.some(t=>!game.user.targets.has(t)) ||
        !supportedAttack(attack, actor) || attack.links?.pwr!==powerId)
      throw Error('The attack, token or targets changed. Select the attack again.');
    const api=game.modules.get(ID).api.attacks;
    if (!effect && api.dispatchAssigned({actor,token,attackId:id,event})) return;
    const {name,score}=attackScore(actor,attack);
    await resolveTargets(actor,name,score,attack,actor.system.strategie?.total ?? {attaque:0,effet:0},event,token);
  })().catch(error).finally(()=>pendingPowerClicks.delete(key));
  return true;
}

/** Install the macro wrapper and capture listeners while keeping native dispatch for unclaimed inputs. */
export function registerCombatWorkflow() {
  registerCloudEffects();
  Hooks.once('ready', () => {
    const nativeMacro = game.mm3.RollMacro;
    game.mm3.RollMacro = async function(actorId, sceneId, tokenId, type, what, id, author, event = {}) {
      const actor = tokenId === 'null' ? game.actors.get(actorId) : game.scenes.get(sceneId)?.tokens.get(tokenId)?.actor;
      const attack = type === 'attaque' && actor ? game.mm3.getAtk(actor,id)?.data : null;
      const effect = powerResolver()?.attackConfig(actor?.items?.get(attack?.links?.pwr));
      const nativeMinion = !effect && needsMinionNativeAttack(actor, attack);
      if (!effect && !nativeMinion && (!supportedAttack(attack, actor) || (!attackTargets().length && !isAreaAttack(actor, attack) && !perceptionAttack(attack, actor)))) return nativeMacro.call(this,actorId,sceneId,tokenId,type,what,id,author,event);
      // Once claimed, errors are propagated to the caller, never followed by a second native roll.
      if (!owner(actor)) throw new Error('You need ownership of the attacker.');
      const {name,score} = attackScore(actor,attack);
      const strategy = actor.system.strategie?.total ?? {attaque:0,effet:0};
      const token = tokenId === 'null'
        ? canvas.tokens.controlled.find(t => t.actor === actor)
        : game.scenes.get(sceneId)?.tokens.get(tokenId)?.object;
      if (nativeMinion) return nativeMinionAttack(actor,name,score,attack,strategy,event,token);
      return resolveTargets(actor,name,score,attack,strategy,event,token);
    };
    game.modules.get(ID).api.combat = {version:'0.3.0',d20Mode,supportedAttack,isAreaAttack,dispatchPowerAttack,dispatchPowerToggle,runAttack,
      runArea({actor,token,attackId,event,config},animate) {
        const attack=game.mm3.getAtk(actor,attackId)?.data;
        if (!owner(actor) || token?.actor!==actor || !isAreaAttack(actor,attack))
          throw Error('Assign this script to a linked area attack and select its caster.');
        return resolveTargets(actor,attack.label,undefined,attack,actor.system.strategie?.total ?? {attaque:0,effet:0},
          event,token,{config,animate});
      }};
  });

  // MM3 sheet handlers close over lexical roll helpers, so the public macro wrapper alone is insufficient.
  Hooks.on('renderActorSheet', (sheet,html) => {
    const root = html?.[0] ?? html;
    if (!root?.addEventListener || boundSheets.has(root) || !sheet.isEditable || !owner(sheet.actor)) return;
    boundSheets.add(root);
    root.addEventListener('click', event => {
      if (event.button !== 0 || event.target.closest('input,select,textarea')) return;
      const power = event.target.closest('a.rollPwr[data-id]');
      if (power && root.contains(power)) {
        const actor=sheet.actor;
        const token=actor.isToken ? actor.token?.object : canvas.tokens.controlled.find(t=>t.actor===actor);
        if (dispatchPowerAttack(actor,token,power.dataset.id,event)) {
          event.preventDefault(); event.stopImmediatePropagation(); return;
        }
      }
      const link = event.target.closest('div.attaque a.roll[data-type="attaque"][data-id]');
      if (!link || !root.contains(link)) return;
      const actor = sheet.actor, id = link.dataset.id;
      const api = game.modules.get(ID).api.attacks;
      const token = actor.isToken ? actor.token?.object : canvas.tokens.controlled.find(t => t.document.actorId === actor.id);
      const attack = game.mm3.getAtk(actor,id)?.data;
      const effect = powerResolver()?.attackConfig(actor.items?.get(attack?.links?.pwr));
      // The assignment bridge owns ordinary assigned attacks.
      if (!effect && (api.assignment(actor,token,id) || game.modules.get(ID).api.visuals?.assignment(actor,id))) return;
      const nativeMinion = !effect && needsMinionNativeAttack(actor, attack);
      if (!effect && !nativeMinion && (!supportedAttack(attack, actor) || (!attackTargets().length && !isAreaAttack(actor, attack) && !perceptionAttack(attack, actor)))) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const data = $(link).data();
      const strategy = {attaque:Number(data.strattaque ?? actor.system.strategie?.total?.attaque ?? 0),effet:Number(data.streffet ?? actor.system.strategie?.total?.effet ?? 0)};
      const resolve = nativeMinion ? nativeMinionAttack : resolveTargets;
      void resolve(actor,data.name ?? attack.label,Number(data.total),attack,strategy,event,token).catch(error);
    },true);
  });

  // Pause resistance before native rollVs can create effects or update wound counters.
  Hooks.on('renderChatMessageHTML', (message,html) => {
    const root = html?.[0] ?? html;
    if (!root?.addEventListener || boundChat.has(root)) return;
    boundChat.add(root);
    root.addEventListener('click', event => {
      if (event.button !== 0) return;
      const button = event.target.closest('button.btnRoll');
      if (!button || !root.contains(button)) return;
      const data = $(button).data();
      if (!['dmg','affliction','area'].includes(data.type)) return;
      const scene = canvas.scene;
      if (message.speaker?.scene && message.speaker.scene !== scene?.id) return;
      const targetTokenDocument = scene?.tokens.get(data.target);
      const linkedAreaDodge = data.type === 'area' && data.datk?.mm3csSecondary;
      if (!targetTokenDocument?.actor || !owner(targetTokenDocument.actor) || (!linkedAreaDodge && data.type !== 'affliction' && !d20Mode() && !isMinion(targetTokenDocument.actor))) return;
      event.preventDefault(); event.stopImmediatePropagation();
      // Local state covers all open views. The result receipt survives reload.
      const receiptKey = resistanceReceipt(message,targetTokenDocument,data.type);
      if (resistanceUsed(message,data.target,data.type) || resistanceResolved(receiptKey)) {
        button.disabled = true;
        ui.notifications.warn('This resistance roll is already resolving or has resolved.');
        return;
      }
      setResistanceUsed(message,data.target,data.type,true);
      button.disabled = true;
      let started = false;
      void withActorLock(targetTokenDocument.actor,async () => {
        const actor=targetTokenDocument.actor;
        const score=actor.type === 'vehicule' ? Number(actor.system.caracteristique[data.savetype]?.total) : Number(actor.system.defense[data.savetype]?.total);
        const vs=Number(data.vs);
        if (!Number.isFinite(score) || !Number.isFinite(vs) || !data.datk || !data.dstr) throw new Error('Invalid resistance data. No resistance was rolled.');
        const name=game.i18n.localize(CONFIG.MM3.defenses[data.savetype]);
        started = true;
        const result = await resistanceRoll(actor,name,score,vs,
          {typeAtk:data.type,atk:data.datk,str:data.dstr,tkn:targetTokenDocument,resolutionKey:receiptKey},{alt:!!event.altKey});
        if (result === false) started = false;
      }).catch(error).finally(() => {
        // Canceling before the roll keeps the card available.
        if (!started) {
          setResistanceUsed(message,data.target,data.type,false);
          button.disabled = resistanceResolved(receiptKey);
        }
      });
    },true);
  });
}
