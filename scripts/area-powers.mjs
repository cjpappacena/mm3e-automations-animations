/** Handles Area placement and target selection for combat and power visuals. */
import {animationConfig} from './animation-macros.mjs';
import {playAreaAnimation} from './animation-playback.mjs';
import {feetPerSceneUnit} from './scene-units.mjs';

const ID = 'mm3e-automations-animations';
const shapes = ['burst','cloud','cylinder','line','cone'];
const normalized = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const extras = power => Object.values(power?.system?.extras ?? {}).map(extra => normalized(extra.name));
const areaExtra = name => /\b(area|zone)\b/.test(name);
export const isAreaPower = power => extras(power).some(areaExtra);
export const isSelectiveArea = power => extras(power).some(name=>/\b(selective|selectif)\b/.test(name));
export function isAreaAttack(actor, attack) {
  const power = actor?.items?.get(attack?.links?.pwr);
  return !!power && (!!attack.area?.has || isAreaPower(power));
}

export function areaShape(power, config) {
  const name = extras(power).filter(name => areaExtra(name) ||
    /^(burst|explosion|cloud|nuage|cylinder|cylindre|line|ligne|cone)$/.test(name)).join(' ');
  if (/\b(cone)\b/.test(name)) return 'cone';
  if (/\b(line|ligne)\b/.test(name)) return 'line';
  if (/\b(cloud|nuage)\b/.test(name)) return 'cloud';
  if (/\b(cylinder|cylindre)\b/.test(name)) return 'cylinder';
  if (/\b(burst|explosion)\b/.test(name)) return 'burst';
  return shapes.includes(config?.shape) ? config.shape : 'burst';
}

function geometry(shape, origin, aim, scale) {
  const directional = shape === 'line' || shape === 'cone';
  const length = (shape === 'cone' ? 60 : shape === 'cloud' ? 15 : 30) * scale;
  if (!directional) return {origin, length, footprint:new PIXI.Circle(origin.x,origin.y,length)};
  const angle = Math.atan2(aim.y-origin.y,aim.x-origin.x);
  const c = Math.cos(angle), s = Math.sin(angle), width = (shape === 'cone' ? 60 : 6) * scale;
  const end = {x:origin.x+length*c,y:origin.y+length*s}, nx=-s*width/2, ny=c*width/2;
  const points = shape === 'cone' ? [origin.x,origin.y] : [origin.x+nx,origin.y+ny];
  points.push(end.x+nx,end.y+ny,end.x-nx,end.y-ny);
  if (shape === 'line') points.push(origin.x-nx,origin.y-ny);
  return {origin,end,length,width,footprint:new PIXI.Polygon(points)};
}

export function eligibleAreaTargets(source, outline) {
  return canvas.tokens.placeables.filter(token => {
    if (token === source || !token.actor || (!game.user.isGM && !token.isVisible)) return false;
    const cells = token.document.getOccupiedGridSpaceOffsets();
    const points = cells.length ? cells.map(cell => canvas.grid.getCenterPoint(cell)) : [token.center];
    return points.some(p => outline.contains(p.x,p.y));
  });
}

async function pickSelectiveTargets(source, footprint, valid, includeSource = false) {
  const selected = new Set();
  const visible = token => token.actor && (game.user.isGM || token.isVisible);
  const allowed = token => canvas.tokens.get(token.id) === token && (includeSource || token !== source) &&
    visible(token) && footprint.contains(token.center.x, token.center.y);

  const panel = document.createElement('section');
  panel.className = 'mm3e-selective-targets';
  const help = document.createElement('span');
  help.textContent = 'Selective area: click tokens to add or remove them.';
  const apply = document.createElement('button');
  const cancel = document.createElement('button');
  apply.type = cancel.type = 'button';
  cancel.textContent = 'Cancel';
  panel.append(help, apply, cancel);
  const marks = new PIXI.Graphics();
  marks.eventMode = 'none';
  const events = new AbortController();
  const opts = {capture:true, signal:events.signal};
  const hooks = [];

  function redraw() {
    if (!valid() || marks.destroyed) return;
    marks.clear().lineStyle(3, 0xffdd55, 1);
    for (const token of selected) {
      if (!allowed(token)) {selected.delete(token); continue;}
      marks.drawRect(token.x, token.y, token.w, token.h);
    }
    apply.textContent = 'Apply (' + selected.size + ')';
  }
  try {
    canvas.stage.addChild(marks);
    document.body.append(panel);
    redraw();
    return await new Promise((resolve, reject) => {
      function finish(commit) {
        resolve(commit && valid() ? [...selected].filter(allowed) : null);
      }
      function stop(event) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      apply.addEventListener('click', () => finish(true), opts);
      cancel.addEventListener('click', () => finish(false), opts);
      window.addEventListener('keydown', event => {
        if (event.key === 'Escape') {stop(event); finish(false);}
      }, opts);
      canvas.app.view.addEventListener('pointerdown', event => {
        if (event.button !== 0) return;
        stop(event);
        try {
          if (!valid()) {finish(false); return;}
          const point = canvas.canvasCoordinatesFromClient({x:event.clientX, y:event.clientY});
          const underPointer = token => visible(token) &&
            token.getShape().contains(point.x - token.x, point.y - token.y);
          const hovered = canvas.tokens.hover;
          const token = hovered && underPointer(hovered) ? hovered :
            canvas.tokens.placeables.findLast(underPointer);
          if (!token || !allowed(token)) {
            ui.notifications.warn('Invalid target. Choose another token whose center is inside the template.');
            return;
          }
          if (selected.has(token)) selected.delete(token);
          else selected.add(token);
          redraw();
        } catch (error) {reject(error);}
      }, opts);
      hooks.push(['canvasTearDown', Hooks.once('canvasTearDown', () => finish(false))]);
      hooks.push(['refreshToken', Hooks.on('refreshToken', token => {if (selected.has(token)) redraw();})]);
      hooks.push(['deleteToken', Hooks.on('deleteToken', doc => {
        if (doc === source.document) finish(false);
        else {
          for (const token of selected) if (token.document === doc) selected.delete(token);
          redraw();
        }
      })]);
    });
  } finally {
    events.abort();
    for (const [name, id] of hooks) Hooks.off(name, id);
    panel.remove();
    if (!marks.destroyed) {marks.parent?.removeChild(marks); marks.destroy();}
  }
}

let placing = false;
async function placement(source, power, shape, graphic) {
  const scene = canvas.scene;
  const feetPerUnit = feetPerSceneUnit(scene.grid.units);
  if (!feetPerUnit || !(scene.grid.distance > 0)) throw Error('Area placement needs a scene measured in feet or meters.');
  const scale = scene.grid.size / (scene.grid.distance * feetPerUnit);
  const directional = shape === 'line' || shape === 'cone';
  const close = ['contact','personnelle'].includes(power?.system.portee);
  let placedOrigin = null;
  let pointer = {...source.center};
  let direction = {x:1,y:0};
  const view = canvas.app.view;
  const originAt = point => close ? {...source.center} : placedOrigin ?? point;
  const draw = point => {
    pointer = point;
    const origin = originAt(point);
    const dx = point.x-origin.x, dy = point.y-origin.y;
    if (directional && Math.hypot(dx,dy) >= 1) direction = {x:dx,y:dy};
    const aim = {x:origin.x+direction.x, y:origin.y+direction.y};
    const area = geometry(shape, origin, aim, scale);
    graphic.clear().lineStyle(3,0x33ccff,1).beginFill(0x33ccff,0.16).drawShape(area.footprint).endFill();
    if (directional) graphic.beginFill(0x33ccff,1).drawCircle(origin.x,origin.y,3).endFill();
    return area;
  };
  draw(pointer);
  ui.notifications.info(close ? (directional ? 'Move the pointer to swivel the '+shape+' around the caster. Click to place. Escape cancels.' : 'Click to confirm the area around the caster. Escape cancels.')
    : (directional ? 'Click the origin, then click to aim. Escape cancels.' : 'Click to place the area. Escape cancels.'));
  const events = new AbortController();
  let teardown, refresh;
  try {
    return await new Promise((resolve,reject) => {
      const opts = {capture:true,signal:events.signal};
      const point = e => canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY});
      const cancel = e => {e.preventDefault();e.stopImmediatePropagation();resolve(null);};
      teardown = Hooks.once('canvasTearDown',()=>resolve(null));
      if (close) refresh = Hooks.on('refreshToken',token=>{
        if (token===source) {try {draw(pointer);} catch (err) {reject(err);}}
      });
      window.addEventListener('keydown',e=>{if(e.key==='Escape') cancel(e);},opts);
      view.addEventListener('contextmenu',cancel,opts);
      view.addEventListener('pointermove',e=>{try {draw(point(e));} catch (err) {reject(err);}},opts);
      view.addEventListener('pointerdown',e=>{
        e.stopImmediatePropagation();e.preventDefault();
        if (e.button===2) return resolve(null);
        if (e.button!==0) return;
        try {
          const p = point(e);
          if (!close && !placedOrigin && power?.system.portee === 'distance') {
            const range = game.modules.get(ID).api.range.measure(source.actor,power,source,{center:p,document:{parent:scene}});
            if (range.penalty===null) {ui.notifications.warn('Area origin is out of range. Choose a closer point.');return;}
          }
          if (directional && !close && !placedOrigin) {placedOrigin=p;draw(p);return;}
          const origin = originAt(p);
          if (directional && Math.hypot(p.x-origin.x,p.y-origin.y)<1) {
            ui.notifications.info('Click away from the origin to choose a direction.');
            return;
          }
          resolve(draw(p));
        } catch(err) {reject(err);}
      },opts);
    });
  } finally {
    events.abort();
    if(teardown!==undefined) Hooks.off('canvasTearDown',teardown);
    if(refresh!==undefined) Hooks.off('refreshToken',refresh);
  }
}

/**
 * Collect one footprint from the source canvas Token, then choose targets within it.
 * Confirmation sets the user's targets and returns their IDs with the geometry and visual config.
 * Reject an invalid source before placement. Cancellation or a scene change during placement
 * returns null. Always clean up the preview graphic.
 */
export async function selectArea(actor,source,power,attack,visualConfig,{confirmTargets=false,includeSource=false}={}) {
  if (placing) throw Error('Finish placing the current area first.');
  const scene = canvas.scene;
  const valid = () => scene===canvas.scene && source && canvas.tokens.get(source.id)===source &&
    source.actor===actor && actor.isOwner;
  if (!valid()) throw Error('Select the attacking token on this scene.');
  const powerVisual = power?.flags?.[ID]?.visual;
  const record = actor.flags?.[ID]?.attackVisuals?.[attack._id] ?? powerVisual;
  const config = visualConfig ?? animationConfig(record);
  const shape = areaShape(power,shapes.includes(config?.shape) ? config : animationConfig(powerVisual));
  const graphic = new PIXI.Graphics();
  graphic.eventMode='none';
  canvas.stage.addChild(graphic);
  placing = true;
  try {
    const area = await placement(source,power,shape,graphic);
    if (!area || !valid()) return null;
    const selective = isSelectiveArea(power);
    const targets = selective || confirmTargets ? await pickSelectiveTargets(source,area.footprint,valid,includeSource) : eligibleAreaTargets(source,area.footprint);
    if (!targets || !valid()) return null;
    const targetTokenIds=targets.map(t=>t.id);
    canvas.tokens.setTargets(targetTokenIds);
    if (!targetTokenIds.length) ui.notifications.info('No targets in the selected area.');
    return {ids:targetTokenIds,area,config};
  } finally {
    placing=false;
    if (!graphic.destroyed) {graphic.parent?.removeChild(graphic);graphic.destroy();}
  }
}

export async function playArea(source,attackId,{area,config,ids},active) {
  if (!config?.attack && !config?.hit && !config?.target) return;
  if (!game.modules.get('sequencer')?.active || typeof Sequence!=='function') return;
  const targets=ids.map(id=>canvas.tokens.get(id)).filter(Boolean);
  await playAreaAnimation(config,{source,attackId,area,targets,active});
}
