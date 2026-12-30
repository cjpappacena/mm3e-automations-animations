// Probe only the chosen visual, never the entire library. No media is played here.
const durationCache=new Map();
const audioFile=file=>/\.(ogg|oga|mp3|wav|flac|aac|m4a|opus)(?:[?#].*)?$/i.test(file);
function videoLength(file) {
  return new Promise(resolve=> {
    const video=document.createElement('video');
    let finished=false;
    const finish=ms=> {
      if (finished) return;
      finished=true;clearTimeout(timer);
      video.onloadedmetadata=null;video.onerror=null;
      video.removeAttribute('src');video.load();
      resolve(ms);
    };
    const timer=setTimeout(()=>finish(null),5000);
    video.preload='metadata';video.muted=true;
    video.onloadedmetadata=()=> {
      const ms=Math.round(video.duration*1000);
      finish(Number.isSafeInteger(ms) && ms>0 ? ms : null);
    };
    video.onerror=()=>finish(null);
    video.src=file;video.load();
  });
}
async function spriteLength(file) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
  try {
    const response=await fetch(file,{signal:controller.signal});
    if (!response.ok) return null;
    const data=await response.json();
    const frames=Object.values(data.animations ?? {})[0];
    const fps=Number(data.meta?.framerate ?? 30);
    if (!Array.isArray(frames) || !frames.length || !Number.isFinite(fps) || fps<=0) return null;
    const ms=Math.round(frames.length/fps*1000);
    return Number.isSafeInteger(ms) && ms>0 ? ms : null;
  } catch {return null;} finally {clearTimeout(timer);}
}
export async function naturalDuration(path) {
  try {
    const result=Sequencer.Database.getEntry(path,{softFail:true});
    const entries=Array.isArray(result) ? result : [result];
    const files=entries.flatMap(e=>typeof e==='string' ? [e] : e?.getAllFiles?.() ?? []).flat(Infinity)
      .filter(f=>typeof f==='string' && !audioFile(f));
    if (!files.length) return {ms:null,variants:false};
    const entry=entries[0];
    const clone=entry?.clone?.() ?? entry;
    let file=typeof clone?.getPreviewFile==='function' ? clone.getPreviewFile(path) : files[0];
    if (typeof file!=='string' || audioFile(file)) file=files[0];
    const variants=new Set(files).size>1;
    if (!durationCache.has(file)) {
      const probe=/\.(webm|mp4|m4v|mov|ogv)(?:[?#].*)?$/i.test(file) ? videoLength(file)
        : /\.json(?:[?#].*)?$/i.test(file) ? spriteLength(file) : Promise.resolve(null);
      durationCache.set(file,Promise.resolve(probe).catch(()=>null));
      void durationCache.get(file).then(ms=> {if (ms===null) durationCache.delete(file);});
    }
    return {ms:await durationCache.get(file),variants};
  } catch {return {ms:null,variants:false};}
}

