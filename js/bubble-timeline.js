let styleInjected = false;
function ensureStyle() {
  if (styleInjected || typeof document === "undefined") return;
  styleInjected = true;
  const node = document.createElement("style");
  node.dataset.bubbleTimeline = "1";
  node.textContent = '\n.bt{padding:6px 12px 10px;font:13px/1.35 "Segoe UI",system-ui,Arial,sans-serif;color:#1f2733}\n.bt-bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px;min-height:34px}\n.bt-agg{display:inline-flex;align-items:center;gap:4px;color:#6b7686;font-size:12px}\n.bt-agg span{padding:2px 7px;border-radius:9px;border:1px solid transparent}\n.bt-agg span.on{border-color:#2f6fdf;color:#2f6fdf;background:#eef3fd;font-weight:600}\n.bt-legend{display:inline-flex;align-items:center;gap:6px;color:#6b7686;font-size:12px}\n.bt-legend canvas{display:block}\n.bt-cols{display:inline-flex;gap:10px;font-size:12px}\n.bt-cols span{display:inline-flex;align-items:center;gap:5px}\n.bt-cols i{width:10px;height:10px;border-radius:50%;display:inline-block}\n.bt-vis{color:#6b7686;font-size:12px}\n.bt-right{display:inline-flex;gap:10px;align-items:center;margin-left:auto}\n.bt-main{position:relative;cursor:grab;user-select:none}\n.bt-main.panning{cursor:grabbing}.bt-main.brush{cursor:crosshair}\n.bt-main canvas,.bt-ov canvas{display:block;width:100%}\n.bt-tip{position:absolute;pointer-events:none;background:#1f2733;color:#fff;border-radius:6px;padding:6px 9px;font-size:12px;white-space:nowrap;display:none;z-index:5;box-shadow:0 2px 8px rgba(0,0,0,.25)}\n.bt-tip b{font-size:13px}.bt-tip .m{opacity:.7;font-size:11px}\n.bt-ov{position:relative;margin-top:4px;cursor:pointer}\n.bt-ovl{font-size:11px;color:#6b7686;margin:6px 0 2px;display:flex;justify-content:space-between;gap:12px}\n.bt-hint{font-size:11px;color:#6b7686}\n.bt .btn{border:1px solid #dfe3ea;background:#fff;border-radius:7px;padding:4px 10px;font:inherit;cursor:pointer;color:#1f2733}\n.bt .btn:disabled{cursor:default}\n';
  document.head.append(node);
}

export function dayIndex(value) {
  const day = String(value || "").slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  return Math.round(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 864e5);
}

export function lastParts(series, count) {
  const limit = Number(count);
  if (!Number.isFinite(limit) || limit <= 0) return series.map((item) => ({ ...item, days: [] }));
  const parts = [];
  series.forEach((item, seriesIndex) => {
    for (const day of item.days || []) {
      const n = Number(day.count) || 0;
      for (let i = 0; i < n; i += 1) parts.push({ date: String(day.date).slice(0, 10), seriesIndex });
    }
  });
  parts.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seriesIndex - b.seriesIndex));
  const chosen = parts.slice(-limit);
  return series.map((item, seriesIndex) => {
    const days = new Map();
    for (const part of chosen) {
      if (part.seriesIndex !== seriesIndex) continue;
      days.set(part.date, (days.get(part.date) || 0) + 1);
    }
    return {
      name: item.name,
      color: item.color,
      days: [...days.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, n]) => ({ date, count: n })),
    };
  });
}


export function trailingSpan(pairs, target) {
  const need = Math.max(1, Number(target) || 1);
  let sum = 0;
  let start = pairs.length ? pairs[pairs.length - 1][0] : 0;
  const end = pairs.length ? pairs[pairs.length - 1][0] + 1 : 1;
  for (let i = pairs.length - 1; i >= 0; i -= 1) {
    sum += Number(pairs[i][1]) || 0;
    start = pairs[i][0];
    if (sum >= need) break;
  }
  return { start, end, parts: sum, days: Math.max(1, end - start) };
}

export function renderBubbleTimeline(container, options){
  ensureStyle();
  const DAY = 864e5;
  const o = Object.assign({series:[], range:null, highlight:null, onApplyRange:null,
    height:190, rMin:3, rMax:24, showNumbersFrom:13, minSpanDays:10}, options||{});
  const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const MONL = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const WD = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const toIdx = s => dayIndex(s);
  const dt = i => new Date(i*DAY);
  const pad2 = n => String(n).padStart(2,'0');
  const fmt = i => iso(i);
  const fmtShort = i => { const d=dt(i); return pad2(d.getUTCMonth()+1)+'-'+pad2(d.getUTCDate()); };
  const iso = i => dt(i).toISOString().slice(0,10);
  const monthStart = i => { const d=dt(i); return Math.round(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)/DAY); };
  const addMonths = (i,k) => { const d=dt(i); return Math.round(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+k,1)/DAY); };
  const monday = i => i - ((i+3)%7);            // 1970-01-01 war ein Donnerstag
  const isoWeek = i => { const th = monday(i)+3; const y=dt(th).getUTCFullYear();
    const jan4=Math.round(Date.UTC(y,0,4)/DAY); return {w:1+Math.round((th-(monday(jan4)+3))/7), y}; };
  const fmtN = n => n.toLocaleString('en-US');

  container.classList.add('bt');
  container.innerHTML = `
    <div class="bt-bar">
      <span class="bt-agg" title="Chosen automatically while zooming">Circles: <span data-l="day">per day</span><span data-l="week">per week</span><span data-l="month">per month</span></span>
      <span class="bt-legend">Size = part count <canvas width="10" height="10"></canvas></span>
      <span class="bt-cols"></span>
      <span class="bt-right"><span class="bt-vis"></span>
      <button class="btn bt-apply" title="Use the visible range as the part filter">Use this range</button>
      <button class="btn bt-reset" title="Show the whole range">Reset</button></span>
    </div>
    <div class="bt-main"><canvas></canvas><div class="bt-tip"></div></div>
    <div class="bt-ovl"><span>Overview of the whole range (drag the frame to pan, drag beside it to choose a range)</span><span class="bt-hint">Wheel: zoom · Drag: pan · Click a circle: select that part · Shift-click: range · Double-click: reset</span></div>
    <div class="bt-ov"><canvas></canvas></div>`;
  const $ = s => container.querySelector(s);
  const main = $('.bt-main'), cv = $('.bt-main canvas'), ov = $('.bt-ov canvas'), tip = $('.bt-tip');
  const legCv = $('.bt-legend canvas');
  const ctx = cv.getContext('2d'), octx = ov.getContext('2d'), lctx = legCv.getContext('2d');
  const OVH = 38, AXH = 40, PADL = 14, PADR = 14, PADT = 8;

  let S = null;            // vorbereitete Daten
  let view = [0,1];        // sichtbarer Bereich (Tagesindex, float)
  let drawn = [];          // für Hit-Test
  let W = 800, dpr = 1;
  let level = 'month';

  function prepare(){
    const rng = o.range ? [toIdx(o.range.from), toIdx(o.range.to)] : null;
    const series = o.series.map(s => {
      const days = new Map();
      for (const d of s.days){ const i=toIdx(d.date); if (i==null) continue; if (rng && (i<rng[0]||i>rng[1])) continue; if(d.count>0) days.set(i,(days.get(i)||0)+d.count); }
      return {name:s.name, color:s.color, days};
    });
    let lo=Infinity, hi=-Infinity, total=0;  // lo/hi = erster/letzter Tag mit Daten (bzw. Bereichsgrenzen)
    series.forEach(s => s.days.forEach((c,i)=>{ lo=Math.min(lo,i); hi=Math.max(hi,i); total+=c; }));
    if (rng){ lo=Math.min(lo,rng[0]); hi=Math.max(hi,rng[1]); }
    if (!isFinite(lo)){ const t=Math.floor(Date.now()/DAY); lo=t-30; hi=t; }
    const dLo0=lo, dHi0=hi; let span = hi+1-lo; const padD = Math.max(1, span*0.03);
    if (span < 7){ const c=(lo+hi+1)/2; lo=c-3.5; hi=c+2.5; span=7; }
    const full = [lo-padD, hi+1+padD];
    // Aggregation je Stufe vorberechnen
    const levels = {};
    for (const L of ['day','week','month']){
      let max=1;
      const per = series.map(s => {
        const b = new Map();
        s.days.forEach((c,i)=>{
          let st,en;
          if (L==='day'){st=i;en=i+1;} else if (L==='week'){st=monday(i);en=st+7;} else {st=monthStart(i);en=addMonths(i,1);}
          const e=b.get(st)||{start:st,end:en,count:0}; e.count+=c; b.set(st,e);
        });
        const arr=[...b.values()].sort((a,b)=>a.start-b.start);
        arr.forEach(e=>{ if(e.count>max) max=e.count; });
        return arr;
      });
      levels[L]={per,max};
    }
    S = {series, full, levels, total, dLo:dLo0, dHi:dHi0, hl: o.highlight ? [toIdx(o.highlight.from), toIdx(o.highlight.to)+1] : null};
    view = full.slice();
    const wide = trailingSpan(dayPairs(), Math.min(200, total || 200));
    if (total > 200) {
      view = [Math.max(full[0], wide.start - 0.4), Math.min(full[1], wide.end + 0.4)];
    }
    // Farblegende
    $('.bt-cols').innerHTML = series.length>1 ? series.map(s=>`<span><i style="background:${s.color}"></i>${s.name}</span>`).join('') : '';
  }

  const plotW = () => W-PADL-PADR;
  const x = t => PADL + (t-view[0])/(view[1]-view[0])*plotW();
  const t = px => view[0] + (px-PADL)/plotW()*(view[1]-view[0]);
  const ox = tt => PADL + (tt-S.full[0])/(S.full[1]-S.full[0])*plotW();
  const ot = px => S.full[0] + (px-PADL)/plotW()*(S.full[1]-S.full[0]);

  function chooseLevel(){
    const ppd = plotW()/(view[1]-view[0]);     // Pixel pro Tag
    if (ppd >= 7) return 'day';
    if (ppd*7 >= 10) return 'week';
    return 'month';
  }
  function radiusFn(L){
    const ppd = plotW()/(view[1]-view[0]);
    const bucketPx = ppd*(L==='day'?1:L==='week'?7:30.4);
    const laneH = (o.height-PADT-AXH)/Math.max(1,S.series.length);
    const rMax = Math.max(8, Math.min(o.rMax, bucketPx*1.1, laneH/2-3));
    const rMin = Math.min(o.rMin, rMax/2), max = S.levels[L].max;
    // flächenproportional: Kreisfläche wächst linear mit der Teilezahl, 1 Teil = rMin
    const f = c => max<=1 ? rMax*0.6 : Math.sqrt(rMin*rMin + (rMax*rMax-rMin*rMin)*(c-1)/(max-1));
    f.rMax=rMax; f.max=max; return f;
  }

  function ticks(){
    const span=view[1]-view[0], pw=plotW();
    const cand=[['day',1,1],['day',2,2],['week',1,7],['month',1,30.4],['month',3,91],['year',1,365]];
    let c=cand[cand.length-1];
    for (const k of cand){ if (pw/span*k[2] >= 58){ c=k; break; } }
    const res=[], majors=[]; const [u,step]=c;
    const a=Math.floor(view[0])-1, b=Math.ceil(view[1])+1;
    if (u==='day'){ for(let i=a;i<=b;i++){ if(step===2 && i%2) continue; const d=dt(i); res.push({i,lab:WD[d.getUTCDay()]+' '+d.getUTCDate()+'.'}); } }
    if (u==='week'){ for(let i=monday(a);i<=b;i+=7) res.push({i,lab:'W'+isoWeek(i).w}); }
    if (u==='month'){ for(let i=monthStart(a);i<=b;i=addMonths(i,1)){ const m=dt(i).getUTCMonth(); if(m%step) continue; res.push({i,lab: step===3?('Q'+(m/3+1)):MON[m]}); } }
    if (u==='year'){ for(let y=dt(a).getUTCFullYear();y<=dt(b).getUTCFullYear()+1;y++) res.push({i:Math.round(Date.UTC(y,0,1)/DAY),lab:String(y)}); }
    // obere Zeile: Monat+Jahr bei Tag/Woche, Jahr bei Monat/Quartal
    if (u==='day'||u==='week'){ for(let i=monthStart(a);i<=b;i=addMonths(i,1)){ const d=dt(i); majors.push({i,lab:MONL[d.getUTCMonth()]+' '+d.getUTCFullYear()}); } }
    else if (u==='month'){ for(let y=dt(a).getUTCFullYear();y<=dt(b).getUTCFullYear()+1;y++) majors.push({i:Math.round(Date.UTC(y,0,1)/DAY),lab:String(y)}); }
    return {res,majors};
  }

  function sizeCanvas(c,h){ const r=c.getBoundingClientRect(); W=Math.max(300,Math.round(r.width)); dpr=window.devicePixelRatio||1;
    c.width=W*dpr; c.height=h*dpr; c.style.height=h+'px'; c.getContext('2d').setTransform(dpr,0,0,dpr,0,0); }

  function draw(){
    if(!S) return;
    sizeCanvas(cv,o.height); sizeCanvas(ov,OVH);
    level = chooseLevel();
    const H=o.height, plotB=H-AXH, n=Math.max(1,S.series.length), laneH=(plotB-PADT)/n;
    ctx.clearRect(0,0,W,H);
    // Auswahl-Band
    if (S.hl){ const x0=Math.max(PADL,x(S.hl[0])), x1=Math.min(W-PADR,x(S.hl[1]));
      if (x1>x0){ ctx.fillStyle='rgba(242,183,5,.13)'; ctx.fillRect(x0,PADT-4,x1-x0,plotB-PADT+4);
        ctx.fillStyle='rgba(242,183,5,.9)'; ctx.fillRect(x0,PADT-4,x1-x0,3);
        ctx.fillStyle='#9a7400'; ctx.font='600 11px Segoe UI,Arial'; if(x1-x0>50) ctx.fillText('Selection',x0+4,PADT+10); } }
    // Raster + Achse
    const T=ticks();
    ctx.font='11px Segoe UI,Arial'; ctx.textAlign='center'; ctx.textBaseline='alphabetic';
    for(const k of T.res){ const px=x(k.i); if(px<PADL-1||px>W-PADR+1) continue;
      ctx.strokeStyle='#eef0f4'; ctx.lineWidth=1; ctx.beginPath(); ctx.moveTo(px+.5,PADT); ctx.lineTo(px+.5,plotB); ctx.stroke();
      ctx.strokeStyle='#b7bfcc'; ctx.beginPath(); ctx.moveTo(px+.5,plotB); ctx.lineTo(px+.5,plotB+5); ctx.stroke();
      const hw=ctx.measureText(k.lab).width/2; if(px-hw>=2 && px+hw<=W-2){ ctx.fillStyle='#6b7686'; ctx.fillText(k.lab,px,plotB+17); } }
    ctx.textAlign='left'; ctx.font='600 11px Segoe UI,Arial';
    for(let j=0;j<T.majors.length;j++){ const k=T.majors[j]; const px=x(k.i), nx=j+1<T.majors.length?x(T.majors[j+1].i):W;
      if(nx<PADL||px>W-PADR) continue;
      if(px>=PADL){ ctx.strokeStyle='#c9d0db'; ctx.beginPath(); ctx.moveTo(px+.5,PADT); ctx.lineTo(px+.5,plotB+34); ctx.stroke(); }
      const lx=Math.max(PADL,px)+4; const w=ctx.measureText(k.lab).width; if(lx+w<nx-2) { ctx.fillStyle='#3b4554'; ctx.fillText(k.lab,lx,plotB+33); } }
    ctx.strokeStyle='#b7bfcc'; ctx.beginPath(); ctx.moveTo(PADL,plotB+.5); ctx.lineTo(W-PADR,plotB+.5); ctx.stroke();
    if (!S.total){ ctx.fillStyle='#6b7686'; ctx.font='14px Segoe UI,Arial'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText('No measurements in this range', W/2, (PADT+plotB)/2); ctx.textAlign='left'; ctx.textBaseline='alphabetic'; }
    // Spuren + Kreise
    const R=radiusFn(level); drawn=[];
    ctx.save(); ctx.beginPath(); ctx.rect(PADL-R.rMax,0,plotW()+2*R.rMax,plotB); ctx.clip();
    S.series.forEach((s,si)=>{
      const cy = PADT + laneH*(si+.5);
      ctx.strokeStyle='#e3e7ee'; ctx.setLineDash([3,3]); ctx.beginPath(); ctx.moveTo(PADL,cy+.5); ctx.lineTo(W-PADR,cy+.5); ctx.stroke(); ctx.setLineDash([]);
      for(const e of S.levels[level].per[si]){
        const cx = x((e.start+e.end)/2); const r=R(e.count);
        if (cx+r<PADL-2 || cx-r>W-PADR+2) continue;
        drawn.push({cx,cy,r,e,s});
      }
    });
    drawn.sort((a,b)=>b.r-a.r);           // große zuerst, kleine liegen oben
    for(const d of drawn){
      ctx.beginPath(); ctx.arc(d.cx,d.cy,d.r,0,Math.PI*2);
      ctx.globalAlpha=.5; ctx.fillStyle=d.s.color; ctx.fill(); ctx.globalAlpha=1;
      ctx.lineWidth=1.2; ctx.strokeStyle=d.s.color; ctx.stroke();
      if (d.r>=o.showNumbersFrom){ ctx.fillStyle='#fff'; ctx.font='700 '+Math.min(13,Math.round(d.r*.75))+'px Segoe UI,Arial';
        ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.lineWidth=3; ctx.lineJoin='round'; ctx.strokeStyle='rgba(0,0,0,.25)'; ctx.strokeText(d.e.count,d.cx,d.cy+.5); ctx.fillText(d.e.count,d.cx,d.cy+.5); ctx.textBaseline='alphabetic'; }
    }
    ctx.restore();
    if (n>1){ ctx.font='600 11px Segoe UI,Arial'; ctx.textAlign='left';
      S.series.forEach((s,si)=>{ const cy=PADT+laneH*(si+.5); const tx=s.name; const w=ctx.measureText(tx).width;
        ctx.fillStyle='rgba(255,255,255,.85)'; ctx.fillRect(PADL,cy-laneH/2+2,w+10,15); ctx.fillStyle=s.color; ctx.fillText(tx,PADL+4,cy-laneH/2+13); }); }
    if (brush){ const a=Math.min(brush.x0,brush.x1), b=Math.max(brush.x0,brush.x1);
      ctx.fillStyle='rgba(47,111,223,.12)'; ctx.fillRect(a,PADT,b-a,plotB-PADT); ctx.strokeStyle='#2f6fdf'; ctx.strokeRect(a+.5,PADT+.5,b-a,plotB-PADT);
      ctx.fillStyle='#2f6fdf'; ctx.font='11px Segoe UI,Arial'; ctx.textAlign='left'; ctx.fillText(fmt(Math.floor(t(a)))+' – '+fmt(Math.floor(t(b))),a+4,PADT+13); }
    drawOverview(); drawBar(R);
    container.__hits = drawn.map((d) => ({
      cx: d.cx,
      cy: d.cy,
      start: iso(Math.round(d.e.start)),
      end: iso(Math.max(Math.round(d.e.start), Math.round(d.e.end) - 1)),
    }));
  }

  function drawOverview(){
    octx.clearRect(0,0,W,OVH);
    octx.save(); octx.beginPath(); octx.rect(PADL,0,plotW(),OVH); octx.clip();
    octx.fillStyle='#f6f8fb'; octx.fillRect(PADL,0,plotW(),OVH);
    // Monats-Dichte als kleine Säulen je Serie (gestapelt)
    const M=S.levels.month; const tot=new Map();
    M.per.forEach((arr,si)=>arr.forEach(e=>{ const v=tot.get(e.start)||{e,parts:[]}; v.parts.push([si,e.count]); tot.set(e.start,v); }));
    let mx=1; tot.forEach(v=>{ mx=Math.max(mx,v.parts.reduce((a,p)=>a+p[1],0)); });
    tot.forEach(v=>{ const x0=ox(v.e.start)+1, x1=ox(v.e.end)-1; let y=OVH-2;
      for(const [si,c] of v.parts){ const h=(OVH-8)*c/mx; octx.fillStyle=S.series[si].color; octx.globalAlpha=.55; octx.fillRect(x0,y-h,Math.max(1,x1-x0),h); y-=h; } octx.globalAlpha=1; });
    if (S.hl){ octx.fillStyle='rgba(242,183,5,.9)'; const a=ox(S.hl[0]), b=ox(S.hl[1]); octx.fillRect(a,0,Math.max(2,b-a),3); }
    // Jahresmarken
    octx.font='10px Segoe UI,Arial'; octx.fillStyle='#8a94a5'; octx.textAlign='left';
    for(let y=dt(S.full[0]).getUTCFullYear();y<=dt(S.full[1]).getUTCFullYear();y++){ const px=ox(Math.round(Date.UTC(y,0,1)/DAY)); if(px<PADL||px>W-PADR) continue;
      octx.strokeStyle='#c9d0db'; octx.beginPath(); octx.moveTo(px+.5,0); octx.lineTo(px+.5,OVH); octx.stroke(); octx.fillText(y,px+3,11); }
    octx.restore();
    // Fenster
    const a=ox(view[0]), b=ox(view[1]);
    octx.fillStyle='rgba(31,39,51,.18)'; octx.fillRect(PADL,0,a-PADL,OVH); octx.fillRect(b,0,W-PADR-b,OVH);
    octx.strokeStyle='#2f6fdf'; octx.lineWidth=2; octx.strokeRect(a+1,1,Math.max(3,b-a-2),OVH-2); octx.lineWidth=1;
    if (ovBrush){ const p=Math.min(ovBrush.x0,ovBrush.x1), q=Math.max(ovBrush.x0,ovBrush.x1); octx.fillStyle='rgba(47,111,223,.2)'; octx.fillRect(p,0,q-p,OVH); }
  }

  function visibleCount(){ let c=0; const a=view[0], b=view[1]; S.series.forEach(s=>s.days.forEach((n,i)=>{ if(i+1>a&&i<b) c+=n; })); return c; }

  function drawBar(R){
    container.querySelectorAll('.bt-agg span').forEach(e=>e.classList.toggle('on',e.dataset.l===level));
    // Größenlegende: 1 / mittel / max (gerundet)
    const nice = v => { const p=Math.pow(10,Math.floor(Math.log10(v))); const m=v/p; return (m>=5?5:m>=2?2:1)*p; };
    const vals=[1]; const mid=nice(R.max/4); if(mid>1&&mid<R.max) vals.push(mid); const top=R.max>=10?nice(R.max):R.max; if(top>vals[vals.length-1]) vals.push(Math.min(top,R.max)>vals[vals.length-1]?Math.min(top,R.max):R.max);
    const rr=vals.map(v=>R(v)); const h=Math.ceil(2*Math.max(...rr))+2; let w=0; lctx.font='11px Segoe UI,Arial';
    vals.forEach((v,i)=>{ w+=2*rr[i]+6+lctx.measureText(v+(i===vals.length-1?' parts':'')).width+10; });
    legCv.width=w*dpr; legCv.height=h*dpr; legCv.style.width=w+'px'; legCv.style.height=h+'px'; lctx.setTransform(dpr,0,0,dpr,0,0);
    let px=0; lctx.font='11px Segoe UI,Arial'; lctx.textBaseline='middle';
    vals.forEach((v,i)=>{ const r=rr[i]; lctx.beginPath(); lctx.arc(px+r+1,h/2,r,0,Math.PI*2); lctx.fillStyle='rgba(107,118,134,.35)'; lctx.fill(); lctx.strokeStyle='#6b7686'; lctx.stroke();
      px+=2*r+6; lctx.fillStyle='#4a5565'; const lab=v+(i===vals.length-1?' parts':''); lctx.fillText(lab,px,h/2); px+=lctx.measureText(lab).width+10; });
    const a=Math.max(Math.ceil(view[0]),Math.round(S.dLo)), b=Math.min(Math.floor(view[1])-1,Math.round(S.dHi));
    $('.bt-vis').textContent = 'Visible: '+fmt(a)+' – '+fmt(b)+' · '+fmtN(visibleCount())+' parts';
    const isFull = Math.abs(view[0]-S.full[0])<.5 && Math.abs(view[1]-S.full[1])<.5;
    $('.bt-reset').disabled = isFull; $('.bt-reset').style.opacity = isFull ? 0.45 : 1;
  }

  function dayPairs(){
    const map = new Map();
    S.series.forEach((s) => s.days.forEach((n, i) => map.set(i, (map.get(i) || 0) + n)));
    return [...map.keys()].sort((a, b) => a - b).map((key) => [key, map.get(key)]);
  }
  function clampView(a,b){
    const fs=S.full[1]-S.full[0];
    const tight = trailingSpan(dayPairs(), Math.min(50, S.total || 50));
    const minDays = Math.min(fs, Math.max(1, tight.days));
    let span=Math.max(Math.min(b-a,fs),minDays);
    let c=(a+b)/2; a=c-span/2; b=c+span/2;
    if(a<S.full[0]){ b+=S.full[0]-a; a=S.full[0]; } if(b>S.full[1]){ a-=b-S.full[1]; b=S.full[1]; }
    view=[a,b];
  }
  function setView(a,b){ clampView(a,b); hideTip(); draw(); }

  // ---------- Tooltip ----------
  function describe(d){
    const e=d.e; let head;
    if (level==='day'){ head=WD[dt(e.start).getUTCDay()]+', '+fmt(e.start); }
    else if (level==='week'){ const w=isoWeek(e.start); head='W'+w.w+' '+w.y+' · '+fmtShort(e.start)+'–'+fmt(e.end-1); }
    else { const m=dt(e.start); head=MONL[m.getUTCMonth()]+' '+m.getUTCFullYear(); }
    return `<b>${fmtN(e.count)} ${e.count===1?'part':'parts'}</b> measured<br>${head}`+
      (S.series.length>1?`<br><span style="color:${d.s.color}">●</span> ${d.s.name}`:'')+
      '<br><span class="m">Click to select this part. Shift-click for a range.</span>';
  }
  function showTip(d){ tip.innerHTML=describe(d); tip.style.display='block';
    const tw=tip.offsetWidth, th=tip.offsetHeight; let lx=d.cx+d.r+8; if(lx+tw>W) lx=d.cx-d.r-8-tw;
    tip.style.left=lx+'px'; tip.style.top=Math.max(0,d.cy-th/2)+'px'; }
  function hideTip(){ tip.style.display='none'; }
  function hit(mx,my){ for(let k=drawn.length-1;k>=0;k--){ const d=drawn[k]; if((mx-d.cx)**2+(my-d.cy)**2<=(d.r+3)**2) return d; } return null; }

  // ---------- Interaktion Hauptansicht ----------
  let drag=null, brush=null, lastPick=null;
  const pos = (ev,el) => { const r=el.getBoundingClientRect(); return [ev.clientX-r.left, ev.clientY-r.top]; };
  cv.addEventListener('wheel', ev=>{ ev.preventDefault(); const [mx]=pos(ev,cv); const tc=t(mx);
    const f=Math.exp(ev.deltaY*0.0015); const a=tc-(tc-view[0])*f, b=tc+(view[1]-tc)*f;
    const fs=S.full[1]-S.full[0], ns=b-a;
    if (ns<o.minSpanDays){ const k=o.minSpanDays/ns; view=[tc-(tc-a)*k, tc+(b-tc)*k]; } else view=[a,b];
    if (ns>=fs) view=S.full.slice(); else clampView(view[0],view[1]);
    hideTip(); draw(); }, {passive:false});
  cv.addEventListener('mousedown', ev=>{ const [mx]=pos(ev,cv);
    if (ev.shiftKey){ brush={x0:mx,x1:mx}; main.classList.add('brush'); }
    else { drag={x:mx,v:view.slice(),moved:false}; main.classList.add('panning'); } ev.preventDefault(); });
  window.addEventListener('mousemove', ev=>{
    const [mx,my]=pos(ev,cv);
    if (brush){ brush.x1=Math.max(PADL,Math.min(W-PADR,mx)); draw(); return; }
    if (drag){ const dx=mx-drag.x; if(Math.abs(dx)>3) drag.moved=true; const sh=-dx/plotW()*(drag.v[1]-drag.v[0]);
      clampView(drag.v[0]+sh,drag.v[1]+sh); hideTip(); draw(); return; }
    if (ovDrag) return;
    if (ev.target!==cv){ hideTip(); return; }
    const d=hit(mx,my); if(d){ showTip(d); cv.style.cursor='pointer'; } else { hideTip(); cv.style.cursor=''; } });
  window.addEventListener('mouseup', ev=>{
    if (brush){ const a=Math.min(brush.x0,brush.x1), b=Math.max(brush.x0,brush.x1); brush=null; main.classList.remove('brush');
      if (b-a>6) setView(t(a),t(b)); else draw(); }
    if (drag){ const wasMoved=drag.moved; drag=null; main.classList.remove('panning');
      if(!wasMoved && ev.target===cv){ const [mx,my]=pos(ev,cv); const d=hit(mx,my);
        if(d && o.onSelect){
          const start = iso(Math.round(d.e.start));
          const end = iso(Math.max(Math.round(d.e.start), Math.round(d.e.end) - 1));
          if (ev.shiftKey && lastPick) {
            const from = lastPick < start ? lastPick : start;
            const to = lastPick > end ? lastPick : end;
            o.onSelect(from, to);
          } else {
            lastPick = start;
            o.onSelect(start, end);
          }
        } } }
    if (ovDrag){ if(ovDrag.mode==='brush'&&ovBrush){ const a=Math.min(ovBrush.x0,ovBrush.x1), b=Math.max(ovBrush.x0,ovBrush.x1);
        if(b-a>4) setView(ot(a),ot(b)); else { const c=ot(ovDrag.x0), s=view[1]-view[0]; setView(c-s/2,c+s/2); } }
      ovDrag=null; ovBrush=null; draw(); } });
  cv.addEventListener('dblclick', ()=>setView(S.full[0],S.full[1]));
  cv.addEventListener('mouseleave', ()=>{ if(!drag) hideTip(); });

  // ---------- Interaktion Übersicht ----------
  let ovDrag=null, ovBrush=null;
  ov.addEventListener('mousedown', ev=>{ const [mx]=pos(ev,ov); const a=ox(view[0]), b=ox(view[1]);
    if (mx>=a-3 && mx<=b+3 && b-a<plotW()-4) ovDrag={mode:'move',x0:mx,v:view.slice()};
    else { ovDrag={mode:'brush',x0:mx}; ovBrush={x0:mx,x1:mx}; } ev.preventDefault(); });
  window.addEventListener('mousemove', ev=>{ if(!ovDrag) return; const [mx]=pos(ev,ov);
    if (ovDrag.mode==='move'){ const sh=(mx-ovDrag.x0)/plotW()*(S.full[1]-S.full[0]); clampView(ovDrag.v[0]+sh,ovDrag.v[1]+sh); draw(); }
    else { ovBrush.x1=Math.max(PADL,Math.min(W-PADR,mx)); drawOverview(); } });

  $('.bt-reset').onclick = ()=>setView(S.full[0],S.full[1]);
  $('.bt-apply').onclick = ()=>{ if(!o.onApplyRange) return;
    const a=Math.max(Math.ceil(view[0]),Math.round(S.dLo)), b=Math.min(Math.floor(view[1])-1,Math.round(S.dHi));
    o.onApplyRange(iso(a), iso(b)); };

  new ResizeObserver(()=>draw()).observe(container);
  prepare(); draw();

  return {
    update(p){ const keep = p.keepView ? view.slice() : null; Object.assign(o,p); prepare();
      if (keep && keep[1] > S.full[0] && keep[0] < S.full[1]) clampView(keep[0], keep[1]); draw(); },
    setView(from,to){ setView(toIdx(from), toIdx(to)+1); },
    reset(){ setView(S.full[0],S.full[1]); },
    getView(){ return {from:iso(Math.ceil(view[0])), to:iso(Math.floor(view[1])-1)}; },
    showTipAtMax(){ if(!drawn.length) return; const d=drawn.reduce((a,b)=>b.e.count>a.e.count?b:a); showTip(d); }
  };
}
