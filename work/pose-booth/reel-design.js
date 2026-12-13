export const reelSize={width:1080,height:1920};
export const cameraClipSize={width:720,height:540};
export const sizeFor=clean=>clean?cameraClipSize:reelSize;
export function createCleanPainter(ctx){
  const {width,height}=cameraClipSize;
  // The captured source is already 4:3 and mirrored consistently with the booth preview.
  return (shot,image)=>{if(image)ctx.drawImage(image,0,0,width,height)};
}
const W=720,H=1280;
const ease=n=>{const x=Math.max(0,Math.min(1,n));return x*x*(3-2*x)};
const hangul=/[가-힣ㄱ-ㅎㅏ-ㅣ]/;
const lyricFaces={
  en:{family:'Lyric-Fraunces',path:'./fonts/Fraunces-Variable.ttf',weight:'100 900'},
  ko:{family:'Lyric-Gowun-Dodum',path:'./fonts/GowunDodum-Regular.woff2',weight:'400'}
};
export async function prepareReelFonts(set,root,captions=[]){
  if(!set||typeof FontFace!=='function')return;
  const text=captions.join(' ');
  const faces=hangul.test(text)?[lyricFaces.ko,lyricFaces.en]:[lyricFaces.en];
  await Promise.allSettled(faces.map(async face=>{
    const url=new URL(face.path,root);
    const loaded=new FontFace(face.family,'url("'+url.href+'")',{weight:face.weight});
    set.add(await loaded.load());
  }));
}

export function planReel(preset){
  const length=preset.highlightEnd-preset.highlightStart;
  const n=preset.lines.length;
  const ids=preset.lines.map((_,i)=>i);
  const events=preset.lines.map((line,i)=>{
    const landing=Math.min(line.captureTime+.15,length-.03);
    const next=(preset.lines[i+1]?.captureTime??length)+.15;
    const slide=Math.min(landing+1.18,next-.34);
    return {i,t:landing,slide:Math.max(landing+.19,slide),end:i===n-1?length:Math.min(next-.015,Math.max(landing+.49,slide+.30)),last:i===n-1};
  });
  const gap=10,rackWidth=Math.min(60,(522-gap*(n-1))/n);
  const rack={x:360-(n*rackWidth+(n-1)*gap)/2,y:1089,gap};
  function at(second){
    let i=n-1;
    while(i>0&&second<preset.lines[i].time)i--;
    const cue=preset.lines[i],out=preset.lines[i+1]?.time??length;
    const pop=events.findLast(p=>second>=p.t&&second<p.end);
    const settled=events.filter(p=>!p.last&&second>=p.end);
    return {i,cue,presetId:preset.id,last:i===n-1,moment:second-cue.time,cueLength:out-cue.time,pop,settled,elapsed:second,rack:{...rack,w:rackWidth,h:rackWidth*1.2}};
  }
  return {length,ids,events,at};
}
export function reelFrameIndex(frames,t){
  let lo=0,hi=frames.length-1;
  while(lo<hi){const m=Math.ceil((lo+hi)/2);if(frames[m].t<=t)lo=m;else hi=m-1}
  return lo;
}
const clamp=n=>Math.max(0,Math.min(1,n));
const rise=n=>1-Math.pow(1-clamp(n),3);
// Positive splits finish on an accent. Negative splits open on the accented phrase.
const edit={
  'santa-tell-me':[-3,0,5,-3,6],
  'first-snow':[2,0,-4,0,2,5],
  'let-it-snow':[5,0,4,-3,0,5,0,-3]
};
// The video dimensions stay constant; picture and type are re-anchored on cue cuts.
const compositions={
  center:{video:[58,223],type:[360,964,'center',540],print:[484,638]},
  left:{video:[34,300],type:[611,971,'right',510],print:[56,667]},
  top:{video:[81,451],type:[99,300,'left',522],print:[86,833]},
  right:{video:[83,283],type:[96,964,'left',510],print:[476,657]}
};
const arrangement={
  'first-snow':['center','left','top','right','left','center'],
  'santa-tell-me':['center','top','left','right','center'],
  'let-it-snow':['center','left','right','top','left','right','center','top']
};
const defaultCuts=['center','left','top','right'];
export function reelComposition(id,cut){
  return compositions[arrangement[id]?.[cut]??defaultCuts[cut%defaultCuts.length]];
}
function lyricLayout(ctx,text,shot,limit){
  const words=text.trim().split(/\s+/);
  // The split is only editorial; words, spelling and order are never changed.
  const split=text===shot.cue.caption?edit[shot.presetId]?.[shot.i]||0:0;
  const parts=split&&Math.abs(split)<words.length
    ?[words.slice(0,Math.abs(split)).join(' '),words.slice(Math.abs(split)).join(' ')]
    :[text.trim()];
  const ko=hangul.test(text),face=ko?lyricFaces.ko:lyricFaces.en;
  const fallback=ko?'"Apple SD Gothic Neo",sans-serif':'Georgia,serif';
  const compact=shot.i%3===1;
  const result=parts.flatMap((part,i)=>{
    const accent=parts.length>1&&(split<0?i===0:i===1);
    const size=parts.length===1?(compact?36:41):accent?(ko?50:48):30;
    let px=size;const weight=ko?400:accent?530:410;
    const font=()=>weight+' '+px+'px '+'"'+face.family+'",'+fallback;
    function wrap(){
      ctx.font=font();
      const rows=[];let line='';
      for(const word of part.split(/\s+/)){
        const next=line?line+' '+word:word;
        if(line&&ctx.measureText(next).width>limit){rows.push(line);line=''}
        if(ctx.measureText(word).width<=limit){line=line?line+' '+word:word;continue}
        for(const char of word){
          if(line&&ctx.measureText(line+char).width>limit){rows.push(line);line=''}
          line+=char;
        }
      }
      if(line)rows.push(line);
      return rows;
    }
    let rows=wrap();
    while(rows.length>(parts.length===1?2:1)&&px>24){px-=2;rows=wrap()}
    return rows.map(row=>({row,font:font(),size:px,ink:accent?'#ffd0b4':'#fcf0e8'}));
  });
  let y=0;
  for(const line of result){line.y=y+line.size/2;y+=line.size+9}
  const mid=(y-9)/2;
  return result.map(line=>({...line,y:line.y-mid}));
}
function drawLyric(ctx,layout,shot,reduced,scene){
  const [x,anchor,align,width]=scene.type;
  const age=shot.moment;
  const out=reduced||shot.last?1:ease((shot.cueLength-age)/.16);
  if(out<=0)return;
  const motion=align==='left'?-1:align==='right'?1:0;
  ctx.save();ctx.textAlign=align;ctx.textBaseline='middle';
  // Keep captions within the central safe area, away from the edges and the photo dock.
  ctx.beginPath();ctx.rect(39,169,642,915);ctx.clip();
  for(let i=0;i<layout.length;i++){
    const line=layout[i],m=age-(i>0?.14:0);
    const phase=reduced?1:rise(m/.44);
    const alpha=reduced?1:ease(m/.23)*out;
    if(alpha<=0)continue;
    ctx.font=line.font;ctx.fillStyle=line.ink;ctx.globalAlpha=alpha;
    const y=anchor+line.y+(1-phase)*(motion?7:16);
    ctx.fillText(line.row,x+motion*(1-phase)*15,y,width);
  }
  ctx.restore();
}

function cover(c,img,x,y,w,h){
  const sw=img.naturalWidth||img.width,sh=img.naturalHeight||img.height;
  const iw=Math.min(sw,sh*w/h),ih=iw*h/w;
  c.drawImage(img,(sw-iw)/2,(sh-ih)/2,iw,ih,x,y,w,h);
}
function print(ctx,image,x,y,w,h,alpha=1,shadow=0){
  if(!image||!alpha)return;
  const edge=Math.max(4,w*.034);
  ctx.save();ctx.globalAlpha=alpha;
  ctx.shadowColor='#0009';ctx.shadowBlur=shadow;ctx.shadowOffsetY=shadow*.45;
  ctx.fillStyle='#f4eee4';ctx.fillRect(x,y,w,h);
  ctx.shadowColor='transparent';
  // Keep the photograph undistorted inside the portrait paper, like an instant print.
  const iw=w-edge*2,ih=iw*.75;
  cover(ctx,image,x+edge,y+Math.max(edge,(h-ih)*.35),iw,ih);
  ctx.restore();
}
function slot(r,i){return{x:r.x+i*(r.w+r.gap),y:r.y,w:r.w,h:r.h}}
const interpolate=(a,b,t)=>a+(b-a)*t;

const mist=Array.from({length:22},(_,i)=>{
  const fraction=n=>n-Math.floor(n),u=fraction(i*.618034+.17),v=fraction(i*.414214+.25);
  const top=i<12;
  return {x:top?70+580*u:i%2?15+5*u:699+5*u,y:v*(top?116:930),
    speed:top?12+15*u:16+14*u,r:.85+1.75*v,alpha:.18+.20*u,top,phase:7*u};
});
function winterDust(ctx,time){
  ctx.save();ctx.fillStyle='#f5dfd6';
  for(const flake of mist){
    const span=flake.top?116:930,progress=((flake.y+flake.speed*time)%span)/span;
    const x=flake.x+Math.sin(time*.7+flake.phase)*(flake.top?8:2);
    const y=(flake.top?65:140)+progress*span;
    ctx.globalAlpha=flake.alpha*ease(progress/.13)*ease((1-progress)/.14);
    ctx.beginPath();ctx.arc(x,y,flake.r,0,2*Math.PI);ctx.fill();
  }
  ctx.restore();
}
function printGlint(ctx,x,y,w,h,age,scene,last){
  if(age<=.055||age>=.43)return;
  const [vx,vy]=scene.video,[ax,ay,align,limit]=scene.type;
  const l=align==='left'?ax:align==='right'?ax-limit:ax-limit/2;
  const inside=(px,py,bx,by,bw,bh)=>px>bx&&px<bx+bw&&py>by&&py<by+bh;
  // Offset from the two paper corners, never on the video or within the lyric block.
  const candidates=[[x+w+11,y+19],[x-10,y+h-18]];
  for(let i=0;i<candidates.length;i++){
    const [px,py]=candidates[i],t=(age-.055-i*.06)/.31;
    if(t<=0||t>=1||px<26||px>692||inside(px,py,vx-20,vy-20,644,493)
      ||inside(px,py,l-16,ay-85,limit+32,170))continue;
    const opacity=Math.sin(Math.PI*t)**2;
    const size=(last?9:i?7:8.2)*(.62+.38*opacity);
    ctx.save();ctx.translate(px,py);ctx.globalAlpha=(i?.52:.69)*opacity;
    ctx.fillStyle='#ffe6c5';
    ctx.beginPath();ctx.moveTo(0,-size);ctx.quadraticCurveTo(size*.14,-size*.16,size*.68,0);
    ctx.quadraticCurveTo(size*.14,size*.16,0,size);ctx.quadraticCurveTo(-size*.14,size*.16,-size*.68,0);
    ctx.quadraticCurveTo(-size*.14,-size*.16,0,-size);ctx.fill();ctx.restore();
  }
}
export function createReelPainter(ctx,reduced=false){
  ctx.setTransform(ctx.canvas.width/W,0,0,ctx.canvas.height/H,0,0);
  const matte=ctx.createRadialGradient(350,455,65,355,580,900);
  matte.addColorStop(0,'#282022');matte.addColorStop(.50,'#1b1719');matte.addColorStop(1,'#100e10');
const layouts=new Map();
  function getLayout(shot,caption,scene){
    const key=shot.presetId+'|'+shot.i+'|'+caption;
    if(!layouts.has(key))layouts.set(key,lyricLayout(ctx,caption,shot,scene.type[3]));
    return layouts.get(key);
  }
  return (shot,image,prints,caption)=>{
    const scene=reelComposition(shot.presetId,shot.i),[vx,vy]=scene.video,vw=604,vh=453;
    ctx.fillStyle=matte;ctx.fillRect(0,0,W,H);
    if(!reduced)winterDust(ctx,shot.elapsed);
    // The frame moves with the video at the lyric cut. No change in crop, size, or mirror.
    ctx.save();ctx.shadowColor='#080609c7';ctx.shadowBlur=23;ctx.shadowOffsetY=10;
    ctx.fillStyle='#191518';ctx.fillRect(vx-7,vy-7,vw+14,vh+14);ctx.restore();
    ctx.strokeStyle='#665256';ctx.lineWidth=1;ctx.strokeRect(vx-7.5,vy-7.5,vw+15,vh+15);
    if(image){
      cover(ctx,image,vx,vy,vw,vh);
      ctx.fillStyle='#b96f4711';ctx.fillRect(vx,vy,vw,vh);
    }

    for(const p of shot.settled){
      const b=slot(shot.rack,p.i);print(ctx,prints.get(p.i),b.x,b.y,b.w,b.h,1,6);
    }
    if(shot.pop){
      const p=shot.pop,img=prints.get(p.i),d=shot.elapsed-p.t;
      const popIn=reduced?1:ease(d/.18);
      const move=p.last?0:(reduced?Number(shot.elapsed>=p.end):ease((shot.elapsed-p.slide)/Math.max(.03,p.end-p.slide)));
      const target=slot(shot.rack,p.i);
      const [px,py]=reelComposition(shot.presetId,p.i).print;
      const x=interpolate(px,target.x,move),y=interpolate(py+(1-popIn)*10,target.y,move);
      const w=interpolate(156,target.w,move),h=interpolate(198,target.h,move);
      ctx.save();ctx.translate(x+w/2,y+h/2);
      const tilt=reduced?0:(p.i%2?1:-1)*.045*(1-move)*(.72+.28*(1-rise(d/.24)));
      ctx.rotate(tilt);
      print(ctx,img,-w/2,-h/2,w,h,popIn,12-6*move);
      ctx.restore();
      if(img&&!reduced)printGlint(ctx,x,y,w,h,d,scene,p.last);
    }
if(caption?.trim())drawLyric(ctx,getLayout(shot,caption,scene),shot,reduced,scene);

  };
}
