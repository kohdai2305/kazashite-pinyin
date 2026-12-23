// 中国語の2つ目の聞き取り（Zipformer CTC）。1つ目（zh-worker.js）と間違え方が違うので、確信度つきで合わせると誤りが大きく減る。
import {ort,SR,ICEFALL,post,loadModel,fbank,makeLines,limiter,LATIN} from './zh-common.js';

const FILES=[['tokens.json',2e4],['model.onnx',8396550],['model.0.bin',94350336],['model.1.bin',93835264],['model.2.bin',94601216],['model.3.bin',76769280]];
const HOP=.04,LAG=.08; // 出力1コマは40ミリ秒。1つ目より80ミリ秒ほど早く出る
let session=null,meta=null,job=0;
async function load(){if(!session)({session,meta}=await loadModel('zipformer',FILES))}
const utf=new TextDecoder('utf-8',{fatal:true});
/** 音声 → 時刻と確信度つきの文字の列。語彙は文字ではなく UTF-8 のバイトの並びなので、文字に組み直す */
async function decode(pcm){
  const {fb,T}=fbank(pcm,ICEFALL);if(T<20)return [];
  const {log_probs:r}=await session.run({x:new ort.Tensor('float32',fb,[1,T,80]),x_lens:new ort.Tensor('int64',BigInt64Array.of(BigInt(T)),[1])},['log_probs']);
  const [,L,V]=r.dims,d=r.data,by=[],out=[];let prev=0;
  for(let t=0;t<L;t++){
    let b=0;for(let v=1,p=t*V;v<V;v++)if(d[p+v]>d[p+b])b=v;
    if(b!==prev&&b)for(const x of meta[b])by.push([x,t*HOP+LAG,Math.exp(d[t*V+b])]);
    prev=b;
  }
  r.dispose?.();
  for(let i=0;i<by.length;){
    const c=by[i][0],n=c>=240?4:c>=224?3:c>=192?2:c<128?1:0,q=by.slice(i,i+n);
    let w='';if(n&&q.length===n)try{w=utf.decode(Uint8Array.from(q,x=>x[0]))}catch{}
    if(!w){i++;continue}
    i+=n;const k=Math.min(...q.map(x=>x[2]));
    if(/[\u3400-\u9fff\d]/.test(w))out.push({w,s:q[0][1],c:k,d:new Map([[w,k]])});
  }
  return out;
}
async function run({id,pcm,wins,trad}){
  await load();if(job!==id)return;
  const total=pcm.length/SR,ok=limiter();
  for(const [i,{pos,next,ts}] of wins.entries()){
    if(job!==id)return;
    if(ts.length){
      // 英語の所を中国語の音に当てはめた結果は使わない
      const a=Math.floor(pos*SR),en=ts.filter(k=>LATIN.test(k.w)),v=(await decode(pcm.subarray(a,a+Math.ceil((next+.3)*SR)))).filter(k=>k.s<next&&!en.some(e=>Math.abs(e.s-k.s)<.3));
      if(job!==id)return;
      post('redo',{id,from:pos,to:i+1<wins.length?wins[i+1].pos:Infinity,lines:makeLines([ts,v],pos,total,trad,true).filter(ok),done:(i+1)/wins.length});
    }
    await new Promise(r=>setTimeout(r));
  }
  post('done',{id});
}
let chain=Promise.resolve();
self.onmessage=({data})=>{
  if(data.type==='cancel'){job=0;return}
  job=data.id;
  chain=chain.then(()=>job===data.id&&run(data)).catch(e=>{console.error(e);post('error',{id:data.id,message:String(e?.message||e)})});
};
