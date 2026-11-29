/* A read-only timed transcript. Content is always inserted as plain text. */
class PodcastTranscript extends HTMLElement {
  constructor() {
    super();
    this.data = [];
    this.lines = [];
    this.current = -1;
    this.offset = 0;
    this.follow = true;
    this.holdUntil = 0;
    this.sync = this.sync.bind(this);
    this.readSelection = this.readSelection.bind(this);
  }
  connectedCallback() {
    this.events = new AbortController();
    const opts = {signal:this.events.signal};
    this.addEventListener('click', e => this.activate(e), opts);
    this.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches('.pt-cue')) e.target.click();
      this.holdUntil = performance.now()+3500;
    }, opts);
    for (const event of ['wheel','touchmove','pointerdown']) {
      this.addEventListener(event, () => { this.holdUntil=performance.now()+3500;this.scrollTarget=null;if(this.engine?.scrollAnimationId)cancelAnimationFrame(this.engine.scrollAnimationId) }, {...opts,passive:true});
    }
    this.addEventListener('pointerdown',event=>{this.dragPointer=event.pointerId},opts);
    const endDrag=event=>{
      if(event.pointerId===this.dragPointer){
        this.dragPointer=null;
        this.holdUntil=performance.now()+3500;
      }
    };
    for(const event of ['pointerup','pointercancel'])window.addEventListener(event,endDrag,{...opts,capture:true});
    window.addEventListener('blur',()=>{this.dragPointer=null},opts);
    document.addEventListener('selectionchange',this.readSelection,opts);
  }
  disconnectedCallback() { this.resizeObserver?.disconnect(); this.events?.abort(); this.detachMedia(); }
  detachMedia() {
    this.engine?.destroy();this.engine=null;
    this.mediaEvents?.abort();
    if(this.track) this.track.mode='disabled';
  }
  bind(media) {
    this.detachMedia();
    this.media=media;
    this.track=media.addTextTrack('metadata','Transcript');
    this.track.mode='hidden';
    this.mediaEvents=new AbortController();
    const options={signal:this.mediaEvents.signal};
    this.track.addEventListener('cuechange',this.sync,options);
    media.addEventListener('seeking',()=>{
      this.holdUntil=0;
      this.scrollTarget=null;
      this.sync();
    },options);
    for(const event of ['seeked','timeupdate','play','pause'])media.addEventListener(event,this.sync,options);
    this.setOffset(this.offset);
  }
  setOffset(seconds) {
    this.offset=seconds;
    if(!this.track)return;
    const markers=this.track.cues;
    while(markers.length)this.track.removeCue(markers[markers.length-1]);
    this.data.forEach((cue,i)=>this.addMarker(cue,i));
    this.mountEngine();
    this.sync();
  }
  mountEngine() {
    this.engine?.destroy();
    this.engine=null;
    this.scrollTarget=null;
    if(this.data[0]?.start===undefined || !this.media || !this.timeline?.children.length || !this.data.length)return;
    this.media.id ||= 'audio-'+crypto.randomUUID();
    this.timeline.id ||= 'captions-'+crypto.randomUUID();
    for(const row of this.timeline.children){
      const line=row.querySelector('.pt-cue'), cue=this.data[Number(line.dataset.index)];
      line.dataset.m=Math.round((cue.start+this.offset)*1000);
      line.dataset.d=Math.round((cue.end-cue.start)*1000);
    }
    // Keep word selection on single click. Timestamp buttons handle replay.
    this.engine=new HyperaudioLite({transcript:this.timeline.id,player:this.media.id,
      scrollContainer:this.timeline,autoScroll:false,playOnClick:false,doubleClick:true});
  }
  addMarker(cue,index) {
    if(!this.track || cue.start===undefined || cue.end+this.offset<=0)return;
    const marker=new VTTCue(Math.max(0,cue.start+this.offset),cue.end+this.offset,'');
    marker.id=String(index);
    this.track.addCue(marker);
  }
  setStatus(message,gap='当前时段没有字幕'){
    this.gap=gap;
    if(!this.status)return;
    this.status.textContent=message;
    this.status.hidden=!message;
    this.updateHint();
  }
  updateHint(){
    if(!this.hint || !this.media)return;
    const first=this.data[0];
    const before=first && this.media.currentTime < first.start+this.offset;
    const preview=before && this.media.paused;
    const hint=first?.start===undefined?'':preview?'首句预览 · 播放至 '+Math.max(0,first.start+this.offset).toFixed(1)+' 秒开始同步':before?'首句将于 '+Math.max(0,first.start+this.offset).toFixed(1)+' 秒出现':this.data.length?(this.gap||'当前时段没有字幕'):'';
    if(this.hint.textContent!==hint)this.hint.textContent=hint;
    this.hint.hidden=!hint || (this.current>=0 && !preview);
  }
  setCues(data,append=false,captionPreview=false) {
    const start=append?this.data.length:0;
    if(!append){
      this.data=[];this.lines=[];this.current=-1;this.group=null;
      this.stage=document.createElement('div');
      this.stage.className='pt-screen';
      this.stage.setAttribute('aria-label','当前字幕');
      this.status=document.createElement('small');
      this.status.className='pt-status';this.status.hidden=true;
      this.hint=document.createElement('span');this.hint.className='pt-hint';
      this.timeline=document.createElement('div');
      this.timeline.className='pt-timeline';
      this.timeline.tabIndex=0;
      this.resizeObserver?.disconnect();
      this.resizeObserver=new ResizeObserver(()=>this.layoutPosition());
      this.resizeObserver.observe(this.timeline);
      this.timeline.setAttribute('role','region');
      this.timeline.setAttribute('aria-label','逐句滚动字幕');
      this.stage.append(this.status,this.hint,this.timeline);
      this.pages=document.createElement('details');
      this.pages.className='pt-pages';
      const summary=document.createElement('summary');
      summary.textContent='查看完整文稿';
      this.pages.append(summary);
      this.pages.open=Boolean(!captionPreview && data.length && data[0].start===undefined);
      this.stage.hidden=this.pages.open;
      this.replaceChildren(this.stage,this.pages);
      this.scrollTop=0;this.setOffset(this.offset);
    }
    this.data=data;
    for(let i=start;i<data.length;i++){
      const cue=data[i], paragraph=cue.study?.paragraph ?? cue.paragraph ?? Math.floor(i/4);
      if(this.group?.id!==paragraph)this.newParagraph(paragraph,cue,i);
      const line=document.createElement('span');
      line.className='pt-cue';line.dataset.index=i;line.lang='en';line.tabIndex=0;
      for(const token of cue.text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[^\p{L}\p{N}]+/gu)||[]){
        if(!/[\p{L}\p{N}]/u.test(token)){line.append(token);continue}
        const word=document.createElement('span');word.className='pt-word';word.textContent=token;line.append(word);
      }
      const g=this.group;
      if(g.body.childNodes.length)g.body.append(' ');
      g.body.append(line);this.lines.push(line);
      if(cue.zh){g.translation.append(cue.zh+' ');g.details.hidden=false}
      if(captionPreview || cue.start!==undefined){
        const row=document.createElement('div'),text=document.createElement('p');
        row.className='pt-entry';
        const clock=document.createElement('button');
        clock.type='button';clock.dataset.seek=i;
        clock.textContent=Math.floor(cue.start/60)+':'+String(Math.floor(cue.start%60)).padStart(2,'0');
        clock.setAttribute('aria-label','从 '+clock.textContent+' 重听');
        text.append(line.cloneNode(true));
        if(cue.zh){
          const zh=document.createElement('span');zh.className='pt-subtitle-zh';zh.lang='zh-CN';zh.textContent=cue.zh;text.append(zh);
        }
        if(captionPreview)text.style.gridColumn='1 / -1';
        else row.append(clock);
        row.append(text);this.timeline.append(row);
      }
      this.addMarker(cue,i);
    }
    this.mountEngine();
    this.sync();
  }
  newParagraph(id,cue,index) {
    const section=document.createElement('section');
    const body=document.createElement('p');
    const details=document.createElement('details'),summary=document.createElement('summary'),translation=document.createElement('p');
    summary.textContent='本段译文';translation.lang='zh-CN';details.hidden=true;
    details.append(summary,translation);
    if(cue.start!==undefined){
      const time=document.createElement('button');time.type='button';time.dataset.seek=index;
      time.textContent=Math.floor(cue.start/60)+':'+String(Math.floor(cue.start%60)).padStart(2,'0');
      time.setAttribute('aria-label','从 '+time.textContent+' 重听本段');section.append(time);
    }
    section.append(body,details);this.pages.append(section);this.group={id,body,details,translation};
  }
  seek(index) {
    const cue=this.data[index];
    if(cue?.start===undefined||!this.media)return;
    this.media.currentTime=Math.max(0,cue.start+this.offset);
    this.media.play().catch(()=>{});
  }
  activate(e) {
    const time=e.target.closest('[data-seek]');
    if(time){this.seek(Number(time.dataset.seek));return}
    const line=e.target.closest('.pt-cue');
    if(!line || getSelection().toString().trim())return;
    const i=Number(line.dataset.index),word=e.target.closest('.pt-word');
    const range=document.createRange();range.selectNodeContents(line);
    if(word)range.setEndBefore(word);
    this.emitSelection(word?.textContent||line.textContent,i,i,word?range.toString().length:0);
  }
  readSelection() {
    const selection=getSelection();
    if(!selection.rangeCount || selection.isCollapsed)return;
    const range=selection.getRangeAt(0);
    const cueOf=node=>(node.nodeType===1?node:node.parentElement)?.closest('.pt-cue');
    const a=cueOf(range.startContainer),b=cueOf(range.endContainer);
    if(!a||!b||!this.contains(a)||!this.contains(b))return;
    const first=Number(a.dataset.index),last=Number(b.dataset.index);
    const before=range.cloneRange();before.selectNodeContents(a);before.setEnd(range.startContainer,range.startOffset);
    const tail=range.cloneRange();tail.selectNodeContents(b);tail.setEnd(range.endContainer,range.endOffset);
    const chunks=this.data.slice(first,last+1).map(c=>c.text);
    chunks[chunks.length-1]=chunks.at(-1).slice(0,tail.toString().length);
    chunks[0]=chunks[0].slice(before.toString().length);
    const text=chunks.join(' ').trim();
    if(text)this.emitSelection(text,first,last,before.toString().length);
  }
  emitSelection(text,first,last,offset) {
    this.dispatchEvent(new CustomEvent('transcript-select',{bubbles:true,detail:{text,first,last,offset}}));
  }
  sync() {
    if(!this.media)return;
    const t=this.media.currentTime-this.offset;
    const state=this.engine?.updateTranscriptVisualState(this.media.currentTime,true);
    const candidate=(state?.currentWordIndex||0)-1;
    const preview=this.media.paused && this.data.length && t<this.data[0].start;
    const i=candidate>=0 && t<this.data[candidate].end ? candidate : preview?0:-1;
    if(i!==this.current){
      this.lines[this.current]?.removeAttribute('aria-current');
      this.timeline?.children[this.current]?.removeAttribute('aria-current');
      this.current=i;
      this.lines[i]?.setAttribute('aria-current','true');
      this.timeline?.children[i]?.setAttribute('aria-current','true');
    }
    this.updateHint();
    this.followCurrent();
  }
  layoutPosition() {
    if(!this.timeline)return;
    const height=this.timeline.clientHeight;
    this.timeline.classList.toggle('pt-pinned',this.anchor!=null);
    if(this.anchor!=null){
      this.timeline.style.setProperty('--pt-before',height*this.anchor+'px');
      this.timeline.style.setProperty('--pt-after',height*(1-this.anchor)+'px');
    }
    this.scrollTarget=null;
    this.followCurrent();
  }
  followCurrent() {
    if(!this.follow||this.dragPointer!=null||performance.now()<this.holdUntil||(!getSelection().isCollapsed && this.contains(getSelection().anchorNode)))return;
    for(const [viewport,line] of [[this.timeline,this.timeline?.children[this.current]],[this.pages,this.pages?.open && this.lines[this.current]]]){
      if(!line || !viewport.clientHeight)continue;
      const rect=line.getBoundingClientRect(),box=viewport.getBoundingClientRect();
      if(viewport===this.timeline && this.anchor!=null){
        const offset=rect.top-box.top+Math.min(rect.height/2,viewport.clientHeight*this.anchor)-viewport.clientHeight*this.anchor;
        if(Math.abs(offset)>0.5)viewport.scrollTop+=offset;
        continue;
      }
      const target=viewport.clientHeight*.35;
      if(rect.top<box.top+target*.55 || rect.top>box.top+target*1.6){
        const top=Math.max(0,viewport.scrollTop+rect.top-box.top-target);
        if(viewport===this.timeline && this.engine){
          if(this.scrollTarget!==line){
            this.scrollTarget=line;
            this.engine.smoothScrollTo(viewport,top,220);
          }
        }else viewport.scrollTop=top;
      }
    }
  }
}
customElements.define('podcast-transcript',PodcastTranscript);
