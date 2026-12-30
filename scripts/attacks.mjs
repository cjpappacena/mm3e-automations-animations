const ID = 'mm3e-automations-animations';
const running = new Set();
let resolving = false;

async function prepareAttack(config) {
  const [source] = canvas.tokens.controlled;
  const [target] = game.user.targets;
  if (canvas.tokens.controlled.length !== 1 || game.user.targets.size !== 1 || source === target)
    throw Error('Select exactly one character token and target exactly one other token.');

  const expected = await fromUuid(config.actorUuid);
  if (expected?.documentName !== 'Actor' || source.document.actorId !== expected.id)
    throw Error('The selected token does not belong to the configured world Actor.');
  const actor = source.actor;
  if (actor?.type !== 'personnage' || !actor.testUserPermission(game.user,CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER))
    throw Error('You need ownership of the configured character to use this attack.');

  const scene = canvas.scene;
  if (source.document.parent !== scene || target.document.parent !== scene)
    throw Error('Source and target must be on the current scene.');

  const attack = game.mm3.getAtk(actor, config.attackId)?.data;
  const power = actor.items.get(attack?.links?.pwr);
  const api = game.modules.get(ID).api;
  if (!attack || api.combat.isAreaAttack(actor, attack))
    throw Error('Configure a single-target attack.');
  if (attack.links?.pwr && power?.type !== 'pouvoir') throw Error('The linked power is missing. Repair or clear the Action link.');
  if (!api.combat.supportedAttack(attack, actor))
    throw Error('Configure a supported attack roll or a Perception range power.');

  const rank = !power ? undefined : power.system.special === 'dynamique'
    ? actor.system.pwr?.[power.id]?.cout?.rang
    : power.system.cout?.rang;
  const {distanceFeet, penalty} = api.range.measure(actor, power, source, target);
  if (penalty === null) {
    ui.notifications.warn('Target is out of range.');
    return null;
  }
  return {config, sceneId:scene.id, actor, source, target, attack, power, rank, distanceFeet, penalty,
    dispatched:false, result:null};
}

async function resolveAttack(context) {
  if (resolving) throw Error('Another helper attack is resolving. Finish it before starting this attack.');
  const {actor, sceneId, source, target, config} = context;
  if (canvas.scene.id !== sceneId || canvas.tokens.get(source.id) !== source ||
      canvas.tokens.get(target.id) !== target || game.user.targets.size !== 1 || !game.user.targets.has(target))
    throw Error('Scene or targets changed during preparation. Start the attack again.');

  resolving = true;
  try {
    context.dispatched = true;
    const results = await game.mm3.RollMacro(actor.id, sceneId, source.id,
      'attaque', '', config.attackId, 'personnage');
    const result = results?.[target.id];
    if (typeof result?.hit !== 'boolean')
      throw Error('No attack result was returned. Check chat before retrying.');
    context.result = result;
  } finally {
    resolving = false;
  }
}

async function playAttackVisual(context, animate) {
  if (typeof animate !== 'function') return false;
  if (!game.modules.get('sequencer')?.active || typeof Sequence !== 'function') {
    ui.notifications.warn('Attack resolved; Sequencer is unavailable, so visuals were skipped.');
    return false;
  }
  const delay = context.config.presentationDelayMs ?? 1000;
  if (!Number.isFinite(delay) || delay < 0) throw Error('Presentation delay must be a nonnegative number.');
  if (!context.result.diceSettled && delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
  if (canvas.scene.id !== context.sceneId || canvas.tokens.get(context.source.id) !== context.source ||
      canvas.tokens.get(context.target.id) !== context.target) {
    ui.notifications.warn('Attack resolved; scene or tokens changed, so visuals were skipped.');
    return false;
  }
  await animate(context);
  return true;
}

export async function runAttack(config, animate) {
  let context;
  let lock;
  try {
    context = await prepareAttack(config);
    if (!context) return {status:'cancelled', dispatched:false};

    const key = context.source.document.uuid;
    if (running.has(key)) throw Error('An attack is already running for this token.');
    running.add(key);
    lock = key;

    await resolveAttack(context);
    const visualPlayed = await playAttackVisual(context, animate);
    return {status:'resolved', dispatched:true, context, visualPlayed};
  } catch (error) {
    const dispatched = context?.dispatched ?? false;
    if (dispatched) ui.notifications.error('Attack was dispatched; check chat before retrying. ' + error.message);
    else ui.notifications.warn(error.message);
    return {status:'error', dispatched, error, context};
  } finally {
    if (lock) running.delete(lock);
  }
}
