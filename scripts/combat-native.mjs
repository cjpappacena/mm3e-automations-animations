/* Version-coupled combat adapter derived from Zakarik/foundry-mm3 common.mjs
 * commit 4223835cb91810fb2f44a0f065d2f8e3f092df5c. Native damage/status handling retained.
 * Differences: pause before failure consequences, natural die checks, critical choice,
 * ephemeral resistance DC +5 / suppression, and auditable hero-point replacement.
 */
import {applyChatMode} from './compatibility.mjs';
import {isMinion} from './minions.mjs';
import {getDices, isStackedDmg, dialogAsk, setStatus} from '/systems/mutants-and-masterminds-3e/module/helpers/common.mjs';
import {dicePresentationFlags, dicePresentationComplete} from './combat-dice.mjs';
import {chooseRoutine, improveCombatRoll, naturalD20, attackOutcome, criticalChoice, effectNotice, owner} from './combat-decisions.mjs';
/**
 * Roll against the card's DC using the defender's current score. data.tkn is the
 * defender's TokenDocument. Settle any reroll before applying effects or writing wounds.
 * Return false if the modifier dialog closes without a roll.
 */
export async function resistanceRoll(actor, name, score, vs, data={}, dataKey={}) {
  const optDices = getDices();
  const isStacked = isStackedDmg();
  const alt = dataKey?.alt ?? false;
  let mod = 0;

  if(alt) {
    const input = await foundry.applications.api.DialogV2.wait({
      window:{title:'Resistance Modifier'},rejectClose:false,
      content:'<label>Circumstance modifier <input type="number" name="modifier" step="1" value="0" required></label>',
      buttons:[
        {action:'cancel',label:'Cancel'},
        {action:'roll',label:'Roll',default:true,callback:(_event,button) =>
          ({modifier:button.form.elements.modifier.valueAsNumber})}
      ]
    });
    if (!Number.isSafeInteger(input?.modifier)) return false;
    mod = input.modifier;
    if (!owner(actor) || data.tkn?.actor?.uuid !== actor.uuid || data.tkn.parent?.id !== canvas.scene?.id) {
      ui.notifications.warn('The resistance actor or scene changed. No resistance was rolled.');
      return false;
    }
  }

  let toRoll = mod === 0 ? `${optDices.dices} + ${score}` : `${optDices.dices} + ${score} + ${mod}`;
  let save = new Roll(toRoll);
  await save.evaluate();
  const improved = await improveCombatRoll(actor, name, save, Number(save.total) < Number(vs) && naturalD20(save) !== 20, () => {if (data.tkn?.parent?.id !== canvas.scene?.id || data.tkn?.actor?.uuid !== actor.uuid) throw new Error('Scene or defender changed. No hero point was spent.');});
  save = improved.roll;
  if (!owner(actor) || !data.tkn?.actor || data.tkn.actor.uuid !== actor.uuid || data.tkn.parent?.id !== canvas.scene?.id) throw new Error('The resistance actor or scene changed. No conditions were applied.');

  const typeAtk = data?.typeAtk ?? false;
  const saveTotal = Number(save.total);
  const saveDices = /^1d20$/i.test(optDices.dices) ? naturalD20(save) : save.dice[0]?.total;
  const isCritique = saveDices === Number(optDices.critique) ? true : false;
  const margeBrut = vs-saveTotal;
  const hasMarge = margeBrut > 0 && !isCritique ? true : false;
  const rolledDegree = margeBrut > 0 && !isCritique ? Math.ceil(margeBrut / 5) : false;
  const dataAtk = data.atk;
  const rows = ['dmg','affliction'].includes(typeAtk) ? dataAtk.repeat?.[typeAtk] : null;
  // Migrated Afflictions can include a trailing fourth row with no effect.
  const maxDegree = hasMarge && isMinion(actor) && rows
    ? rows.findLastIndex(row => row.status?.length || Number(row.value) > 0) + 1 : 0;
  const marge = maxDegree || rolledDegree;
  const dataStr = data.str;
  const token = data.tkn;
  let isSuccess = false;
  let flags = {};

  if(isCritique) isSuccess = true;
  else if(margeBrut <= 0) isSuccess = true;

  const pRollSave = {
    flavor:name === "" ? " - " : `${name}`,
    tooltip:await save.getTooltip(),
    formula:save.formula,
    result:save.total,
    isCritique:isCritique && !isMinion(actor),
    vs:vs,
    isSuccess:isSuccess,
    hasMarge:hasMarge,
    resultMarge:marge,
    successOrFail:'fail',
    text:maxDegree ? 'Minion: maximum configured effect (degree ' + maxDegree + ').' : undefined,
  };

  if(typeAtk !== false && !isSuccess) {
    const blessure = Number(actor.system.blessure);
    let update = [];
    let blessures = {};
    const actorFlags = {};

    if (rows?.length) {
      const degree = Math.min(marge, rows.length);
      const effect = rows[degree - 1];
      const wounds = isStacked
        ? rows.slice(0, degree).reduce((sum, row) => sum + Number(row.value ?? 0), 0)
        : Number(effect.value ?? 0);
      for (const id of effect.status ?? []) {
        const status = await setStatus(actor, id, false);
        if (status) {
          status.flags ??= {};
          status.flags['mm3e-automations-animations'] = {damageCondition:typeAtk === 'dmg'};
          update.push(status);
        }
      }
      if (typeAtk === 'affliction' && update.length) {
        const resistance = dataAtk.save.affliction;
        const trait = resistance.mm3csTrait || resistance.type;
        const recovery = {group:foundry.utils.randomID(),trait,dc:Number(vs),degree,label:dataAtk.label || 'Affliction'};
        for (const status of update) status.flags['mm3e-automations-animations'].afflictionRecovery = recovery;
        actorFlags[`flags.mm3e-automations-animations.afflictions.${recovery.group}`] = recovery;
      }
      blessures['system.blessure'] = blessure + wounds;
      if (update.length) await token.actor.createEmbeddedDocuments('ActiveEffect', update);
    }

    if(!foundry.utils.isEmpty(blessures) && !isStacked) await token.actor.update({...blessures,...actorFlags});
    else if(!foundry.utils.isEmpty(blessures) && isStacked) {
      if (!foundry.utils.isEmpty(actorFlags)) await token.actor.update(actorFlags);
      const tgt = token.id;
      flags['mutants-and-masterminds-3e.blessures'] = true;
      flags['mutants-and-masterminds-3e.value'] = blessures['system.blessure'];
      pRollSave.specialBtn = [
        {
          type:'NL',
          label:game.i18n.localize("MM3.DegatsNL"),
          tgt:tgt,
        },
        {
          type:'L',
          label:game.i18n.localize("MM3.DegatsL"),
          tgt:tgt,
        }
      ]
    }
  }
  if (typeAtk === 'area') {
    // Save the Dodge outcome in the follow-up card so later effect checks use the same rank.
    pRollSave.btn = resistanceButtons(dataAtk, dataStr, token, false, isSuccess);
    pRollSave.text = isSuccess ? 'Dodge succeeded: resist half rank.' : 'Dodge failed: resist full rank.';
    pRollSave.dataAtk = JSON.stringify({...dataAtk,mm3eAreaHalfRank:isSuccess});
    pRollSave.dataStr = JSON.stringify(dataStr);
  }

  const saveMsgData = {
    speaker: {
      actor: actor?.id || null,
      token: actor?.token?.id || null,
      scene: token?.parent?.id ?? null,
      alias: actor?.name || null,
    },
    rolls:[...improved.audit, save],
    content: (await foundry.applications.handlebars.renderTemplate('systems/mutants-and-masterminds-3e/templates/roll/std.html', pRollSave)) + improved.note,
    sound: CONFIG.sounds.dice
  };
  saveMsgData.flags = {...flags,...dicePresentationFlags(improved)};
  if (data.resolutionKey) {
    saveMsgData.flags['mm3e-automations-animations'] ??= {};
    saveMsgData.flags['mm3e-automations-animations'].resistanceReceipt = data.resolutionKey;
  }
  const rMode = improved.rollMode;
  const msgDataSave = applyChatMode(saveMsgData, rMode);

  await ChatMessage.create(msgDataSave, {
    rollMode:rMode
  });
}

/** Build native chat controls. Dodge precedes the effect checks for eligible Area targets. */
function resistanceButtons(attack, strategy, targetTokenDocument, allowAreaDodge, halfRank = false) {
  const targetTokenId = targetTokenDocument.id;
  const vehicle = targetTokenDocument.actor.type === 'vehicule';
  const effectModifier = Number(strategy.effet);
  if (allowAreaDodge && attack.area?.has && !vehicle) {
    return [{typeAtk:'area', target:targetTokenId, saveType:'esquive',
      vs:10 + parseInt(attack.area.esquive ?? 0) + Number(attack.effet) + effectModifier}];
  }
  const combined = attack.isDmg && attack.isAffliction;
  const linked = attack.links.pwr !== '' || attack.links.ability !== '';
  const buttons = [];
  for (const [typeAtk, active] of [['dmg', attack.isDmg], ['affliction', attack.isAffliction]]) {
    if (!active) continue;
    const save = attack.save[typeAtk];
    if (vehicle && save.type !== 'robustesse') continue;
    const rank = Number(combined || !linked ? save.effet : attack.effet) + effectModifier;
    buttons.push({typeAtk, target:targetTokenId, saveType:save.type,
      vs:(halfRank ? Math.max(1, Math.floor(rank / 2)) : rank) + Number(save.defense)});
  }
  return buttons;
}

/**
 * Post the attack card for one scene token ID. Area and Perception skip the attack die.
 * The result describes the attack stage and the card delegates any later resistance.
 */
export async function targetedAttack(actor, name, score, data, tgt, dataKey={}) {
  if(tgt === undefined) return;
  if (dataKey.perception || dataKey.area) {
    const token = canvas.scene.tokens.get(tgt);
    if (!token?.actor || !owner(actor)) throw Error('Select a valid target for this attack.');
    const {attaque, strategie} = data;
    const content = await foundry.applications.handlebars.renderTemplate('systems/mutants-and-masterminds-3e/templates/roll/std.html', {
      flavor: (attaque.label || name || 'Attack') + (dataKey.perception ? ' (Perception: automatic hit)' : ' (Area effect)'),
      tgtName: token.name,
      text: attaque.text,
      isCombat: true,
      isSuccess: true,
      dataAtk: JSON.stringify(attaque),
      dataStr: JSON.stringify(strategie),
      btn: dataKey.powerResolution ? [] : resistanceButtons(attaque, strategie, token, !dataKey.perception)
    });
    const rollMode = dataKey.rollMode ?? game.settings.get('core', 'rollMode');
    const message = applyChatMode({
      user: game.user.id,
      speaker: {actor:actor.id, token:actor.token?.id ?? null, scene:canvas.scene.id, alias:actor.name},
      content
    }, rollMode);
    await ChatMessage.create(message, {rollMode});
    return {hit:true, crit:false, criticalChoice:null, diceSettled:true};
  }
  const optDices = getDices();
  const dicesBase = optDices.dices;
  const rangePenalty = dataKey.rangePenalty ?? 0;
  const token = canvas.scene.tokens.find(token => token.id === tgt);
  const alt = dataKey?.alt ?? false;

  let ask = false;
  let mod = 0;
  const total = score;

  if(alt) {
    ask = await dialogAsk({mod:alt});

    mod = ask?.mod ?? 0;
  }

  const dataCbt = data.attaque;
  const dataStr = data.strategie;
  const manualModifier = Number(mod);
  if (!Number.isFinite(manualModifier) || ![0,-2,-5].includes(rangePenalty)) throw Error('Invalid attack modifier.');
  const rollModifier = manualModifier + rangePenalty;
  const signed = n => n > 0 ? '+' + n : String(n);
  const rangeNote = rangePenalty ? '<p>Range penalty: ' + rangePenalty +
    (manualModifier ? ' · Manual: ' + signed(manualModifier) + ' · Combined: ' + signed(rollModifier) : '') + '</p>' : '';
  const routine = await chooseRoutine(actor, token);
  if (canvas.scene.tokens.get(tgt) !== token || !owner(actor) ||
      (routine && (isMinion(actor) || !isMinion(token.actor)))) {
    throw Error('The attacker or target changed. Select the attack again.');
  }
  let roll = new Roll(`${routine ? 10 : dicesBase} + ${total} + ${dataStr.attaque} + ${rollModifier}`);
  await roll.evaluate();

  const tokenActor = token?.actor ?? {};
  const tokenData = tokenActor?.system ?? {ddparade:0, ddesquive:0};
  const parade = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.ddparade);
  const esquive = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.ddesquive);
  const robustesse = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.defense.robustesse.total)+10;
  const vigueur = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.defense.vigueur.total)+10;
  const volonte = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.defense.volonte.total)+10;
  const defpassive = dataCbt.save.passive?.type ?? 'parade';

  let ddDefense = 0;
  let traType = "";

  switch(defpassive) {
    case 'parade':
      ddDefense = parade;
      traType = game.i18n.localize("MM3.DEFENSE.DDParade");
      break;

    case 'robustesse':
      ddDefense = robustesse;
      traType = game.i18n.localize("MM3.DEFENSE.Robustesse");
      break;

    case 'vigueur':
      ddDefense = vigueur;
      traType = game.i18n.localize("MM3.DEFENSE.Vigueur");
      break;

    case 'volonte':
      ddDefense = volonte;
      traType = game.i18n.localize("MM3.DEFENSE.Volonte");
      break;

    default:
      ddDefense = esquive;
      traType = game.i18n.localize("MM3.DEFENSE.DDEsquive");
      break;
  }

  const improved = routine
    ? {roll, rollMode:game.settings.get('core','rollMode'), note:''}
    : await improveCombatRoll(actor, name, roll, !attackOutcome(roll, ddDefense, dataCbt, actor).hit, () => {if (canvas.scene?.tokens.get(tgt)?.actor?.uuid !== tokenActor.uuid) throw new Error('Scene or target changed. No hero point was spent.');});
  roll = improved.roll;
  const formula = roll.formula;
  let result = attackOutcome(roll, ddDefense, dataCbt, actor);
  let critical = result.crit ? await criticalChoice(actor) : null;
  if (!owner(actor) || canvas.scene?.tokens.get(tgt)?.actor?.uuid !== tokenActor.uuid) throw new Error('The attack target or scene changed. No resistance card was created.');
  result.criticalChoice = critical;
  result.diceSettled = routine || dicePresentationComplete(improved);
  let pRoll = {};

  if(result.hit) {
    let dSuccess = Math.floor(((roll.total - ddDefense)/5))+1;

    let btn = dataKey.powerResolution ? [] : resistanceButtons(dataCbt, dataStr, token, true);
    if (critical === 'increase') btn = btn.map(button => ({...button, vs:Number(button.vs)+5}));
    if (critical === 'alternate') btn = [];
    pRoll = {
      flavor:name === "" ? " - " : `${name}`,
      tooltip:await roll.getTooltip(),
      formula:formula,
      result:roll.total,
      isCombat:true,
      isSuccess:true,
      defense:ddDefense,
      isCritique:result.crit,
      degreSuccess:dSuccess,
      type:traType,
      text:dataCbt.text,
      tgtName:token.actor.name,
      dataAtk:JSON.stringify(dataCbt),
      dataStr:JSON.stringify(dataStr),
      btn:btn,
    };
  } else {
    pRoll = {
      flavor:`${name}`,
      tooltip:await roll.getTooltip(),
      formula:formula,
      result:roll.total,
      isCombat:true,
      isSuccess:false,
      defense:ddDefense,
      type:traType,
      text:dataCbt.text,
      tgtName:token.name,
    };
  }

  if (routine) pRoll.flavor += ' (Routine check: take 10)';
  const rollMsgData = {
    user: game.user.id,
    speaker: {
      actor: actor?.id || null,
      token: actor?.token?.id || null,
      scene: canvas.scene?.id ?? null,
      alias: actor?.name || null,
    },
    ...(routine ? {} : {
      rolls:[...improved.audit, roll],
      flags:dicePresentationFlags(improved),
      sound:CONFIG.sounds.dice
    }),
    content: (await foundry.applications.handlebars.renderTemplate('systems/mutants-and-masterminds-3e/templates/roll/std.html', pRoll)) + rangeNote + improved.note + (critical ? `<p><strong>${critical === 'increase' ? 'Critical Hit: +5 Effect Ranks' : critical === 'additional' ? 'Additional Effect' : 'Alternate Effect — normal effect suppressed'}</strong></p>` : ''),
  };
  const rMode = improved.rollMode;
  const msgData = applyChatMode(rollMsgData, rMode);

  await ChatMessage.create(msgData, {
    rollMode:rMode
  });

  if (critical === 'additional' || critical === 'alternate') await effectNotice(actor, critical, dataKey.powerResolution);
  return result;
}

export async function rollAtkTgt(actor, name, score, data, tgt, dataKey={}) {
  if(tgt === undefined) return;
  const optDices = getDices();
  const dicesBase = optDices.dices;
  const dicesFormula = optDices.formula;
  const token = canvas.scene.tokens.find(token => token.id === tgt);
  const alt = dataKey?.alt ?? false;

  let ask = false;
  let mod = 0;
  let total = score;

  if(alt) {
    ask = await dialogAsk({mod:alt});

    mod = ask?.mod ?? 0;
  }

  const dataCbt = data.attaque;
  const dataStr = data.strategie;
  const roll = new Roll(`${dicesBase} + ${total} + ${dataStr.attaque} + ${mod}`);
  await roll.evaluate();

  const tokenActor = token?.actor ?? {};
  const tokenData = tokenActor?.system ?? {ddparade:0, ddesquive:0};
  const resultDie = roll.total-total-dataStr.attaque;
  const parade = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.ddparade);
  const esquive = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.ddesquive);
  const robustesse = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.defense.robustesse.total)+10;
  const vigueur = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.defense.vigueur.total)+10;
  const volonte = tokenActor.type === 'vehicule' ? Number(tokenData.caracteristique.defense.total) : Number(tokenData.defense.volonte.total)+10;
  const sCritique = dataCbt.critique;
  const noCrit = dataCbt.settings.nocrit ? true : false;
  const isArea = dataCbt?.area?.has ?? false;
  const defpassive = dataCbt?.save.passive?.type ?? 'parade';
  const isDmg = dataCbt.isDmg;
  const isAffliction = dataCbt.isAffliction;
  const saveAffliction = dataCbt.save.affliction.type;
  const saveType = dataCbt.save.dmg.type;
  const areaBase = parseInt(dataCbt?.area?.esquive ?? 0);

  let ddDefense = 0;
  let traType = "";
  let formula = mod === 0 ? `${dicesFormula} + ${total} + ${dataStr.attaque}` : `${dicesFormula} + ${total} + ${dataStr.attaque} + ${mod}`

  switch(defpassive) {
    case 'parade':
      ddDefense = parade;
      traType = game.i18n.localize("MM3.DEFENSE.DDParade");
      break;

    case 'robustesse':
      ddDefense = robustesse;
      traType = game.i18n.localize("MM3.DEFENSE.Robustesse");
      break;

    case 'vigueur':
      ddDefense = vigueur;
      traType = game.i18n.localize("MM3.DEFENSE.Vigueur");
      break;

    case 'volonte':
      ddDefense = volonte;
      traType = game.i18n.localize("MM3.DEFENSE.Volonte");
      break;

    default:
      ddDefense = esquive;
      traType = game.i18n.localize("MM3.DEFENSE.DDEsquive");
      break;
  }

  let result = {
    hit:roll.total >= ddDefense && resultDie !== 1 ? true : false,
    crit:resultDie >= dataCbt.critique && !noCrit ? true : false,
  };
  let pRoll = {};

  if(result.hit || result.crit) {
    let dSuccess = Math.floor(((roll.total - ddDefense)/5))+1;

    let btn = [];

    if(isArea && tokenActor.type !== 'vehicule') {
      btn.push({
        typeAtk:'area',
        target:tgt,
        saveType:'esquive',
        vs:10+Number(areaBase)+Number(dataCbt.effet)+Number(dataStr.effet),
      });
    } else if(isDmg && isAffliction) {
      if(tokenActor.type === 'vehicule') {
        if(saveType === 'robustesse') {
          btn.push({
            typeAtk:'dmg',
            target:tgt,
            saveType:saveType,
            vs:Number(dataCbt.save.dmg.effet)+Number(dataStr.effet)+Number(dataCbt.save.dmg.defense),
          });
        }

        if(saveAffliction === 'robustesse') {
          btn.push(
          {
              typeAtk:'affliction',
              target:tgt,
              saveType:saveAffliction,
              vs:Number(dataCbt.save.affliction.effet)+Number(dataStr.effet)+Number(dataCbt.save.affliction.defense),
          });
        }
      } else {
        btn.push({
          typeAtk:'dmg',
          target:tgt,
          saveType:saveType,
          vs:Number(dataCbt.save.dmg.effet)+Number(dataStr.effet)+Number(dataCbt.save.dmg.defense),
        },
        {
          typeAtk:'affliction',
          target:tgt,
          saveType:saveAffliction,
          vs:Number(dataCbt.save.affliction.effet)+Number(dataStr.effet)+Number(dataCbt.save.affliction.defense),
        });
      }
    } else if(isDmg && (tokenActor.type !== 'vehicule' || (tokenActor.type === 'vehicule' && saveType === 'robustesse'))) {
      btn.push({
        typeAtk:'dmg',
        target:tgt,
        saveType:saveType,
        vs:dataCbt.links.pwr === "" && dataCbt.links.ability === "" ? Number(dataCbt.save.dmg.effet)+Number(dataStr.effet)+Number(dataCbt.save.dmg.defense) : Number(dataCbt.effet)+Number(dataStr.effet)+Number(dataCbt.save.dmg.defense),
      });
    } else if(isAffliction && (tokenActor.type !== 'vehicule' || (tokenActor.type === 'vehicule' && saveAffliction === 'robustesse'))) {
      btn.push({
        typeAtk:'affliction',
        target:tgt,
        saveType:saveAffliction,
        vs:dataCbt.links.pwr === "" && dataCbt.links.ability === ""  ? Number(dataCbt.save.affliction.effet)+Number(dataStr.effet)+Number(dataCbt.save.affliction.defense) : Number(dataCbt.effet)+Number(dataStr.effet)+Number(dataCbt.save.affliction.defense),
      });
    }

    pRoll = {
      flavor:name === "" ? " - " : `${name}`,
      tooltip:await roll.getTooltip(),
      formula:formula,
      result:roll.total,
      isCombat:true,
      isSuccess:true,
      defense:ddDefense,
      isCritique:resultDie >= sCritique && !noCrit ? true : false,
      degreSuccess:dSuccess,
      type:traType,
      text:dataCbt.text,
      tgtName:token.actor.name,
      dataAtk:JSON.stringify(dataCbt),
      dataStr:JSON.stringify(dataStr),
      btn:btn,
    };
  } else {
    pRoll = {
      flavor:`${name}`,
      tooltip:await roll.getTooltip(),
      formula:formula,
      result:roll.total,
      isCombat:true,
      isSuccess:false,
      defense:ddDefense,
      type:traType,
      text:dataCbt.text,
      tgtName:token.name,
    };
  }

  const rollMsgData = {
    user: game.user.id,
    speaker: {
      actor: actor?.id || null,
      token: actor?.token?.id || null,
      scene: canvas.scene?.id ?? null,
      alias: actor?.name || null,
    },
    rolls:[roll],
    content: await foundry.applications.handlebars.renderTemplate('systems/mutants-and-masterminds-3e/templates/roll/std.html', pRoll),
    sound: CONFIG.sounds.dice
  };
  const rMode = improved.rollMode;
  const msgData = applyChatMode(rollMsgData, rMode);

  await ChatMessage.create(msgData, {
    rollMode:rMode
  });

  return result;
}
