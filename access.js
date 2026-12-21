'use strict';
let modelsData, mapsData, categories, featured, tileMaps, accessKey;
const layers=['Color','Normal','Roughness','Metalness'];
const getNode=name=>document.getElementById(name);
const encodeText=new TextEncoder();
const gateForm=getNode('unlock');
const input=getNode('invite');
const statusLine=getNode('status');

function route(type,code){
  return 'vault/'+type+'/'+code.slice(0,-2)+'/'+code+'.bin';
}
async function openFile(path,key=accessKey) {
  const url=(path==='vault/index.bin'||path==='vault/list.bin')?path+'?v=6200':path;
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const bytes=new Uint8Array(await response.arrayBuffer());
  const params={name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:encodeText.encode(path)};
  return crypto.subtle.decrypt(params,key,bytes.subarray(12));
}
function unpack(bytes) {
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
async function unlock(raw) {
  if(accessKey||getNode('enter').disabled)return;
  const code=raw.trim().split('#').pop().trim();
  if(!/^[A-Za-z0-9_-]{43}$/.test(code)){
    statusLine.textContent='Не хватает части ссылки. Скопируй её целиком, включая всё после #.';
    return;
  }
  getNode('enter').disabled=true;
  statusLine.textContent='Открываю каталог…';
  try {
    const bytes=Uint8Array.from(atob(code.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0));
    const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt']);
    const index=await unpack(await openFile('vault/index.bin',key));
    const data=JSON.parse(new TextDecoder().decode(index));
    ({modelsData,mapsData,categories,featured,tileMaps}=data);
    accessKey=key;
    history.replaceState(null,'','#'+code);
    input.value='';
    startCatalog();
    getNode('gate').hidden=true;
    getNode('library').hidden=false;
  }catch(error){
    accessKey=null;
    statusLine.textContent=error.name==='OperationError'?
      'Ключ не подошёл. Скопируй полную ссылку от владельца.':
      'Не удалось открыть каталог. Проверь соединение и открой ссылку в свежей версии Chrome, Edge или Safari.';
  }finally{getNode('enter').disabled=false}
}
function startAccess() {
  gateForm.addEventListener('submit',event=>{event.preventDefault();unlock(input.value)});
  window.addEventListener('hashchange',()=>location.reload());
  if(location.hash.length>1)unlock(location.hash);
}

let lastModel;
function readModel(entry) {
  const code=entry.name.slice(0,5);
  if(lastModel?.code!==code){
    const data=openFile(route('g',code)).then(unpack);
    lastModel={code,data};
    data.catch(()=>{if(lastModel?.data===data)lastModel=null});
  }
  return lastModel.data;
}
const previewCache=new Map();
async function showPicture(image,code,flat=false) {
  const path=route(flat?'f':'p',code);
  image.dataset.path=path;
  image.removeAttribute('src');
  try{
    if(!previewCache.has(path)){
      const data=openFile(path).then(bytes=>new Blob([bytes],{type:'image/webp'}));
      previewCache.set(path,data);
      if(previewCache.size>200)previewCache.delete(previewCache.keys().next().value);
    }
    const blob=await previewCache.get(path);
    if(image.dataset.path!==path||!image.isConnected)return;
    const url=URL.createObjectURL(blob);
    image.src=url;
    try{await image.decode()}finally{URL.revokeObjectURL(url)}
  }catch{
    previewCache.delete(path);
    if(image.dataset.path===path&&!image.hasAttribute('src'))image.alt='Превью недоступно';
  }
}
const previews=new IntersectionObserver(entries=>{
  for(const entry of entries){
    if(!entry.isIntersecting)continue;
    previews.unobserve(entry.target);
    showPicture(entry.target,entry.target.dataset.preview);
  }
},{rootMargin:'320px'});

function saveFile(filename,data,type='application/octet-stream') {
  const link=document.createElement('a');
  link.href=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}));
  link.download=filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
async function download(button,action) {
  const target=button.querySelector('span')||button;
  const label=target.textContent;
  button.disabled=true;
  target.textContent='Загружаю…';
  try{
    await action();
    target.textContent='Готово';
  }catch{
    target.textContent='Ошибка · повторить';
  }finally{
    setTimeout(()=>{target.textContent=label;button.disabled=false},1800);
  }
}
function fileList(entry,section) {
  const code=entry.name.split('_')[0];
  if(entry.parts){
    const folder=categories[entry.category][1];
    return [{name:'Models/'+folder+'/'+entry.name+'.glb',path:route('g',code),gzip:true}];
  }
  const folder=section?'Materials/'+entry.name+'/':entry.name+'/';
  return layers.map(layer=>({name:folder+layer+'.png',path:route(layer,code)}));
}
async function downloadZip(button,entries,filename,section=true) {
  const files=entries.flatMap(e=>fileList(e,section));
  let next=0,done=0;
  async function worker(){
    while(next<files.length){
      const file=files[next++];
      file.bytes=await openFile(file.path);
      button.textContent='ZIP · '+(++done)+' / '+files.length;
    }
  }
  await Promise.all(Array.from({length:Math.min(files.length,6)},worker));
  saveFile(filename+'.zip',buildZip(files));
}
function setDownloads(entry) {
  const model=!!entry.parts;
  const group=(model?modelsData:mapsData).filter(e=>e.category===entry.category);
  const packageName=model?categories[entry.category][1]:group[0].name.slice(0,4)+'-'+group.at(-1).name.slice(0,4);
  const single=document.createElement('button'),section=document.createElement('button');
  single.className='primary';
  single.textContent=model?'Скачать GLB':'Скачать 4 карты';
  single.id='single';
  single.onclick=()=>download(single,async()=>{
    if(model)saveFile(entry.name+'.glb',await readModel(entry),'model/gltf-binary');
    else await downloadZip(single,[entry],entry.name,false);
  });
  section.className='light';
  section.textContent='Весь раздел · '+group.length+' в ZIP';
  section.id='sectionZip';
  section.onclick=()=>download(section,()=>downloadZip(section,group,packageName));
  getNode('links').replaceChildren(single,section);
}

