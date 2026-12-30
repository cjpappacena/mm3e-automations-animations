// Foundry uses generation.build. Optional integrations accept stable patch releases only.
export const supportsFoundry = version => /^(13|14)(?:\.\d+)?$/.test(version);
export const isFoundry14 = () => Number(game.release?.generation ?? game.version?.split('.')[0]) === 14;

export function applyChatMode(data, mode) {
  if (typeof ChatMessage.applyMode === 'function') return ChatMessage.applyMode(data, mode);
  return ChatMessage.applyRollMode(data, mode);
}

export const supportsHudCore = version => /^2\.1\.\d+$/.test(version);
export const supportsHudMM3 = version => /^1\.9\.\d+$/.test(version);
export const supportsSequencer = version => /^4\.3\.\d+$/.test(version);
