// 中国語・広東語の文字起こし（SenseVoice）。端末内で処理し、音声は外へ出ません。
import {ort,SR,WIN,SENSE,PUNC,post,loadModel,fbank,makeLines,limiter} from './zh-common.js';

const HOP=.06; // 出力1コマは60ミリ秒
const FILES=[['meta.json',3e5],['model.onnx',2e6],['model.0.bin',8e7],['model.1.bin',8e7],['model.2.bin',8e7]];
const LANG={zh:3,yue:7},ITN=14,MEL=80;
let session=null,meta=null,job=0;
async function load(){if(!session)({session,meta}=await loadModel('sensevoice',FILES))}
/** 7コマをまとめ、6コマずつ進める */
function features(pcm){
  const {fb,T}=fbank(pcm,SENSE);
  const L=T<7?0:Math.floor((T-7)/6)+1,D=MEL*7,o=new Float32Array(L*D);
  for(let i=0;i<L;i++)for(let k=0;k<D;k++)o[i*D+k]=(fb[i*6*MEL+k]+meta.mean[k])*meta.std[k];
  return {o,L,D};
}

/** 16秒以内の音声 → 時刻つきの文字の列 */
async function decode(pcm,lang){
  const {o,L,D}=features(pcm);if(!L)return [];
  const i32=v=>new ort.Tensor('int32',Int32Array.of(v),[1]);
  const {logits}=await session.run({x:new ort.Tensor('float32',o,[1,L,D]),x_length:i32(L),language:i32(LANG[lang]),text_norm:i32(ITN)});
  const [,T,V]=logits.dims,d=logits.data,out=[];let prev=0;
  for(let t=0;t<T;t++){
    let b=0,mx=-Infinity;for(let v=0,p=t*V;v<V;v++,p++)if(d[p]>mx){mx=d[p];b=v}
    // 先頭の4コマは言語・感情・音の種類などの印
    if(b!==prev&&b!==0&&t>=4){const w=meta.tokens[b];if(!/^<\|.*\|>$/.test(w)&&w!=='<unk>'){let z=0;const near=[];for(let v=0,p=t*V;v<V;v++,p++){const e=Math.exp(d[p]-mx);z+=e;if(v&&e>.01)near.push([meta.tokens[v],e])}out.push({w,s:(t-4)*HOP,c:1/z,d:new Map(near.map(([a,e])=>[a,e/z]))})}}
    prev=b;
  }
  logits.dispose?.();
  return out;
}
/** 速さを変えた音声を作る（r<1 でゆっくり） */
function speed(x,r){
  const n=Math.floor(x.length/r),o=new Float32Array(n),cut=Math.min(1,1/r),H=8;
  for(let i=0;i<n;i++){
    const c=i*r,a=Math.ceil(c-H),b=Math.floor(c+H);let y=0;
    for(let j=Math.max(0,a);j<=b&&j<x.length;j++){const u=c-j,q=Math.PI*u*cut;y+=x[j]*(u===0?cut:cut*Math.sin(q)/q*(.5+.5*Math.cos(Math.PI*u/H)))}
    o[i]=y;
  }
  return o;
}
const SPEEDS=[.88,1.12];
const rms=a=>{let s=0;for(let i=0;i<a.length;i+=4)s+=a[i]*a[i];return Math.sqrt(s/(a.length/4||1))};
async function run({id,pcm,lang,trad,two}){
  await load();if(job!==id)return;
  post('lang',{id,lang});
  const total=pcm.length/SR,floor=Math.max(.0008,rms(pcm)*.03);
  const ok=limiter(),wins=[];let pos=0;
  while(pos<total-.3){
    if(job!==id)return;
    const a=Math.floor(pos*SR),w=pcm.subarray(a,a+WIN*SR),len=w.length/SR,tail=pos+len>=total-.01;
    let next=len,ts=rms(w)>floor?await decode(w,lang):[];
    if(!tail&&ts.length){
      // ことばの途中で切らないよう、後半でいちばん長い切れ目まで戻って次を読む
      const v=ts.filter(k=>!PUNC.test(k.w));let best=0;
      for(let i=1;i<=v.length;i++){
        const s=v[i-1].s,e=v[i]?.s??len,g=e-s;
        if(s>len*.5&&g>best){best=g;next=v[i]?Math.max(s+.2,e-.25):Math.min(len,s+1)}
      }
      ts=ts.filter(k=>k.s<next);
    }
    // 歌は速さを少し変えると聞き間違える場所が変わるので、3通りの多数決にする。
    // 2つ目のモデルでも聞くとき（two）は、その方がよく効くので1通りだけ
    const runs=[ts];
    if(ts.length&&!two)for(const r of SPEEDS){
      if(job!==id)return;
      const v=(await decode(speed(w.subarray(0,Math.ceil(Math.min(len,next+.3)*SR)),r),lang)).map(k=>({...k,s:k.s*r}));
      runs.push(tail?v:v.filter(k=>k.s<next));
      await new Promise(r=>setTimeout(r));
    }
    const lines=ts.length?makeLines(runs,pos,total,trad).filter(ok):[];
    if(two)wins.push({pos,next:tail?len:next,ts});
    pos+=Math.max(1,next);
    post('part',{id,lines,done:Math.min(1,pos/total)});
    await new Promise(r=>setTimeout(r));
  }
  // 2つ目のモデルへ引き継ぐ
  if(two)self.postMessage({type:'second',id,pcm,wins},[pcm.buffer]);else post('done',{id});
}
let chain=Promise.resolve();
self.onmessage=({data})=>{
  if(data.type==='cancel'){job=0;return}
  job=data.id;
  chain=chain.then(()=>job===data.id&&run(data)).catch(e=>{console.error(e);post('error',{id:data.id,message:String(e?.message||e)})});
};
