# 嵌入播客字幕阅读器

将整个 transcript 目录放入静态网站。同步定位和滚动动画使用 Hyperaudio Lite 2.6.4（MIT，上游提交 8747ce1d9aa607fc020239eb45c7bb3f3cc8775a），播放器把每条字幕映射为一个带时间戳的文本片段。组件使用浏览器的 Web Components 和媒体字幕轨道，可绑定已有的 audio 或 video 元素。[独立演示](./index.html)

```html
<link rel="stylesheet" href="transcript/reader.css">
<audio id="recording" src="episode.mp3" controls></audio>
<podcast-transcript id="transcript" tabindex="0" aria-label="同步文稿"></podcast-transcript>
<script src="transcript/vendor/hyperaudio-lite/hyperaudio-lite.js"></script>
<script src="transcript/reader.js"></script>
<script>
  const reader = document.getElementById('transcript');
  reader.bind(document.getElementById('recording'));
  reader.setCues([
    { start: 0, end: 2.8, paragraph: 0, text: 'What should we focus on?', zh: '我们该关注什么？' }
  ]);
  reader.addEventListener('transcript-select', ({detail}) => console.log(detail));
</script>
```

start 和 end 的单位是秒。相同 paragraph 的相邻字幕组成一个段落。纯文稿可以省略时间。选词或拖选触发 transcript-select 事件，text 为选文，first 和 last 为起止字幕的零基索引，offset 为选文在第一条字幕内的字符位置。用 seek(first) 重听。重新绑定音频时调用 bind，新文稿调用 setCues。

