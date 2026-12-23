// 電波がなくても開けるように、画面と文字起こしの部品を端末に残す
const NAME='mimi-v1',SHELL=['./','manifest.json','icon-192.png','tags.js','transcribe-worker.js','zh-worker.js','zh2-worker.js','zh-common.js','../vendor/pinyin-pro.js','../vendor/anthropic.js','../vendor/sensevoice/opencc.js','../vendor/dict/zh-ja-1.txt'];
self.addEventListener('install',e=>e.waitUntil(caches.open(NAME).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('mimi-')&&k!==NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin||e.request.headers.has('range'))return;
  const opt={ignoreSearch:e.request.mode==='navigate'};
  const net=async()=>{const r=await fetch(e.request);if(r.status===200){const k=r.clone();e.waitUntil(caches.open(NAME).then(c=>c.put(e.request,k)).catch(()=>{}))}return r};
  const hit=()=>caches.open(NAME).then(c=>c.match(e.request,opt));
  // vendor は中身が変わらないので端末優先、それ以外は新しい版を優先
  e.respondWith(u.pathname.includes('/vendor/')?hit().then(r=>r||net()):net().catch(async err=>{const r=await hit();if(r)return r;throw err}));
});
