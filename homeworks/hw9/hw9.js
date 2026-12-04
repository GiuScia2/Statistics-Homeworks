/* Homework 09 — Poisson processes and quadratic least squares.
   No external JS libraries are required. */
(() => {
  'use strict';

  const $ = id => document.getElementById('hw9-' + id);
  const NS = 'http://www.w3.org/2000/svg';
  const colors = {blue:'#2563eb', green:'#059669', orange:'#ea8b18', gray:'#91a4bc'};
  const presets = {
    perfect: {
      description:'Symmetric nonlinear dependence: Pearson r = 0, yet y = x² fits exactly (quadratic R² = 1).',
      csv:'X,Y\n-3,9\n-2,4\n-1,1\n0,0\n1,1\n2,4\n3,9'
    },
    noisy: {
      description:'A synthetic nonlinear signal with measurement noise. The parabola explains more of the in-sample variation than the straight line.',
      csv:(()=>{
        const noise=[-1.4,0.4,-1.0,1.8,0.2,-0.8,0.5,1.4,-1.2,0.9,1.3];
        return 'X,Y\n'+noise.map((v,i)=>{const x=i-5;return `${x},${(2+0.6*x+0.45*x*x+v).toFixed(2)}`;}).join('\n');
      })()
    },
    linear: {
      description:'Exact straight-line relationship. The extra x² term is unnecessary: both R² values equal Pearson r² = 1.',
      csv:'X,Y\n-4,-5\n-3,-3\n-2,-1\n-1,1\n0,3\n1,5\n2,7\n3,9\n4,11'
    }
  };

  const sum = a => a.reduce((s,v)=>s+v,0);
  const mean = a => sum(a)/a.length;
  function stats(a) {
    const m=mean(a), variance=a.length>1 ? sum(a.map(x=>(x-m)*(x-m)))/(a.length-1):0;
    return {mean:m,sd:Math.sqrt(Math.max(0,variance))};
  }
  function fmt(x,d=4) {
    if (!Number.isFinite(x)) return 'undefined';
    if (Math.abs(x)<1e-11) x=0;
    if (x!==0 && (Math.abs(x)<0.0001 || Math.abs(x)>=1e7)) return x.toExponential(3);
    return Number(x.toFixed(d)).toLocaleString('en-US',{maximumFractionDigits:d});
  }
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const escapeCSVRow=(x,y)=>`${x},${y}`;
  const el=(name,attrs={},str)=>{
    const node=document.createElementNS(NS,name);
    Object.entries(attrs).forEach(([k,v])=>node.setAttribute(k,String(v)));
    if(str!==undefined) node.textContent=str;
    return node;
  };
  function seeded(seed) {
    let x=seed>>>0;
    return ()=>{x=(x+0x6d2b79f5)>>>0;let t=x;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
  }
  const exponential=(rng,lambda)=>-Math.log(1-rng())/lambda;
  const fact=n=>{let p=1;for(let i=2;i<=n;i++)p*=i;return p;};
  const expCDF=(t,lambda)=>t<=0?0:1-Math.exp(-lambda*t);
  const expPDF=(t,lambda)=>t<0?0:lambda*Math.exp(-lambda*t);
  function erlangCDF(t,k,lambda) {
    if(t<=0)return 0;
    const u=lambda*t;
    let term=1,series=1;
    for(let j=1;j<k;j++){term*=u/j;series+=term;}
    return clamp(1-Math.exp(-u)*series,0,1);
  }
  const erlangPDF=(t,k,lambda)=>t<=0?(k===1?lambda:0):Math.exp(k*Math.log(lambda)+(k-1)*Math.log(t)-lambda*t-Math.log(fact(k-1)));

  function simulatePoisson({lambda,horizon,runs,k,seed}) {
    if(!(Number.isFinite(lambda)&&lambda>=0.1&&lambda<=15))throw Error('Choose a rate λ between 0.1 and 15.');
    if(!(Number.isInteger(horizon)&&horizon>=2&&horizon<=150))throw Error('Horizon T must be an integer from 2 to 150.');
    if(!(Number.isInteger(runs)&&runs>=100&&runs<=6000))throw Error('Independent runs M must be between 100 and 6000.');
    if(!(Number.isInteger(k)&&k>=1&&k<=12))throw Error('Arrival index k must be an integer between 1 and 12.');
    if(!(Number.isInteger(seed)&&seed>=0&&seed<=4294967295))throw Error('Seed must be an integer between 0 and 4,294,967,295.');
    const rng=seeded(seed);
    const times=[],gaps=[],arrivals=[];
    let t=0;
    for(let attempts=0;attempts<5000;attempts++){
      t+=exponential(rng,lambda);
      if(t>horizon)break;
      times.push(t);
    }
    for(let m=0;m<runs;m++){
      let a=0;
      for(let j=0;j<k;j++){
        const w=exponential(rng,lambda);
        gaps.push(w); a+=w;
      }
      arrivals.push(a);
    }
    return {lambda,horizon,runs,k,seed,times,gaps,arrivals};
  }

  function parsePairs(csv) {
    const lines=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(lines.length<5||lines.length>501)throw Error('Use 4 to 500 observations and a header row.');
    if(lines[0].split(',').length!==2)throw Error('CSV header must have two columns (X,Y).');
    const pairs=[];
    for(let i=1;i<lines.length;i++){
      const p=lines[i].split(',').map(s=>s.trim());
      if(p.length!==2||p.some(s=>!s))throw Error(`CSV row ${i+1}: expected two numeric values.`);
      const x=Number(p[0]),y=Number(p[1]);
      if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>1e8||Math.abs(y)>1e10)throw Error(`CSV row ${i+1}: both values must be finite and in the supported numeric range.`);
      pairs.push([x,y]);
    }
    if(new Set(pairs.map(p=>p[0])).size<3)throw Error('Quadratic least squares needs at least three distinct X-values.');
    return pairs;
  }

  function fitQuadratic(pairs) {
    if(!Array.isArray(pairs)||pairs.length<4||pairs.length>500)throw Error('Use 4 to 500 data pairs.');
    const n=pairs.length, xs=pairs.map(v=>v[0]),ys=pairs.map(v=>v[1]);
    const mx=mean(xs), my=mean(ys);
    const centered=xs.map(x=>x-mx);
    const sxx=sum(centered.map(x=>x*x));
    if(!(sxx>1e-18))throw Error('X values have insufficient variation.');
    const scale=Math.sqrt(sxx/n),z=centered.map(x=>x/scale);
    const sz2=sum(z.map(v=>v*v));
    const q=z.map(x=>x*x),mq=mean(q);
    const zq=sum(z.map((v,i)=>v*(q[i]-mq)))/sz2;
    const u=q.map((v,i)=>v-mq-zq*z[i]);
    const su2=sum(u.map(v=>v*v));
    if(!(su2>1e-10*n))throw Error('Quadratic regression is ill-conditioned: X values do not support an independent quadratic term.');
    const dy=ys.map(y=>y-my),sst=sum(dy.map(v=>v*v));
    if(!(sst>1e-19*Math.max(1,my*my)))throw Error('Y is constant (or nearly constant): Pearson r and centered R² are undefined.');
    const bz=sum(z.map((v,i)=>v*dy[i]))/sz2;
    const cu=sum(u.map((v,i)=>v*dy[i]))/su2;
    const lin=xs.map((_,i)=>my+bz*z[i]);
    const quad=xs.map((_,i)=>lin[i]+cu*u[i]);
    const sseLin=sum(ys.map((y,i)=>(y-lin[i])**2));
    const sseQuad=sum(ys.map((y,i)=>(y-quad[i])**2));
    if(sseQuad>sseLin+1e-8*Math.max(1,sst))throw Error('Numerical instability: quadratic SSE exceeded linear SSE.');
    const r=clamp(bz*Math.sqrt(sz2/sst),-1,1);
    const r2lin=clamp(1-sseLin/sst,0,1);
    const r2quad=clamp(1-sseQuad/sst,0,1);
    const Bz=bz-cu*zq,Az=my-cu*mq,Cz=cu;
    const c=Cz/(scale*scale),b=Bz/scale-2*c*mx,a=Az-Bz*mx/scale+c*mx*mx;
    const bLin=bz/scale,aLin=my-bLin*mx;
    const predict=x=>{const zz=(x-mx)/scale;return Az+Bz*zz+Cz*zz*zz;};
    const predictLin=x=>aLin+bLin*x;
    return {n,xs,ys,lin,quad,r,r2lin,r2quad,sst,sseLin,sseQuad,delta:r2quad-r2lin,
            a,b,c,aLin,bLin,predict,predictLin,muX:mx,muY:my,extraCoefficient:cu};
  }

  // Pure math utilities for test runners.
  if(typeof module!=='undefined'&&module.exports)module.exports={simulatePoisson,fitQuadratic,parsePairs,erlangCDF,erlangPDF,expCDF,expPDF};
  if(typeof document==='undefined')return;

  function axes(svg,{maxX,maxY,width=900,height=340,xLabel='',yLabel=''}) {
    const m={left:62,right:22,top:25,bottom:56};
    const w=width-m.left-m.right,h=height-m.top-m.bottom;
    const x=v=>m.left+(v/maxX)*w;
    const y=v=>m.top+h-(v/maxY)*h;
    for(let i=0;i<=5;i++){
      const xv=maxX*i/5,yv=maxY*i/5;
      const vline=el('line',{x1:x(xv),y1:y(0),x2:x(xv),y2:m.top,class:'hw9-gridline'});
      const hline=el('line',{x1:m.left,y1:y(yv),x2:x(maxX),y2:y(yv),class:'hw9-gridline'});
      svg.append(vline,hline);
      svg.append(el('text',{x:x(xv),y:y(0)+22,'text-anchor':'middle'},fmt(xv,2)));
      svg.append(el('text',{x:m.left-9,y:y(yv)+4,'text-anchor':'end'},fmt(yv,2)));
    }
    svg.append(el('line',{x1:m.left,y1:y(0),x2:x(maxX),y2:y(0),class:'hw9-axis'}));
    svg.append(el('line',{x1:m.left,y1:y(0),x2:m.left,y2:m.top,class:'hw9-axis'}));
    svg.append(el('text',{x:m.left+w/2,y:height-10,'text-anchor':'middle'},xLabel));
    svg.append(el('text',{x:14,y:16},yLabel));
    return {x,y,m,w,h};
  }
  function createPlot(target,ariaLabel,plotHeight=340) {
    const svg=el('svg',{viewBox:`0 0 900 ${plotHeight}`,role:'img','aria-label':ariaLabel});
    target.replaceChildren(svg);
    return svg;
  }
  const linePath=pts=>pts.map(([x,y],i)=>`${i?'L':'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  function plotLine(svg,pts,color,extra=''){
    svg.append(el('path',{d:linePath(pts),stroke:color,pathLength:1,class:'hw9-svg-line '+extra}));
  }
  function legend(svg,labels){
    let x=580;
    labels.forEach(([label,color],i)=>{
      svg.append(el('line',{x1:x,y1:16,x2:x+20,y2:16,stroke:color,'stroke-width':3}));
      svg.append(el('text',{x:x+25,y:20},label));
      x+=label.length*6.4+50;
    });
  }
  function drawTimeline(target,result) {
    const {times,horizon,lambda}=result;
    const maxY=Math.max(2,times.length,lambda*horizon)*1.13;
    const svg=createPlot(target,'One simulated Poisson counting trajectory and expected count');
    const {x,y}=axes(svg,{maxX:horizon,maxY,xLabel:'Time',yLabel:'Number of events'});
    const steps=[[0,0]];
    times.forEach((v,i)=>{steps.push([v,i],[v,i+1]);});
    steps.push([horizon,times.length]);
    plotLine(svg,steps.map(([a,b])=>[x(a),y(b)]),colors.blue);
    plotLine(svg,[[x(0),y(0)],[x(horizon),y(lambda*horizon)]],colors.orange,'hw9-delayed');
    legend(svg,[['Trajectory',colors.blue],['λt',colors.orange]]);
  }
  function empiricalKS(sorted,F){
    let max=0;
    for(let i=0;i<sorted.length;i++){
      const c=clamp(F(sorted[i]),0,1);
      max=Math.max(max,Math.abs(c-i/sorted.length),Math.abs((i+1)/sorted.length-c));
    }
    return max;
  }
  function upperDisplay(sorted,thMean,thSD) {
    const idx=Math.min(sorted.length-1,Math.floor(sorted.length*.99));
    return Math.max(.001,sorted[idx]*1.17,thMean+2.6*thSD);
  }
  function drawHistogram(target,values,pdf,limit,desc) {
    const bins=30,n=values.length,counts=new Array(bins).fill(0);
    values.forEach(v=>{if(v>=0&&v<=limit){counts[Math.min(bins-1,Math.floor(v/limit*bins))]++;}});
    const width=limit/bins;
    const maxHist=Math.max(...counts.map(c=>c/(n*width)));
    let maxPDF=0;
    for(let i=0;i<=320;i++){maxPDF=Math.max(maxPDF,pdf(limit*i/320));}
    const maxY=Math.max(maxPDF,maxHist,0.001)*1.17;
    const svg=createPlot(target,desc);
    const {x,y}=axes(svg,{maxX:limit,maxY,xLabel:'Time',yLabel:'Probability density'});
    counts.forEach((c,j)=>{
      const value=c/(n*width),left=x(j*width),right=x((j+1)*width);
      const bar=el('rect',{x:left+1,y:y(value),width:Math.max(1,right-left-2),height:Math.max(0,y(0)-y(value)),fill:colors.blue,opacity:0.72,class:'hw9-hist-bar'});
      bar.setAttribute('style',`animation-delay:${Math.min(450,j*13)}ms`);
      svg.append(bar);
    });
    const pts=[];for(let i=0;i<=260;i++){const t=limit*i/260;pts.push([x(t),y(pdf(t))]);}
    plotLine(svg,pts,colors.orange,'hw9-delayed');
    legend(svg,[['Empirical',colors.blue],['Theoretical',colors.orange]]);
  }
  function drawCDF(target,sorted,cdf,limit,desc) {
    const svg=createPlot(target,desc);
    const {x,y}=axes(svg,{maxX:limit,maxY:1.04,xLabel:'Time',yLabel:'Cumulative probability'});
    const actual=[[x(0),y(0)]];
    const step=Math.max(1,Math.ceil(sorted.length/320));
    for(let i=0;i<sorted.length;i+=step){const t=sorted[i];if(t>limit)break;actual.push([x(t),y((i+1)/sorted.length)]);}
    const last=Math.min(1,sorted.filter(v=>v<=limit).length/sorted.length);
    actual.push([x(limit),y(last)]);
    plotLine(svg,actual,colors.blue);
    const pts=[];for(let i=0;i<=260;i++){const t=i*limit/260;pts.push([x(t),y(cdf(t))]);}
    plotLine(svg,pts,colors.orange,'hw9-delayed');
    legend(svg,[['ECDF',colors.blue],['Theory',colors.orange]]);
  }
  function metrics(target,list){
    target.replaceChildren(...list.map(([name,value])=>{
      const card=document.createElement('div');const a=document.createElement('span');a.textContent=name;
      const b=document.createElement('strong');b.textContent=value;
      card.append(a,b);return card;
    }));
  }
  function renderPoisson(res){
    const {lambda,horizon,runs,k,gaps,arrivals,times}=res;
    const sw=[...gaps].sort((a,b)=>a-b),sa=[...arrivals].sort((a,b)=>a-b);
    const sg=stats(gaps),st=stats(arrivals);
    const dG=empiricalKS(sw,t=>expCDF(t,lambda));
    const dT=empiricalKS(sa,t=>erlangCDF(t,k,lambda));
    $('poisson-results').hidden=false;
    metrics($('count-stats'),[['Observed count N(T)',String(times.length)],['Expected count λT',fmt(lambda*horizon,2)],['Observed rate N(T)/T',fmt(times.length/horizon)],['Simulation seed',String(res.seed)]]);
    metrics($('gap-stats'),[['Empirical mean',fmt(sg.mean)],['Theoretical 1/λ',fmt(1/lambda)],['Empirical SD',fmt(sg.sd)],['ECDF max discrepancy',fmt(dG)]]);
    metrics($('arrival-stats'),[[`Empirical E[T${k}]`,fmt(st.mean)],[`Theoretical k/λ`,fmt(k/lambda)],['Empirical SD',fmt(st.sd)],['ECDF max discrepancy',fmt(dT)]]);
    drawTimeline($('timeline'),res);
    const limitW=upperDisplay(sw,1/lambda,1/lambda);
    const limitT=upperDisplay(sa,k/lambda,Math.sqrt(k)/lambda);
    drawHistogram($('gap-hist'),sw,t=>expPDF(t,lambda),limitW,'Histogram and exponential PDF');
    drawCDF($('gap-cdf'),sw,t=>expCDF(t,lambda),limitW,'Empirical and exponential CDF');
    drawHistogram($('arrival-hist'),sa,t=>erlangPDF(t,k,lambda),limitT,'Histogram and Erlang PDF');
    drawCDF($('arrival-cdf'),sa,t=>erlangCDF(t,k,lambda),limitT,'Empirical and Erlang CDF');
    $('poisson-comment').textContent=`Simulated ${runs.toLocaleString('en-US')} independent runs with ${k} gaps each: ${gaps.length.toLocaleString('en-US')} interarrival observations and ${runs.toLocaleString('en-US')} observations of T${k}. The maximum ECDF discrepancies (${fmt(dG)} and ${fmt(dT)}) are descriptive goodness-of-fit measures, not p-values. Increasing M usually improves agreement, although not monotonically for every seed.`;
  }

  function setPreset(key){
    if(presets[key]){$('csv').value=presets[key].csv;$('preset-description').textContent=presets[key].description;}
    else{$('preset-description').textContent='Custom dataset: enter your own numeric X,Y pairs. Keep an intercept in both models for a valid comparison.';}
    $('reg-results').hidden=true;$('reg-status').textContent='';$('reg-status').classList.remove('hw9-error');
  }
  function signedExpression(a,b,c){
    const s=v=>v<0?'− '+fmt(-v,5):'+ '+fmt(v,5);
    return `${fmt(a,5)} ${s(b)}·x ${c===undefined?'':s(c)+'·x²'}`;
  }
  function renderRegPlot(result){
    const {xs,ys,lin,quad}=result;
    const minX=Math.min(...xs),maxX=Math.max(...xs),rangeX=Math.max(1e-7,maxX-minX);
    const xl=minX-rangeX*.07,xr=maxX+rangeX*.07;
    let minY=Math.min(...ys,...lin,...quad),maxY=Math.max(...ys,...lin,...quad);
    for(let i=0;i<=160;i++){const x=xl+(xr-xl)*i/160;minY=Math.min(minY,result.predict(x),result.predictLin(x));maxY=Math.max(maxY,result.predict(x),result.predictLin(x));}
    const pad=Math.max((maxY-minY)*.14,.6);minY-=pad;maxY+=pad;
    const svg=createPlot($('reg-plot'),'Scatterplot with both fitted models');
    const M={left:70,right:24,top:35,bottom:56},W=900,H=340;
    const x=p=>M.left+(p-xl)/(xr-xl)*(W-M.left-M.right);
    const y=p=>M.top+(maxY-p)/(maxY-minY)*(H-M.top-M.bottom);
    for(let i=0;i<=5;i++){
      let xx=xl+(xr-xl)*i/5, yy=minY+(maxY-minY)*i/5;
      svg.append(el('line',{x1:x(xx),y1:y(minY),x2:x(xx),y2:y(maxY),class:'hw9-gridline'}));
      svg.append(el('line',{x1:x(xl),y1:y(yy),x2:x(xr),y2:y(yy),class:'hw9-gridline'}));
      svg.append(el('text',{x:x(xx),y:y(minY)+23,'text-anchor':'middle'},fmt(xx,2)));
      svg.append(el('text',{x:x(xl)-10,y:y(yy)+4,'text-anchor':'end'},fmt(yy,2)));
    }
    svg.append(el('text',{x:450,y:325,'text-anchor':'middle'},'X'));
    svg.append(el('text',{x:15,y:18},'Y'));
    const linPts=[],quadPts=[];
    for(let i=0;i<=200;i++){const xx=xl+(xr-xl)*i/200;linPts.push([x(xx),y(result.predictLin(xx))]);quadPts.push([x(xx),y(result.predict(xx))]);}
    plotLine(svg,linPts,colors.orange);
    plotLine(svg,quadPts,colors.green,'hw9-delayed');
    xs.forEach((xx,i)=>{
      const circle=el('circle',{cx:x(xx),cy:y(ys[i]),r:5.4,fill:colors.blue,stroke:'#fff','stroke-width':1.4,class:'hw9-point'});
      circle.setAttribute('style',`animation-delay:${Math.min(i*22,450)}ms`);
      circle.append(el('title',{},`X=${fmt(xx,3)}, Y=${fmt(ys[i],3)}`));
      svg.append(circle);
    });
  }
  function renderRegression(d){
    $('reg-results').hidden=false;
    metrics($('reg-stats'),[['Observations',String(d.n)],['Pearson r',fmt(d.r,6)],['Linear R²',fmt(d.r2lin,6)],['Quadratic R²',fmt(d.r2quad,6)]]);
    $('linear-eq').textContent='ŷ = '+signedExpression(d.aLin,d.bLin);
    $('quadratic-eq').textContent='ŷ = '+signedExpression(d.a,d.b,d.c);
    $('linear-sse').textContent='SSE = '+fmt(d.sseLin,6);
    $('quadratic-sse').textContent='SSE = '+fmt(d.sseQuad,6);
    renderRegPlot(d);
    const notes=d.delta<1e-10
      ?'The quadratic term produces no meaningful in-sample improvement here. Both models explain essentially the same fraction of variation.'
      :`Adding x² increases the in-sample coefficient of determination by ${fmt(d.delta,6)}. This captures nonlinear structure absent from a straight-line model; it does not by itself prove a better predictive model.`;
    $('reg-comment').textContent=notes;
    metrics($('verify'),[['Pearson r²',fmt(d.r*d.r,7)],['Linear R²',fmt(d.r2lin,7)],['Quadratic R²',fmt(d.r2quad,7)],['R² gain',fmt(d.delta,7)]]);
    $('verify-statement').textContent=
      Math.abs(d.r2quad-d.r*d.r)<1e-9
        ?'Verification: the fitted quadratic term contributes zero (or numerically negligible) additional explanatory power. Hence quadratic R² equals r² for this sample.'
        :'Verification: quadratic R² differs from Pearson r² because the x² predictor explains residual variation beyond the straight line. The linear identity R² = r² still holds.';
    const body=$('reg-rows');body.replaceChildren();
    for(let i=0;i<Math.min(d.n,12);i++){
      const tr=document.createElement('tr');
      [i+1,fmt(d.xs[i],4),fmt(d.ys[i],4),fmt(d.lin[i],4),fmt(d.quad[i],4),fmt(d.ys[i]-d.quad[i],4)].forEach(value=>{const td=document.createElement('td');td.textContent=value;tr.append(td);});body.append(tr);
    }
    $('reg-rows-note').textContent=d.n>12?`Showing 12 of ${d.n} observations.`:`Showing all ${d.n} observations.`;
  }

  $('poisson-form').addEventListener('submit',e=>{
    e.preventDefault();$('poisson-status').classList.remove('hw9-error');
    try{
      const result=simulatePoisson({lambda:Number($('rate').value),horizon:Number($('horizon').value),runs:Number($('runs').value),k:Number($('order').value),seed:Number($('seed').value)});
      renderPoisson(result);
      $('poisson-status').textContent=`Simulation complete: ${result.runs.toLocaleString('en-US')} independent runs.`;
    }catch(err){$('poisson-results').hidden=true;$('poisson-status').classList.add('hw9-error');$('poisson-status').textContent=err.message;}
  });
  ['rate','horizon','runs','order','seed'].forEach(id=>$(id).addEventListener('input',()=>{$('poisson-results').hidden=true;$('poisson-status').textContent='';}));
  $('preset').addEventListener('change',()=>setPreset($('preset').value));
  $('csv').addEventListener('input',()=>{$('preset').value='custom';setPreset('custom');});
  $('reg-form').addEventListener('submit',e=>{
    e.preventDefault();$('reg-status').classList.remove('hw9-error');
    try{const d=fitQuadratic(parsePairs($('csv').value));renderRegression(d);$('reg-status').textContent=`Regression computed for ${d.n} observations.`;}
    catch(err){$('reg-results').hidden=true;$('reg-status').classList.add('hw9-error');$('reg-status').textContent=err.message;}
  });
  $('download').addEventListener('click',()=>{
    const blob=new Blob([$('csv').value],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='homework9-regression-data.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  setPreset('perfect');
})();
