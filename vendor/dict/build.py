"""中日辞書 zh-ja-1.txt を作る。

python3 build.py cedict.json jamdict.db omw-1.4 jieba/dict.txt   （要 pip install opencc）
  cedict.json  npm の cedict-json（CC-CEDICT）
  jamdict.db   PyPI の jamdict-data に入っている jamdict.db.xz を展開したもの（JMdict）
  omw-1.4      Open Multilingual WordNet（cow と jpn を使う）
  dict.txt     PyPI の jieba に入っている単語の頻度

1行1語: 簡体の見出し \t 頻度(10*ln) \t 手書きの日本語訳 \t 読みごとに「ピンイン|台湾の発音|自動で選んだ日本語訳|英語」
手書きの訳は hand.txt。中身を変えたらファイル名の番号を上げ、player/index.html も合わせる（端末に保存した古い版が使われ続けるため）
"""
import gzip,json,math,os,re,sqlite3,sys
from collections import defaultdict
from opencc import OpenCC
HERE=os.path.dirname(os.path.abspath(__file__))
t2s=OpenCC('t2s').convert;jp2t=OpenCC('jp2t').convert;A=sys.argv[1:]
CE=json.load(open(A[0]));FQ={}
for l in open(A[3],encoding='utf8'):
    w,f,*_=l.split(' ');FQ[w]=int(f)
def key(g):
    g=re.sub(r'\(.*?\)|\[.*?\]','',g.lower());g=re.sub(r'\b(sth|sb|something|someone|somebody|one\'s|oneself)\b','',g);g=re.sub(r'^(a|an|the|to be) (?=\w)',lambda m:'be ' if m[1]=='to be' else '',g.strip());return re.sub(r'[^a-z0-9 ]+',' ',g).strip().replace('  ',' ')
d=sqlite3.connect(A[1]).execute
kj=defaultdict(list);kn=defaultdict(list)
kp={k for k,t in d('select kid,text from KJP') if re.match(r'ichi1|news1|spec1|nf[01]',t)};np_={k for k,t in d('select kid,text from KNP') if re.match(r'ichi1|news1|spec1|nf[01]',t)}
bad={k for k,t in d('select kid,text from KJI')}
for i,s,t in d('select ID,idseq,text from Kanji'):
    if i not in bad:kj[s].append((i not in kp,len(kj[s]),t))
for i,s,t in d('select ID,idseq,text from Kana'):kn[s].append((i not in np_,len(kn[s]),t))
sen=defaultdict(list);gl=defaultdict(list);misc=defaultdict(list);pos=defaultdict(list)
for i,s in d('select ID,idseq from Sense order by ID'):sen[s].append(i)
for s,l,t in d('select sid,lang,text from SenseGloss'):
    if l in(None,'','eng'):gl[s].append(t)
for s,t in d('select sid,text from misc'):misc[s].append(t)
for s,t in d('select sid,text from pos'):pos[s].append(t)
BAD=re.compile(r'archa|obso|vulg|slang|dated|histor|rare|colloq|poet|deroga|sensi')
J=[];IX=defaultdict(list)
for q in set(kj)|set(kn):
    a=sorted(kj[q]);b=sorted(kn[q]);common=bool(a and not a[0][0]) or bool(b and not b[0][0])
    ss=sen[q]
    for n_,s in enumerate(ss):
        uk=any('kana alone' in m for m in misc[s]);w=(b[0][2] if (uk or not a) else a[0][2]);kan=a[0][2] if a else ''
        if any(BAD.search(m) for m in misc[s]):continue
        ks={key(g) for g in gl[s]}-{''};k_=len(J);J.append((w,b[0][2] if b else '',kan,common,n_,ks,pos[s]))
        for k in ks:IX[k].append(k_)
# WordNet
ws=defaultdict(set);js=defaultdict(set)
for f,l_,D in((A[2]+'/cow/wn-data-cmn.tab','cmn:lemma',ws),(A[2]+'/jpn/wn-data-jpn.tab','jpn:lemma',js)):
    for l in open(f,encoding='utf8'):
        p=l.rstrip('\n').split('\t')
        if len(p)>2 and p[1]==l_:D[p[2].replace('+','')].add(p[0])
simp={}
def S_(w):
    if w not in simp:simp[w]=t2s(jp2t(w))
    return simp[w]
def ja(w,gs,n=3):
    ks=[key(g) for g in gs];sc=defaultdict(float);hit=defaultdict(set)
    for r,k in enumerate(ks):
        if not k:continue
        c=IX.get(k,[])
        for j in c:
            if j in hit and k in hit[j]:continue
            hit[j].add(k);sc[j]+=(1 if ' ' in k.replace('to ','') else .8)/math.sqrt(1+len(c)/6)*(1 if r<3 else .7)
    out={}
    for j,v in sc.items():
        W,yo,kan,com,n_,kk,ps=J[j];sh=set(S_(kan))&set(w);same=S_(kan)==w
        v2=v*(1.3 if com else .55)/(1+.35*n_)+(.35*len(sh)/max(len(w),1))+(.6 if same else 0)
        wn=ws.get(w,set())&(js.get(W,set())|js.get(kan,set()))
        if wn:v2+=.45
        if len(hit[j])>1:v2+=.25*(len(hit[j])-1)
        if W not in out or out[W][0]<v2:out[W]=(v2,yo,len(hit[j]),bool(sh),bool(wn))
    r=sorted(out.items(),key=lambda x:-x[1][0])
    r=[(a,b) for a,b in r if b[0]>=(1.25 if b[3] or b[4] else 1.6)]
    return [(a,b) for a,b in r if b[0]>=r[0][1][0]*.6][:n] if r else []

HD=dict(l.rstrip('\n').split('=',1) for l in open(HERE+'/hand.txt',encoding='utf8') if '=' in l)
M={'a':'āáǎà','e':'ēéěè','i':'īíǐì','o':'ōóǒò','u':'ūúǔù','ü':'ǖǘǚǜ'}
def tone(p):
    o=[]
    for s in p.replace('u:','ü').replace('U:','Ü').split():
        m=re.match(r'^([A-Za-zü]+)([1-5])$',s)
        if not m:o.append(s);continue
        b,t=m[1],int(m[2])
        if t<5:
            low=b.lower();k=next((i for i,c in enumerate(low) if c in 'ae'),-1)
            if k<0:k=low.find('ou')
            if k<0:
                v=[i for i,c in enumerate(low) if c in 'iouü'];k=v[-1] if v else -1
            if k>=0:c=M[low[k]][t-1];b=b[:k]+(c.upper() if b[k].isupper() else c)+b[k+1:]
        o.append(b)
    return ' '.join(o)
X=re.compile(r'([^\s|(\[;,]+)\|([^\s|(\[;,]+)')
def clean(g):
    g=X.sub(r'\2',g);g=re.sub(r'\[([A-Za-z0-9: ]+)\]',lambda m:'('+tone(m[1])+')',g);return re.sub(r'\s*\(CL:[^)]*\)*|\s+',' ',g).replace('|','/').replace('\t',' ').strip()
by=defaultdict(list)
for e in CE:
    if re.search('[㐀-鿿]',e['simplified']):by[e['simplified']].append(e)
for w in HD:by.setdefault(w,[])
rows=[];na=nh=0
for w,es in by.items():
    R={}
    for e in es:
        tw='';g=[]
        for x in e['english']:
            m=re.match(r'Taiwan pr\. \[([^\]]+)\]$',x.strip())
            if m:tw=tone(m[1]);continue
            m=re.search(r'\(Taiwan pr\. \[([^\]]+)\]\)',x)
            if re.match(r'(CL:|also pr\.)',x):continue
            g.append(x)
        r=R.setdefault(e['pinyin'].lower(),{'p':e['pinyin'],'tw':'','g':[],'v':[]});r['tw']=r['tw'] or tw
        if e['pinyin'].islower():r['p']=e['pinyin']
        for x in g:(r['v'] if re.match(r'(old |archaic |erhua |Japanese )?variant of|used in|surname |see |\(old\) variant',x) else r['g']).append(x)
    rs=[]
    for r in R.values():
        a=[] if w in HD else [x for x,_ in ja(w,r['g'])];na+=bool(a)
        g=[clean(x) for x in (r['g'] or r['v'][:2])][:8]
        if not g and not r['tw']:continue
        rs.append((not r['g'],'|'.join([tone(r['p']),r['tw'],'、'.join(a),'; '.join(g)])))
    rs=[x for _,x in sorted(rs,key=lambda q:q[0])]
    f=FQ.get(w,0);nh+=w in HD
    if rs or w in HD:rows.append((w,'\t'.join([w,str(round(math.log(f)*10) if f else 0),HD.get(w,'')]+rs)))
# JavaScript の文字列比較と同じ順（画面側で二分探索する）
rows.sort(key=lambda r:r[0].encode('utf-16-be'));t='\n'.join(r for _,r in rows)
assert not any(HD[w] and ('\t' in HD[w] or '|' in HD[w]) for w in HD)
open(HERE+'/zh-ja-1.txt','w',encoding='utf8').write(t)
print(len(rows),'手書き',nh,'自動',na,'MB',len(t.encode())/1e6,'gz',len(gzip.compress(t.encode()))/1e6)
