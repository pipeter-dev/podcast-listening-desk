importScripts('frames.js?v=3');

self.onmessage = ({data:{bytes,tracks}}) => {
  const matches=tracks.map(({anchors,source},index)=>{
    const {cues,identical}=alignFrames(new Uint8Array(bytes),anchors,source);
    return {index,cues,identical};
  });
  matches.sort((a,b)=>Number(b.identical)-Number(a.identical)||b.cues.length-a.cues.length);
  self.postMessage(matches[0]);
};
