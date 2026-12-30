import {missEndpoint} from './animation-geometry.mjs';
import {applyVisualTint} from './animation-tint.mjs';

export function animationSettings(config = {}) {
  const single = !config.shape || config.shape === 'single';
  return {
    ...config,
    goWide: config.goWide ?? true,
    missDistance: config.missDistance ?? 10,
    persistHit: config.persistHit ?? (single && !!config.persist),
    persistArea: config.persistArea ?? (!single && !!config.persist),
    targetOffset: config.targetOffset ?? 0
  };
}

function effect(sequence, slot, local) {
  const visual = sequence.effect().file(slot.path).duration(slot.durationMs).opacity(slot.opacity ?? 1);
  applyVisualFades(visual,slot);
  applyVisualTint(visual,slot);
  return local ? visual.locally() : visual;
}

export function applyVisualFades(visual,{fadeIn,fadeOut}) {
  if (fadeIn>0) visual.fadeIn(fadeIn);
  if (fadeOut>0) visual.fadeOut(fadeOut);
  return visual;
}

async function persistent(visual, {name, sceneId, local, target}) {
  if (!local) await Sequencer.EffectManager.endEffects({name,sceneId});
  if (target) visual.attachTo(target);
  visual.name(name).persist().temporary();
}

async function playStages(stages, active) {
  let start = 0;
  let previous;
  const playing = stages.filter(stage => stage.slot).map(stage => {
    if (previous) start += Math.max(0, previous.slot.durationMs + stage.offset);
    previous = stage;
    const ready = start ? new Promise(resolve => setTimeout(resolve,start)) : Promise.resolve();
    return ready.then(async ()=>{
      if (!active()) return;
      const sequence = new Sequence();
      await stage.build(sequence);
      if (active()) await sequence.play();
    });
  });
  const results = await Promise.allSettled(playing);
  const failure = results.find(result=>result.status==='rejected');
  if (failure) throw failure.reason;
}

export async function playSingleAnimation(config, {
  source,target,result,attackId,sceneId=canvas.scene?.id,local=false,effectName,active=()=>canvas.scene?.id===sceneId
}) {
  const {attack,hit,offset,goWide,missDistance,persistHit} = animationSettings(config);
  if (!result.hit && !goWide) return;
  const aim = attack ? (result.hit ? target : missEndpoint(source,target,missDistance)) : null;
  await playStages([
    {slot:attack,build:sequence=>effect(sequence,attack,local).atLocation(source).stretchTo(aim).scale(attack.factor)},
    {slot:result.hit && hit,offset:offset ?? 0,build:async sequence=>{
      const visual = effect(sequence,hit,local).scale(hit.factor);
      if (persistHit) await persistent(visual,{target,local,sceneId,
        name:effectName ?? ['mm3e-hit',sceneId,source.id,attackId,target.id].join('-')});
      else visual.atLocation(target);
    }}
  ],active);
}

export async function playAreaAnimation(config, {
  source,area,targets=[],attackId,sceneId=canvas.scene?.id,local=false,effectName,active=()=>canvas.scene?.id===sceneId
}) {
  const {attack,hit,target,offset,targetOffset,persistHit} = animationSettings(config);
  const persistArea = config.persistArea ?? !!config.persist;
  await playStages([
    {slot:attack,build:sequence=>{
      const visual = effect(sequence,attack,local).atLocation(area.end ? area.origin : source).scale(attack.factor);
      if (!area.end && (source.center.x!==area.origin.x || source.center.y!==area.origin.y))
        visual.stretchTo(area.origin);
    }},
    {slot:hit,offset:offset ?? 0,build:async sequence=>{
      const visual = effect(sequence,hit,local).atLocation(area.origin);
      if (area.end) visual.size({width:area.length,height:area.width*hit.factor}).stretchTo(area.end,{onlyX:true});
      else visual.size(2*area.length*hit.factor);
      if (persistArea) await persistent(visual,{local,sceneId,
        name:effectName ?? ['mm3e-area',sceneId,source.id,attackId].join('-')});
    }},
    {slot:targets.length && target,offset:hit ? targetOffset : offset ?? 0,build:async sequence=>{
      await Promise.all(targets.map(async token=>{
        const visual = effect(sequence,target,local).scale(target.factor);
        if (persistHit) await persistent(visual,{target:token,local,sceneId,
          name:effectName ?? ['mm3e-area-hit',sceneId,source.id,attackId,token.id].join('-')});
        else visual.atLocation(token);
      }));
    }}
  ],active);
}
