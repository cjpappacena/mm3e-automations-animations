/** Registers Automations & Animations on Foundry init. The API becomes active on ready after its adapters register. */
import {supportsFoundry} from './compatibility.mjs';
import {registerActionConfiguration} from "./action-configuration.mjs";
import {registerMinions} from './minions.mjs';
import {registerStatusDescriptions} from './status-descriptions.mjs';
import {registerAttackIntegration} from './attack-integration.mjs';
import {registerSheetIntegration} from './sheet-integration.mjs';
import {registerConditionDisplay} from './condition-display.mjs';

import {registerCombatWorkflow} from './combat-workflow.mjs';

import {registerDicePresentation} from './combat-dice.mjs';

import {registerExtensionSettings} from './settings.mjs';

import {registerPowerRange} from './power-range.mjs';
import {registerPowerVisuals} from './power-visuals.mjs';
import {registerPowerResolution} from './power-resolution.mjs';

const ID = 'mm3e-automations-animations';
Hooks.once('init', () => {
  const module = game.modules.get(ID);
  module.api = {version: module.version, active: false};
  const conflicts = ['mm3e-extensions', 'mm3e-hud-macros', 'mm3e-condition-display']
    .filter(id => game.modules.get(id)?.active);
  if (globalThis.mm3eHelpers) conflicts.push('the original helper module (mm3eHelpers already exists)');
  const supported = game.system.id === 'mutants-and-masterminds-3e' &&
    game.system.version === '1.40.8' && supportsFoundry(game.version);
  if (!supported || conflicts.length) {
    const reason = conflicts.length
      ? `Disable ${conflicts.join(', ')} and reload with F5.`
      : 'This build requires Foundry 13 or 14 and Zakarik’s MM3e system 1.40.8.';
    module.api.reason = reason;
    console.error(`${ID} | Inactive. ${reason}`);
    Hooks.once('ready', () => ui.notifications.error(`MM3e Automations & Animations is inactive. ${reason}`));
    return;
  }
  registerExtensionSettings();
  registerStatusDescriptions();
  registerPowerRange();
  registerPowerVisuals();
  registerPowerResolution();
  registerAttackIntegration();
  registerSheetIntegration();
  registerConditionDisplay();
  registerMinions();
  registerCombatWorkflow();
  registerActionConfiguration();
  registerDicePresentation();
  Hooks.once('ready', () => {
    module.api.active = true;
    console.info(`${ID} | Ready`, {version: module.api.version});
  });
});
