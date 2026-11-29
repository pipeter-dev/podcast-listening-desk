const skipInputs = [
  {field: $('rewindSeconds'), button: $('back15'), key: 'rewindSeconds', initial: 15, label: '回退', icon: '↶'},
  {field: $('forwardSeconds'), button: $('ahead30'), key: 'forwardSeconds', initial: 30, label: '快进', icon: '↷'}
];

function setIntervalValue(setting, value) {
  const seconds = Number.isInteger(value) && value >= 1 && value <= 600 ? value : setting.initial;
  setting.field.value = seconds;
  setting.button.dataset.seconds = seconds;
  setting.button.textContent = setting.icon + ' ' + seconds + ' 秒';
  setting.button.setAttribute('aria-label', setting.label + seconds + '秒');
}
for (const setting of skipInputs) {
  const field=setting.field;
  let firstClick=false;
  field.addEventListener('pointerdown',()=>{firstClick=document.activeElement!==field});
  field.addEventListener('focus',()=>field.select());
  field.addEventListener('click',()=>{
    if(firstClick)field.select();
    firstClick=false;
  });
  field.addEventListener('keydown',event=>{
    if(event.repeat && /^[0-9]$/.test(event.key))event.preventDefault();
  });
  setIntervalValue(setting, Number(pref(setting.key, setting.initial)));
}
function applyIntervals(reset) {
  for (const setting of skipInputs) {
    setIntervalValue(setting, reset ? setting.initial : Number(setting.field.value));
    save(setting.key, setting.field.value);
  }
  $('intervalStatus').textContent = '已设置：回退 ' + rewindSeconds() + ' 秒，快进 ' + forwardSeconds() + ' 秒。';
}
$('intervalForm').addEventListener('submit', event => {
  event.preventDefault();
  applyIntervals(false);
  $('intervalForm').querySelector('button[type="submit"]').focus();
});
$('resetIntervals').onclick = () => applyIntervals(true);

const keyDefaults={
  back15:['ArrowLeft','Meta+Shift+ArrowLeft','MediaTrackPrevious','MediaRewind'],
  ahead30:['ArrowRight','Meta+Shift+ArrowRight','MediaTrackNext','MediaFastForward'],
  playToggle:['Space']
};
const keyNames={back15:'快退',ahead30:'快进',playToggle:'播放／暂停'};
const symbols={ArrowLeft:'←',ArrowRight:'→',Space:'空格',Meta:'⌘',Alt:'Option',MediaTrackPrevious:'上一首',MediaTrackNext:'下一首',MediaRewind:'媒体快退',MediaFastForward:'媒体快进'};
let bindings={}, recording=null;
try{
  const stored=JSON.parse(pref('shortcuts','{}'));
  for(const id of Object.keys(keyDefaults))if(typeof stored?.[id]==='string' && stored[id])bindings[id]=stored[id];
}catch{}
function shortcuts(id){return bindings[id]?[bindings[id]]:keyDefaults[id].filter(key=>!Object.values(bindings).includes(key))}
function keyLabel(key){return key.split('+').map(part=>symbols[part]||part).join(' + ')}
function showKeys(){
  for(const button of document.querySelectorAll('[data-bind]')){
    const id=button.dataset.bind;
    button.textContent=keyNames[id]+' · '+(recording===id?'请按键…':keyLabel(shortcuts(id)[0]));
    button.setAttribute('aria-pressed',String(recording===id));
    $(id).setAttribute('aria-keyshortcuts',shortcuts(id).join(' '));
  }
}
function cancelRecording(){
  recording=null;
  $('keyStatus').textContent='';
  showKeys();
}
for(const button of document.querySelectorAll('[data-bind]')){
  button.onclick=()=>{
    cancelRecording();
    recording=button.dataset.bind;
    $('keyStatus').textContent='正在录入'+keyNames[recording]+'快捷键，按 Esc 取消。';
    showKeys();
  };
  button.addEventListener('blur',()=>{if(recording===button.dataset.bind)cancelRecording()});
}
$('resetKeys').onclick=()=>{bindings={};save('shortcuts','{}');cancelRecording();$('keyStatus').textContent='已恢复默认快捷键。'};
function actionFor(key){return Object.keys(keyDefaults).find(id=>shortcuts(id).includes(key))}
function recordKey(key){
  const previous=actionFor(key);
  if(previous && previous!==recording && (!key.startsWith('Media') || bindings[previous]===key)){
    $('keyStatus').textContent='该键用于'+keyNames[previous]+'，请先改绑该项或换一个键。';
    return;
  }
  bindings[recording]=key;
  save('shortcuts',JSON.stringify(bindings));
  const message=keyNames[recording]+'已设为 '+keyLabel(key);
  cancelRecording();
  $('keyStatus').textContent=message;
}
document.addEventListener('keydown',event=>{
  if(event.defaultPrevented || event.isComposing || event.key==='Process')return;
  if(recording && event.key==='Escape'){event.preventDefault();cancelRecording();return}
  if(['Tab','Escape','Shift','Control','Alt','Meta','CapsLock','Unidentified','Dead'].includes(event.key))return;
  const parts=[];
  if(event.ctrlKey)parts.push('Control');
  if(event.altKey)parts.push('Alt');
  if(event.metaKey)parts.push('Meta');
  if(event.shiftKey)parts.push('Shift');
  const key=event.key===' '?'Space':event.key.length===1?event.key.toUpperCase():event.key;
  parts.push(key);
  const chord=parts.join('+');
  if(recording){
    if(key==='Enter' && parts.length===1){event.preventDefault();$('keyStatus').textContent='请选择其他键，Enter 用于操作页面按钮。';return}
    event.preventDefault();
    if(!event.repeat)recordKey(chord);
    return;
  }
  const target=event.target;
  const onAudio=event.composedPath().includes(audio);
  if(!(target instanceof HTMLElement)||(!onAudio && (target.isContentEditable||target.closest('input,textarea,select,video,[role="slider"],[role="textbox"]'))))return;
  if(!onAudio && parts.length===1 && (target.closest('a,button,summary,[role="button"]') && ['Space','Enter'].includes(key) || getSelection()?.toString()))return;
  // When the native media timeline owns focus, keep its left/right arrows
  // on the same intervals as the player's buttons, even after a custom bind.
  const nativeArrow=onAudio && parts.length===1 && {ArrowLeft:'back15',ArrowRight:'ahead30'}[key];
  const id=actionFor(chord)||nativeArrow;
  if(!id || $(id).disabled)return;
  event.preventDefault();
  event.stopPropagation();
  if(!event.repeat)$(id).click();
},true);
if(mediaControls){
  for(const [action,key] of Object.entries({seekbackward:'MediaRewind',seekforward:'MediaFastForward',previoustrack:'MediaTrackPrevious',nexttrack:'MediaTrackNext'})){
    try{mediaControls.setActionHandler(action,()=>{
      if(recording){recordKey(key);return}
      const id=actionFor(key);
      if(id)$(id).click();
      else $(action==='seekbackward'||action==='previoustrack'?'back15':'ahead30').click();
    })}catch{}
  }
}
showKeys();
