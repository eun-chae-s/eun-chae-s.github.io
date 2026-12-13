import {sizeFor,planReel,reelFrameIndex,createReelPainter,createCleanPainter,prepareReelFonts} from './reel-design.js';
import {tr} from './i18n.js';
const dateFmt = new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit'});
const ink='#171719', white='#faf6f0';
export function photo(source,{mirror=false}={}) {
  const sw=source.videoWidth||source.naturalWidth||source.width;
  const sh=source.videoHeight||source.naturalHeight||source.height;
  if(!sw||!sh) throw new Error(tr('사진 프레임이 준비되지 않았어요.'));
  const c=document.createElement('canvas');c.width=960;c.height=720;
  const ctx=c.getContext('2d');
  const w=Math.min(sw,sh*4/3),h=w*3/4;
  if(mirror){ctx.translate(c.width,0);ctx.scale(-1,1)}
  ctx.drawImage(source,(sw-w)/2,(sh-h)/2,w,h,0,0,c.width,c.height);
  return c;
}
export function filtered(source,filter) {
  if(filter==='color')return source;
  const c=document.createElement('canvas');c.width=source.width;c.height=source.height;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0);
  const pixels=ctx.getImageData(0,0,c.width,c.height),p=pixels.data;
  for(let i=0;i<p.length;i+=4){
    const y=.2126*p[i]+.7152*p[i+1]+.0722*p[i+2];
    p[i]=filter==='vintage'?y*.84+39:y;
    p[i+1]=filter==='vintage'?y*.80+26:y;
    p[i+2]=filter==='vintage'?y*.75+16:y;
  }
  ctx.putImageData(pixels,0,0);return c;
}
function fit(ctx,text,x,y,max,font){
  ctx.font=font;
  const units=Array.from(text);
  let s=text;
  while(ctx.measureText(s).width>max&&units.length){units.pop();s=units.join('')+'…'}
  ctx.fillText(s,x,y);
}
export function drawStrip(canvas,shots,{frame,title,artist,date,filter}) {
  const photos=shots.filter(Boolean), w=540, pad=22, gap=15, imageW=w-2*pad-24, imageH=imageW*3/4;
  canvas.width=w;canvas.height=pad+photos.length*(imageH+gap)+128;
  const c=canvas.getContext('2d');
  c.fillStyle=frame==='black'?ink:white;c.fillRect(0,0,w,canvas.height);
  c.fillStyle=frame==='black'?white:ink;
  photos.forEach((p,i)=>{
    const y=pad+i*(imageH+gap);
    c.drawImage(p,pad,y,imageW,imageH);
    c.font='12px ui-monospace, monospace';c.fillText(String(i+1).padStart(2,'0'),w-pad-19,y+16);
  });
  const y=canvas.height-105;
  fit(c,title,pad,y+25,w-2*pad,'bold 28px system-ui, sans-serif');
  fit(c,artist?artist+' / '+dateFmt.format(date):dateFmt.format(date),pad,y+53,w-2*pad,'17px system-ui, sans-serif');
  c.font='15px ui-monospace, monospace';c.fillText('RONGLAB 002 / FLASH, PLEASE.',pad,y+84);
  return canvas;
}
export function asBlob(canvas,type='image/png',q) {
  return new Promise((ok,err)=>canvas.toBlob(b=>b?ok(b):err(new Error(tr('사진 파일을 만들지 못했어요.'))),type,q));
}
export function reelMime() {
  if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream) return null;
  return ['video/mp4;codecs=avc1.420028','video/mp4;codecs=avc1','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t))||null;
}

const reelCanvas=document.createElement('canvas');
reelCanvas.width=540;reelCanvas.height=405;
const reelCtx=reelCanvas.getContext('2d',{alpha:false});
export function motionFrame(video) {
  const sw=video.videoWidth,sh=video.videoHeight;
  if(!sw||!sh)return null;
  const w=Math.min(sw,sh*4/3),h=w*3/4;
  reelCtx.setTransform(-1,0,0,1,reelCanvas.width,0);
  reelCtx.drawImage(video,(sw-w)/2,(sh-h)/2,w,h,0,0,reelCanvas.width,reelCanvas.height);
  return reelCanvas.toDataURL('image/jpeg',.74);
}
const workerAvailable=()=>typeof Worker==='function'&&typeof VideoEncoder==='function'&&typeof OffscreenCanvas==='function';
export const canExport=()=>workerAvailable()||!!reelMime();
function workerExport(payload,progress){
  return new Promise((resolve,reject)=>{
    let worker;
    try{worker=new Worker(new URL('./reel-worker.js',import.meta.url),{type:'module'})}
    catch(e){reject(e);return}
    const finish=(cb,value)=>{worker.terminate();cb(value)};
    worker.onmessage=({data})=>{
      if(data.kind==='progress')progress(data.value);
      if(data.kind==='done')finish(resolve,new Blob([data.buffer],{type:'video/mp4'}));
      if(data.kind==='error')finish(reject,new Error(data.reason));
    };
    worker.onerror=e=>{e.preventDefault();finish(reject,new Error('worker unavailable'))};
    try{worker.postMessage(payload)}catch(e){finish(reject,e)}
  });
}
export async function makeReel({preset,motions,captions,photos,progress,onMode,clean=false}){
  if(!motions.every(clip=>clip?.frames.length))throw new Error(tr('촬영된 컷을 모두 채워야 릴스를 만들 수 있어요. 사진 업로드는 스트립 전용이에요.'));
  const plan=planReel(preset),stills=[];
  // Only the handful of selected shutter stills are encoded for overlays.
  if(!clean)for(const i of plan.ids)if(photos[i])
    stills[i]=filtered(photos[i],'mono').toDataURL('image/jpeg',.81);
  const snapshot={preset,motions,captions,stills,clean,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
  if(workerAvailable()){
    onMode('worker');
    try{return await workerExport(snapshot,progress)}catch(e){if(!reelMime())throw new Error(tr('이 브라우저에선 MP4를 만들 수 없어요. 최신 Safari 또는 Chrome에서 열어 주세요.'))}
  }
  onMode('foreground');return await makeForeground(snapshot,progress);
}
async function makeForeground({preset,motions,captions,stills,reduced,clean=false},progress){
  const type=reelMime();
  if(!type)throw new Error(tr('이 브라우저에선 MP4를 만들 수 없어요. 최신 Safari 또는 Chrome에서 열어 주세요.'));
  if(document.hidden)throw new Error(tr('영상 저장 중엔 이 탭을 열어둬야 해요. 다시 시도해 주세요.'));
  const canvas=document.createElement('canvas');
  const {width,height}=sizeFor(clean);canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d'),plan=planReel(preset),length=plan.length,painter=clean?createCleanPainter(ctx):createReelPainter(ctx,reduced);
  const cache=new Map(),prints=new Map();
  const get=(clip,i)=>{
    const {frames}=motions[clip],key=clip+':'+i;
    if(!cache.has(key)){const img=new Image();img.src=frames[i].url;cache.set(key,{img,clip,i})}
    return cache.get(key).img;
  };
  await Promise.all([...motions.map((m,i)=>get(i,0).decode()),...plan.ids.filter(i=>stills[i]).map(async i=>{
    const img=new Image();img.src=stills[i];await img.decode();prints.set(i,img);
  })]);
  if(!clean&&document.fonts)await prepareReelFonts(document.fonts,import.meta.url,captions);
  const overlay=sec=>{
    const shot=plan.at(sec),i=shot.i,clip=motions[i],t=shot.moment*clip.duration/shot.cueLength,j=reelFrameIndex(clip.frames,t);
    let image=get(i,j);
    for(let n=j+1;n<Math.min(clip.frames.length,j+7);n++)get(i,n);
    if(!image.complete||!image.naturalWidth){
      for(let n=j-1;n>=0&&n>=j-5;n--){const prior=get(i,n);if(prior.complete&&prior.naturalWidth){image=prior;break}}
      if(!image.complete||!image.naturalWidth)image=get(i,0);
    }
    for(const [key,v] of cache)if(v.i!==0&&(v.clip!==i||v.i<j-5||v.i>j+7))cache.delete(key);
    painter(shot,image,prints,captions[i]);
  };
  overlay(0);
  const stream=canvas.captureStream(30);
  try{
    let rec;
    try{rec=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:clean?3500000:5600000})}
    catch(e){if(type==='video/mp4'||!MediaRecorder.isTypeSupported('video/mp4'))throw e;rec=new MediaRecorder(stream,{mimeType:'video/mp4'})}
    const chunks=[];
    rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    return await new Promise((resolve,reject)=>{
      let frame=0,start=0,done=false;
      const clean=()=>{cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',onHide)};
      const fail=e=>{if(done)return;done=true;clean();if(rec.state!=='inactive')try{rec.stop()}catch{}reject(e)};
      const onHide=()=>{if(document.hidden)fail(new Error(tr('영상 저장 중엔 이 탭을 열어둬야 해요. 다시 시도해 주세요.')))};
      rec.onerror=()=>fail(new Error(tr('MP4 인코딩을 시작하지 못했어요.')));
      rec.onstop=async()=>{
        if(done)return;
        try{
          const b=new Blob(chunks,{type:'video/mp4'});
          const bytes=new Uint8Array(await b.slice(0,12).arrayBuffer());
          if(b.size<128||String.fromCharCode(...bytes.slice(4,8))!=='ftyp')throw new Error(tr('MP4 파일이 완성되지 않았어요. 다시 시도해 주세요.'));
          done=true;clean();resolve(b);
        }catch(e){fail(e)}
      };
      const tick=now=>{
        if(done)return;
        const sec=(now-start)/1000;
        try{
          overlay(Math.min(sec,length-.001));progress(Math.min(1,sec/length));
          if(sec>=length){if(rec.state!=='inactive')rec.stop();return}
          frame=requestAnimationFrame(tick);
        }catch(e){fail(e)}
      };
      document.addEventListener('visibilitychange',onHide);
      try{rec.start();start=performance.now();frame=requestAnimationFrame(tick)}catch(e){fail(e)}
    });
  }finally{for(const t of stream.getTracks())t.stop()}
}
