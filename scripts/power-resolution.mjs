import {applyChatMode} from './compatibility.mjs';
import {controller, naturalD20, owner} from './combat-decisions.mjs';
import {isAreaPower, playArea, selectArea} from './area-powers.mjs';
import {playSavedRecipient} from './recipient-visuals.mjs';
import {applyRecovery, applyWeaken, registerWeakenRecovery} from './power-application.mjs';
import {resistanceOptions, traitChecks} from './action-resistances.mjs';

const ID = 'mm3e-automations-animations';
const KEY = 'resolution';
const modes = {healing:'Healing', weaken:'Weaken', opposed:'Opposed Check'};
const defenses = {vigueur:'Fortitude', volonte:'Will'};
const ranges = {healing:['contact','distance','perception','personnelle'],
  weaken:['contact','distance','perception'], opposed:['contact','distance','perception']};
const activeModes = Object.keys(modes);
const dialogClasses = ['mm3e-power-dialog'];
const escape = value => foundry.utils.escapeHTML(String(value ?? ''));
const dialogs = () => foundry.applications.api.DialogV2;
const successDegrees = margin => Math.floor(margin / 5) + 1;
const die = bonus => new Roll('1d20 + @bonus', {bonus}).evaluate();

function integer(value, label, minimum = -Infinity) {
  const number = Number(value);
  if (value == null || value === '' || !Number.isSafeInteger(number) || number < minimum)
    throw Error('Enter a valid ' + label + '.');
  return number;
}

function rank(actor, power) {
  return integer(power.system.special === 'dynamique'
    ? actor.system.pwr?.[power.id]?.cout?.rang : power.system.cout?.rang, 'current power rank', 1);
}

function validatePower(power, mode) {
  if (!ranges[mode].includes(power.system.portee))
    throw Error(modes[mode] + ' resolution does not support this power’s range (' + (power.system.portee || 'unset') + ').');
}

async function card({actor, token, target, power, rolls, result, healing}) {
  const roll = rolls.at(-1);
  const content = await foundry.applications.handlebars.renderTemplate('systems/mutants-and-masterminds-3e/templates/roll/std.html', {
    flavor:escape(power.name), tgtName:escape(target.name), tooltip:await roll.getTooltip(),
    formula:roll.formula, result:roll.total
  });
  const message = {
    speaker:ChatMessage.getSpeaker({actor, token:token.document}),
    rolls,
    content:`<div class="mm3e-power-card">${content}<p class="mm3e-power-result">${escape(result)}</p></div>`
  };
  if (healing) message.flags = {[ID]:{healing}};
  await ChatMessage.create(applyChatMode(message, game.settings.get('core', 'rollMode')));
}

function validScene(source, target, scene, targetActor) {
  return canvas.scene === scene && scene.tokens.get(source.id) === source.document &&
    scene.tokens.get(target.id) === target && target.actor === targetActor;
}

async function directCheck(actor, token, power) {
  const mode = 'healing';
  validatePower(power, mode);
  const range = power.system.portee;
  const personal = range === 'personnelle';
  const scene = canvas.scene;
  if (['custom','travel'].includes(power.flags?.[ID]?.visual?.mode))
    throw Error('Healing resolution uses a saved animation configuration. Clear the Script or travel assignment first.');
  const area = isAreaPower(power);
  if (area) {
    if (!token || !owner(actor) || token.actor !== actor || token.document.parent !== scene)
      throw Error('Use the caster’s token on this scene.');
    const placement = await selectArea(actor, token, power, {_id:power.id}, undefined, {confirmTargets:true, includeSource:true});
    if (!placement?.ids.length || canvas.scene !== scene) return;
    const recipients = placement.ids.map(id => scene.tokens.get(id)).filter(target => target?.actor?.type === 'personnage');
    if (recipients.length) await heal(actor, token, power, scene, recipients, placement);
    return;
  }
  const [selected] = game.user.targets;
  const target = personal ? token?.document : selected?.document;
  const targetActor = target?.actor;
  if (!scene || !token || token.actor !== actor || !owner(actor) || (!personal && game.user.targets.size !== 1) ||
      targetActor?.type !== 'personnage' || !validScene(token, target, scene, targetActor))
    throw Error(personal ? 'Use the caster’s character token on this scene.' : 'Use the caster’s token and target exactly one character on this scene.');
  const eligibility = {
    contact:'Confirm the recipient is within touch range.',
    distance:'Confirm the ranged attack check already hit, or the GM waived it for a willing, motionless recipient.',
    perception:'Confirm you can accurately perceive the recipient.',
    personnelle:'Confirm you can still act and use Healing on yourself.'
  };
  const instruction = `Confirm ${escape(target.name)} is willing and can recover from Damage. ${eligibility[range]}`;
  const confirmed = await healingPrompt(instruction);
  if (!confirmed) return;
  if (!validScene(token, target, scene, targetActor) || token.actor !== actor ||
      !owner(actor) || actor.items.get(power.id) !== power || power.flags?.[ID]?.[KEY]?.mode !== mode ||
      power.system.portee !== range)
    throw Error('The caster, power, scene or recipient changed.');
  validatePower(power, mode);
  await heal(actor, token, power, scene, [target], null, confirmed.includeLegacy);
}

async function healingPrompt(instruction) {
  return dialogs().prompt({window:{title:'Healing'}, classes:dialogClasses, rejectClose:false,
    content:`<p>${instruction}</p><label><input type="checkbox" name="legacy"> Include old conditions I have confirmed came from Damage</label>`,
    ok:{label:'Roll', callback:(_event, button) => ({includeLegacy:button.form.elements.legacy.checked})}});
}

async function heal(actor, token, power, scene, recipients, placement, includeLegacy) {
  if (placement) {
    const confirmed = await healingPrompt('Confirm the selected recipients are willing and can recover from Damage. Each receives the result of the same Healing roll.');
    if (!confirmed) return;
    includeLegacy = confirmed.includeLegacy;
  }
  if (canvas.scene !== scene || token.actor !== actor || !owner(actor) || actor.items.get(power.id) !== power ||
      power.flags?.[ID]?.[KEY]?.mode !== 'healing') return;
  const roll = await die(rank(actor,power));
  const margin = roll.total - 10;
  const degrees = margin < 0 ? 0 : successDegrees(margin) + Number(naturalD20(roll) === 20);
  const reports = [];
  const pendingRecipients = [];
  const rollMode = game.settings.get('core','rollMode');
  const processed = new Set();
  for (const target of recipients) {
    if (canvas.scene !== scene || scene.tokens.get(target.id) !== target || !target.actor) continue;
    if (!degrees || processed.has(target.actor.uuid)) continue;
    processed.add(target.actor.uuid);
    if (!owner(target.actor) && rollMode !== 'selfroll') {
      pendingRecipients.push({token:target.id,actor:target.actor.uuid});
      reports.push(target.name+' · GM can apply recovery from this card.');
      continue;
    }
    try { reports.push(target.name + ' · ' + await applyRecovery(target.actor,degrees,includeLegacy)); }
    catch (error) { reports.push(target.name + ' · Recovery stopped. Review the actor before retrying. ' + error.message); }
  }
  const result = degrees ? `${roll.total} vs. DC 10. Degrees of success: ${degrees}. ${reports.join(' ')}`
    : `${roll.total} vs. DC 10. Healing failed. Wait one minute or use extra effort to retry.`;
  const healing = pendingRecipients.length ? {scene:scene.id,source:token.id,power:power.id,
    includeLegacy:includeLegacy === true,recipients:pendingRecipients,status:'pending'} : undefined;
  await card({actor,token,target:{name:recipients.map(target => target.name).join(', ')},power,rolls:[roll],result,healing});
  if (canvas.scene !== scene) return;
  try {
    if (placement) await playArea(token,power.id,placement);
    else await playSavedRecipient(power,token,recipients[0].object);
  } catch (error) { ui.notifications.warn('Healing was rolled. Animation: ' + error.message); }
}

function canApplyHealing() {
  return game.user.isGM && (!game.users.activeGM || game.user.id === game.users.activeGM.id);
}

const healingClaims = new Set();
async function applyHealingCard(message) {
  const request = message.flags?.[ID]?.healing;
  if (!canApplyHealing() || request?.status !== 'pending' || healingClaims.has(message.id)) return;
  const scene = canvas.scene;
  const source = scene?.tokens.get(request.source);
  const power = source?.actor?.items?.get(request.power);
  const roll = message.rolls?.[0];
  if (scene?.id !== request.scene || !message.author || !owner(source?.actor,message.author) ||
      power?.flags?.[ID]?.[KEY]?.mode !== 'healing' || message.rolls.length !== 1 || !Number.isFinite(roll?.total) ||
      roll.total < 10 || !Array.isArray(request.recipients))
    throw Error('Open the original scene and verify the Healing card’s caster, power and recipients.');
  healingClaims.add(message.id);
  try {
    await message.update({[`flags.${ID}.healing.status`]:'applying'});
    const reports = [];
    const processed = new Set();
    const degrees = successDegrees(roll.total-10)+Number(naturalD20(roll) === 20);
    for (const recipient of request.recipients) {
      const target = scene.tokens.get(recipient.token);
      if (canvas.scene !== scene || !target?.actor || target.actor.uuid !== recipient.actor ||
          target.actor.type !== 'personnage' || processed.has(recipient.actor)) continue;
      processed.add(recipient.actor);
      reports.push(target.name+' · '+await applyRecovery(target.actor,degrees,request.includeLegacy === true));
    }
    const escape = foundry.utils.escapeHTML;
    await message.update({[`flags.${ID}.healing.status`]:'done',content:message.content+
      '<p>'+escape(reports.join(' ') || 'No eligible recipients remain on the scene.')+'</p>'});
  } finally {
    healingClaims.delete(message.id);
  }
}

function bindHealingCard(message,html) {
  if (!canApplyHealing() || !message.isContentVisible || message.flags?.[ID]?.healing?.status !== 'pending') return;
  const root = html?.[0] ?? html;
  const card = root?.querySelector('.mm3e-power-card');
  if (!card || card.querySelector('.mm3e-apply-healing')) return;
  const button = document.createElement('button');
  button.className = 'mm3e-apply-healing';
  button.type = 'button';
  button.textContent = 'Apply Healing';
  card.append(button);
  button.addEventListener('click', () => {
    button.disabled = true;
    void applyHealingCard(message).catch(error => ui.notifications.warn(error.message)).finally(() => {
      button.disabled = message.flags?.[ID]?.healing?.status !== 'pending';
    });
  });
}

function defender(actor) {
  if (owner(actor)) return controller(actor);
  return game.users.contents.find(user => user.active && !user.isGM && owner(actor, user))
    ?? game.users.contents.find(user => user.active && user.isGM);
}

function opposedChoices(actor, trait, power) {
  if (trait !== 'power') return traitChecks(actor,trait);
  const powers = power ? [power] : Array.from(actor.items).filter(item => item.type === 'pouvoir');
  return powers.flatMap(item => {
    try { return [{name:item.name, score:rank(actor,item), id:item.id}]; }
    catch { return []; }
  });
}

async function confirmOpposed(actor, user, trait, power, heading) {
  const choices = opposedChoices(actor,trait,power);
  if (!choices.length) throw Error(actor.name + ' has no eligible check for ' + heading + '.');
  const prompt = {window:{title:heading},classes:dialogClasses,rejectClose:false,content:
    '<p>'+escape(actor.name)+'</p><label>Check <select name="check">'+choices.map((check,index) =>
      '<option value="'+index+'">'+escape(check.name)+' ('+check.score+')</option>').join('')+'</select></label>'+
    '<label>Circumstance modifier <input type="number" name="modifier" step="1" value="0" required></label>',
    ok:{label:'Roll'}};
  const input = user.id === game.user.id ? await dialogs().input(prompt) : await dialogs().query(user.id,'input',prompt);
  if (!input) return;
  const check = choices[integer(input.check,'check',0)];
  if (!check || !owner(actor,user) || !opposedChoices(actor,trait,power).some(choice =>
    choice.name === check.name && choice.score === check.score && choice.id === check.id))
    throw Error('The selected check or its controller changed. Start the opposed check again.');
  return {...check,bonus:integer(check.score+integer(input.modifier,'circumstance modifier'),'total bonus')};
}

async function opposedCheck({actor,token,target,power,config,scene,targetActor}) {
  const sourceUser = controller(actor);
  const targetUser = defender(targetActor);
  if (!targetUser) throw Error('An owner of the defender or an online GM is needed for the opposed check.');
  const source = await confirmOpposed(actor,sourceUser,config.initiator,power,'Opposed Check · Initiator');
  if (!source) return;
  const opposition = await confirmOpposed(targetActor,targetUser,config.defender,null,'Opposed Check · Defender');
  if (!opposition) return;
  if (!validScene(token,target,scene,targetActor) || token.actor !== actor || !owner(actor,sourceUser) ||
      !owner(targetActor,targetUser) || JSON.stringify(power.flags?.[ID]?.[KEY]) !== JSON.stringify(config))
    throw Error('The participants, scene, or power changed. Start the opposed check again.');
  const first = await die(source.bonus);
  const second = await die(opposition.bonus);
  const rolls = [first,second];
  let comparison = first.total-second.total;
  let tiebreak = '';
  if (!comparison) {
    comparison = source.bonus-opposition.bonus;
    if (comparison) tiebreak = ' Higher check bonus breaks the tie.';
    else {
      const tie = await new Roll('1d20').evaluate();
      rolls.push(tie);
      comparison = tie.total - 10.5;
      tiebreak = ' Tie die: '+tie.total+' (1–10 defender, 11–20 initiator).';
    }
  }
  await card({actor,token,target,power,rolls,result:
    actor.name+' · '+source.name+' '+first.total+' vs. '+target.name+' · '+opposition.name+' '+second.total+
    '. '+(comparison > 0 ? actor.name : target.name)+' wins.'+tiebreak+' GM resolves the effect.'});
}

async function afterHit({actor, token, target, power, config, criticalChoice, scene, targetActor, area = false, perception = false}) {
  const {mode} = config;
  if (!validScene(token, target, scene, targetActor) || token.actor !== actor || !owner(actor) ||
      actor.items.get(power.id) !== power || power.flags?.[ID]?.[KEY]?.mode !== mode)
    throw Error('The attacker, power, defender or scene changed. Finish this hit manually.');
  if (mode === 'opposed') return opposedCheck({actor,token,target,power,config,scene,targetActor});
  if (mode === 'healing') {
    const confirmed = await healingPrompt(`Confirm ${escape(target.name)} is willing and can recover from Damage.`);
    if (confirmed && validScene(token,target,scene,targetActor))
      await heal(actor,token,power,scene,[target],null,confirmed.includeLegacy);
    return;
  }
  const base = rank(actor, power);
  let bonus = base + (criticalChoice === 'increase' ? 5 : 0);
  const user = defender(targetActor);
  if (!user) throw Error('An owner of the defender or an online GM is needed to finish this check.');
  if (area && !perception) {
    const dodge = integer(targetActor.system.defense?.esquive?.total, 'Dodge bonus');
    const dodgePrompt = {window:{title:'Area Weaken · Dodge'}, classes:dialogClasses, rejectClose:false,
      content:`<p>${escape(target.name)} can roll Dodge against DC ${10 + base} to resist half rank.</p>
        <label>Circumstance modifier <input type="number" name="modifier" step="1" value="0" required></label>`, ok:{label:'Roll'}};
    const input = user.id === game.user.id ? await dialogs().input(dodgePrompt) : await dialogs().query(user.id,'input',dodgePrompt);
    if (!input || !validScene(token,target,scene,targetActor)) return;
    const roll = await die(dodge + integer(input.modifier,'Dodge modifier'));
    if (roll.total >= 10 + base) bonus = Math.max(1,Math.floor(base / 2));
    await card({actor,token,target,power,rolls:[roll],
      result:`Dodge ${roll.total} vs. DC ${10 + base}. Resist Weaken at rank ${bonus}.`});
  }
  const defense = config.defense;
  if (!Object.hasOwn(defenses, defense)) throw Error('Choose a valid resistance defense in Power Resolution.');
  const score = integer(targetActor.system.defense?.[defense]?.total, defenses[defense] + ' bonus');
  const trait = String(config.trait ?? '').trim();
  const content = `<p>${escape(power.name)} hit ${escape(target.name)}. Roll ${defenses[defense]} against DC ${10 + bonus} for ${escape(trait)}.</p>
        <label>Circumstance modifier <input type="number" name="modifier" step="1" value="0" required></label>`;
  const prompt = {window:{title:modes[mode] + ' resistance'}, classes:dialogClasses, content, rejectClose:false, ok:{label:'Roll'}};
  const input = user.id === game.user.id ? await dialogs().input(prompt) : await dialogs().query(user.id,'input',prompt);
  if (!input) {
    ui.notifications.info('Resistance cancelled. The hit stands for manual resolution.');
    return;
  }
  if (!validScene(token, target, scene, targetActor) || token.actor !== actor || !owner(actor) ||
      actor.items.get(power.id) !== power || !owner(targetActor, user))
    throw Error('The attacker, power, defender or scene changed. Finish this hit manually.');
  const modifier = integer(input.modifier, 'circumstance modifier');
  const roll = await die(score + modifier);
  const dc = 10 + bonus;
  const shortfall = Math.max(0, dc - roll.total);
  const loss = Math.min(bonus, shortfall);
  const application = loss ? await applyWeaken(targetActor,power,trait,loss,bonus)
    .catch(error => 'Application stopped. Review the actor before retrying. ' + error.message) : '';
  const outcome = shortfall === 0 ? 'Resisted. No character points lost.'
    : `Failed by ${shortfall}. Up to ${loss} character point(s) lost from ${trait}. ${application}`;
  await card({actor, token, target, power, rolls:[roll], result:`${defenses[defense]} ${roll.total} vs. DC ${dc}. ${outcome}`});
}

export function registerPowerResolution() {
  registerWeakenRecovery();
  Hooks.on('renderChatMessageHTML',bindHealingCard);
  const pending = new Set();
  const config = power => {
    const record = power?.flags?.[ID]?.[KEY];
    return Object.hasOwn(modes, record?.mode) ? record : null;
  };
  game.modules.get(ID).api.powerResolution = {
    attackConfig(power) {
      const record = config(power);
      if (record?.mode === 'weaken' || record?.mode === 'opposed') return record;
      return record?.mode === 'healing' && power.system.portee === 'distance' && !isAreaPower(power) ? record : null;
    },
    validateAttack(power, attack, record, targets, {area,perception}) {
      validatePower(power, record.mode);
      if (record.mode === 'opposed' && area)
        throw Error('Opposed Check currently supports one target per use.');
      if (!area && ((!perception && attack.settings?.noatk !== false) ||
          targets.length !== 1 || canvas.scene?.tokens.get(targets[0])?.actor?.type !== 'personnage'))
        throw Error('Use a linked attack and target exactly one character.');
      if (record.mode === 'healing' && area)
        throw Error('Configure the Area on the Healing power and activate the power itself.');
      if (record.mode !== 'opposed') rank(power.parent, power);
      if (record.mode === 'weaken' && (!Object.hasOwn(defenses, record.defense) || !record.trait?.trim()))
        throw Error('Set the Weaken defense and affected trait in Power Resolution.');
    },
    afterHit,
    dispatch(actor, token, power, onError) {
      const record = config(power);
      if (record?.mode === 'opposed') {
        if (Object.values(actor.system.attaque ?? {}).some(attack => attack.links?.pwr === power.id)) return false;
        const scene = canvas.scene;
        const target = game.user.targets.size === 1 ? Array.from(game.user.targets)[0].document : null;
        const targetActor = target?.actor;
        if (!scene || !token || token.actor !== actor || !owner(actor) || !targetActor || targetActor === actor ||
            isAreaPower(power) || !validScene(token,target,scene,targetActor)) {
          onError(Error('Use the caster’s token and target one other character on this scene for the opposed check.'));
          return true;
        }
        const key = token.document.uuid + ':' + power.id;
        if (!pending.has(key)) {
          pending.add(key);
          void opposedCheck({actor,token,target,power,config:record,scene,targetActor})
            .catch(onError).finally(() => pending.delete(key));
        }
        return true;
      }
      if (record?.mode !== 'healing') return false;
      if (power.system.portee === 'distance' && !isAreaPower(power) &&
          Object.values(actor.system.attaque ?? {}).some(attack => attack.links?.pwr === power.id && attack.settings?.noatk === false))
        return false;
      const key = (token?.document.uuid ?? actor.uuid) + ':' + power.id;
      if (!pending.has(key)) {
        pending.add(key);
        void directCheck(actor, token, power).catch(onError).finally(() => pending.delete(key));
      }
      return true;
    }
  };

  Hooks.on('getItemSheetHeaderButtons', (sheet, buttons) => {
    const power = sheet.item ?? sheet.object;
    if (power?.type !== 'pouvoir' || power.parent?.documentName !== 'Actor' || !owner(power)) return;
    buttons.unshift({label:'Power Resolution', class:'mm3e-power-resolution', icon:'fas fa-dice-d20',
      onclick:async () => {
        try {
          const current = config(power.parent.items.get(power.id));
          const options = activeModes.map(key =>
            `<option value="${key}" ${key === current?.mode ? 'selected' : ''}>${modes[key]}</option>`).join('');
          const opposedOptions = (selected, powerLabel) => {
            const groups = resistanceOptions({type:selected});
            return '<option value="power">'+powerLabel+'</option>'+groups.map(group =>
              '<optgroup label="'+escape(group.label)+'">'+group.options.map(choice =>
                '<option value="'+escape(choice.key)+'" '+(choice.selected ? 'selected' : '')+'>'+escape(choice.label)+'</option>'
              ).join('')+'</optgroup>').join('');
          };
          const input = await dialogs().prompt({window:{title:'Power Resolution · ' + power.name}, classes:dialogClasses, rejectClose:false,
            content:`<label>Resolve as <select name="resolutionMode"><option value="none">None</option>${options}</select></label>
            <label>Weaken defense
              <select name="defense"><option value="volonte">Will</option><option value="vigueur" ${current?.defense === 'vigueur' ? 'selected' : ''}>Fortitude</option></select></label>
            <label>Weaken trait <input name="trait" value="${escape(current?.trait)}"></label>
            <label>Opposed initiator <select name="initiator">${opposedOptions(current?.initiator,'This power’s rank')}</select></label>
            <label>Opposed defender <select name="opposition">${opposedOptions(current?.defender,'Defender chooses a power')}</select></label>
            <p>Healing resolves from the power. Weaken uses a linked attack. Enter an ability name to apply Weaken automatically.</p>`,
            ok:{label:'Save', callback:(_event, button) => {
              const fields = button.form.elements;
              return {mode:fields.resolutionMode.value, defense:fields.defense.value, trait:fields.trait.value,
                initiator:fields.initiator?.value, defender:fields.opposition?.value};
            }}});
          if (!input) return;
          const item = power.parent.items.get(power.id);
          if (!owner(item)) throw Error('This power is no longer editable.');
          if (input.mode === 'none') {
            await item.unsetFlag(ID, KEY);
            ui.notifications.info('Power Resolution set to None.');
            return;
          }
          if (!activeModes.includes(input.mode)) throw Error('Choose a resolution mode.');
          const record = {mode:input.mode};
          if (input.mode === 'weaken') {
            if (!Object.hasOwn(defenses,input.defense)) throw Error('Choose a defense.');
            record.defense = input.defense;
          }
          if (input.mode === 'weaken') {
            record.trait = String(input.trait ?? '').trim();
          }
          if (input.mode === 'opposed') {
            const eligible = new Set(['power',...resistanceOptions({}).flatMap(group => group.options.map(choice => choice.key))]);
            if (!eligible.has(input.initiator) || !eligible.has(input.defender)) throw Error('Choose two valid opposed checks.');
            record.initiator = input.initiator;
            record.defender = input.defender;
          }
          await item.setFlag(ID, KEY, record);
          ui.notifications.info('Power Resolution saved as ' + modes[input.mode] + '.');
          if (input.mode === 'weaken' && !record.trait)
            ui.notifications.warn('Enter the affected trait in Power Resolution before rolling Weaken.');
        } catch (error) { ui.notifications.warn(error.message); }
      }});
  });
}
