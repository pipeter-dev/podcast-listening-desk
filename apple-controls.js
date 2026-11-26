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
  setIntervalValue(setting, Number(pref(setting.key, setting.initial)));
}
function applyIntervals(reset) {
  for (const setting of skipInputs) {
    setIntervalValue(setting, reset ? setting.initial : setting.field.valueAsNumber);
    save(setting.key, setting.field.value);
  }
  $('intervalStatus').textContent = '已设置：回退 ' + rewindSeconds() + ' 秒，快进 ' + forwardSeconds() + ' 秒。';
}
$('intervalForm').addEventListener('submit', event => {
  event.preventDefault();
  applyIntervals(false);
});
$('resetIntervals').onclick = () => applyIntervals(true);

$('back15').setAttribute('aria-keyshortcuts', 'Meta+Shift+ArrowLeft ArrowLeft');
$('ahead30').setAttribute('aria-keyshortcuts', 'Meta+Shift+ArrowRight ArrowRight');
$('playToggle').setAttribute('aria-keyshortcuts', 'Space');
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey) return;
  const target = event.target;
  if (!(target instanceof HTMLElement) || target.isContentEditable ||
      target.closest('input, textarea, select, audio, video, [role="slider"], [role="textbox"]')) return;
  const plain = !event.metaKey && !event.shiftKey;
  const appleSkip = event.metaKey && event.shiftKey;
  if (!plain && !appleSkip) return;
  const interactive = target.closest('a, button, summary, [role="button"]');
  let control;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if (plain && (interactive || getSelection()?.toString())) return;
    control = $(event.key === 'ArrowLeft' ? 'back15' : 'ahead30');
  } else if (event.key === ' ' && plain && !interactive) {
    control = $('playToggle');
  } else {
    return;
  }
  if (control.disabled) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) control.click();
}, true);
