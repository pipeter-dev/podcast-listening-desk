importScripts('frames.js?v=3');

let tracks, buffer, used;
self.onmessage = ({data}) => {
  if(data.tracks){
    tracks=data.tracks;
    buffer=new Uint8Array(1048576);
    used=0;
    return;
  }
  if(data.restart)used=0;
  const chunk=new Uint8Array(data.chunk);
  if(used+chunk.length>buffer.length){
    const grown=new Uint8Array(Math.max(used+chunk.length,buffer.length*2));
    grown.set(buffer.subarray(0,used));
    buffer=grown;
  }
  buffer.set(chunk,used);
  used+=chunk.length;
  const bytes=buffer.subarray(0,used);
  const matches=tracks.map(({anchors,source},index)=>{
    const {cues,identical}=alignFrames(bytes,anchors,source);
    return {index,cues,identical};
  });
  matches.sort((a,b)=>Number(b.identical)-Number(a.identical)||b.cues.length-a.cues.length);
  self.postMessage(matches[0]);
};
