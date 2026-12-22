// 端末内の文字起こし（Whisper）。音声はこの Worker から外へ出ません。
import {AutoTokenizer,AutoProcessor,WhisperForConditionalGeneration,env,Tensor} from '../vendor/whisper/transformers.js';

const SR=16000,WIN=30*SR;
const at=p=>new URL(p,import.meta.url).href;
env.backends.onnx.wasm.wasmPaths={mjs:at('../vendor/paddle/ort-wasm-simd-threaded.mjs'),wasm:at('../vendor/paddle/ort-wasm-simd-threaded.wasm')};
env.backends.onnx.wasm.numThreads=1;
env.useWasmCache=false;
env.localModelPath=new URL('../vendor/whisper/',import.meta.url).pathname; // 完全な URL だと「端末内のモデル」と見なされない

const MODELS={
  base:{id:'base',opt:{dtype:'int8',local_files_only:true}},
  small:{id:'Xenova/whisper-small',opt:{dtype:'q8'}},
};
const LANGS=['ja','zh','en','ko','yue','fr','es','de','it','pt','ru','th','vi','id'];
// 無音や伴奏だけの部分で Whisper が作りがちな決まり文句
const GHOST=/^(ご視聴ありがとうございました|ご清聴ありがとうございました|最後までご視聴|チャンネル登録|字幕|请不吝点赞|請不吝點贊|由 ?amara|字幕由|字幕志愿者|字幕志願者|明镜与点点|thanks? (you )?for watching|subtitles by|시청해|\[?(music|音楽|音乐|音樂)\]?$|[(（♪*【\[]*(music|音楽|音乐|音樂|拍手)[)）♪*】\]]*$)/i;

let cur='',tok,proc,model,job=0;
const post=(type,o={})=>self.postMessage({type,...o});

async function load(name){
  if(cur===name)return;
  if(model){await model.dispose();model=null;cur=''}
  const m=MODELS[name],files=new Map();
  env.allowLocalModels=name==='base';env.allowRemoteModels=!env.allowLocalModels;
  env.useBrowserCache=env.allowRemoteModels; // 同じサイトの部品は sw.js が残すので、二重に保存しない
  const progress_callback=p=>{
    if(p.status!=='progress'||!p.total)return;
    files.set(p.file,[p.loaded,p.total]);
    let a=0,b=0;for(const [x,y] of files.values()){a+=x;b+=y}
    post('load',{got:a,total:b});
  };
  const opt={...m.opt,progress_callback};
  tok=await AutoTokenizer.from_pretrained(m.id,opt);
  proc=await AutoProcessor.from_pretrained(m.id,opt);
  model=await WhisperForConditionalGeneration.from_pretrained(m.id,{...opt,device:'wasm'});
  cur=name;
}
const rms=a=>{let s=0;for(let i=0;i<a.length;i+=4)s+=a[i]*a[i];return Math.sqrt(s/(a.length/4||1))};

/** 行の頭にある無音を飛ばす（前奏のあいだに歌詞が光らないように） */
function onset(pcm,s,e,floor){
  const step=SR/10,end=Math.floor(e*SR);
  for(let i=Math.floor(s*SR);i+step<end;i+=step)if(rms(pcm.subarray(i,i+step))>floor)return Math.max(s,i/SR-.1);
  return s;
}
async function detect(pcm){
  // 曲の途中の3か所を聞いて、言語の確率を足し合わせる
  const map=model.generation_config.lang_to_id,score=Object.fromEntries(LANGS.map(l=>[l,0]));
  const spots=pcm.length<=WIN?[0]:[.2,.45,.7].map(r=>Math.floor((pcm.length-WIN)*r));
  for(const s of spots){
    const {input_features}=await proc(pcm.subarray(s,s+WIN));
    const {logits}=await model({input_features,decoder_input_ids:new Tensor('int64',[BigInt(model.generation_config.decoder_start_token_id)],[1,1])});
    const v=LANGS.map(l=>logits.data[map[`<|${l}|>`]]??-1e9),mx=Math.max(...v),e=v.map(x=>Math.exp(x-mx)),sum=e.reduce((a,b)=>a+b);
    LANGS.forEach((l,i)=>score[l]+=e[i]/sum);
  }
  return LANGS.reduce((a,b)=>score[b]>score[a]?b:a);
}
function tidy(t){
  t=t.replace(/\uFFFD/g,'').trim();
  // 「ラララララ…」のような暴走を短くする
  return t.replace(/(.{1,20}?)\1{5,}/gu,'$1$1$1…');
}
/** 1区間ぶんのトークン列を {s,e,t} と、次に読み始める位置（秒）に直す */
function parse(ids,t0,len){
  const gc=model.generation_config,TS=gc.no_timestamps_token_id+1,out=[];
  let s=null,buf=[],end=0;
  for(const id of ids){
    if(id>=TS){
      const t=(id-TS)*.02;
      if(buf.length){out.push({s:t0+(s??0),e:t0+t,t:tok.decode(buf,{skip_special_tokens:true})});end=t;buf=[];s=null}
      else s=t;
    }else if(id<gc.eos_token_id)buf.push(id);
  }
  if(buf.length&&!out.length){out.push({s:t0+(s??0),e:t0+len,t:tok.decode(buf,{skip_special_tokens:true})});end=len;buf=[];s=null}
  // 書きかけの行、または次の行の開始時刻が出ていれば、そこから読み直す
  return {out,next:buf.length||s!==null?Math.max(end,1):len};
}
async function run({id,pcm,lang,name,zh}){
  await load(name);
  if(job!==id)return;
  if(lang==='auto'){post('stage',{id,text:'言語を判定中…'});lang=await detect(pcm)}
  if(job!==id)return;
  // 中国語・広東語は専用の zh-worker.js に引き継ぐ
  if(zh&&(lang==='zh'||lang==='yue')){self.postMessage({type:'handoff',id,lang,pcm},[pcm.buffer]);return}
  post('lang',{id,lang});
  const total=pcm.length/SR,floor=Math.max(.0008,rms(pcm)*.03);
  let pos=0,last='',same=0;
  while(pos<total-.5){
    if(job!==id)return;
    const w=pcm.subarray(Math.floor(pos*SR),Math.floor(pos*SR)+WIN),len=w.length/SR;
    let next=len,lines=[];
    if(rms(w)>floor){
      const {input_features}=await proc(w);
      const r=await model.generate({inputs:input_features,language:lang,task:'transcribe',return_timestamps:true,max_new_tokens:224});
      const p=parse(Array.from(r.data??r.sequences.data,Number),pos,len);
      next=p.next;
      for(const l of p.out){
        l.t=tidy(l.t);l.e=Math.min(l.e,total);l.s=onset(pcm,l.s,l.e,floor);
        if(!l.t||l.s>=total||!/[\p{L}\p{N}]/u.test(l.t)||GHOST.test(l.t))continue;
        same=l.t===last?same+1:0;last=l.t;
        if(same<4)lines.push(l);
      }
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
