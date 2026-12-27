export function createScene({mode, $, reduced, stillMotion, MARK, CONFIG, BRAND, introComplete}) {
  const field=$('field').getContext('2d'), sky=$('sky').getContext('2d');
  const tau=Math.PI*2, clamp=x=>Math.min(1,Math.max(0,x));
  const smooth=x=>x*x*(3-2*x);
  function random(seed) {
    return () => {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  }
  let offsetX=0,offsetY=0,w,h,dpr,cx,cy,mw,mh,radius,scatterDistance,points=[],atlas,prev;
  let elapsed=0,last=0,raf=0,paused=false,reported=false;
  const restore=mode==="restore";
  let mask,pending=[],fullFrame=true,pad=0;
  const colors=[BRAND.color];

  // 圆点边缘单独做抗锯齿，不叠加发光或对整屏做后处理。
  function spriteSheet(){
    const sheet=document.createElement('canvas');
    sheet.width=16*colors.length;sheet.height=16;
    const c=sheet.getContext('2d');
    colors.forEach((color,i)=>{
      const x=i*16+8,g=c.createRadialGradient(x,8,0,x,8,8);
      g.addColorStop(0,color);g.addColorStop(.58,color);g.addColorStop(.81,color+'bd');g.addColorStop(1,color+'00');
      c.fillStyle=g;c.fillRect(i*16,0,16,16);
    });
    return sheet;
  }
  // 同一文件只栅格化一次，窗口缩放时复用面积和边界。
  function trace(){
    const canvas=document.createElement('canvas');
    const scaleMask=720/Math.max(MARK.width,MARK.height);
    const W=canvas.width=Math.round(MARK.width*scaleMask),H=canvas.height=Math.round(MARK.height*scaleMask);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.scale(scaleMask,scaleMask);
    for(const path of MARK.paths)ctx.fill(new Path2D(path));
    const rgba=ctx.getImageData(0,0,W,H).data,inside=new Uint8Array(W*H),edges=[];
    let area=0;
    for(let i=0;i<inside.length;i++){
      if(rgba[4*i+3]>=128){inside[i]=1;area++}
    }
    for(let i=W;i<inside.length-W;i++){
      if(inside[i]&&!(inside[i+1]&&inside[i-1]&&inside[i+W]&&inside[i-W]))edges.push(i);
    }
    if(!area)throw Error("Empty logo");
    return {W,H,inside,area,edges};
  }
  function sample(){
    mask??=trace();
    const {W,H,inside,area,edges}=mask,rand=random(771);
    const scale=mw/(CONFIG.scale*900);
    const budget=CONFIG.particleCount*Math.max(restore?.28:.37,Math.min(1.32,scale**1.33));
    const step=Math.sqrt(area/budget),unit=mw/W,pitch=step*unit;
    const out=[];
    function add(x,y,edge){
      const u=x*unit-mw/2,v=y*unit-mh/2;
      const angle=rand()*tau,dist=(.76*rand()**.6+.24*rand()**2)*Math.min(w*.29,h*.31);
      const size=Math.max(1.44,pitch*(edge ? .58 : .45+.48*rand()**1.42));
      out.push({u,v,offsetX:Math.cos(angle)*dist*1.21-u*.89,offsetY:Math.sin(angle)*dist*.80-v*.89,
        phase:rand()*tau,rate:.64+rand()*1.22,delay:rand()*.14,arc:(rand()-.5)*mw*.38,
        size,alpha:edge?.99:.85+rand()*.15,
        x:0,y:0,fromX:0,fromY:0,kickX:0,kickY:0,age:-1,
        scatter:.32+rand()**1.18*1.48,slip:rand()*1.22-.38,
        range:.61+.39*rand(),curl:(rand()-.5)*.81,
        flight:6+rand()*11,hold:.21+rand()*.49,life:CONFIG.returnMs*.001*(.77+.43*rand())});
    }
    for(let y=0;y<H;y+=step)for(let x=0;x<W;x+=step){
      const a=x+step*(.09+.82*rand()),b=y+step*(.09+.82*rand());
      if(a<W&&b<H&&inside[Math.floor(b)*W+Math.floor(a)])add(a,b,false);
    }
    // 轮廓补点间距接近内部点距，避免出现实线描边。
    for(let i=0;i<edges.length;i+=step*1.04){
      const j=edges[Math.floor(i)];
      add(j%W+.5,Math.floor(j/W)+.5,true);
    }
    points=out;
  }
  // 远处只留少量低对比度的尘点。这个画布在尺寸变动时重绘。
  function stardust(){
    const rand=random(1392),n=Math.min(920,Math.ceil(w*h/2300));
    sky.fillStyle='#efb9b7';
    for(let i=0;i<n;i++){
      const x=rand()*w,y=rand()*h;
      const distance=Math.hypot((x-cx)/mw,(y-cy)/mh);
      if(distance<.54)continue;
      sky.globalAlpha=(.10+.36*rand())*clamp(1.55-distance*.44);
      sky.beginPath();sky.arc(x,y,.36+.78*rand()**3,0,tau);sky.fill();
    }
    sky.globalAlpha=1;
  }
  function resetPointer(){prev=null;pending.length=0}
  function layout(){
    if(innerWidth<=0||innerHeight<=0)return;
    const box=$('launch').getBoundingClientRect();
    offsetX=box.left;offsetY=box.top;
    w=box.width;h=box.height;
    if(w<=0||h<=0)return;
    dpr=Math.min(2,devicePixelRatio||1,Math.sqrt(4200000/(w*h)));
    for(const c of [field,sky]){
      const ratio=c===sky?1:dpr;
      c.canvas.width=Math.round(w*ratio);c.canvas.height=Math.round(h*ratio);
      c.setTransform(ratio,0,0,ratio,0,0);
    }
    mw=Math.min(h*CONFIG.scale,w*CONFIG.scale*1.62,CONFIG.scale*920)*CONFIG.logoScale*(restore ? CONFIG.restoreScale : 1);
    mw*=Math.min(1,MARK.width/MARK.height);
    mh=mw*MARK.height/MARK.width;cx=w/2;cy=h*(restore ? .445 : .398);
    const interactionScale=Math.max(.5,Math.min(1.25,mw/(CONFIG.scale*860)));
    radius=Math.max(matchMedia("(pointer:coarse)").matches?19:11,CONFIG.radius*interactionScale);
    scatterDistance=Math.max(36,CONFIG.scatterDistance*interactionScale);
    $('launch').style.setProperty('--top',(cy+mh*.5+Math.min(h*.043,w*.091,44))+'px');
    $('launch').style.setProperty('--restoreTop',(cy+mh*.5+Math.min(h*.106,88))+'px');
    resetPointer();atlas??=spriteSheet();sample();stardust();fullFrame=true;draw(0);
  }
  // 按帧处理指针折线。近似共线的高频输入合并，折返和拐点保留。
  function queuePoint(e){
    const start=prev;
    prev={x:e.clientX-offsetX,y:e.clientY-offsetY,id:e.pointerId,time:e.timeStamp};
    if(!start||start.id!==prev.id||stillMotion())return;
    const dx=prev.x-start.x,dy=prev.y-start.y;
    if(!(dx||dy))return;
    const tail=pending[pending.length-1];
    if(tail&&tail.b===start){
      const tx=start.x-tail.a.x,ty=start.y-tail.a.y;
      if(dx*tx+dy*ty>0 && Math.abs(dx*ty-dy*tx)<.65*Math.hypot(tx,ty)){
        tail.b=prev;return;
      }
    }
    pending.push({a:start,b:prev});
  }
  function scatter(){
    // 对每段计算点到轨迹的垂足。切向带走少量粒子，主要冲量向两侧分开。
    for(const {a,b} of pending){
      const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
      const nx=dx/len,ny=dy/len;
      const speed=clamp(len/Math.max(2,b.time-a.time)/1.8);
      const left=Math.min(a.x,b.x)-radius-cx,right=Math.max(a.x,b.x)+radius-cx;
      const top=Math.min(a.y,b.y)-radius-cy,bottom=Math.max(a.y,b.y)+radius-cy;
      if(left>mw/2+pad||right< -mw/2-pad||top>mh/2+pad||bottom< -mh/2-pad)continue;
      for(const p of points){
        const x=p.u+p.x,y=p.v+p.y;
        if(x<left||x>right||y<top||y>bottom)continue;
        const rx=x+cx-a.x,ry=y+cy-a.y;
        const along=nx*rx+ny*ry,side=nx*ry-ny*rx;
        const end=Math.max(0,-along,along-len);
        const r2=(side*side+end*end)/(radius*radius*p.range*p.range);
        if(r2>=1)continue;
        const gain=(1-r2)**1.33*(.82+.26*speed);
        // 慢速划过时，只有更近的接触才能追加冲量，不把粒子绑在指针上。
        const push=scatterDistance*p.scatter*gain*CONFIG.scatterStrength;
        if(p.age>=0&&p.age<.35&&push<Math.hypot(p.kickX,p.kickY)*1.04)continue;
        const normal=(side>=0?1:-1)*push,forward=push*(p.slip+.15*speed);
        p.fromX=p.x;p.fromY=p.y;
        p.kickX=nx*forward-ny*normal;p.kickY=ny*forward+nx*normal;
        p.age=0;
      }
    }
    pending.length=0;
  }
  $('launch').addEventListener('pointermove',e=>{
    const samples=e.getCoalescedEvents?.();
    if(samples?.length)for(const point of samples)queuePoint(point);
    else queuePoint(e);
  },{passive:true});
  $('launch').addEventListener('pointerdown',e=>{prev=null;queuePoint(e)});
  for(const type of ['pointerleave','pointercancel','lostpointercapture'])$('launch').addEventListener(type,()=>prev=null);
  window.addEventListener('blur',resetPointer);
  function draw(dt){
    const still=stillMotion();
    const factor=still||restore?1:clamp(elapsed/CONFIG.gatherMs);
    const time=still?0:elapsed*.001,drift=still?0:Math.min(.84,mw/440);
    const opening=factor<1,brightness=.45+.55*smooth(factor);
    if(fullFrame)field.clearRect(0,0,w,h);
    else{
      field.clearRect(cx-mw/2-pad,cy-mh/2-pad,mw+pad*2,mh+pad*2);
    }
    fullFrame=opening;
    if(pending.length)scatter();
    // 记录本帧最远越界距离，连续多次扫动也能擦除上一帧的全部光点。
    pad=12;
    const step=dt*.001*CONFIG.interactionSpeed;
    for(const p of points){
      if(p.age>=0){
        p.age+=step;
        if(p.age>=p.life){
          p.age=-1;p.x=p.y=0;
        }else{
          // 快速散开，然后按各自的惯性短暂停留，错开时间收拢。
          const travel=1-Math.exp(-p.flight*p.age);
          const fade=1-smooth(clamp((p.age-p.hold)/(p.life-p.hold)));
          const curve=p.curl*(1-Math.exp(-p.age*1.7))*travel;
          p.x=(p.fromX+p.kickX*travel-p.kickY*curve)*fade;
          p.y=(p.fromY+p.kickY*travel+p.kickX*curve)*fade;
          pad=Math.max(pad,Math.abs(p.x)+12,Math.abs(p.y)+12);
        }
      }
      const q=time*p.rate+p.phase;
      let x=cx+p.u+p.x+drift*Math.sin(q),y=cy+p.v+p.y+drift*Math.cos(q*.82);
      let size=p.size;
      if(opening){
        const remain=1-smooth(clamp((factor-p.delay)/(1-p.delay)));
        const bend=p.arc*remain*(1-remain)*4;
        x+=p.offsetX*remain+bend;y+=p.offsetY*remain-bend*.45;
        size*=1+.1*remain;
      }
      field.globalAlpha=p.alpha*(.94+.06*Math.sin(q*1.7))*brightness;
      field.drawImage(atlas,0,0,16,16,x-size*.5,y-size*.5,size,size);
    }
    field.globalAlpha=1;
  }
  function tick(now){
    if(last&&now-last<31&&(w/h<.8||matchMedia("(pointer:coarse)").matches)){raf=requestAnimationFrame(tick);return}
    const dt=last?Math.max(0,now-last):0;
    last=now;elapsed+=dt;draw(dt);
    // Report the rendered intro once. Pointer scatter and idle drift continue independently.
    if(!reported&&points&&elapsed>=(restore?CONFIG.restoreMinMs:CONFIG.gatherMs)){
      reported=true;
      introComplete();
    }
    raf=requestAnimationFrame(tick);
  }
  function run(){
    cancelAnimationFrame(raf);last=0;resetPointer();
    if(!paused&&!document.hidden&&!stillMotion())raf=requestAnimationFrame(tick);
  }

  layout();
  new ResizeObserver(layout).observe($('launch'));
  reduced.addEventListener('change',()=>{layout();run()});
  document.addEventListener('visibilitychange',run);
  run();
  return {
    pause(value) {
      if (paused === value) return;
      paused = value;
      run();
    }
  };
}
