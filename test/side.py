# 손에 들고 시작한 뒤 거치대에 놓아 옆에서 보는 경우를 처음부터 끝까지 확인한다. 2027-01-01 실제 로그의 모서리를 쓴다.
import os,sys,json,base64,time,tempfile,subprocess,functools,threading,http.server
from playwright.sync_api import sync_playwright
here=os.path.dirname(os.path.abspath(__file__)); D=tempfile.mkdtemp(); subprocess.run(['node',here+'/side.mjs',D],check=True)
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(H,directory=here+'/../docs'));threading.Thread(target=srv.serve_forever,daemon=True).start()
CAM=r'''
const cv=document.createElement('canvas');cv.width=720;cv.height=1280;const x=cv.getContext('2d');window.S={i:'front',hand:0,dx:0,dy:0};const I={};
for(const n of ['front','side','bad','f3','e5','g4','back','Nc3','Nf6','other','e4']){I[n]=new Image();I[n].src='/shot_'+n+'.png'}
setInterval(()=>{const m=I[S.i];if(!m.complete)return;const t=performance.now()/90;x.fillStyle='#999';x.fillRect(0,0,720,1280);x.drawImage(m,S.dx+Math.sin(t)*.7,S.dy,720,1280);if(S.hand){x.fillStyle='#c89678';x.fillRect(300+Math.sin(t)*40,850,120,430)}
for(let i=0;i<200;i++){x.fillStyle=`rgba(${Math.random()>.5?'255,255,255':'0,0,0'},.06)`;x.fillRect(Math.random()*720,Math.random()*1280,5,5)}},50);
navigator.mediaDevices.getUserMedia=async c=>{const s=cv.captureStream(20);if(c.audio){const a=new AudioContext(),d=a.createMediaStreamDestination(),o=a.createOscillator();o.connect(d);o.start();s.addTrack(d.stream.getAudioTracks()[0])}return s};'''
ok=True
def check(n,c,i=''):
    global ok; ok&=bool(c); print('PASS' if c else 'FAIL',n,i,flush=True)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROME'),args=['--autoplay-policy=no-user-gesture-required']); g=b.new_context(viewport={'width':412,'height':915},device_scale_factor=2).new_page(); g.add_init_script(CAM); errs=[]; g.on('pageerror',lambda e:errs.append(str(e)))
    g.route('**/shot_*.png',lambda r:r.fulfill(path=D+'/'+r.request.url.split('shot_')[-1])); told=[]
    def ws(r):
        def on(m):
            j=json.loads(m)
            if 'setup' in j: r.send('{"setupComplete":{}}')
            t=j.get('realtimeInput',{}).get('text')
            if t: told.append((time.time(),t)); r.send(json.dumps({'serverContent':{'modelTurn':{'parts':[{'inlineData':{'data':base64.b64encode(bytes(4800)).decode()}}]},'outputTranscription':{'text':'네!'}}})); r.send(json.dumps({'serverContent':{'turnComplete':True}}))
        r.on_message(on)
    g.route_web_socket(lambda u:'generativelanguage' in u,ws); g.route('**/v1beta/models/**',lambda r:r.fulfill(json={'candidates':[{'content':{'parts':[{'text':'{"move":"none"}'}]}}]}))
    g.goto(f'http://localhost:{srv.server_port}/'); g.fill('#key','K'); g.click('#begin'); g.wait_for_selector('#go:visible')
    try: g.wait_for_selector('#go',state='hidden',timeout=15000); check('정면에서 저절로 시작',True)
    except Exception: check('정면에서 저절로 시작',False,g.inner_text('#msg'))
    M=lambda:g.inner_text('#moves')
    def show(i,want,hand=True,t=10):
        if hand: g.evaluate('S.hand=1'); g.wait_for_timeout(700)
        g.evaluate('i=>{S.i=i;S.hand=0}',i); s=time.time()
        while time.time()-s<t and not M().endswith(want): g.wait_for_timeout(50)
        check('읽기 '+want,M().endswith(want),f'{time.time()-s:.1f}초 | {M()}'); return s
    g.wait_for_timeout(1000); g.evaluate("S.i='side'"); s=time.time()
    while time.time()-s<10 and '새 자리' not in g.inner_text('#msg'): g.wait_for_timeout(50)
    check('거치대로 옮기면 다시 맞춤','새 자리' in g.inner_text('#msg'),f'{time.time()-s:.1f}초'); g.wait_for_timeout(600)
    told.clear(); g.evaluate("S.i='bad'"); s=time.time()
    while time.time()-s<7 and not told: g.wait_for_timeout(50)
    check('폰을 대각선에 놓으면 규칙 설명',told and '대각선' in told[0][1],(f'{told[0][0]-s:.1f}초',told[0][1][:110]) if told else g.inner_text('#msg')); g.screenshot(path='/tmp/side1.png')
    g.evaluate("S.i='side'"); g.wait_for_timeout(1500)
    show('f3','f3'); g.evaluate('S.dx=9;S.dy=-7'); show('e5','e5'); told.clear(); s=show('g4','g4'); g.wait_for_timeout(700)
    check('바로 체크메이트 당할 실수를 짚음',any('바로 체크메이트' in t for _,t in told),[(f'{a-s:.1f}초',t[:120]) for a,t in told]); g.screenshot(path='/tmp/side2.png')
    show('back','e5'); show('Nc3','Nc3'); show('Nf6','Nf6'); g.evaluate("S.i='other';S.dx=S.dy=0"); s=time.time()
    while time.time()-s<12 and '새 자리' not in g.inner_text('#msg'): g.wait_for_timeout(50)
    check('반대편으로 옮겨도 이어감',M().endswith('Nf6') and '새 자리' in g.inner_text('#msg'),f'{time.time()-s:.1f}초 '+M()); show('e4','e4')
    check('페이지 오류 없음',not errs,errs)
    if os.environ.get('DUMP'):
        for l in g.evaluate("import('./log.js?v='+document.querySelector('meta[name=version]').content).then(m=>m.text())").split('\n'):
            j=json.loads(l); [j.pop(k,None) for k in ('before','after','frame')]; print(json.dumps(j,ensure_ascii=False)[:420])
    b.close()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(not ok)
