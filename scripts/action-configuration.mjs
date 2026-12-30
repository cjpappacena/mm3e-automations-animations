import {configureResistance,LEGACY_ACTION_SCOPE,resistanceOptions,registerActionResistances} from "./action-resistances.mjs";

const ID = "mm3e-automations-animations";
const types = {linkedDamageOther:"Linked (Damage + Other)",linkedAfflictionOther:"Linked (Affliction + Other)"};
const hasSecondary = type => Object.hasOwn(types,type);
const canEdit = actor => actor?.testUserPermission(game.user,CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER);

async function editNativeAction(actor,api) {
  const choices = Object.values(actor.system.attaque ?? {}).filter(attack => attack._id);
  if (!choices.length) throw new Error("Create a native attack before configuring its resistances.");
  const {DialogV2} = foundry.applications.api;
  const escape = foundry.utils.escapeHTML;
  const attackId = await DialogV2.prompt({window:{title:"Advanced Actions"},rejectClose:false,
    content:'<label>Action <select name="attack">'+choices.map(attack =>
      '<option value="'+escape(attack._id)+'">'+escape(attack.label)+'</option>').join("")+'</select></label>',
    ok:{label:"Configure",callback:(_event,button) => button.form.elements.attack.value}});
  if (!attackId || !canEdit(actor)) return;
  const record = game.mm3.getAtk(actor,attackId);
  if (!record || !/^[\w-]+$/.test(record.key)) throw new Error("The action is no longer available.");
  const before = record.data;
  const notes = actor.flags?.[LEGACY_ACTION_SCOPE]?.actionNotes?.[attackId];
  const template = document.createElement("template");
  template.innerHTML = await api.fields(before,notes);
  const isOther = !before.isDmg && !before.isAffliction;
  const canLink = Boolean(before.isDmg) !== Boolean(before.isAffliction);
  if (!isOther) template.content.querySelector('[data-action-visible="other"]').remove();
  if (!canLink) template.content.querySelector('[data-action-visible="secondary"]').remove();
  if (canLink) {
    const section = template.content.querySelector('[data-action-visible="secondary"]');
    section.querySelector('[name="secondary name"]').required = false;
    section.querySelector('[name="secondary DC"]').required = false;
    section.insertAdjacentHTML("beforeend","<p>Leave the effect name blank to clear the secondary effect.</p>");
  }
  const primary = [["dmg","Damage",before.isDmg],["affliction","Affliction",before.isAffliction]].filter(entry => entry[2]);
  const primaryFields = primary.map(([type,label]) =>
    '<label>'+label+' resistance <select name="'+type+'">'+resistanceOptions(before.save[type]).map(group =>
      '<optgroup label="'+escape(group.label)+'">'+group.options.map(option =>
        '<option value="'+escape(option.key)+'" '+(option.selected ? "selected" : "")+'>'+escape(option.label)+'</option>'
      ).join("")+'</optgroup>').join("")+'</select></label>').join("");
  const input = await DialogV2.prompt({window:{title:"Advanced Action · "+before.label},rejectClose:false,
    content:primaryFields+template.innerHTML,
    ok:{label:"Save",callback:(_event,button) => new FormData(button.form)}});
  if (!input || !canEdit(actor)) return;
  const latest = game.mm3.getAtk(actor,attackId);
  if (latest?.key !== record.key || latest.data.isDmg !== before.isDmg || latest.data.isAffliction !== before.isAffliction ||
      JSON.stringify([latest.data.save,latest.data.mm3csSecondary,actor.flags?.[LEGACY_ACTION_SCOPE]?.actionNotes?.[attackId]]) !==
      JSON.stringify([before.save,before.mm3csSecondary,notes]))
    throw new Error("The action settings changed. Open Advanced Actions again.");
  const read = field => String(input.get(field) ?? "").trim();
  const integer = (field,min) => {
    const value = Number(read(field));
    if (!read(field) || !Number.isSafeInteger(value) || value < min) throw new Error("Enter a valid "+field+".");
    return value;
  };
  const next = foundry.utils.deepClone(latest.data);
  const patch = {};
  const path = "system.attaque."+record.key;
  for (const [type] of primary) {
    configureResistance(next.save[type],read(type));
    patch[path+".save."+type+".type"] = next.save[type].type;
    patch[path+".save."+type+".mm3csTrait"] = next.save[type].mm3csTrait;
  }
  const type = isOther ? "other" : canLink && read("secondary name")
    ? (before.isDmg ? "linkedDamageOther" : "linkedAfflictionOther") : undefined;
  if (isOther || canLink) api.save(next,type,read,integer,notes,patch);
  if (isOther) {
    for (const key of ["type","mm3csTrait","defense"]) patch[path+".save.other."+key] = next.save.other[key];
  } else if (next.mm3csSecondary && canLink) {
    patch[path+".mm3csSecondary"] = next.mm3csSecondary;
  } else if (next["-=mm3csSecondary"] === null) {
    patch[path+".-=mm3csSecondary"] = null;
  }
  await actor.update(patch);
}

export function registerActionConfiguration() {
  const api = {
    types, resistanceOptions, configureResistance, hasSecondary,
    typeFor(attack) {
      if (attack.mm3csSecondary && !(attack.isDmg && attack.isAffliction)) {
        return attack.isDmg ? "linkedDamageOther" : attack.isAffliction ? "linkedAfflictionOther" : "other";
      }
    },
    async fields(attack,notes) {
      return foundry.applications.handlebars.renderTemplate(
        "modules/mm3e-automations-animations/templates/action-resistances.hbs",{
          secondary:attack.mm3csSecondary,
          secondaryResistances:resistanceOptions({type:attack.mm3csSecondary?.resistance ?? "volonte",
            mm3csTrait:attack.mm3csSecondary?.resistance}),
          other:resistanceOptions(attack.save.other),attack,
          notes:[1,2,3,4].map(degree => ({degree,text:notes?.[degree-1] ?? ""}))
        });
    },
    save(next,type,read,integer,priorNotes,patch) {
      if (hasSecondary(type)) {
        const name = read("secondary name");
        const resistance = read("secondary resistance");
        if (!name) throw new Error("Enter a name for the secondary effect.");
        configureResistance({type:"volonte"},resistance);
        next.mm3csSecondary = {name,resistance,dc:integer("secondary DC",0),notes:read("secondary notes")};
      } else if (next.mm3csSecondary) {
        next["-=mm3csSecondary"] = null;
        delete next.mm3csSecondary;
      }
      if (type === "other") {
        configureResistance(next.save.other,read("other resistance"));
        next.save.other.defense = integer("other base DC",0);
        const notes = [1,2,3,4].map(degree => read("notes "+degree));
        if (priorNotes || notes.some(Boolean)) patch["flags."+LEGACY_ACTION_SCOPE+".actionNotes."+next._id] = notes;
      }
    }
  };
  game.modules.get(ID).api.actionConfiguration = api;
  registerActionResistances();
  Hooks.on("getActorSheetHeaderButtons",(sheet,buttons) => {
    if (sheet.actor?.type !== "personnage" || !sheet.isEditable || !canEdit(sheet.actor)) return;
    buttons.unshift({label:"Advanced Actions",class:"mm3e-advanced-actions",icon:"fas fa-list-check",
      onclick:() => editNativeAction(sheet.actor,api).catch(error => ui.notifications.error(error.message))});
  });
}
