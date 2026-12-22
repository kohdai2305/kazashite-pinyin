// 中国語・広東語の文字起こし（SenseVoice）。端末内で処理し、音声は外へ出ません。
import * as ort from '../vendor/sensevoice/ort.wasm.min.mjs';
import {Converter} from '../vendor/sensevoice/opencc.js';

const SR=16000,WIN=16,HOP=.06; // 16秒ずつ読む（8〜24秒で比べて誤りがいちばん少なかった）。出力1コマは60ミリ秒
const at=p=>new URL('../vendor/sensevoice/'+p,import.meta.url).href;
ort.env.wasm.wasmPaths={mjs:new URL('../vendor/paddle/ort-wasm-simd-threaded.mjs',import.meta.url).href,wasm:new URL('../vendor/paddle/ort-wasm-simd-threaded.wasm',import.meta.url).href};
ort.env.wasm.numThreads=1;
const FILES=[['meta.json',3e5],['model.onnx',2e6],['model.0.bin',8e7],['model.1.bin',8e7],['model.2.bin',8e7]];
const LANG={zh:3,yue:7},ITN=14;
const toTw=Converter({from:'cn',to:'tw'});
let session=null,meta=null,job=0;
const post=(type,o={})=>self.postMessage({type,...o});

async function load(){
  if(session)return;
  let got=0;const size=FILES.map(f=>f[1]),out={};
  for(const [i,[f]] of FILES.entries()){
    const r=await fetch(at(f));if(!r.ok)throw new Error('load '+f);
    const n=+r.headers.get('content-length')||0,gz=r.headers.get('content-encoding');
    if(n&&!gz)size[i]=n;
    const total=size.reduce((a,b)=>a+b);
    if(!n||gz||!r.body)out[f]=new Uint8Array(await r.arrayBuffer());
    else{ // 大きさが分かるときは、最初から1つの領域に書き込んでメモリを節約する
      const b=new Uint8Array(n),rd=r.body.getReader();let p=0;
      for(;;){const {done,value}=await rd.read();if(done)break;b.set(value,p);p+=value.length;post('load',{got:Math.min(total,got+p),total})}
      if(p!==n)throw new Error('load '+f);
      out[f]=b;
    }
    got+=out[f].length;
  }
  meta=JSON.parse(new TextDecoder().decode(out['meta.json']));
  session=await ort.InferenceSession.create(out['model.onnx'],{executionProviders:['wasm'],externalData:[0,1,2].map(k=>({path:`model.${k}.bin`,data:out[`model.${k}.bin`]}))});
}

/* ---------- 音の特徴量（Kaldi 互換の80次元メル） ---------- */
const FL=400,FS=160,N=512,MEL=80;
const ham=Float64Array.from({length:FL},(_,i)=>.54-.46*Math.cos(2*Math.PI*i/(FL-1)));
const COS=Float64Array.from({length:N/2},(_,i)=>Math.cos(2*Math.PI*i/N)),SIN=Float64Array.from({length:N/2},(_,i)=>-Math.sin(2*Math.PI*i/N));
const REV=Uint16Array.from({length:N},(_,i)=>{let r=0;for(let b=0;b<9;b++)r|=(i>>b&1)<<(8-b);return r});
const BANK=(()=>{
  const mel=f=>1127*Math.log(1+f/700),lo=mel(20),d=(mel(8000)-lo)/(MEL+1);
  return Array.from({length:MEL},(_,m)=>{
    const l=lo+m*d,c=l+d,r=c+d,w=[];let s=-1;
    for(let k=0;k<N/2;k++){const x=mel(k*SR/N);if(x>l&&x<r){if(s<0)s=k;w.push(x<=c?(x-l)/d:(r-x)/d)}}
    return [s,w];
  });
})();
function features(pcm){
  const T=pcm.length<FL?0:1+Math.floor((pcm.length-FL)/FS),fb=new Float32Array(T*MEL),re=new Float64Array(N),im=new Float64Array(N),x=new Float64Array(N);
  for(let t=0;t<T;t++){
    let mean=0;for(let i=0;i<FL;i++)mean+=pcm[t*FS+i];mean/=FL;
    for(let i=0;i<FL;i++)x[i]=(pcm[t*FS+i]-mean)*32768;
    for(let i=FL-1;i>0;i--)x[i]-=.97*x[i-1];
    x[0]-=.97*x[0];
    for(let i=0;i<N;i++){const j=REV[i];re[i]=j<FL?x[j]*ham[j]:0;im[i]=0}
    for(let s=2;s<=N;s<<=1){const h=s>>1,q=N/s;for(let i=0;i<N;i+=s)for(let k=0;k<h;k++){const c=COS[k*q],n=SIN[k*q],a=i+k,b=a+h,u=re[b]*c-im[b]*n,v=re[b]*n+im[b]*c;re[b]=re[a]-u;im[b]=im[a]-v;re[a]+=u;im[a]+=v}}
    for(let m=0;m<MEL;m++){const [s,w]=BANK[m];let e=0;for(let k=0;k<w.length;k++){const j=s+k;e+=w[k]*(re[j]*re[j]+im[j]*im[j])}fb[t*MEL+m]=Math.log(Math.max(e,1.1920929e-7))}
  }
  // 7コマをまとめ、6コマずつ進める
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
const PUNC=/^[▁\s]*[，。、！？；：,.!?;:]+$/,GHOST=/^(字幕|请不吝点赞|謝謝觀看|谢谢观看)/;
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
/** 何通りかの聞き取り結果を文字ごとに並べて、確信度つきの多数決を取る。句読点は最初の結果のものを使う */
const add=(a,b)=>{for(const [w,c] of b)a.set(w,(a.get(w)||0)+c)};
const MISS=.3; // 「そこに文字はない」という票の重み
function vote(runs){
  let sl=runs[0].map(k=>({v:new Map([[k.w,k.c]]),d:new Map(k.d),s:k.s,p:PUNC.test(k.w)}));
  runs.slice(1).forEach((run,ri)=>{
    const q=run.filter(k=>!PUNC.test(k.w)),A=sl.length,B=q.length,W=B+1,c=new Float64Array((A+1)*W).fill(1e9),bk=new Uint8Array((A+1)*W);c[0]=0;
    for(let i=0;i<=A;i++)for(let j=0;j<=B;j++){
      const x=i*W+j,a=sl[i-1];
      if(i&&j&&!a.p){const dt=Math.abs(a.s-q[j-1].s),k=c[x-W-1]+(a.v.has(q[j-1].w)?0:1.1)+(dt<.4?0:3*(dt-.4));if(k<c[x]){c[x]=k;bk[x]=1}}
      if(i){const k=c[x-W]+(a.p?0:1);if(k<c[x]){c[x]=k;bk[x]=2}}
      if(j&&c[x-1]+1<c[x]){c[x]=c[x-1]+1;bk[x]=3}
    }
    const o=[];
    for(let i=A,j=B;i||j;){
      const b=bk[i*W+j];
      if(b===1){const a=sl[--i],k=q[--j];add(a.v,[[k.w,k.c]]);add(a.d,k.d);o.push(a)}
      else if(b===2){const a=sl[--i];if(!a.p)a.v.set('',(a.v.get('')||0)+MISS);o.push(a)}
      else{const k=q[--j];o.push({v:new Map([['',MISS*(ri+1)],[k.w,k.c]]),d:new Map(k.d),s:k.s})}
    }
    sl=o.reverse();
  });
  return sl.map(a=>{const w=[...a.v].reduce((x,y)=>y[1]>x[1]?y:x)[0];return {w,s:a.s,q:doubt(w,a.d)}}).filter(k=>k.w);
}
/** 自信のない字に、音の近い字の候補をつける。声調ちがいの取り違えは、正しい字がここに残っていることが多い */
const HAN=/^[\u3400-\u9fff]$/;
function doubt(w,d){
  if(!HAN.test(w))return '';
  let sum=0;for(const c of d.values())sum+=c;
  if((d.get(w)||0)/sum>=.9)return '';
  return [...d].filter(([x,c])=>x!==w&&HAN.test(x)&&c/sum>=.03).sort((a,b)=>b[1]-a[1]).slice(0,5).map(x=>x[0]).join('');
}
const SPEEDS=[.88,1.12];
const joinT=ts=>ts.filter(k=>!PUNC.test(k.w)).map(k=>k.w).join('').replace(/▁/g,' ').replace(/\s+/g,' ').trim();
/** 句読点・息つぎ・長さで、歌詞の1行に分ける */
function toLines(ts){
  const out=[];let cur=null;
  const end=()=>{if(cur){cur.t=cur.t.replace(/▁/g,' ').replace(/\s+/g,' ').trim();if(/[\p{L}\p{N}]/u.test(cur.t))out.push(cur)}cur=null};
  for(const k of ts){
    if(PUNC.test(k.w)){if(cur){if(cur.n>=4)end();else cur.t+=' '}continue}
    if(cur&&(k.s-cur.last>.9||(cur.n>=8&&k.s-cur.last>.5)||cur.n>=22))end();
    cur??={s:Math.max(0,k.s-.1),t:'',n:0,q:[]};if(k.q)cur.q.push([k.w,k.q,cur.t.replace(/[▁\s]/g,'').length]);
    cur.t+=k.w;cur.n++;cur.last=k.s;cur.e=k.s+.4;
  }
  end();return out;
}
const rms=a=>{let s=0;for(let i=0;i<a.length;i+=4)s+=a[i]*a[i];return Math.sqrt(s/(a.length/4||1))};
async function run({id,pcm,lang,trad}){
  await load();if(job!==id)return;
  post('lang',{id,lang});
  const total=pcm.length/SR,floor=Math.max(.0008,rms(pcm)*.03);
  let pos=0,last='',same=0;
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
    // 歌は速さを少し変えると聞き間違える場所が変わるので、3通りの多数決にする
    const runs=[ts];
    if(ts.length)for(const r of SPEEDS){
      if(job!==id)return;
      const v=(await decode(speed(w.subarray(0,Math.ceil(Math.min(len,next+.3)*SR)),r),lang)).map(k=>({...k,s:k.s*r}));
      runs.push(tail?v:v.filter(k=>k.s<next));
      await new Promise(r=>setTimeout(r));
    }
    const lines=[],ls=toLines(vote(runs));
    ls.forEach((l,i)=>{if(ls[i+1])l.e=Math.min(l.e,ls[i+1].s)});
    for(const l of ls){
      if(GHOST.test(l.t))continue;
      same=l.t===last?same+1:0;last=l.t;
      if(same>=4)continue;
      // 食い違った聞き取りは、手直しと解説のための候補として残す
      const key=x=>x.replace(/\s/g,''),alt=[...new Set(runs.map(r=>joinT(r.filter(k=>k.s>=l.s&&k.s<l.e-.2))))].filter(a=>a&&key(a)!==key(l.t));
      const o={s:pos+l.s,e:Math.min(total,pos+l.e),t:trad?toTw(l.t):l.t};
      if(alt.length)o.alt=trad?alt.map(a=>toTw(a)):alt;
      // 候補は [何文字目, 候補の字]。どの文に対するものかを q.t に残し、文を直したら使わない
      const pos0=[...l.t].flatMap((c,i)=>/\s/.test(c)?[]:[i]),q=l.q.map(([w,c,n])=>[pos0[n],w,c]).filter(([i,w])=>l.t[i]===w);
      if(q.length&&o.t.length===l.t.length)o.q={t:o.t,c:q.map(([i,,c])=>[i,trad?[...new Set(toTw(c))].filter(x=>x!==o.t[i]).join(''):c]).filter(x=>x[1])};
      lines.push(o);
    }
    pos+=Math.max(1,next);
    post('part',{id,lines,done:Math.min(1,pos/total)});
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
