import {areaShape, eligibleAreaTargets, isSelectiveArea} from './area-powers.mjs';
import {targetedAttack} from './combat-native.mjs';
import {owner} from './combat-decisions.mjs';

const ID = 'mm3e-automations-animations';
const setting = 'repeatInstantClouds';
const key = 'cloud';
const pending = new Set();

export async function scheduleCloud({actor,source,power,attack,strategy,area,scene}) {
  if (game.settings.get(ID,setting) !== true || power?.system.duree !== 'instantane' ||
      areaShape(power) !== 'cloud' || isSelectiveArea(power) || (!attack.isDmg && !attack.isAffliction)) return;
  const combat = game.combat;
  const rollMode = game.settings.get('core','rollMode');
  if (!combat?.round || combat.combatant?.token?.uuid !== source.document.uuid || rollMode === 'selfroll' ||
      !game.users.activeGM || canvas.scene !== scene) {
    ui.notifications.info('Resolve the lingering Cloud manually. Automatic repetition needs the caster’s combat turn, an active GM, and a roll mode shared with the GM.');
    return;
  }
  const {x,y} = area.origin;
  const content = await foundry.applications.handlebars.renderTemplate(
    'systems/mutants-and-masterminds-3e/templates/roll/std.html', {
      flavor: 'Lingering Cloud',
      text: 'Cloud scheduled for '+source.name+'’s next turn.'
    });
  await ChatMessage.create({
    speaker:ChatMessage.getSpeaker({actor,token:source.document}),
    whisper:ChatMessage.getWhisperRecipients('GM').map(user => user.id),
    content,
    flags:{[ID]:{[key]:{combat:combat.id,round:combat.round+1,combatant:combat.combatant.id,scene:scene.id,
      source:source.id,x,y,radius:area.length,rollMode,attack,strategy,status:'scheduled'}}}
  });
}

async function repeatCloud(message,state,scene) {
  const source = canvas.tokens.get(state.source);
  const author = message.author;
  if (!source || !author || !owner(source.actor,author) ||
      ![state.x,state.y,state.radius].every(Number.isFinite) || state.radius <= 0) {
    await message.update({[`flags.${ID}.${key}.status`]:'cancelled'});
    return;
  }
  const outline = new PIXI.Circle(state.x,state.y,state.radius);
  const targets = eligibleAreaTargets(source,outline);
  // Claim the repetition before posting cards. The GM can finish manually if interrupted.
  await message.update({[`flags.${ID}.${key}.status`]:'resolving'});
  for (const target of targets) {
    if (canvas.scene !== scene) throw Error('The scene changed during Cloud repetition. Review the existing cards.');
    const attack = {...state.attack,label:(state.attack.label || 'Cloud')+' · lingering Cloud'};
    await targetedAttack(source.actor,attack.label,undefined,{attaque:attack,strategie:state.strategy},target.id,
      {area:true,rollMode:state.rollMode});
  }
  await message.update({[`flags.${ID}.${key}.status`]:'done'});
}

function checkClouds(combat,turn) {
  if (!combat || !turn?.round || !game.user.isGM || game.users.activeGM?.id !== game.user.id ||
      game.settings.get(ID,setting) !== true) return;
  const scene = canvas.scene;
  for (const message of game.messages) {
    const state = message.flags?.[ID]?.[key];
    if (state?.status !== 'scheduled' || state.combat !== combat.id || state.round !== turn.round ||
        state.combatant !== turn.combatantId || pending.has(message.id)) continue;
    if (state.scene !== scene?.id) {
      ui.notifications.info('Open the Cloud’s scene during the caster’s turn to resolve the lingering Area.');
      continue;
    }
    pending.add(message.id);
    void repeatCloud(message,state,scene).catch(error => ui.notifications.warn(error.message))
      .finally(() => pending.delete(message.id));
  }
}

export function registerCloudEffects() {
  Hooks.on('combatTurnChange',(combat,prior,current) => {
    if (!prior?.round || current.round > prior.round ||
        (current.round === prior.round && current.turn > prior.turn)) checkClouds(combat,current);
  });
  Hooks.on('canvasReady',() => {
    const combat = game.combat;
    if (combat?.combatant) checkClouds(combat,{round:combat.round,combatantId:combat.combatant.id});
  });
}
