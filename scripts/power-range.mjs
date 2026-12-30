import {feetPerSceneUnit} from './scene-units.mjs';

const ID = 'mm3e-automations-animations';

function boundaries(values) {
  const {short, medium, long} = values;
  if (![short, medium, long].every(Number.isFinite) || !(0 < short && short < medium && medium < long))
    throw Error('Enter positive, increasing short, medium and long distances in feet.');
  return values;
}

export function measureRange(actor, power, source, target) {
  const unrestricted = {distanceFeet:null, penalty:0};
  if (!power || power.system.portee === 'perception') return unrestricted;
  const rule = power.flags?.[ID]?.rangeRule;
  const mode = rule?.mode ?? (power.system.portee === 'distance' ? 'ranked-feet' : 'none');
  if (mode === 'none') return unrestricted;
  let limits;
  if (mode === 'custom') limits = boundaries(rule);
  else if (mode === 'ranked-feet') {
    const rank = power.system.special === 'dynamique' ? actor.system.pwr?.[power.id]?.cout?.rang : power.system.cout?.rang;
    if (!Number.isFinite(rank) || rank <= 0) throw Error('Standard range requires a positive power rank.');
    limits = {short:25*rank, medium:50*rank, long:100*rank};
  } else throw Error('Unknown range rule. Check Attack range on the power.');
  if (!source?.center || source.actor !== actor || !target?.center || source.document.parent !== canvas.scene || target.document.parent !== canvas.scene)
    throw Error('Select the attacking token and target a token on this scene to measure range.');
  const feetPerUnit = feetPerSceneUnit(canvas.scene.grid.units);
  if (!feetPerUnit) throw Error('Attack range needs a scene measured in feet or meters.');
  const distance = canvas.grid.measurePath([source.center,target.center]).distance;
  const distanceFeet = distance * feetPerUnit;
  if (!Number.isFinite(distance) || !Number.isFinite(distanceFeet) || distance < 0)
    throw Error('Could not measure attack range.');
  const within = limit => distanceFeet <= limit || (feetPerUnit !== 1 &&
    distanceFeet - limit <= Number.EPSILON * limit * 4);
  const penalty = within(limits.short) ? 0 : within(limits.medium) ? -2 : within(limits.long) ? -5 : null;
  return {distanceFeet,penalty};
}

async function editRange(power) {
  const rule = power.flags?.[ID]?.rangeRule ?? {};
  const perception = power.system.portee === 'perception';
  const esc = foundry.utils.escapeHTML;
  const modes = [['auto','Use power range'],['ranked-feet','Standard ranked range'],['custom','Custom range bands'],['none','No automatic penalty']];
  const fields = ['short','medium','long'].map((key,i)=>
    '<label>'+['Short (0)','Medium (−2)','Long (−5)'][i]+' maximum, ft<input type="number" step="any" name="'+key+'" value="'+(Number.isFinite(rule[key])?rule[key]:'')+'"></label>').join('');
  const dialog = new foundry.applications.api.DialogV2({
    window:{title:'Attack range • '+power.name},
    content:perception ? '<p>This power has Perception range. Its attacks hit automatically. The target makes the configured resistance check.</p>' :
      '<label>Attack range rule<select name="mode">'+modes.map(([key,label])=>'<option value="'+key+'" '+((rule.mode??'auto')===key?'selected':'')+'>'+esc(label)+'</option>').join('')+
      '</select></label><p>Use power range applies standard bands to Ranged powers. Other native ranges have no automatic distance penalty.</p><fieldset data-bands>'+fields+'</fieldset>',
    buttons:[...perception?[]:[{action:'save',label:'Save',callback:async(e,b)=>{
      const form=b.form.elements, mode=form.mode.value;
      if (power.system.portee==='perception') return;
      if (mode==='auto') await power.unsetFlag(ID,'rangeRule');
      else {
        const value=mode==='custom' ? boundaries({mode,short:form.short.valueAsNumber,medium:form.medium.valueAsNumber,long:form.long.valueAsNumber}) : {mode};
        await power.setFlag(ID,'rangeRule',value);
      }
    }}],{action:'close',label:'Close',default:true}]
  });
  if (!perception) dialog.addEventListener('render',()=>{
    const select=dialog.element.querySelector('[name="mode"]');
    const refresh=()=>{dialog.element.querySelector('[data-bands]').hidden=select.value!=='custom';};
    select.onchange=refresh; refresh();
  });
  await dialog.render({force:true});
}

export function registerPowerRange() {
  game.modules.get(ID).api.range={measure:measureRange};
  Hooks.on('getItemSheetHeaderButtons',(sheet,buttons)=>{
    const power=sheet.item ?? sheet.object;
    if(power?.type==='pouvoir' && power.parent?.documentName==='Actor' && power.isOwner)
      buttons.unshift({label:'Attack range',class:'mm3e-power-range',icon:'fas fa-ruler',onclick:()=>editRange(power).catch(e=>ui.notifications.warn(e.message))});
  });
}
