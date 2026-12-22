/* DINSII Mindfulness | Plain JavaScript, no dependencies
   Copy dinsii-player.js and assets/ together. Add to your HTML:
   <script src="./dinsii-player.js" defer></script>
   <dinsii-player sound="birds"></dinsii-player>
   The listener chooses first. Optional sound highlights a suggestion. Set height with CSS.
   Sound IDs: birds, chainise, drums, fluet, frequency, nature,
   om, sankam, space, thamburan, water.
   Optional assets attribute: assets="/media/mindfulness/"
   API: player.play(), player.pause(), player.chooseSound('water')
   Event: soundchange with detail.slug and detail.title.
*/
(()=>{
'use strict';
if(customElements.get('dinsii-player'))return;
const defaultAssets=new URL('assets/',document.currentScript.src);
class DinsiiPlayer extends HTMLElement {
 constructor(){super();this.attachShadow({mode:'open'})}
 connectedCallback(){
   if(this.cleanup)return;
   const assets=this.hasAttribute('assets')?new URL(this.getAttribute('assets'),document.baseURI):defaultAssets;
   this.shadowRoot.innerHTML=`<style>${styles}</style>
    <div class="scene" tabindex="0"><canvas aria-hidden="true"></canvas><div id="app"></div></div>`;
   this.cleanup=mount(this,this.shadowRoot.querySelector('.scene'),assets);
 }
 disconnectedCallback(){
   this.cleanup?.();this.cleanup=null;
   this.shadowRoot.replaceChildren();
 }
}

// Styles are scoped to this player.
const styles=`
.scene.choosing{overflow-y:auto;background:#10172e}
.choosing :is(main,#sounds,#focus,.lights){display:none}
.choosing>canvas{opacity:.31}
.choosing header{padding-block:14px}
.welcome{margin:auto;width:min(92%,950px);padding:0 0 36px;text-align:center}
.welcome h1{font-size:clamp(32px,5cqw,54px);margin:0 0 8px}
.welcome p{margin:0 0 22px}
.choices{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.choices button{display:grid;grid-template-columns:100%;gap:0;border-radius:18px;overflow:hidden;padding:0;border:1px solid #ffffff36;background:#101b34ed;font-size:15px}
.choices canvas,.choices .surprise{display:grid;place-items:center;width:100%;height:clamp(74px,14cqh,140px)}
.choices span{padding:12px 0}
.choices .surprise{background:linear-gradient(120deg,#206f89,#6751ab)}
.surprise svg{width:38px;height:38px}
.choices button:hover,.choices button:focus-visible{transform:translateY(-3px);border-color:white;background:#294463}
@container(max-width:740px){.choices{grid-template-columns:repeat(3,1fr);gap:9px}}
@container(max-width:520px){.choices{grid-template-columns:repeat(2,1fr)}.choices button{font-size:13px}.choices canvas,.choices .surprise{height:82px}.welcome p{font-size:14px}}

:host{display:block;height:100svh;min-height:360px;container-type:size}.scene{position:relative;isolation:isolate;height:100%;overflow:hidden}
*{box-sizing:border-box}
.scene{margin:0;background:#101b31;color:white;font:16px "Segoe UI",sans-serif}
.scene>canvas{position:absolute;inset:0;width:100%;height:100%;z-index:-2}
.scene:before{content:'';position:absolute;inset:0;background:linear-gradient(#09142740,#0b122425 30%,transparent 48%);z-index:-1}
#app{position:relative;min-height:100cqh}
header,nav,.brand,button,a,.controls,.volume,.bar,#wave,.tag{display:flex;align-items:center;justify-content:center}
header,.bar{justify-content:space-between}
header{padding:clamp(16px,4cqh,44px) 5%}
button,a{background:none;border:none;color:inherit;font:inherit;cursor:pointer;text-decoration:none;gap:9px;border-radius:40px;min-height:44px;transition:background .2s,transform .2s}
button:hover,nav a:hover{background:#ffffff26}
button:active{transform:scale(.95)}
svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.brand{font-weight:700;letter-spacing:3px;font-size:20px}
.brand svg{width:36px;height:36px;stroke-width:1.3}
nav{gap:12px}
nav button,nav a{padding:0 19px;border:1px solid #ffffff42;background:#ffffff10;font-size:15px;font-weight:500}
nav svg{width:18px}
section,footer{position:absolute;left:0;width:100%;text-align:center}
section{top:18%;text-shadow:0 2px 22px #1017294a}
.tag{font-size:12px;text-transform:uppercase;font-weight:600;letter-spacing:5px;gap:17px}
.tag:before,.tag:after{content:'';width:42px;height:1px;background:#ffffff87}
h1,h2{font:normal clamp(40px,min(8cqw,10cqh),112px)/1.08 Georgia,serif;letter-spacing:-.045em;margin:1.6cqh 0 2.4cqh}
#wave{gap:3px;height:26px}
i{background:white;width:2px;border-radius:3px;opacity:.85}
.playing i{animation:pulse .8s infinite alternate ease-in-out}
@keyframes pulse{to{transform:scaleY(.2)}}
footer{bottom:max(5%,env(safe-area-inset-bottom));display:grid;justify-items:center;gap:12px}
.controls{padding:12px 22px;gap:clamp(5px,2cqw,30px);background:#0d182e66;backdrop-filter:blur(24px);border:1px solid #ffffff42;border-radius:80px;box-shadow:0 12px 40px #04081833,inset 0 1px #ffffff15}
.controls button,.volume button,#close{width:46px}
#play{background:ivory;color:#162238;width:74px;height:74px;box-shadow:0 0 0 6px #ffffff18}
#play:hover{transform:scale(1.05)}
#play svg{width:32px;height:32px}
#prev svg{transform:rotate(180deg)}
#next svg,#prev svg{width:28px;height:28px}
.volume{gap:8px;font-size:13px;font-variant-numeric:tabular-nums}
.volume span{width:44px}
input{width:160px;appearance:none;height:26px;background:linear-gradient(to right,white var(--v),#ffffff52 var(--v)) center/100% 4px no-repeat;cursor:pointer}
input::-webkit-slider-thumb{appearance:none;width:13px;height:13px;border-radius:50%;background:white}
#status:not(:empty){padding:7px 15px;background:#09142699;font-size:14px;border-radius:24px}
dialog,.guide{margin:auto;max-height:88svh;overflow:auto;border:1px solid #ffffff33;border-radius:28px;background:#132237eb;backdrop-filter:blur(24px);color:white;padding:0;width:min(92%,540px)}
dialog::backdrop{background:#04081766;backdrop-filter:blur(8px)}
.bar{padding:18px 20px 10px 26px}
h2{font-size:34px;margin:0}
article{padding:0 26px 25px}
.gallery,.times{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.gallery button,.times button{justify-content:start;border-radius:14px;font-size:14px;background:#ffffff0c;padding:8px}
.gallery button:hover,.times button:hover,[aria-pressed=true]{outline:1px solid #ffffffad}
.gallery canvas{width:62px;height:50px;border-radius:10px}
.times p{grid-column:1/-1}
.times button{justify-content:center}
.guide{padding:32px;max-height:none;margin:4cqh auto}
p{line-height:1.6;color:#dde6ef;margin:10px 0 18px}
h3{font-size:17px}
@container(max-width:600px){
header{padding:18px 4%}.brand{font-size:15px;letter-spacing:2px;gap:5px}.brand svg{width:27px}
nav{gap:6px}nav button,nav a{font-size:13px;padding:0 11px;gap:6px}
section{top:21%}.tag{font-size:10px;letter-spacing:4px}
h1{font-size:10.6cqw}
.controls{padding:10px 12px;gap:1.8cqw}#play{width:64px;height:64px}
.gallery button{flex-direction:column;font-size:13px}.gallery canvas{width:100%;height:62px}
h2{font-size:26px}article{padding:0 15px 16px}
}
@container(max-height:660px){header{padding-block:8px}section{top:15%}footer{bottom:1%;gap:3px}#play{height:54px;width:54px}.controls{padding-block:7px}h1{font-size:min(10cqw,9cqh)}}
@media(prefers-reduced-motion:reduce){.playing i{animation:none}}

.scene:before{background:linear-gradient(#08112b50,#10142c40 28%,transparent 47%)}
#focus{width:44px;padding:0}
#focus[aria-pressed]{outline:none}
.quiet :is(.brand,#sounds,#about,section,.volume,.controls button:not(#play)){visibility:hidden}
.quiet .controls{background:none;border-color:transparent;box-shadow:none;backdrop-filter:none}
.quiet #play{opacity:.65}
.quiet #play:hover,.quiet #play:focus-visible{opacity:1}
.lights{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:-1}
.lights span{position:absolute;width:3px;height:3px;background:ivory;box-shadow:0 0 9px 2px #fff8bb99;border-radius:50%;animation:float linear infinite;animation-play-state:paused}
.playing .lights span{animation-play-state:running}
@keyframes float{0%,100%{transform:translate(0,0);opacity:0}35%{opacity:.85}99%{transform:translate(30px,-25cqh);opacity:0}}
.gallery button[aria-pressed=true]{background:#ffffff26}
.bar{position:sticky;top:0;background:#132237;z-index:1}
@container(max-width:400px){nav button{padding-inline:8px}.brand{font-size:13px;letter-spacing:1px}nav{gap:4px}}
@container(max-width:350px){nav button:not(#focus) svg{display:none}.controls{padding-inline:4px;gap:2px}}
@container(max-height:500px){#app{min-height:335px}section{top:17%}h1{margin:3px 0}#wave{display:none}.controls{padding-block:3px}footer{gap:0}.volume{height:34px}}
@media(prefers-reduced-motion:reduce){.lights{display:none}}

.brand img{width:48px;height:48px;border-radius:12px}@container(max-width:600px){.brand img{width:34px;height:34px;border-radius:9px}}@container(max-width:370px){nav button:not(#focus) svg{display:none}}

/* Accessibility: 44px touch target for the volume slider. The visible 4px track is a centred
   background, so its look does not change. Without the default 2px margins the 44px input
   fits the existing 44px row exactly, so nothing around it moves. */
input{height:44px;margin-block:0}
/* In short layouts the 44px mute button overflows the 34px volume row by 5px, and .controls
   (a stacking context because of backdrop-filter) sits on top of that overflow, so taps on the
   top of Mute were lost. Let taps pass through the pill's empty background (its buttons still
   take them); painting is unchanged, so its shadow still falls over the volume row as before. */
@container(max-height:500px){input{height:34px}.controls{pointer-events:none}.controls button{pointer-events:auto}}
/* Keyboard focus ring. #focus needs the id selector to beat #focus[aria-pressed]{outline:none}. */
.scene :is(button,a,input):focus-visible,.scene #focus:focus-visible{outline:2px solid ivory;outline-offset:2px}
.scene:focus-visible{outline:2px solid ivory;outline-offset:-4px}
`;
customElements.define('dinsii-player',DinsiiPlayer);

// Landscape renderer
function paint(canvas, index, palette, thumbnail=false) {
  const c=canvas.getContext('2d'), r=thumbnail?1:Math.min(2,devicePixelRatio);
  const w=canvas.width=Math.round(canvas.clientWidth*r), h=canvas.height=Math.round(canvas.clientHeight*r);
  if(!w||!h)return;
  let seed=index+97;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const [top,sky,light,sun,far,mid,near,ink]=palette.split(' ').map(s=>'#'+s);
  const H=h*.645, x=w*.5,y=h*.51, u=Math.min(w,h*1.6), radius=Math.max(u*.058,Math.min(w*.12,h*.082));
  function gradient(a,b,...colors){
    const g=c.createLinearGradient(0,a,0,b);
    colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g;
  }
  function disk(X,Y,R,color){
    c.fillStyle=color;c.beginPath();c.arc(X,Y,R,0,7);c.fill();
  }
  c.fillStyle=gradient(0,H,top,sky,light);c.fillRect(0,0,w,h);
  for(let i=0;i<420;i++){
    c.globalAlpha=rand()*.75;disk(rand()*w,rand()*H,rand()*u*.001,'white');
  }
  c.globalAlpha=1;
  const glow=c.createRadialGradient(x,y,radius,x,y,u*.36);
  glow.addColorStop(0,sun+'aa');glow.addColorStop(1,light+'00');
  disk(x,y,u*.36,glow);
  for(let i=0;i<55;i++){
    let X=rand()*w,Y=(.32+rand()*.24)*h;
    c.fillStyle=sun+'19';c.beginPath();c.ellipse(X,Y,rand()*u*.14,rand()*u*.003,-.035,0,7);c.fill();
  }
  disk(x,y,radius,gradient(y-radius,y+radius,'#fffde7',sun));
  
  if(index===4||index===6){
    for(let j=1;j<=6;j++){
      c.strokeStyle=sun+'6f';c.lineWidth=Math.max(1,u*.001);
      c.beginPath();c.arc(x,y,radius*(1.18+j*.21),0,7);c.stroke()
    }
    if(index===6)for(let i=0;i<16;i++){
      c.save();c.translate(x,y);c.rotate(i*Math.PI/8);c.scale(radius,radius);c.lineWidth=.012;
      c.beginPath();c.moveTo(0,-1);c.bezierCurveTo(-.44,-1.4,-.2,-1.85,0,-2.12);
      c.bezierCurveTo(.2,-1.85,.44,-1.4,0,-1);c.stroke();c.restore()
    }
  }
  if(index===8)for(let i=0;i<5;i++){
    let X=rand()*w,Y=rand()*h*.37;
    c.strokeStyle='#ffeaff99';c.lineWidth=u*.0008;c.beginPath();c.moveTo(X,Y);c.lineTo(X+u*.051,Y-u*.028);c.stroke()
  }
  if(index===8){
    for(let j=0;j<12;j++){
      c.strokeStyle=sun+'88';c.lineWidth=u*.001;c.beginPath();
      c.ellipse(x,y,radius*(1.6+j*.045),radius*(.32+j*.012),-.31,0,7);c.stroke();
    }
  }
  function pine(X,Y,S){
    c.beginPath();c.moveTo(X,Y-S);
    for(let side of [-1,1]){
      c.moveTo(X,Y-S);
      for(let j=1;j<=16;j++){
        let q=j/17;
        c.lineTo(X+side*S*(.018+q*(.08+rand()*.12)),Y-S+S*q);
        c.lineTo(X+side*S*q*.056,Y-S+S*(q-.033));
      }
      c.lineTo(X,Y);c.closePath()
    }
    c.fill();c.fillRect(X-S*.012,Y-S*.84,S*.024,S*.86)
  }
  function ridge(layer,color){
    let a=rand()*8,b=rand()*8;
    const points=[];
    for(let i=0;i<=600;i++){
      const t=i/600, edge=Math.abs(t*2-1);
      let height=([2,7,8].includes(index)?.09:.19+.032*layer)*edge+(.056*Math.sin(t*14+a)+.026*Math.sin(t*31+b)+.008*Math.sin(t*90+a)+.003*Math.sin(t*210+b)+rand()*.004)*(.45+edge);
      if(index===2)height=Math.round(height*12)/12+.004*rand();
      if(index===7)height*=.5;
      points.push([t*w,H+h*(layer*.045-.089-height)]);
    }
    c.fillStyle=color;c.beginPath();c.moveTo(0,H);
    for(let [X,Y] of points)c.lineTo(X,Math.min(Y,H));
    c.lineTo(w,H);c.fill();
    if(layer>=2&&![2,7,8,4].includes(index))for(let [X,Y] of points)if(Y<H)pine(X,Y+2,(.004+rand()**2*.009*layer)*u);
  }
  [far+'88',far,mid,near,ink].forEach((v,i)=>ridge(i,v));
  if(index===1){
    c.fillStyle=ink;
    c.save();c.translate(w*.23,H-h*.068);c.scale(u/1000,u/1000);
    c.fillRect(-2,-169,4,169);
    for(let i=0;i<4;i++){
      let s=20+6*i,Y=-130+i*24;
      c.fillRect(-s*.57,Y,s*1.14,i===3?60:24);
      c.beginPath();c.moveTo(-s,Y-5);c.quadraticCurveTo(-s,Y+5,0,Y-18);c.quadraticCurveTo(s,Y+5,s,Y-5);c.quadraticCurveTo(0,Y+10,-s,Y-5);c.fill();
    }c.restore()
  }
  if([7,10].includes(index)){
    c.save();c.translate(w*.68,H);c.scale(u/1000,u/1000);
    c.fillStyle=ink;c.beginPath();c.moveTo(-29,-7);c.lineTo(26,-7);c.lineTo(18,0);c.lineTo(-20,0);c.fill();
    c.fillStyle=sun;c.beginPath();c.moveTo(0,-66);c.lineTo(0,-10);c.lineTo(-23,-10);c.quadraticCurveTo(-20,-36,0,-66);c.fill();
    c.fillStyle=near;c.beginPath();c.moveTo(2,-58);c.lineTo(21,-10);c.lineTo(2,-10);c.fill();c.restore()
  }
  if([1,9].includes(index))for(let i=0;i<21;i++){
    const X=rand()*w,Y=h*(.31+rand()*.24),S=u*(.0018+rand()*.005);
    c.save();c.translate(X,Y);c.scale(S,S);c.shadowColor=sun;c.shadowBlur=S*2;
    c.fillStyle=gradient(-1,1,'#ff9161','#fff6a5');c.beginPath();
    // roundRect is missing in older Firefox (<112); draw the same rounded rectangle with arcTo there.
    if(c.roundRect)c.roundRect(-.7,-1,1.4,2,.4);
    else{c.moveTo(-.3,-1);c.arcTo(.7,-1,.7,1,.4);c.arcTo(.7,1,-.7,1,.4);c.arcTo(-.7,1,-.7,-1,.4);c.arcTo(-.7,-1,.7,-1,.4);c.closePath()}
    c.fill();c.restore()
  }
  if([0,3,5,7,10].includes(index))for(let i=0;i<9;i++){
    const X=x+u*(.095+rand()*.23),Y=y+u*(.038-(X-x)/u*.35+rand()*.055),s=u*(.002+rand()*.008);
    c.strokeStyle=ink+'cf';c.lineWidth=s*.14;c.beginPath();c.moveTo(X-s,Y-s*.5);c.quadraticCurveTo(X-s*.3,Y-s*.5,X,Y);c.quadraticCurveTo(X+s*.23,Y-s*.65,X+s,Y-s*.8);c.stroke()
  }
  // The reflection only reads rows above the horizon, which this loop never draws on.
  // Copy them once: drawing a canvas onto itself forces a full snapshot on every row.
  const above=document.createElement('canvas');
  above.width=w;above.height=Math.min(h,Math.ceil(H)+1);
  above.getContext('2d').drawImage(canvas,0,0);
  for(let i=0;i<h-H;i++){
    const shift=(rand()-.5)*(.003+i/h*.12)*w;
    c.drawImage(above,0,Math.floor(H-i*.96-1),w,1,shift-i*.15,Math.floor(H)+i,w+i*.3,1);
    c.fillStyle=rand()>.5?sky+'33':light+'22';c.fillRect(0,Math.floor(H)+i,w,1);
    if(rand()<.65){c.fillStyle=sun+'aa';c.fillRect(x+(rand()-.5)*radius*2,H+i,rand()*radius*.7,1.2*r)}
  }
  above.width=0;
  c.fillStyle=gradient(H,h,ink+'33',ink+'cc',ink);c.fillRect(0,H,w,h-H);
  c.fillStyle=ink;
  for(let side of [0,1]){
    c.save();c.translate(w*side,0);if(side)c.scale(-1,1);
    c.beginPath();c.moveTo(0,h*.61);c.quadraticCurveTo(w*.13,h*.78,w*.4,h);c.lineTo(0,h);c.fill();
    if(index===3){
      for(let j=0;j<6;j++){
        c.save();c.translate(rand()*w*.13,h);c.rotate((rand()-.5)*.33);
        c.fillRect(0,-h,h*.013,h);
        for(let k=1;k<9;k++){
          const Y=-k*h*.117;
          c.fillRect(-2,Y,h*.013+4,4);
          for(let i=0;i<6;i++){
            c.save();c.translate(0,Y);c.rotate(rand()*3);
            const L=h*(.04+rand()*.1);
            c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(L*.5,-L*.2,L,0);c.quadraticCurveTo(L*.4,L*.08,0,0);c.fill();c.restore()
          }
        }c.restore()
      }
    }else if([2,4,7,8].includes(index)){
      for(let j=0;j<55;j++){
        let t=rand()*.36;
        disk(t*w,h*(.7+t*.9),h*(.01+rand()*.09)*(1-t*2),ink)
      }
    }else for(let i=0;i<40;i++){
      let t=rand()*.245;
      pine(t*w,h*(.67+t*1.12),h*(.12+rand()*.39)*(1-t*3.95))
    }c.restore();
  }
  if(index===5||index===0||index===9){
    for(let j=0;j<150;j++){
      const X=rand()*w,Y=h*(.47+rand()*.5);
      if(Math.abs(X-x)<w*.22)continue;
      const R=rand()**3*u*.0026;
      c.globalAlpha=.3+rand()*.7;disk(X,Y,R*3,sun+'21');disk(X,Y,R,sun);
    }c.globalAlpha=1
  }
  if(!thumbnail){
    const pixels=c.getImageData(0,0,w,h),d=pixels.data;
    for(let i=0;i<d.length;i+=4){let n=(rand()-.5)*10;d[i]+=n;d[i+1]+=n;d[i+2]+=n}
    c.putImageData(pixels,0,0)
  }
}

// Sound library and playback controls
function mount(host,scene,assets){
const tracks=[
 ['birds','Morning Birds','birds','19375b c48183 ffd395 fff2af b36e75 744f65 3f3857 131d34'],
 ['chainise','Chinese Melody','chaina','481833 c15863 fbb984 ffd793 c05e56 843443 51243c 230f26'],
 ['drums','Earth Drums','drums','442021 b45132 ffaf52 ffe58d cd6636 92372c 622825 270f18'],
 ['fluet','Bamboo Flute','fluet','083c43 3c8b82 ffe5a4 fff7ce 80aa83 377566 164c46 062729'],
 ['frequency','Pure Frequency','frequency','170f56 6551b0 f2a4ec ffd8f6 925cbb 553f94 282564 100933'],
 ['nature','Forest Sounds','nature','103437 638966 ffdb85 fff8b6 91a363 497147 214737 081f1b'],
 ['om','Om Chant','om','34194c 985589 ffaf83 ffe8bd c46b86 883d70 50225c 210f32'],
 ['sankam','Sacred Conch','sankam','12305d 477999 ffc598 fff1c3 8c8c9a 48577a 213859 0a1b32'],
 ['space','Deep Space','space','050724 252266 9b6cd9 e3d9ff 6346a6 342777 1a1753 060720'],
 ['thamburan','Tanpura','thambura','302249 905268 ffc458 fff6ba b36b5c 7a394d 49213d 1d112a'],
 ['water','Flowing River','river','052b55 2286a0 98e4db eafffa 429eae 13608a 123975 061a39']
];
const paths={
 focus:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',exit:'M8 4v5H3m18 0h-5V4M3 15h5v5m8 0v-5h5',
 lotus:'M12 21C5 21 2 16 1 8Q9 8 12 21Q15 8 23 8C22 16 19 21 12 21ZM8 11Q8 6 12 2Q16 6 16 11',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.4',
 play:'M6 4Q6 2 8 3L21 11Q22 12 21 13L8 21Q6 22 6 20Z',
 pause:'M5 4h5v16H5zM14 4h5v16h-5z',
 next:'M4 5L15 12 4 19ZM17 5h2v14h-2z',
 shuffle:'M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2q2 0 4-3m5-6q2-3 4-3h3m-3-3 3 3-3 3',
 timer:'M21 14a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 14V9M10 1h4m5 6 2-2',
 volume:'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6M19 6q6 6 0 12',
 mute:'M3 9h4l5-4v14l-5-4H3ZM16 10l5 5m0-5-5 5',
 close:'M6 6l12 12M18 6 6 18',back:'M20 12H4m8-8-8 8 8 8'
};
const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[k]}" ${['play','pause','next'].includes(k)?'fill="currentColor" stroke-width=".8"':''}/></svg>`;
const btn=(id,k,label)=>`<button id="${id}" aria-label="${label}" title="${label}">${icon(k)}</button>`;
const $=s=>scene.querySelector(s);
const page=host.getAttribute('sound')||'random';
const index=tracks.findIndex(t=>t[0]===page);
let current=-1;
$('#app').innerHTML=`<header><button class="brand" aria-label="Choose a sound"><img alt="">DINSII</button>
<nav><button id="sounds">${icon('grid')}Sounds</button><button id="about">${icon('info')}About</button>${btn('focus','focus','Focus mode')}</nav></header>
<main>
<section aria-live="polite"><div class="tag">Mindfulness</div><h1></h1><div id="wave" aria-hidden="true">${Array.from({length:37},(_,i)=>'<i style="height:'+(3+Math.abs(Math.sin(i*4)*Math.sin(i/36*Math.PI))*22)+'px;animation-delay:-'+i*.13+'s"></i>').join('')}</div></section>
<footer><div id="status" role="status"></div><div class="controls">
${btn('shuffle','shuffle','Play a random sound')}${btn('prev','next','Previous sound')}${btn('play','play','Play')}${btn('next','next','Next sound')}${btn('timer','timer','Session timer')}
</div><div class="volume">${btn('mute','volume','Mute')}<input type="range" min="0" max="100" value="55" aria-label="Volume"><span>55%</span></div>
</footer></main><dialog aria-labelledby="heading"><div class="bar"><h2 id="heading"></h2>${btn('close','close','Close')}</div><article></article></dialog>`;
const guide=`<p>DINSII Mindfulness is a place to take a quiet break between lessons.</p>
<h3>01 &nbsp; Choose a sound</h3><p>Pick a landscape from Sounds or use shuffle for a surprise.</p>
<h3>02 &nbsp; Settle in</h3><p>Press play and adjust the volume. Set a timer if you’d like the sound to stop on its own.</p>
<h3>03 &nbsp; Listen closely</h3><p>Notice one small detail in the sound. If your mind wanders, gently bring your attention back to it.</p>`;
function draw(){
 const i=current<0?8:current;
 paint($('canvas'),i,tracks[i][3]);
 if(current<0)scene.querySelectorAll('.welcome canvas').forEach((c,n)=>paint(c,n,tracks[n][3],true))
}
$('.brand img').src=new URL('dinsii.jpeg',assets).href;
$('.brand').onclick=()=>current<0?$('.choices button').focus():$('#sounds').click();
// Repaint only when the backing size really changes; the observer's first callback would
// otherwise repeat the full paint that mount already did.
const observer=new ResizeObserver(()=>{
 const c=$('canvas'),r=Math.min(2,devicePixelRatio);
 if(c.width!==Math.round(c.clientWidth*r)||c.height!==Math.round(c.clientHeight*r))draw()
});
observer.observe(scene);
 const audio=new Audio(), dialog=$('dialog'), article=$('article'), range=$('input');
 audio.loop=true;audio.preload='none';
 let remaining=0,start=0,previous=55;
 const label=(el,name)=>{el.title=name;el.setAttribute('aria-label',name)};
 function playing(on){
   scene.classList.toggle('playing',on);
   $('#play').innerHTML=icon(on?'pause':'play');label($('#play'),on?'Pause':'Play')
 }
 function tick(){
   if(start){const now=performance.now();remaining=Math.max(0,remaining-now+start);start=now}
   if(remaining){
    const s=Math.ceil(remaining/1000);
    $('#status').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' remaining'
   }else if(start){start=0;audio.pause();$('#status').textContent='Session complete'}
 }
 const timerId=setInterval(tick,250);
 audio.onplaying=()=>{playing(true);if(remaining)start=performance.now()};
 audio.onpause=audio.onwaiting=()=>{tick();start=0;playing(false)};
 let alive=true;
 // A failed source leaves the element unpaused with no audio. Stop it the same way a failed
 // play() already did (timer cleared, Play shown) and say which sound did not load.
 function failed(){
   remaining=start=0;
   if(audio.paused)playing(false);else audio.pause();
   $('#status').textContent=(audio.error.code===2?'Connection lost while loading ':'Could not load ')+tracks[current][1]+'. Press play to try again.'
 }
 audio.onerror=()=>{
   // Code 1 means the fetch was aborted on purpose (a new sound was chosen); that is not a failure.
   if(alive&&audio.error&&audio.error.code!==1&&audio.getAttribute('src'))failed()
 };
 function play(){
   if(!remaining)$('#status').textContent='';
   if(audio.error)audio.load(); // retry: the element will not fetch a failed source again without load()
   audio.play().catch(e=>{
     if(!alive||e.name==='AbortError')return; // interrupted by pause or a new sound
     if(audio.error&&audio.error.code!==1)return failed();
     remaining=start=0;playing(false);
     $('#status').textContent=e.name==='NotAllowedError'?'Press play to start listening.':'Unable to play. Try another sound.'
   })
 }
 function select(n,run=true){
   if(current<0){
     scene.classList.remove('choosing');
     $('.welcome').remove();
     scene.scrollTop=0;
     $('#play').focus({preventScroll:true});
   }
   audio.pause();tick();start=0;current=(n+tracks.length)%tracks.length;
   const [slug,title,file]=tracks[current];audio.src=new URL(file+'.mp3',assets).href;
   $('h1').textContent=title;host.dispatchEvent(new CustomEvent('soundchange',{detail:{slug,title}}));
   if(!remaining)$('#status').textContent='';
   if(run)play();draw()
 }

 const focusButton=$('#focus');
 function focusMode(on){
   scene.classList.toggle('quiet',on);
   focusButton.innerHTML=icon(on?'exit':'focus');
   label(focusButton,on?'Exit focus mode':'Focus mode');
   focusButton.setAttribute('aria-pressed',String(on))
 }
 focusButton.onclick=()=>focusMode(!scene.classList.contains('quiet'));
 scene.addEventListener('keydown',e=>{
   if(dialog.open||current<0)return;
   if(e.key==='Escape')focusMode(false);
   if(e.code==='Space'&&e.target===scene){e.preventDefault();$('#play').click()}
 });
 const lights=document.createElement('div');
 lights.className='lights';lights.setAttribute('aria-hidden','true');
 for(let i=0;i<32;i++){
   const dot=document.createElement('span');
   dot.style.cssText='left:'+Math.random()*99+'%;top:'+(40+Math.random()*60)+'%;animation-delay:-'+Math.random()*12+'s;animation-duration:'+(7+Math.random()*7)+'s';
   lights.append(dot)
 }
 scene.append(lights);
 // While loading, the element is not paused but the button shows Play; a tap then must play, not pause.
 $('#play').onclick=()=>audio.paused||!scene.classList.contains('playing')?play():audio.pause();
 $('#prev').onclick=()=>select(current-1);$('#next').onclick=()=>select(current+1);
 $('#shuffle').onclick=()=>select(current+1+Math.floor(Math.random()*(tracks.length-1)));
 function volume(){
   audio.volume=range.value/100;audio.muted=+range.value===0;
   if(!audio.muted)previous=range.value;
   $('#mute').innerHTML=icon(audio.muted?'mute':'volume');label($('#mute'),audio.muted?'Unmute':'Mute');
   range.style.setProperty('--v',range.value+'%');$('.volume span').textContent=range.value+'%'
 }
 range.oninput=volume;$('#mute').onclick=()=>{range.value=audio.muted?previous:0;volume()};volume();
 function show(title,content,mode){
   $('h2').textContent=title;article.className=mode;article.innerHTML=content;dialog.showModal();dialog.scrollTop=0
 }
 $('#close').onclick=()=>dialog.close();dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
 $('#about').onclick=()=>show('About Mindfulness',guide,'guideText');
 $('#sounds').onclick=()=>{
   show('Choose a sound',tracks.map((t,i)=>`<button aria-pressed="${current===i}"><canvas></canvas>${t[1]}</button>`).join(''),'gallery');
   requestAnimationFrame(()=>article.querySelectorAll('button').forEach((b,i)=>{if(!b.firstChild.getContext)return;paint(b.firstChild,i,tracks[i][3],true);b.onclick=()=>{dialog.close();select(i)}}))
 };
 $('#timer').onclick=()=>{
   show('Session timer','<p>Count down while the sound plays.</p>'+[1,3,5,10,15,30,0].map(m=>'<button value="'+m+'">'+(m?m+' min':'No timer')+'</button>').join(''),'times');
   article.querySelectorAll('button').forEach(b=>b.onclick=()=>{
     dialog.close();remaining=b.value*60000;start=remaining&&!audio.paused?performance.now():0;$('#status').textContent='';tick()
   })
 };
 scene.classList.add('choosing');
 const welcome=document.createElement('div');
 welcome.className='welcome';
 welcome.innerHTML=`<h1>Choose a sound</h1><p>Tap a scene to start listening.</p>
 <div class="choices">${tracks.map((t,i)=>`<button type="button"><canvas aria-hidden="true"></canvas><span>${t[1]}${i===index?' ★':''}</span></button>`).join('')}
 <button type="button"><div class="surprise">${icon('shuffle')}</div><span>Surprise me</span></button></div>`;
 $('#app').append(welcome);
 welcome.querySelectorAll('button').forEach((b,i)=>{
   b.onclick=()=>select(i===tracks.length?Math.floor(Math.random()*tracks.length):i)
 });
 draw();

 host.play=()=>{
   if(current<0)return Promise.reject(new Error('Choose a sound first'));
   if(audio.error)audio.load();
   return audio.play()
 };
 host.pause=()=>audio.pause();
 host.chooseSound=slug=>{
   const i=tracks.findIndex(t=>t[0]===slug);
   if(i<0)throw new Error('Unknown sound '+slug);
   select(i,!audio.paused);
 };
 return ()=>{
   alive=false;
   clearInterval(timerId);
   observer.disconnect();
   audio.onplaying=audio.onpause=audio.onwaiting=audio.onerror=null;
   audio.pause();
   audio.removeAttribute('src');
   audio.load();
   dialog.close();
   delete host.play; delete host.pause; delete host.chooseSound;
 };
}
})();
