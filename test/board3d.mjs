// 실제와 비슷한 3D 체스판을 그린다: 회전체 말, 나뭇결, 그림자, 잡음. VIEWS는 폰을 놓는 자리별 판 모서리(a8 h8 h1 a1, 720x1280).
import {pose} from '../docs/scene.js';
const PROF={p:[[0,.3],[.12,.3],[.2,.18],[.55,.12],[.62,.2],[.66,.12],[.78,.19],[.92,.12],[.97,0]],r:[[0,.33],[.15,.33],[.25,.2],[.8,.18],[.85,.27],[1.1,.27],[1.11,0]],n:[[0,.33],[.15,.33],[.25,.24],[.6,.25],[1,.27],[1.2,.14],[1.25,0]],b:[[0,.32],[.15,.32],[.25,.18],[.85,.11],[.9,.22],[1.15,.19],[1.35,.07],[1.42,0]],q:[[0,.35],[.15,.35],[.3,.2],[1.15,.13],[1.2,.25],[1.5,.24],[1.6,.1],[1.66,0]],k:[[0,.36],[.15,.36],[.3,.21],[1.25,.14],[1.3,.27],[1.65,.25],[1.72,.1],[1.9,.07],[1.92,0]]};
export const VIEWS={옆:[[87.07,1154.6],[237.9,881.3],[560.3,879],[715.2,1163.3]],옆반대:[[560.3,879],[715.2,1163.3],[87.07,1154.6],[237.9,881.3]],정면손:[[117,436.3],[686.3,501.4],[682.7,1087],[45.6,1094.4]],정면:[[181.6,615.5],[576.3,619.6],[687.1,1110.5],[74.7,1107.1]]};
let seed=7;const rnd=()=>((seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff);
const GR=new Float32Array(65536).map(()=>rnd());
export function render(fen,corners,{w=360,h=640,k=.5,gain=1,noise=5,dx=0,dy=0,jit=null,dark=[92,62,48],light=[196,170,128],wp=[222,178,112],bp=[74,36,30],hand=null,lift=null}={}){
 const c=corners.map(([x,y])=>({x:x*k+dx,y:y*k+dy})),S=pose(c,w,h),buf=new Float32Array(w*h*3);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*3,v=y<c[1].y-30?150:205;buf[i]=v;buf[i+1]=v-3;buf[i+2]=v-8}
 const SS=.5;const put=(x,y,col,a=1)=>{x|=0;y|=0;if(x<0||y<0||x>=w||y>=h)return;const i=(y*w+x)*3;for(let q=0;q<3;q++)buf[i+q]=buf[i+q]*(1-a)+col[q]*a};
 // 판: 테두리 포함
 const st=.02;for(let Y=-.8;Y<8.8;Y+=st)for(let X=-.8;X<8.8;X+=st){const p=S.P(X,Y,0),inb=X>=0&&Y>=0&&X<8&&Y<8,d=((X|0)+(Y|0))%2;let col=inb?(d?dark:light):[88,52,38];const g=(GR[((X*3|0)*97+(Y*40|0))&65535]-.5)*16;put(p.x,p.y,col.map(v=>v+g))}
 const ps=[];fen.split(' ')[0].split('/').forEach((row,r)=>{let f=0;for(const ch of row){if(+ch){f+=+ch;continue}const key='abcdefgh'[f]+(8-r);if(lift!==key)ps.push({t:ch.toLowerCase(),w:ch<'a',X:f+.5+(jit?jit[r*8+f][0]:0),Y:r+.5+(jit?jit[r*8+f][1]:0)});f++}});
 for(const p of ps)for(let a=0;a<6.28;a+=.06)for(let r=0;r<.5;r+=.03){const q=S.P(p.X+.22+r*Math.cos(a),p.Y-.12+r*Math.sin(a),0);put(q.x,q.y,[40,28,22],.05*(1-r*1.6))}
 ps.sort((a,b)=>Math.hypot(b.X-S.cam[0],b.Y-S.cam[1])-Math.hypot(a.X-S.cam[0],a.Y-S.cam[1]));
 for(const p of ps){const pr=PROF[p.t],base=p.w?wp:bp;for(let j=1;j<pr.length;j++){const[z0,r0]=pr[j-1],[z1,r1]=pr[j];for(let z=z0;z<=z1;z+=.025){const r=r0+(r1-r0)*(z-z0)/(z1-z0||1);for(let a=0;a<6.28;a+=.09){const nx=Math.cos(a),ny=Math.sin(a);if(nx*(S.cam[0]-p.X)+ny*(S.cam[1]-p.Y)<-.1*Math.hypot(S.cam[0]-p.X,S.cam[1]-p.Y))continue;const sh=.72+.35*Math.max(0,-nx*.6-ny*.5)+(z>z1-.03?.12:0);for(let u=0;u<1;u+=.34){const q=S.P(p.X+r*nx,p.Y+r*ny,z+u*.025);put(q.x,q.y,base.map(v=>v*sh))}}for(let rr=0;rr<r;rr+=.05)if(z+.03>z1)for(let a=0;a<6.28;a+=.25){const q=S.P(p.X+rr*Math.cos(a),p.Y+rr*Math.sin(a),z1);put(q.x,q.y,base)}}}}
 if(hand){const q=S.P(hand[0],hand[1],1);for(let y=-60;y<60;y++)for(let x=-25;x<200;x++)if(Math.hypot(Math.min(0,x),y*.6)<25)put(q.x+x,q.y+y,[200,150,120])}
 const out=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;for(let q=0;q<3;q++){const B=(a,b)=>buf[(Math.max(0,Math.min(h-1,y+b))*w+Math.max(0,Math.min(w-1,x+a)))*3+q];out[i*4+q]=((B(0,0)*4+B(1,0)+B(-1,0)+B(0,1)+B(0,-1))/8)*gain+(Math.random()+Math.random()-1)*noise*1.5}out[i*4+3]=255}
 return{data:out,width:w,height:h,corners:c,S}}
