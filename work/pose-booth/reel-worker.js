import {Muxer,ArrayBufferTarget} from './vendor/mp4-muxer.mjs';
import {sizeFor,planReel,reelFrameIndex,createReelPainter,createCleanPainter,prepareReelFonts} from './reel-design.js';
function decode(url) {
  const parts=url.split(',',2);
  const data=Uint8Array.from(atob(parts[1]),c=>c.charCodeAt(0));
  return createImageBitmap(new Blob([data],{type:parts[0].includes('png')?'image/png':'image/jpeg'}));
}
async function encode({preset,motions,captions,stills,reduced,clean=false}){
  const {width,height}=sizeFor(clean);
  if(!globalThis.VideoEncoder||!globalThis.OffscreenCanvas)throw new Error('UNSUPPORTED');
  const fps=24,plan=planReel(preset);
  const variants=clean?['avc1.420020','avc1.4d0020','avc1.640020']:['avc1.420028','avc1.4d0028','avc1.640028','avc1.420029'];
  let config;
  for(const codec of variants){
    const candidate={codec,width,height,framerate:fps,bitrate:clean?3500000:5600000,latencyMode:'realtime',avc:{format:'avc'}};
    try{if((await VideoEncoder.isConfigSupported(candidate)).supported){config=candidate;break}}catch{}
  }
  if(!config)throw new Error('UNSUPPORTED');
  const target=new ArrayBufferTarget();
  const muxer=new Muxer({target,video:{codec:'avc',width,height,frameRate:fps},fastStart:'in-memory'});
  const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)throw new Error('UNSUPPORTED');
  const painter=clean?createCleanPainter(ctx):createReelPainter(ctx,reduced), frames=Math.round(plan.length*fps);
  let encodeError=null, bitmap, lastKey='',previousPercent=0;
  const prints=new Map();
  const enc=new VideoEncoder({
    output(chunk,meta){try{muxer.addVideoChunk(chunk,meta)}catch(e){encodeError=e}},
    error(e){encodeError=e}
  });
  try{
    if(!clean){
      await prepareReelFonts(self.fonts,import.meta.url,captions);
      for(const i of plan.ids)if(stills[i])prints.set(i,await decode(stills[i]));
    }
    enc.configure(config);
    for(let k=0;k<frames;k++){
      if(encodeError)throw encodeError;
      const time=k/fps,shot=plan.at(time),motion=motions[shot.i];
      const fi=reelFrameIndex(motion.frames,shot.moment*motion.duration/shot.cueLength),key=shot.i+':'+fi;
      if(key!==lastKey){bitmap?.close();bitmap=await decode(motion.frames[fi].url);lastKey=key}
      painter(shot,bitmap,prints,captions[shot.i]);
      const timestamp=Math.round(k*1e6/fps),duration=Math.round((k+1)*1e6/fps)-timestamp;
      const vf=new VideoFrame(canvas,{timestamp,duration});
      try{enc.encode(vf,{keyFrame:k%24===0})}finally{vf.close()}
      if(k%24===23)await enc.flush();
      const percent=Math.floor((k+1)*100/frames);
      if(percent>=previousPercent+3){previousPercent=percent;postMessage({kind:'progress',value:(k+1)/frames})}
    }
    await enc.flush();if(encodeError)throw encodeError;
    muxer.finalize();return target.buffer;
  }finally{
    bitmap?.close();for(const image of prints.values())image.close();
    if(enc.state!=='closed')enc.close();
  }
}
self.onmessage=async({data})=>{
  try{const buffer=await encode(data);postMessage({kind:'done',buffer},[buffer])}
  catch(e){postMessage({kind:'error',reason:e.message==='UNSUPPORTED'?'unsupported':'encoding'})}
};
