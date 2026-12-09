import './style.css';
import { createScene } from './scene.js';
import { createSimulationEngine } from './simulation.js';

const layers = [
  ['01', 'Spatial Environment Engine', 'Creates a compact house layout and selected-room context.', 'Mode + selected room', 'Spatial context'],
  ['02', 'Electrical Topology Engine', 'Provides conceptual system context; no physical topology or wiring paths are drawn.', 'Spatial context', 'Concept labels'],
  ['03', 'Virtual Sensor Engine', 'Generates deterministic, bounded software readings.', 'Scenario + shared clock', 'Current + ambient inputs'],
  ['04', 'Environmental Compensation', 'Carries ambient temperature and humidity as model context.', 'Ambient + humidity', 'Compensation context'],
  ['05', 'Physics Engine', 'Models expected temperature and first-order thermal inertia.', 'Current + environment', 'Expected + actual °C'],
  ['06', 'Baseline Learning', 'Builds a rolling healthy reference and excludes the anomaly.', 'Healthy residual history', 'Baseline mean + deviation'],
  ['07', 'Temperature Comparison / Residual', 'Compares virtual actual and expected temperature.', 'Actual + expected °C', 'Residual °C'],
  ['08', 'Statistical Deviation / Z-score', 'Scores residual deviation against its healthy reference.', 'Residual + baseline', 'Unitless Z-score'],
  ['09', 'Alert Decision Engine', 'Requires residual Z-score > 3 for seven continuous virtual minutes.', 'Z-score + persistence', 'Normal / Watch / Warning / Alert'],
  ['10', 'Response and Visualization', 'Updates scene indicators, OLED, status, graphs and timeline from shared state.', 'Shared state + alert', 'Synchronized visual response'],
  ['11', 'Research and Evidence Engine', 'Documents software outcomes, sources and methods.', 'Model output + cited sources', 'Research record'],
];

const state={minutes:0,running:false,speed:1,scenario:'anomaly',last:performance.now(),mode:'project',deviceView:'closed',sensorVariant:'ct',selectedDeviceComponent:'esp32'};
const $=(id)=>document.getElementById(id);
const els={
  scene:$('scene'),sceneHost:$('scene-host'),sceneTitle:$('scene-title'),sceneSubtitle:$('scene-subtitle'),sceneCaption:$('scene-caption'),
  roomPanel:$('room-panel'),fpHint:$('first-person-hint'),timeline:$('timeline'),simTime:$('sim-time'),play:$('play'),step:$('step'),back:$('back'),reset:$('reset'),speed:$('speed'),scenario:$('scenario'),
  current:$('current'),temperature:$('temperature'),expected:$('expected-temperature'),ambient:$('ambient'),humidity:$('humidity-value'),voltage:$('voltage'),leakage:$('leakage'),riskScore:$('risk-score'),riskPill:$('risk-pill'),riskLabel:$('risk-label'),statusIcon:$('status-icon'),alert:$('alert-text'),
  graphTime:$('graph-time'),graphCurrent:$('graph-current'),graphTemperature:$('graph-temperature'),graphZ:$('graph-zscore'),graphRisk:$('graph-risk'),eventList:$('event-list'),result:$('result-outcome'),
  voltageAnalysis:$('voltage-analysis'),oledCurrent:$('oled-current'),oledTemp:$('oled-temp'),oledExpected:$('oled-expected'),oledAmbient:$('oled-ambient'),oledZ:$('oled-z'),oledStatus:$('oled-status'),
};

const architecture=$('architecture-grid');
architecture.innerHTML=layers.map(([n,title,copy,input,output],i)=>`<article class="layer-card"><b>${n}</b><div><strong>${title}</strong><p>${copy}</p><small class="layer-io"><b>IN</b> ${input}<br /><b>OUT</b> ${output}</small><small class="layer-flow">${i<layers.length-1?`DATA → LAYER ${layers[i+1][0]}`:'FINAL · RESEARCH EVIDENCE'}</small></div></article>`).join('');
const viewer=createScene(els.scene);
const simulation=createSimulationEngine();
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const fmt=(m)=>{const x=Math.round(m);return `${String(Math.floor(x/60)).padStart(2,'0')}:${String(x%60).padStart(2,'0')}`;};
const unit=(value,suffix)=>`${value}<small>${suffix}</small>`;
const componentDescriptions={
  switchboard:['Concept switchboard panel','Separate sealed-panel representation with generic breaker shapes. Current and joint-temperature sensor concepts are mounted here, outside the compact AGNITRA enclosure. No conductor, live wiring or real sensor input is depicted.'],
  esp32:['ESP32 development board','Independent controller-board mesh with processor, antenna region, USB shell and pin details. Concept geometry only.'],
  'current-sensor':['Current sensor representation',''],
  ds18b20:['DS18B20 switchboard probe','Separate probe representation mounted on the conceptual switchboard panel. Its visual indicator follows the shared simulated joint temperature.'],
  dht22:['DHT22 ambient sensor','Perforated sensor housing and board representation. Its visual indicator follows the shared simulated ambient conditions.'],
  relay:['5V relay module','Separate relay package, terminal block and board. It is a visual concept only and never switches a real circuit.'],
  buzzer:['Piezo buzzer · optional sound','The visual ring follows the shared warning/alert state. Run the fault demo to hear warning/alert beeps, or enable sound manually.'],
  leds:['Green, yellow and red indicators','Three separate LED meshes. Their active color is derived only from the shared simulation alert state.'],
  oled:['0.96-inch OLED module','Independent display mesh. Current, actual and expected temperature, ambient temperature, Z-score and status mirror the shared simulation state.'],
  power:['5V USB adapter representation','Separate USB output and housing concept. It has no mains pins or physical power connection.'],
  base:['Enclosure base','Separate base mesh with floor, side walls, internal mounting bosses and fastener details.'],
  lid:['Removable transparent lid','Separate clear cover with perimeter frame and corner fixings. It lifts away in open and exploded views.'],
};
const buzzerButton=$('buzzer-toggle');
const buzzerStatus=$('buzzer-status');
let audioContext=null;
let buzzerEnabled=false;
let buzzerTimer=null;
let buzzerPattern=null;
function playBuzzerPulse(){
  if(!buzzerEnabled||!audioContext||audioContext.state!=='running')return;
  const now=audioContext.currentTime;
  const oscillator=audioContext.createOscillator();
  const gain=audioContext.createGain();
  oscillator.type='square';
  oscillator.frequency.setValueAtTime(1900,now);
  gain.gain.setValueAtTime(0.0001,now);
  gain.gain.exponentialRampToValueAtTime(0.08,now+0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001,now+0.18);
  oscillator.connect(gain);gain.connect(audioContext.destination);
  oscillator.start(now);oscillator.stop(now+0.19);
}
function stopBuzzer(){
  if(buzzerTimer!==null)window.clearInterval(buzzerTimer);
  buzzerTimer=null;buzzerPattern=null;
}
function syncBuzzer(alertState){
  if(!buzzerEnabled){
    stopBuzzer();buzzerStatus.textContent='Muted · run fault demo or enable sound for alerts';return;
  }
  const pattern=alertState==='alert'?'alert':alertState==='warning'?'warning':null;
  if(!pattern){
    stopBuzzer();buzzerStatus.textContent='Sound enabled · quiet until a warning';return;
  }
  if(buzzerPattern===pattern&&buzzerTimer!==null)return;
  stopBuzzer();buzzerPattern=pattern;
  buzzerStatus.textContent=pattern==='alert'?'Buzzer active · simulated alert':'Buzzer active · simulated warning';
  playBuzzerPulse();
  buzzerTimer=window.setInterval(playBuzzerPulse,pattern==='alert'?750:1350);
}
async function enableBuzzer(){
  const AudioContextConstructor=window.AudioContext||window.webkitAudioContext;
  if(!AudioContextConstructor){
    buzzerStatus.textContent='Audio is not supported in this browser; visual alerts still work.';
    buzzerButton.disabled=true;
    console.error('AGNITRA buzzer audio is unavailable: Web Audio is not supported.');
    return;
  }
  try{
    audioContext??=new AudioContextConstructor();
    await audioContext.resume();
    if(audioContext.state!=='running')throw new Error('The browser did not start its audio output.');
    buzzerEnabled=true;buzzerButton.textContent='Mute buzzer';buzzerButton.setAttribute('aria-pressed','true');
    const data=simulation.at(state.minutes,state.scenario);
    if(data.alertState==='warning'||data.alertState==='alert')syncBuzzer(data.alertState);
    else{buzzerStatus.textContent='Sound enabled · quiet until a warning';playBuzzerPulse();}
  }catch(error){
    buzzerEnabled=false;buzzerButton.textContent='Enable buzzer sound';buzzerButton.setAttribute('aria-pressed','false');
    buzzerStatus.textContent=`Could not enable buzzer audio: ${error.message}`;
    console.error('AGNITRA buzzer audio could not be enabled.',error);
  }
}
buzzerButton.addEventListener('click',()=>{
  if(!buzzerEnabled){enableBuzzer();return;}
  buzzerEnabled=false;stopBuzzer();buzzerButton.textContent='Enable buzzer sound';buzzerButton.setAttribute('aria-pressed','false');
  buzzerStatus.textContent='Muted · visual alerts remain active';
});
window.addEventListener('beforeunload',()=>{
  stopBuzzer();
  if(audioContext&&audioContext.state!=='closed')audioContext.close();
});
function updateComponentInfo(id){
  const [title,copy]=componentDescriptions[id]||componentDescriptions.esp32;
  const sensorTitle=state.sensorVariant==='acs712'?'ACS712 switchboard sensor concept':'Clamp-on CT switchboard sensor concept';
  $('component-info-title').textContent=id==='current-sensor'?sensorTitle:title;
  $('component-info-copy').textContent=id==='current-sensor'
    ?`${sensorTitle}. Shown on the separate switchboard panel, not inside the AGNITRA enclosure. This selector changes the visual concept only; readings remain simulated.`
    :copy;
  document.querySelectorAll('.component-item').forEach(button=>{
    const active=button.dataset.componentId===id;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
  });
}
function showDeviceStage(){
  viewer.selectDeviceComponent(state.selectedDeviceComponent);
  viewer.showDevice(state.deviceView);
  els.sceneTitle.textContent=`AGNITRA / DEVICE · ${state.deviceView.toUpperCase()}`;
  els.sceneSubtitle.textContent='Proposed components · software model only';
  $('simulation-view').scrollIntoView({behavior:'smooth',block:'start'});
}
function condition(data){
  const summary=simulation.events(state.scenario).summary;
  const faultScenario=state.scenario==='anomaly';
  if(data.alertState==='alert'){
    const message=faultScenario
      ?`Virtual switchboard fault at T+${fmt(summary.faultAt)}; warning at T+${fmt(summary.warningAt)}; alert at T+${fmt(summary.alertAt)} after ${simulation.alertPersistenceMinutes} virtual minutes above Z > 3. The 65°C project comparison is reached at T+${fmt(summary.thresholdAt)} (${summary.earlyWarningMinutes} virtual minutes later). Software output only, not a real alarm.`
      :'Residual Z-score > 3 persisted for seven virtual minutes. This is software output, not a real alarm.';
    return{level:'danger',name:faultScenario?'Switchboard fault alert':'Simulated alert',label:faultScenario?'SIMULATED SWITCHBOARD ALERT':'SIMULATED ALERT',message};
  }
  if(data.alertState==='warning'){
    const elapsed=Math.floor(data.persistenceMinutes);
    const remaining=Math.max(0,summary.alertAt-data.minute);
    const realSeconds=remaining/(5*state.speed);
    const message=faultScenario
      ?`Virtual switchboard fault at T+${fmt(summary.faultAt)}. Warning began immediately; persistence is ${elapsed}/${simulation.alertPersistenceMinutes} virtual minutes. If Z > 3 continues, alert is due at T+${fmt(summary.alertAt)}. About ${realSeconds.toFixed(1)} real seconds remain at ${state.speed}×.`
      :`Residual Z-score is above 3; persistence is ${elapsed}/${simulation.alertPersistenceMinutes} virtual minutes.`;
    return{level:'warning',name:faultScenario?'Switchboard fault warning':'Warning',label:faultScenario?'SWITCHBOARD FAULT · WARNING':'PERSISTENCE CHECK',message};
  }
  if(data.alertState==='watch')return{level:'watch',name:'Watch',label:'VIRTUAL WATCH',message:'The residual is above its baseline. The primary alert persistence condition has not been met.'};
  const normalMessage=faultScenario&&data.minute<summary.faultAt
    ?`Normal operation. No switchboard fault is active; the virtual fault is scheduled for T+${fmt(summary.faultAt)}.`
    :state.scenario==='healthy'
      ?'Healthy operation. No switchboard fault is injected in this scenario.'
      :'No sustained software residual alert in this scenario. This does not establish real-world safety.';
  return{level:'safe',name:'Normal',label:'VIRTUAL NORMAL',message:normalMessage};
}
function pathFor(values,min,max,w=360,h=126){
  const left=34,right=w-7,top=8,bottom=h-17,range=Math.max(1e-5,max-min);
  return values.map((v,i)=>`${(left+(i/(values.length-1))*(right-left)).toFixed(1)},${(bottom-(clamp(v,min,max)-min)/range*(bottom-top)).toFixed(1)}`).join(' ');
}
function drawGraph(svg,series,options={}){
  const {min,max,color='#56a8e8',secondary,guide,guide2,markers=[]}=options;const w=360,h=126,left=34,right=353,top=8,bottom=109;
  let guides='';
  for(let i=0;i<4;i++){const y=top+i*(bottom-top)/3;guides+=`<path d="M${left} ${y}H${right}" class="gridline"/>`;}
  const lineAt=(value,cls)=>{const y=bottom-(clamp(value,min,max)-min)/(max-min)*(bottom-top);return `<path d="M${left} ${y}H${right}" class="${cls}"/>`;};
  if(guide!==undefined)guides+=lineAt(guide,'guide-line');if(guide2!==undefined)guides+=lineAt(guide2,'guide-line');
  const pts=pathFor(series.values,min,max,w,h),sec=secondary?pathFor(secondary,min,max,w,h):'';
  const cx=left+(state.minutes/360)*(right-left);
  const eventMarks=markers.filter((marker)=>marker.minute!==null&&marker.minute!==undefined).map((marker)=>{
    const x=left+(marker.minute/360)*(right-left);
    return `<path d="M${x} ${top}V${bottom}" class="event-marker ${marker.tone||''}"><title>${fmt(marker.minute)} · ${marker.label}</title></path>`;
  }).join('');
  let labels=`<text x="${left}" y="122" class="axis-label">0h</text><text x="${left+(right-left)/2}" y="122" text-anchor="middle" class="axis-label">3h</text><text x="${right}" y="122" text-anchor="end" class="axis-label">6h</text>`;
  [0,1,2,3].forEach(i=>{const val=max-i*(max-min)/3,y=top+i*(bottom-top)/3+3;labels+=`<text x="27" y="${y}" text-anchor="end" class="axis-label">${val.toFixed(options.decimals??0)}</text>`;});
  const currentY=bottom-(clamp(series.current,min,max)-min)/(max-min)*(bottom-top);
  svg.innerHTML=`${guides}${eventMarks}${secondary?`<polyline points="${sec}" class="secondary-line"/>`:''}<polyline points="${pts}" class="main-line" style="stroke:${color}"/><path d="M${cx} ${top}V${bottom}" class="cursor-line"/><circle cx="${cx}" cy="${currentY}" r="3.8" style="fill:${color}"/>${labels}`;
}
function timelineEvents(){return simulation.events(state.scenario).events;}
function updateEvents(){
  const events=timelineEvents();
  els.eventList.innerHTML=events.map((e)=>`<div class="event-row ${e.tone}${e.minute>state.minutes?' future':''}"><span class="event-dot"></span><time>${fmt(e.minute)}</time><b>${e.label}</b></div>`).join('');
}
function drawTimelineGraph(svg,events){
  const left=34,right=353,y=64,cx=left+(state.minutes/360)*(right-left);
  let html='<path d="M'+left+' '+y+'H'+right+'" class="timeline-rail"/>';
  for(let i=0;i<4;i++){const x=left+i*(right-left)/3;html+='<path d="M'+x+' 24V101" class="gridline"/>';}
  const colors={good:'#57c99a',watch:'#e4b651',danger:'#e96b69',threshold:'#e6bd67',end:'#9ab3c0'};
  events.forEach((e,i)=>{
    const x=left+(e.minute/360)*(right-left),ly=i%2===0?39:93,anchor=x>right-45?'end':x<left+45?'start':'middle',tx=x>right-45?x-3:x<left+45?x+3:x;
    html+='<circle cx="'+x+'" cy="'+y+'" r="5" fill="'+(colors[e.tone]||'#e4b651')+'"/><text x="'+tx+'" y="'+ly+'" text-anchor="'+anchor+'" class="event-label">'+fmt(e.minute)+' '+(e.shortLabel||e.label)+'</text>';
  });
  html+='<path d="M'+cx+' 19V105" class="cursor-line"/><text x="'+left+'" y="119" class="axis-label">0h</text><text x="'+(left+(right-left)/2)+'" y="119" text-anchor="middle" class="axis-label">3h</text><text x="'+right+'" y="119" text-anchor="end" class="axis-label">6h</text>';
  svg.innerHTML=html;
}
function updateGraphs(data){
  const values=simulation.series(state.scenario);
  const {summary}=simulation.events(state.scenario);
  const alertMarker=summary.alertAt===null?[]:[{minute:summary.alertAt,label:'Predictive alert',tone:'danger'}];
  const temperatureMarkers=[
    ...alertMarker,
    ...(summary.thresholdAt===null?[]:[{minute:summary.thresholdAt,label:'65°C comparison threshold',tone:'threshold'}]),
  ];
  drawGraph(els.graphCurrent,{values:values.map(d=>d.current),current:data.current}, {min:0,max:16,color:'#58a9eb',guide:16});
  drawGraph(els.graphTemperature,{values:values.map(d=>d.temperature),current:data.temperature},{min:20,max:75,color:'#ef9550',secondary:values.map(d=>d.expected),guide:simulation.thresholdTemperature,markers:temperatureMarkers});
  drawGraph(els.graphZ,{values:values.map(d=>d.zScore),current:data.zScore},{min:0,max:5,color:'#b27be7',guide:simulation.alertZScore,markers:alertMarker});
  drawTimelineGraph(els.graphRisk,timelineEvents());
}
function update(){
  const data=simulation.at(state.minutes,state.scenario),{summary}=simulation.events(state.scenario),c=condition(data),t=fmt(state.minutes);
  els.timeline.value=String(Math.round(state.minutes));
  els.simTime.innerHTML=`${t}:00 <i>/ 06:00:00</i>`;els.play.innerHTML=state.running?'Ⅱ Pause':state.minutes>=360?'▶ Replay':'▶ Start';
  els.current.innerHTML=unit(data.current.toFixed(1),'A');els.temperature.innerHTML=unit(data.temperature.toFixed(1),'°C');els.expected.innerHTML=unit(data.expected.toFixed(1),'°C');els.ambient.innerHTML=unit(data.ambient.toFixed(1),'°C');els.humidity.innerHTML=unit(Math.round(data.humidity),'%');els.voltage.innerHTML=unit(data.voltage.toFixed(1),'V');
  els.leakage.textContent=data.residual.toFixed(1)+' °C';els.riskScore.textContent=String(Math.round(data.illustrativeScore)).padStart(2,'0')+' /100';els.voltageAnalysis.textContent=data.zScore.toFixed(1)+' · z';
  els.riskPill.className=`status-name ${c.level}`;els.riskPill.textContent=c.name;els.riskLabel.textContent=`${c.label} · Z ${data.zScore.toFixed(1)}${data.alertState==='warning'?` · ${Math.floor(data.persistenceMinutes)}/7 min`:''}`;els.statusIcon.className=`status-icon ${c.level}`;els.statusIcon.textContent=c.level==='safe'?'✓':c.level==='watch'?'◉':c.level==='warning'?'!':'⚠';els.alert.textContent=c.message;
  els.graphTime.textContent=`T+${t}`;
  els.oledCurrent.textContent=`${data.current.toFixed(1)} A`;els.oledTemp.textContent=`${data.temperature.toFixed(1)}°C`;els.oledExpected.textContent=`EXPECTED ${data.expected.toFixed(1)}°C`;els.oledAmbient.textContent=`AMBIENT ${data.ambient.toFixed(1)}°C`;els.oledZ.textContent=`Z ${data.zScore.toFixed(1)}`;els.oledStatus.textContent=c.label;
  const alertReached=summary.alertAt!==null&&state.minutes>=summary.alertAt;
  const thresholdReached=summary.thresholdAt!==null&&state.minutes>=summary.thresholdAt;
  if(state.scenario==='anomaly'&&state.minutes<summary.faultAt)els.result.textContent=`NORMAL · no fault through ${t} · virtual switchboard fault at ${fmt(summary.faultAt)}`;
  else if(state.scenario==='anomaly'&&data.alertState==='warning')els.result.textContent=`FAULT ${fmt(summary.faultAt)} · WARNING ${fmt(summary.warningAt)} · ${Math.floor(data.persistenceMinutes)}/${simulation.alertPersistenceMinutes} min · ALERT DUE ${fmt(summary.alertAt)}`;
  else if(state.scenario==='anomaly'&&data.alertState==='alert')els.result.textContent=`FAULT ${fmt(summary.faultAt)} · WARNING ${fmt(summary.warningAt)} · ALERT ${fmt(summary.alertAt)} · ${summary.earlyWarningMinutes}-minute lead to ${simulation.thresholdTemperature}°C project comparison at ${fmt(summary.thresholdAt)}`;
  else if(state.scenario==='healthy')els.result.textContent='HEALTHY OPERATION · no fault injected';
  else if(state.minutes===0)els.result.textContent='Simulation not yet advanced';
  else if(!alertReached)els.result.textContent=`No persistent Z-score alert by ${t}`;
  else if(thresholdReached)els.result.textContent=`Alert ${fmt(summary.alertAt)} · ${summary.alertTemperature.toFixed(1)}°C · ${summary.earlyWarningMinutes}-minute lead before ${simulation.thresholdTemperature}°C at ${fmt(summary.thresholdAt)}`;
  else els.result.textContent=`Alert ${fmt(summary.alertAt)} · ${summary.alertTemperature.toFixed(1)}°C · awaiting the ${simulation.thresholdTemperature}°C project comparison threshold`;
  viewer.updateDevice({...data,alertLabel:c.label});updateGraphs(data);updateEvents();syncBuzzer(data.alertState);
}
function reset(){state.minutes=0;state.running=false;state.last=performance.now();update();}

document.querySelectorAll('.mode-button').forEach(button=>button.addEventListener('click',()=>{
  document.querySelectorAll('.mode-button').forEach(b=>b.classList.toggle('active',b===button));
  state.mode=button.dataset.mode;viewer.setMode(state.mode);state.deviceView='closed';viewer.setDeviceView('closed');
  document.querySelectorAll('.device-view[data-device-view]').forEach(b=>{b.classList.toggle('active',b.dataset.deviceView==='closed');b.setAttribute('aria-pressed',String(b.dataset.deviceView==='closed'));});
  const house=state.mode==='house';els.roomPanel.hidden=!house;
  document.querySelectorAll('[data-camera="first"]').forEach(b=>b.disabled=!house);
  document.querySelectorAll('[data-house-control]').forEach(control=>control.hidden=!house);
  document.querySelectorAll('[data-camera]').forEach(b=>b.classList.toggle('active',b.dataset.camera==='orbit'));
  $('opt-cutaway').checked=false;$('opt-roof').checked=house;$('opt-walls').checked=true;$('opt-transparent').checked=false;
  els.sceneTitle.textContent=house?'AGNITRA / HOUSE VIEW':'AGNITRA / PROJECT VIEW';
  els.sceneSubtitle.textContent=house?'Compact single-floor Indian home · complete exterior':'11-layer conceptual digital twin';
  els.sceneCaption.textContent=house?'Complete exterior by default · select a room to open the intentional roof-off cutaway. No real wiring or sensor locations are shown.':'Project view · 11-layer software model. No house or internal wiring shown.';
  $('first-person-hint').hidden=true;
  document.querySelectorAll('.room-button').forEach(b=>b.classList.remove('active'));
}));
document.querySelectorAll('.room-button').forEach(button=>button.addEventListener('click',()=>{
  document.querySelectorAll('.room-button').forEach(b=>b.classList.toggle('active',b===button));viewer.focusRoom(button.dataset.room);
  $('opt-cutaway').checked=true;$('opt-roof').checked=false;$('opt-walls').checked=true;$('opt-transparent').checked=false;
  document.querySelectorAll('[data-camera]').forEach(b=>b.classList.toggle('active',b.dataset.camera==='orbit'));els.fpHint.hidden=true;
  els.sceneTitle.textContent=`HOUSE / ${button.textContent.toUpperCase()}`;
  els.sceneSubtitle.textContent='Room focus · front facade and roof intentionally hidden to expose the interior';
  els.sceneCaption.textContent='Room cutaway · use Exterior view or the roof/cutaway controls to restore the complete house shell.';
}));
document.querySelectorAll('[data-camera]').forEach(button=>button.addEventListener('click',()=>{
  if(button.disabled)return;document.querySelectorAll('[data-camera]').forEach(b=>b.classList.toggle('active',b===button));
  if(button.dataset.camera==='first'){
    $('opt-cutaway').checked=true;$('opt-roof').checked=false;$('opt-walls').checked=true;$('opt-transparent').checked=false;
    viewer.setViewOptions({cutaway:true,wallsVisible:true,roofVisible:false,transparentWalls:false});
    document.querySelectorAll('.room-button').forEach(b=>b.classList.toggle('active',b.dataset.room==='living'));
    els.sceneTitle.textContent='HOUSE / FIRST-PERSON VIEW';
  }
  viewer.setCamera(button.dataset.camera);els.fpHint.hidden=button.dataset.camera!=='first';
}));
$('opt-walls').addEventListener('change',()=>viewer.setViewOptions({wallsVisible:$('opt-walls').checked,roofVisible:$('opt-roof').checked,transparentWalls:$('opt-transparent').checked,cutaway:$('opt-cutaway').checked}));
$('opt-roof').addEventListener('change',()=>viewer.setViewOptions({wallsVisible:$('opt-walls').checked,roofVisible:$('opt-roof').checked,transparentWalls:$('opt-transparent').checked,cutaway:$('opt-cutaway').checked}));
$('opt-transparent').addEventListener('change',()=>viewer.setViewOptions({wallsVisible:$('opt-walls').checked,roofVisible:$('opt-roof').checked,transparentWalls:$('opt-transparent').checked,cutaway:$('opt-cutaway').checked}));
$('opt-cutaway').addEventListener('change',()=>viewer.setViewOptions({wallsVisible:$('opt-walls').checked,roofVisible:$('opt-roof').checked,transparentWalls:$('opt-transparent').checked,cutaway:$('opt-cutaway').checked}));
$('exterior-view').addEventListener('click',()=>{
  if(state.mode!=='house')document.querySelector('[data-mode="house"]').click();
  $('opt-cutaway').checked=false;$('opt-roof').checked=true;$('opt-walls').checked=true;$('opt-transparent').checked=false;
  viewer.setViewOptions({cutaway:false,wallsVisible:true,roofVisible:true,transparentWalls:false});viewer.focusExterior();
  els.sceneTitle.textContent='HOUSE / EXTERIOR';els.sceneSubtitle.textContent='Compact single-floor Indian home · exterior view';
  els.sceneCaption.textContent='Exterior view · conceptual architecture and landscaping. No real wiring or sensor locations are shown.';
  document.querySelectorAll('.room-button').forEach(b=>b.classList.remove('active'));
  document.querySelectorAll('[data-camera]').forEach(b=>b.classList.toggle('active',b.dataset.camera==='orbit'));els.fpHint.hidden=true;
});
$('interior-view').addEventListener('click',()=>{
  if(state.mode!=='house')document.querySelector('[data-mode="house"]').click();
  $('opt-cutaway').checked=true;$('opt-roof').checked=false;$('opt-walls').checked=true;$('opt-transparent').checked=false;
  viewer.setViewOptions({cutaway:true,wallsVisible:true,roofVisible:false,transparentWalls:false});viewer.focusRoom('overview');
  els.sceneTitle.textContent='HOUSE / INTERIOR';els.sceneSubtitle.textContent='Compact single-floor Indian home · cutaway interior';
  els.sceneCaption.textContent='Interior view · conceptual room layout. Dashed markers indicate software context, not real sensors or wiring.';
  document.querySelectorAll('.room-button').forEach(b=>b.classList.toggle('active',b.dataset.room==='overview'));
  document.querySelectorAll('[data-camera]').forEach(b=>b.classList.toggle('active',b.dataset.camera==='orbit'));els.fpHint.hidden=true;
});
els.play.addEventListener('click',()=>{if(state.minutes>=360)state.minutes=0;state.running=!state.running;state.last=performance.now();update();});
$('fault-demo').addEventListener('click',()=>{
  if(!buzzerEnabled)void enableBuzzer();
  state.scenario='anomaly';els.scenario.value='anomaly';$('scenario-copy').textContent=simulation.scenarios.anomaly.intro;
  state.speed=1;els.speed.value='1';state.minutes=115;state.running=true;state.last=performance.now();update();
});
els.step.addEventListener('click',()=>{state.running=false;state.minutes=Math.min(360,state.minutes+15);update();});
els.back.addEventListener('click',()=>{state.running=false;state.minutes=Math.max(0,state.minutes-15);update();});
els.reset.addEventListener('click',reset);
els.speed.addEventListener('change',e=>state.speed=Number(e.target.value));
els.timeline.addEventListener('input',e=>{state.running=false;state.minutes=Number(e.target.value);update();});
els.scenario.addEventListener('change',e=>{state.scenario=e.target.value;$('scenario-copy').textContent=simulation.scenarios[state.scenario].intro;reset();});
document.querySelectorAll('.device-view').forEach(button=>{
  if(!button.dataset.deviceView)return;
  button.addEventListener('click',()=>{state.deviceView=button.dataset.deviceView;document.querySelectorAll('.device-view[data-device-view]').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));});viewer.setDeviceView(state.deviceView);showDeviceStage();});
});
$('show-device-3d').addEventListener('click',showDeviceStage);
document.querySelectorAll('.component-item').forEach(button=>button.addEventListener('click',()=>{
  state.selectedDeviceComponent=button.dataset.componentId;
  updateComponentInfo(state.selectedDeviceComponent);
  showDeviceStage();
}));
$('sensor-type').addEventListener('change',event=>{
  state.sensorVariant=event.target.value==='acs712'?'acs712':'ct';
  viewer.setDeviceSensor(state.sensorVariant);
  $('current-sensor-name').textContent=state.sensorVariant==='acs712'?'ACS712 module':'Clamp-on CT';
  if(state.selectedDeviceComponent==='current-sensor')updateComponentInfo(state.selectedDeviceComponent);
  $('sensor-note-copy').textContent=state.sensorVariant==='acs712'
    ?'The ACS712 board-mounted concept is shown on the separate switchboard panel, not inside the AGNITRA enclosure. No live conductor or physical connection is shown; readings remain simulated.'
    :'The CT concept is shown on the separate switchboard panel with no conductor inside its ring. No live wiring or physical connection is shown; readings remain simulated.';
});
document.getElementById('simple-view-toggle').addEventListener('click',event=>{
  const button=event.currentTarget;
  const isSimple=document.body.classList.toggle('simple-view');
  button.setAttribute('aria-pressed',String(isSimple));button.textContent=isSimple?'Show full site':'Simple view';
});
$('show-installation').addEventListener('click',()=>{
  if(state.mode!=='house')document.querySelector('[data-mode="house"]').click();
  $('opt-cutaway').checked=true;$('opt-roof').checked=false;$('opt-walls').checked=true;$('opt-transparent').checked=false;
  viewer.focusDeviceInstallation();
  document.querySelectorAll('[data-camera]').forEach(button=>button.classList.toggle('active',button.dataset.camera==='orbit'));
  els.fpHint.hidden=true;els.sceneTitle.textContent='HOUSE / SWITCHBOARD + AGNITRA';
  els.sceneSubtitle.textContent='Compact wall-mounted concept · software simulation only';
  els.sceneCaption.textContent='Separate switchboard sensors and a nearby compact device · virtual readings only; no live wiring shown.';
  $('simulation-view').scrollIntoView({behavior:'smooth',block:'start'});
});
document.querySelectorAll('.nav-link').forEach(link=>link.addEventListener('click',()=>{
  document.querySelectorAll('.nav-link').forEach(l=>l.classList.toggle('active',l===link));
}));
const sectionObserver=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){const a=document.querySelector(`.nav-link[href="#${e.target.id}"]`);if(a){document.querySelectorAll('.nav-link').forEach(l=>l.classList.toggle('active',l===a));}}}),{rootMargin:'-20% 0px -65% 0px'});
document.querySelectorAll('main section[id]').forEach(s=>sectionObserver.observe(s));
viewer.setDeviceSensor(state.sensorVariant);
updateComponentInfo(state.selectedDeviceComponent);
let lastUiUpdate=0;
function frame(now){const dt=Math.min(0.15,(now-state.last)/1000);state.last=now;if(state.running){state.minutes=Math.min(360,state.minutes+dt*5*state.speed);if(state.minutes>=360)state.running=false;if(now-lastUiUpdate>=180||!state.running){lastUiUpdate=now;update();}}requestAnimationFrame(frame);}
update();requestAnimationFrame(frame);
