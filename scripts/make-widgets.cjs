// Writes the premade widget library into resources/defaults/widget-library. Run: node scripts/make-widgets.cjs
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..', 'resources', 'defaults', 'widget-library')

const BASE_CSS = `:root{--text:#1f1f1f;--text-muted:#5f6368;--accent:#ad521c;--accent-text:#fff;--accent-soft:#fbefe8;--surface:#fff;--surface-2:#eef1f5;--border:#dadde3;--danger:#c0392b;--ok:#2f9e5b;--radius-small:6px;--font:'Segoe UI',system-ui,sans-serif}
*{box-sizing:border-box}html,body{margin:0;height:100%}body{font:13px/1.45 var(--font);color:var(--text);background:transparent;padding:12px 14px;overflow:hidden}
button,input,select,textarea{font:inherit;color:inherit}button{cursor:pointer}
.btn{border:1px solid var(--border);background:var(--surface);border-radius:999px;height:28px;padding:0 12px}.btn:hover{background:var(--surface-2)}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}
input,textarea,select{background:var(--surface-2);border:1px solid var(--border);border-radius:var(--radius-small);padding:5px 8px;outline:none}
input:focus,textarea:focus,select:focus{border-color:var(--accent)}
h3{margin:0 0 6px;font-size:13px;font-weight:600}.muted{color:var(--text-muted)}
::selection{background:var(--accent-soft)}`

// Theme tokens and saved data arrive from Prism; save() sends data back to be kept.
const BASE_JS = `let DATA=null;const save=(d)=>{DATA=d;parent.postMessage({type:'prism-save',data:d},'*')};
addEventListener('message',(e)=>{const d=e.data||{};if(d.type==='prism-theme'||d.type==='prism-init'){for(const [k,v] of Object.entries(d.tokens||{}))document.documentElement.style.setProperty('--'+k,v)}
if(d.type==='prism-init'&&!window.__init){window.__init=1;DATA=d.data;typeof init==='function'&&init(d.data)}});
setTimeout(()=>{if(!window.__init){window.__init=1;typeof init==='function'&&init(null)}},1500);`

const CHEVRON = (d) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`

const widgets = {
  clock: {
    meta: { title: 'Clock and date', description: 'The time and date in large type.', size: { w: 1, h: 2 } },
    css: `body{display:grid;place-items:center;text-align:center}.t{font-size:42px;font-weight:600;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.t b{color:var(--accent);font-weight:600}.d{color:var(--text-muted)}`,
    html: `<div><div class="t" id="t"></div><div class="d" id="d"></div></div>`,
    js: `function tick(){const n=new Date();const [h,m]=n.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}).split(':');t.innerHTML=h+'<b>:</b>'+m;d.textContent=n.toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'})}tick();setInterval(tick,5000)`
  },
  notes: {
    meta: { title: 'Notes', description: 'A sticky note that saves as you type.', size: { w: 1, h: 2 } },
    css: `body{display:flex;flex-direction:column;padding:10px}textarea{flex:1;resize:none;border:0;background:transparent;padding:2px;font-size:13.5px;line-height:1.5}`,
    html: `<textarea id="n" placeholder="Write anything…" aria-label="Notes"></textarea>`,
    js: `function init(d){n.value=(d&&d.text)||'';let t;n.addEventListener('input',()=>{clearTimeout(t);t=setTimeout(()=>save({text:n.value}),400)})}`
  },
  todo: {
    meta: { title: 'To-do list', description: 'Tasks with checkboxes. Clear finished ones in one click.', size: { w: 1, h: 3 } },
    css: `body{display:flex;flex-direction:column}form{display:flex;gap:6px;margin-bottom:8px}form input{flex:1;min-width:0}ul{list-style:none;margin:0;padding:0;overflow:auto;flex:1}li{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--border)}li.done span{text-decoration:line-through;color:var(--text-muted)}li span{flex:1}li button{border:0;background:none;color:var(--text-muted);opacity:0}li:hover button{opacity:1}input[type=checkbox]{accent-color:var(--accent);width:15px;height:15px}.foot{display:flex;justify-content:space-between;padding-top:6px;color:var(--text-muted);font-size:12px}.foot button{border:0;background:none;color:var(--accent)}`,
    html: `<form id="f"><input id="i" placeholder="Add a task" aria-label="New task"><button class="btn primary">Add</button></form><ul id="l"></ul><div class="foot"><span id="c"></span><button id="x">Clear done</button></div>`,
    js: `let items=[];function draw(){l.innerHTML='';items.forEach((it,k)=>{const li=document.createElement('li');li.className=it.done?'done':'';const cb=document.createElement('input');cb.type='checkbox';cb.checked=it.done;cb.onchange=()=>{it.done=cb.checked;save({items});draw()};const s=document.createElement('span');s.textContent=it.text;const del=document.createElement('button');del.textContent='Remove';del.onclick=()=>{items.splice(k,1);save({items});draw()};li.append(cb,s,del);l.append(li)});c.textContent=items.filter(i=>!i.done).length+' left'}
function init(d){items=(d&&d.items)||[];draw()}f.onsubmit=(e)=>{e.preventDefault();if(!i.value.trim())return;items.push({text:i.value.trim(),done:false});i.value='';save({items});draw()};x.onclick=()=>{items=items.filter(i=>!i.done);save({items});draw()}`
  },
  pomodoro: {
    meta: { title: 'Focus timer', description: 'A 25/5 Pomodoro timer with a progress ring.', size: { w: 1, h: 2 } },
    css: `body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px}.ring{position:relative;width:100px;height:100px}svg{transform:rotate(-90deg)}circle{fill:none;stroke-width:7}.bg{stroke:var(--surface-2)}.fg{stroke:var(--accent);stroke-linecap:round;transition:stroke-dashoffset .5s}.time{position:absolute;inset:0;display:grid;place-items:center;font-size:22px;font-weight:600;font-variant-numeric:tabular-nums}.row{display:flex;gap:6px}.mode{font-size:12px;color:var(--text-muted)}`,
    html: `<div class="mode" id="m">Focus</div><div class="ring"><svg width="100" height="100"><circle class="bg" cx="50" cy="50" r="44"/><circle class="fg" id="p" cx="50" cy="50" r="44" stroke-dasharray="276.5" stroke-dashoffset="0"/></svg><div class="time" id="t">25:00</div></div><div class="row"><button class="btn primary" id="go">Start</button><button class="btn" id="r">Reset</button></div>`,
    js: `const L={Focus:1500,Break:300};let mode='Focus',left=L.Focus,timer=null;function draw(){t.textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');p.style.strokeDashoffset=276.5*(1-left/L[mode]);m.textContent=mode}
go.onclick=()=>{if(timer){clearInterval(timer);timer=null;go.textContent='Start';return}go.textContent='Pause';timer=setInterval(()=>{left--;if(left<=0){mode=mode==='Focus'?'Break':'Focus';left=L[mode]}draw()},1000)};r.onclick=()=>{clearInterval(timer);timer=null;mode='Focus';left=L.Focus;go.textContent='Start';draw()};draw()`
  },
  calendar: {
    meta: { title: 'Calendar', description: 'This month at a glance, with today marked.', size: { w: 1, h: 3 } },
    css: `.head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}.head button{border:0;background:none;width:26px;height:26px;border-radius:50%;color:var(--text-muted);display:grid;place-items:center}.head button:hover{background:var(--surface-2)}.g{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center;font-variant-numeric:tabular-nums}.g span{padding:4px 0;border-radius:50%;font-size:12.5px}.g .w{color:var(--text-muted);font-size:11px}.g .o{color:transparent}.g .today{background:var(--accent);color:var(--accent-text);font-weight:600}`,
    html: `<div class="head"><button id="pv" aria-label="Previous month">${CHEVRON('M15 6l-6 6 6 6')}</button><h3 id="ti" style="margin:0"></h3><button id="nx" aria-label="Next month">${CHEVRON('M9 6l6 6-6 6')}</button></div><div class="g" id="g"></div>`,
    js: `let off=0;function draw(){const n=new Date();const d=new Date(n.getFullYear(),n.getMonth()+off,1);ti.textContent=d.toLocaleDateString([],{month:'long',year:'numeric'});g.innerHTML='';['S','M','T','W','T','F','S'].forEach(w=>g.insertAdjacentHTML('beforeend','<span class="w">'+w+'</span>'));for(let i=0;i<d.getDay();i++)g.insertAdjacentHTML('beforeend','<span class="o">.</span>');const days=new Date(d.getFullYear(),d.getMonth()+1,0).getDate();for(let k=1;k<=days;k++){const today=off===0&&k===n.getDate();g.insertAdjacentHTML('beforeend','<span class="'+(today?'today':'')+'">'+k+'</span>')}}pv.onclick=()=>{off--;draw()};nx.onclick=()=>{off++;draw()};draw()`
  },
  countdown: {
    meta: { title: 'Countdown', description: 'Days left until a date you pick.', size: { w: 1, h: 2 } },
    css: `body{display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:4px}.n{font-size:44px;font-weight:700;letter-spacing:-.03em;color:var(--accent);font-variant-numeric:tabular-nums;line-height:1}.l{color:var(--text-muted)}form{display:none;flex-direction:column;gap:6px;width:100%}form.on{display:flex}#e{border:0;background:none;color:var(--text-muted);font-size:12px;text-decoration:underline}`,
    html: `<div id="v"><div class="n" id="n">0</div><div class="l" id="l">Set a date</div></div><form id="f"><input id="nm" placeholder="What's happening?" aria-label="Event name"><input id="dt" type="date" aria-label="Date"><button class="btn primary">Save</button></form><button id="e">Change</button>`,
    js: `let ev=null;function draw(){if(!ev){f.classList.add('on');v.style.display='none';e.style.display='none';return}f.classList.remove('on');v.style.display='';e.style.display='';const days=Math.ceil((new Date(ev.date+'T00:00')-new Date().setHours(0,0,0,0))/864e5);n.textContent=Math.abs(days);l.textContent=(days>=0?(days===1?'day until ':'days until '):'days since ')+ev.name}
function init(d){ev=d&&d.date?d:null;draw()}f.onsubmit=(x)=>{x.preventDefault();if(!dt.value)return;ev={name:nm.value||'the big day',date:dt.value};save(ev);draw()};e.onclick=()=>{nm.value=ev?ev.name:'';dt.value=ev?ev.date:'';ev=null;draw()}`
  },
  'world-clock': {
    meta: { title: 'World clock', description: 'The time in four cities.', size: { w: 2, h: 1 } },
    css: `body{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;align-items:center}.c{text-align:center}.c b{display:block;font-size:20px;font-variant-numeric:tabular-nums}.c span{font-size:11.5px;color:var(--text-muted)}`,
    html: `<div id="w" style="display:contents"></div>`,
    js: `const Z=[['New York','America/New_York'],['London','Europe/London'],['Delhi','Asia/Kolkata'],['Tokyo','Asia/Tokyo']];function draw(){w.innerHTML=Z.map(([c,z])=>'<div class="c"><b>'+new Date().toLocaleTimeString([],{timeZone:z,hour:'numeric',minute:'2-digit'})+'</b><span>'+c+'</span></div>').join('')}draw();setInterval(draw,20000)`
  },
  quote: {
    meta: { title: 'Daily quote', description: 'A new line to think about each day.', size: { w: 2, h: 1 } },
    css: `body{display:flex;flex-direction:column;justify-content:center}q{font-size:15px;font-family:Georgia,'Palatino Linotype',serif;line-height:1.45}q::before,q::after{color:var(--accent)}.a{margin-top:4px;color:var(--text-muted);font-size:12px}`,
    html: `<q id="q"></q><div class="a" id="a"></div>`,
    js: `const Q=[['The best way to get started is to quit talking and begin doing.','Walt Disney'],['Simplicity is the ultimate sophistication.','Leonardo da Vinci'],['It always seems impossible until it is done.','Nelson Mandela'],['Well done is better than well said.','Benjamin Franklin'],['The only way to learn mathematics is to do mathematics.','Paul Halmos'],['Make it work, make it right, make it fast.','Kent Beck'],['Curiosity is the wick in the candle of learning.','William Arthur Ward'],['Nothing in life is to be feared, it is only to be understood.','Marie Curie'],['The secret of getting ahead is getting started.','Mark Twain'],['Tell me and I forget. Teach me and I remember. Involve me and I learn.','Benjamin Franklin']];const d=Math.floor(Date.now()/864e5)%Q.length;q.textContent=Q[d][0];a.textContent=Q[d][1]`
  },
  stopwatch: {
    meta: { title: 'Stopwatch', description: 'Start, stop, lap.', size: { w: 1, h: 2 } },
    css: `body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px}.t{font-size:30px;font-weight:600;font-variant-numeric:tabular-nums}.row{display:flex;gap:6px}ol{margin:0;padding-left:22px;max-height:40px;overflow:auto;font-size:12px;color:var(--text-muted);font-variant-numeric:tabular-nums;width:100%}`,
    html: `<div class="t" id="t">0:00.0</div><div class="row"><button class="btn primary" id="go">Start</button><button class="btn" id="lp">Lap</button><button class="btn" id="r">Reset</button></div><ol id="laps"></ol>`,
    js: `let start=0,acc=0,run=false,raf;const fmt=(ms)=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'.'+Math.floor(ms/100)%10;const now=()=>acc+(run?Date.now()-start:0);function loop(){t.textContent=fmt(now());raf=requestAnimationFrame(loop)}
go.onclick=()=>{if(run){acc=now();run=false;cancelAnimationFrame(raf);go.textContent='Start'}else{start=Date.now();run=true;loop();go.textContent='Stop'}};lp.onclick=()=>run&&laps.insertAdjacentHTML('afterbegin','<li>'+fmt(now())+'</li>');r.onclick=()=>{run=false;acc=0;cancelAnimationFrame(raf);t.textContent='0:00.0';laps.innerHTML='';go.textContent='Start'}`
  },
  calculator: {
    meta: { title: 'Calculator', description: 'Quick arithmetic, with keyboard support.', size: { w: 1, h: 3 } },
    css: `body{display:flex;flex-direction:column;gap:6px}.s{height:44px;display:flex;align-items:center;justify-content:flex-end;font-size:24px;font-weight:600;font-variant-numeric:tabular-nums;overflow:hidden;padding:0 6px;border-radius:var(--radius-small);background:var(--surface-2)}.k{flex:1;display:grid;grid-template-columns:repeat(4,1fr);gap:5px}.k button{border:1px solid var(--border);background:var(--surface);border-radius:var(--radius-small);font-size:15px}.k button:hover{background:var(--surface-2)}.k .op{color:var(--accent);font-weight:600}.k .eq{background:var(--accent);border-color:var(--accent);color:var(--accent-text)}`,
    html: `<div class="s" id="s">0</div><div class="k" id="k"></div>`,
    js: `let e='';const keys=['C','(',')','÷','7','8','9','×','4','5','6','−','1','2','3','+','0','.','Del','='];keys.forEach(x=>{const b=document.createElement('button');b.textContent=x;if('÷×−+()'.includes(x))b.className='op';if(x==='=')b.className='eq';b.onclick=()=>press(x);k.append(b)});
function calc(src){const t=src.replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-');if(!/^[\\d+\\-*/().\\s]*$/.test(t))return 'Error';try{const v=Function('"use strict";return ('+t+')')();return Number.isFinite(v)?String(+v.toFixed(10)):'Error'}catch(err){return 'Error'}}
function press(x){if(x==='C')e='';else if(x==='Del')e=e.slice(0,-1);else if(x==='=')e=calc(e);else e=(e==='Error'?'':e)+x;s.textContent=e||'0'}addEventListener('keydown',(ev)=>{const m={'*':'×','/':'÷','-':'−',Enter:'=',Backspace:'Del',Escape:'C'};const x=m[ev.key]||ev.key;if(keys.includes(x))press(x)})`
  },
  weather: {
    meta: { title: 'Weather', description: 'Current weather and the next three days, from Open-Meteo.', size: { w: 2, h: 2 } },
    css: `body{display:flex;flex-direction:column;gap:8px}.now{display:flex;align-items:center;gap:14px}.temp{font-size:40px;font-weight:600;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.desc b{display:block;font-size:14px}.desc span{color:var(--text-muted)}.days{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.day{padding:6px 8px;border-radius:var(--radius-small);background:var(--surface-2);font-variant-numeric:tabular-nums}.day b{display:block;font-size:12px;color:var(--text-muted);font-weight:500}form{display:flex;gap:6px}form input{flex:1}#ch{border:0;background:none;color:var(--text-muted);font-size:12px;text-decoration:underline;align-self:flex-start;padding:0}`,
    html: `<div id="v"></div><form id="f"><input id="city" placeholder="Your city" aria-label="City"><button class="btn primary">Show</button></form>`,
    js: `const W={0:'Clear',1:'Mostly clear',2:'Partly cloudy',3:'Cloudy',45:'Fog',48:'Fog',51:'Light drizzle',53:'Drizzle',55:'Drizzle',61:'Light rain',63:'Rain',65:'Heavy rain',71:'Light snow',73:'Snow',75:'Heavy snow',80:'Showers',81:'Showers',82:'Heavy showers',95:'Thunderstorm',96:'Thunderstorm',99:'Thunderstorm'};let place=null;
async function show(){if(!place){f.style.display='flex';v.innerHTML='';return}f.style.display='none';v.innerHTML='<span class="muted">Loading…</span>';try{const r=await fetch('https://api.open-meteo.com/v1/forecast?latitude='+place.lat+'&longitude='+place.lon+'&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=auto&forecast_days=4');const d=await r.json();const c=d.current;v.innerHTML='<div class="now"><div class="temp">'+Math.round(c.temperature_2m)+'°</div><div class="desc"><b>'+(W[c.weather_code]||'')+'</b><span>'+place.name+'</span></div></div><div class="days">'+[1,2,3].map(i=>'<div class="day"><b>'+new Date(d.daily.time[i]+'T12:00').toLocaleDateString([],{weekday:'short'})+'</b>'+Math.round(d.daily.temperature_2m_max[i])+'° / '+Math.round(d.daily.temperature_2m_min[i])+'° · '+(W[d.daily.weather_code[i]]||'')+'</div>').join('')+'</div><button id="ch">Change city</button>';document.getElementById('ch').onclick=()=>{place=null;show()}}catch(err){v.innerHTML='<span class="muted">Couldn’t load the weather. Check your connection.</span>'}}
function init(d){place=d&&d.lat?d:null;show()}f.onsubmit=async(e)=>{e.preventDefault();const q=city.value.trim();if(!q)return;const r=await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&name='+encodeURIComponent(q));const g=await r.json();const h=g.results&&g.results[0];if(!h){city.value='';city.placeholder='City not found';return}place={name:h.name,lat:h.latitude,lon:h.longitude};save(place);show()}`
  },
  habits: {
    meta: { title: 'Habit tracker', description: 'Tick off three daily habits; see your week.', size: { w: 2, h: 2 } },
    css: `table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th{font-weight:500;color:var(--text-muted);font-size:11.5px;padding-bottom:4px}td{text-align:center;padding:3px 0}td:first-child{text-align:left}td:first-child input{width:100%;background:transparent;border-color:transparent;padding:2px 4px}td:first-child input:hover{border-color:var(--border)}.d{width:22px;height:22px;border-radius:6px;border:1.5px solid var(--border);background:transparent;padding:0}.d.on{background:var(--accent);border-color:var(--accent)}`,
    html: `<table><thead><tr id="h"><th></th></tr></thead><tbody id="b"></tbody></table>`,
    js: `let st={names:['Exercise','Read 20 min','Drink water'],done:{}};const days=[...Array(7)].map((_,i)=>{const d=new Date();d.setDate(d.getDate()-6+i);return d.toISOString().slice(0,10)});days.forEach(d=>h.insertAdjacentHTML('beforeend','<th>'+new Date(d+'T12:00').toLocaleDateString([],{weekday:'narrow'})+'</th>'));
function draw(){b.innerHTML='';st.names.forEach((n,i)=>{const tr=document.createElement('tr');const td=document.createElement('td');const inp=document.createElement('input');inp.value=n;inp.setAttribute('aria-label','Habit '+(i+1));inp.onchange=()=>{st.names[i]=inp.value;save(st)};td.append(inp);tr.append(td);days.forEach(d=>{const c=document.createElement('td');const k=i+':'+d;const btn=document.createElement('button');btn.className='d'+(st.done[k]?' on':'');btn.setAttribute('aria-label',n+' on '+d);btn.onclick=()=>{st.done[k]=!st.done[k];save(st);draw()};c.append(btn);tr.append(c)});b.append(tr)})}function init(d){if(d&&d.names)st=d;draw()}`
  }
}

fs.rmSync(root, { recursive: true, force: true })
for (const [name, w] of Object.entries(widgets)) {
  const dir = path.join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'widget.json'), JSON.stringify(w.meta, null, 2) + '\n')
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>${w.meta.title}</title>\n<style>\n${BASE_CSS}\n${w.css}\n</style>\n</head>\n<body>\n${w.html}\n<script>\n${BASE_JS}\n${w.js}\n</script>\n</body>\n</html>\n`
  )
}
console.log('wrote', Object.keys(widgets).length, 'widgets')
