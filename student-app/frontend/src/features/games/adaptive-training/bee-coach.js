function createBee(host,initial="hello"){
 const view=host.ownerDocument.defaultView;
 const canvas=host.ownerDocument.createElement("canvas");
 canvas.width=360;canvas.height=320;canvas.style.cssText="display:block;width:100%;height:auto";
 host.replaceChildren(canvas);
 const ctx=canvas.getContext("2d"),ink="#30221d",pi=Math.PI;
 const reduced=view.matchMedia("(prefers-reduced-motion: reduce)");
 let mood=initial,changed=performance.now(),frame=0,last=-100;
 const oval=(x,y,w,h,color,angle=0)=>{
  ctx.beginPath();ctx.ellipse(x,y,w,h,angle,0,2*pi);ctx.fillStyle=color;ctx.fill()
 };
 const stroke=(path,color,width)=>{
  ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke(new Path2D(path))
 };
 function glow(x,y,r,colors){
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g
 }
 function fuzz(x,y,rx,ry,palette){
  ctx.lineWidth=.7;
  for(let i=0;i<250;i++){
   const a=i*2.39996,u=Math.cos(a),v=Math.sin(a),r=1+.043*Math.sin(i*76);
   ctx.beginPath();ctx.moveTo(x+u*rx*.94,y+v*ry*.94);ctx.lineTo(x+u*rx*r-1,y+v*ry*r-1);
   ctx.strokeStyle=palette[i%palette.length];ctx.stroke()
  }
 }
 function wing(angle,scale){
  ctx.save();ctx.translate(75,77);ctx.rotate(angle);ctx.scale(scale,scale);
  const shape=new Path2D("M0 0 C-6 -26 -31 -73 -57 -62 C-87 -47 -49 -12 0 0Z");
  ctx.fillStyle=glow(-35,-42,55,["#ffffffed","#c3e9f5bf","#9a92c485"]);ctx.fill(shape);
  ctx.strokeStyle="#8986ad";ctx.lineWidth=1.6;ctx.stroke(shape);
  stroke("M-1 -1 Q-31 -33 -60 -54 M-28 -27 L-34 -54 M-42 -38 L-58 -32 M-19 -18 L-34 -14 M-12 -10 L-14 -31","#826f955e",1.2);
  stroke("M-55 -57 Q-42 -63 -31 -46","#ffffff",3);ctx.restore()
 }
 function eye(x,y,close,look){
  ctx.save();ctx.translate(x,y);
  if(close){stroke("M-8 0 Q0 -10 8 0",ink,4)}
  else{
   oval(0,0,10.6,14.4,glow(-4,-8,20,["#795641","#261e20","#110f17"]),-.08);
   oval(look,-1,7.5,11,"#130f19");oval(look-3,-6,3.3,4,"#fff");oval(look+3,4,1.6,1.6,"#fff9");
  }
  ctx.restore()
 }
 function draw(now){
  const t=reduced.matches?0:now/1000,age=reduced.matches?1:(now-changed)/1000;
  const happy=mood==="happy",curious=mood==="think",listen=mood==="listen",wave=mood==="hello",point=mood==="point";
  ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,180,160);
  ctx.lineCap="round";ctx.lineJoin="round";
  const bounce=happy&&age<.75?9*Math.sin(age*4*pi):0;
  oval(86,146,41+Math.sin(t*3)*3,4.5,"#51324d1a");
  ctx.save();ctx.translate(1.8*Math.sin(t*2),3.2*Math.sin(t*3.6)-bounce);
  const flap=Math.sin(t*46)*.24;
  wing(1.05+flap,.82);wing(-.19+flap,1);
  ctx.save();ctx.translate(53,91);ctx.rotate(-.28+.038*Math.sin(t*4));
  stroke("M-34 0 L-44 2",ink,3);
  oval(0,0,40,27,glow(-4,-18,49,["#fff3ac","#efa923","#9a4e0c"]));
  ctx.save();ctx.clip();
  stroke("M-33 -27 Q-17 0 -32 26 M-12 -32 Q5 0 -9 34 M10 -31 Q27 0 13 33",ink,10);
  ctx.restore();fuzz(0,0,39,26,["#57351580","#ffc3509f"]);ctx.restore();
  for(let j=0;j<4;j++){
   ctx.save();ctx.translate(43+j*14,106);
   ctx.rotate(.1*Math.sin(t*5+j));stroke("M0 0 L-4 14 L2 20",ink,3.8);oval(2,20,4,2.8,ink);ctx.restore()
  }
  oval(83,87,29,30,glow(76,70,36,["#cb9137","#5b3521","#271c1b"]));
  fuzz(83,87,30,30,["#483025","#945c28","#e6b24e"]);
  ctx.save();ctx.translate(116,76);ctx.rotate((curious?-.21:listen?.14:0)+.036*Math.sin(t*3));
  for(const side of [-1,1]){
   ctx.save();ctx.scale(side,1);ctx.translate(11,-30);
   ctx.rotate(.085*Math.sin(t*5+side));stroke("M0 2 Q-1 -14 15 -22",ink,3.4);oval(16,-22,4.6,4.2,ink);ctx.restore()
  }
  oval(0,0,40,36,glow(-9,-18,55,["#ffeb8e","#ffbf36","#da751b"]));
  fuzz(0,0,39.5,35.5,["#af691f","#fec442","#ffdb7b"]);
  oval(-21,13,8,4.5,"#df652e77");oval(24,12,7,4.5,"#df652e77");
  const close=happy||(!reduced.matches&&t%3.9<.13);
  eye(-15,-2,close,point?2:0);eye(18,-3,close,point?2:0);
  stroke(curious?"M-25 -19 Q-17 -17 -11 -23":"M-23 -20 Q-17 -24 -11 -20",ink,2.8);
  stroke(curious?"M10 -25 Q17 -29 25 -22":"M11 -21 Q18 -25 25 -21",ink,2.8);
  if(happy||wave){
   ctx.fillStyle="#4c2119";ctx.fill(new Path2D("M-10 13 Q2 16 13 12 Q3 34 -10 13"));
   oval(2,20,5.5,2.4,"#fa8d73")
  }else if(listen)oval(2,16,4,4.5,"#4f2d20");
  else stroke(curious?"M-6 17 Q-2 12 8 15":"M-8 14 Q3 23 12 13",ink,3);
  ctx.restore();
  for(const side of [-1,1]){
   ctx.save();ctx.translate(105+side*17,105);ctx.scale(side,1);
   const raised=happy||(side===1&&(wave||point||listen));
   const angle=raised?(point?.25:-.62+.16*Math.sin(t*11)):1.1+.07*Math.sin(t*4);
   ctx.rotate(angle);stroke("M0 0 Q14 10 28 0",ink,5);oval(29,0,5.5,4.2,ink,-.45);ctx.restore()
  }
  ctx.restore()
 }
 function animate(now){
  if(!canvas.isConnected||view.closed)return;
  if(now-last>=24){draw(now);last=now}
  if(!reduced.matches)frame=view.requestAnimationFrame(animate)
 }
 function react(next){
  mood=next;changed=performance.now();view.cancelAnimationFrame(frame);
  last=-100;animate(changed)
 }
 react(initial);return react
}
