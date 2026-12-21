const $=id=>document.getElementById(id);
const app={tab:0,group:'',shown:0,index:0,list:[]};
const id=e=>e.name.split('_')[0];
const tier=e=>e.tris<=1000?'L':e.tris<=3000?'M':'H';
const labels=e=>categories[e.category]?.[0]||e.category;
const num=n=>n.toLocaleString('ru-RU');
const norm=s=>s.toLowerCase().replaceAll('ё','е');
const safe=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const codes=['Модели','Материалы'];
let sets;
const placement={Floor:'Снизу',Wall:'Сзади',Table:'Снизу',Ceiling:'Сверху'};
const sandbox=['Junkyard','Flat','Courtyard','Oddities'];
const sandboxWords="песочница пропы хлам source sandbox gmod garrys garry's mod гаррис мод";
function panel(){
  $('models').classList.toggle('active',!app.tab);
  $('mats').classList.toggle('active',!!app.tab);
  $('budget').hidden=!!app.tab;$('order').hidden=!!app.tab;
  const counts=new Map();
  const data=sets[app.tab];
  for(const e of data)counts.set(e.category,(counts.get(e.category)||0)+1);
  const section=(k,title,n)=>'<button data-group="'+k+'" class="'+(k===app.group?'active':'')+'">'+title+' <small>'+n+'</small></button>';
  let html='<h4>Библиотека</h4>'+section('','Все '+codes[app.tab].toLowerCase(),data.length);
  const groups=app.tab?[['Поверхности',...counts.keys()]]:[
   ['Песочница',...sandbox],
   ['Стили и эпохи','PixelWorld','Voxel','RetroTown','RetroQuest','Orbital','Mythic','City'],
   ['Крупные объекты','Wilds','Landmarks','Halls'],
   ['Природа','Trees','Rocks','Foliage','Botanics','Minerals'],
   ['Строительство','Fences','Bridges','Paths','Modules','Buildings'],
   ['Обстановка','Home','Hotel','Office','Workshop','Lights','Decor','Street','Tech']];
  for(const [name,...keys] of groups){
    html+='<h4>'+name+'</h4>';
    if(name==='Песочница')html+=section('sandbox','Вся песочница',sandbox.reduce((sum,k)=>sum+counts.get(k),0));
    for(const k of keys)if(counts.has(k))html+=section(k,categories[k]?.[0]||k,counts.get(k));
  }
  $('sections').innerHTML=html+'<div class="help"><details><summary>Импорт в Studio</summary><p>Открой File → Import, выбери GLB и масштаб Studs. Отключи Merge Meshes для раздельной перекраски. Включи Set Pivot to Scene Origin.</p></details><button id="csv">Скачать список моделей</button></div>';
  $('csv').onclick=()=>download($('csv'),async()=>saveFile('Index.csv',await unpack(await openFile('vault/list.bin')),'text/csv'));
}
function append(){
  const batch=app.list.slice(app.shown,app.shown+72);
  $('cards').insertAdjacentHTML('beforeend',batch.map((e,i)=>
   '<button class="item" data-i="'+(app.shown+i)+'" title="'+safe(e.title)+'"><span class="image '+(e.tris?'':'tex')+'"><img data-preview="'+id(e)+'" alt=""><span class="tag">'+id(e)+'</span></span>'+
   '<span class="text"><span class="title">'+safe(e.title.split(/[·•]/)[0].trim())+'</span><span class="meta"><span>'+labels(e)+'</span><span>'+(e.tris?'<i class="tier '+tier(e)+'"></i>'+num(e.tris)+' тр.':'1024²')+'</span></span></span></button>').join(''));
  for(const image of Array.from($('cards').children).slice(app.shown))previews.observe(image.querySelector('img'));
  app.shown+=batch.length;$('more').hidden=app.shown===app.list.length;
}
function filter(){
  const words=norm($('query').value).split(/\s+/).filter(Boolean);
  const budget=$('budget').value;
  const results=sets[app.tab].filter(e=>
    (!app.group||e.category===app.group||(app.group==='sandbox'&&sandbox.includes(e.category)))&&
    (app.tab||!budget||tier(e)===budget)&&
    words.every(w=>e.key.includes(w)));
  const sort=$('order').value;
  if(!app.tab&&sort==='scale')results.sort((a,b)=>Math.max(...b.size)-Math.max(...a.size));
  if(!app.tab&&['less','more'].includes(sort))results.sort((a,b)=>(a.tris-b.tris)*(sort==='less'?1:-1));
  if((app.tab||sort==='featured')&&(!app.group||app.group==='sandbox')&&!words.length)results.sort((a,b)=>a.priority-b.priority);
  app.list=results;app.shown=0;
  $('heading').textContent=app.group==='sandbox'?'Песочница':app.group?(categories[app.group]?.[0]||app.group):codes[app.tab];
  $('count').textContent=results.length?'В подборке '+num(results.length)+(app.tab?'   ·   PBR, четыре карты':'   ·   GLB по одному или разделом в ZIP'):'Ничего не найдено. Проверь раздел или запрос.';
  previews.disconnect();
  $('cards').replaceChildren();append();
  window.scrollTo(0,0);
}
function choose(tab,group=''){
  app.tab=tab;app.group=group;
  $('query').value='';$('budget').value='';$('order').value='featured';
  const scroll=$('sections').scrollTop;
  panel();filter();$('sections').scrollTop=group?scroll:0;
}
function item(n){
  app.index=(n+app.list.length)%app.list.length;
  const e=app.list[app.index],key=id(e),model=!!e.parts;
  const dir=model?categories[e.category][1]:'';
  const file=model?'Models/'+dir+'/'+e.name+'.glb':'Materials/'+e.name+'/';
  $('name').textContent=e.title;$('subtitle').textContent=labels(e);
  $('code').textContent=key;
  $('file').textContent=file;
  showPicture($('poster'),key);
  $('reset').hidden=!model;
  const fields=model?[['Ш × В × Г в студах',e.size.map(x=>+x.toFixed(2)).join(' × ')],['Треугольники',num(e.tris)],['Точка привязки',placement[e.mount]],['Отдельные части',e.parts.length]]:
      [['Разрешение','1024 × 1024'],['Карта нормалей','OpenGL +Y'],['Карты','4 PNG'],['Повтор','По обеим осям']];
  $('spec').innerHTML=fields.map(([title,value])=>'<div><small>'+title+'</small><b>'+value+'</b></div>').join('');
  setDownloads(e);
  if(model){
    $('materials').innerHTML='<div class="caps">Палитра деталей</div><p class="notes">Нажми на цвет, чтобы примерить его в 3D. Исходный файл сохраняет свою палитру.</p>'+
      e.parts.map(([k,hex,m,t],i)=>'<label class="swatch"><input type="color" value="#'+hex+'" data-i="'+i+'"><b>'+key+'_'+k+'</b><span>#'+hex.toUpperCase()+'</span></label>').join('')+
      '<p class="notes">При импорте в Studio выбери Studs и отключи Merge Meshes.</p>';
  }else{
    $('materials').innerHTML='<div class="caps">Карты поверхности</div>'+
     [['Color','Цвет'],['Normal','Нормали'],['Roughness','Шероховатость'],['Metalness','Металличность']].map(([k,t])=>
     '<button class="swatch" data-layer="'+k+'"><b>'+t+'</b><span>'+k+'.png ↓</span></button>').join('')+
     '<div class="actions"><button id="relief" class="light">Без рельефа</button><button class="light" id="study">Сравнение в Blender ↓</button></div>';
    for(const button of $('materials').querySelectorAll('[data-layer]')){
      const layer=button.dataset.layer;
      button.onclick=()=>download(button,async()=>saveFile(e.name+'_'+layer+'.png',await openFile(route(layer,key)),'image/png'));
    }
    $('study').onclick=()=>download($('study'),async()=>saveFile('Normal_Study.png',await openFile('vault/study.bin'),'image/png'));
    let on=true;
    $('relief').onclick=()=>{
      on=!on;
      showPicture($('poster'),key,!on);
      $('relief').textContent=on?'Без рельефа':'С рельефом';
      hint.textContent=on?'С картой нормалей':'Без карты нормалей';
    };
  }
  if(!$('detail').open)$('detail').showModal();
  document.querySelector('.info').scrollTop=0;
  $('detail').scrollTop=0;
  showModel(e,key);
  if(!model)hint.textContent='С картой нормалей';
}
const keywords={Voxel:'пиксель воксель voxel pixel',PixelWorld:'пиксель pixel',RetroTown:'ретро retro ps 2',RetroQuest:'ретро retro ps 1',Trees:'дерево деревья',Rocks:'камень камни',Fences:'забор ограда',Home:'мебель',Office:'мебель',Hotel:'мебель',Halls:'мебель',Buildings:'здание',Lights:'свет лампа'};
function startCatalog(){
  sets=[modelsData,mapsData];
  for(const [i,set] of sets.entries())for(const e of set){
    e.key=norm([e.name,e.title,labels(e),e.category,keywords[e.category],sandbox.includes(e.category)?sandboxWords:''].join(' '));
    const score=featured[i].indexOf(+id(e).slice(1));
    e.priority=score<0?10000:score;
  }
  choose(0);
}
$('sections').onclick=e=>{const b=e.target.closest('button');if(b)choose(app.tab,b.dataset.group)};
$('models').onclick=()=>choose(0);
$('mats').onclick=()=>choose(1);
$('query').oninput=filter;
$('budget').onchange=filter;$('order').onchange=filter;
$('cards').onclick=e=>{const b=e.target.closest('.item');if(b)item(+b.dataset.i)};
$('more').onclick=append;
$('prev').onclick=()=>item(app.index-1);$('next').onclick=()=>item(app.index+1);
$('close').onclick=()=>$('detail').close();
$('detail').onclick=e=>{if(e.target===$('detail'))$('detail').close()};
$('reset').onclick=()=>item(app.index);
$('materials').oninput=e=>{
  const picker=e.target;picker.parentNode.querySelector('span').textContent=picker.value.toUpperCase();
  viewer?.tint(+picker.dataset.i,picker.value.slice(1));
};
document.onkeydown=e=>{
  if(!$('detail').open)return;
  if(e.key==='ArrowRight')item(app.index+1);
  if(e.key==='ArrowLeft')item(app.index-1);
};
startAccess();

