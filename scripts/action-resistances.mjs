/** Supplies custom resistance choices and adapts native chat cards for linked and custom checks. */
import {rollVs} from "/systems/mutants-and-masterminds-3e/module/helpers/common.mjs";

const SYSTEM = "mutants-and-masterminds-3e";
const EXTENSIONS = "mm3e-automations-animations";
const TRAINED = new Set(["combatcontact","combatdistance","expertise","habilete","technologie","soins","vehicules"]);
const RESISTANCE_GROUPS = [
  ["Resistances","","defenses"],["Abilities","ability:","caracteristiques"],["Skills","skill:","competences"]
];

export function resistanceOptions(save) {
  const selected = save.mm3csTrait || save.type;
  return RESISTANCE_GROUPS.map(([label,prefix,map]) => ({
    label, options:Object.entries(CONFIG.MM3[map] ?? {}).map(([key,name]) => ({
      key:prefix+key,label:key === "new" ? "Custom Skill" : game.i18n.localize(name),selected:prefix+key === selected
    }))
  }));
}

export function configureResistance(save, selection) {
  if (!resistanceOptions(save).some(group => group.options.some(option => option.key === selection))) {
    throw new Error("Choose an available resistance.");
  }
  if (selection.includes(":")) {
    // Keep the native defense key valid for card generation and older clients.
    if (!Object.hasOwn(CONFIG.MM3.defenses,save.type)) save.type = "robustesse";
    save.mm3csTrait = selection;
  } else {
    save.type = selection;
    save.mm3csTrait = "";
  }
}

export function resistanceLabel(save) {
  return resistanceOptions(save).flatMap(group => group.options).find(option => option.selected)?.label;
}

export function traitChecks(actor, trait) {
  if (Object.hasOwn(CONFIG.MM3.defenses,trait)) {
    const defense = actor.type === "vehicule" ? actor.system.caracteristique?.[trait] : actor.system.defense?.[trait];
    return Number.isFinite(defense?.total) ? [{name:game.i18n.localize(CONFIG.MM3.defenses[trait]),score:defense.total}] : [];
  }
  const [kind,key] = trait.split(":");
  if (kind === "ability" && Object.hasOwn(CONFIG.MM3.caracteristiques,key)) {
    const ability = actor.system.caracteristique?.[key];
    if (!ability || ability.absente || !Number.isFinite(ability.total)) return [];
    return [{name:game.i18n.localize(CONFIG.MM3.caracteristiques[key]),score:ability.total}];
  }
  if (kind !== "skill" || !Object.hasOwn(CONFIG.MM3.competences,key)) return [];
  const skill = actor.system.competence?.[key];
  if (!skill) return [];
  const label = key === "new" ? "Custom Skill" : game.i18n.localize(CONFIG.MM3.competences[key]);
  return (skill.list ? Object.values(skill.list) : [skill])
    .filter(entry => Number.isFinite(entry.total) && (!TRAINED.has(key) || entry.rang > 0))
    .map(entry => ({name:entry.label ? label+" ("+entry.label+")" : label,score:entry.total}));
}

export async function chooseCheck(actor,trait) {
  const checks = traitChecks(actor,trait);
  if (!checks.length) throw new Error(actor.name+" has no eligible trait for this resistance check.");
  if (checks.length === 1) return checks[0];
  const options = checks.map((choice,index) => '<option value="'+index+'">'+foundry.utils.escapeHTML(choice.name)+'</option>').join("");
  const index = await foundry.applications.api.DialogV2.prompt({
    window:{title:"Choose Resistance Skill"},modal:true,rejectClose:false,
    content:'<label>Skill <select name="skill">'+options+'</select></label>',
    ok:{label:"Roll",callback:(_event,button) => Number(button.form.elements.skill.value)}
  });
  return index === null ? undefined : checks[index];
}

/** Identify one check by source card, defender TokenDocument UUID, and resistance type. */
export function resistanceReceipt(message,token,type) {
  return message.id && token ? [message.id,token.uuid,type].join(":") : undefined;
}

export function resistanceResolved(key) {
  return Boolean(key && game.messages?.some(message => message.flags?.[EXTENSIONS]?.resistanceReceipt === key));
}

async function resistanceWorkflow(actor, type) {
  const extensions = game.modules.get(EXTENSIONS);
  if (extensions?.active && extensions.api?.active) {
    const imported = await Promise.all([
      import("./combat-native.mjs"),
      import("./combat-decisions.mjs"),
      import("./minions.mjs")
    ]).catch(() => null);
    if (imported && (type === "affliction" || extensions.api?.combat?.d20Mode?.() || imported[2].isMinion(actor))) {
      const [combat,decisions] = imported;
      return (actor,name,score,dc,data,event) =>
        decisions.withActorLock(actor,() => combat.resistanceRoll(actor,name,score,dc,data,event));
    }
  }
  return rollVs;
}

const usedChecks = new WeakMap();
const linkedStates = new WeakMap();
// The existing persisted namespace also applies when its original writer is absent.
export const LEGACY_ACTION_SCOPE = "mm3e-character-sheets";
let linkedPrompts = Promise.resolve();

function gmCanResolve() {
  return game.user.isGM && (!game.users.activeGM || game.users.activeGM.id === game.user.id);
}

export function linkedResistanceCard(button) {
  const {type,target,vs,datk,dstr} = button.dataset;
  if (!["dmg","affliction"].includes(type) || !/^[A-Za-z0-9]+$/.test(target ?? "") || !vs?.trim()) return;
  try {
    const attack = JSON.parse(datk);
    const strategy = JSON.parse(dstr);
    const secondary = attack.mm3csSecondary;
    const dc = Number(vs);
    const primary = attack.save?.[type];
    const matches = type === "dmg" ? attack.isDmg && !attack.isAffliction : attack.isAffliction && !attack.isDmg;
    if (!matches || !primary || !Number.isFinite(dc) || !secondary?.name || typeof secondary.resistance !== "string" ||
        !Number.isSafeInteger(secondary.dc) || secondary.dc < 0) return;
    const secondaryDC = attack.area?.has && attack.mm3eAreaHalfRank === true && secondary.dc > 10
      ? 10 + Math.max(1, Math.floor((secondary.dc - 10) / 2)) : secondary.dc;
    return {type,target,dc,attack,strategy,primary,secondary:{...secondary,dc:secondaryDC}};
  } catch {
    return undefined;
  }
}

function linkedToken(message,target) {
  const scene = typeof canvas === "undefined" ? undefined : canvas?.scene;
  if (message.speaker?.scene && message.speaker.scene !== scene?.id) return;
  return scene?.tokens.get(target);
}

// Prefer an in-flight stage on this client, then read the saved stage including older cards.
function stageFor(message,target) {
  return linkedStates.get(message)?.get(target) ?? message.flags?.[EXTENSIONS]?.linkedResistances?.[target] ??
    message.flags?.[LEGACY_ACTION_SCOPE]?.linkedResistances?.[target];
}

/**
 * Resolve Damage or Affliction paired with Other under the active GM. Save the primary
 * stage before rolling the secondary so a retry can skip a recorded primary.
 * The second roll reports a result for the GM to adjudicate.
 */
async function rollLinkedChecks(message,check) {
  const {target,dc,attack,strategy,type,primary,secondary} = check;
  if (!gmCanResolve() || ["rolling","done"].includes(stageFor(message,target))) return;
  const targetTokenDocument = linkedToken(message,target);
  const actor = targetTokenDocument?.actor;
  if (!actor) throw new Error("Open the target’s scene to roll these resistances.");
  const state = linkedStates.get(message) ?? new Map();
  linkedStates.set(message,state);
  let stage = stageFor(message,target);
  state.set(target,"rolling");
  refreshResistances(message.id);
  try {
    const primaryCheck = stage === "primary" ? null : await chooseCheck(actor,primary.mm3csTrait || primary.type);
    if (stage !== "primary" && !primaryCheck) return;
    const otherCheck = await chooseCheck(actor,secondary.resistance).catch(error => {
      ui.notifications.warn(error.message+" Resolve "+secondary.name+" manually.");
      return undefined;
    });
    if (otherCheck === undefined && traitChecks(actor,secondary.resistance).length) return;
    const roll = await resistanceWorkflow(actor,type);
    if (!gmCanResolve() || linkedToken(message,target)?.actor !== actor) {
      throw new Error("The resistance target or scene changed.");
    }
    if (primaryCheck) {
      const primaryAttack = foundry.utils.deepClone(attack);
      if (roll === rollVs && type === "dmg" && attack.repeat?.dmg?.length &&
          attack.repeat?.affliction?.length !== attack.repeat.dmg.length) {
        primaryAttack.repeat.affliction = Array.from({length:attack.repeat.dmg.length},() => ({value:0,status:[]}));
      }
      await roll(actor,primaryCheck.name,primaryCheck.score,dc,{typeAtk:type,atk:primaryAttack,str:strategy,tkn:targetTokenDocument});
      stage = "primary";
      await message.update({["flags."+EXTENSIONS+".linkedResistances."+target]:stage});
    }
    if (otherCheck) {
      const label = secondary.name+" · "+otherCheck.name+" DC "+secondary.dc+" · GM resolves";
      await roll(actor,label,otherCheck.score,secondary.dc,{typeAtk:false,tkn:targetTokenDocument});
    } else {
      const content = await foundry.applications.handlebars.renderTemplate(
        "systems/mutants-and-masterminds-3e/templates/roll/std.html", {
          flavor: secondary.name,
          tgtName: actor.name,
          text: "DC "+secondary.dc+" · GM resolves. No eligible resistance was available."
        });
      await ChatMessage.create({whisper:[game.user.id],content});
    }
    stage = "done";
    await message.update({["flags."+EXTENSIONS+".linkedResistances."+target]:stage});
  } finally {
    if (stage) state.set(target,stage);
    else state.delete(target);
    refreshResistances(message.id);
  }
}

// MM3e 1.40.8 puts immediate effect buttons beside Area Dodge on automatic hits
// and uses the shared effect rank for both halves of a Linked automatic hit.
export function prepareAutomaticHitCard(message) {
  if (message.rolls?.length || !message.content?.includes("btnRoll")) return;
  const template = document.createElement("template");
  template.innerHTML = message.content;
  const buttons = [...template.content.querySelectorAll(".mm3-roll button.btnRoll")];
  const dodgeTargets = new Set(buttons.filter(b => b.dataset.type === "area").map(b => b.dataset.target));
  let changed = false;
  for (const button of buttons) {
    const {type,target,datk,dstr} = button.dataset;
    if (!["dmg","affliction"].includes(type)) continue;
    let attack,strategy;
    try {
      attack = JSON.parse(datk);
      strategy = JSON.parse(dstr);
    } catch { continue; }
    if (!attack?.settings?.noatk) continue;
    if (attack.area?.has && dodgeTargets.has(target)) {
      (button.closest(".btn") ?? button).remove();
    } else if (attack.isDmg && attack.isAffliction && !attack.area?.has) {
      const save = attack.save?.[type];
      const dc = Number(save?.effet)+Number(save?.defense)+Number(strategy?.effet ?? 0);
      if (!Number.isFinite(dc)) continue;
      button.dataset.vs = String(dc);
    } else continue;
    changed = true;
  }
  if (changed) message.updateSource({content:template.innerHTML});
}

function promptForLinkedChecks(message) {
  if (!gmCanResolve() || !message.isContentVisible || !message.content?.includes("mm3csSecondary")) return;
  const template = document.createElement("template");
  template.innerHTML = message.content;
  const cards = [...template.content.querySelectorAll(".mm3-roll button.btnRoll")].map(linkedResistanceCard).filter(Boolean);
  for (const card of cards) linkedPrompts = linkedPrompts.then(async () => {
    const token = linkedToken(message,card.target);
    if (!gmCanResolve() || !token?.actor || stageFor(message,card.target)) return;
    const {DialogV2} = foundry.applications.api;
    const escape = foundry.utils.escapeHTML;
    const resistance = resistanceLabel({type:card.secondary.resistance,mm3csTrait:card.secondary.resistance});
    const accepted = await DialogV2.confirm({window:{title:"Linked Resistances"},rejectClose:false,
      content:"<p>"+escape(token.name)+" · "+escape(card.attack.label)+"</p><p>"+escape(card.secondary.name)+" · "+
        escape(resistance ?? card.secondary.resistance)+" DC "+card.secondary.dc+
        " · GM resolves</p>"+(card.secondary.notes ? "<p>"+escape(card.secondary.notes)+"</p>" : ""),
      yes:{label:"Roll Resistances"},no:{label:"Later"}});
    if (accepted === true) await rollLinkedChecks(message,card);
  }).catch(error => ui.notifications.error(error.message));
}

// Chat history can render before the canvas exists. Older attack cards omitted
// the scene, but each receipt still identifies the card, target and check.
function completedResistance(message, target, type) {
  if (!message.id) return false;
  const scene = message.speaker?.scene;
  if (scene) return resistanceResolved(message.id + ":Scene." + scene + ".Token." + target + ":" + type);
  return game.messages?.some(result => {
    const key = result.flags?.[EXTENSIONS]?.resistanceReceipt;
    return typeof key === "string" && key.startsWith(message.id + ":Scene.") && key.endsWith(".Token." + target + ":" + type);
  }) ?? false;
}

// Each chat view renders its own buttons. Weak keys let a closed view be collected.
const resistanceViews = new WeakMap();

function watchResistance(message,button,refresh) {
  if (message.id) {
    button.dataset.mm3eCard = message.id;
    resistanceViews.set(button,refresh);
  }
  refresh();
}

function refreshResistances(cardId) {
  for (const button of document.querySelectorAll("button[data-mm3e-card]")) {
    if (!cardId || button.dataset.mm3eCard === cardId) resistanceViews.get(button)?.();
  }
}

export function resistanceUsed(message,target,type) {
  return usedChecks.get(message)?.has(target+":"+type) ?? false;
}

export function setResistanceUsed(message,target,type,used) {
  const checks = usedChecks.get(message) ?? new Set();
  usedChecks.set(message,checks);
  const key = target+":"+type;
  if (used) checks.add(key);
  else checks.delete(key);
  refreshResistances(message.id);
}

function bindResistanceButtons(message,html) {
  const root = html?.[0] ?? html;
  if (!root?.querySelectorAll) return;
  for (const original of root.querySelectorAll("button.btnRoll")) {
    const linked = linkedResistanceCard(original);
    if (linked) {
      const button = original.cloneNode(false);
      button.classList.remove("btnRoll");
      button.textContent = "Roll Linked Resistances";
      watchResistance(message,button,() => {
        button.hidden = !gmCanResolve();
        button.disabled = ["rolling","done"].includes(stageFor(message,linked.target));
      });
      original.replaceWith(button);
      button.addEventListener("click",() => {
        void rollLinkedChecks(message,linked).catch(error => ui.notifications.error(error.message));
      });
      continue;
    }
    const {type,target,vs,datk,dstr} = original.dataset;
    if (!["dmg","affliction","area"].includes(type) || !target) continue;
    const unavailable = () => resistanceUsed(message,target,type) || completedResistance(message,target,type);
    const initiallyDisabled = original.disabled;
    watchResistance(message,original,() => {
      original.disabled = initiallyDisabled || unavailable();
    });
    if (type === "area" || !datk || !dstr) continue;
    let attack,strategy;
    try {
      attack = JSON.parse(datk);
      strategy = JSON.parse(dstr);
    } catch {
      continue;
    }
    const save = attack?.save?.[type];
    const trait = save?.mm3csTrait;
    const damageDegrees = attack?.repeat?.dmg?.length;
    const linkedDamage = type === "dmg" && attack?.isAffliction && damageDegrees &&
      attack?.repeat?.affliction?.length !== damageDegrees;
    if (!trait && !linkedDamage) continue;
    const label = resistanceLabel(save);
    if (!label) continue;
    const button = original.cloneNode(false);
    button.classList.remove("btnRoll");
    button.classList.add("mm3cs-resistance-roll");
    button.textContent = "Resist with "+label;
    // An early history render may have no canvas. Resolve the current actor
    // again on scene activation and at click time, including ownership.
    const allowed = actor => actor && (game.user.isGM || actor.isOwner);
    watchResistance(message,button,() => {
      button.hidden = !allowed(linkedToken(message,target)?.actor);
      button.disabled = unavailable();
    });
    // Replace the native click target so neither native nor module handlers roll it twice.
    original.replaceWith(button);
    button.addEventListener("click",event => {
      const token = linkedToken(message,target);
      const actor = token?.actor;
      if (event.button !== 0 || !allowed(actor) || unavailable()) return;
      event.preventDefault();
      const scene = canvas.scene;
      const receipt = resistanceReceipt(message,token,type);
      setResistanceUsed(message,target,type,true);
      let started = false;
      const run = async () => {
        const check = await chooseCheck(actor,trait || save.type);
        if (!check) return;
        const workflow = await resistanceWorkflow(actor,type);
        if (canvas.scene !== scene || scene.tokens.get(target) !== token || token.actor !== actor ||
            !allowed(actor) || resistanceResolved(receipt) || !Number.isFinite(Number(vs))) {
          throw new Error("The resistance target or scene changed. No resistance was rolled.");
        }
        started = true;
        if (workflow === rollVs && linkedDamage) {
          // When Damage overflows, the native roller indexes by Affliction array length.
          attack.repeat.affliction = Array.from({length:damageDegrees},() => ({value:0,status:[]}));
        }
        const result = await workflow(actor,check.name,check.score,Number(vs),
          {typeAtk:type,atk:attack,str:strategy,tkn:token,resolutionKey:receipt},{alt:event.altKey});
        if (workflow !== rollVs && result === false) started = false;
      };
      void run().catch(error => ui.notifications.error(error.message)).finally(() => {
        if (!started) setResistanceUsed(message,target,type,false);
      });
    });
  }
}

export function registerActionResistances() {
  if (game.system.id !== SYSTEM) return;
  Hooks.on("preCreateChatMessage",prepareAutomaticHitCard);
  Hooks.on("renderChatMessageHTML",bindResistanceButtons);
  Hooks.on("canvasReady",() => refreshResistances());
  Hooks.once("ready",() => refreshResistances());
  Hooks.on("createChatMessage",message => {
    const receipt = message.flags?.[EXTENSIONS]?.resistanceReceipt;
    if (typeof receipt === "string") refreshResistances(receipt.split(":")[0]);
    promptForLinkedChecks(message);
  });
  Hooks.on("updateChatMessage",message => {
    if (message.flags?.[EXTENSIONS]?.linkedResistances) refreshResistances(message.id);
  });
}
