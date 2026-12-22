// 曲名・アーティスト・ジャケットを音声ファイルから読む（mp3 の ID3v2 と m4a）
async function readTags(file){
  const out={},buf=async(a,n)=>new DataView(await file.slice(a,a+n).arrayBuffer());
  const str=(d,a,n)=>{let s='';for(let i=0;i<n;i++)s+=String.fromCharCode(d.getUint8(a+i));return s};
  const bytes=(d,a,n)=>new Uint8Array(d.buffer,d.byteOffset+a,Math.max(0,Math.min(n,d.byteLength-a)));
  const h=await buf(0,16);
  if(h.byteLength<16)return out;
  if(str(h,0,3)==='ID3'){
    const ver=h.getUint8(3),flag=h.getUint8(5),sync=(d,a)=>d.getUint8(a)<<21|d.getUint8(a+1)<<14|d.getUint8(a+2)<<7|d.getUint8(a+3);
    if(ver<3)return out;
    const d=await buf(10,sync(h,6));let p=0;
    if(flag&64)p=ver===4?sync(d,0):d.getUint32(0)+4;
    const text=b=>{
      const enc=['windows-1252','utf-16','utf-16be','utf-8'][b[0]]||'utf-8';let raw=b.subarray(1);
      // 日本の古い mp3 は Shift_JIS のまま入っていることが多い
      if(b[0]===0&&raw.some(x=>x>127)){for(const e of ['utf-8','shift_jis','gb18030'])try{return new TextDecoder(e,{fatal:true}).decode(raw).split('\0')[0]}catch{}}
      return new TextDecoder(enc==='utf-16'&&raw[0]===0xfe?'utf-16be':enc).decode(raw).split('\0')[0].replace(/^\uFEFF/,'');
    };
    while(p+10<d.byteLength){
      const id=str(d,p,4),n=ver===4?sync(d,p+4):d.getUint32(p+4);p+=10;
      if(!/^[A-Z0-9]{4}$/.test(id)||n<=0||p+n>d.byteLength)break;
      const b=bytes(d,p,n);
      if(id==='TIT2')out.title=text(b);
      else if(id==='TPE1')out.artist=text(b);
      else if(id==='APIC'&&!out.art){
        let i=1;while(i<b.length&&b[i])i++;const mime=String.fromCharCode(...b.subarray(1,i));i+=2;
        if(b[0]===1||b[0]===2){while(i+1<b.length&&(b[i]||b[i+1]))i+=2;i+=2}else{while(i<b.length&&b[i])i++;i++}
        out.art=new Blob([b.slice(i)],{type:mime.includes('/')?mime:'image/jpeg'});
      }
      p+=n;
    }
  }else if(str(h,4,4)==='ftyp'){
    let p=0,moov=null;
    while(p+8<=file.size){
      const a=await buf(p,16);if(a.byteLength<8)break;
      let n=a.getUint32(0);if(n===1&&a.byteLength>=16)n=Number(a.getBigUint64(8));if(n===0)n=file.size-p;if(n<8)break;
      if(str(a,4,4)==='moov'){if(n<4e7)moov=await buf(p+8,n-8);break}
      p+=n;
    }
    const walk=(a,end,path)=>{
      while(moov&&a+8<=end){
        const n=moov.getUint32(a),t=str(moov,a+4,4);if(n<8||a+n>end)break;
        if(['udta','ilst'].includes(t))walk(a+8,a+n,t);
        else if(t==='meta')walk(a+12,a+n,t);
        else if(path==='ilst'&&n>24){
          const b=bytes(moov,a+24,n-24),kind=moov.getUint32(a+16);
          if(t==='\xa9nam')out.title=new TextDecoder().decode(b);
          else if(t==='\xa9ART')out.artist=new TextDecoder().decode(b);
          else if(t==='covr')out.art=new Blob([b.slice()],{type:kind===14?'image/png':'image/jpeg'});
        }
        a+=n;
      }
    };
    if(moov)walk(0,moov.byteLength,'');
  }
  for(const k of ['title','artist'])if(out[k]!==undefined&&!(out[k]=out[k].trim()))delete out[k];
  return out;
}
