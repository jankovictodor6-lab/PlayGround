(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const ui = {
    intro: $('intro'), result: $('result'), hud: $('hud'), start: $('startBtn'), retry: $('retryBtn'),
    distance: $('distance'), shards: $('shards'), timer: $('timer'), lives: $('lives'),
    phasePill: $('phasePill'), phaseName: $('phaseName'), toast: $('toast'),
    resultTitle: $('resultTitle'), resultEyebrow: $('resultEyebrow'), resultMessage: $('resultMessage'),
    finalDistance: $('finalDistance'), finalShards: $('finalShards'), bestDistance: $('bestDistance'),
    sound: $('soundBtn'), soundIcon: $('soundIcon')
  };
  let W = 0, H = 0, DPR = 1, last = 0, active = false, ended = false;
  let elapsed = 0, distance = 0, shards = 0, lives = 3, lane = 1, phase = 0, jump = 0, shiftWait = 0;
  let objects = [], spawnClock = 0, shake = 0, flash = 0, toastClock = 0, best = Number(localStorage.getItem('glassDunesBest') || 0);
  let soundOn = true, audio;
  const stars = Array.from({length: 90}, (_,i) => ({x: (i * 197 + 31) % 1000 / 1000, y: (i * 71 + 13) % 420 / 1000, s: .4 + (i % 5) * .22, a: .2 + (i % 7) * .07}));
  const dunes = Array.from({length: 22}, (_,i) => ({x: i/21, y: .29 + Math.sin(i*1.73)*.055 + Math.cos(i*.51)*.025, w: .02 + (i%4)*.009}));
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const rand = (a,b) => a + Math.random()*(b-a);
  const lerp = (a,b,t) => a + (b-a)*t;
  const mod = (n,m) => ((n%m)+m)%m;

  function resize(){
    const r = canvas.getBoundingClientRect(); W = r.width; H = r.height; DPR = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W*DPR); canvas.height = Math.round(H*DPR); ctx.setTransform(DPR,0,0,DPR,0,0);
  }
  window.addEventListener('resize', resize); resize();
  function beep(freq=440, duration=.08, type='sine', volume=.045){
    if(!soundOn) return;
    try { audio ||= new (window.AudioContext||window.webkitAudioContext)(); const o=audio.createOscillator(), g=audio.createGain(); o.type=type; o.frequency.setValueAtTime(freq,audio.currentTime); g.gain.setValueAtTime(volume,audio.currentTime); g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+duration); o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+duration); } catch(_e){}
  }
  function notify(text){ui.toast.textContent=text;ui.toast.classList.add('show');toastClock=1.35;}
  function reset(){
    elapsed=0;distance=0;shards=0;lives=3;lane=1;phase=0;jump=0;shiftWait=0;objects=[];spawnClock=.65;shake=0;flash=0;ended=false;active=true;hudSig='';
    ui.intro.style.opacity='0';ui.intro.style.visibility='hidden';ui.result.classList.add('hidden');ui.hud.classList.add('active');
    $('bottomHint').style.opacity='.18';$('mobileControls').classList.add('show');if(viewMetrics().coarse)$('bottomHint').style.display='none';
    updateHud(); notify('SUN REALM · THE PATH IS YOURS');
  }
  let hudSig='';
  function updateHud(){
    const d=String(Math.floor(distance)).padStart(4,'0'),t=Math.max(0,Math.ceil(60-elapsed)),sig=d+'|'+shards+'|'+t+'|'+lives+'|'+phase+'|'+shiftWait;
    if(sig===hudSig)return;hudSig=sig;
    ui.distance.innerHTML=d+' <em>m</em>';
    ui.shards.textContent=String(shards).padStart(2,'0');
    ui.timer.innerHTML=t+'<em>s</em>';
    ui.lives.innerHTML=Array.from({length:3},(_,i)=>`<span class="${i>=lives?'lost':''}">◆</span>`).join('');
    ui.lives.setAttribute('aria-label',`${lives} lives`);
    ui.phaseName.textContent=phase?'MOON':'SUN';ui.phasePill.classList.toggle('moon',!!phase);ui.phasePill.classList.toggle('cooldown',shiftWait>0);
  }
  function finish(win){
    if(ended)return;ended=true;active=false;ui.toast.classList.remove('show');ui.hud.classList.remove('active');$('mobileControls').classList.remove('show');$('bottomHint').style.display='';
    if(distance>best){best=Math.floor(distance);localStorage.setItem('glassDunesBest',best)}
    ui.resultEyebrow.textContent=win?'MIRAGE GATE CLEARED':'RUN ENDED';
    ui.resultTitle.innerHTML=win?'THE GATE<br><span>IS YOURS</span>':'THE DUNES<br><span>KEEP CALLING</span>';
    ui.resultMessage.textContent=win?'You outran the mirage. Fayfa will remember this run.':(shards<12?'The gate wanted 12 sunshards. One more run?':'Three strikes in the shifting sands. One more run?');
    ui.finalDistance.textContent=Math.floor(distance)+'m';ui.finalShards.textContent=shards+' / 12';ui.bestDistance.textContent=best+'m';ui.result.classList.remove('hidden');
    beep(win?740:180,.28,win?'sine':'triangle',.07);
  }
  function move(dir){if(!active)return;lane=clamp(lane+dir,0,2);beep(260+lane*45,.045,'triangle',.025)}
  function shift(){if(!active||shiftWait>0)return;phase=1-phase;shiftWait=.34;flash=.16;beep(phase?620:410,.13,'sine',.04);notify(phase?'MOON REALM':'SUN REALM');updateHud()}
  function hop(){if(!active||jump>0)return;jump=.66;beep(390,.07,'triangle',.025)}
  function hit(){lives--;shake=.28;flash=.3;beep(125,.18,'sawtooth',.055);notify(lives?'WATCH YOUR STEP':'LAST CHANCE');updateHud();if(lives<=0)finish(false)}
  function addObstacle(l, kind, realm=0){objects.push({lane:l,kind,realm,z:0,done:false,seed:Math.random()*10})}
  function spawnPattern(){
    const roll=Math.random();
    if(roll<.28){
      const l=Math.floor(Math.random()*3);objects.push({lane:l,kind:'shard',z:0,done:false,seed:Math.random()*10});
      if(Math.random()<.54)addObstacle((l+1+Math.floor(Math.random()*2))%3,'hurdle',0);
    } else if(roll<.57){
      const l=Math.floor(Math.random()*3);addObstacle(l,'phase',Math.random()<.5?0:1);
      if(Math.random()<.56)objects.push({lane:(l+1)%3,kind:'shard',z:.08,done:false,seed:Math.random()*10});
    } else if(roll<.8){
      const safe=Math.floor(Math.random()*3);for(let l=0;l<3;l++)if(l!==safe)addObstacle(l,Math.random()<.45?'phase':'hurdle',Math.random()<.5?0:1);
      objects.push({lane:safe,kind:'shard',z:.03,done:false,seed:Math.random()*10});
    } else {
      const l=Math.floor(Math.random()*3);addObstacle(l,'block',0);
      if(Math.random()<.4)objects.push({lane:(l+1)%3,kind:'shard',z:.1,done:false,seed:Math.random()*10});
    }
  }
  function update(dt){
    if(!active)return;
    elapsed+=dt;distance+=dt*(18+Math.min(10,elapsed*.18));jump=Math.max(0,jump-dt);shiftWait=Math.max(0,shiftWait-dt);shake=Math.max(0,shake-dt);flash=Math.max(0,flash-dt);toastClock=Math.max(0,toastClock-dt);if(!toastClock)ui.toast.classList.remove('show');
    const speed=.39+Math.min(.13,elapsed*.0024);spawnClock-=dt;
    if(spawnClock<=0){spawnPattern();spawnClock=rand(.86,1.15)-Math.min(.15,elapsed*.0015)}
    for(const o of objects){o.z+=speed*dt;if(o.done)continue;
      if(o.kind==='shard'&&o.z>.88&&o.z<1.035&&lane===o.lane){o.done=true;shards=Math.min(12,shards+1);beep(760+Math.min(shards,12)*20,.1,'sine',.035);if(shards===12)notify('12 SUNSHARDS · THE GATE IS OPEN');updateHud();continue}
      if(o.z>.91&&o.z<1.04&&lane===o.lane){
        if(o.kind==='phase'&&o.realm===phase){o.done=true;continue}
        if(o.kind==='hurdle'&&jump>0){o.done=true;continue}
        if(o.kind==='block'||o.kind==='hurdle'||o.kind==='phase'){o.done=true;hit()}
      }
    }
    objects=objects.filter(o=>o.z<1.12&&!o.done);
    updateHud();
    if(elapsed>=60)finish(shards>=12);
  }

  function pathRound(x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r)}
  function drawBackground(t){
    const horizon=H*.33;
    let g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,'#11172d');g.addColorStop(.34,'#47314c');g.addColorStop(.63,'#d07259');g.addColorStop(1,'#e7a16e');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    const glow=ctx.createRadialGradient(W*.72,horizon*.92,4,W*.72,horizon,Math.max(W,H)*.39);glow.addColorStop(0,'rgba(244,178,120,.35)');glow.addColorStop(1,'rgba(229,135,105,0)');ctx.fillStyle=glow;ctx.fillRect(0,0,W,H*.7);
    for(const s of stars){let tw=.7+.3*Math.sin(t*1.6+s.x*28);ctx.globalAlpha=s.a*tw;ctx.fillStyle='#ffe9c9';ctx.beginPath();ctx.arc(s.x*W,s.y*H,Math.max(.5,s.s),0,Math.PI*2);ctx.fill()}ctx.globalAlpha=1;
    const moonX=W*.72,moonY=H*.18,moonR=Math.min(W,H)*.052;ctx.fillStyle='rgba(255,215,167,.13)';ctx.beginPath();ctx.arc(moonX,moonY,moonR*1.65,0,Math.PI*2);ctx.fill();ctx.fillStyle='#f6d5aa';ctx.beginPath();ctx.arc(moonX,moonY,moonR,0,Math.PI*2);ctx.fill();ctx.fillStyle='#dca388';ctx.beginPath();ctx.arc(moonX+moonR*.42,moonY-moonR*.2,moonR*.87,0,Math.PI*2);ctx.fill();
    // layered mountain silhouettes
    ctx.fillStyle='#47314a';ctx.beginPath();ctx.moveTo(0,horizon);for(let i=0;i<dunes.length;i++){let d=dunes[i];ctx.lineTo(d.x*W,horizon+(d.y-.29)*H*1.2);ctx.lineTo(Math.min(W,(d.x+d.w)*W),horizon+(d.y-.29)*H*1.2+H*.09)}ctx.lineTo(W,horizon);ctx.closePath();ctx.fill();
    ctx.fillStyle='#704154';ctx.beginPath();ctx.moveTo(0,horizon+H*.06);for(let i=0;i<=24;i++){let x=i/24*W;let y=horizon+H*(.07+Math.sin(i*1.67+t*.08)*.028+Math.sin(i*.61)*.036);ctx.lineTo(x,y)}ctx.lineTo(W,H);ctx.lineTo(0,H);ctx.closePath();ctx.fill();
    // distant lanterns and palms
    for(let i=0;i<9;i++){let x=mod(i*W/7.7-t*10,W+60)-30;let y=horizon+H*.07+Math.sin(i*2.7)*H*.018;ctx.strokeStyle='rgba(27,25,43,.62)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,y+18);ctx.lineTo(x,y);ctx.stroke();for(let b=-1;b<=1;b++){ctx.beginPath();ctx.moveTo(x,y+2);ctx.quadraticCurveTo(x+b*10,y-9,x+b*17,y-5);ctx.stroke()}ctx.fillStyle='rgba(255,187,115,.7)';ctx.beginPath();ctx.arc(x,y+17,1.6,0,Math.PI*2);ctx.fill()}
    return horizon;
  }
  function viewMetrics(){const coarse=window.matchMedia('(pointer:coarse)').matches||W<=700;const horizon=H*.33;const bottom=coarse?H-Math.min(112,H*.26):H*.955;const unit=Math.min(coarse?Math.max(W,H*.62):W,coarse?Math.max(H,W*.6):H,760)/700;return {coarse,horizon,bottom,unit}}
  function roadGeometry(horizon){const m=viewMetrics();const topHalf=W*.055,bottomHalf=W*.445;return {horizon,bottom:m.bottom,topHalf,bottomHalf,edge:(z)=>lerp(topHalf,bottomHalf,Math.pow(z,1.06)),y:(z)=>lerp(horizon,m.bottom,Math.pow(z,1.16))}}
  function drawRoad(t,horizon){
    const r=roadGeometry(horizon);
    // sun-warmed sand shoulder
    let sg=ctx.createLinearGradient(0,horizon,0,H);sg.addColorStop(0,'#ae675a');sg.addColorStop(.42,'#7a4953');sg.addColorStop(1,'#2c2940');ctx.fillStyle=sg;ctx.beginPath();ctx.moveTo(0,horizon+H*.165);ctx.bezierCurveTo(W*.24,horizon+H*.12,W*.42,horizon+H*.17,W*.52,horizon+H*.13);ctx.bezierCurveTo(W*.68,horizon+H*.08,W*.83,horizon+H*.165,W,horizon+H*.125);ctx.lineTo(W,H);ctx.lineTo(0,H);ctx.fill();
    // illuminated sand ribbons
    ctx.globalAlpha=.2;ctx.strokeStyle='#f9bb80';ctx.lineWidth=2;for(let i=0;i<4;i++){let y=horizon+H*(.12+i*.058);ctx.beginPath();for(let x=0;x<=W;x+=W/26){let yy=y+Math.sin(x*.007+i*.9+t*.2)*H*.015+i*H*.006;x?ctx.lineTo(x,yy):ctx.moveTo(x,yy)}ctx.stroke()}ctx.globalAlpha=1;
    // road body
    const rg=ctx.createLinearGradient(0,horizon,0,r.bottom);rg.addColorStop(0,'#4a344d');rg.addColorStop(.28,'#2a2742');rg.addColorStop(1,'#13162d');ctx.fillStyle=rg;ctx.beginPath();for(let i=0;i<=24;i++){let z=i/24,x=W/2-r.edge(z),y=r.y(z);i?ctx.lineTo(x,y):ctx.moveTo(x,y)}for(let i=24;i>=0;i--){let z=i/24,x=W/2+r.edge(z),y=r.y(z);ctx.lineTo(x,y)}ctx.closePath();ctx.fill();
    // horizon line
    ctx.strokeStyle='rgba(250,182,123,.55)';ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(W/2-r.topHalf-4,horizon);ctx.lineTo(W/2+r.topHalf+4,horizon);ctx.stroke();
    // curbs following the road edge
    for(const side of [-1,1]){for(let i=0;i<20;i++){let z0=i/20,z1=(i+1)/20;let y0=r.y(z0),y1=r.y(z1),w0=r.edge(z0),w1=r.edge(z1);let cw0=W*(.009+.014*z0),cw1=W*(.009+.014*z1);ctx.fillStyle=i%2?'#f0b177':'#5d4463';ctx.globalAlpha=phase?.72:.95;ctx.beginPath();ctx.moveTo(W/2+side*w0,y0);ctx.lineTo(W/2+side*(w0+cw0),y0);ctx.lineTo(W/2+side*(w1+cw1),y1);ctx.lineTo(W/2+side*w1,y1);ctx.closePath();ctx.fill();ctx.globalAlpha=1}}
    // lane dividers at one-third of the half width
    for(const s of [-1/3,1/3]){for(let i=0;i<12;i++){let z0=(i+.16)/12,z1=(i+.83)/12;ctx.strokeStyle=phase?'rgba(164,183,255,.55)':'rgba(255,230,196,.32)';ctx.lineWidth=Math.max(1,z0*2.2);ctx.beginPath();ctx.moveTo(W/2+s*r.edge(z0),r.y(z0));ctx.lineTo(W/2+s*r.edge(z1),r.y(z1));ctx.stroke()}}
    // distance ticks on the curbs
    for(let i=0;i<9;i++){let z=mod(i/9-t*.35,1);let y=r.y(z),e=r.edge(z),k=W*(.02+.02*z);ctx.fillStyle='rgba(255,239,205,.4)';ctx.fillRect(W/2-e-k,y,Math.max(1.5,k*.7),1+z*2.2);ctx.fillRect(W/2+e+k*.3,y,Math.max(1.5,k*.7),1+z*2.2)}
  }
  function laneX(l,z,r){return W/2+(l-1)*r.edge(z)*.655}
  function drawObject(o,t,r){
    const z=o.z;if(z<0||z>1.05)return;const x=laneX(o.lane,z,r),y=r.y(z),s=.23+Math.pow(z,1.3)*1.05;const scale=s*Math.min(W,H)/700;
    ctx.save();ctx.translate(x,y);
    if(o.kind==='shard'){
      const bob=Math.sin(t*4+o.seed)*12*scale;ctx.translate(0,-44*scale+bob);ctx.shadowColor='#ffbd76';ctx.shadowBlur=18*scale;ctx.fillStyle='#ffd59a';ctx.beginPath();ctx.moveTo(0,-26*scale);ctx.lineTo(17*scale,0);ctx.lineTo(0,25*scale);ctx.lineTo(-17*scale,0);ctx.closePath();ctx.fill();ctx.shadowBlur=0;ctx.fillStyle='#fff2d6';ctx.beginPath();ctx.moveTo(0,-26*scale);ctx.lineTo(5*scale,0);ctx.lineTo(0,25*scale);ctx.lineTo(-17*scale,0);ctx.closePath();ctx.fill();ctx.strokeStyle='rgba(118,66,65,.5)';ctx.lineWidth=Math.max(1,scale);ctx.beginPath();ctx.moveTo(0,-26*scale);ctx.lineTo(0,25*scale);ctx.stroke();
    } else {
      const dim=o.kind==='phase'&&o.realm!==phase;
      if(o.kind==='hurdle'){
        ctx.fillStyle='rgba(0,0,0,.25)';ctx.beginPath();ctx.ellipse(0,2,42*scale,8*scale,0,0,Math.PI*2);ctx.fill();
        ctx.fillStyle='#f0af77';pathRound(-36*scale,-24*scale,72*scale,12*scale,3*scale);ctx.fill();ctx.fillStyle='#7d4a58';ctx.fillRect(-28*scale,-12*scale,8*scale,12*scale);ctx.fillRect(20*scale,-12*scale,8*scale,12*scale);ctx.fillStyle='#ffd69d';ctx.fillRect(-25*scale,-21*scale,17*scale,5*scale);ctx.fillRect(0,-21*scale,17*scale,5*scale);
      } else if(o.kind==='block'){
        ctx.fillStyle='rgba(0,0,0,.28)';ctx.beginPath();ctx.ellipse(0,4,37*scale,8*scale,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#423257';pathRound(-30*scale,-42*scale,60*scale,43*scale,4*scale);ctx.fill();ctx.fillStyle='#edb176';pathRound(-24*scale,-37*scale,48*scale,14*scale,2*scale);ctx.fill();ctx.fillStyle='#6a4660';ctx.fillRect(-30*scale,-23*scale,60*scale,5*scale);ctx.strokeStyle='rgba(255,213,160,.45)';ctx.lineWidth=2;ctx.strokeRect(-25*scale,-32*scale,50*scale,26*scale);
      } else {
        ctx.globalAlpha=dim?.23:1;
        if(o.realm===0){ctx.fillStyle='#f4b77a';ctx.beginPath();ctx.moveTo(0,-71*scale);ctx.lineTo(35*scale,-35*scale);ctx.lineTo(18*scale,-3*scale);ctx.lineTo(-18*scale,-3*scale);ctx.lineTo(-35*scale,-35*scale);ctx.closePath();ctx.fill();ctx.fillStyle='#b87061';ctx.beginPath();ctx.moveTo(0,-71*scale);ctx.lineTo(0,-3*scale);ctx.lineTo(-18*scale,-3*scale);ctx.lineTo(-35*scale,-35*scale);ctx.closePath();ctx.fill();ctx.fillStyle='#ffe1a5';ctx.beginPath();ctx.arc(0,-37*scale,7*scale,0,Math.PI*2);ctx.fill();ctx.shadowColor='#ffad67';ctx.shadowBlur=14*scale;ctx.strokeStyle='rgba(255,220,172,.7)';ctx.lineWidth=2;ctx.beginPath();ctx.arc(0,-37*scale,17*scale,0,Math.PI*2);ctx.stroke();ctx.shadowBlur=0}
        else {ctx.shadowColor='#90a9ff';ctx.shadowBlur=16*scale;ctx.fillStyle='#9db7ef';ctx.beginPath();ctx.moveTo(0,-72*scale);ctx.lineTo(23*scale,-48*scale);ctx.lineTo(0,-3*scale);ctx.lineTo(-23*scale,-48*scale);ctx.closePath();ctx.fill();ctx.shadowBlur=0;ctx.fillStyle='#6577bc';ctx.beginPath();ctx.moveTo(0,-72*scale);ctx.lineTo(0,-3*scale);ctx.lineTo(-23*scale,-48*scale);ctx.closePath();ctx.fill();ctx.strokeStyle='rgba(210,227,255,.8)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(0,-72*scale);ctx.lineTo(23*scale,-48*scale);ctx.lineTo(0,-3*scale);ctx.lineTo(-23*scale,-48*scale);ctx.closePath();ctx.stroke()}
        ctx.globalAlpha=1;
        if(dim){ctx.strokeStyle=o.realm?'rgba(168,189,255,.55)':'rgba(255,199,134,.55)';ctx.setLineDash([4,5]);ctx.beginPath();ctx.ellipse(0,0,40*scale,11*scale,0,0,Math.PI*2);ctx.stroke();ctx.setLineDash([])}
      }
    }
    ctx.restore();
  }
  function drawRunner(t,horizon){
    const r=roadGeometry(horizon),z=.965,x=laneX(lane,z,r),ground=r.y(z),s=viewMetrics().unit*1.09;
    // contact shadow
    ctx.fillStyle='rgba(4,8,24,.5)';ctx.beginPath();ctx.ellipse(x,ground+2,42*s*(1-jump*.36),11*s,0,0,Math.PI*2);ctx.fill();
    // speed trail
    for(let i=0;i<3;i++){ctx.globalAlpha=.12-i*.03;ctx.fillStyle=phase?'#9db4ff':'#ffd195';ctx.beginPath();ctx.moveTo(x-34*s-i*23*s,ground-24*s-i*10);ctx.lineTo(x-16*s-i*23*s,ground-32*s-i*10);ctx.lineTo(x-24*s-i*23*s,ground-2*s);ctx.closePath();ctx.fill()}ctx.globalAlpha=1;
    const jy=jump>0?-Math.sin((1-jump/.66)*Math.PI)*90*s:0;ctx.save();ctx.translate(x,ground+jy);
    // cape flowing
    const wave=Math.sin(t*12)*6*s;ctx.fillStyle=phase?'#708ce0':'#e98768';ctx.beginPath();ctx.moveTo(-4*s,-82*s);ctx.quadraticCurveTo(-38*s,-73*s+wave,-57*s,-39*s+wave);ctx.quadraticCurveTo(-34*s,-47*s,-9*s,-46*s);ctx.closePath();ctx.fill();ctx.fillStyle=phase?'#8ca8f5':'#f4b17a';ctx.beginPath();ctx.moveTo(0,-79*s);ctx.quadraticCurveTo(-22*s,-59*s+wave,-44*s,-43*s);ctx.quadraticCurveTo(-22*s,-47*s,-6*s,-54*s);ctx.closePath();ctx.fill();
    // legs
    const stride=jump>0?-.2:Math.sin(t*17)*.8;ctx.strokeStyle='#22284c';ctx.lineWidth=11*s;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-4*s,-37*s);ctx.lineTo(-4*s+stride*22*s,-5*s);ctx.moveTo(7*s,-37*s);ctx.lineTo(7*s-stride*22*s,-5*s);ctx.stroke();ctx.strokeStyle='#f4dfcb';ctx.lineWidth=5*s;ctx.beginPath();ctx.moveTo(-4*s+stride*22*s,-5*s);ctx.lineTo(-2*s+stride*27*s,0);ctx.moveTo(7*s-stride*22*s,-5*s);ctx.lineTo(9*s-stride*27*s,0);ctx.stroke();
    // torso and arms
    ctx.fillStyle=phase?'#a5bbfc':'#f8dfc0';pathRound(-15*s,-77*s,30*s,42*s,9*s);ctx.fill();ctx.fillStyle=phase?'#657cd2':'#edaa72';pathRound(-17*s,-60*s,34*s,12*s,4*s);ctx.fill();ctx.strokeStyle=phase?'#a5bbfc':'#f8dfc0';ctx.lineWidth=10*s;ctx.beginPath();ctx.moveTo(0,-70*s);ctx.lineTo(-stride*17*s-12*s,-51*s);ctx.moveTo(2*s,-69*s);ctx.lineTo(stride*19*s+12*s,-58*s);ctx.stroke();
    // head + hood + visor
    ctx.fillStyle=phase?'#b6c8ff':'#ffe8cf';ctx.beginPath();ctx.arc(2*s,-92*s,17*s,0,Math.PI*2);ctx.fill();ctx.fillStyle=phase?'#3c4e98':'#6c4058';ctx.beginPath();ctx.arc(1*s,-96*s,18*s,Math.PI,Math.PI*2);ctx.lineTo(20*s,-89*s);ctx.quadraticCurveTo(3*s,-85*s,-17*s,-90*s);ctx.closePath();ctx.fill();ctx.fillStyle='#25233e';pathRound(3*s,-97*s,16*s,8*s,3*s);ctx.fill();ctx.fillStyle=phase?'#b0c7ff':'#ffc47e';ctx.fillRect(12*s,-95*s,5*s,3*s);ctx.fillStyle=phase?'#758ad8':'#e88c67';ctx.beginPath();ctx.moveTo(-14*s,-105*s);ctx.quadraticCurveTo(-22*s,-120*s,-9*s,-111*s);ctx.quadraticCurveTo(0*s,-122*s,6*s,-108*s);ctx.closePath();ctx.fill();
    ctx.restore();
  }
  function drawFinish(t,horizon){if(distance<1300)return;const r=roadGeometry(horizon),z=clamp((distance-1310)/92,0,1.02);if(z<=0)return;const y=r.y(z),e=r.edge(z),h=Math.max(26,e*.86),pw=Math.max(4,e*.05);ctx.save();ctx.translate(W/2,y);ctx.globalAlpha=Math.min(1,z*3+.35);ctx.fillStyle='rgba(0,0,0,.25)';ctx.beginPath();ctx.ellipse(0,2,e*.9,e*.13,0,0,Math.PI*2);ctx.fill();ctx.shadowColor='#ffbd76';ctx.shadowBlur=26*z;ctx.strokeStyle='#ffe2b0';ctx.lineWidth=pw;ctx.beginPath();ctx.moveTo(-e,-h);ctx.lineTo(-e,0);ctx.moveTo(e,-h);ctx.lineTo(e,0);ctx.stroke();ctx.shadowBlur=0;ctx.strokeStyle='rgba(255,210,150,.75)';ctx.lineWidth=pw*.55;ctx.beginPath();ctx.moveTo(-e,-h);ctx.lineTo(e,-h);ctx.stroke();ctx.shadowColor='#ffbc74';ctx.shadowBlur=22*z;ctx.beginPath();ctx.arc(0,-h*.62,h*.2,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.arc(0,-h*.62,h*.075,0,Math.PI*2);ctx.fillStyle='#ffe6bb';ctx.fill();ctx.restore()}
  function draw(t){
    const horizon=drawBackground(t),r=roadGeometry(horizon);
    // reaction flash overlay
    ctx.fillStyle=phase?'rgba(87,113,226,.06)':'rgba(255,184,111,.045)';ctx.fillRect(0,0,W,H);
    drawRoad(t,horizon);
    const sorted=[...objects].sort((a,b)=>a.z-b.z);for(const o of sorted)drawObject(o,t,r);
    drawFinish(t,horizon);drawRunner(t,horizon);
    // sun/moon haze at low horizon
    const gg=ctx.createLinearGradient(0,0,0,H);gg.addColorStop(0,'rgba(10,14,35,.18)');gg.addColorStop(.42,'rgba(10,14,35,0)');gg.addColorStop(1,'rgba(7,10,27,.2)');ctx.fillStyle=gg;ctx.fillRect(0,0,W,H);
    if(flash>0){ctx.fillStyle=phase?`rgba(143,170,255,${flash*.55})`:`rgba(255,203,143,${flash*.45})`;ctx.fillRect(0,0,W,H)}
    // speed vignette
    const vg=ctx.createRadialGradient(W/2,H*.52,H*.28,W/2,H*.52,Math.max(W,H)*.72);vg.addColorStop(0,'rgba(8,10,25,0)');vg.addColorStop(1,'rgba(8,10,25,.54)');ctx.fillStyle=vg;ctx.fillRect(0,0,W,H);
  }
  function frame(now){
    const dt=Math.min(.05,(now-last)/1000||0);last=now;update(dt);
    ctx.save();if(shake>0){ctx.translate(Math.sin(now*.085)*11*shake,Math.sin(now*.105)*7*shake)}
    draw(now/1000);ctx.restore();requestAnimationFrame(frame);
  }
  // Inputs
  window.addEventListener('keydown',e=>{
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown',' '].includes(e.key))e.preventDefault();
    if(!active){if((e.key==='Enter'||e.key===' ')&&(!ended||ui.result.classList.contains('hidden')===false)){if(ui.intro.style.visibility!=='hidden')reset();else if(ended)reset()}return}
    if(e.repeat)return;
    if(e.key==='ArrowLeft'||e.key==='a'||e.key==='A')move(-1);else if(e.key==='ArrowRight'||e.key==='d'||e.key==='D')move(1);else if(e.key===' ')shift();else if(e.key==='ArrowUp'||e.key==='w'||e.key==='W')hop();
  });
  ui.start.addEventListener('click',()=>{beep(540,.08,'sine',.04);reset()});
  ui.retry.addEventListener('click',()=>{beep(540,.08,'sine',.04);reset()});
  ui.sound.addEventListener('click',()=>{soundOn=!soundOn;ui.soundIcon.textContent=soundOn?'♫':'×';ui.sound.style.opacity=soundOn?'1':'.55';if(soundOn)beep(660,.06,'sine',.03)});
  // touch + swipe controls
  let touchX=0,touchY=0,touchT=0;
  canvas.addEventListener('touchstart',e=>{const t=e.changedTouches[0];touchX=t.clientX;touchY=t.clientY;touchT=performance.now()},{passive:true});
  canvas.addEventListener('touchend',e=>{if(!active)return;const t=e.changedTouches[0],dx=t.clientX-touchX,dy=t.clientY-touchY;if(performance.now()-touchT>600)return;if(Math.abs(dx)>25&&Math.abs(dx)>Math.abs(dy))move(dx>0?1:-1);else if(dy<-26)hop();else if(Math.abs(dx)<14&&Math.abs(dy)<14)shift()},{passive:true});
  document.querySelectorAll('#mobileControls button').forEach(b=>{
    const act=()=>{const a=b.dataset.action;if(a==='left')move(-1);else if(a==='right')move(1);else if(a==='shift')shift();else if(a==='jump')hop()};
    b.addEventListener('pointerdown',e=>{e.preventDefault();act()});
  });
  window.__glass={get state(){return {active,ended,elapsed,distance,shards,lives,lane,phase,jump,objects:objects.map(o=>({lane:o.lane,kind:o.kind,realm:o.realm,z:o.z}))}}};
  $('bottomHint').style.opacity='1';
  requestAnimationFrame(t=>{last=t;requestAnimationFrame(frame)});
})();
