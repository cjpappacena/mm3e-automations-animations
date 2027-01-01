# Writing Custom Power Macros Using The MM3e Automations & Animations API

## Introduction

*For Foundry VTT 13 and 14 with Zakarik's Mutants & Masterminds 3e system*

MM3e Automations & Animations provides an API which allows you to write your own macros for power animations. You can use the same functions that the module uses for configured power animations, along with Sequencer's own API, to create more complex or customized effects.

This guide works through a few examples to show how you can create your own power animations as macros and attach them to your actor. In order to use these examples in your game world, make sure the following modules are installed and active in your world:

- [Sequencer v4.3.3](https://foundryvtt.com/packages/sequencer)
- [JB2A - Jules and Ben's Animated Assets - Free Content](https://foundryvtt.com/packages/JB2A_DnD5e)

This guide assumes you're familiar with Sequencer and focuses on how to use it with MM3e Automations & Animations 1.0. For details on individual API functions, see [API Reference](#api-reference) below.

### Assigning a Macro

The GM chooses a top-level **Power Macro Folder** in Module Settings. The module creates **Power Animations** when needed or reuses the existing **MM3e Power Animations** folder. You can organize your scripts in subfolders. The dropdown groups executable Script macros by folder path.

1. Create a **Script** macro in one of those folders. Give it a name, paste in an example below, and save it.
2. Open the power on the character sheet, click **Configure Animation**, choose the macro by name, and click **Continue**.
3. Select the character's token and use the power or its linked Action from the sheet or the locked Token Action HUD.

**Foundry v14:** You can run your own Script macros right away. To share one, have the GM open it in the Macros directory, review the script, and click **Approve Macro**.

A linked Action defaults to **Use linked power**. Choose **Configure Animation** on a saved Action to override it. Selecting **Use linked power** again restores the power's animation.

An unlinked Action such as Unarmed or Throw defaults to **No animation**. Choose **Configure Animation** to assign a Script directly. Use the supplied `attackId` and call `api.combat.runAttack` once. The callback receives the final `result.hit`. There is no linked `power` or power rank, so use an explicit asset path in place of `power.img`. No power range penalty applies.

### What the module passes to your macro

Suppose you assign the Boomerang macro (Example 1 below) to a power and click the **Throw Boomerang** Action. The module looks up the power linked to that Action and runs its macro. The script can refer to `power.img` for the image on the power and `attackId` for the Action you clicked. You can assign the same macro to another power (even for a different actor) without changing either value - these variables will automatically retrieve the image and ID for the associated power.

| Variable | Value in the Boomerang example |
| --- | --- |
| `actor` | The character making the attack, as represented by the selected token. |
| `token` | The thrower's token on the canvas. |
| `power` | The Boomerang power linked to the Action. |
| `attackId` | The ID of the corresponding entry in the character's Actions list. The power has its own ID. |
| `event` | The click that initiated the attack. |

For a single target, call `api.combat.runAttack` once. For an Area attack, call `api.combat.runArea` once. In both cases, you supply a **callback**, a function that tells the module what to animate. For a single target, the callback receives the attack result. For an Area, it receives the template placement and the tokens in the Area.

## Examples
These examples illustrate how to achieve different animation effects: a boomerang which rotates as it travels to the target and returns, a blast power which layers multiple animations, and a persistent energy shield which remains attached to the token.

### Example 1: Boomerang

Suppose you want a boomerang to spin toward the defender and return to the thrower, with stars circling the defender's head if the attack hits. The boomerang should come back even if it misses.

**Required assets.** Assign a boomerang image to the power as its icon. A PNG or WebP with a transparent background works well. JB2A supplies the stars.

**Power configuration.** Link the power to a single-target ranged Damage Action. Select the thrower and target one defender.

```js
// Make the MM3e Automations & Animations API available to this macro.
const api = game.modules.get("mm3e-automations-animations").api;

// Use the world Actor’s UUID even when the selected token is unlinked.
const attacker = api.attacks.worldActor(actor, token);
if (!attacker) throw new Error("This token has no world Actor.");
const action = { actorUuid: attacker.uuid, attackId };

await api.combat.runAttack(action, async ({ source, target, result }) => {
  // Measure the trip in widths of the thrower’s token.
  const widths = Math.hypot(
    target.center.x - source.center.x,
    target.center.y - source.center.y
  ) / source.w;
  if (!Number.isFinite(widths) || widths <= 0) return;

  // Allow 100 ms and one full turn per token width.
  const duration = 100 * widths;
  const spin = 360 * widths;
  const seq = new Sequence();

  function flight(from, to) {
    // power.img is the boomerang image you chose for the power.
    return seq.effect().file(power.img).atLocation(from)
      .moveTowards(to).size(0.45 * source.w)
      .rotateIn(spin, duration).duration(duration);
  }

  // Finish the throw before starting the return flight.
  flight(source, target).waitUntilFinished();
  if (result.hit) {
    seq.effect().file("jb2a.dizzy_stars.200px.blueorange").atLocation(target);
  }

  // Return on a hit or miss. Any stars keep playing during the return.
  flight(target, source);
  await seq.play();
});
```

`result.hit` tells you whether the attack connected. The same `flight` function handles both legs of the trip. At a distance of five token widths, the boomerang spins five times in half a second each way. Try changing `100` to `150` to slow it down without changing the number of rotations.

### Example 2: Cosmic Blast

You can configure a simple blast in the animation editor. What if you want to layer several effects into a single blast?

Here a miniature purple singularity forms around the attacker. Two overlapping beams shoot toward the defender. On a hit, a second sphere appears around the defender under a translucent pulse of color. Both fade away after two seconds.

**Required assets.** JB2A supplies the sphere, both beams, and the circular pulse.

**Power configuration.** Use a single-target ranged Damage Action linked to the power. Select the attacker and target one defender.

```js
// Make the MM3e Automations & Animations API available to this macro.
const api = game.modules.get("mm3e-automations-animations").api;

const attacker = api.attacks.worldActor(actor, token);
if (!attacker) throw new Error("This token has no world Actor.");
const action = { actorUuid: attacker.uuid, attackId };

await api.combat.runAttack(action, async ({ source, target, result }) => {
  const seq = new Sequence();
  const sphere = "jb2a.sphere_of_annihilation.200px.purple";
  const size = Math.max(target.w, target.h);

  // Both beams share one destination, even on a miss.
  let aim = target;
  if (!result.hit) {
    // Aim off to one side of the defender.
    const dx = target.center.x - source.center.x;
    const dy = target.center.y - source.center.y;
    const angle = Math.atan2(dy, dx) + Math.PI / 2;
    aim = {
      x: target.center.x + 1.5 * size * Math.cos(angle),
      y: target.center.y + 1.5 * size * Math.sin(angle)
    };
  }

  // Grow a small sphere around the attacker as the blast charges.
  seq.effect().file(sphere).atLocation(source)
    .size(Math.max(source.w, source.h))
    .scaleIn(0.1, 400).duration(600).fadeOut(150);

  // Fire the first beam as the sphere fades.
  seq.wait(500);
  seq.effect().file("jb2a.eldritch_blast.purple")
    .atLocation(source).stretchTo(aim).duration(1000);

  // Start the blue beam 100 ms later so both beams end together.
  seq.wait(100);
  seq.effect().file("jb2a.lightning_bolt.narrow.blue")
    .atLocation(source).stretchTo(aim).opacity(0.65).duration(900);

  if (result.hit) {
    // When the beams end, start both impact effects together.
    seq.wait(900);
    seq.effect().file(sphere).atLocation(target)
      .size(1.6 * size).duration(2000).fadeOut(400);

    // Tint the pulse and let both layers fade over the final 400 ms.
    seq.effect().file("jb2a.extras.tmfx.border.circle.inpulse.01.normal")
      .atLocation(target).size(2 * size)
      .filter("ColorMatrix", { hue: 240 }).opacity(0.4)
      .duration(2000).fadeOut(400);
  }

  await seq.play();
});
```

Try changing `hue` and `opacity` on the pulse to see how the two layers blend.

### Example 3: Force Field

A blue shield surrounds the character, with a second ring pulsing around it. Both effects follow the token and disappear together when you turn off the power.

**Required assets.** JB2A supplies the looping shield and the circular pulse.

**Power configuration.** Use a personal power with an activation toggle, such as Sustained Protection. It should have an effect variant and no linked Action or Power Resolution setting. Select the character's token and switch the power on.

```js
// Make the MM3e Automations & Animations API available to this macro.
const api = game.modules.get("mm3e-automations-animations").api;

if (typeof isActive !== "function") {
  return ui.notifications.warn("Use the power’s activation toggle.");
}

// Keep the shield attached to the character while the power is active.
const settings = {
  shape: "personal",
  persistHit: true,
  target: {
    path: "jb2a.shield.01.loop.blue",
    factor: 1,
    opacity: 0.8,
    fadeIn: 200
  }
};

await api.visuals.runPersonal(settings, { token, power, active: isActive });

// Skip the second layer if the player has already switched the power off.
if (!isActive()) return;

// Use the same effect name so the module removes both layers together.
await new Sequence()
  .effect()
    .file("jb2a.extras.tmfx.border.circle.inpulse.01.normal")
    .attachTo(token)
    .scaleToObject(1.5)
    .opacity(0.35)
    .name(effectName)
    .persist()
    .temporary()
  .play();
```

For a personal power, `target` describes the effect on the user. The activation macro receives two additional values from the module. `isActive()` checks whether the power is still on, and `effectName` identifies the effects to remove when it turns off.

### Example 4: Fireball

An explosion fills the Burst. A flash appears on each token as the blast spreads outward, reaching the nearest tokens first.

**Required assets.** JB2A supplies the explosion and the orange flashes.

**Power configuration.** Link a ranged Damage Action to a power with the Burst Area extra. Select the caster, launch the Action, and place the Burst.

```js
// Make the MM3e Automations & Animations API available to this macro.
const api = game.modules.get("mm3e-automations-animations").api;

const settings = {
  shape: "burst",
  // A factor of 1 sizes the explosion to the diameter of the Burst.
  hit: { path: "jb2a.fireball.explosion.orange", durationMs: 2000, factor: 1 }
};

// Place the Burst once. The module supplies its center, radius, and targets.
await api.combat.runArea(
  { actor, token, attackId, event, config: settings },
  async context => {
    if (!game.modules.get("sequencer")?.active) return;
    const { area, targets } = context;
    if (!targets.length) return api.visuals.playArea(settings, context);

    // Let the blast wave reach the edge of the Burst in 600 ms.
    const sparks = new Sequence();
    for (const target of targets) {
      const distance = Math.hypot(
        target.center.x - area.origin.x,
        target.center.y - area.origin.y
      );
      const delay = Math.round(600 * Math.min(distance / area.length, 1));

      sparks.effect().file("jb2a.impact.005.orange")
        .atLocation(target).delay(delay);
    }

    // Play the individual flashes over the same explosion.
    await Promise.all([api.visuals.playArea(settings, context), sparks.play()]);
  }
);
```

## API Reference

The examples use `api` as shorthand for the MM3e Automations & Animations API.

```js
const api = game.modules.get("mm3e-automations-animations").api;
```

A `?` after an argument indicates that it's optional.

### Rolling an Action

An **Action** is an entry in the actor’s attack list. Its `attackId` is the entry’s native `_id`. Its linked **power** is a separate Item with its own ID. Pass a canvas Token as `token` and its Actor as `actor`, unless a function specifically asks for a world Actor or TokenDocument.

| Function | When to use it |
| --- | --- |
| `api.attacks.worldActor(actor, token)` | Find the world Actor behind a token, including an unlinked token. Use its UUID for `runAttack`. |
| `api.combat.runAttack({actorUuid, attackId, presentationDelayMs?}, animate?)` | Roll a supported single-target Action with or without a linked power. Supply the world Actor UUID, select its token, and target one other token. Handles range, the roll, and an optional animation. |
| `api.combat.runArea({actor, token, attackId, event?, config?}, animate)` | Place a linked Area Action and resolve it for the tokens in the footprint. Supply a callback, even for a rules-only macro. Optional `config` supplies visual placement settings. Returns attack results keyed by token ID, or an empty object if placement is canceled or affects nobody. |
| `api.range.measure(actor, power, source, target)` | Preview the range between two tokens. Returns `{distanceFeet, penalty}`. The penalty is 0, −2, or −5 within range and `null` beyond it. An unrestricted power has a null distance and zero penalty. |
| `api.combat.supportedAttack(attack, actor)` | Check whether the shared combat workflow recognizes this Action. Pass the Action data itself. The chosen runner also checks its own targeting and power requirements. |
| `api.combat.isAreaAttack(actor, attack)` | Check whether this Action qualifies for Area placement. |
| `api.combat.d20Mode()` | Check whether the world uses the system’s d20 roll mode. |
| `api.combat.dispatchPowerAttack(actor, token, powerId, event?)` | Handle a power-button click using its configured resolution, visual, or linked Action. |
| `api.combat.dispatchPowerToggle(actor, token, powerId, event?)` | Toggle an eligible activatable power’s selected native variant. The activation change starts or stops its assigned visual. |

If you save the return value as `const outcome = await api.combat.runAttack(action)`, check `outcome.status` before using the result.

| Status | What to read |
| --- | --- |
| `"resolved"` | `outcome.context.result.hit` is the final hit or miss. The animation callback receives this same context. |
| `"cancelled"` | The module stopped before rolling, for example because the target was out of range. |
| `"error"` | `outcome.error` describes the problem. If `outcome.dispatched` is true, check chat before retrying. |

Both power dispatchers return a boolean immediately. A return of `true` means the click was handled.

### Animation settings

Choose **Save as Macro** in the animation editor to see how your settings translate into a script. The table below describes the settings used by the animation functions.

| Setting | Meaning |
| --- | --- |
| `attack` | The cast or projectile from the attacker. |
| `hit` | The impact on a single defender or the animation covering an Area. |
| `target` | The effect on each Area recipient or on the user of a personal power. |
| `path`, `durationMs`, `factor` | The asset, playback duration in milliseconds, and size multiplier for one stage. |
| `opacity`, `fadeIn`, `fadeOut` | Opacity from 0 to 1 and fade times in milliseconds. |
| `persistHit`, `persistArea` | Keep the recipient effect or Area animation running. Force Field uses `persistHit` for its shield. |
| `offset`, `targetOffset` | Adjust the start of the impact and the per-target effects. Negative values overlap the preceding stage. |
| `goWide`, `missDistance` | For a single-target miss, show the projectile going wide and set how far it travels past the target in scene units. Set `goWide` to `false` to skip the miss animation. |

### Playing an animation

For the contents of `config`, see [Animation settings](#animation-settings).

| Function | What it does |
| --- | --- |
| `api.visuals.playSingle(config, {source, target, result, attackId, sceneId})` | Play the projectile and impact stages for an attack. The real hit or miss determines where the projectile goes and whether the impact plays. |
| `api.visuals.playArea(config, {source, area, targets, attackId, sceneId})` | Play the cast, Area, and individual target stages at the placement supplied by `runArea`. |
| `api.visuals.runPersonal(config, {token, power, active?})` | Play a visual on the caster. Calling it while that power’s named persistent visual is active ends the visual. |
| `api.visuals.runTargeted(config, {token, power, target?, active?})` | Play a power visual on a recipient. Omit `target` to use the power’s normal recipient selection. |
| `api.visuals.runBeneficialArea(config, {actor, token, power, active?})` | Place the Area, confirm recipients, and play the saved Area visual. Use Power Resolution when the power also needs to roll Healing or change an actor. |
| `api.visuals.runTravel(config, {actor, token, active?})` | Prompt for a destination, move the caster, and play the configured travel stages. |
| `api.visuals.stopPower(actor, token, power)` | End the persistent recipient and Area effects named for this caster and power on the current scene. |

The optional `active` argument is a function that playback can call to check whether it should continue. The single-target attack callback runs after the attack result is available and requires Sequencer. The Area callback runs after placement and before individual target resolution. It receives the actual template geometry and tokens, so an animation can use the same footprint as the rules.

### Integrating with sheets and the HUD

<details>
<summary>Assignments, power resolution, diagnostics, and the Action editor</summary>

These functions are also exposed on the API. They are most useful when writing a HUD button, sheet control, or editor that should behave like the built-in controls.

| Function | What it does |
| --- | --- |
| `api.attacks.setAssignment(actorId, attackId, macroUuid, sourceActor?)` | Save a legacy attack macro assignment on the world Actor. This assignment takes priority and supplies only `actor`, `token`, and `event`. Supply the token Actor as `sourceActor` for a token-specific Action. Pass `null` for the macro UUID to clear the assignment. |
| `api.attacks.assignment(actor, token, attackId)` | Read the macro UUID saved by the attack assignment API. |
| `api.attacks.dispatchAssigned({actor, token, attackId, event})` | Try the stored attack assignment, then the animation assignment. Returns immediately with whether the click was handled. An assigned attack script owns the roll. |
| `api.attacks.supported()` | Check whether the supported HUD Core and MM3 adapter versions are active. |
| `api.visuals.assignment(actor, attackId)` | Read the applicable animation macro UUID, including an inherited power assignment when eligible. |
| `api.visuals.editAttack(actor, attackId)` | Open the Action’s animation editor. |
| `api.visuals.run({actor, token, attackId})` | Run a saved, configured single-target attack animation and its attack roll together. |
| `api.visuals.dispatchRecipient(actor, token, power, event?, active?)` | Handle an eligible recipient visual or assigned power script. Returns whether it handled the click. |
| `api.visuals.dispatchTravel(actor, token, power)` | Handle a power’s saved travel configuration. Returns whether it handled the click. |
| `api.conditions.preview(actor)` | Return proposed Active Effect display repairs for inspection, including effect IDs and the fields that would change. Reading the preview leaves the actor untouched. |

#### Power resolution

The combat workflow calls these functions itself. Calling `afterHit` again from an animation macro can apply the same power twice.

| Function | What it does |
| --- | --- |
| `api.powerResolution.attackConfig(power)` | Read the settings for attack-based Weaken, an opposed check, or single-target ranged Healing. Returns `null` when none applies. |
| `api.powerResolution.validateAttack(power, attack, record, targetIds, {area, perception})` | Check the configured mode, target selection, and required traits. Throws an error if the setup cannot be resolved. |
| `api.powerResolution.afterHit({actor, token, target, power, config, criticalChoice?, scene, targetActor, area?, perception?})` | Continue a confirmed hit into Healing, Weaken, or an opposed check. Here `target` is the defender’s **TokenDocument** and `targetActor` is its Actor. |
| `api.powerResolution.dispatch(actor, token, power, onError)` | Start direct Healing or an unlinked opposed check when applicable. Returns whether it handled the use and sends errors to the supplied callback. |

#### Advanced Action editor

Use these functions to build or read the same fields as the sheet. The editing functions work on data supplied by the caller. The caller saves the resulting Actor update.

| Function | What it does |
| --- | --- |
| `api.actionConfiguration.resistanceOptions(save)` | Build grouped defense, ability, and skill choices with the current selection marked. |
| `api.actionConfiguration.configureResistance(save, selection)` | Validate a choice and write it into the supplied save data. |
| `api.actionConfiguration.hasSecondary(type)` | Check whether the editor type represents Damage + Other or Affliction + Other. |
| `api.actionConfiguration.typeFor(attack)` | Infer the editor type from a stored secondary effect. Can return `undefined`. |
| `api.actionConfiguration.fields(attack, notes)` | Render the resistance and degree-note fields as HTML. |
| `api.actionConfiguration.save(next, type, read, integer, priorNotes, patch)` | Write edited secondary or Other fields into an Action draft and its update patch. Supply form readers `read(field)` and `integer(field, minimum)`, plus any existing degree notes. |

For diagnostics, `api.version` identifies the module build. The `combat`, `attacks`, and `conditions` groups also expose their own `version`. The Action editor’s `types` property maps linked editor types to labels. The attack assignment group exposes its storage keys as `flagScope` and `flagKey`.

</details>

### Troubleshooting

- **My macro isn't listed.** Check that it's a Script macro that you can execute in the selected **Power Macro Folder** or a subfolder.
- **`attackId` is undefined.** Use the Action from the sheet or HUD. Running the macro directly from the hotbar bypasses the step where the module supplies the Action ID. A power like Force Field runs through its activation toggle and uses `token` and `power` instead.
- **The linked power is missing.** Repair or clear the stale link on the Action. A valid unlinked Action can roll without a power.
- **A different animation plays.** Check the Action's **Configure Animation** setting. Select **Use linked power** to use the power's macro. If you see an older **Attack macro** assignment, clear it by selecting **Normal MM3 roll** on the character in the Actors directory.
- **The attack rolled but nothing played.** Check that Sequencer is active and that the asset names appear in its database. Changing scenes or removing a token can also cause the module to skip playback.
- **I saw an error after rolling.** Check chat before retrying. The system may already have posted the attack.
