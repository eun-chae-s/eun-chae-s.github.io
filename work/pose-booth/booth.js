import { photo,filtered,drawStrip,asBlob,canExport,makeReel,motionFrame } from './export.js';
import {tr,local,localizePage,ko} from './i18n.js';
localizePage();
const $=id=>document.getElementById(id);
const camera=$('camera'), status=$('status'), out=$('output-status'),strip=$('strip');
const files=$('upload'), cards=$('presets'), result=$('result');
let presets=[],preset,shots=[],variants=[],motions=[],captions=[],stream,serial=0,running=false,connecting=false,exporting=false,loading=false,frameId=0,date=new Date();
let lastReel=null,lastReelName=null,reelURL=null,audio;
const mmss=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
const range=p=>mmss(p.highlightStart)+'–'+mmss(p.highlightEnd);
const pad=n=>String(n+1).padStart(2,'0');
const next=()=>new Promise(requestAnimationFrame);
const imageURLs=new Set();
const lyricDrafts=new Map();
const busy=()=>running||connecting||loading;
const selection=q=>document.querySelector('input[name='+q+']:checked').value;
const ready=()=>!!stream?.getVideoTracks().some(t=>t.readyState==='live')&&camera.readyState>=2;
const settings=()=>({filter:selection('filter'), frame:selection('frame'), title:preset.title,artist:preset.artist,date});
const stem=()=>('ronglab002-'+preset.id+'-'+date.toLocaleDateString('en-CA')).replace(/[^a-zA-Z0-9_-]/g,'-');
const cue=(index,line,hint='')=>{$('cue-index').textContent=index;$('cue').textContent=line;$('pose').textContent=hint};
function update(){
  $('start').disabled=!preset||!ready()||busy();$('open-camera').disabled=!preset||busy();
  $('stop').hidden=!running&&!stream;
  $('stop').textContent=running?tr('촬영 중단'):tr('카메라 끄기');
  for(const b of cards.querySelectorAll('button'))b.disabled=busy();
  for(const x of [$('custom-use'),files,$('save-strip'),$('share'),$('save-reel'),$('share-reel'),$('lyric-paste'),$('lyric-apply')])x.disabled=busy();
  for(const x of document.querySelectorAll('#shots button,#shots input,.results fieldset input,#caption-inputs input'))x.disabled=busy();
  $('reel-close').disabled=exporting;
  const savingBlocked=exporting||busy()||!canExport()||!motions.length||!motions.every(clip=>clip?.frames.length);
  $('save-reel').disabled=savingBlocked;$('save-clean').disabled=savingBlocked;
}
function stopCamera(){
  const old=stream;stream=null;for(const t of old?.getTracks()||[])t.stop();camera.pause();camera.srcObject=null;camera.hidden=true;update();
}
function resetReelDownload(){
  if(reelURL)URL.revokeObjectURL(reelURL);
  reelURL=null;lastReel=null;lastReelName=null;$('reel-result').hidden=true;
}
function clearThumbs(){for(const url of imageURLs)URL.revokeObjectURL(url);imageURLs.clear()}
function choose(p){
  if(busy()||preset===p)return;
  if(shots.some(Boolean)&&!confirm(tr('지금까지 찍은 사진을 지우고 새 프리셋을 열까요?')))return;
  preset=p;shots=Array(p.lines.length).fill(null);motions=Array(p.lines.length).fill(null);captions=lyricDrafts.get(p.id)?.slice()??p.lines.map(l=>l.caption??l.lyric);variants=[];date=new Date();clearThumbs();
  result.hidden=true;out.textContent='';$('shots').replaceChildren();$('pose-list').replaceChildren();
  for(const b of cards.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.id===p.id));
  for(const line of p.lines){const li=document.createElement('li'),b=document.createElement('b');b.textContent=line.lyric;li.append(b,' · '+line.poseGuide);$('pose-list').append(li)}
  cue(p.lines.length+' / POSES',p.title,p.artist?local('Instagram 음원 기준 ','Instagram audio cue ')+range(p):tr('내가 만든 포즈 타이밍'));
  const source=$('lyric-source');
  if(p.lyricsSource)source.href=p.lyricsSource;
  source.hidden=!p.lyricsSource;
  $('lyric-guide').textContent=p.lines.every(line=>line.caption)
    ? local(range(p)+' 구간 · 기본 가사 '+p.lines.length+'줄이 들어 있어요. 바꾸면 이 탭에서만 적용돼요.',
      range(p)+' highlight · '+p.lines.length+' preset lyric lines. Edits only apply in this tab.')
    : local(
    range(p)+' 구간 · '+p.lines.length+'줄. 컷 순서대로 넣으면 영상 하단에 나와요. 아직 입력하지 않으면 포즈 문구가 나와요.',
    range(p)+' highlight · '+p.lines.length+' lines. Paste in shot order. Untouched captions use the original pose cues.'
  );
  $('lyric-status').textContent='';
  $('lyric-paste').value=p.lines.every(line=>line.caption)||lyricDrafts.has(p.id)?captions.join(String.fromCharCode(10)):'';
  $('caption-inputs').replaceChildren(...p.lines.map((line,i)=>{
    const label=document.createElement('label');label.textContent=pad(i);
    const field=document.createElement('input');field.type='text';field.maxLength=120;field.value=captions[i];
    field.setAttribute('aria-label',local('릴스 문구 ','Reel caption ')+pad(i));
    field.oninput=()=>{captions[i]=field.value.trim();if(preset.id!=='custom')lyricDrafts.set(preset.id,captions.slice());out.textContent=''};
    label.append(field);return label;
  }));
  status.textContent=ready()?tr('촬영 시작을 누르면 3초 뒤 포즈가 뜨기 시작해요.'):tr('카메라를 켜거나 사진을 넣어 주세요.');
  update();
}
async function setup(){
  if(connecting||running||!preset)return false;
  if(ready())return true;
  if(!navigator.mediaDevices?.getUserMedia){status.textContent=tr('카메라를 열 수 없어요. HTTPS나 localhost에서 열거나 사진을 넣어 주세요.');return false}
  connecting=true;update();
  try{
    stopCamera();
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'user'},width:{ideal:1280},height:{ideal:960}},audio:false});
    stream.getVideoTracks()[0].addEventListener('ended',()=>{
      if(stream?.getVideoTracks().every(t=>t.readyState==='ended')){
        if(running)cancel(tr('카메라 연결이 끊겼어요. 이미 찍은 컷은 남겼어요.'));
        else {stopCamera();status.textContent=tr('카메라가 꺼졌어요. 다시 켜거나 사진을 넣어 주세요.')}
      }
    });
    camera.srcObject=stream;camera.hidden=false;
    await camera.play();
    const deadline=performance.now()+4000;
    while(!ready()&&performance.now()<deadline)await next();
    if(!ready())throw new Error();
    status.textContent=tr('카메라가 켜졌어요. 거울 모드로 보여요.');
    return true;
  }catch{
    stopCamera();status.textContent=tr('카메라를 열지 못했어요. 권한을 확인하거나 사진 넣기를 사용해 주세요.');return false;
  }finally{connecting=false;update()}
}
function shutter(){
  const flash=$('flash');flash.classList.remove('active');void flash.offsetWidth;flash.classList.add('active');
  if(audio?.state==='running'&&$('sound').checked){
    const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();
    o.type='triangle';o.frequency.setValueAtTime(290,t);o.frequency.exponentialRampToValueAtTime(95,t+.065);
    g.gain.setValueAtTime(.08,t);g.gain.exponentialRampToValueAtTime(.001,t+.075);
    o.connect(g).connect(audio.destination);o.start(t);o.stop(t+.08);
  }
}
function enableShutter(){
  if($('sound').checked&&(window.AudioContext||window.webkitAudioContext)){
    try{audio??=new (window.AudioContext||window.webkitAudioContext)();audio.resume().catch(()=>{})}catch{}
  }
}
function displayFrame(i){
  const q=preset.lines[i];cue(pad(i)+' / '+String(shots.length).padStart(2,'0'),q.lyric,q.poseGuide);
}
function capture(i){
  if(!ready())throw new Error(tr('카메라 프레임을 읽지 못했어요.'));
  shots[i]=photo(camera,{mirror:true});shutter();
}
function finish(){
  running=false;cancelAnimationFrame(frameId);stopCamera();render();update();
  if(shots.every(Boolean)){cue('CONTACT SHEET READY',tr('다 찍었어요'));status.textContent=tr('아래 현상소에서 보정하고 저장할 수 있어요.');result.scrollIntoView({block:'start',behavior:'instant'})}
  else status.textContent=tr('비어 있는 컷은 아래에서 채우거나 다시 촬영할 수 있어요.');
}
function cancel(message=tr('촬영을 중단했어요. 이미 찍은 컷은 남겼어요.')){
  serial++;running=false;cancelAnimationFrame(frameId);stopCamera();render();cue('PAUSED',tr('잠시 멈췄어요'));status.textContent=message;update();
}
async function shoot(index=null){
  if(!preset||busy())return;
  if(index===null&&shots.some(Boolean)&&!confirm(tr('처음부터 다시 찍을까요? 기존 컷은 새로 찍는 컷부터 바뀌어요.')))return;
  enableShutter();
  if(!ready()&&!(await setup()))return;
  if(running)return;
  const id=++serial;running=true;update();status.textContent=tr('포즈를 따라 하고 셔터까지 잠깐 멈춰보세요.');
  const start=performance.now()+3000;
  let last=-1, shown=-1, captured=0, active=-1, frames=[], pendingShot=null;
  const lines=preset.lines;
  const sessionLength=preset.highlightEnd-preset.highlightStart;
  const duration=i=>(lines[i+1]?.time??sessionLength)-lines[i].time;
  function sample(relative){
    if(!frames.length||relative-frames[frames.length-1].t>=1/15){
      const url=motionFrame(camera);if(url)frames.push({t:relative,url});
    }
  }
  function saveMotion(i){
    if(i>=0&&frames.length)motions[i]={frames,duration:duration(i)};
  }
  function tick(now){
    if(id!==serial)return;
    try{
      const elapsed=(now-start)/1000;
      if(elapsed<0){
        const count=Math.ceil(-elapsed);
        if(count!==last){last=count;cue('GET READY',String(count),index!==null?lines[index].poseGuide:'')}
      }else if(index!==null){
        if(shown!==index){displayFrame(index);shown=index}
        sample(elapsed);
        if(!pendingShot&&elapsed>=lines[index].captureTime-lines[index].time){
          pendingShot=photo(camera,{mirror:true});shutter();
        }
        if(elapsed>=duration(index)){shots[index]=pendingShot;saveMotion(index);finish();return}
      }else{
        if(elapsed>=sessionLength){
          if(captured===lines.length)saveMotion(active);
          finish();return;
        }
        const i=lines.reduce((n,line,j)=>elapsed>=line.time?j:n,0);
        if(i!==active){
          if(active>=0&&captured>active)saveMotion(active);
          active=i;frames=[];displayFrame(i);
        }
        sample(elapsed-lines[i].time);
        if(elapsed>=lines[i].captureTime&&captured<=i){capture(i);captured=i+1;motions[i]=null}
      }
      frameId=requestAnimationFrame(tick);
    }catch(e){cancel(e.message+tr(' 이미 찍은 컷은 남겼어요.'))}
  }
  frameId=requestAnimationFrame(tick);
}
async function decode(file){
  if(!file||file.size>22*1024*1024)throw Error(tr('22MB 이하의 사진만 넣을 수 있어요.'));
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;
    await img.decode();
    return photo(img);
  }catch{throw Error(tr('읽을 수 없는 사진이에요. JPG, PNG 또는 WebP로 시도해 주세요.'))}
  finally{URL.revokeObjectURL(url)}
}
async function upload(list,index=null){
  if(!preset||busy()||!list.length)return;
  loading=true;update();
  let ok=0,errors=[];
  const incoming=Array.from(list).slice(0,index===null?shots.length:1);
  try{
    for(let i=0;i<incoming.length;i++){
      try{shots[index??i]=await decode(incoming[i]);motions[index??i]=null;ok++}
      catch(e){errors.push(e.message)}
    }
  }finally{loading=false;render();update()}
  status.textContent=local(ok+'컷을 넣었어요.','Imported '+ok+(ok===1?' photo.':' photos.'))+(errors.length?' '+errors[0]:'')+(list.length>incoming.length?' 프리셋 컷 수까지만 넣었어요.':'');
  if(ok){cue('IMPORT / '+ok+' FRAMES',tr('사진을 넣었어요'));result.scrollIntoView({block:'start',behavior:'instant'})}
}
function dload(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.download=name;a.href=url;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function shareFile(blob,name){
  const item=new File([blob],name,{type:blob.type});
  if(navigator.canShare?.({files:[item]})&&navigator.share){
    try{await navigator.share({files:[item]});return}
    catch(e){if(e.name==='AbortError')return}
  }
  dload(blob,name);out.textContent=tr('이 브라우저에선 공유 대신 파일을 저장했어요.');
}
function btn(text,handle){
  const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=()=>Promise.resolve().then(handle).catch(e=>{out.textContent=e.message});return b;
}
let galleryToken=0;
function render(){
  if(!preset)return;
  if(!shots.some(Boolean)&&result.hidden)return;
  result.hidden=false;
  const token=++galleryToken;
  clearThumbs();
  variants=shots.map(p=>p&&filtered(p,selection('filter')));
  drawStrip(strip,variants,settings());
  const nodes=preset.lines.map((line,i)=>{
    const card=document.createElement('div');card.className='shot';
    const number=document.createElement('div');number.textContent=pad(i)+' · '+line.lyric;
    if(variants[i]){
      const img=document.createElement('img');img.alt=local(pad(i)+'번 촬영 컷','Photo '+pad(i));
      asBlob(variants[i],'image/jpeg',.77).then(b=>{
        if(token!==galleryToken)return;
        const url=URL.createObjectURL(b);imageURLs.add(url);img.src=url;
      }).catch(()=>{});
      card.append(img);
    }
    card.append(number,btn(shots[i]?tr('다시 찍기'):tr('이 컷 찍기'),()=>shoot(i)));
    const label=document.createElement('label');label.className='button upload';label.textContent=tr('사진 선택');
    const input=document.createElement('input');input.type='file';input.accept='image/*';
    input.setAttribute('aria-label',local(pad(i)+'번 사진 선택','Import photo '+pad(i)));input.onchange=()=>upload(input.files,i);label.append(input);card.append(label);
    if(variants[i])card.append(btn(tr('개별 JPG'),async()=>dload(await asBlob(variants[i],'image/jpeg',.93),stem()+'-'+pad(i)+'.jpg')));
    return card;
  });
  $('shots').replaceChildren(...nodes);
  $('align').textContent=!canExport()
    ? tr(tr('현재 브라우저에서는 MP4 저장을 지원하지 않아요. 최신 Safari 또는 Chrome을 사용해 보세요.'))
    : !motions.every(clip=>clip?.frames.length)
    ? tr(tr('촬영된 컷을 모두 채워야 릴스를 만들 수 있어요. 사진 업로드는 스트립 전용이에요.'))
    : preset.artist
    ? local('Instagram에서 '+preset.artist+' · '+preset.title+'의 '+mmss(preset.highlightStart)+' 부근을 첫 컷에 맞춰 보세요. 음원 제공 여부는 계정과 지역에 따라 달라요.',
      'In Instagram, match the first cut to '+preset.artist+' · '+preset.title+' around '+mmss(preset.highlightStart)+'. Music availability varies by account and region.')
    : local('첫 컷에 맞춰 Instagram에서 원하는 음원을 붙여 보세요.','Match the music to your first cut in Instagram.');
  update();
}
$('lyric-apply').onclick=()=>{
  if(!preset||busy())return;
  const lines=$('lyric-paste').value.split(String.fromCharCode(10)).map(x=>x.trim()).filter(Boolean);
  if(lines.length!==preset.lines.length||lines.some(x=>x.length>120)){
    $('lyric-status').textContent=local('정확히 '+preset.lines.length+'줄을 넣어 주세요. 한 줄은 최대 120자예요.',
      'Enter exactly '+preset.lines.length+' lines, up to 120 characters per line.');
    return;
  }
  captions=lines;
  if(preset.id!=='custom')lyricDrafts.set(preset.id,lines.slice());
  [...$('caption-inputs').querySelectorAll('input')].forEach((f,i)=>{f.value=lines[i]});
  out.textContent='';
  $('lyric-status').textContent=local('영상 자막 '+lines.length+'줄을 적용했어요. 포즈 안내는 그대로예요.',
    lines.length+' reel captions applied. The pose directions stay the same.');
};
$('open-camera').onclick=setup;
$('start').onclick=()=>shoot();
$('stop').onclick=()=>{if(running)cancel();else{stopCamera();status.textContent=tr('카메라를 껐어요.')}};
$('upload-label').addEventListener('click',()=>{if(!preset)status.textContent=tr('곡 또는 내 포즈를 먼저 골라 주세요.')});
files.onchange=()=>{upload(files.files).finally(()=>{files.value=''})};
$('custom-use').onclick=()=>{
  const lines=$('custom-lines').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  const title=$('custom-title').value.trim();
  if(!title||lines.length<4||lines.length>8){status.textContent=tr('제목과 포즈 문구 4~8개를 넣어 주세요.');return}
  choose({id:'custom',title,artist:'',audioFile:null,highlightStart:0,highlightEnd:lines.length*3.5,
    lines:lines.map((lyric,i)=>({time:i*3.5,captureTime:i*3.5+2.6,lyric,poseGuide:''}))});
};
for(const el of document.querySelectorAll('.results input[type=radio]'))el.onchange=()=>{out.textContent='';render()};
$('save-strip').onclick=async()=>{try{dload(await asBlob(strip),stem()+'.png')}catch(e){out.textContent=e.message}};
$('share').onclick=async()=>{try{await shareFile(await asBlob(strip),stem()+'.png')}catch(e){out.textContent=e.message}};

async function exportClip(clean=false){
  if(exporting||busy()||!motions.length||!motions.every(clip=>clip?.frames.length))return;
  const label=preset.title+(clean?local(' · 촬영 구간',' · clean clip'):local(' · 릴스',' · reel')),filename=stem()+(clean?'-clean.mp4':'.mp4');
  const snapshot={preset,motions:motions.slice(),captions:captions.slice(),photos:shots.slice(),clean};
  const job=$('reel-job'),message=$('reel-status'),bar=$('reel-progress');
  let mode='worker';
  exporting=true;resetReelDownload();job.hidden=false;bar.hidden=false;bar.value=0;
  message.textContent=local('영상 준비 중 · ','Preparing reel · ')+label;
  update();
  try{
    lastReel=await makeReel({...snapshot,onMode:m=>{
      mode=m;job.dataset.mode=m;
      message.textContent=local(m==='worker'?'백그라운드로 만드는 중. 이 페이지에서 계속 작업해도 돼요.':'이 브라우저에서는 내보내는 동안 탭을 열어 둬 주세요.',
        m==='worker'?'Exporting in the background. You can keep using this page.':'Keep this tab visible while this browser exports.');
    },progress:p=>{
      bar.value=p*100;
      message.textContent=label+' · '+Math.floor(p*100)+'% · '+local(mode==='worker'?'백그라운드에서 만드는 중':'이 탭을 열어 둬 주세요',mode==='worker'?'Exporting in the background':'Keep this tab visible');
    }});
    reelURL=URL.createObjectURL(lastReel);lastReelName=filename;
    $('reel-link').href=reelURL;$('reel-link').download=filename;
    $('reel-result').hidden=false;
    message.textContent=local('MP4 준비 완료 · ','MP4 ready · ')+label;
  }catch(e){message.textContent=e.message}
  finally{bar.hidden=true;exporting=false;update()}
}
$('save-reel').onclick=()=>exportClip(false);
$('save-clean').onclick=()=>exportClip(true);
$('share-reel').onclick=()=>{if(lastReel)shareFile(lastReel,lastReelName).catch(e=>{$('reel-status').textContent=e.message})};
$('reel-close').onclick=()=>{if(!exporting){resetReelDownload();$('reel-job').hidden=true}};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)cancel(tr('탭을 벗어나서 촬영을 중단했어요.'))});
window.addEventListener('pagehide',()=>{if(running)cancel();else stopCamera()});
try{
  const response=await fetch('./presets.json');
  if(!response.ok)throw Error();
  presets=(await response.json()).map(p=>({...p,lines:p.lines.map(line=>ko||!line.en?line:{...line,...line.en})}));
  for(const p of presets){
    const b=btn('',()=>choose(p));b.className='track';b.dataset.id=p.id;
    b.setAttribute('aria-pressed','false');
    const title=document.createElement('strong'),meta=document.createElement('small');
    title.textContent=p.title;meta.textContent=p.artist+' · '+p.lines.length+local('컷',' shots')+' · '+range(p);
    b.append(title,meta);cards.append(b);
  }
  choose(presets[0]);
}catch{status.textContent=tr('곡 목록을 불러오지 못했어요. 새로고침하거나 내 포즈를 사용해 주세요.');update()}
