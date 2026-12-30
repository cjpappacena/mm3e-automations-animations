// Browse registered Sequencer keys. Opening a category never loads its media.
export function assetTree(paths) {
  const root = {children:new Map()};
  for (const path of paths) {
    let node = root;
    for (const part of path.split('.')) {
      if (!node.children.has(part)) node.children.set(part, {children:new Map()});
      node = node.children.get(part);
    }
    node.path = path;
  }
  return root;
}

export function browseAnimation(paths, initial, choose, title) {
  let selected = initial, generation = 0, player, video;
  const stop = () => {
    generation++;
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); video = null; }
    if (player) { player.destroy(true, {children:true}); player = null; }
  };
  const dialog = new foundry.applications.api.DialogV2({
    classes:['mm3e-animation-window'], window:{title}, position:{width:660},
    content:`<label>Search animations<input type="search" data-search></label>
      <div class="mm3e-asset-layout"><div class="mm3e-asset-tree"></div>
      <section><p data-selection></p><button type="button" data-preview>Preview asset</button>
      <div class="mm3e-media" aria-live="polite"></div></section></div>`,
    buttons:[{action:'use',label:'Use animation', callback:()=>choose(selected)},
      {action:'cancel',label:'Cancel',default:true}]
  });
  dialog.addEventListener('close',stop);
  dialog.addEventListener('render',()=>{
    const el=dialog.element, tree=el.querySelector('.mm3e-asset-tree'), search=el.querySelector('[data-search]');
    const media=el.querySelector('.mm3e-media'), preview=el.querySelector('[data-preview]');
    function showSelection() {
      stop(); media.replaceChildren();
      el.querySelector('[data-selection]').textContent=selected || 'Choose an animation';
      preview.disabled=el.querySelector('[data-action="use"]').disabled=!selected;
    }
    function branch(parent,node,expand) {
      for (const [name,child] of node.children) {
        if (child.path) {
          const button=document.createElement('button');
          button.type='button'; button.textContent=name; button.title=child.path;
          button.onclick=()=>{selected=child.path; showSelection();};
          parent.append(button);
        }
        if (child.children.size) {
          const group=document.createElement('details'), label=document.createElement('summary');
          label.textContent=name; group.append(label); parent.append(group);
          const fill=()=>{if (group.childElementCount===1) branch(group,child,expand);};
          group.ontoggle=()=>{if (group.open) fill();};
          if (expand) {fill(); group.open=true;}
        }
      }
    }
    function filter() {
      const words=search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const matches=words.length ? paths.filter(p=>words.every(w=>p.toLowerCase().includes(w))) : paths;
      tree.replaceChildren();
      if (!matches.length) tree.textContent='No matching animations.';
      if (words.length && matches.length>300) tree.append('Showing the first 300 matches. Refine your search for more.');
      branch(tree,assetTree(words.length ? matches.slice(0,300) : matches),!!words.length);
    }
    preview.onclick=async()=>{
      stop(); media.replaceChildren(); const ticket=generation;
      try {
        const entries=[Sequencer.Database.getEntry(selected,{softFail:true})].flat();
        const entry=entries.find(e=>e && typeof e!=='string' && e.getPreviewFile);
        const candidate=(entry?.clone?.() ?? entry)?.getPreviewFile(selected);
        const files=entries.flatMap(e=>typeof e==='string' ? [e] : e?.getAllFiles?.() ?? []).flat(Infinity);
        const file=[candidate,...files].find(f=>typeof f==='string' && /\.(webm|mp4|m4v|mov|ogv|png|webp|gif|jpe?g|svg|avif|json)(?:[?#]|$)/i.test(f));
        if (!file) throw Error('This entry has no supported preview file.');
        if (/\.json(?:[?#]|$)/i.test(file)) {
          const sheet=await PIXI.Assets.load(file);
          if (ticket!==generation) return;
          const frames=Object.values(sheet.animations ?? {})[0];
          if (!frames?.length) throw Error('This spritesheet has no animation frames.');
          player=new PIXI.Application({width:256,height:192,backgroundAlpha:0});
          const sprite=new PIXI.AnimatedSprite(frames);
          sprite.anchor.set(0.5); sprite.position.set(128,96);
          sprite.scale.set(Math.min(256/sprite.width,192/sprite.height));
          sprite.animationSpeed=(Number(sheet.data?.meta?.framerate)||30)/60;
          player.stage.addChild(sprite); media.append(player.view); sprite.play();
        } else {
          const movie=/\.(webm|mp4|m4v|mov|ogv)(?:[?#]|$)/i.test(file);
          const element=document.createElement(movie?'video':'img');
          if (movie) {video=element; video.controls=true; video.muted=true; video.loop=true;}
          element.onerror=()=>{if(ticket===generation) media.textContent='This file could not be previewed.';};
          element.src=file; media.append(element);
          if (movie) await element.play();
        }
      } catch(e) {if(ticket===generation) media.textContent=e.message;}
    };
    search.oninput=filter; showSelection(); filter();
  });
  void dialog.render({force:true});
  return dialog;
}
