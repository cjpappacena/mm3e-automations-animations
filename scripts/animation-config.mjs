import {supportsFoundry, supportsSequencer} from './compatibility.mjs';
import {naturalDuration} from './animation-duration.mjs';
import {bindTintControls, tintControls} from './animation-tint.mjs';
import {animationSettings, playAreaAnimation, playSingleAnimation} from './animation-playback.mjs';
import {browseAnimation} from './animation-browser.mjs';
import {eligibleAreaTargets} from './area-powers.mjs';
import {hasTargetedPlayback, playRecipientVisual, recipientToken} from './recipient-visuals.mjs';

export async function configureAnimation({title, initial = {}, save, exportScript, originActor, power, singleOnly = false, macroName = ''}) {
  initial=animationSettings(initial);
  const targeted=hasTargetedPlayback(originActor,power);
  const fail = message => {throw new Error(message);};
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const canCreateEffects = () => game.user.isGM || Number(game.user.role) > Number(game.settings.get('sequencer','permissions-effect-create'));
  function requireDatabase() {
    if (!supportsFoundry(game.version)) fail('This preview requires Foundry 13 or 14.');
    const sequencer = game.modules.get('sequencer');
    if (!sequencer?.active || !supportsSequencer(sequencer.version) || typeof Sequence !== 'function' || !globalThis.Sequencer?.Database) {
      fail('This preview requires active Sequencer 4.3.x and its loaded database.');
    }
  }
  function requireEnvironment() {
    requireDatabase();
    if (!canvas.ready || !canvas.scene) fail('Open a scene before previewing an animation.');
    if (!canCreateEffects()) fail('Your Sequencer role does not allow creating effects. Ask the GM to enable effect creation for your player role.');
    if (game.settings.get('sequencer','effectsEnabled') === false) fail('Enable Sequencer visual effects in your client settings before previewing.');
  }
  function getTokens(origin=null) {
    let source;
    if (origin) {
      if (canvas.scene.id!==origin.sceneId) fail('The origin scene changed. Close and reopen this dialog.');
      source=canvas.tokens.placeables.find(token=>token.document.uuid===origin.source.document.uuid);
      if (!source || source.document!==origin.source.document) fail('The original token is no longer available. Close and reopen this dialog.');
    } else {
      const selected=canvas.tokens.controlled;
      if (selected.length!==1) fail('Select exactly one origin token. No target is required.');
      source=selected[0];
    }
    if (!source.actor?.testUserPermission(game.user,CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) fail('You need ownership of the selected origin token’s actor.');
    if (source.document.parent?.id!==canvas.scene.id) fail('The origin must be on the current scene.');
    return {source,sceneId:canvas.scene.id,scene:canvas.scene};
  }
  function requireFeet() {
    const units=String(canvas.scene.grid.units ?? '').trim().toLowerCase();
    if (!['ft','ft.','feet','foot'].includes(units)) fail('This prototype needs scene grid distance units set to feet (ft).');
    if (!(Number(canvas.scene.grid.size)>0 && Number(canvas.scene.grid.distance)>0)) fail('The scene needs a valid grid size and distance.');
  }
  const getPaths = () => {
    const paths = Sequencer.Database.publicFlattenedSimpleEntries;
    if (!Array.isArray(paths)) fail('The public Sequencer database is not ready. Try again after the world finishes loading.');
    return [...new Set(paths.filter(p => typeof p === 'string' && p.length))];
  };
  function visualEntry(path) {
    const value = Sequencer.Database.getEntry(path,{softFail:true});
    const files = (Array.isArray(value) ? value : [value]).flatMap(entry => {
      if (typeof entry === 'string') return [entry];
      return typeof entry?.getAllFiles === 'function' ? entry.getAllFiles() : [];
    }).flat(Infinity).filter(f => typeof f === 'string');
    // All visual entries are allowed, even if stretching them looks odd. Only audio-only entries are excluded.
    return files.some(file => !/\.(ogg|oga|mp3|wav|flac|aac|m4a|opus)(?:[?#].*)?$/i.test(file));
  }
  const RANGE=100;
  const effectName=`mm3e-area-preview-${foundry.utils.randomID()}`;
  let effectSceneId=null;
  let aimingOutline=null;
  let outline=null, closed=false, teardownHook=null;
  function clearTemplate() {
    if (outline) {outline.parent?.removeChild(outline);outline.destroy();outline=null;}
  }
  async function clearArea() {
    clearTemplate();clearAim();
    if (effectSceneId!==null) await Sequencer.EffectManager.endEffects({name:effectName,sceneId:effectSceneId});
  }
  function cleanup() {return clearArea().catch(error=>{console.error('MM3e area cleanup',error);ui.notifications.warn('Could not clear this area preview. End it in Sequencer Effect Manager: '+effectName);});}
  function showTemplate(point,scene,radiusFeet) {
    clearTemplate();
    const radius=radiusFeet/Number(scene.grid.distance)*Number(scene.grid.size);
    outline=new PIXI.Graphics();
    outline.lineStyle(3,0x33ccff,1).drawCircle(point.x,point.y,radius);
    outline.eventMode='none';
    canvas.stage.addChild(outline);
  }
  function clearAim() {
    if (aimingOutline) {aimingOutline.parent?.removeChild(aimingOutline);aimingOutline.destroy();aimingOutline=null;}
  }
  function lineGeometry(source,point,scene,type='line') {
    const start={x:source.center.x,y:source.center.y};
    if (![start.x,start.y,point?.x,point?.y].every(Number.isFinite)) fail('The placement coordinates are unavailable.');
    const dx=point.x-start.x,dy=point.y-start.y,d=Math.hypot(dx,dy);
    if (d<1e-6) return null;
    const pixelsPerFoot=Number(scene.grid.size)/Number(scene.grid.distance);
    const length=(type==='cone' ? 60 : 30)*pixelsPerFoot,width=(type==='cone' ? 60 : 6)*pixelsPerFoot,ux=dx/d,uy=dy/d;
    const end={x:start.x+ux*length,y:start.y+uy*length},nx=-uy*width/2,ny=ux*width/2;
    return {start,end,length,width,corners:type==='cone'
      ? [start.x,start.y,end.x+nx,end.y+ny,end.x-nx,end.y-ny]
      : [start.x+nx,start.y+ny,end.x+nx,end.y+ny,end.x-nx,end.y-ny,start.x-nx,start.y-ny]};
  }
  function drawLine(graphic,line) {
    graphic.clear().lineStyle(3,0x33ccff,1).drawPolygon(line.corners);
    graphic.eventMode='none';
    return graphic;
  }
  function showLine(line) {
    clearTemplate();outline=drawLine(new PIXI.Graphics(),line);canvas.stage.addChild(outline);
  }
  function validatePoint(point,source,scene) {
    if (![point?.x,point?.y,source.center?.x,source.center?.y].every(Number.isFinite)) fail('The placement coordinates are unavailable.');
    const distance=canvas.grid.measurePath([source.center,point]).cost;
    if (!Number.isFinite(distance)) fail('The scene distance measurement is unavailable.');
    if (distance>RANGE+1e-6) fail('Place the circle center within 100 feet of the origin token center.');
  }


  try {
    requireDatabase();
    if (typeof Sequencer.EffectManager?.endEffects!=='function') fail('Sequencer effect cleanup is unavailable.');
    const animations = getPaths().filter(path => {try {return visualEntry(path);}catch {return false;}}).sort((a,b)=>a.localeCompare(b));
    if (!animations.length) fail('No public visual entries are registered in your Sequencer database. Enable an animation library and try again.');
    const areaSlot=initial.shape==='single' ? null : initial.hit;
    const effectSlot=initial.shape==='single' ? initial.hit : initial.target;
    const selected = {attack:initial.attack?.path ?? '',hit:areaSlot?.path ?? '',target:effectSlot?.path ?? ''};
    let busy = false;
    const bound = new WeakSet();
    const picker = (prefix,title,options) => `<section style="display:grid;gap:8px;width:100%;min-width:0;max-width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--color-border-light-primary,#888);">
      <h3 style="margin:0;">${title}</h3>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;">
        <label style="display:block;width:100%;">Duration (ms)<input data-field="${prefix}duration" type="number" value="1000" min="1" step="1" style="display:block;width:100%;box-sizing:border-box;"></label>
        <label style="display:block;width:100%;">Scale<input data-field="${prefix}scale" type="number" value="1.0" min="0.01" max="10" step="any" style="display:block;width:100%;box-sizing:border-box;"></label>
        <label style="display:block;width:100%;">Opacity<input data-field="${prefix}opacity" type="number" value="1" min="0" max="1" step="any" style="display:block;width:100%;box-sizing:border-box;"></label>
      </div>
      ${tintControls(prefix)}
      <details><summary>Fades</summary>
        <label>Fade in (ms)<input data-field="${prefix}fade-in" type="number" min="0" step="1" value="0"></label>
        <label>Fade out (ms)<input data-field="${prefix}fade-out" type="number" min="0" step="1" value="0"></label>
      </details>
      <div data-field="${prefix}duration-info" style="font-size:0.85em;overflow-wrap:anywhere;">Choose a visual to read its duration; you can also enter one manually.</div>
      ${options}
      <div class="mm3e-picker-buttons"><button type="button" data-field="${prefix}browse">Browse animations</button>
        <button type="button" data-field="${prefix}clear">Clear selection</button></div>
      <div data-field="${prefix}selected" style="overflow-wrap:anywhere;font-size:0.9em;">None</div>
    </section>`;
    let playPreview, saveSettings;
    const browsers=new Set();
    const app = new foundry.applications.api.DialogV2({
      classes:['mm3e-animation-window'],form:{closeOnSubmit:false},
      window:{title},position:{width:660},
      content:`<div class="mm3e-basic-vfx" style="display:grid;gap:10px;width:100%;min-width:0;padding:2px;box-sizing:border-box;">
        <div data-field="scroll" style="display:grid;gap:10px;max-height:60vh;overflow-y:auto;min-height:0;padding:2px;">
        <label>Animation type<select data-field="area-type">${power ? '<option value="personal">Personal</option>' : ''}<option value="single">Single target</option><option value="burst">Burst — 30 ft radius</option><option value="cloud">Cloud — 15 ft radius</option><option value="cylinder">Cylinder — 30 ft radius</option><option value="line">Line — 6 ft wide × 30 ft long</option><option value="cone">Cone — 60 ft long × 60 ft far-edge width</option></select></label>
        <p>Select this character’s token on the tabletop before testing.</p>
        <p data-field="placement-help"></p>
        <label data-field="macro-options">Macro name<input data-field="macro-name" type="text" value="${escape(macroName)}"></label>
        <div data-field="cast-options">${picker('','Cast',`<div data-field="miss-options">
          <label><input data-field="go-wide" type="checkbox"> Go wide on miss</label>
          <label>Distance past target (ft)<input data-field="miss-distance" type="number" min="0" step="any"></label>
        </div>`)}</div>
        <label data-field="cast-timing"><span data-field="cast-timing-label">Cast → Effect</span> offset (ms)
          <input data-field="attack-offset" type="number" value="0" step="any">
          <small>Negative overlaps. Positive adds a pause.</small></label>
        <div data-field="area-options">${picker('hit-','Area',
          '<label><input data-field="persist-area" type="checkbox"> Persist Area</label>')}</div>
        <label data-field="area-timing">Area → Effect offset (ms)
          <input data-field="target-offset" type="number" value="0" step="any"></label>
        ${picker('target-','Effect','<label><input data-field="persist-hit" type="checkbox"> Persist Effect</label>')}
        <small>All stages are optional. Tabletop previews are visible only to you.</small>
        </div>
        <div data-field="status" role="status" aria-live="polite" style="min-height:1.4em;max-height:4.2em;overflow-y:auto;overflow-wrap:anywhere;"></div>
      </div>`,
      buttons:[{action:'save',label:'Save',callback:()=>saveSettings?.()},
        ...(exportScript ? [{action:'export',label:'Save as Macro',callback:()=>saveSettings?.(true)}] : []),
        {action:'clear',label:'Clear Effect',callback:()=>cleanup()},
        {action:'miss',label:'Test Miss',callback:()=>playPreview?.(false)},
        {action:'hit',label:'Test Hit',callback:()=>playPreview?.(true)},
        {action:'close',label:'Close',default:true,callback:(event,button,dialog)=>dialog.close()}]
    });
    teardownHook=Hooks.on('canvasTearDown',()=>{closed=true;cleanup();void app.close();});
    app.addEventListener('close',()=>{closed=true;for(const browser of browsers) void browser.close();cleanup();if(teardownHook!==null) Hooks.off('canvasTearDown',teardownHook);});
    app.addEventListener('render',()=> {
      const root = app.element.querySelector('.mm3e-basic-vfx');
      if (!root || bound.has(root)) return;
      bound.add(root);
      const field = name => root.querySelector(`[data-field="${name}"]`);
      const play=app.element.querySelector('button[data-action="hit"]'),miss=app.element.querySelector('button[data-action="clear"]'),status=field('status');
      const close=app.element.querySelector('button[data-action="close"]');
      const testMiss=app.element.querySelector('button[data-action="miss"]');
      testMiss.style.flex='1 1 0';
      if (play.parentElement===close.parentElement) {play.parentElement.style.display='flex';play.parentElement.style.flexWrap='wrap';play.parentElement.style.gap='8px';}
      play.style.flex=miss.style.flex=close.style.flex='1 1 0';
      const durationTasks={attack:Promise.resolve(),hit:Promise.resolve(),target:Promise.resolve()};
      const tintReaders={};
      const controls=['area-type','macro-name','persist-area','persist-hit','go-wide','miss-distance','attack-offset',
        'target-offset','browse','clear','duration','scale','hit-browse','hit-clear','hit-duration','hit-scale',
        'target-browse','target-clear','target-duration','target-scale','opacity','hit-opacity','target-opacity',
        ...['','hit-','target-'].flatMap(prefix=>[prefix+'fade-in',prefix+'fade-out'])];
      function refreshControls() {
        const shape=field('area-type').value;
        const single=shape==='single', personal=shape==='personal', area=!single && !personal;
        for (const name of controls) field(name).disabled=busy || (singleOnly && name==='area-type');
        for (const name of ['duration','scale','attack-offset']) field(name).disabled=busy || !selected.attack;
        field('hit-duration').disabled=busy || !selected.hit;
        field('hit-scale').disabled=busy || !selected.hit;
        field('target-duration').disabled=field('target-scale').disabled=busy || !selected.target;
        field('attack-offset').disabled=busy || !(selected.attack && ((area && selected.hit) || selected.target));
        field('target-offset').disabled=busy || !(selected.hit && selected.target);
        field('miss-distance').disabled=busy || !field('go-wide').checked;
        field('miss-options').style.display=single && !targeted ? '' : 'none';
        for (const key of ['cast-options','cast-timing','macro-options']) field(key).style.display=personal ? 'none' : '';
        for (const key of ['area-options','area-timing']) field(key).style.display=area ? '' : 'none';
        field('cast-timing-label').textContent=area && (selected.hit || !selected.target) ? 'Cast → Area' : 'Cast → Effect';
        field('placement-help').textContent=personal
          ? (power.system.portee==='personnelle' ? 'Personal range plays on the caster.' : 'This power’s range uses one targeted recipient.')
          : single ? 'Target one other token to preview.' : 'Choose a footprint on the tabletop to preview.';
        app.element.querySelector('[data-action="save"]').disabled=busy;
        const exportButton=app.element.querySelector('[data-action="export"]');
        if (exportButton) exportButton.disabled=busy;
        play.disabled=busy || !(selected.target || (!personal && selected.attack) || (area && selected.hit));
        miss.disabled=busy;
        play.textContent=single && !targeted ? 'Test Hit' : 'Play Animation';
        testMiss.style.display=single && !targeted ? '' : 'none';
        testMiss.disabled=busy || !single || !selected.attack;
      }
      field('go-wide').addEventListener('change',refreshControls);
      field('area-type').addEventListener('change',()=>{
        refreshControls();
      });
      function configurePicker(prefix,key,saved) {
        const label=field(prefix+'selected');
        tintReaders[prefix]=bindTintControls(root,prefix,saved?.tint);
        field(prefix+'opacity').value=String(saved?.opacity ?? 1);
        field(prefix+'fade-in').value=String(saved?.fadeIn ?? 0);
        field(prefix+'fade-out').value=String(saved?.fadeOut ?? 0);
        const durationInput=field(prefix+'duration'),info=field(prefix+'duration-info');
        let request=0,edits=0;
        durationInput.addEventListener('input',()=>{edits++;});
        function populateDuration() {
          const ticket=++request,path=selected[key],editVersion=edits,previousValue=durationInput.value;
          if (!path) {info.textContent='Choose a visual to read its duration.';durationTasks[key]=Promise.resolve();return;}
          info.textContent='Reading file duration…';
          durationTasks[key]=naturalDuration(path).then(({ms,variants})=> {
            if (!root.isConnected || request!==ticket || selected[key]!==path) return;
            if (ms===null) {info.textContent='No fixed duration was available. Enter the duration manually.';return;}
            const keptManual=edits!==editVersion || durationInput.value!==previousValue;
            if (!keptManual) durationInput.value=String(ms);
            info.textContent=`File length: ${ms} ms.${keptManual ? ' Your entered duration was kept.' : ' Duration filled in; you can edit it.'}${variants ? ' Length is from one library variant.' : ''}`;
          });
        }
        function select(path) {
          selected[key]=path;
          label.textContent=path || 'None';
          populateDuration(); refreshControls();
        }
        field(prefix+'browse').onclick=()=>{
          const browser=browseAnimation(animations,selected[key],path=>{
            if (!closed && !busy) select(path);
          }, key==='target' ? 'Choose effect' : key==='hit' ? 'Choose area animation' : 'Choose cast animation');
          browsers.add(browser);
          browser.addEventListener('close',()=>browsers.delete(browser));
        };
        field(prefix+'clear').onclick=()=>select('');
        label.textContent=selected[key] || 'None';
        if (saved) {
          durationInput.value=saved.durationMs==null ? '' : String(saved.durationMs);
          field(prefix+'scale').value=String(saved.factor);
          info.textContent='Saved duration';
        }
      }
      function readSettings(prefix,label,personal) {
        const duration=field(prefix+'duration').value.trim();
        const durationMs=personal && !duration ? null : Number(duration),factor=Number(field(prefix+'scale').value);
        const opacityText=field(prefix+'opacity').value.trim(),opacity=Number(opacityText);
        const fadeIn=Number(field(prefix+'fade-in').value),fadeOut=Number(field(prefix+'fade-out').value);
        if (durationMs!==null && (!Number.isSafeInteger(durationMs) || durationMs<1)) fail(`${label}: enter a positive whole-number duration in milliseconds.`);
        if (!Number.isFinite(factor) || factor<0.01 || factor>10) fail(`${label}: enter a scale from 0.01 to 10. Use 1.0 for normal size.`);
        if (!opacityText || !Number.isFinite(opacity) || opacity<0 || opacity>1) fail(`${label}: enter an opacity from 0 to 1.`);
        if (![fadeIn,fadeOut].every(value=>Number.isSafeInteger(value) && value>=0))
          fail(`${label}: enter nonnegative whole-number fade times in milliseconds.`);
        return {durationMs,factor,opacity,fadeIn,fadeOut,tint:tintReaders[prefix]()};
      }
      function readConfiguration(isHit=true) {
        const shape=field('area-type').value;
        const single=shape==='single', personal=shape==='personal', area=!single && !personal;
        const slot=(key,prefix,label)=>selected[key] ? {path:selected[key],...readSettings(prefix,label,personal)} : null;
        const attack=personal ? null : slot('attack','','Cast');
        const effect=(!single || isHit) ? slot('target','target-','Effect') : null;
        const hit=single ? effect : area ? slot('hit','hit-','Area') : null;
        const target=single ? null : effect;
        const number=(key,label)=>{
          const value=field(key).value.trim();
          if (!value || !Number.isFinite(Number(value))) fail(`Enter a finite ${label}.`);
          return Number(value);
        };
        const goWide=field('go-wide').checked;
        const missDistance=single && !targeted && goWide ? number('miss-distance','miss distance') : 10;
        if (missDistance<0) fail('Miss distance must be zero or greater.');
        return {version:1,shape,attack,hit,target,goWide,missDistance,
          offset:attack && (hit || target) ? number('attack-offset','first timing offset') : 0,
          targetOffset:hit && target ? number('target-offset','target timing offset') : 0,
          persistHit:field('persist-hit').checked,persistArea:area && field('persist-area').checked};
      }
      async function preview(isHit=true) {
        if (busy || closed) return;
        let minimized=false;
        try {
          busy=true;refreshControls();status.textContent='Preparing preview…';
          await Promise.all(Object.values(durationTasks));
          if (closed || !root.isConnected) return;
          requireEnvironment();
          const context=getTokens();
          if (context.source.actor.uuid!==originActor.uuid) fail('Select the token for the character whose animation you are editing.');
          const current=context;
          const available=new Set(getPaths());
          const config=readConfiguration(isHit);
          const {attack,hit,target:targetEffect,shape:areaType}=config;
          if (!attack && !hit && !targetEffect) fail('Choose at least one visual.');
          for (const slot of [attack,hit,targetEffect]) if (slot && (!available.has(slot.path) || !visualEntry(slot.path))) fail('Choose an available visual, or clear its search field to disable it.');
          const active=()=>!closed && root.isConnected && canvas.scene?.id===context.sceneId;
          if (areaType==='personal') {
            const recipient=recipientToken(power,current.source);
            await clearArea();
            if (!active()) return;
            effectSceneId=current.sceneId;
            await playRecipientVisual(recipient,targetEffect,{name:effectName,local:true,persist:config.persistHit});
            if (active()) status.textContent='Effect preview complete.';
            return;
          }
          if (!['single','burst','cloud','cylinder','line','cone'].includes(areaType)) fail('Choose a valid area type.');
          if (areaType==='single') {
            if (!isHit && !attack) fail('Choose an attack animation to test a miss.');
            const targets=Array.from(game.user.targets);
            const target=targeted ? recipientToken(power,current.source) : targets[0];
            if (!targeted && (targets.length!==1 || target.document.parent?.id!==context.sceneId ||
                target.document.uuid===current.source.document.uuid)) fail('Target one other token on the origin scene.');
            if (isHit) await clearArea();
            if (closed || !root.isConnected) return;
            effectSceneId=current.sceneId;
            await playSingleAnimation(config,{source:current.source,target,result:{hit:isHit},
              local:true,effectName,active});
            if (active()) status.textContent=isHit ? 'Hit preview complete. Clear Effect removes persistent previews.' :
              config.goWide ? 'Miss preview complete.' : 'Miss visuals are disabled.';
            return;
          }
          requireFeet();
          if (typeof Sequencer.Crosshair?.show!=='function') fail('Sequencer crosshair placement is unavailable.');
          const isDirectional=areaType==='line' || areaType==='cone';
          const aimLabel=areaType==='cone' ? 'Cone: 60 ft long × 60 ft far-edge width' : 'Line: 30 ft long × 6 ft wide';
          const radiusFeet=areaType==='cloud' ? 15 : 30;
          status.textContent=isDirectional ? `Click a direction from the origin. ${aimLabel}. Right-click cancels.` : 'Place the circle within 100 ft. Right-click to cancel.';
          await app.minimize();minimized=true;
          const crosshairConfig={
            t:'circle',distance:isDirectional ? 0.1 : radiusFeet,distanceMin:isDirectional ? 0.1 : radiusFeet,distanceMax:isDirectional ? 0.1 : radiusFeet,
            lockDrag:true,lockManualRotation:true,
            label:{text:isDirectional ? aimLabel : `${radiusFeet} ft radius · 100 ft range`},
            location:isDirectional ? {} : {obj:current.source,limitMaxRange:RANGE,showRange:true,wallBehavior:Sequencer.Crosshair.PLACEMENT_RESTRICTIONS.ANYWHERE},
            borderColor:'#33ccff',fillAlpha:isDirectional ? 0 : 0.08
          };
          const updateAim=crosshair=> {
            if (!isDirectional || closed || canvas.scene?.id!==context.sceneId) return;
            const line=lineGeometry(current.source,{x:crosshair.document.x,y:crosshair.document.y},current.scene,areaType);
            if (!line) {clearAim();return;}
            if (!aimingOutline) {aimingOutline=new PIXI.Graphics();canvas.stage.addChild(aimingOutline);}
            drawLine(aimingOutline,line);
          };
          const callbacks=isDirectional ? {
            [Sequencer.Crosshair.CALLBACKS.SHOW]:updateAim,
            [Sequencer.Crosshair.CALLBACKS.MOVE]:updateAim
          } : {};
          const placed=await Sequencer.Crosshair.show(crosshairConfig,callbacks);
          clearAim();
          if (closed || !root.isConnected) return;
          if (!placed || placed.cancelled) {status.textContent='Placement canceled. No animation played.';return;}
          requireEnvironment();
          const fresh=getTokens(context);
          const point={x:placed.x,y:placed.y};
          const line=isDirectional ? lineGeometry(fresh.source,point,fresh.scene,areaType) : null;
          if (isDirectional && !line) fail('Click away from the origin token center to choose a line or cone direction.');
          if (!isDirectional) validatePoint(point,fresh.source,fresh.scene);
          await clearArea();
          if (closed || !root.isConnected) return;
          effectSceneId=fresh.sceneId;
          if (isDirectional) showLine(line);else showTemplate(point,fresh.scene,radiusFeet);
          await app.maximize();minimized=false;
          if (closed || !root.isConnected) return;
          const radius=radiusFeet/Number(fresh.scene.grid.distance)*Number(fresh.scene.grid.size);
          const area=line ? {origin:line.start,end:line.end,length:line.length,width:line.width} : {origin:point,length:radius};
          const footprint=line ? new PIXI.Polygon(line.corners) : new PIXI.Circle(point.x,point.y,radius);
          const targets=targetEffect ? eligibleAreaTargets(fresh.source,footprint) : [];
          status.textContent='Playing area preview…';
          await playAreaAnimation(config,{source:fresh.source,area,targets,local:true,effectName,active});
          if (!closed && root.isConnected) status.textContent='Preview complete. Area outline retained for comparison. Adjust settings and play again, or Clear Effect.';
        } catch (error) {
          console.error('MM3e ranged area preview',error);
          if (!closed && root.isConnected) status.textContent=error.message;
          ui.notifications.warn(error.message);
        } finally {
          clearAim();
          if (closed) cleanup();
          if (minimized && !closed) await app.maximize();
          busy=false;
          if (!closed && root.isConnected) refreshControls();
        }
      }
      // Selecting or filtering entries never plays anything; only the footer test buttons start a sequence.
      configurePicker('','attack',initial.attack);
      configurePicker('hit-','hit',areaSlot);
      configurePicker('target-','target',effectSlot);
      if (singleOnly) {
        field('area-type').value='single';
        field('area-type').disabled=true;
      } else field('area-type').value=initial.shape ?? (power?.system.portee==='personnelle' ? 'personal' : 'single');
      field('persist-area').checked=initial.persistArea;
      field('persist-hit').checked=initial.persistHit;
      field('go-wide').checked=initial.goWide;
      field('miss-distance').value=String(initial.missDistance);
      field('attack-offset').value=String(initial.offset ?? 0);
      field('target-offset').value=String(initial.targetOffset);
      refreshControls();
      playPreview=preview;
      saveSettings=async(copy=false)=>{
        if (busy || closed) return;
        try {
          busy=true; refreshControls();
          await Promise.all(Object.values(durationTasks));
          if (closed) return;
          const config=readConfiguration();
          const name=field('macro-name').value.trim();
          if (config.shape!=='personal' && !name) fail('Enter a name for the animation macro.');
          if (copy) {
            const macro=await exportScript(name || macroName,config);
            status.textContent=`Created ${macro.name} in ${macro.folder?.name ?? 'the selected folder'}. Assign it to use the script copy.`;
          } else {
            await save(config,name);
            await app.close();
          }
        } catch(error) {status.textContent=error.message;ui.notifications.warn(error.message);}
        finally {busy=false; if (!closed) refreshControls();}
      };
      root.addEventListener('keydown',event=> {
        if (event.key==='Enter' && ['INPUT','SELECT'].includes(event.target.tagName)) {
          event.preventDefault();event.stopPropagation();
        }
      });
    });
    await app.render({force:true});
  } catch (error) {
    console.error('MM3e ranged area preview',error);
    ui.notifications.warn(error.message);
  }
}
