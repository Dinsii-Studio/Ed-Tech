/**
 * Calm Sound Garden engine: every sound is synthesised live with Web Audio (no audio files).
 * Generated verbatim from prototype_v38.html (the source of truth for the
 * Cognitive Games experience). Edit the data here; keep names and wording in
 * step with the prototype.
 */
const CGA={ctx:null,master:null,on:{},vol:.6,tm:0,tmEnd:0,tmv:0,prev:{},wb:null};
const cgR=(a,b)=>a+Math.random()*(b-a);
function cgCtx(){if(!CGA.ctx){const A=globalThis.AudioContext||globalThis.webkitAudioContext;if(!A)return null;CGA.ctx=new A();CGA.master=CGA.ctx.createGain();CGA.master.gain.value=CGA.vol;CGA.master.connect(CGA.ctx.destination)}if(CGA.ctx.state==='suspended')CGA.ctx.resume();return CGA.ctx}
function cgNoise(c,type){const n=c.sampleRate*4,b=c.createBuffer(1,n,c.sampleRate),d=b.getChannelData(0);let l=0,b0=0,b1=0,b2=0;for(let i=0;i<n;i++){const w=Math.random()*2-1;if(type==='brown'){l=(l+.02*w)/1.02;d[i]=l*3.5}else if(type==='pink'){b0=.99765*b0+w*.099046;b1=.963*b1+w*.2965164;b2=.57*b2+w*1.0526913;d[i]=(b0+b1+b2+w*.1848)*.12}else d[i]=w*.5}
 const s=c.createBufferSource();s.buffer=b;s.loop=true;return s}
const cgWB=c=>CGA.wb&&CGA.wb.sampleRate===c.sampleRate?CGA.wb:(CGA.wb=(()=>{const b=c.createBuffer(1,c.sampleRate,c.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;return b})());
const cgF=(c,type,f,q)=>{const x=c.createBiquadFilter();x.type=type;x.frequency.value=f;if(q)x.Q.value=q;return x};
function cgBlip(c,o,f,dur,vol,type){const s=c.createBufferSource();s.buffer=cgWB(c);const x=cgF(c,type||'bandpass',f,5),g=c.createGain(),t=c.currentTime;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol,t+.003);g.gain.exponentialRampToValueAtTime(.0005,t+dur);s.connect(x);x.connect(g);g.connect(o);s.start(t,Math.random()*.8,dur+.05)}
function cgLfo(c,rate,depth,target){const l=c.createOscillator(),g=c.createGain();l.frequency.value=rate;g.gain.value=depth;l.connect(g);g.connect(target);l.start();return l}
const CGSF={
 rain(c,o){const n=cgNoise(c,'pink'),g=c.createGain();g.gain.value=.5;n.connect(cgF(c,'highpass',900)).connect(g).connect(o);n.start();const b=cgNoise(c,'brown'),g2=c.createGain();g2.gain.value=.22;b.connect(cgF(c,'lowpass',300)).connect(g2).connect(o);b.start();const t=setInterval(()=>cgBlip(c,o,cgR(2500,6500),cgR(.01,.03),cgR(.05,.16)),85);return{stop(){clearInterval(t);n.stop();b.stop()}}},
 ocean(c,o){const n=cgNoise(c,'brown'),lp=cgF(c,'lowpass',700),g=c.createGain();g.gain.value=.4;n.connect(lp).connect(g).connect(o);n.start();const l1=cgLfo(c,.11,.32,g.gain),l2=cgLfo(c,.09,420,lp.frequency);const p=cgNoise(c,'pink'),h=cgF(c,'bandpass',1800,.6),g2=c.createGain();g2.gain.value=.05;p.connect(h).connect(g2).connect(o);p.start();const l3=cgLfo(c,.11,.045,g2.gain);return{stop(){n.stop();p.stop();l1.stop();l2.stop();l3.stop()}}},
 forest(c,o){const n=cgNoise(c,'pink'),g=c.createGain();g.gain.value=.07;n.connect(cgF(c,'bandpass',520,.5)).connect(g).connect(o);n.start();let t=0,live=1;const bird=()=>{if(!live)return;const s=c.currentTime,f=cgR(2200,4300),k=2+Math.floor(Math.random()*3);for(let i=0;i<k;i++){const st=s+i*.14,os=c.createOscillator(),gg=c.createGain();os.type='sine';os.frequency.setValueAtTime(f*(1+i*.04),st);os.frequency.exponentialRampToValueAtTime(f*(1.25+i*.05),st+.09);gg.gain.setValueAtTime(0,st);gg.gain.linearRampToValueAtTime(.1,st+.02);gg.gain.exponentialRampToValueAtTime(.001,st+.11);os.connect(gg);gg.connect(o);os.start(st);os.stop(st+.13)}t=setTimeout(bird,cgR(900,3600))};bird();return{stop(){live=0;clearTimeout(t);n.stop()}}},
 fire(c,o){const n=cgNoise(c,'brown'),g=c.createGain();g.gain.value=.5;n.connect(cgF(c,'lowpass',520)).connect(g).connect(o);n.start();let t=0,live=1;const crack=()=>{if(!live)return;const big=Math.random()<.18;cgBlip(c,o,cgR(1500,4800),big?.03:cgR(.008,.02),big?cgR(.3,.5):cgR(.06,.22),'highpass');t=setTimeout(crack,cgR(40,320))};crack();return{stop(){live=0;clearTimeout(t);n.stop()}}},
 wind(c,o){const n=cgNoise(c,'pink'),bp=cgF(c,'bandpass',600,1.3),g=c.createGain();g.gain.value=.4;n.connect(bp).connect(g).connect(o);n.start();const a=cgLfo(c,.07,260,bp.frequency),b=cgLfo(c,.13,.22,g.gain);return{stop(){n.stop();a.stop();b.stop()}}},
 bowl(c,o){let t=0,live=1;const hit=()=>{if(!live)return;const s=c.currentTime,f=[196,220,247][Math.floor(Math.random()*3)];[[1,.5,9],[1.004,.4,9],[2.76,.2,6],[5.4,.09,4]].forEach(p=>{const os=c.createOscillator(),gg=c.createGain();os.type='sine';os.frequency.value=f*p[0];gg.gain.setValueAtTime(0,s);gg.gain.linearRampToValueAtTime(p[1],s+.01);gg.gain.exponentialRampToValueAtTime(.001,s+p[2]);os.connect(gg);gg.connect(o);os.start(s);os.stop(s+p[2]+.1)});t=setTimeout(hit,cgR(7500,10000))};hit();return{stop(){live=0;clearTimeout(t)}}},
 space(c,o){const lp=cgF(c,'lowpass',320),g=c.createGain();g.gain.value=.4;lp.connect(g).connect(o);const os=[[55,'triangle',.5],[55.4,'triangle',.4],[110.2,'sine',.3],[82.4,'sine',.18]].map(p=>{const x=c.createOscillator(),gg=c.createGain();x.type=p[1];x.frequency.value=p[0];gg.gain.value=p[2];x.connect(gg).connect(lp);x.start();return x});const l=cgLfo(c,.05,180,lp.frequency),sh=c.createOscillator(),sg=c.createGain();sh.frequency.value=1318;sg.gain.value=0;sh.connect(sg).connect(o);sh.start();const l2=cgLfo(c,.12,.018,sg.gain);return{stop(){os.forEach(x=>x.stop());l.stop();sh.stop();l2.stop()}}},
 white(c,o){const n=cgNoise(c,'white'),g=c.createGain();g.gain.value=.28;n.connect(cgF(c,'lowpass',7000)).connect(g).connect(o);n.start();return{stop(){n.stop()}}},
 drops(c,o){const d=c.createDelay(1),fb=c.createGain();d.delayTime.value=.27;fb.gain.value=.38;d.connect(fb);fb.connect(d);d.connect(o);let t=0,live=1;const drop=()=>{if(!live)return;const s=c.currentTime,f=cgR(500,1100),os=c.createOscillator(),gg=c.createGain();os.type='sine';os.frequency.setValueAtTime(f,s);os.frequency.exponentialRampToValueAtTime(f*2.1,s+.07);gg.gain.setValueAtTime(0,s);gg.gain.linearRampToValueAtTime(.32,s+.006);gg.gain.exponentialRampToValueAtTime(.001,s+.22);os.connect(gg);gg.connect(o);gg.connect(d);os.start(s);os.stop(s+.25);t=setTimeout(drop,cgR(350,1500))};drop();return{stop(){live=0;clearTimeout(t)}}},
 drums(c,o){const pat=[1,0,.55,0,.8,0,.5,.35];let i=0;const hit=v=>{const s=c.currentTime,os=c.createOscillator(),gg=c.createGain();os.type='sine';os.frequency.setValueAtTime(150,s);os.frequency.exponentialRampToValueAtTime(52,s+.14);gg.gain.setValueAtTime(v*.8,s);gg.gain.exponentialRampToValueAtTime(.001,s+.38);os.connect(gg);gg.connect(o);os.start(s);os.stop(s+.42);cgBlip(c,o,1700,.05,v*.16)};const t=setInterval(()=>{const v=pat[i++%8];if(v)hit(v)},420);hit(1);return{stop(){clearInterval(t)}}},
 hz432(c,o){const m=c.createGain();m.gain.value=.3;m.connect(o);const os=[[432,.5],[216,.35],[648,.08]].map(p=>{const x=c.createOscillator(),gg=c.createGain();x.type='sine';x.frequency.value=p[0];gg.gain.value=p[1];x.connect(gg).connect(m);x.start();return x});const l=cgLfo(c,.2,.07,m.gain);return{stop(){os.forEach(x=>x.stop());l.stop()}}}};

/* ---------- public API ---------- */
const listeners = new Set();
const emit = () => listeners.forEach((listener) => { try { listener(); } catch { /* listener errors stay local */ } });

/** Calls `listener` whenever the playing set, timer or volume changes. Returns an unsubscribe function. */
export function onSoundChange(listener) { listeners.add(listener); return () => listeners.delete(listener); }

export const isSoundSupported = () => Boolean(globalThis.AudioContext || globalThis.webkitAudioContext);
export const isPlaying = (id) => Boolean(CGA.on[id]);
export const isPreviewing = (id) => Boolean(CGA.prev[id]);
/** Sounds the student mixed in the garden (previews excluded). */
export const playingSounds = () => Object.keys(CGA.on).filter((id) => !CGA.prev[id]);
export const soundVolume = () => CGA.vol;
export const sleepTimerMinutes = () => CGA.tmv;

export function startSound(id) {
  const c = cgCtx();
  if (!c || CGA.on[id] || !CGSF[id]) return false;
  const g = c.createGain();
  g.gain.value = 0;
  g.connect(CGA.master);
  g.gain.setTargetAtTime(1, c.currentTime, 0.4);
  CGA.on[id] = { g, h: CGSF[id](c, g) };
  emit();
  return true;
}

export function stopSound(id) {
  const s = CGA.on[id];
  if (!s) return;
  delete CGA.on[id];
  clearTimeout(CGA.prev[id]);
  delete CGA.prev[id];
  const c = CGA.ctx;
  s.g.gain.setTargetAtTime(0, c.currentTime, 0.25);
  setTimeout(() => { try { s.h.stop(); } catch { /* already stopped */ } try { s.g.disconnect(); } catch { /* already gone */ } }, 1300);
  emit();
}

/** Toggles a garden sound. Returns false when audio is unavailable. */
export function toggleSound(id) {
  if (CGA.on[id]) { stopSound(id); return true; }
  return startSound(id);
}

/** Plays a 12-second preview, or stops it if it is already playing. */
export function togglePreview(id, seconds = 12) {
  if (CGA.on[id]) { stopSound(id); return true; }
  if (!startSound(id)) return false;
  CGA.prev[id] = setTimeout(() => stopSound(id), seconds * 1000);
  emit();
  return true;
}

export function stopPreviews() { Object.keys(CGA.prev).forEach(stopSound); }

export function stopAllSounds() {
  Object.keys(CGA.on).forEach(stopSound);
  clearTimeout(CGA.tm);
  CGA.tmEnd = 0;
  CGA.tmv = 0;
  emit();
}

export function setSoundVolume(value) {
  CGA.vol = Math.max(0, Math.min(1, value));
  if (CGA.master) CGA.master.gain.setTargetAtTime(CGA.vol, CGA.ctx.currentTime, 0.05);
  emit();
}

/** Sleep timer in minutes (0 = off). `onDone` runs when it stops every sound. */
export function setSleepTimer(minutes, onDone) {
  clearTimeout(CGA.tm);
  CGA.tmv = minutes;
  CGA.tmEnd = minutes ? Date.now() + minutes * 60000 : 0;
  if (minutes) CGA.tm = setTimeout(() => { stopAllSounds(); onDone?.(); }, minutes * 60000);
  emit();
}
