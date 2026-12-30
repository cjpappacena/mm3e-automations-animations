const ID = 'mm3e-automations-animations';
const defaultName = 'Power Animations';
const folderKey = 'powerMacroFolder';
const command = "return await game.modules.get('mm3e-automations-animations').api.visuals.run({actor, token, attackId});";

function roots() {
  return game.folders.filter(folder => folder.type === 'Macro' && !folder.folder)
    .sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

function selectedFolder() {
  const id = game.settings.get(ID,folderKey);
  return roots().find(folder => folder.id === id);
}

// Resolve existing assignments by UUID independently of the folder used for new choices.
let setup;
export async function setupMacroFolder() {
  if (!game.user?.isGM || game.users.activeGM?.id !== game.user.id) return;
  if (setup) return setup;
  setup = initializeFolder().finally(() => { setup = null; });
  return setup;
}

async function initializeFolder() {
  if (game.settings.get(ID,folderKey)) {
    if (!selectedFolder()) ui.notifications.warn('Choose a new top-level Power Macro Folder in Module Settings.');
    return;
  }
  const folders = roots();
  const folder = folders.find(f => f.flags?.[ID]?.animationFolder)
    ?? folders.find(f => f.name === 'MM3e Power Animations')
    ?? folders.find(f => f.name === defaultName)
    ?? await Folder.create({name:defaultName,type:'Macro',sorting:'a',flags:{[ID]:{animationFolder:true}}});
  if (folder && !game.settings.get(ID,folderKey)) await game.settings.set(ID,folderKey,folder.id);
}

export function registerMacroFolder() {
  game.settings.register(ID, folderKey, {scope:'world',type:String,default:'',config:false});
  // Build options on every open so newly created and renamed folders appear immediately.
  class PowerMacroFolder extends foundry.applications.api.DialogV2 {
    constructor() {
      const escape = foundry.utils.escapeHTML;
      const current = game.settings.get(ID,folderKey);
      const folders = roots();
      const options = folders.map(folder => {
        const duplicate = folders.some(other => other !== folder && other.name === folder.name);
        const label = duplicate ? folder.name+' ('+folder.id+')' : folder.name;
        return '<option value="'+escape(folder.id)+'" '+(folder.id===current?'selected':'')+'>'+escape(label)+'</option>';
      });
      super({
        window:{title:'Power Macro Folder'},
        content:'<label>Top-level Macro folder<select required name="root"><option value="">Choose a folder</option>'+
          options.join('')+'</select></label><p>Existing assignments stay in place. Create additional top-level folders in the Macros tab.</p>',
        buttons:[
          {action:'save',label:'Save',callback:async (_event,button) => {
            const id = button.form.elements.root.value;
            if (!game.user.isGM || !roots().some(folder => folder.id === id))
              return ui.notifications.warn('Choose an available top-level Macro folder.');
            await game.settings.set(ID,folderKey,id);
          }},
          {action:'cancel',label:'Cancel'}
        ]
      });
    }
  }
  game.settings.registerMenu(ID,folderKey+'Menu',{
    name:'Power Macro Folder',label:'Choose Folder',icon:'fas fa-folder',restricted:true,type:PowerMacroFolder,
    hint:'List Script macros from this folder and its subfolders. Save new animations and exported scripts here.'
  });
  Hooks.once('ready', () => setupMacroFolder().catch(error => ui.notifications.error('Power Macro Folder: '+error.message)));
}

async function ensureFolder() {
  if (!selectedFolder()) await setupMacroFolder();
  const folder = selectedFolder();
  if (!folder) throw Error('Ask the GM to select a top-level Power Macro Folder in Module Settings.');
  return folder;
}

export function animationChoices() {
  const root = selectedFolder();
  if (!root) return [];
  const choices = [];
  function visit(folder,path) {
    const macros = folder.contents.filter(m => m.type === 'script' && m.canExecute && !m.flags?.[ID]?.visualRunner);
    macros.sort((a,b) => a.name.localeCompare(b.name) || a.uuid.localeCompare(b.uuid));
    for (const macro of macros) choices.push([macro.uuid,macro.name,path]);
    const children = folder.getSubfolders(false).sort((a,b) => a.name.localeCompare(b.name));
    for (const child of children) visit(child,path+' / '+child.name);
  }
  visit(root,root.name);
  return choices;
}

export function animationMacro(record) {
  const id = /^Macro\.([^\.]+)$/.exec(record?.macro ?? '')?.[1];
  return id ? game.macros?.get(id) : undefined;
}

export function animationConfig(record) {
  if (record?.mode !== 'configure') return null;
  if (record.storage !== 'macro') return record.config ?? null;
  const macro = animationMacro(record);
  return macro?.canExecute ? macro.flags?.[ID]?.animation?.config ?? null : null;
}

export async function exportAnimationMacro(macroName, config, withoutAttack=false) {
  if (!Macro.canUserCreate(game.user)) throw Error('You need Foundry permission to create Script macros.');
  const folder = await ensureFolder();
  if (!folder) throw Error('The animation macro folder could not be created.');
  const settings = JSON.stringify(config,null,2);
  const targeted=config.shape==='single' && withoutAttack;
  const active = "typeof isActive === 'function' ? isActive : undefined";
  const travel=!!config.type && !config.shape;
  const powerScript = travel || config.shape==='personal' || targeted;
  const playback = travel ? `
// Prompt for the destination, then move the caster and play the travel stages.
return await api.visuals.runTravel(settings, {actor, token, active: ${active}});` : config.shape==='personal' ? `
// Play the effect on the caster. Use the power's normal controls for its mechanics.
return await api.visuals.runPersonal(settings, {token, power, active: ${active}});` : targeted ? `
// Play from the caster to the selected recipient. Resolve power mechanics separately.
return await api.visuals.runTargeted(settings, {token, power, active: ${active}});` : withoutAttack ? `
// Place the area and confirm recipients. Resolve power mechanics separately.
return await api.visuals.runBeneficialArea(settings, {actor, token, power, active: ${active}});` : config.shape === 'single' ? `
// runAttack validates the caster and target, measures range, and rolls once.
const worldActor = api.attacks.worldActor(actor, token);
if (!worldActor) throw Error('The token has no world Actor.');
return await api.combat.runAttack({actorUuid: worldActor.uuid, attackId}, async context => {
  const {source, target, distanceFeet, penalty, result, sceneId} = context;
  // Add your own Sequencer calls here. result.hit is the final attack result.
  await api.visuals.playSingle(settings, {source, target, result, attackId, sceneId});
});` : `
// runArea places the template once and passes exactly the confirmed targets.
return await api.combat.runArea({actor, token, attackId, event, config: settings}, async context => {
  const {source, area, targets, sceneId} = context;
  // area.origin, area.end (line/cone), and area.footprint describe placement.
  // Add custom visuals here. The shared workflow then posts resistance checks.
  await api.visuals.playArea(settings, {source, area, targets, attackId, sceneId});
});`;
  const script = `// Assign this Script macro to a compatible power or attack.
// Sheet and HUD activation supply actor, token, power, event, and attackId when applicable.
const api = game.modules.get('${ID}').api;
if (!api?.active) throw Error('Enable MM3e Automations & Animations first.');
// attack = cast or projectile, hit = impact or area, target = area target effect.
const settings = ${settings};
${playback}
`;
  const levels = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const macro = await Macro.create({name:`${macroName} (Script)`, type:'script', folder:folder.id,
    command:script, ...(powerScript ? {flags:{[ID]:{targetedScript:true}}} : {}),
    ownership:{default:levels.OBSERVER,[game.user.id]:levels.OWNER}});
  if (!macro) throw Error('The editable script copy could not be created.');
  return macro;
}

export async function saveAnimationMacro({record, source, macroName, config, attach}) {
  const existing = animationMacro(record);
  const original = existing?.flags?.[ID]?.animation?.source;
  if (record?.storage === 'macro' && record.mode === 'configure' &&
      animationChoices().some(([uuid]) => uuid === record.macro) &&
      original?.uuid === source.uuid && original?.key === source.key &&
      existing.canUserModify(game.user, 'update')) {
    if (!existing.canExecute) throw Error('You need permission to execute this animation macro.');
    await existing.update({name:macroName, [`flags.${ID}.animation.config`]:config});
    return;
  }

  if (!Macro.canUserCreate(game.user)) throw Error('You need Foundry permission to create Script macros.');
  const folder = await ensureFolder();
  if (!folder) throw Error('The animation macro folder could not be created.');
  const levels = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const macro = await Macro.create({name:macroName, type:'script', folder:folder.id, command,
    flags:{[ID]:{animation:{source,config}}},
    ownership:{default:levels.OBSERVER,[game.user.id]:levels.OWNER}});
  if (!macro) throw Error('The animation macro could not be created.');
  try {
    if (!macro.canExecute) throw Error('You need Foundry permission to execute Script macros.');
    await attach({mode:'configure',macro:macro.uuid,storage:'macro'});
  } catch (error) {
    try { await macro.delete(); }
    catch { throw Error(`${error.message} The new macro remains in ${folder.name}.`); }
    throw error;
  }
}
