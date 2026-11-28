(() => {
  const panel=document.getElementById('captionPanel');
  const reader=panel.querySelector('podcast-transcript');
  const media=document.querySelector('audio');
  const mode=panel.querySelector('#pt-position'), level=panel.querySelector('#pt-level');
  const full=panel.querySelector('#pt-full'), play=panel.querySelector('#pt-play');
  try {
    const saved=JSON.parse(localStorage.getItem('reader.captionPosition'));
    if(saved && ['auto','center','custom'].includes(saved.mode)){
      mode.value=saved.mode;
      if(Number.isFinite(saved.percent))level.value=saved.percent;
    }
  } catch {}
  function position(){
    const percent=Number(level.value);
    panel.querySelector('#pt-custom').hidden=mode.value!=='custom';
    panel.querySelector('#pt-value').value=percent+'%';
    reader.anchor=mode.value==='auto'?null:mode.value==='center'?0.5:percent/100;
    reader.holdUntil=0;
    reader.layoutPosition();
  }
  function save(){
    position();
    try {localStorage.setItem('reader.captionPosition',JSON.stringify({mode:mode.value,percent:Number(level.value)}))} catch {}
  }
  mode.addEventListener('change',save);
  level.addEventListener('input',save);
  position();
  function expanded(on){
    panel.classList.toggle('pt-expanded',on);
    full.textContent=on?'退出全屏':'字幕全屏';
    full.setAttribute('aria-pressed',String(on));
    play.hidden=!on;
    reader.holdUntil=0;
    reader.layoutPosition();
  }
  full.onclick=async()=>{
    if(panel.classList.contains('pt-expanded')){
      if(document.fullscreenElement===panel)await document.exitFullscreen();
      expanded(false);
    }else{
      expanded(true);
      try {await panel.requestFullscreen()} catch {} // Viewport layout also supports browsers without native fullscreen.
    }
  };
  document.addEventListener('fullscreenchange',()=>expanded(document.fullscreenElement===panel));
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape' && panel.classList.contains('pt-expanded') && !document.fullscreenElement){expanded(false);full.focus()}
  });
  play.onclick=()=>media.paused?media.play().catch(()=>{}):media.pause();
  const updatePlay=()=>{play.textContent=media.paused?'播放':'暂停'};
  for(const event of ['play','pause','emptied'])media.addEventListener(event,updatePlay);
  updatePlay();
})();
