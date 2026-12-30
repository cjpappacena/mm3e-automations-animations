import {isAreaAttack} from './area-powers.mjs';
import {playAreaAnimation, playSingleAnimation} from './animation-playback.mjs';
import {configureAnimation} from './animation-config.mjs';
import {dispatchRecipientVisual, hasTargetedPlayback, recipientEffectName, runTargetedVisual, runBeneficialArea,
  runPersonalVisual, playPowerVisual} from './recipient-visuals.mjs';
import {registerActivationVisuals} from './power-activation.mjs';
import {configureTravel, dispatchTravel, runTravel} from './travel-visuals.mjs';
import {animationChoices, animationConfig, animationMacro, exportAnimationMacro, saveAnimationMacro} from './animation-macros.mjs';

const ID='mm3e-automations-animations';
const error=e=>ui.notifications.error(e.message);
const owner=d=>d?.testUserPermission(game.user,CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER);
const attackData=(actor,id)=>game.mm3.getAtk(actor,id)?.data;
function flag(actor,id) {
  const own=actor.flags?.[ID]?.attackVisuals?.[id];
  if (own) return own;
  return actor.items?.get(attackData(actor,id)?.links?.pwr)?.flags?.[ID]?.visual;
}

async function stopPower(actor,token,power) {
  const manager = globalThis.Sequencer?.EffectManager;
  if (!manager || !token || token.actor !== actor || !canvas.scene) return;
  const sceneId = canvas.scene.id;
  const names = [recipientEffectName(token,power),['mm3e-area',sceneId,token.id,power.id].join('-')];
  for (const target of canvas.tokens.placeables) names.push(['mm3e-area-hit',sceneId,token.id,power.id,target.id].join('-'));
  await Promise.all(names.map(name => manager.endEffects({name,sceneId})));
}
async function edit(actor,doc,key,title,attackId) {
  if (!owner(doc)) throw Error('You need ownership to edit this animation.');
  const record=doc.getFlag(ID,key);
  const macros=animationChoices();
  const esc=foundry.utils.escapeHTML;
  const action=attackId ? attackData(actor,attackId) : null;
  const linked=!!action?.links?.pwr && actor.items.get(action.links.pwr)?.type==='pouvoir';
  const singleOnly=!!attackId && !linked;
  const choices=[...(linked?[['inherit','Use linked power']]:[]),['none','No animation'],['configure','Configure Animation'],
    ...(!attackId ? [['travel','Configure travel animation']] : [])];
  const fallback=linked ? 'inherit' : attackId ? 'none' : 'configure';
  const mode=record?.mode==='custom' ? record.macro : record?.mode==='recipient' ? 'configure'
    : record?.mode==='inherit' ? fallback : record?.mode ?? fallback;
  if (record?.mode==='custom' && !macros.some(([id])=>id===mode))
    choices.push([mode,'Keep current macro assignment']);
  const option=([value,label])=>'<option value="'+esc(value)+'" '+(value===mode?'selected':'')+'>'+esc(label)+'</option>';
  const groups=new Map();
  for (const [uuid,name,path] of macros) {
    if (!groups.has(path)) groups.set(path,[]);
    groups.get(path).push([uuid,name]);
  }
  const grouped=Array.from(groups,([path,entries])=>
    '<optgroup label="'+esc(path)+'">'+entries.map(option).join('')+'</optgroup>').join('');
  const validate=()=>{
    if (!owner(doc) || (attackId && !attackData(actor,attackId)) || (!attackId && !actor.items.get(doc.id)))
      throw Error('The sheet entry is no longer editable.');
  };
  const update=async value=>{
    validate();
    if (value===null) await doc.unsetFlag(ID,key);
    else await doc.setFlag(ID,key,{config:null,macro:null,storage:null,...value});
  };
  const dialog=new foundry.applications.api.DialogV2({
    classes:['mm3e-animation-window'],window:{title},
    content:'<label>Animation<select name="mode">'+choices.map(option).join('')+grouped+'</select></label>',
    buttons:[{action:'apply',label:'Continue',callback:async(event,button)=>{
      try {
        const next=button.form.elements.mode.value;
        if (next==='travel' && !attackId) {
          await configureTravel(doc,record?.mode==='travel' ? record.config : null,
            config=>update({mode:'travel',config}),config=>exportAnimationMacro(doc.name,config,true));
        } else if (next==='configure') {
          const current=animationMacro(record);
          const defaultName=attackId ? attackData(actor,attackId)?.label : doc.name;
          const old=record?.config;
          const initial=record?.mode==='recipient' && old ? {shape:'personal',persistHit:old.mode==='toggle',
            target:{path:old.path,factor:old.scale,durationMs:old.duration,opacity:old.opacity,
              fadeIn:old.fadeIn,fadeOut:old.fadeOut,tint:old.tint}} : animationConfig(record) ?? {};
          await configureAnimation({title,singleOnly,originActor:actor,power:attackId ? null : doc,initial,
            macroName:current?.flags?.[ID]?.animation ? current.name : defaultName,
            exportScript:(name,config)=>exportAnimationMacro(name,config,!attackId && hasTargetedPlayback(actor,doc)),
            save:async (config,macroName)=>{
              const checkAssignment=()=>{
                validate();
                const latest=doc.getFlag(ID,key);
                if (latest?.macro!==record?.macro || latest?.mode!==record?.mode)
                  throw Error('The animation assignment changed. Reopen the editor to save.');
                return latest;
              };
              checkAssignment();
              if (config.shape==='personal') {
                const slot=config.target;
                await update(slot ? {mode:'recipient',config:{mode:config.persistHit ? 'toggle' : 'once',
                  path:slot.path,scale:slot.factor,duration:slot.durationMs,opacity:slot.opacity,
                  fadeIn:slot.fadeIn,fadeOut:slot.fadeOut,tint:slot.tint}} : {mode:'none'});
                return;
              }
              await saveAnimationMacro({record,source:{uuid:doc.uuid,key},macroName,config,
                attach:async value=>{checkAssignment(); await update(value);}});
          }});
        } else if (next==='inherit' && linked) await update(null);
        else if (next==='none') await update({mode:'none'});
        else {
          if (next===mode && !macros.some(([uuid])=>uuid===next)) return;
          if (!animationChoices().some(([uuid])=>uuid===next)) throw Error('Choose a Script from the selected Power Macro Folder.');
          const macro=await fromUuid(next);
          if (macro?.type!=='script' || !macro.canExecute) throw Error('Choose an executable Script macro.');
          if (singleOnly && macro.flags?.[ID]?.animation && macro.flags[ID].animation.config?.shape!=='single')
            throw Error('Choose a single-target animation for this Action.');
          await update(macro.flags?.[ID]?.animation
            ? {mode:'configure',macro:next,storage:'macro'} : {mode:'custom',macro:next});
        }
      } catch(e) {error(e);}
    }},{action:'cancel',label:'Cancel',default:true}]
  });
  await dialog.render({force:true});
}

export function registerPowerVisuals() {
  const api=game.modules.get(ID).api;
  api.visuals={
    animationChoices,
    dispatchRecipient:dispatchRecipientVisual,
    stopPower,
    dispatchTravel,
    runTravel,
    runTargeted:runTargetedVisual,
    runBeneficialArea,
    runPersonal:runPersonalVisual,
    assignment(actor,id) {
      const record=flag(actor,id);
      if (record?.mode==='configure' && (animationConfig(record)?.shape!=='single' || isAreaAttack(actor,attackData(actor,id)) || !api.combat?.supportedAttack(attackData(actor,id),actor))) return undefined;
      return ['custom','configure'].includes(record?.mode) ? record.macro : undefined;
    },
    editAttack(actor,id) {
      if (!/^[\w-]+$/.test(id)) return;
      return edit(actor,actor,'attackVisuals.'+id,'Configure Animation - '+attackData(actor,id)?.label,id).catch(error);
    },
    playArea:playAreaAnimation,
    playSingle:playSingleAnimation,
    async run({actor,token,attackId}) {
      const config=animationConfig(flag(actor,attackId));
      if (!config || config.version!==1 || config.shape!=='single' || isAreaAttack(actor,attackData(actor,attackId)) || !api.combat.supportedAttack(attackData(actor,attackId),actor))
        throw Error('This runner requires a configured single-target attack.');
      if (canvas.tokens.controlled.length!==1 || canvas.tokens.controlled[0]!==token || token.actor!==actor) throw Error('Select the attacking token.');
      const worldActor = api.attacks.worldActor(actor,token);
      if (!worldActor) throw Error('The token has no world Actor.');
      await api.combat.runAttack({actorUuid:worldActor.uuid,attackId},
        context=>playSingleAnimation(config,{...context,attackId}));
    }
  };
  registerActivationVisuals(stopPower,playPowerVisual);
  Hooks.on('getItemSheetHeaderButtons',(sheet,buttons)=>{
    const item=sheet.item ?? sheet.object;
    if (item?.type==='pouvoir' && item.parent?.documentName==='Actor' && owner(item))
      buttons.unshift({label:'Configure Animation',class:'mm3e-edit-visual',icon:'fas fa-film',
        onclick:()=>edit(item.parent,item,'visual','Configure Animation - '+item.name).catch(error)});
  });
}

