const canvas = document.querySelector('#canvas');
const poster = document.querySelector('#poster');
const hint = document.querySelector('#hint');
let viewer, spin=0, tilt=0, zoom=1, drag, modelRequest=0;

// Atlas GLBs contain a single indexed primitive for each editable color.
function meshBuffers(buffer,e){
  const header=new DataView(buffer);
  const uint=at=>header.getUint32(at,true);
  const length=uint(12), bin=length+28;
  if(uint(0)!==0x46546c67||uint(4)!==2||uint(8)!==buffer.byteLength||
     uint(16)!==0x4e4f534a||uint(bin-4)!==0x004e4942||uint(bin-8)+bin!==buffer.byteLength)
    throw Error('Invalid Atlas GLB');
  const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,length)));
  function values(i,width){
    const a=doc.accessors[i], block=doc.bufferViews[a.bufferView];
    const offset=a.byteOffset||0;
    const Type=width===1?Uint16Array:Float32Array;
    if(a.componentType!==(width===1?5123:5126)||block.byteStride||
       width*a.count*Type.BYTES_PER_ELEMENT+offset>block.byteLength)
      throw Error('Invalid Atlas accessor');
    return new Type(buffer,bin+(block.byteOffset||0)+offset,a.count*width);
  }
  const size=e.category==='RetroTown'?128:e.category==='RetroQuest'?32:0;
  const stride=size?16:10;
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
  let total=0;
  const parts=doc.meshes.map(({primitives},i)=>{
    const p=primitives[0], attr=p.attributes;
    const pos=values(attr.POSITION,3), normals=values(attr.NORMAL,3);
    const ids=values(p.indices,1), uv=size?values(attr.TEXCOORD_0,2):null;
    if(p.material!==i||ids.length!==3*e.parts[i][3]||normals.length!==pos.length||
       (uv&&uv.length!==pos.length/3*2))throw Error('Mismatched Atlas mesh');
    const tex=doc.materials[i].pbrMetallicRoughness.baseColorTexture;
    const tile=tex?Number(doc.images[doc.textures[tex.index].source].name.slice(5)):0;
    for(let k=0;k<pos.length;k++){
      const axis=k%3;
      lo[axis]=Math.min(lo[axis],pos[k]);
      hi[axis]=Math.max(hi[axis],pos[k]);
    }
    total+=pos.length/3;
    return {pos,normals,ids,uv,tile};
  });
  if(total>65535||parts.length!==e.parts.length)throw Error('Invalid Atlas mesh size');
  const center=lo.map((x,k)=>(x+hi[k])*.5);
  let radius2=0;
  for(const {pos} of parts){
    for(let k=0;k<pos.length;k+=3){
      const x=pos[k]-center[0],y=pos[k+1]-center[1],z=pos[k+2]-center[2];
      radius2=Math.max(radius2,x*x+y*y+z*z);
    }
  }
  const radius=Math.sqrt(radius2);
  const vertices=new DataView(new ArrayBuffer(total*stride));
  const indices=new Uint16Array(e.tris*3);
  let base=0, cursor=0;
  // Match the offline viewer's round-to-nearest-even quantization.
  function round(x){
    const n=Math.round(x);
    return n-x===.5 && (n&1)?n-1:n;
  }
  parts.forEach(({pos,normals,ids,uv,tile},i)=>{
    for(const id of ids){
      if(id>=pos.length/3)throw Error('Invalid Atlas index');
      indices[cursor++]=base+id;
    }
    for(let j=0;j<pos.length/3;j++){
      const at=(base+j)*stride;
      for(let k=0;k<3;k++){
        vertices.setInt16(at+2*k,round((pos[j*3+k]-center[k])/radius*32765),true);
        vertices.setInt8(at+6+k,round(normals[j*3+k]*127));
      }
      vertices.setUint8(at+9,i);
      if(uv){
        vertices.setInt16(at+10,round(uv[j*2]*512),true);
        vertices.setInt16(at+12,round(uv[j*2+1]*512),true);
        vertices.setUint8(at+14,tile);
      }
    }
    base+=pos.length/3;
  });
  if(cursor!==indices.length)throw Error('Mismatched Atlas triangle count');
  return {vertices,indices,size,stride};
}
function buildViewer() {
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true});
  if(!gl) return;
  const program=gl.createProgram();
  function shader(type,source) {
    const sh=gl.createShader(type);
    gl.shaderSource(sh,source);
    gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(program,sh);
  }
  shader(gl.VERTEX_SHADER,`#version 300 es
    precision highp float;
    layout(location=0) in vec3 point;
    layout(location=1) in vec3 normal;
    layout(location=2) in float chip;
    layout(location=3) in vec2 uv;
    layout(location=4) in float plane;
    out vec3 coord;
    uniform vec4 palette[64];
    uniform vec3 camera;
    uniform vec2 aspect;
    out vec3 n;
    out vec4 paint;
    vec3 rotate(vec3 a) {
      float co=cos(camera.x),si=sin(camera.x),u=sin(camera.y),k=cos(camera.y);
      float z=si*a.x+co*a.z;
      return vec3(co*a.x-si*a.z, k*a.y-u*z, u*a.y+k*z);
    }
    void main() {
      vec3 p=rotate(point);
      gl_Position=vec4(p.xy*aspect*camera.z,-p.z*.8,1.);
      n=rotate(normal);
      coord=vec3(uv/512.,plane);
      paint=palette[int(chip)];
    }`);
  shader(gl.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    uniform highp sampler2DArray tiles; in vec3 coord;
    in vec3 n; in vec4 paint; out vec4 frag;
    void main(){
      vec3 N=normalize(n);
      vec3 L=normalize(vec3(-.6,.79,.64));
      float key=max(0.,dot(N,L));
      float rim=max(0.,dot(N,normalize(vec3(.8,.42,-.45))));
      float spec=pow(max(0.,dot(N,normalize(L+vec3(0,0,1)))),38.);
      vec3 radiance=vec3(.39,.405,.45)+N.y*.112+vec3(.91,.83,.76)*key+vec3(.45,.65,.79)*rim;
      float tile=coord.z<0. ? 1. : texture(tiles,coord).r;
      vec3 rgb=pow(paint.rgb*tile,vec3(2.2))*radiance+(.03+.16*paint.w)*spec;
      if(paint.w>1.5)rgb=pow(paint.rgb,vec3(2.2))*(.85+.22*key)+.051;
      frag=vec4(pow(rgb,vec3(1./2.2)),1.);
    }`);
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  for(let i=0;i<3;i++)gl.enableVertexAttribArray(i);
  const textures={};
  for(const size of [32,128]){
    const target=gl.TEXTURE_2D_ARRAY;
    const texture=gl.createTexture();
    gl.bindTexture(target,texture);
    const bytes=Uint8Array.from(atob(tileMaps[size]),c=>c.charCodeAt(0));
    gl.texImage3D(target,0,gl.R8,size,size,8,0,gl.RED,gl.UNSIGNED_BYTE,bytes);
    for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(target,key,size===32?gl.NEAREST:gl.LINEAR);
    textures[size]=texture;
  }
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  const loc=n=>gl.getUniformLocation(program,n);
  const cam=loc('camera'),color=loc('palette[0]'),aspect=loc('aspect');
  let count=0,colors;
  function paint() {
    if(!count||!canvas.clientWidth)return;
    const w=canvas.clientWidth,h=canvas.clientHeight,scale=Math.min(window.devicePixelRatio||1,2);
    canvas.width=w*scale;
    canvas.height=h*scale;
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform4fv(color,colors);
    gl.uniform3f(cam,spin,tilt,zoom);
    gl.uniform2f(aspect,Math.min(1,h/w),Math.min(1,w/h));
    gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0);
  }
  function load(e,buffer) {
    const {vertices,indices,size,stride}=meshBuffers(buffer,e);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,textures[size||32]);
    gl.vertexAttribPointer(0,3,gl.SHORT,true,stride,0);
    gl.vertexAttribPointer(1,3,gl.BYTE,true,stride,6);
    gl.vertexAttribPointer(2,1,gl.UNSIGNED_BYTE,false,stride,9);
    if(size){
      gl.enableVertexAttribArray(3);gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(3,2,gl.SHORT,false,stride,10);
      gl.vertexAttribPointer(4,1,gl.UNSIGNED_BYTE,false,stride,14);
    }else{
      gl.disableVertexAttribArray(3);gl.disableVertexAttribArray(4);
      gl.vertexAttrib2f(3,0,0);gl.vertexAttrib1f(4,-1);
    }
    gl.bufferData(gl.ARRAY_BUFFER,vertices,gl.STATIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    count=indices.length;
    colors=new Float32Array(e.parts.flatMap(([n,hex,m])=>[...toRGB(hex),m==='Metal'?1:m==='Neon'?2:0]));
    for(const input of document.querySelectorAll('#materials input[type=color]')){
      colors.set(toRGB(input.value.slice(1)),4*Number(input.dataset.i));
    }
    canvas.hidden=false;
    paint();
    if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL draw failed');
    poster.hidden=true;
    hint.textContent='Тяни для вращения  ·  Колесо для масштаба';
  }
  function tint(i,hex){ if(canvas.hidden)return;colors.set(toRGB(hex),4*i);paint() }
  return {load,paint,tint}
}
function toRGB(hex){return hex.match(/../g).map(s=>parseInt(s,16)/255)}
async function showModel(e,id){
  const request=++modelRequest;
  drag=null;
  poster.hidden=false;
  canvas.hidden=true;
  spin=.53;
  tilt=e.mount==='Ceiling' ? -.39 : (e.size?.[1]<e.size?.[0]*.4 ? .72 : .32);
  zoom=.86;
  hint.textContent='';
  if(!e.parts)return;
  hint.textContent='Загружаю 3D-модель…';
  try{
    if(viewer===undefined)viewer=buildViewer()||null;
    if(!viewer){
      hint.textContent='Для вращения нужен WebGL 2';
      return;
    }
    const buffer=await readModel(e);
    if(request===modelRequest)viewer.load(e,buffer);
  }catch(error){
    if(request!==modelRequest)return;
    canvas.hidden=true;
    poster.hidden=false;
    hint.textContent='3D недоступно. Нажми «Сбросить вид», чтобы повторить.';
  }
}
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)};
canvas.onlostpointercapture=()=>drag=null;
canvas.onpointermove=e=>{
  if(!drag)return;
  spin-=(e.clientX-drag[0])*.012;
  tilt=Math.min(1.56,Math.max(-1.56,tilt+(e.clientY-drag[1])*.012));
  drag=[e.clientX,e.clientY];viewer.paint();
};
canvas.onwheel=e=>{e.preventDefault();zoom=Math.max(.31,Math.min(4.5,zoom*Math.exp(-e.deltaY*.0012)));viewer.paint()};
new ResizeObserver(()=>{if(!canvas.hidden)viewer?.paint()}).observe(canvas);

