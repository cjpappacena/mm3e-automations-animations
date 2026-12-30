export function feetPerSceneUnit(units) {
  const unit = String(units).trim().toLowerCase();
  if (['ft','ft.','foot','feet'].includes(unit)) return 1;
  if (['m','meter','meters','metre','metres'].includes(unit)) return 1 / 0.3048;
  return 0;
}
