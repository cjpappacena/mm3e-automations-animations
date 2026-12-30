import {browseAnimation} from './animation-browser.mjs';
import {applyVisualFades} from './animation-playback.mjs';
import {naturalDuration} from './animation-duration.mjs';
import {applyVisualTint, bindTintControls, tintControls} from './animation-tint.mjs';

const ID='mm3e-automations-animations';
const types={teleport:'Teleportation',leap:'Leaping',flight:'Flight',speed:'Super Speed'};
const stages={departure:'Departure / Takeoff',wake:'Wake',arrival:'Arrival / Landing'};
const pending=new Set();
const hasWake=type=>type==='flight' || type==='speed';

export async function configureTravel(power,initial,save,exportScript) {
  const paths=globalThis.Sequencer?.Database?.publicFlattenedSimpleEntries ?? [];
  const escape=foundry.utils.escapeHTML;
  const slots={};
  const durationTasks={}, tintReaders={};
  for (const key of Object.keys(stages)) slots[key]=initial?.[key]?.path ?? '';
  let browser, saving=false;
  const timing=(name,label)=>`<label>${label} offset (ms)<input name="${name}" type="number" step="1"
    value="${Number(initial?.[name] ?? 0)}"></label>`;
  const travelTime=`<label data-time>Travel time (ms)<input name="duration" type="number" min="1" step="1"
    value="${Number(initial?.duration || 1000)}"></label>`;
  const dialog=new foundry.applications.api.DialogV2({
    classes:['mm3e-animation-window'], window:{title:`Travel animation • ${power.name}`}, position:{width:610},
    form:{closeOnSubmit:false},
    content:`<label>Travel type <select name="type">${Object.entries(types).map(([key,label])=>
      `<option value="${key}" ${key===initial?.type ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      ${Object.entries(stages).map(([key,label])=>`<fieldset data-slot="${key}">
        <legend>${label}</legend>
        <div class="mm3e-picker-buttons"><button type="button" data-browse>Browse animations</button>
        <button type="button" data-clear>Clear selection</button></div>
        <p data-asset>${escape(slots[key] || 'None')}</p>
        <label>Duration (ms) <input name="${key}Duration" type="number" min="1" step="1"
          value="${initial?.[key]?.duration ?? ''}" placeholder="${key==='wake' ? 'Travel time' : 'Asset duration'}"></label>
        <label>Scale <input name="${key}Scale" type="number" min="0.01" max="10" step="any" value="${Number(initial?.[key]?.scale ?? 1)}"></label>
        <label>Opacity <input name="${key}Opacity" type="number" min="0" max="1" step="any" value="${Number(initial?.[key]?.opacity ?? 1)}"></label>
        ${tintControls(key)}
        <small data-duration-status></small>
        <details><summary>Fades</summary>
          <label>Fade in (ms)<input name="${key}FadeIn" type="number" min="0" step="1" value="${Number(initial?.[key]?.fadeIn ?? 0)}"></label>
          <label>Fade out (ms)<input name="${key}FadeOut" type="number" min="0" step="1" value="${initial?.[key]?.fadeOut ?? ''}"
            placeholder="${key==='wake' ? 'Automatic' : '0'}"></label>
        </details>
      </fieldset>${key==='departure' ? timing('departureOffset','Departure → Movement')+travelTime :
        key==='wake' ? timing('arrivalOffset','Movement → Arrival') : ''}`).join('')}
      <small>Negative offsets overlap stages. Positive offsets add a pause. A wake starts with movement and ends by arrival.</small>
      <p role="status" data-status></p>`,
    buttons:[{action:'save',label:'Save',callback:(_event,button)=>submit(button,save)},
      ...(exportScript ? [{action:'export',label:'Save as Macro',callback:(_event,button)=>submit(button,exportScript)}] : []),
      {action:'close',label:'Cancel',default:true,callback:()=>dialog.close()}]
  });
  async function submit(button,saveConfig) {
    if (saving) return;
    saving=true;
    button.disabled=true;
    try {
      await Promise.all(Object.values(durationTasks));
      const fields=button.form.elements;
      const type=fields.type.value, duration=fields.duration.valueAsNumber;
      if (!Object.hasOwn(types,type)) throw Error('Choose a travel type.');
      if (type!=='teleport' && (!Number.isSafeInteger(duration) || duration<1))
        throw Error('Enter a positive travel time in milliseconds.');
      const departureOffset=fields.departureOffset.valueAsNumber,arrivalOffset=fields.arrivalOffset.valueAsNumber;
      if (![departureOffset,arrivalOffset].every(Number.isSafeInteger)) throw Error('Enter whole-number offsets in milliseconds.');
      const config={type,duration:type==='teleport' ? 0 : duration,departureOffset,arrivalOffset};
      for (const key of Object.keys(stages)) {
        config[key]=null;
        if (!slots[key] || (key==='wake' && !hasWake(type))) continue;
        const scale=fields[key+'Scale'].valueAsNumber, opacity=fields[key+'Opacity'].valueAsNumber;
        if (!(scale>=0.01 && scale<=10) || !(opacity>=0 && opacity<=1))
          throw Error(`${stages[key]} needs a scale from 0.01 to 10 and an opacity from 0 to 1.`);
        const cueDuration=fields[key+'Duration'].value==='' ? null : fields[key+'Duration'].valueAsNumber;
        const fadeIn=Number(fields[key+'FadeIn'].value);
        const fadeOut=fields[key+'FadeOut'].value==='' ? null : fields[key+'FadeOut'].valueAsNumber;
        if (cueDuration!==null && (!Number.isSafeInteger(cueDuration) || cueDuration<1))
          throw Error(`${stages[key]} needs a positive whole-number duration in milliseconds.`);
        if (![fadeIn,fadeOut ?? 0].every(value=>Number.isSafeInteger(value) && value>=0))
          throw Error(`${stages[key]} needs nonnegative whole-number fade times in milliseconds.`);
        config[key]={path:slots[key],scale,opacity,duration:cueDuration,fadeIn,fadeOut,tint:tintReaders[key]()};
      }
      await saveConfig(config);
      await dialog.close();
    } catch (error) {
      dialog.element.querySelector('[data-status]').textContent=error.message;
    } finally {saving=false;button.disabled=false;}
  }
  dialog.addEventListener('render',()=>{
    const root=dialog.element, type=root.querySelector('select[name="type"]');
    const refresh=()=>{
      root.querySelector('[data-time]').style.display=type.value==='teleport' ? 'none' : '';
      root.querySelector('[data-slot="wake"]').style.display=hasWake(type.value) ? '' : 'none';
    };
    type.onchange=refresh;
    refresh();
    for (const key of Object.keys(stages)) {
      const slot=root.querySelector(`[data-slot="${key}"]`);
      tintReaders[key]=bindTintControls(slot,key,initial?.[key]?.tint);
      const duration=slot.querySelector(`[name="${key}Duration"]`);
      const status=slot.querySelector('[data-duration-status]');
      let generation=0, edits=0;
      duration.addEventListener('input',()=>edits++);
      const populate=path=>{
        const ticket=++generation, startedAt=edits;
        status.textContent=path ? 'Reading asset duration…' : '';
        durationTasks[key]=path ? naturalDuration(path).then(({ms,variants})=>{
          if (ticket!==generation || !slot.isConnected) return;
          if (startedAt===edits && ms!==null) duration.value=String(ms);
          status.textContent=ms===null ? 'No fixed duration was available.' :
            `Asset duration: ${ms} ms${variants ? ' (one library variant)' : ''}.`;
        }) : Promise.resolve();
      };
      const select=path=>{
        if (saving) return;
        slots[key]=path;
        slot.querySelector('[data-asset]').textContent=path || 'None';
        duration.value='';
        populate(path);
      };
      if (slots[key] && !duration.value) populate(slots[key]);
      slot.querySelector('[data-clear]').onclick=()=>select('');
      slot.querySelector('[data-browse]').onclick=()=>{
        if (!paths.length) return ui.notifications.warn('Enable an animation library to browse assets.');
        void browser?.close();
        browser=browseAnimation([...new Set(paths)].sort(),slots[key],select,`Choose ${stages[key]}`);
      };
    }
  });
  dialog.addEventListener('close',()=>void browser?.close());
  await dialog.render({force:true});
}

function visual(sequence,slot) {
  return applyVisualTint(sequence.effect().file(slot.path).scale(slot.scale).opacity(slot.opacity),slot);
}

async function playCue(slot,point,offset=0) {
  if (!slot) return;
  const sequence=new Sequence();
  const effect=visual(sequence,slot).atLocation(point);
  if (slot.duration!=null) effect.duration(slot.duration);
  applyVisualFades(effect,slot).waitUntilFinished(offset);
  await sequence.play();
}

export async function playTravel(token,config,valid) {
  const scene=token.document.parent;
  const start={x:token.center.x,y:token.center.y};
  const origin={x:token.document.x,y:token.document.y};
  const radius=Math.max(token.w,token.h)*scene.grid.distance/(2*canvas.grid.size);
  const placed=await Sequencer.Crosshair.show({
    t:'circle',distance:radius,distanceMin:radius,distanceMax:radius,
    lockDrag:true,lockManualRotation:true,gridHighlight:false,
    fillAlpha:0.08
  });
  if (!placed || placed.cancelled) return;
  const checkOrigin=()=>{
    if (!valid()) throw Error('The caster is no longer available on this scene or you cannot move it.');
    if (token.document.x!==origin.x || token.document.y!==origin.y)
      throw Error('The caster moved while travel was being prepared. Choose the destination again.');
  };
  checkOrigin();
  const destination={x:placed.x,y:placed.y};
  const end={x:origin.x+destination.x-start.x,y:origin.y+destination.y-start.y};
  if (![end.x,end.y].every(Number.isFinite) ||
      !canvas.dimensions.sceneRect.contains(end.x,end.y) ||
      !canvas.dimensions.sceneRect.contains(end.x+token.w-1,end.y+token.h-1))
    throw Error('Choose a destination where the token fits on the scene.');
  if (Math.hypot(end.x-origin.x,end.y-origin.y)<0.01) return;
  await playCue(config.departure,start,config.departureOffset ?? 0);
  checkOrigin();
  const movement=new Sequence();
  if (config.type==='leap') {
    const height=Math.min(canvas.grid.size*2,Math.hypot(end.x-origin.x,end.y-origin.y)/3);
    const waypoints=[0,0.25,0.5,0.75,1].map(p=>({
      x:origin.x+(end.x-origin.x)*p,
      y:origin.y+(end.y-origin.y)*p-4*height*p*(1-p)
    }));
    movement.motion().on(token)
      .moveTo(waypoints,{duration:config.duration,return:false})
      .scaleTo([1,1.1,1.2,1.1,1],{duration:config.duration,return:false})
      .waitUntilFinished();
    // Let the motion finish and release its sprite before moving the real token.
    movement.animation().on(token).teleportTo(end).waitUntilFinished();
  } else if (config.type==='teleport') {
    movement.animation().on(token).teleportTo(end).waitUntilFinished();
  } else {
    if (config.wake) {
      const duration=Math.min(config.wake.duration ?? config.duration,config.duration);
      const effect=visual(movement,config.wake).attachTo(token).duration(duration);
      applyVisualFades(effect,{fadeIn:config.wake.fadeIn,fadeOut:config.wake.fadeOut ?? Math.min(250,duration/3)});
    }
    movement.animation().on(token).moveTowards(end,{rotate:false}).duration(config.duration).waitUntilFinished();
  }
  const offset=config.arrivalOffset ?? 0;
  const wait=ms=>ms>0 ? new Promise(resolve=>setTimeout(resolve,ms)) : Promise.resolve();
  const arrive=async()=>{
    if (canvas.scene===scene && canvas.tokens.get(token.id)===token) await playCue(config.arrival,destination);
  };
  if (config.arrival && offset<0 && config.type!=='teleport') {
    await Promise.all([movement.play(),wait(Math.max(0,config.duration+offset)).then(arrive)]);
  } else {
    await movement.play();
    if (config.arrival) {await wait(offset);await arrive();}
  }
}

export function dispatchTravel(actor,token,power) {
  const record=power?.flags?.[ID]?.visual;
  if (record?.mode!=='travel') return false;
  void runTravel(record.config,{actor,token}).catch(error=>ui.notifications.warn(error.message));
  return true;
}

export async function runTravel(config,{actor,token,active}) {
  if (!config || !Object.hasOwn(types,config.type)) throw Error('Choose a travel type.');
  const scene=canvas.scene;
  const valid=()=>(!active || active()) && !!scene && canvas.scene===scene && !!actor && !!token && token.actor?.uuid===actor.uuid &&
    token.document.parent===scene && canvas.tokens.get(token.id)===token &&
    token.document.canUserModify(game.user,'update');
  if (!valid() || canvas.tokens.controlled.length!==1 || canvas.tokens.controlled[0]!==token)
    throw Error('Select the caster’s token and make sure you can move it.');
  const key=token.document.uuid;
  if (pending.has(key)) return;
  if (!game.modules.get('sequencer')?.active || !globalThis.Sequencer?.Crosshair?.show || typeof Sequence!=='function')
    throw Error('Enable Sequencer to animate travel.');
  pending.add(key);
  try { return await playTravel(token,config,valid); }
  finally { pending.delete(key); }
}
