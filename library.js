const episodeSelect=$('episodes');
const episodes=new Map();
const feedURL='https://feeds.megaphone.fm/TPG3969164236';
function changeEpisodeURL(id){
  const url=new URL(location.href);
  if(id)url.searchParams.set('episode',id);else url.searchParams.delete('episode');
  history.replaceState(null,'',url);
}
let alignmentRequest, subtitleURL, bilingualURL;
function stopMatching(){
  alignmentRequest?.abort();
  if(bilingualURL){URL.revokeObjectURL(bilingualURL);bilingualURL=''}
  $('biLink').hidden=true;
  if(subtitleURL){URL.revokeObjectURL(subtitleURL);subtitleURL=''}
}
function clearLibrarySelection(){
  stopMatching();
  episodeSelect.value='';$('downloads').hidden=true;changeEpisodeURL('');
}
function showOptions(){
  const current=episodeSelect.value;
  episodeSelect.replaceChildren(new Option('选择节目',''));
  for(const e of [...episodes.values()].sort((a,b)=>b.date.localeCompare(a.date))){
    episodeSelect.add(new Option(e.date+' · '+e.title+(e.subtitle?'':' · 字幕待补'),e.id));
  }
  episodeSelect.value=current;episodeSelect.disabled=false;
}
async function openEpisode(id){
  const e=episodes.get(id);
  if(!e)return;
  const job=++revision;
  audio.pause();if(objectURL){URL.revokeObjectURL(objectURL);objectURL=''}
  stopMatching();audio.removeAttribute('src');audio.load();
  rate();setCueOffset(0);display([]);changeEpisodeURL(id);
  $('title').textContent=e.title;$('importer').open=false;$('downloads').hidden=true;
  $('origin').textContent=e.date+' · 正在连接官方音频';
  if(!e.subtitle){rows.setStatus('本集暂无字幕，可在「导入播客」中载入音频与字幕文件。');audio.src=e.audio;$('origin').textContent=e.date+' · 官方音频 · 字幕待补';return}
  rows.setStatus("正在读取本集字幕…");
  const ctl=new AbortController();alignmentRequest=ctl;
  const opts={signal:ctl.signal};
  const officialText=$('officialText');
  officialText.hidden=!e.officialTranscript;
  if(e.officialTranscript)officialText.href=e.officialTranscript;
  else officialText.removeAttribute('href');
  $('txtLink').href=e.text;$('srtLink').hidden=true;$('downloads').hidden=false;
  let worker,source;
  const useArchive=document.createElement('button');
  useArchive.type='button';
  useArchive.textContent='使用收录版时间播放';
  useArchive.onclick=()=>{
    if(job!==revision)return;
    ctl.abort();
    if(!audio.getAttribute('src'))audio.src=e.audio;
    display(source);
    rows.setStatus('正在使用收录版时间，广告片段可能有偏差。');
    $('origin').textContent=e.date+' · 收录版时间';
    audio.play().catch(()=>{});
  };
  const download=new AbortController();
  const cancelDownload=()=>download.abort();
  ctl.signal.addEventListener('abort',cancelDownload,{once:true});
  const timeout=setTimeout(cancelDownload,180000);
  try{
    // Read captions independently of the audio CDN so a slow or blocked
    // cross-origin request cannot suppress the published transcript.
    const mediaRequest=fetch(e.audio,{signal:download.signal})
      .then(r=>r.status===200?r.blob():null).catch(()=>null);
    const readCaptions=async path=>{
      const response=await fetch(path,opts);
      if(!response.ok)throw Error('caption file');
      return response.text();
    };

    try{source=parse(await readCaptions('civics/'+encodeURIComponent(id)+'.en-zh.srt'),true)}
    catch{source=parse(await readCaptions(e.subtitle))}
    if(job!==revision)return;
    prepareStudy(source,e);
    // Archive timings may describe a different ad insertion. Keep reading and
    // selection available until we have verified the exact playback bytes.
    display(source.map(({start,end,...cue})=>cue),false,true);
    rows.setStatus('正在核对音频版本。可先浏览逐句字幕，核对完成后自动跟随。');
    rows.status.after(useArchive);
    $('origin').textContent=e.date+' · 正在下载并核对音频，可先浏览字幕';
    const recording=await mediaRequest;
    if(job!==revision||ctl.signal.aborted)return;
    if(!recording)throw Error('audio');
    objectURL=URL.createObjectURL(recording);
    audio.src=objectURL;
    const anchors=await fetch('civics/'+encodeURIComponent(id)+'.anchors.json',opts).then(r=>r.json());
    if(job!==revision||ctl.signal.aborted)return;
    const tracks=[{anchors, source, text:e.text, edition:"原收录版"}];
    for(const name of e.audioVariants || []){
      const path='civics/'+encodeURIComponent(name);
      try{
        const [fingerprints,bilingual]=await Promise.all([
          fetch(path+'.anchors.json',opts).then(r=>r.json()),
          readCaptions(path+'.en-zh.srt')
        ]);
        const variant=parse(bilingual,true);
        prepareStudy(variant,e);
        tracks.push({anchors:fingerprints,source:variant,text:path+'.txt',edition:name.split('.').at(-1)});
      }catch(error){if(ctl.signal.aborted)throw error}
    }
    const bytes=await recording.arrayBuffer();
    if(job!==revision||ctl.signal.aborted)return;
    worker=new Worker('alignment-worker.js?v=2');
    const result=await new Promise((resolve,reject)=>{
      const abort=()=>reject(new DOMException('Episode changed','AbortError'));
      ctl.signal.addEventListener('abort',abort,{once:true});
      worker.onmessage=event=>{ctl.signal.removeEventListener('abort',abort);resolve(event.data)};
      worker.onerror=event=>{ctl.signal.removeEventListener('abort',abort);reject(Error(event.message))};
      worker.postMessage({bytes,tracks:tracks.map(track=>({anchors:track.anchors,source:track.source.map(({start,end},row)=>({start,end,row}))}))},[bytes]);
    });
    if(job!==revision||ctl.signal.aborted)return;
    if(!result.cues.length)throw Error('no match');
    const previousTrack=tracks[result.index],exactEdition=result.identical;
    const aligned=result.cues.map(({row,start,end})=>({...previousTrack.source[row],start,end}));
    $('txtLink').href=previousTrack.text;
    display(aligned);
    rows.setStatus('',exactEdition?'当前时段没有字幕':'当前时段没有匹配的字幕');

    const filename=e.audioVariants?.length?e.title+' - '+(exactEdition?previousTrack.edition:'本次音频匹配版'):e.title;
    subtitleURL=URL.createObjectURL(subtitleFile(cues));
    if(cues.every(c=>c.zh)){
      bilingualURL=URL.createObjectURL(subtitleFile(cues.map(c=>({...c,text:c.text+'\n'+c.zh}))));
      $('biLink').href=bilingualURL;$('biLink').download=filename+'.en-zh.srt';$('biLink').hidden=false;
    }
    $('srtLink').href=subtitleURL;$('srtLink').download=filename+'.srt';$('srtLink').hidden=false;
    $('origin').textContent=e.date+' · 官方音频 · 已对齐 '+cues.length+' 条字幕'+(previousTrack && cues.length===previousTrack.source.length?'（整集）':'，未匹配片段留白');
  }catch{
    if(job!==revision||ctl.signal.aborted)return;
    if(!objectURL)audio.src=e.audio;
    const status=cues.length?'未确认音频版本，可浏览逐句字幕或使用收录版时间播放。':'字幕文件读取失败，请重新选集或导入本地字幕。';
    rows.setStatus(status);
    $('origin').textContent=status;
  }finally{clearTimeout(timeout);ctl.signal.removeEventListener('abort',cancelDownload);worker?.terminate()}
}
episodeSelect.onchange=()=>{if(episodeSelect.value)openEpisode(episodeSelect.value)};
async function loadLibrary(){
  const wanted=new URL(location.href).searchParams.get('episode'),initialRevision=revision;
  let opened=false;
  try{
    const r=await fetch('civics/episodes.json');if(!r.ok)throw Error();
    for(const e of await r.json())episodes.set(e.id,e);
    showOptions();$('feedStatus').textContent='正在核对官方订阅源…';
    if(wanted&&episodes.has(wanted)&&revision===initialRevision){episodeSelect.value=wanted;openEpisode(wanted);opened=true}
  }catch{$('feedStatus').textContent='字幕目录暂时无法读取。'}
  try{
    const r=await fetch(feedURL,{signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error();
    const xml=new DOMParser().parseFromString(await r.text(),'application/xml');
    const items=[...xml.querySelectorAll('channel > item')];if(!items.length)throw Error();
    for(const item of items.slice(0,10)){
      const value=tag=>item.querySelector(tag)?.textContent.trim();
      const id=value('guid'),title=value('title'),source=item.querySelector('enclosure')?.getAttribute('url');
      if(!id||!title||!source)continue;
      const url=new URL(source);if(!['https:','http:'].includes(url.protocol))continue;
      const direct=source.match(/(?:^https:\/\/|\/)(traffic\.megaphone\.fm\/[A-Za-z0-9_-]+\.mp3)(?:\?|$)/i);
      const audio=direct?'https://'+direct[1]:source;
      episodes.set(id,{...episodes.get(id),id,title,audio,date:new Date(value('pubDate')).toISOString().slice(0,10)});
    }
    showOptions();$('feedStatus').textContent='已同步官方最近 10 集';
    if(wanted&&!opened&&revision===initialRevision&&episodes.has(wanted)){episodeSelect.value=wanted;openEpisode(wanted)}
  }catch{$('feedStatus').textContent=episodes.size?'官方订阅源暂时无法连接，已显示已收录节目。':'节目目录暂时无法读取。'}
}
loadLibrary();
