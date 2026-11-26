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
  if(!e.subtitle){audio.src=e.audio;$('origin').textContent=e.date+' · 官方音频 · 字幕待补';return}
  const ctl=new AbortController();alignmentRequest=ctl;
  const opts={signal:ctl.signal};
  const officialText=$('officialText');
  officialText.hidden=!e.officialTranscript;
  if(e.officialTranscript)officialText.href=e.officialTranscript;
  else officialText.removeAttribute('href');
  $('txtLink').href=e.text;$('srtLink').hidden=true;$('downloads').hidden=false;
  let started=false,worker;
  try{
    const [raw,anchors,first,dual]=await Promise.all([
      readURL(e.subtitle),fetch('civics/'+encodeURIComponent(id)+'.anchors.json',opts).then(r=>r.json()),
      fetch(e.audio,{...opts,headers:{Range:'bytes=0-131071'}}),
      readURL('civics/'+encodeURIComponent(id)+'.en-zh.srt').catch(()=>'')
    ]);
    if(job!==revision)return;
    if(!first.ok)throw Error('audio');
    // The final CDN URL pins the ad rendition returned by this request.
    const pinned=first.url;audio.src=pinned;started=true;
    const source=parse(raw);prepareStudy(source,e);
    const blocks=dual.trim().split(/\r?\n\s*\r?\n/).map(b=>b.split(/\r?\n/));
    if(blocks.length===source.length&&blocks.every((b,i)=>b.length===4&&b[2]===source[i].text)){
      source.forEach((c,i)=>{c.zh=blocks[i][3]});
    }
    const tracks=[{anchors, source, text:e.text, edition:"原收录版"}];
    for(const name of e.audioVariants || []){
      const path='civics/'+encodeURIComponent(name);
      try{
        const [fingerprints,bilingual]=await Promise.all([
          fetch(path+'.anchors.json',opts).then(r=>r.json()),
          readURL(path+'.en-zh.srt')
        ]);
        const variant=parse(bilingual,true);
        prepareStudy(variant,e);
        tracks.push({anchors:fingerprints,source:variant,text:path+'.txt',edition:name.split('.').at(-1)});
      }catch(error){if(ctl.signal.aborted)throw error}
    }
    let previousTrack, exactEdition=false;
    worker=new Worker('alignment-worker.js?v=1');
    worker.postMessage({tracks:tracks.map(track=>({anchors:track.anchors,source:track.source.map(({start,end},row)=>({start,end,row}))}))});
    let used=0,response=first,ask=131072;
    while(true){
      const chunk=await response.arrayBuffer();
      if(job!==revision||ctl.signal.aborted)return;
      const length=chunk.byteLength;
      used+=length;
      const range=response.headers.get('Content-Range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/i);
      if(range && (Number(range[1])!==used-length || Number(range[2])+1!==used))throw Error('range position');
      const complete=response.status===200 || (range?used>=Number(range[3]):!length);
      const result=await new Promise((resolve,reject)=>{
        const abort=()=>reject(new DOMException('Episode changed','AbortError'));
        ctl.signal.addEventListener('abort',abort,{once:true});
        worker.onmessage=event=>{ctl.signal.removeEventListener('abort',abort);resolve(event.data)};
        worker.onerror=event=>{ctl.signal.removeEventListener('abort',abort);reject(Error(event.message))};
        worker.postMessage({chunk,restart:response.status===200},[chunk]);
      });
      if(job!==revision||ctl.signal.aborted)return;
      const track=tracks[result.index];
      const matched={track,identical:result.identical,cues:result.cues.map(({row,start,end})=>({...track.source[row],start,end}))};
      if(matched.cues.length && (matched.track!==previousTrack || matched.cues.length!==cues.length || complete)){
        previousTrack=matched.track;exactEdition=matched.identical;
        $('txtLink').href=matched.track.text;
        const samePrefix=cues.every((c,i)=>c.start===matched.cues[i].start&&c.end===matched.cues[i].end&&c.text===matched.cues[i].text);
        display(matched.cues,samePrefix);audio.ontimeupdate();
      }
      $('origin').textContent=e.date+' · 正在按本次官方音频匹配字幕 · 已匹配 '+cues.length+' 条';
      if(complete)break;
      ask=used<1048576?1048576:4194304;
      response=await fetch(pinned,{...opts,headers:{Range:'bytes='+used+'-'+(used+ask-1)}});
      if(response.status===416)break;
      if(response.status===200)used=0;
      else if(response.status!==206)throw Error('range');
    }
    if(job!==revision)return;
    if(!cues.length)throw Error('no match');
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
    if(!started)audio.src=e.audio;
    $('origin').textContent=cues.length?'音频匹配中断，已对齐的部分可使用。':'可收听官方音频，当前版本暂未匹配字幕。';
  }finally{worker?.terminate()}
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
