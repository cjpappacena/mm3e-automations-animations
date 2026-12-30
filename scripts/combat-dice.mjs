/** Dice So Nice 5.2.4: show each combat die before its decision, once. */
import {applyChatMode} from './compatibility.mjs';
const ID = 'mm3e-automations-animations';
export function registerDicePresentation() {
  // 5.2.4 has this per-message interception API, but not the newer skip flag.
  Hooks.on('diceSoNiceMessageProcessed', (id, interception) => {
    if (game.messages.get(id)?.flags?.[ID]?.diceAnimated === true) interception.willTrigger3DRoll = false;
  });
}
export async function showCombatDie(actor, roll, mode) {
  const dsn = game.dice3d;
  const module = game.modules?.get('dice-so-nice');
  if (!module?.active || module.version !== '5.2.4' || typeof dsn?.showForRoll !== 'function' || !dsn.isEnabled()) return false;
  const data = applyChatMode({user:game.user.id,speaker:{actor:actor.id,token:actor.token?.id ?? null,scene:canvas.scene?.id ?? null,alias:actor.name}},mode);
  try {
    await dsn.showForRoll(roll,game.user,true,data.whisper?.length ? data.whisper : null,
      !!data.blind && !game.user.isGM,null,data.speaker,{secret:!!data.whisper?.length});
    const extraPause = Number(game.settings.get(ID,'combatDicePauseMs'));
    if (Number.isFinite(extraPause) && extraPause > 0) await new Promise(resolve => setTimeout(resolve,Math.min(extraPause,3000)));
    return true;
  } catch (error) {
    console.error(`${ID} | Dice animation unavailable`,error);
    // Presentation failure must not prevent a combat decision or spend another point.
    return false;
  }
}
export function dicePresentationFlags(improved) {
  return improved.diceAnimated ? {[ID]:{diceAnimated:true}} : {};
}

export function dicePresentationComplete(improved) {
  return improved.diceAnimated === true && game.settings.get('dice-so-nice','immediatelyDisplayChatMessages') !== true;
}
