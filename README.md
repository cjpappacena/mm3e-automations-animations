# MM3e Automations & Animations

MM3e Automations & Animations provides additional gameplay features for the [MM3e Game System maintained by Zakarik](https://github.com/Zakarik/foundry-mm3). The features fall into three main categories:

- **Rules Implementation and Automation** — Expands the automated resolution of combat, power effects, and other game mechanics.
- **Power Animations** — Allows players to attach configurable animations and custom macros to their powers.
- **Module Integration** — Integrates these features with Token Action HUD, Visual Active Effects, and MM3e Character Sheets.

## Requirements and Installation

Version **1.0** has been tested on Foundry VTT versions **13.351** and **14.371**. It works as a standalone module but has been tested alongside the following modules:

| System or Module | Version | Required |
|---|---|---|
| Foundry VTT | 13 or 14 | Yes |
| [Mutants and Masterminds 3E](https://github.com/Zakarik/foundry-mm3) | 1.40.8 | Yes |
| Token Action HUD Core | 2.1.x | No |
| Token Action HUD Mutants and Masterminds 3E | 1.9.x | No |
| Sequencer | 4.3.x | No |
| Visual Active Effects | 13.x or 14.x | No |
| [MM3e Character Sheets](https://github.com/cjpappacena/mm3e-character-sheets) | 1.2 | No |
| Dice So Nice | — | No |

Rules implementation and automation works without any other modules installed. Power animations require Sequencer and a library of animation effects, and the module also integrates with Token Action HUD and Visual Active Effects

### Installation

1. Download the module ZIP from the [Releases](https://github.com/cjpappacena/mm3e-automations-animations/releases) page.
2. Extract the ZIP into Foundry’s `Data/modules` directory. Confirm that the manifest is located in `Data/modules/mm3e-automations-animations/module.json`.
3. Launch the world from Setup and enable **MM3e Automations & Animations** under **Manage Modules**.

Disable the older MM3e Extensions module before enabling this module. The modules have separate settings and assignments. Recreate older assignments and update custom macros to use `mm3e-automations-animations`.

When upgrading, return to Setup, replace the existing module files, relaunch the world, and reconnect the clients.

## Gameplay Features

MM3e Automations & Animations expands the automated resolution of rules in several ways:

- **Expanded Actions:** Actors can configure linked power effects, alternate resistances, and custom effects on failed resistance checks. Linked effects share one attack roll but can require separate resistance checks.
- **Power Automations:** Healing automatically rolls and applies recovery. Weaken reduces ability scores and restores one character point at the end of each affected character’s turn. Players can also configure powers that require opposed checks.
- **Ranged Attacks:** Applies penalties for medium and long range attacks and allows for configurable range increments.
- **Hero Points:** Prompts for rerolls of failed checks for actors who have Hero Points. Optionally allows Villains to earn and spend Hero Points.
- **Minion Rules:** Actors with the Minion tag cannot score critical hits and receive the maximum effect on a failed resistance check. When attacking a Minion, players are given the option to make a routine check or to roll.
- **Critical Hits:** Prompts the attacker to add five ranks to the effect or to select an additional or alternate effect for GM resolution.
- **Area Effects:** Allows players to place area templates, automatically identifies targets within the area, and prompts for Dodge checks to resist half the effect. Powers with the Selective extra allow players to choose which targets within the area are affected.
- **Ongoing Effects:** Supports recovery checks for Afflictions and additional rounds of resistance checks for Cloud Area effects.

To configure these features:

- Select **Advanced Actions** in the character sheet header to configure an existing Action.
- Select **Power Resolution** on a power sheet to configure Healing, Weaken, or an opposed check.
- Select **Attack Range** on a power sheet to configure custom range increments.
- Use the **Options** page of the character sheet to designate an Actor as a Villain or Minion.

## Module Integration

MM3e Automations & Animations provides additional functionality when used with the following optional modules.

### Token Action HUD

Players can activate supported attacks and powers, toggle powers on and off, and play configured animations directly from a locked Token Action HUD. Both Token Action HUD Core and Token Action HUD Mutants and Masterminds 3E must be active.

### Visual Active Effects

Conditions applied or removed through MM3e Automations & Animations are reflected in Visual Active Effects. Install the version of Visual Active Effects appropriate for your version of Foundry.

### MM3e Character Sheets

MM3e Automations & Animations is compatible with both the default character sheet and the [alternate MM3e Character Sheets module](https://github.com/cjpappacena/mm3e-character-sheets). Players can access the gameplay features and power animations described here from either character sheet.

### Dice So Nice

Players can configure an additional delay between dice animations and subsequent combat prompts.

## Animations and Power Macros

With **Sequencer 4.3.x** active, players can configure animations that play whenever a power is used. Players will also need a source of animation assets, such as [JB2A's free collection](https://foundryvtt.com/packages/JB2A_DnD5e).

Choose **Configure Animation** on a power sheet or a saved Action. On MM3e Character Sheets 1.2, unlock the sheet and use **Edit** for saved Actions or **Configure Animation** for built-in Unarmed and Throw. Save changes to a power link before configuring the animation.

Linked Actions default to **Use linked power**. Choose a different animation or **No animation** to override it. Single-target Actions without a linked power default to **No animation**. They can use a configured single-target animation or a Script macro directly.

A basic attack power animation has three optional components:

- **Cast:** An animation which stretches from the actor to the selected target or area when the power is activated.
- **Area:** An animation for area powers which plays after the cast.
- **Effect:** An animation which plays on each target of a successful attack.

Players can adjust the duration, scale, opacity, and color of animations, the timing between stages, and whether the Area or Effect animations persist. Animations can be previewed on the tabletop before saving.

Players can also configure animations for personal powers, such as force fields, and travel powers, including Flight, Leaping, Super Speed, and Teleportation.

### Custom Power Macros

When the first active GM opens a world, the module reuses **MM3e Power Animations** or **Power Animations**, or creates **Power Animations** if neither exists. The GM can choose any top-level Macro folder in **Power Macro Folder**. The choice follows folder renames.

The dropdown groups executable Script macros by folder path. New configured animations and editable Script exports go into the selected root. Moving a macro or changing folders preserves its assignment. To list it again, move it into the selected folder or one of its subfolders.

In Foundry v14, a GM must approve a player’s Script macro before anyone else can run it. This includes scripts created with **Save as Macro**.

MM3e Automations & Animations provides an API for resolving game effects such as targeting, rolling attacks, and resolving resistance checks. Configured animations can be saved as editable macros and used as examples for writing more complex power animations.

See [API-README.md](https://github.com/cjpappacena/mm3e-automations-animations/blob/main/API-README.md) for details.

## Configuration Options

The following options are available under **Configure Settings → MM3e Automations & Animations**.

| Setting | Default |
|---|---|
| Power Macro Folder (GM only) | Power Animations on a new installation |
| Prompt to spend a Hero Point on a failed check | Enabled |
| Allow Villains to earn and spend Hero Points | Enabled |
| Prompt for Affliction recovery at the end of a character's turn | Enabled |
| Repeat instant Cloud Area effects for an additional round | Disabled |
| Additional delay after combat dice animations | 0 ms |

The GM controls the first five settings for the game world. Each player can configure their own delay for dice animations.

## Credits and License

Green Ronin Publishing publishes *Mutants & Masterminds*. Zakarik maintains the Foundry game system. MM3e Automations & Animations is an independent project developed separately from Zakarik, the MM3e system team, Green Ronin Publishing, and Foundry Gaming.

I designed the module’s features and used OpenAI Codex to generate much of the module code and help with debugging, documentation, and automated testing. I tested the earlier MM3e Extensions builds in Foundry as both GM and player. I maintain the module and welcome bug reports through GitHub Issues.

The MIT License covers the contributors’ original code and documentation. Third-party content and trademarks remain subject to their owners’ rights. [MIT License](https://github.com/cjpappacena/mm3e-automations-animations/blob/main/LICENSE)
