// 画面に依存しない計算: 指標・デモ相場・模擬取引。ブラウザと node のテストの両方で使う
(function(root){
'use strict';
const SEC={'1m':60,'5m':300,'15m':900,'1h':3600,'4h':14400,'1d':86400,'1w':604800,'1M':2592000};

// ---- 指標（値のない区間は null） ----
function sma(v,n){const o=Array(v.length).fill(null);let s=0;for(let i=0;i<v.length;i++){s+=v[i];if(i>=n)s-=v[i-n];if(i>=n-1)o[i]=s/n}return o}
function ema(v,n){
  const o=Array(v.length).fill(null),k=2/(n+1);let i=0;while(i<v.length&&v[i]==null)i++;
  if(v.length-i<n)return o;
  let s=0;for(let j=i;j<i+n;j++)s+=v[j];let e=s/n;o[i+n-1]=e;
  for(let j=i+n;j<v.length;j++){e=v[j]*k+e*(1-k);o[j]=e}
  return o;
}
function bollinger(v,n=20,m=2){
  const mid=sma(v,n),up=mid.slice(),low=mid.slice();
  for(let i=n-1;i<v.length;i++){let q=0;for(let j=i-n+1;j<=i;j++)q+=(v[j]-mid[i])**2;const d=Math.sqrt(q/n)*m;up[i]=mid[i]+d;low[i]=mid[i]-d}
  return{mid,up,low};
}
function rsi(v,n=14){
  const o=Array(v.length).fill(null);if(v.length<=n)return o;
  let g=0,l=0;for(let i=1;i<=n;i++){const d=v[i]-v[i-1];if(d>0)g+=d;else l-=d}g/=n;l/=n;
  const f=()=>g+l===0?50:100*g/(g+l);o[n]=f();
  for(let i=n+1;i<v.length;i++){const d=v[i]-v[i-1];g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n;o[i]=f()}
  return o;
}
function macd(v,a=12,b=26,c=9){
  const f=ema(v,a),s=ema(v,b),line=v.map((_,i)=>f[i]==null||s[i]==null?null:f[i]-s[i]),signal=ema(line,c);
  return{line,signal,hist:line.map((x,i)=>x==null||signal[i]==null?null:x-signal[i])};
}

// ---- デモ相場 ----
// 時刻だけで値が決まる架空の相場。状態を持たないので、足を変えても開き直しても値がつながる
function hash(seed,oct,i){let h=(seed^Math.imul(oct+1,0x9E3779B1)^Math.imul(i|0,0x85EBCA6B))|0;h=Math.imul(h^h>>>15,0x2C1B3C6D);h=Math.imul(h^h>>>12,0x297A2D39);return((h^h>>>15)>>>0)/4294967296}
function demoPrice(d,t){
  const m=t/60;let x=0;
  for(let o=-2;o<=20;o++){const sc=2**o,p=m/sc+hash(d.seed,o+50,7),i=Math.floor(p),f=p-i,a=hash(d.seed,o+3,i),b=hash(d.seed,o+3,i+1);x+=(a+(b-a)*f-.5)*2*d.vol*.7*Math.sqrt(sc/1440)}
  return d.base*Math.exp(x);
}
function bucket(t,iv){
  if(iv==='1w'){const d=86400*4;return Math.floor((t-d)/604800)*604800+d} // 月曜はじまり
  if(iv==='1M'){const d=new Date(t*1000);return Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/1000}
  return Math.floor(t/SEC[iv])*SEC[iv];
}
function demoBar(d,t,iv,now){
  let end;if(iv==='1M'){const x=new Date(t*1000);end=Date.UTC(x.getUTCFullYear(),x.getUTCMonth()+1,1)/1000}else end=t+SEC[iv];
  const len=end-t,e=Math.min(end,Math.max(now,t)),open=demoPrice(d,t),close=demoPrice(d,e);let high=Math.max(open,close),low=Math.min(open,close);
  const N=24;for(let i=1;i<N;i++){const s=t+len*i/N;if(s>=e)break;const p=demoPrice(d,s);if(p>high)high=p;if(p<low)low=p}
  const r=x=>Math.round(x*10)/10,mv=Math.abs(close/open-1)/(d.vol*Math.sqrt(len/86400));
  return{time:t,open:r(open),high:r(high),low:r(low),close:r(close),volume:Math.round(d.lot*len/86400*(.5+hash(d.seed,99,t/60)+mv)*Math.max(.02,(e-t)/len))};
}
function demoBars(d,iv,now,n=800){const o=[];let t=bucket(now,iv);for(let i=0;i<n;i++){o.push(demoBar(d,t,iv,now));t=bucket(t-1,iv)}return o.reverse()}

// ---- 模擬取引（現物のみ、通貨ごとに口座を分ける） ----
const START={DEMO:1e7,JPY:1e7,USD:1e5};
const newBook=()=>({cash:{},pos:{},orders:[],fills:[],seq:1});
const cashOf=(b,cur)=>b.cash[cur]??START[cur]??1e5;
const estPrice=(o,last)=>o.type==='market'?last:o.price;
function reserved(b,cur){return b.orders.filter(o=>o.side==='buy'&&o.cur===cur).reduce((s,o)=>s+o.price*o.qty,0)}
function sellable(b,id){return(b.pos[id]?.qty||0)-b.orders.filter(o=>o.side==='sell'&&o.id===id).reduce((s,o)=>s+o.qty,0)}
function fill(b,o,price,now){
  const p=b.pos[o.id],cost=price*o.qty;let pnl=null;
  if(o.side==='buy'){
    if(cost>cashOf(b,o.cur)+1e-6)return'現金が足りません';
    b.cash[o.cur]=cashOf(b,o.cur)-cost;
    if(p){p.avg=(p.avg*p.qty+cost)/(p.qty+o.qty);p.qty+=o.qty}else b.pos[o.id]={sym:o.sym,name:o.name,cur:o.cur,qty:o.qty,avg:price};
  }else{
    if(!p||p.qty<o.qty)return'保有数が足りません';
    pnl=(price-p.avg)*o.qty;b.cash[o.cur]=cashOf(b,o.cur)+cost;p.qty-=o.qty;if(!p.qty)delete b.pos[o.id];
  }
  b.fills.unshift({id:o.id,sym:o.sym,cur:o.cur,side:o.side,qty:o.qty,price,pnl,t:now});b.fills.length=Math.min(b.fills.length,500);
  return null;
}
// 注文を受け付ける。だめなら理由の文字列、通れば null を返す
function place(b,o,last,now){
  if(!Number.isInteger(o.qty)||o.qty<=0)return'数量は1以上の整数で入れてください';
  if(!(last>0))return'価格をまだ取得できていません';
  if(o.type!=='market'&&!(o.price>0))return'価格を入れてください';
  if(o.side==='sell'&&sellable(b,o.id)<o.qty)return'売れる保有数が足りません（模擬取引は現物のみです）';
  if(o.side==='buy'&&estPrice(o,last)*o.qty>cashOf(b,o.cur)-reserved(b,o.cur)+1e-6)return'買付余力が足りません';
  if(o.type==='stop'&&(o.side==='buy'?o.price<=last:o.price>=last))return o.side==='buy'?'逆指値の買いは現在値より上にしてください':'逆指値の売りは現在値より下にしてください';
  if(o.type==='market')return fill(b,o,last,now);
  b.orders.push({...o,no:b.seq++,t:now});match(b,o.id,last,now);return null;
}
function match(b,id,last,now){
  const done=[];
  for(const o of b.orders.filter(x=>x.id===id)){
    const hit=o.type==='limit'?(o.side==='buy'?last<=o.price:last>=o.price):(o.side==='buy'?last>=o.price:last<=o.price);
    if(!hit)continue;
    b.orders=b.orders.filter(x=>x!==o);done.push({o,err:fill(b,o,last,now)});
  }
  return done;
}
// ---- 株のまとめ登録 ----
// 1行に「コード 名前 株数 取得単価」。名前・株数・単価は省ける。区切りはタブ・カンマ・空白
const CODE=/^[0-9A-Z][0-9A-Z.\-]{0,9}$/i;
const guessMarket=c=>/^\d[\dA-Z]\d[\dA-Z]$/i.test(c)?'JPX':/^[A-Z.\-]+$/i.test(c)?'':null;
function parseStocks(text){
  const ok=[],bad=[];
  for(const raw of text.split('\n')){
    const l=raw.normalize('NFKC').replace(/、/g,',').trim();if(!l)continue;
    const c=l.split(','),f=(l.includes('\t')?l.split('\t'):/,\s/.test(l)?l.split(/,\s+/):CODE.test(c[0].trim())?c:l.split(/\s+/)).map(x=>x.trim()).filter(Boolean);
    const code=f.shift(),n=[],name=[];
    for(const x of f){const v=x.replace(/^[¥$]|[株円]$/g,'');if(/^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(v))n.push(+v.replace(/,/g,''));else name.push(x)}
    if(!CODE.test(code)||n.length>2||n.some(x=>!(x>0)))bad.push(raw.trim());else ok.push({code:code.toUpperCase(),name:name.join(' '),qty:n[0]??null,avg:n[1]??null});
  }
  return{ok,bad};
}
const api={guessMarket,parseStocks,SEC,sma,ema,bollinger,rsi,macd,demoPrice,demoBars,demoBar,bucket,newBook,cashOf,reserved,sellable,place,match};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.Core=api;
})(typeof window!=='undefined'?window:globalThis);
