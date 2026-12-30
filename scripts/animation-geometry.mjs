export function missEndpoint(source,target,distancePast=10) {
    const start=source.center,end=target.center;
    if (![start?.x,start?.y,end?.x,end?.y].every(Number.isFinite)) throw new Error('Token centers are unavailable. Reopen the scene and try again.');
    const grid=Number(canvas.grid?.size ?? canvas.scene.grid?.size ?? 100);
    const width=Number(target.w ?? Number(target.document.width ?? 1)*grid);
    const height=Number(target.h ?? Number(target.document.height ?? 1)*grid);
    if (![width,height].every(n=>Number.isFinite(n) && n>0)) throw new Error('The target token size is unavailable.');
    const dx=end.x-start.x,dy=end.y-start.y,distance=Math.hypot(dx,dy);
    const size=Math.max(width,height),clearance=Math.hypot(width,height)/2+size*0.15;
    if (distance<=clearance) throw new Error('The tokens overlap or are too close to show a clean straight-line miss. Move them farther apart.');
    const ux=dx/distance,uy=dy/distance;
    const units=Number(canvas.scene?.grid?.distance ?? canvas.grid?.distance ?? 5);
    if (!Number.isFinite(distancePast) || distancePast<0 || !Number.isFinite(units) || units<=0)
      throw new Error('Enter a nonnegative miss distance on a scene with a valid grid scale.');
    const beyond=Math.abs(ux)*width/2+Math.abs(uy)*height/2+distancePast*grid/units;
    // Set the whole ray outside the target bounds, not merely its endpoint.
    const lateral=clearance*(distance+beyond)/Math.sqrt(distance*distance-clearance*clearance);
    const side=Math.random()<0.5 ? -1 : 1;
    return {x:end.x+ux*beyond-uy*lateral*side,y:end.y+uy*beyond+ux*lateral*side};
  }
