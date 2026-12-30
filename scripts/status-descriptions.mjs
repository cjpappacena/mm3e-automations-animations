export function registerStatusDescriptions() {
  console.log("mm3e-automations-animations | Extending status effects");
  //controlled
  let effect = CONFIG.statusEffects.find(e => e.id === "controlled");
  if(effect){
    effect.description = "Character's actions are dictated by the controlling character.";
      }

  //impaired
    effect = CONFIG.statusEffects.find(e => e.id === "decreased");
  if (effect) {
    effect.description = "Character has -2 circumstance penalty on all checks.";
  }

  //fatigued
  effect = CONFIG.statusEffects.find(e => e.id === "tired");
  if(effect){
      effect.description = "Character is hindered and recovers after an hour of rest.";
      }

  //disabled
    effect = CONFIG.statusEffects.find(e => e.id === "disabled");
  if (effect) {
    effect.description = "Character has -5 circumstance penalty on all checks.";
  }

  //dazed
  effect = CONFIG.statusEffects.find(e => e.id === "dazed");
  if (effect) {
    effect.description = "Character is limited to free actions and single standard action.";
  }

  //immobile
  effect = CONFIG.statusEffects.find(e => e.id === "stuck");
  if(effect){
      effect.description = "Character is unable to move but is still capable of taking actions.";
      }

  //unaware
      effect = CONFIG.statusEffects.find(e=>e.id==="insensitive");
  if(effect){
      effect.description = "Character is unable to make interaction or Perception checks or perform any action based on them.";
      }

  //debilitated
    effect = CONFIG.statusEffects.find(e=>e.id==="invalid");
  if(effect){
      effect.description = "Character has an ability lowered below -5.";
      }

  //hindered
  effect = CONFIG.statusEffects.find(e => e.id === "slow");
  if(effect){
      effect.description = "Character moves at half normal speed (-1 rank).";
      }

  //defenseless
  effect = CONFIG.statusEffects.find(e=>e.id==="defenseless");
  if(effect){
    effect.description = "Character's active defenses are reduced to 0. Attacks can be made as routine checks. Normal attack rolls are critical hits if they succeed.";
  }

  //transformed
    effect = CONFIG.statusEffects.find(e=>e.id==="transformed");
  if(effect){
      effect.description = "Character has some or all traits altered.";
      }

  //vulnerable
    effect = CONFIG.statusEffects.find(e=>e.id==="vulnerability");
  if(effect){
      effect.description = "Character's active defenses are halved (round up).";
      }

  //staggered
    effect = CONFIG.statusEffects.find(e=>e.id==="chanceling");
  if(effect){
      effect.description = "Character is dazed and hindered";
      }

  //entranced
      effect = CONFIG.statusEffects.find(e=>e.id==="enthralled");
  if(effect){
      effect.description = "Character is stunned and takes no action other than paying attention. A DC 10 + rank interaction skill can break the trance.";
      }

  //compelled
  effect = CONFIG.statusEffects.find(e=>e.id==="eye");
  if(effect){
    effect.description = "Character is limited to free actions and a single standard action per turn, being chosen by anoher controlling character.";
  }

  //exhausted
      effect = CONFIG.statusEffects.find(e=>e.id==="exhausted");
  if(effect){
      effect.description = "Character is impaired and hindered. Can recover with an hour of rest in comfortable surroundings.";
      }

  //bound
      effect = CONFIG.statusEffects.find(e=>e.id==="tied");
  if(effect){
      effect.description = "Character is defenselss, immobile, and impaired.";
      }

  //dying
      effect = CONFIG.statusEffects.find(e=>e.id==="dying");
  if(effect){
      effect.description = "Dying characters need to pass checks to stabilize - see rules.";
      }

  //incapacitated
      effect = CONFIG.statusEffects.find(e=>e.id==="neutralized");
  if(effect){
      effect.description = "Character is defenseless, stunned, and unaware and may fall prone.";
      }

  //surprised
      effect = CONFIG.statusEffects.find(e=>e.id==="surprised");
  if(effect){
      effect.description = "Character is stunned and vulnerable.";
      }

  //weakened
    effect = CONFIG.statusEffects.find(e=>e.id==="downgrade");
  if(effect){
      effect.description = "Character has temporarily lost power points in a trait.";
      }

  //prone
      effect = CONFIG.statusEffects.find(e=>e.id==="prone");
  if(effect){
      effect.description = "Character is lying on the ground: -5 penalty to close attack checks, opponents receive +5 bonus to close attack checks and -5 penalty to ranged attack checks. Prone characters are hindered. Standing up is a move action.";
      }

  //blind
    effect = CONFIG.statusEffects.find(e=>e.id==="blind");
  if(effect){
      effect.description = "Character is unable to see: hindered, visually unaware, and vulnerable; may be impaired or disabled for vision-related tasks.";
      }

  //asleep
    effect = CONFIG.statusEffects.find(e=>e.id==="sleep");
  if(effect){
      effect.description = "Character is defenseless, stunned, and unaware.";
      }

  //restrained
      effect = CONFIG.statusEffects.find(e=>e.id==="restrain");
  if(effect){
      effect.description = "Character is vulnerable and hindered, or immobile if restraints are anchored.";
      }

  //paralyzed
      effect = CONFIG.statusEffects.find(e=>e.id==="paralysis");
  if(effect){
      effect.description = "Character is defenseless, immobile, and physically stunned but may take mental actions.";
      }

  //deaf
     effect = CONFIG.statusEffects.find(e=>e.id==="deaf");
  if(effect){
      effect.description = "Character is uable to hear: may lead to surprise attacks.";
      }

  //stunned
  effect = CONFIG.statusEffects.find(e=>e.id==="stun");
  if(effect){
    effect.description= "Character cannot take any actions including free actions.";
  }

  //dead
  effect = CONFIG.statusEffects.find(e => e.id === "dead");
  if (effect) {
    effect.description = "That's all she wrote.";
  }
}
