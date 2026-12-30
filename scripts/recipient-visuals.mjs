import {animationConfig, animationMacro} from './animation-macros.mjs';
import {applyVisualFades, playSingleAnimation} from './animation-playback.mjs';
import {applyVisualTint} from './animation-tint.mjs';
import {playArea, selectArea} from './area-powers.mjs';

const ID = 'mm3e-automations-animations';
const pending = new Set();

export function recipientToken(power,source) {
  const targets=[...game.user.targets];
  const recipient=power.system.portee==='personnelle' ? source : targets.length===1 ? targets[0] : null;
  if (!recipient?.actor || recipient.document.parent!==canvas.scene || canvas.tokens.get(recipient.id)!==recipient)
    throw Error('Target exactly one recipient on this scene.');
  return recipient;
}

export async function playRecipientVisual(recipient,slot,{name,local=false,persist=false,active=()=>true}={}) {
  if (!active()) return;
  const sequence=new Sequence();
  const visual=sequence.effect().file(slot.path).scale(slot.factor).opacity(slot.opacity ?? 1);
  if (slot.durationMs!=null) visual.duration(slot.durationMs);
  applyVisualFades(visual,slot);
  applyVisualTint(visual,slot);
  if (local) visual.locally();
  if (persist) visual.attachTo(recipient).name(name).persist().temporary();
  else visual.atLocation(recipient);
  await sequence.play();
}

function linkedAttack(actor,power) {
  return Object.values(actor.system?.attaque ?? {}).some(attack=>attack.links?.pwr===power.id);
}

export function hasTargetedPlayback(actor,power) {
  return !!power && !linkedAttack(actor,power);
}

export function recipientEffectName(source,power) {
  return ['mm3e-recipient',canvas.scene.id,source.id,power.id].join('-');
}

function requireSequencer() {
  if (!game.modules.get('sequencer')?.active || !globalThis.Sequencer?.EffectManager || typeof Sequence !== 'function')
    throw Error('Enable Sequencer to play the configured animation.');
}

export async function runTargetedVisual(config,{token,power,target,active}) {
  requireSequencer();
  const name=recipientEffectName(token,power);
  const filter={name,sceneId:canvas.scene.id};
  if (Sequencer.EffectManager.getEffects(filter).length) {
    await Sequencer.EffectManager.endEffects(filter);
    return;
  }
  await playSingleAnimation(config,{source:token,target:target ?? recipientToken(power,token),result:{hit:true},effectName:name,active});
}

export async function runPersonalVisual(config,{token,power,active}) {
  if (!config.target) return;
  requireSequencer();
  const name = recipientEffectName(token,power);
  const filter = {name,sceneId:canvas.scene.id};
  if (Sequencer.EffectManager.getEffects(filter).length) return Sequencer.EffectManager.endEffects(filter);
  return playRecipientVisual(token,config.target,{name,persist:config.persistHit,active});
}

export async function playSavedRecipient(power, source, target, active) {
  const record = power.flags?.[ID]?.visual;
  const config = animationConfig(record);
  if (config?.shape !== 'single' && record?.mode !== 'recipient') return;
  requireSequencer();
  if (config?.shape === 'single') return runTargetedVisual(config,{token:source,power,target,active});
  const name = recipientEffectName(source,power);
  const filter = {name,sceneId:canvas.scene.id};
  if (Sequencer.EffectManager.getEffects(filter).length) return Sequencer.EffectManager.endEffects(filter);
  const personal = record.config;
  await playRecipientVisual(target ?? recipientToken(power,source),
    {path:personal.path,factor:personal.scale,durationMs:personal.duration,opacity:personal.opacity,
      fadeIn:personal.fadeIn,fadeOut:personal.fadeOut,tint:personal.tint},
    {name,persist:personal.mode==='toggle',active});
}

export async function runBeneficialArea(config,{actor,token,power,active}) {
  const placement=await selectArea(actor,token,power,{_id:power.id},config,{confirmTargets:true});
  if (placement) await playArea(token,power.id,placement,active);
}

export async function playPowerVisual(actor,source,power,event,active) {
  const record = power.flags?.[ID]?.visual;
  if (!record || record.mode === 'none' || (active && !active())) return;
  const targeted = hasTargetedPlayback(actor,power);
  const config = targeted ? animationConfig(record) : null;
  const name = recipientEffectName(source,power);
  if (record.mode === 'custom' && targeted) {
    const script = animationMacro(record);
    if (script?.type !== 'script' || !script.canExecute)
      throw Error('Choose an available Script macro you have permission to execute.');
    return script.execute({actor,token:source,power,event,effectName:name,isActive:active});
  }
  if (!game.modules.get('sequencer')?.active) return;
  if (config?.shape === 'single') return runTargetedVisual(config,{token:source,power,active});
  if (['burst','cloud','cylinder','line','cone'].includes(config?.shape))
    return runBeneficialArea(config,{actor,token:source,power,active});
  if (record.mode === 'recipient') return playSavedRecipient(power,source,undefined,active);
}

export function dispatchRecipientVisual(actor,source,power,event,active) {
  const record=power?.flags?.[ID]?.visual;
  const config=hasTargetedPlayback(actor,power) ? animationConfig(record) : null;
  const directScript=record?.mode==='custom' && hasTargetedPlayback(actor,power);
  const beneficialArea=['burst','cloud','cylinder','line','cone'].includes(config?.shape);
  if (record?.mode!=='recipient' && config?.shape!=='single' && !beneficialArea && !directScript) return false;
  const scene=canvas.scene;
  if (!scene || !source || source.actor!==actor || source.document.parent!==scene ||
      canvas.tokens.controlled.length!==1 || canvas.tokens.controlled[0]!==source ||
      !actor.testUserPermission(game.user,CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) {
    ui.notifications.warn('Select the caster’s token before using this power.');
    return true;
  }
  const name=recipientEffectName(source,power);
  if (pending.has(name)) return true;
  pending.add(name);
  void playPowerVisual(actor,source,power,event,active)
    .catch(error=>ui.notifications.warn(error.message)).finally(()=>pending.delete(name));
  return true;
}

