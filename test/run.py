# 원근이 있는 가짜 체스판을 카메라로, 가짜 Gemini 서버를 소켓으로 붙여 전체 흐름을 확인한다.
import json, base64, sys, time, subprocess, functools, threading, http.server, os
from playwright.sync_api import sync_playwright
APP=os.path.abspath(os.path.join(os.path.dirname(__file__),'../docs'))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=APP)); threading.Thread(target=srv.serve_forever,daemon=True).start()
URL=f'http://localhost:{srv.server_port}/'
CAM=r'''
const cv=document.createElement('canvas');cv.width=1280;cv.height=720;const x=cv.getContext('2d');
window.S={fen:location.hash==='#empty'?'8/8/8/8/8/8/8/8':'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR',hand:false,light:0,dx:0,dy:0};
const Q=[[400,110],[880,110],[1120,660],[160,660]];// a8 h8 h1 a1
function hom(u,v){const[p0,p1,p2,p3]=Q,dx1=p1[0]-p2[0],dx2=p3[0]-p2[0],sx=p0[0]-p1[0]+p2[0]-p3[0],dy1=p1[1]-p2[1],dy2=p3[1]-p2[1],sy=p0[1]-p1[1]+p2[1]-p3[1],n=dx1*dy2-dx2*dy1,g=(sx*dy2-dx2*sy)/n,h=(dx1*sy-sx*dy1)/n,w=g*u+h*v+1;
return[((p1[0]-p0[0]+g*p1[0])*u+(p3[0]-p0[0]+h*p3[0])*v+p0[0])/w,((p1[1]-p0[1]+g*p1[1])*u+(p3[1]-p0[1]+h*p3[1])*v+p0[1])/w]}
window.project=hom;
function paint(){x.setTransform(1,0,0,1,0,0);x.fillStyle='#6b5a48';x.fillRect(0,0,1280,720);x.setTransform(1,0,0,1,S.dx,S.dy);
for(let r=0;r<8;r++)for(let c=0;c<8;c++){x.beginPath();[[c,r],[c+1,r],[c+1,r+1],[c,r+1]].forEach(([a,b],i)=>{const p=hom(a/8,b/8);i?x.lineTo(...p):x.moveTo(...p)});x.fillStyle=(r+c)%2?'#7a4e2c':'#d9bd8c';x.fill()}
const T={p:.75,n:1,b:1.15,r:.9,q:1.35,k:1.5};
S.fen.split('/').forEach((row,r)=>{let c=0;for(const ch of row){if(+ch){c+=+ch;continue}
const[a,b]=hom((c+.5)/8,(r+.62)/8),w=(hom((c+1)/8,(r+.6)/8)[0]-hom(c/8,(r+.6)/8)[0])*.32,h=T[ch.toLowerCase()]*w*1.5;
x.fillStyle=ch<'a'?'#efe6d2':'#2b2320';x.beginPath();x.ellipse(a,b,w,w*.45,0,0,7);x.fill();x.beginPath();x.moveTo(a-w*.8,b);x.lineTo(a-w*.4,b-h);x.lineTo(a+w*.4,b-h);x.lineTo(a+w*.8,b);x.fill();x.beginPath();x.arc(a,b-h,w*.5,0,7);x.fill();c++}});
if(S.hand){x.fillStyle='#d8a07a';x.fillRect(480,250,260,470)}
if(S.light){x.fillStyle=`rgba(255,255,255,${S.light})`;x.fillRect(0,0,1280,720)}
for(let i=0;i<400;i++){x.fillStyle=`rgba(${Math.random()>.5?'255,255,255':'0,0,0'},.06)`;x.fillRect(Math.random()*1280,Math.random()*720,6,6)}}
paint();setInterval(paint,50);
navigator.mediaDevices.getUserMedia=async c=>{const s=cv.captureStream(20);if(c.audio){const a=new AudioContext(),d=a.createMediaStreamDestination(),o=a.createOscillator();o.connect(d);o.start();d.stream.getAudioTracks().forEach(t=>s.addTrack(t))}return s};
'''
import chess_lines
PART=sys.argv[1] if len(sys.argv)>1 else 'moves'  # moves | flow | solo
ok=True
def check(name,c,info=''):
    global ok; ok&=bool(c); print(('PASS ' if c else 'FAIL ')+name,info,flush=True)
with sync_playwright() as p:
    zz=lambda t:pg.wait_for_timeout(t*1000)
    b=p.chromium.launch(executable_path=os.environ.get('CHROME'),args=['--autoplay-policy=no-user-gesture-required'])
    c=b.new_context(viewport={'width':412,'height':915},has_touch=True); pg=c.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
    pg.add_init_script(CAM)
    got=[]; socks=[]; vis=[]
    def ws(r):
        socks.append(r)
        def on(m):
            j=json.loads(m); got.append(j)
            if 'setup' in j: r.send(b'{"setupComplete":{}}'); r.send(json.dumps({'sessionResumptionUpdate':{'newHandle':'H1','resumable':True}}))
            t=j.get('realtimeInput',{}).get('text')
            if t:
                r.send(json.dumps({'serverContent':{'modelTurn':{'parts':[{'inlineData':{'mimeType':'audio/pcm;rate=24000','data':base64.b64encode(bytes(9600)).decode()}}]},'outputTranscription':{'text':'좋아요, 살펴볼까요?'}}}))
                r.send(json.dumps({'serverContent':{'turnComplete':True}}))
        r.on_message(on)
    pg.route_web_socket(lambda u:'generativelanguage' in u,ws)
    pg.route('**/v1beta/models/**',lambda r:(vis.append(json.loads(r.request.post_data)),r.fulfill(json={'candidates':[{'content':{'parts':[{'text':'{"move":"none"}'}]}}]})))
    if PART=='solo':
        pg.add_init_script("const g=navigator.mediaDevices.getUserMedia;window.asked=[];navigator.mediaDevices.getUserMedia=c=>{asked.push(c);return g(c)}")
        pg.goto(URL+'?password=abc'); check('주소에 든 키 지우고 알림',pg.url==URL and pg.is_visible('#leak'))
        import re; h,j=open(APP+'/index.html').read(),open(APP+'/app.js').read(); ver=re.search("VERSION = '(.+?)'",j)[1]; check('버전 표기 일치',set(re.findall(r'\?v=([\w-]+)',h))=={ver} and f'content="{ver}"' in h)
        pg.goto(URL); pg.select_option('#mode','solo'); check('설정 화면 전환',pg.inner_text('#begin')=='연습 시작' and not pg.is_visible('#side_')); pg.screenshot(path='/tmp/solo_a.png')
        hist=lambda:pg.evaluate("document.getElementById('moves').textContent.replace(/\\d+\\. /g,'').split(' ').filter(Boolean)")
        def mv(a,b2,n):
            pg.click(f'[data-sq={a}]'); pg.click(f'[data-sq={b2}]'); end=time.time()+12
            while time.time()<end and len(hist())<n: zz(.1)
            zz(.3); return hist()
        # 키 없이: 카메라도 마이크도 묻지 않는다
        pg.click('#begin'); pg.wait_for_selector('#play:not([hidden])'); check('권한 요청 없음',pg.evaluate('asked.length')==0 and not pg.is_visible('#cam'))
        pg.click('[data-sq=e2]'); check('갈 수 있는 칸 표시',pg.locator('.to').count()==2); pg.click('[data-sq=e2]')
        check('AI가 흑으로 응수',len(mv('e2','e4',2))==2,hist()); check('좋은 수 평가','e4' in pg.inner_text('#grade') and '수' in pg.inner_text('#grade'),pg.inner_text('#grade'))
        pg.click('#undo'); zz(.3); check('무르면 내 차례',hist()==[])
        mv('g2','g4',2); check('나쁜 수 평가','더 나은 수' in pg.inner_text('#grade'),pg.inner_text('#grade')); pg.screenshot(path='/tmp/solo_b.png')
        pg.click('#gradeBtn'); check('평가 끄기',mv('h2','h3',4) and not pg.is_visible('#grade') and '켜기' in pg.inner_text('#gradeBtn'))
        pg.click('#home'); pg.wait_for_selector('#setup:visible'); check('설정 기억',pg.input_value('#grade_')=='off' and pg.input_value('#mode')=='solo')
        # 로그 서버: 코드가 없으면 아무것도 보내지 않고, 코드로 열면 글만 보낸다
        sent=[]; pg.route('**/firestore.googleapis.com/**',lambda r:(sent.append((r.request.url,json.loads(r.request.post_data))),r.fulfill(json={})))
        zz(3.5); check('코드 없으면 전송 안 함',not sent); pg.goto(URL+'README'); errs.clear(); pg.goto(URL+'#log=TESTCODE'); zz(3.5)
        check('코드로 열면 자동 전송',len(sent)>=1 and '/chessLogs/TESTCODE/batches' in sent[0][0] and '"open"' in sent[0][1]['fields']['lines']['stringValue'] and pg.url==URL and pg.is_visible('#remote'))
        # 키 있으면: 마이크만, 평가를 말로
        pg.select_option('#grade_','on'); pg.fill('#key','SECRETKEY'); pg.click('#begin'); pg.wait_for_selector('#play:not([hidden])')
        check('마이크만 요청',pg.evaluate('asked.length==1&&asked[0].video===false'))
        check('예전 설정을 대화형으로 한 번만 바꿈',pg.evaluate("localStorage.getItem('coach.talkative')")=='1')
        zz(.5); mv('f2','f3',2); zz(1); tx=[g['realtimeInput']['text'] for g in got if 'text' in g.get('realtimeInput',{})]
        check('평가를 코치에게 전달',len(tx)==1 and '평가' in tx[0],tx)
        zz(1); socks[-1].send(json.dumps({'serverContent':{'inputTranscription':{'text':'나이트를 거기로 옮겨 줘'}}}))
        socks[-1].send(json.dumps({'toolCall':{'functionCalls':[{'id':'1','name':'record_move','args':{'from':'b1','to':'c3'}}]}})); zz(4)
        check('말로 두기',len(hist())==4 and hist()[2]=='Nc3',hist())
        pg.click('#new'); zz(.5); check('새 게임',hist()==[] and '백으로' in pg.inner_text('#msg'))
        zz(3.2); al=json.dumps(sent); check('전송에 키와 사진 없음','SECRETKEY' not in al and 'grade' in al and '/9j/' not in al,len(al))
        check('페이지 오류 없음',not errs,errs)
        g2=c.new_page(); early=[]; g2.route('**/app.js*',lambda r:r.abort()); g2.route('**/firestore.googleapis.com/**',lambda r:(early.append(r.request.post_data),r.fulfill(json={}))); g2.goto(URL); g2.wait_for_timeout(8600)
        check('앱이 안 떠도 알림',early and 'APP-NOT-LOADED' in early[0],early[:1])
        b.close(); print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(not ok)
    pg.goto(URL); pg.fill('#key','SECRETKEY'); pg.evaluate("localStorage.setItem('coach.chat','key')"); pg.reload(); pg.fill('#key','SECRETKEY'); pg.select_option('#mic','ptt'); pg.click('button.main'); pg.wait_for_selector('#play:not([hidden])')
    pg.screenshot(path='/tmp/'+PART+'_s1.png')
    def corner(u,v):
        q=pg.evaluate('([u,v])=>project(u,v)',[u,v]); r=pg.locator('#ov').bounding_box(); pg.mouse.click(r['x']+q[0]/1280*r['width'],r['y']+q[1]/720*r['height'])
    if PART=='moves':
        try: pg.wait_for_selector('#go',state='hidden',timeout=15000); auto=True
        except Exception: auto=False
        check('판을 스스로 찾아 시작',auto,pg.inner_text('#msg'))
    else:
        pg.click('#reset')
        for q in [(1.03,1.02),(-.03,.01),(.02,.96),(.97,-.03)]: corner(*q)
        check('대충 찍어도 방향 추정','맞는지' in pg.inner_text('#msg'),pg.inner_text('#msg')); pg.screenshot(path='/tmp/'+PART+'_s2.png'); pg.click('#go')
    zz(1.5)
    def hist(): return pg.inner_text('#moves')
    def play(fen,want,hand=True,t=9):
        if hand: pg.evaluate('S.hand=true'); zz(.5)
        pg.evaluate('f=>{S.fen=f;S.hand=false}',fen)
        end=time.time()+t
        while time.time()<end and not hist().endswith(want): zz(.1)
        check('수 인식 '+want,hist().endswith(want),hist())
        if not hist().endswith(want):
            # 읽지 못한 까닭을 기록으로 보여 주고 멈춘다. 뒤의 수는 모두 따라서 틀린다.
            for l in pg.evaluate("import('./log.js?v='+document.querySelector('meta[name=version]').content).then(m=>m.text())").split('\n')[-14:]: print(l[:330])
            b.close(); print('SOME FAILED'); sys.exit(1)
    LINE=chess_lines.LINE if PART=='moves' else chess_lines.LINE[:4]
    for k,(fen,want) in enumerate(LINE):
        if k in (2,9,15): pg.evaluate('d=>{S.dx=d[0];S.dy=d[1]}',{2:[14,-9],9:[-22,12],15:[25,20]}[k]); zz(.3)  # 폰이 밀림
        play(fen,want)
    pg.evaluate('S.light=.12'); zz(2.5); check('조명 변화 무시',hist().endswith(LINE[-1][1]))
    pg.evaluate('S.light=0'); zz(2)
    pg.screenshot(path='/tmp/'+PART+'_s3.png')
    texts=[g['realtimeInput']['text'] for g in got if 'text' in g.get('realtimeInput',{})]
    check('첫인사','시작 인사' in texts[0],len(texts))
    check('지켜보며 말을 걸음',2<=len(texts)<=len(LINE)+1,(len(texts),texts[1:4]))
    if PART=='moves': check('실수는 꼭 짚음',any('실수' in t or '체크!' in t for t in texts),[t[:90] for t in texts if '실수' in t or '체크!' in t][:3])
    check('코치 말이 화면에 나옴','살펴볼까요' in pg.inner_text('#said'))
    aud=lambda:sum(1 for g in got if any(base64.b64decode(g.get('realtimeInput',{}).get('audio',{}).get('data',''))))
    check('버튼 전에는 마이크 닫힘',aud()==0)
    check('좌표 없이 말함',not any('→' in t for t in texts))
    check('판 어긋남 오경보 없음','달라' not in pg.inner_text('#msg'),pg.inner_text('#msg'))
    if PART=='moves':
        check('페이지 오류 없음',not errs,errs); b.close(); print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(not ok)
    # 실제로 무른 수
    n=hist(); pg.evaluate('f=>S.fen=f',LINE[-2][0]); zz(2.5); check('무르기 인식',hist()!=n and hist().endswith(LINE[-2][1]),hist())
    # 오인식 취소: 같은 수를 다시 넣지 않아야 한다
    play(LINE[-1][0],LINE[-1][1]); pg.click('#undo'); zz(4.5); check('취소한 수 재인식 안 함',hist().endswith(LINE[-2][1]),hist())
    check('애매하면 사진 확인 호출',len(vis)>=1,pg.inner_text('#msg'))
    # 오인식 감지: 화면 판에만 다른 수를 넣는다
    pg.evaluate('f=>S.fen=f',LINE[1][0]); zz(5)
    while pg.inner_text('#moves')!='1. e4 e5': pg.click('#undo'); zz(.2)
    zz(3); pg.click('[data-sq=g1]'); pg.click('[data-sq=h3]'); zz(5); check('판 어긋남 감지','달라' in pg.inner_text('#msg') and 'h3' in pg.inner_text('#msg'),pg.inner_text('#msg'))
    # 말하기 버튼
    zz(2); pg.click('#talk'); zz(1.5); check('버튼 누르면 마이크 열림',aud()>5 and '듣는 중' in pg.inner_text('#talk')); pg.click('#talk'); zz(.3)
    k=aud(); zz(.8); check('다시 누르면 닫힘',aud()==k and any(g.get('realtimeInput',{}).get('audioStreamEnd') for g in got))
    # 도구
    socks[-1].send(json.dumps({'toolCall':{'functionCalls':[{'id':'1','name':'get_position','args':{}},{'id':'2','name':'record_move','args':{'from':'a1','to':'a8'}}]}})); zz(2)
    tr=[g['toolResponse'] for g in got if 'toolResponse' in g]
    check('도구 응답',tr and tr[0]['functionResponses'][0]['response'].get('recommended_now') and 'error' in tr[0]['functionResponses'][1]['response'],json.dumps(tr[0]['functionResponses'][0]['response'],ensure_ascii=False)[:300] if tr else '')
    r0=tr[0]['functionResponses'][0]['response']
    check('추천 수는 모두 합법수',all(m in r0['legal_moves'] for m in r0['recommended_now']))
    pg.click('#flag'); zz(.5)
    with pg.expect_download() as dl: pg.click('#send')
    dl.value.save_as('/tmp/coach-log.txt'); L=[json.loads(l) for l in open('/tmp/coach-log.txt')]; T={l['type'] for l in L}
    check('로그 기록',{'start','board','read','move','unsure','undo','mismatch','told','coach','tool','FLAG'}<=T,T); check('로그에 키 없음',next(l for l in L if l['type']=='start')['settings']['key'] is True and 'SECRETKEY' not in open('/tmp/coach-log.txt').read())
    # 재연결
    socks[-1].send(json.dumps({'goAway':{'timeLeft':'5s'}})); zz(1.5)
    s=[g['setup'] for g in got if 'setup' in g]; check('이어받기 재연결',len(s)==2 and s[1]['sessionResumption'].get('handle')=='H1' and '연결됨' in pg.inner_text('#sLive'),pg.inner_text('#sLive'))
    check('페이지 오류 없음',not errs,errs)
    pg.reload(); check('키 기억',pg.input_value('#key')=='SECRETKEY' and pg.is_visible('#saved') and not pg.is_visible('#keyBox')); pg.screenshot(path='/tmp/key.png')
    pg.click('#forget'); pg.reload(); check('키 지우기',pg.input_value('#key')=='' and pg.is_visible('#keyBox')); pg.fill('#key','SECRETKEY')
    pg.click('button.main'); pg.wait_for_selector('#play:not([hidden])')
    # 부르면 답하기: 주변 대화에는 소리도 자막도 내지 않는다
    pg.reload(); pg.select_option('#mic','open'); pg.click('button.main'); pg.wait_for_selector('#play:not([hidden])')
    pg.evaluate('f=>S.fen=f','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'); pg.wait_for_selector('#go',state='hidden',timeout=15000); zz(1.5)
    def talk(heard,said):
        for m in ({'inputTranscription':{'text':heard}},{'outputTranscription':{'text':said}},{'turnComplete':True}): socks[-1].send(json.dumps({'serverContent':m}))
        zz(.4); return pg.inner_text('#said')
    zz(8.5); check('주변 대화 무시','저녁' not in talk('오늘 저녁 메뉴는 파스타 좋겠다','저녁은 파스타')); check('부르지 않아도 규칙 질문에 대답','아니요' in talk('폰은 옆으로 가도 돼?','아니요, 앞으로만 가요')); check('부르면 대답','나이트' in talk('코치 나 뭐 해','나이트를 보세요'))
    # 둘 수 없는 자리에 놓으면 규칙을 알려 준다
    got.clear(); pg.evaluate('f=>S.fen=f','rnbqkbnr/pppppppp/8/8/8/P7/1PPPPPPP/RNBQKBNR'.replace('P7/1PPPPPPP','3P4/PPPP1PPP')); zz(4)
    tx=[g['realtimeInput']['text'] for g in got if 'text' in g.get('realtimeInput',{})]; check('둘 수 없는 수를 바로 설명',any('대각선' in t for t in tx),(pg.inner_text('#msg'),tx))
    pg.evaluate('f=>S.fen=f','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'); zz(1.5); got.clear()
    for f,w in (('rnbqkbnr/pppppppp/8/8/8/5P2/PPPPP1PP/RNBQKBNR','f3'),('rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR','e5'),('rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR','g4')): play(f,w)
    zz(1); tx=[g['realtimeInput']['text'] for g in got if 'text' in g.get('realtimeInput',{})]; check('바로 체크메이트 당하는 실수를 짚음',any('바로 체크메이트' in t for t in tx),tx[-1:])
    pg.set_viewport_size({'width':915,'height':412}); zz(.5); pg.screenshot(path='/tmp/'+PART+'_s4.png')
    b.close()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(not ok)
