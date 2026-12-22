// 実行: node --test trade/core.test.js
const test=require('node:test'),A=require('node:assert/strict'),C=require('./core.js');
const D={seed:7,base:2000,vol:.018,lot:1e6},NOW=Date.UTC(2026,5,17,3,4,30)/1000;
test('移動平均と EMA',()=>{A.deepEqual(C.sma([1,2,3,4],2),[null,1.5,2.5,3.5]);A.deepEqual(C.ema([1,2,3,4],3),[null,null,2,3])});
test('RSI の端の値',()=>{const up=[...Array(20).keys()];A.equal(C.rsi(up)[19],100);A.equal(C.rsi(up.map(x=>-x))[19],0);A.equal(C.rsi(Array(20).fill(5))[19],50)});
test('ボリンジャーと MACD',()=>{const b=C.bollinger([1,3],2);A.equal(b.up[1],4);A.equal(b.low[1],0);const m=C.macd([...Array(60).keys()]);A.equal(m.line[24],null);A.ok(Math.abs(m.line[59]-7)<1e-9);A.ok(Math.abs(m.hist[59])<1e-9)});
test('デモ相場は足を変えても現在値が同じで、時刻は昇順',()=>{
  const last=Object.keys(C.SEC).map(iv=>{const b=C.demoBars(D,iv,NOW,300);A.equal(b.length,300);b.forEach((x,i)=>{A.ok(x.low<=Math.min(x.open,x.close)&&x.high>=Math.max(x.open,x.close)&&x.low>0);if(i)A.ok(x.time>b[i-1].time)});return b.at(-1).close});
  A.equal(new Set(last).size,1);
});
test('週足は月曜、月足は1日はじまり',()=>{A.equal(new Date(C.bucket(NOW,'1w')*1000).getUTCDay(),1);A.equal(new Date(C.bucket(NOW,'1M')*1000).getUTCDate(),1)});
const o=(side,type,qty,price)=>({id:'X',sym:'X',name:'X',cur:'USD',side,type,qty,price});
test('成行の買いと売りで損益が合う',()=>{const b=C.newBook();A.equal(C.place(b,o('buy','market',100),50,1),null);A.equal(C.place(b,o('buy','market',100),70,2),null);A.equal(b.pos.X.avg,60);A.equal(C.place(b,o('sell','market',200),65,3),null);A.equal(b.pos.X,undefined);A.equal(b.fills[0].pnl,1000);A.equal(C.cashOf(b,'USD'),101000)});
test('余力・保有数・数量の検査',()=>{const b=C.newBook();A.match(C.place(b,o('buy','market',1e6),50,1),/余力/);A.match(C.place(b,o('sell','market',1),50,1),/保有数/);A.match(C.place(b,o('buy','market',1.5),50,1),/整数/);A.equal(C.place(b,o('buy','limit',1500,40),50,1),null);A.match(C.place(b,o('buy','market',1000),50,1),/余力/)});
test('指値と逆指値の約定',()=>{const b=C.newBook();C.place(b,o('buy','limit',10,45),50,1);A.equal(C.match(b,'X',46,2).length,0);A.equal(C.match(b,'X',44,3).length,1);A.equal(b.pos.X.avg,44);
  A.match(C.place(b,o('sell','stop',10,50),44,4),/現在値/);C.place(b,o('sell','stop',10,40),44,4);A.match(C.place(b,o('sell','market',1),44,4),/保有数/);C.match(b,'X',39,5);A.equal(b.pos.X,undefined);A.equal(b.orders.length,0)});
test('まとめ登録の読み取り',()=>{
  const g=s=>{const r=C.parseStocks(s);return r.bad.length?'bad':[r.ok[0].code,r.ok[0].name,r.ok[0].qty,r.ok[0].avg]};
  for(const s of['7203 トヨタ 100 2,400','7203\tトヨタ\t100株\t2,400円','7203,トヨタ,100,2400','7203, トヨタ, 100, 2,400','７２０３　トヨタ　１００　２４００'])A.deepEqual(g(s),['7203','トヨタ',100,2400],s);
  A.deepEqual(g('aapl'),['AAPL','',null,null]);A.deepEqual(g('NVDA 1.5 $120.25'),['NVDA','',1.5,120.25]);
  for(const s of['トヨタ 100','7203,1,000,2,400','7203 0 100'])A.equal(g(s),'bad',s);
  A.equal(C.guessMarket('130A'),'JPX');A.equal(C.guessMarket('BRK.B'),'');A.equal(C.guessMarket('00700'),null);
});
