import {registerMacroFolder} from './animation-macros.mjs';

/** Settings are read at roll time; changing them does not require a reload. */
export function registerExtensionSettings() {
  registerMacroFolder();
  game.settings.register('mm3e-automations-animations','promptHeroRerolls',{
    name:'Prompt for hero-point reroll on failure',
    hint:'Offer a hero-point reroll for failed targeted attacks and attack resistance rolls when the actor has at least one hero point. Does not change critical-hit choices.',
    scope:'world',config:true,type:Boolean,default:true
  });
  game.settings.register('mm3e-automations-animations','allowVillainHeroPoints',{
    name:'Allow villains to use Hero Points',
    hint:'Allow characters marked Villain by the GM to earn and spend Hero Points.',
    scope:'world',config:true,type:Boolean,default:true
  });
  game.settings.register('mm3e-automations-animations','promptAfflictionRecovery',{
    name:'Prompt for Affliction recovery on turn end',
    hint:'Prompt the defender’s controller to roll recovery from newly applied first- and second-degree Afflictions.',
    scope:'world',config:true,type:Boolean,default:true
  });
  game.settings.register('mm3e-automations-animations','repeatInstantClouds',{
    name:'Repeat instant Cloud Areas in combat',
    hint:'Post a second round of resistance cards for non-Selective instant Clouds placed on the caster’s turn.',
    scope:'world',config:true,type:Boolean,default:false
  });
  game.settings.register('mm3e-automations-animations','combatDicePauseMs',{
    name:'Extra pause after combat dice (milliseconds)',
    hint:'Extra viewing time after Dice So Nice and before combat continues. Zero adds no extra pause. If Dice So Nice displays chat immediately, increase this to give its animation time before a prompt.',
    scope:'client',config:true,type:Number,default:0,range:{min:0,max:3000,step:100}
  });
}
