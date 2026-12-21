// Delta Uno: todo el juego. Se va a separar en módulos por partes (ver README).
import * as THREE from 'three';
import './style.css';
import { stats } from './stats.js';
import { APP_VERSION, FEEDBACK_URL } from './config.js';
import { REPARTO, MISIONES, PROXIMAS } from './historia/campana1.js';
import { NAVES, PALETAS, naveGeometria, naveMaterial, naveTextura } from './nave.js';
import { leerPruebaFlota, iniciarPruebaFlota } from './naves/prueba-en-juego.js';
import { NavesJuego, TIPO_ENEMIGO, NAVE_PROPIA, ESCOLTADO, mandosDesdeGiro } from './naves/juego.js';
import { createEffects, createShield } from './efectos.js';
import { createSound } from './sonido.js';
import { runIntro } from './intro.js';
import { cargarTexturas, afinar } from './texturas.js';
import { TUNE, SENS, aplicarFicha, FICHAS, factorCabeceo, COMBATE, GRAVEDAD, sustentacion } from './vuelo/ficha.js';
import { ENEMY_DEF, AIM, DIFF, NOTA_HISTORIA } from './vuelo/dificultad.js';
import { FIJADO, pasoFijado, mejorBlanco, siguienteBlanco, blancoPerdido, candidatosBlanco } from './vuelo/fijado.js';
import { REGIONES_PLANO, LUGARES, CONEXIONES, ITINERARIOS, SOL_HORA0 } from './mundo/lugares.js';
import { crearHitos } from './mundo/hitos.js';
import { crearBatalla, BANDOS_BATALLA } from './modos/batalla.js';
import { CLASES, STAT_NOMBRE, ARMAS, RANURA_NOMBRE, PINTURAS, CARROCERIAS, EQUIPO_INICIAL } from './hangar/catalogo.js';
import { Vitrina } from './naves/vitrina.js';
import NOVEDADES from '../docs/version/novedades.md?raw';
window.THREE = THREE; // las pruebas lo usan para armar matrices

(function(){
'use strict';
const $=s=>document.querySelector(s);
const stage=$('#stage'),game=$('#game'),canvas=$('#view'),hud=$('#hud');

function fatal(msg){const f=$('#fatal');f.querySelector('p').textContent=msg;f.hidden=false;hud.hidden=true;$('#loading').hidden=true;}
function sizeFallback(){game.style.width='100%';game.style.height='100%';}

if(typeof THREE==='undefined'){sizeFallback();fatal('No se pudo cargar el motor 3D. Revisá la conexión y recargá la página.');return;}
const T=THREE,V3=T.Vector3,Q=T.Quaternion;

let renderer;
const AA=(()=>{try{return (JSON.parse(localStorage.getItem('delta-uno-ajustes-v3'))||{}).quality!=='baja';}catch(e){return true;}})();
try{renderer=new T.WebGLRenderer({canvas,antialias:AA,powerPreference:'high-performance'});}
catch(e){sizeFallback();fatal('Este navegador no pudo abrir los gráficos 3D. Probá con Chrome o Safari actualizados.');return;}
renderer.setClearColor(0x0a1022);
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fatal('El teléfono cerró los gráficos 3D. Recargá la página para seguir.');});

/* ---------- Ajustes de vuelo: ver src/vuelo/ficha.js ---------- */

/* ---------- Tamaño del planeta ---------- */
const PLANET_R=21900;   // 6 veces el de la demo: ver docs/historia/proyeccion-mapa.md
const KD=PLANET_R/3650; // el relieve se mide en metros, no en grados: sin esto el planeta grande queda liso
// A empuje 100 % la vuelta entera lleva unos 15 minutos, pero entre dos regiones hay medio minuto.
const MAX_H=820;      // la cima más alta posible
const CEIL_WARN=1200; // sobre el nivel del mar: empieza el aviso de gravedad
const CEIL_PUSH=1300; // empieza a empujar hacia abajo
const CEIL_MAX=1620;  // acá el empuje ya le gana al motor a fondo

/* ---------- Combate: valores para ajustar jugando ---------- */
const DODGE_TIME=.42,DODGE_DIST=35,DODGE_COOL=3,DOUBLE_TAP=.3;
const SHIELD_MAX=100,SHIELD_DELAY=4,SHIELD_REGEN=12,ROCK_DAMAGE=35,COMBO_TIME=6;
const MISSILE_RELOAD=20,MISSILE_SPEED=COMBATE.misil,MISSILE_TURN=2.8,MISSILE_LIFE=7,MISSILE_DMG=6,SPLASH_R=28,SPLASH_DMG=2;
const REPAIR_TIME=8,REPAIR_AMOUNT=30,REPAIR_COOL=45;
const ENEMY_MAX=20;    // enemigos activos a la vez: en una zona densa entran 6 defensas de tierra, 3 escuadrones y la nodriza
const ZONE_WAKE=1500,ZONE_SLEEP=2300,ZONE_LEASH=650,ZONE_REGROW=120;
const DEG=Math.PI/180;
// Detección: cada grupo te ve si estás cerca, más lejos si estás adelante de él
const DETECT_FRONT=650,DETECT_SIDE=300,DETECT_LOSE=1300,DETECT_FORGET=3;
// Tipos de zona: cuántos enemigos, qué tan juntos y qué tan rápido se avisan entre ellos
const ZONE_KIND={
  dispersa:{name:'Dispersa',r:1000,groups:4,active:3,turrets:2,launchers:1,mix:['par','intercept','enjambre4','par'],anchor:[.4,.85],patrol:240,form:1.5,link:450,bonus:700},
  normal:{name:'Normal',r:760,groups:5,active:3,turrets:3,launchers:1,mix:['cazas','enjambre','intercept','escolta','cazas'],anchor:[.1,.7],patrol:320,form:1,link:750,bonus:1000},
  densa:{name:'Densa',r:560,groups:6,active:3,turrets:4,launchers:2,mix:['escolta','enjambre','cazas','intercept','enjambre','escolta'],anchor:[0,.4],patrol:190,form:.7,link:1100,bonus:1500}
};
const ZONE_ORDER=['dispersa','normal','densa','dispersa','normal','densa'];

const STORE='delta-uno-ajustes-v3';
// v3: "lateral" cambió de significado, así que de los ajustes viejos se conserva todo menos eso
const settings=Object.assign({mode:'asistido',invert:true,invertX:false,lateral:'dobla',sens:'media',sound:true,intro:true,flip:false,tgtCam:'camara',diff:'medio',lastMode:'conquista',touchUI:'auto',vibrate:true,stats:true,statsSeen:false,quality:'auto',shipModel:'actual',shipPaint:'actual',batSize:'campal'},(()=>{
  try{
    const cur=localStorage.getItem(STORE);if(cur)return JSON.parse(cur)||{};
    const old=JSON.parse(localStorage.getItem('delta-uno-ajustes-v2'))||{};delete old.lateral;return old;
  }catch(e){return {};}
})());
// Pintura y carrocería de las naves nuevas: las viejas ('actual', 'clasica') pasan a la del escuadrón
if(!PINTURAS.some(p=>p.id===settings.shipPaint))settings.shipPaint='guardia';
if(!CARROCERIAS.some(c=>c.id===settings.carroceria&&c.disponible))settings.carroceria='A';
function saveSettings(){try{localStorage.setItem(STORE,JSON.stringify(settings));}catch(e){}}
// Datos anónimos de uso: solo si el jugador no los apagó (ver src/stats.js)
stats.allow(()=>settings.stats!==false);
stats.watchErrors();

const reduceMotion=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches);

/* ---------- Calidad gráfica ----------
   pr: resolución máxima (sobre la del equipo); fx: cantidad de partículas; debris: restos por explosión;
   shock: onda expansiva; ship: material de la nave (con textura de paneles o liso). El suavizado de bordes
   se apaga en Baja y se aplica al volver a abrir el juego. "auto" elige según el equipo y baja sola si no da. */
const QUALITY={
  baja:{name:'baja',label:'Baja',pr:1,fx:.45,debris:6,shock:false,ship:'lisa'},
  media:{name:'media',label:'Media',pr:1.5,fx:.75,debris:12,shock:true,ship:'paneles'},
  alta:{name:'alta',label:'Alta',pr:2,fx:1,debris:20,shock:true,ship:'paneles'}
};
let GQ=QUALITY.media,autoQ='media';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const smooth01=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
const sstep=(a,b,x)=>smooth01((x-a)/(b-a));
const wrapPi=a=>{a=(a+Math.PI)%(2*Math.PI);if(a<0)a+=2*Math.PI;return a-Math.PI;};
const _v=new V3(),_v2=new V3(),_q=new Q(),_m=new T.Matrix4(),_one=new V3(1,1,1),_a=new V3(),_w=new V3(),_d=new V3(),_hit=new V3();

/* ---------- El planeta: la misma función dibuja el suelo y decide los choques. Recibe una dirección desde el centro. ---------- */
const PERM=new Uint8Array(512),VAL=new Float32Array(256);
(function(){
  let s=20261105;
  const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s;};
  const p=[];
  for(let i=0;i<256;i++){p[i]=i;VAL[i]=rnd()/4294967296;}
  for(let i=255;i>0;i--){const j=rnd()%(i+1),t=p[i];p[i]=p[j];p[j]=t;}
  for(let i=0;i<512;i++)PERM[i]=p[i&255];
})();
function vn3(x,y,z){
  const xi=Math.floor(x),yi=Math.floor(y),zi=Math.floor(z),fx=x-xi,fy=y-yi,fz=z-zi;
  const u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy),w=fz*fz*(3-2*fz);
  const X=xi&255,Y=yi&255,Z=zi&255,X1=(X+1)&255,Y1=(Y+1)&255,Z1=(Z+1)&255;
  const a=PERM[X],b=PERM[X1],aa=PERM[a+Y],ab=PERM[a+Y1],ba=PERM[b+Y],bb=PERM[b+Y1];
  const c000=VAL[PERM[aa+Z]],c100=VAL[PERM[ba+Z]],c010=VAL[PERM[ab+Z]],c110=VAL[PERM[bb+Z]];
  const c001=VAL[PERM[aa+Z1]],c101=VAL[PERM[ba+Z1]],c011=VAL[PERM[ab+Z1]],c111=VAL[PERM[bb+Z1]];
  const x00=c000+(c100-c000)*u,x10=c010+(c110-c010)*u,x01=c001+(c101-c001)*u,x11=c011+(c111-c011)*u;
  const y0=x00+(x10-x00)*v,y1=x01+(x11-x01)*v;
  return y0+(y1-y0)*w;
}
/* Las 7 regiones del plano maestro (docs/historia/plano-maestro.json, girado al marco del motor
   por scripts/plano.mjs). Cada una fija el clima de su territorio; el ruido pone el detalle.
   temp y wet son el clima que manda adentro de la región, no un empujón: el plano apila Salinas,
   Deshielo y Corona cerca del mismo polo, así que la latitud sola las dejaría a las tres congeladas.
   mar: negativo tira a océano. mesa: mesetas y paredes. alto: cuánta montaña. volc: volcanes. */
// tierra: 0 océano, 1 tierra firme. fuerza: cuánto manda sobre el ruido (bajo = deja costa irregular).
const CLIMA={
  CO:{ temp:.52, wet:.50, tierra:.50, fuerza:.38, mesa:0,   alto:-.25, volc:-1 },
  CU:{ temp:.46, wet:.74, tierra:.72, fuerza:.90, mesa:0,   alto:-.10, volc:-1 },
  MA:{ temp:.55, wet:.52, tierra:.20, fuerza:.95, mesa:0,   alto:-.60, volc:-1 },
  AG:{ temp:.50, wet:.34, tierra:.74, fuerza:.90, mesa:1.5, alto:+.18, volc:-1 },
  SA:{ temp:.84, wet:.16, tierra:.74, fuerza:.90, mesa:.25, alto:-.30, volc:-1 },
  DE:{ temp:.06, wet:.56, tierra:.70, fuerza:.85, mesa:.3,  alto:-.15, volc:-1 },
  CN:{ temp:.42, wet:.40, tierra:.76, fuerza:.92, mesa:0,   alto:+1.0, volc:+.9 }
};
const REGIONES=REGIONES_PLANO.map(r=>{
  const c=CLIMA[r.id]||CLIMA.CO;
  // El radio sale del tamaño que el plano le dibuja a la región, más un borde para que se fundan
  const km=Math.max(r.ext[0],r.ext[1])/2+1.6;
  return { id:r.id, nom:r.nombre, u:r.u, r:1-Math.cos(km*1000/PLANET_R), ...c };
});
const REGW=new Float32Array(REGIONES.length);
// Peso de cada región en un punto: 1 en el centro y 0 pasado su radio. Suave, para que no haya costuras.
function regionWeights(x,y,z){
  let sum=0;
  for(let i=0;i<REGIONES.length;i++){
    const R=REGIONES[i],u=R.u,d=x*u[0]+y*u[1]+z*u[2],t=(d-(1-R.r))/(R.r*.55);
    const w=t<=0?0:t>=1?1:t*t*(3-2*t);
    REGW[i]=w;sum+=w;
  }
  if(sum>1)for(let i=0;i<REGIONES.length;i++)REGW[i]/=sum;   // donde se tocan, se reparten
  return sum;
}
function regionAt(x,y,z){
  regionWeights(x,y,z);
  let b=-1,bw=0.18;
  for(let i=0;i<REGIONES.length;i++)if(REGW[i]>bw){bw=REGW[i];b=i;}
  return b<0?null:REGIONES[b];
}
const BIOMES=['Mar','Playa','Pradera','Bosque','Desierto','Mesetas','Hielo','Montaña','Volcán'];
const S={r:0,g:0,b:0,water:0,lava:0,strata:0,canopy:0,biome:0}; // resultado de la última muestra completa
// lod: tamaño de la malla que pregunta, para no calcular detalle que no puede mostrar. full: también calcula color y material.
function terrain(x,y,z,lod,full){
  regionWeights(x,y,z);
  let rMar=0,rFza=0,rTemp=0,rWet=0,rMesa=0,rAlto=0,rVolc=0,rW=0;
  for(let i=0;i<REGIONES.length;i++){
    const w=REGW[i];if(w<=0)continue;
    const R=REGIONES[i];rMar+=w*R.tierra*R.fuerza;rFza+=w*R.fuerza;rTemp+=w*R.temp;rWet+=w*R.wet;rMesa+=w*R.mesa;rAlto+=w*R.alto;rVolc+=w*R.volc;rW+=w;
  }
  if(rW>1){rTemp/=rW;rWet/=rW;rMar/=rW;rFza/=rW;rW=1;}
  if(rFza>0)rMar/=rFza;
  let cont=vn3(x*1.5+11.3,y*1.5+4.1,z*1.5+7.7)*.66+vn3(x*3.4+2.2,y*3.4+9.6,z*3.4+1.3)*.34;
  if(rFza>0)cont+=(rMar-cont)*Math.min(1,rFza);   // adentro de una región manda el plano, no el ruido
  const land=sstep(.40,.50,cont);
  if(land<=0&&!full)return 0;
  // Clima: más frío hacia los polos, con manchas para que las zonas no sean franjas
  const latT=1-Math.abs(x)*1.05,ruidoT=(vn3(x*2.3+5.1,y*2.3+.7,z*2.3+9.3)-.5)*.6;
  const temp=latT+(rTemp-latT)*rW+ruidoT;
  const baseW=vn3(x*2.7+31.2,y*2.7+17.4,z*2.7+2.8);
  const wet=baseW+(rWet-baseW)*rW*.85;
  const ice=1-sstep(.12,.28,temp);
  const mount=sstep(.62-rAlto*.34,.72-rAlto*.34,vn3(x*2.6+41.7,y*2.6+23.1,z*2.6+13.9))*land;
  const volc=sstep(.75-rVolc*.14,.80-rVolc*.14,vn3(x*3.3+71.3,y*3.3+37.6,z*3.3+59.2))*land*(1-mount*(rVolc>0?.2:1))*(1-ice)*(rVolc<-.5?0:1);
  let wDe=sstep(.58,.74,temp)*(1-sstep(.40,.54,wet))*(1-ice);
  let wFo=sstep(.46,.60,wet)*sstep(.24,.40,temp)*(1-ice);
  let wPl=Math.max(0,1-ice-wDe-wFo),wIc=ice;
  const wSum=wDe+wFo+wPl+wIc;wDe/=wSum;wFo/=wSum;wPl/=wSum;wIc/=wSum;

  let h=0,mesa=0,ridge=0;
  if(land>0){
    const hA=vn3(x*9.1*KD+3.3,y*9.1*KD+8.8,z*9.1*KD+1.9),hB=vn3(x*21.3*KD+6.1,y*21.3*KD+2.7,z*21.3*KD+4.4);
    if(wIc>0)h+=wIc*(22+hA*50+hB*14);           // hielo: lomas suaves
    if(wPl>0)h+=wPl*(18+hA*38+hB*10);           // pradera: lo más bajo de la tierra firme
    if(wFo>0){                                  // bosque: colinas más altas, con copas de árboles como relieve
      let f=40+hA*85+hB*22;
      if(lod<=12)f+=vn3(x*230*KD,y*230*KD,z*230*KD)*4.5;
      h+=wFo*f;
    }
    if(wDe>0||rMesa>0){                         // desierto y Las Agujas: dunas y mesetas de paredes empinadas
      let d=24+hA*42;
      mesa=sstep(.66-rMesa*.22,.72-rMesa*.22,vn3(x*6.5*KD+91.1,y*6.5*KD+11.7,z*6.5*KD+47.3)*.7+vn3(x*16.1*KD+7.9,y*16.1*KD+53.3,z*16.1*KD+29.1)*.3);
      d+=mesa*125;
      if(lod<=48){
        const ph=(x*.62+y*.38+z*.69)*PLANET_R/46+vn3(x*8.7*KD+3.1,y*8.7*KD+29.3,z*8.7*KD+77.7)*9,dn=Math.sin(ph)*.5+.5;
        d+=dn*dn*(1-mesa)*(5+11*hB);
      }
      h+=Math.max(wDe,rMesa*(1-wIc)*.75)*d;
    }
    if(mount>0||volc>0){                        // montaña y volcán: crestas, lo más alto del planeta
      const r1=1-Math.abs(2*vn3(x*7.3*KD+13.1,y*7.3*KD+5.3,z*7.3*KD+31.9)-1),r2=1-Math.abs(2*vn3(x*15.7*KD+29.9,y*15.7*KD+41.3,z*15.7*KD+3.7)-1);
      ridge=r1*r1*.62+r2*r2*r1*.28;
      /* La tercera cresta va en todos los anillos, no sólo en los de celda de 64 m o menos. Con el corte, los
         anillos de 96 y 192 m dibujaban la montaña sin ella y el de 48 m con ella, así que al acercarte a unos
         860 m la cresta cambiaba de forma de golpe: los polígonos que Santiago veía aparecer en las montañas.
         La esfera de fondo (lod 57) y las colisiones (lod 64) ya la tenían. Cuesta un ruido más por muestra,
         sólo en montaña y volcán. */
      {const r3=1-Math.abs(2*vn3(x*33.1*KD+2.3,y*33.1*KD+19.1,z*33.1*KD+67.3)-1);ridge+=r3*r3*r1*r2*.10;}
      if(mount>0)h+=(150+ridge*640-h)*mount;
      if(volc>0)h+=(90+rAlto*260+ridge*(240+rAlto*300)-h)*volc;  // en una región alta, volcanes altos
    }
    h*=land;
  }
  if(h<0)h=0;
  if(full){
    const hot=sstep(.5,.85,temp);
    let r=wPl*(.50+hot*.20)+wFo*.11+wDe*(.80-mesa*.12)+wIc*.87;
    let g=wPl*(.62-hot*.08)+wFo*.27+wDe*(.56-mesa*.17)+wIc*.93;
    let b=wPl*(.30-hot*.08)+wFo*.14+wDe*(.30-mesa*.08)+wIc*.98;
    // Mesetas: roca gris parda, no arena. Las Agujas se tiene que ver distinta del desierto.
    if(mesa>0&&rMesa>0){const k=mesa*rMesa;r+=(.47-r)*k;g+=(.42-g)*k;b+=(.36-b)*k;}
    if(mount>0){r+=(.40-r)*mount;g+=(.37-g)*mount;b+=(.38-b)*mount;}
    if(volc>0){r+=(.11-r)*volc;g+=(.10-g)*volc;b+=(.11-b)*volc;}
    // Nieve por altura, en cualquier zona lo bastante alta
    const snow=sstep(240+temp*130,310+temp*130,h)*(1-volc);  // sobre roca volcánica no cuaja: el suelo quema
    if(snow>0){r+=(.88-r)*snow;g+=(.90-g)*snow;b+=(.95-b)*snow;}
    // Costa: franja ancha para que no se vea dentada desde lejos
    const shore=sstep(0,1,land);
    r=.80+(r-.80)*shore;g=.72+(g-.72)*shore;b=.54+(b-.54)*shore;
    let water=1-sstep(0,1.2,h);
    if(water>0){
      const sh=sstep(.30,.40,cont);
      let wr=.02+.03*sh,wg=.11+.19*sh,wb=.27+.13*sh;
      wr+=(.86-wr)*ice;wg+=(.93-wg)*ice;wb+=(.98-wb)*ice; // el mar polar está congelado
      r+=(wr-r)*water;g+=(wg-g)*water;b+=(wb-b)*water;
      water*=1-ice;
    }
    S.r=r;S.g=g;S.b=b;S.water=water;
    S.lava=volc*(1-sstep(.10,.24,ridge));
    S.volc=volc;   // toda la roca volcánica está caliente, no solo los charcos de lava: de acá sale la térmica
    S.strata=Math.max(wDe,mesa*rMesa)*(1-mount)*(1-volc);
    S.canopy=wFo*land*(1-mount)*(1-volc);
    S.biome=h<1.2?(ice>.5?6:0):land<.45?1:volc>.5?8:mount>.5?7:(mesa>.5&&(rMesa>.4||wDe>.5))?5:wDe>.5?4:wIc>.5?6:wFo>.5?3:2;
  }
  return h;
}
const heightAt=(x,y,z,lod)=>terrain(x,y,z,lod,false);
// Punto más alto en los próximos 900 m en esa dirección, para reaparecer sin chocar
function clearance(u,f){
  let top=0;
  for(let t=0;t<=900;t+=60){
    const a=t/PLANET_R,c=Math.cos(a),s=Math.sin(a);
    top=Math.max(top,heightAt(u.x*c+f.x*s,u.y*c+f.y*s,u.z*c+f.z*s,64));
  }
  return top;
}
// Orientación nivelada mirando hacia f sobre el suelo local
const _bx=new V3(),_bz=new V3();
function setLevel(q,u,f){
  _bz.copy(f).addScaledVector(u,-f.dot(u));
  if(_bz.lengthSq()<1e-5){_bz.set(1,0,0).addScaledVector(u,-u.x);if(_bz.lengthSq()<1e-5)_bz.set(0,0,1);}
  _bz.normalize();
  _bx.crossVectors(_bz,u).normalize();
  _bz.negate();
  _m.makeBasis(_bx,u,_bz);q.setFromRotationMatrix(_m);
}

/* ---------- Escena ---------- */
const scene=new T.Scene();
scene.fog=new T.Fog(0xb3c9e0,500,4200);
const camera=new T.PerspectiveCamera(58,2,1,14000);
const PRUEBA_FLOTA=leerPruebaFlota();let pruebaFlota=null; // ?flota=40: naves decorativas para medir rendimiento
/* ---------- El Sol, y la hora del planeta ----------
   El Sol gira alrededor del eje del planeta (los polos son ±X), así que cada meridiano pasa por su mañana,
   su mediodía y su noche. Con el Sol quieto, el plano maestro dejaba tres de las siete regiones en noche
   permanente; girando, la hora es un dato de la misión y no una consecuencia de dónde cayó la región.
   Todo lo que ya existía reacciona solo: el cielo, las estrellas, la Vía Láctea, la niebla, la luz del hemisferio
   y el shader del terreno leen este mismo vector, así que girarlo no cuesta un cuadro más.
   SUN_BASE queda fija: la generación del mundo (dónde van las zonas y el sector de inicio) la usa para elegir
   laderas al sol, y eso tiene que dar lo mismo siempre, no depender de la hora en que se armó la partida. */
const SUN_BASE=new V3(...SOL_HORA0).normalize();  // lo da el plano: el Sol de la hora 0, sobre el ecuador
const SUN=SUN_BASE.clone();
const MOON=new V3(-.62,.2,.76).normalize(); // casi opuesta al sol: se ve llena e ilumina el lado de noche
const EJE=new V3(1,0,0);           // los polos del planeta: la temperatura del terreno sale de |x|
const DIA_S=2400;                  // un día entero del planeta: 40 minutos
let horaT=0;                       // segundos corridos dentro del día

const hemi=new T.HemisphereLight(0xa8c8ff,0xb08a66,.72);scene.add(hemi);
const sunLight=new T.DirectionalLight(0xfff0d8,.95);
sunLight.position.copy(SUN).multiplyScalar(100);
scene.add(sunLight);

/* Pone la hora del planeta: 0 = el Sol donde estaba siempre (mediodía en Costa Clara), 0,5 = la medianoche de
   ese mismo lugar. Las misiones la fijan para contar con la luz que necesitan; los modos libres la dejan correr. */
function ponerHora(frac){
  horaT=((frac%1)+1)%1*DIA_S;
  SUN.copy(SUN_BASE).applyAxisAngle(EJE,horaT/DIA_S*Math.PI*2).normalize();
  MOON.copy(SUN).negate().applyAxisAngle(EJE,.35).normalize();
  sunLight.position.copy(SUN).multiplyScalar(100);
}
const horaActual=()=>horaT/DIA_S;
let horaCorre=true;                // en las misiones se congela: la luz la decide la historia
function pasarHora(dt){ if(horaCorre)ponerHora(horaActual()+dt/DIA_S); }
/* Qué hora hay que poner para que en este punto del planeta el Sol esté a tantos grados sobre el horizonte.
   Se usa al elegir desde dónde salir: si vas a mirar Corona Negra, no sirve llegar a medianoche.
   Barre el día de a un paso y se queda con el más parecido, del lado en que el Sol está subiendo. */
const _hv=new V3();
function horaParaLuz(u,grados=32){
  const obj=Math.sin(grados*Math.PI/180);
  let mejor=0,dif=9;
  for(let k=0;k<240;k++){
    const f=k/240;
    _hv.copy(SUN_BASE).applyAxisAngle(EJE,f*Math.PI*2).normalize();
    const e=_hv.dot(u);
    _hv.copy(SUN_BASE).applyAxisAngle(EJE,(f+.004)*Math.PI*2).normalize();
    const subiendo=_hv.dot(u)>e;
    const d=Math.abs(e-obj)+(subiendo?0:.08);  // con el Sol subiendo la luz es de mañana, que queda mejor
    if(d<dif){dif=d;mejor=f;}
  }
  return mejor;
}

/* Cielo: solo pinta el fondo. El planeta lo tapa con su propia malla. Se oscurece al subir y al pasar al lado de noche. */
const airU={value:1};
const skyU={uU:{value:new V3(0,1,0)},uSun:{value:SUN},uMoon:{value:MOON},uR:{value:PLANET_R},uCamR:{value:PLANET_R+100},uAir:airU};
const sky=new T.Mesh(new T.SphereGeometry(2000,24,16),new T.ShaderMaterial({
  uniforms:skyU,side:T.BackSide,depthWrite:false,depthTest:false,fog:false,
  vertexShader:`varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`
    uniform vec3 uU;uniform vec3 uSun;uniform vec3 uMoon;uniform float uR;uniform float uCamR;uniform float uAir;varying vec3 vDir;
    void main(){
      vec3 d=normalize(vDir);
      float tanD=sqrt(max(uCamR*uCamR-uR*uR,0.));
      vec3 nP=normalize(uU*uCamR+d*tanD);
      float sunAt=dot(nP,uSun),dayR=smoothstep(-.22,.22,sunAt);
      float e=asin(clamp(dot(d,uU),-1.,1.))+acos(clamp(uR/uCamR,0.,1.));
      float u=max(e,0.);
      vec3 dayC=mix(vec3(.66,.76,.85),vec3(.15,.33,.60),smoothstep(0.,.75,u));
      vec3 nightC=vec3(.010,.016,.04);
      vec3 s=mix(nightC,mix(nightC,dayC,uAir),dayR);
      float rim=exp(-u*(9.+(1.-uAir)*26.));
      s+=rim*(vec3(1.,.56,.32)*exp(-abs(sunAt)*5.5)*.9+vec3(.60,.78,1.)*dayR*(.22+.6*(1.-uAir)));
      float sd=max(dot(d,uSun),0.);
      s+=vec3(1.,.9,.72)*(pow(sd,1100.)*2.6+pow(sd,60.)*(.1+.22*uAir));
      float mc=dot(d,uMoon);
      if(mc>.9975){
        vec3 o=(d-uMoon)/sqrt(1.-.9975*.9975);
        float r2=dot(o,o);
        vec3 n=o+uMoon*sqrt(max(1.-r2,0.));
        float l=max(dot(n,uSun),0.);
        vec3 mcol=vec3(.86,.84,.86)*(l*.85+.15)+vec3(.05,.07,.12);
        s=mix(s,mcol,(1.-smoothstep(.86,1.,r2))*(1.-dayR*uAir*.8));
      }
      gl_FragColor=vec4(s,1.);
    }`
}));
sky.frustumCulled=false;sky.renderOrder=-10;scene.add(sky);

/* Estrellas: el planeta las tapa solo, y de día con aire no se ven */
const stars=(function(){
  const n=900,p=new Float32Array(n*3),c=new Float32Array(n*3);
  for(let i=0;i<n;i++){
    const u=Math.random()*2-1,th=Math.random()*Math.PI*2,r=Math.sqrt(1-u*u);
    p[i*3]=Math.cos(th)*r*12000;p[i*3+1]=u*12000;p[i*3+2]=Math.sin(th)*r*12000;
    const b=.25+Math.random()*.75,warm=Math.random();
    c[i*3]=b;c[i*3+1]=b*(.88+warm*.12);c[i*3+2]=b*(.78+(1-warm)*.22);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('color',new T.BufferAttribute(c,3));
  const m=new T.Points(g,new T.PointsMaterial({size:1.5,sizeAttenuation:false,vertexColors:true,transparent:true,blending:T.AdditiveBlending,depthWrite:false,fog:false}));
  m.frustumCulled=false;scene.add(m);return m;
})();
// Cúpula de la Vía Láctea: aparece cuando llega la foto y deja los puntos como brillo encima
const viaLactea=(function(){
  const g=new T.SphereGeometry(12500,32,20);
  const m=new T.MeshBasicMaterial({color:0xffffff,side:T.BackSide,transparent:true,opacity:0,depthWrite:false,fog:false});
  const o=new T.Mesh(g,m);o.frustumCulled=false;o.visible=false;scene.add(o);return o;
})();
function ponerCieloNocturno(tex){
  if(!tex)return;
  viaLactea.material.map=tex;viaLactea.material.needsUpdate=true;viaLactea.visible=true;
}

/* Textura de ruido compartida: mucho más liviana para el teléfono que calcular ruido en cada píxel */
const noiseTex=(function(){
  const n=256,d=new Uint8Array(n*n*4);
  let s=90210;
  for(let i=0;i<d.length;i++){s=(s*1664525+1013904223)>>>0;d[i]=s>>>24;}
  const t=new T.DataTexture(d,n,n,T.RGBAFormat,T.UnsignedByteType);
  t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;
  return t;
})();

/* ---------- Mallas del suelo: una esfera completa fija, y anillos finos que acompañan a la nave ---------- */
const GU={
  uNoise:{value:noiseTex},uDet:{value:null},uRoca:{value:null},uOrg:{value:new T.Vector3()},uSun:{value:SUN},uMoon:{value:MOON},uTime:{value:0},uAir:airU,
  uG:{value:new V3()},uT1:{value:new V3()},uT2:{value:new V3()},uE0:{value:new V3()},uE1:{value:new V3()},uE2:{value:new V3()},uShadow:{value:0},
  // La esfera de fondo se hunde debajo de los anillos de detalle para no asomar entre ellos.
  // El hundido tiene que cubrir TODO lo que tapan los anillos (3.456 m) y volver a cero justo antes
  // de que se terminen; si no, la esfera pelea con el terreno fino y las laderas parpadean.
  uCenter:{value:new V3(0,1,0)},uSinkA:{value:Math.cos(3300/PLANET_R)},uSinkB:{value:Math.cos(3100/PLANET_R)},
  uOla:{value:new T.Vector2(1.7,0)},   // x: altura de la marejada · y: cuánto la aplasta la nave rasante
  uNave:{value:new V3()}               // dónde está la nave: de ahí se mide la transición suave entre anillos
};
/* El mar se mueve de verdad: la marejada levanta la superficie en lugar de solo pintarla. Antes el agua era
   una capa plana —el terreno recortado en cero— y toda la ola era color, así que la luz le pegaba igual en
   todos lados y contra el horizonte se veía como una chapa. Ahora los vértices de agua suben y bajan, y el
   fragmento sombrea con la normal de la ola, no con la del planeta.
   uOla.x = altura de la marejada en metros · uOla.y = cuánto la aplasta la nave al pasar rasante. */
const OLA_VS=`
  float olaH(vec3 p,float t){
    // dos trenes largos cruzados más uno corto: alcanza para que no se vea un patrón
    return sin(dot(p.xz,vec2(.0121,.0074))+t*.55)*.62
          +sin(dot(p.yz,vec2(-.0093,.0135))+t*.42)*.48
          +sin(dot(p.xy,vec2(.0247,.0191))+t*.91)*.22;
  }
  /* La pendiente de la ola, derivada a mano. El fragmento necesita la normal, no la altura, y sacarla con
     tres muestras de olaH costaba NUEVE senos por píxel de agua. La derivada da lo mismo exacto con TRES
     cosenos, y en un GPU de teléfono eso se nota: el mar ocupa media pantalla cuando volás bajo. */
  vec3 olaGrad(vec3 p,float t){
    float c1=cos(dot(p.xz,vec2(.0121,.0074))+t*.55)*.62;
    float c2=cos(dot(p.yz,vec2(-.0093,.0135))+t*.42)*.48;
    float c3=cos(dot(p.xy,vec2(.0247,.0191))+t*.91)*.22;
    return vec3(.0121*c1+.0247*c3, -.0093*c2+.0191*c3, .0074*c1+.0135*c2);
  }`;
const GROUND_VS=OLA_VS+`
  attribute vec3 aCol;attribute vec4 aMat;
  uniform float uTime;uniform vec2 uOla;uniform vec3 uG;
  varying vec3 vP;varying vec3 vN;varying vec3 vC;varying vec4 vM;varying float vOla;
  #ifdef SINK
  uniform vec3 uCenter;uniform float uSinkA;uniform float uSinkB;
  #endif
  #ifdef MORPH
  attribute vec2 aMorph;uniform vec3 uNave;
  #endif
  void main(){
    vec3 p=position;
    #ifdef MORPH
    // Transición suave entre anillos: entre 11 y 14 celdas de la nave (medido en el piso, sin la altura)
    // el vértice va pasando de la forma de su anillo a la del anillo grueso. Depende de dónde está la nave
    // y no de la grilla, así que cuando el anillo se corre no cambia nada de golpe.
    {
      vec3 dn=normalize(uNave),dv=p-uNave;dv-=dn*dot(dv,dn);
      p+=normalize(p)*aMorph.x*smoothstep(11.,14.,length(dv)/aMorph.y);
    }
    #endif
    #ifdef SINK
    vec3 dr=normalize(p);
    // 320 m: con el planeta grande los triángulos de la esfera miden 360 m de lado y entre dos
    // vértices se separan mucho del terreno de verdad, así que 70 m ya no alcanzaban
    p-=dr*smoothstep(uSinkA,uSinkB,dot(dr,uCenter))*320.;
    #endif
    vOla=0.;
    if(aMat.x>.01){
      vec3 up=normalize(p);
      float h=olaH(p,uTime)*uOla.x*aMat.x;
      // y donde pasa la nave rasante, el chorro aplasta el agua y abre un hueco
      float d=length(p-uG);
      h-=uOla.y*aMat.x*exp(-d*d/700.)*1.6;
      vOla=h;
      p+=up*h;
    }
    vP=position;vN=normal;vC=aCol;vM=aMat;   // sin desplazar: el ruido y las texturas no se tienen que mover con la ola
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;
const GROUND_FS=OLA_VS+`
  uniform sampler2D uNoise;uniform vec3 uSun;uniform vec3 uMoon;uniform float uTime;uniform float uAir;uniform vec2 uOla;
  uniform vec3 uG;uniform vec3 uT1;uniform vec3 uT2;uniform vec3 uE0;uniform vec3 uE1;uniform vec3 uE2;uniform float uShadow;
  varying vec3 vP;varying vec3 vN;varying vec3 vC;varying vec4 vM;varying float vOla;
  float tn(vec2 p){return texture2D(uNoise,p/256.).r;}
  float tri(vec3 p,vec3 w){return w.x*tn(p.yz)+w.y*tn(p.zx)+w.z*tn(p.xy);}
  #ifdef CON_TEXTURA
  uniform sampler2D uDet;uniform sampler2D uRoca;uniform vec3 uOrg;
  // Proyecta la foto según hacia dónde mira el terreno: no hace falta desplegar la esfera en UV.
  // Las coordenadas van restando uOrg (un punto cercano, redondeado a 100 m) porque a 22 km del centro
  // del planeta los números son tan grandes que la placa de video pierde el detalle y la foto sale lisa.
  vec3 triC(sampler2D s,vec3 p,vec3 w){return w.x*texture2D(s,p.yz).rgb+w.y*texture2D(s,p.zx).rgb+w.z*texture2D(s,p.xy).rgb;}
  #endif
  void main(){
    vec3 up=normalize(vP);
    vec3 rel=vP-cameraPosition;
    float dist=length(rel);
    vec3 n=normalize(vN);
    vec3 w=abs(up);w*=w;w*=w;w/=(w.x+w.y+w.z);
    float water=vM.x,lava=vM.y,strata=vM.z,canopy=vM.w;
    #ifdef CON_TEXTURA
    // El bioma sigue poniendo el color (vC); la foto pone el grano y un poco de su tono
    vec3 vL=vP-uOrg;
    vec3 dA=triC(uDet,vL/25.,w),dB=triC(uDet,vL/5.,w);
    float big=dot(dA,vec3(.3333)),fine=dot(dB,vec3(.3333));
    // la foto manda de cerca y se va diluyendo con la distancia, donde ya no se distingue
    float cerca=1.-smoothstep(300.,1800.,dist);
    vec3 cA=dA/max(big,.04),cB=dB/max(fine,.04);          // el tono de la foto, sin su brillo
    vec3 c=vC*(1.+((big-.5)*(.55+canopy*.7)+(fine-.5)*(.50+canopy*.6))*(1.-water));
    c*=mix(vec3(1.),mix(cA,cB,.45),.52*(1.-water)*cerca);
    #else
    float big=tri(vP/90.,w),fine=tri(vP/9.,w);
    vec3 c=vC*(1.+((big-.5)*(.30+canopy*.7)+(fine-.5)*(.26+canopy*.6))*(1.-water));
    #endif
    float rock=smoothstep(.16,.38,1.-dot(n,up))*(1.-water)*(1.-canopy);
    if(rock>.002){ // paredes empinadas: roca gris, o con estratos rojos en el desierto
      float st=mix(.5+.5*sin(length(vP)*.36+big*4.),.5,smoothstep(250.,900.,dist));
      vec3 rc=mix(vec3(.36,.33,.34)*(.62+big*.5)*(.7+fine*.6),mix(vec3(.30,.13,.10),vec3(.60,.35,.23),st),strata);
      #ifdef CON_TEXTURA
      vec3 rk=triC(uRoca,(vP-uOrg)/12.5,w);
      rc*=.30+rk*1.55;   // la roca de verdad, sobre el color del bioma
      #endif
      c=mix(c,rc,rock);
    }
    if(dist<150.){ // grano fino, solo en vuelo rasante: es lo que da la sensación de velocidad
      #ifdef CON_TEXTURA
      float micro=dot(triC(uDet,(vP-uOrg)/1.25,w),vec3(.3333));
      #else
      float micro=tri(vP/1.7,w);
      #endif
      c*=1.+(micro-.5)*(.52+canopy*.3)*(1.-water)*(1.-smoothstep(30.,150.,dist));
    }
    if(water>.01){ // el mar: marejada grande, olas y espuma de cerca; dan escala y movimiento para calcular la distancia
      float sw=tri(vP/75.+vec3(uTime*.018,0.,uTime*.012),w);
      float rp=tri(vP/12.+vec3(uTime*.07,0.,-uTime*.05),w);
      float farW=smoothstep(500.,2200.,dist);
      float nearW=1.-smoothstep(180.,700.,dist);
      c*=1.+((sw-.5)*.6+(rp-.5)*.45*nearW)*water*(1.-farW*.6);
      c+=vec3(.02,.05,.07)*(smoothstep(.55,.75,sw)+smoothstep(.6,.8,rp)*nearW)*water*(1.-farW*.6); // crestas más claras
      float fm=tri(vP/3.4+vec3(-uTime*.16,0.,uTime*.11),w);
      float foam=smoothstep(.70,.80,fm)*smoothstep(.45,.65,rp)*(1.-smoothstep(70.,320.,dist));
      // las crestas de la marejada se blanquean solas, que es lo que le da volumen de lejos
      foam+=smoothstep(.74,1.06,vOla/max(uOla.x,.01))*.22;
      // y el chorro de la nave rasante levanta espuma donde aplasta el agua
      float dg=length(vP-uG);
      foam+=uOla.y*exp(-dg*dg/520.)*.8;
      c=mix(c,vec3(.78,.86,.92),min(foam,1.)*.85*water);
    }
    /* La normal de la ola. Antes el mar se sombreaba con la normal del planeta, que sobre el agua es siempre
       "arriba": la luz le pegaba igual en todos lados y se veía como una chapa. De lejos la ola no se
       resuelve, así que se vuelve plana; el peso de la ola se calcula ANTES de tocar el seno, para no pagar
       nada donde no se va a ver. */
    float olaPeso=water*(1.-smoothstep(900.,3000.,dist));
    if(olaPeso>.01){
      vec3 g=olaGrad(vP,uTime)*uOla.x;
      g-=up*dot(g,up);                       // solo la parte tangente al planeta inclina la superficie
      n=normalize(mix(n,normalize(up-g),olaPeso));
    }
    float sunUp=dot(up,uSun),dayH=smoothstep(-.22,.18,sunUp);
    float l=max(dot(n,uSun),0.)*smoothstep(-.12,.08,sunUp);
    float lm=max(dot(n,uMoon),0.)*(1.-dayH);
    // noche menos oscura (dic 2026): base de noche y luz de luna más altas; antes en un teléfono no se veía el suelo
    c*=mix(vec3(.37,.42,.58),vec3(.35,.38,.42),dayH)+vec3(1.,.93,.82)*l*.82+vec3(.35,.42,.6)*lm*.8;
    if(water>.01){ // brillo del sol sobre el mar
      vec3 wn=normalize(up+(vec3(tn(vP.xz/13.+uTime*.35),tn(vP.zy/13.-uTime*.3),tn(vP.xy/13.+uTime*.25))-.5)*.12);
      c+=vec3(1.,.94,.84)*pow(max(dot(reflect(normalize(rel),wn),uSun),0.),70.)*water*dayH*1.1;
    }
    if(uShadow>.002){ // sombra triangular de la nave
      vec2 p=vec2(dot(vP-uG,uT1),dot(vP-uG,uT2));
      float m=min(dot(uE0.xy,p)+uE0.z,min(dot(uE1.xy,p)+uE1.z,dot(uE2.xy,p)+uE2.z));
      c*=1.-smoothstep(-.5,.7,m)*.6*uShadow;
    }
    if(lava>.01)c=mix(c,vec3(1.,.38,.07)*(.75+fine*.7),lava*smoothstep(.42,.58,big));
    vec3 hz=mix(vec3(.07,.10,.18),mix(vec3(.70,.79,.88),vec3(1.,.66,.46),exp(-abs(sunUp)*6.)),dayH);
    c=mix(c,hz,(1.-exp(-dist*.00026))*mix(.35,1.,uAir));
    gl_FragColor=vec4(c,1.);
  }`;
const ringMat=new T.ShaderMaterial({uniforms:GU,fog:false,defines:{MORPH:1},vertexShader:GROUND_VS,fragmentShader:GROUND_FS});
const baseMat=new T.ShaderMaterial({uniforms:GU,fog:false,defines:{SINK:1},vertexShader:GROUND_VS,fragmentShader:GROUND_FS});

/* Esfera completa con relieve, dividida en 20 caras para no dibujar las que quedan fuera de cámara. Se calcula una sola vez. */
function buildPlanet(){
  const t=(1+Math.sqrt(5))/2;
  const V=[[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]];
  const F=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]];
  const n=72,vc=10*n*n+2;
  const pos=new Float32Array(vc*3),nor=new Float32Array(vc*3),col=new Float32Array(vc*3),mat=new Float32Array(vc*4);
  const shared=new Map();
  let next=0;
  function vid(fa,fb,fc,i,j){
    const k=n-i-j;
    let key=null;
    if(i===0||j===0||k===0){ // borde de cara: el vértice se comparte con la cara vecina
      const parts=[];
      if(k)parts.push(fa*1000+k);if(i)parts.push(fb*1000+i);if(j)parts.push(fc*1000+j);
      parts.sort((a,b)=>a-b);key=parts.join('_');
      const e=shared.get(key);if(e!==undefined)return e;
    }
    const A=V[fa],B=V[fb],C=V[fc];
    let x=A[0]*k+B[0]*i+C[0]*j,y=A[1]*k+B[1]*i+C[1]*j,z=A[2]*k+B[2]*i+C[2]*j;
    const l=1/Math.sqrt(x*x+y*y+z*z);x*=l;y*=l;z*=l;
    const h=terrain(x,y,z,57,true),rad=PLANET_R+h,id=next++;
    pos[id*3]=x*rad;pos[id*3+1]=y*rad;pos[id*3+2]=z*rad;
    col[id*3]=S.r;col[id*3+1]=S.g;col[id*3+2]=S.b;
    mat[id*4]=S.water;mat[id*4+1]=S.lava;mat[id*4+2]=S.strata;mat[id*4+3]=S.canopy;
    if(key)shared.set(key,id);
    return id;
  }
  const faces=F.map(f=>{
    const grid=[];
    for(let i=0;i<=n;i++){grid[i]=[];for(let j=0;j<=n-i;j++)grid[i][j]=vid(f[0],f[1],f[2],i,j);}
    const idx=[];
    for(let i=0;i<n;i++)for(let j=0;j<n-i;j++){
      idx.push(grid[i][j],grid[i+1][j],grid[i][j+1]);
      if(i+j<n-1)idx.push(grid[i+1][j],grid[i+1][j+1],grid[i][j+1]);
    }
    return {f,idx};
  });
  const ax=new V3(),bx=new V3(),cx=new V3(),e1=new V3(),e2=new V3();
  faces.forEach(({idx})=>{
    for(let i=0;i<idx.length;i+=3){
      const a=idx[i],b=idx[i+1],c=idx[i+2];
      ax.fromArray(pos,a*3);bx.fromArray(pos,b*3);cx.fromArray(pos,c*3);
      e1.subVectors(bx,ax);e2.subVectors(cx,ax);e1.cross(e2);
      for(const v of [a,b,c]){nor[v*3]+=e1.x;nor[v*3+1]+=e1.y;nor[v*3+2]+=e1.z;}
    }
  });
  for(let i=0;i<vc;i++){
    const x=nor[i*3],y=nor[i*3+1],z=nor[i*3+2],l=1/(Math.sqrt(x*x+y*y+z*z)||1);
    nor[i*3]=x*l;nor[i*3+1]=y*l;nor[i*3+2]=z*l;
  }
  const aPos=new T.BufferAttribute(pos,3),aNor=new T.BufferAttribute(nor,3),aCol=new T.BufferAttribute(col,3),aMat=new T.BufferAttribute(mat,4);
  faces.forEach(({f,idx})=>{
    const g=new T.BufferGeometry();
    g.setAttribute('position',aPos);g.setAttribute('normal',aNor);g.setAttribute('aCol',aCol);g.setAttribute('aMat',aMat);
    g.setIndex(new T.BufferAttribute(new Uint16Array(idx),1));
    const center=new V3(V[f[0]][0]+V[f[1]][0]+V[f[2]][0],V[f[0]][1]+V[f[1]][1]+V[f[2]][1],V[f[0]][2]+V[f[1]][2]+V[f[2]][2]).normalize().multiplyScalar(PLANET_R+MAX_H/2);
    let rad=0;
    for(const vi of f){_v.fromArray(V[vi]).normalize().multiplyScalar(PLANET_R+MAX_H/2);rad=Math.max(rad,_v.distanceTo(center));}
    g.boundingSphere=new T.Sphere(center,rad+MAX_H);
    scene.add(new T.Mesh(g,baseMat));
  });
}

/* Anillos finos: una grilla plana apoyada sobre el planeta, con su origen en un punto de anclaje que se renueva al avanzar */
const RN=36,RH=RN/2,RW=RN+3;
const chart={A:new V3(0,1,0),E1:new V3(1,0,0),E2:new V3(0,0,1)};
function setAnchor(d){
  chart.A.copy(d);
  chart.E1.set(Math.abs(d.y)<.9?0:1,Math.abs(d.y)<.9?1:0,0).addScaledVector(d,Math.abs(d.y)<.9?-d.y:-d.x).normalize();
  chart.E2.crossVectors(chart.E1,d).normalize();
}
function chartDir(u,v,out){
  const A=chart.A,E=chart.E1,F=chart.E2;
  out.set(A.x*PLANET_R+E.x*u+F.x*v,A.y*PLANET_R+E.y*u+F.y*v,A.z*PLANET_R+E.z*u+F.z*v);
  return out.normalize();
}
// Anillos de detalle alrededor del jugador. Con el planeta grande hacen falta más: antes el detalle
// llegaba a 864 m y el horizonte está a 3.600 m, así que el resto se veía con los triángulos gigantes
// de la esfera de fondo. Ahora el detalle llega a 3.456 m, que es hasta donde se ve.
const rings=[6,12,24,48,96,192].map((s,k)=>{
  const vc=(RN+1)*(RN+1),pos=new Float32Array(vc*3),nor=new Float32Array(vc*3),col=new Float32Array(vc*3),mat=new Float32Array(vc*4);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(pos,3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('normal',new T.BufferAttribute(nor,3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('aCol',new T.BufferAttribute(col,3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('aMat',new T.BufferAttribute(mat,4).setUsage(T.DynamicDrawUsage));
  const mor=new Float32Array(vc*2);
  geo.setAttribute('aMorph',new T.BufferAttribute(mor,2).setUsage(T.DynamicDrawUsage));
  const idx=[];
  for(let j=0;j<RN;j++)for(let i=0;i<RN;i++){
    const ci=i-RH,cj=j-RH;
    if(k>0&&ci>=-7&&ci<7&&cj>=-7&&cj<7)continue; // el centro lo cubre el anillo más fino
    const v=j*(RN+1)+i,vz=v+RN+1;
    idx.push(v,vz,v+1,v+1,vz,vz+1);
  }
  geo.setIndex(idx);
  const mesh=new T.Mesh(geo,ringMat);mesh.frustumCulled=false;scene.add(mesh);
  return {s,k,mesh,geo,pos,nor,col,mat,mor,a:new Float32Array(RW*RW*8),b:new Float32Array(RW*RW*8),cu:NaN,cv:NaN};
});
const _t1=new V3(),_t2=new V3(),_mg=new V3();
/* ---------- Transición suave entre anillos (geomorphing) ----------
   Cada anillo tiene celdas del doble de tamaño que el anterior. Antes, donde terminaba un anillo empezaba el
   siguiente con otra forma, y al avanzar la nave esa frontera se corría de golpe: las cimas saltaban.
   Ahora cada vértice guarda cuánto le falta para tener la forma del anillo grueso (aMorph), y la placa de
   video lo va acomodando según la distancia a la nave, entre 11 y 14 celdas (ver GROUND_VS). Así en el borde
   de cada anillo los dos coinciden, y como depende de la nave y no de la grilla, nada cambia de golpe.
   Las cuentas: el anillo fino llega a 16 celdas y su nave está a menos de 1 celda del centro, así que en su
   borde visible siempre está del todo acomodado; el grueso empieza a verse a 7,5 de sus celdas, donde todavía
   no se movió. Pasadas las 16 celdas el fino baja un poco para que, donde se pisan, se vea el grueso. */
const MORPH_BAJA=.25;
// Altura que dibuja el anillo grueso r2 en un punto de su grilla (x,y en coordenadas del mapa).
// La saca de lo que r2 ya tiene calculado; si no está, la calcula igual que lo haría r2.
function alturaGruesa(r2,s2,x,y){
  if(!Number.isNaN(r2.cu)){
    const I=Math.round((x-r2.cu)/s2)+RH,J=Math.round((y-r2.cv)/s2)+RH;
    if(I>=-1&&I<=RN+1&&J>=-1&&J<=RN+1)return r2.a[((J+1)*RW+I+1)*8];
  }
  chartDir(x,y,_mg);
  return terrain(_mg.x,_mg.y,_mg.z,s2,true);
}
function updateRing(r,cu,cv){
  const s=r.s*lodK,di=Number.isNaN(r.cu)?1e6:Math.round((cu-r.cu)/s),dj=Number.isNaN(r.cv)?1e6:Math.round((cv-r.cv)/s);
  const A=r.a,B=r.b;
  // Reutiliza lo ya calculado: al avanzar solo hacen falta las filas nuevas del borde
  for(let j=0;j<RW;j++)for(let i=0;i<RW;i++){
    const o=(j*RW+i)*8,oi=i+di,oj=j+dj;
    if(oi>=0&&oi<RW&&oj>=0&&oj<RW){
      const q=(oj*RW+oi)*8;
      for(let k=0;k<8;k++)B[o+k]=A[q+k];
    }else{
      chartDir(cu+(i-1-RH)*s,cv+(j-1-RH)*s,_d);
      B[o]=terrain(_d.x,_d.y,_d.z,s,true);
      B[o+1]=S.r;B[o+2]=S.g;B[o+3]=S.b;B[o+4]=S.water;B[o+5]=S.lava;B[o+6]=S.strata;B[o+7]=S.canopy;
    }
  }
  r.a=B;r.b=A;r.cu=cu;r.cv=cv;
  const pos=r.pos,nor=r.nor,col=r.col,mat=r.mat,E1=chart.E1,E2=chart.E2,RW8=RW*8;
  const r2=rings[r.k+1]||null,s2=s*2; // el último anillo no tiene uno más grueso: ahí sigue la esfera de fondo
  for(let j=0;j<=RN;j++)for(let i=0;i<=RN;i++){
    const c=((j+1)*RW+i+1)*8,n=j*(RN+1)+i,n3=n*3,n4=n*4;
    chartDir(cu+(i-RH)*s,cv+(j-RH)*s,_d);
    const hx=B[c-8]-B[c+8],hz=B[c-RW8]-B[c+RW8];
    _t1.copy(E1).addScaledVector(_d,-E1.dot(_d));_t2.copy(E2).addScaledVector(_d,-E2.dot(_d));
    let nx=_d.x*2*s+_t1.x*hx+_t2.x*hz,ny=_d.y*2*s+_t1.y*hx+_t2.y*hz,nz=_d.z*2*s+_t1.z*hx+_t2.z*hz;
    const l=1/Math.sqrt(nx*nx+ny*ny+nz*nz);
    // el borde interior baja un poco y queda tapado por el anillo fino, para que no se vean cortes
    const dm=Math.max(Math.abs(i-RH),Math.abs(j-RH)),edge=r.k>0&&dm===7;
    let h=B[c],dg=0;
    if(r2&&dm>=6){
      // la forma del anillo grueso en este punto: sus vértices, o el medio de su lado o de su diagonal
      const x=cu+(i-RH)*s,y=cv+(j-RH)*s,pi=(i-RH)&1,pj=(j-RH)&1;
      const hg=!pi&&!pj?alturaGruesa(r2,s2,x,y)
        :pi&&!pj?(alturaGruesa(r2,s2,x-s,y)+alturaGruesa(r2,s2,x+s,y))*.5
        :!pi&&pj?(alturaGruesa(r2,s2,x,y-s)+alturaGruesa(r2,s2,x,y+s))*.5
        :(alturaGruesa(r2,s2,x+s,y-s)+alturaGruesa(r2,s2,x-s,y+s))*.5; // la diagonal con que se parte cada cuadro
      dg=hg-h;
      if(dm>16)h-=s*MORPH_BAJA; // donde se pisa con el grueso, queda abajo
    }
    r.mor[n*2]=dg;r.mor[n*2+1]=s;
    const rad=PLANET_R+h-(edge?s*.2:0);
    pos[n3]=_d.x*rad;pos[n3+1]=_d.y*rad;pos[n3+2]=_d.z*rad;
    nor[n3]=nx*l;nor[n3+1]=ny*l;nor[n3+2]=nz*l;
    col[n3]=B[c+1];col[n3+1]=B[c+2];col[n3+2]=B[c+3];
    mat[n4]=B[c+4];mat[n4+1]=B[c+5];mat[n4+2]=B[c+6];mat[n4+3]=B[c+7];
  }
  const at=r.geo.attributes;
  at.position.needsUpdate=true;at.normal.needsUpdate=true;at.aCol.needsUpdate=true;at.aMat.needsUpdate=true;at.aMorph.needsUpdate=true;
}
/* ---------- El detalle crece con la altura ----------
   Los anillos de detalle cubren siempre la misma cantidad de celdas, así que su alcance es fijo: 3.456 m.
   El horizonte, en cambio, se va cada vez más lejos a medida que subís: 2,96 km a 200 m de altura, pero
   7,35 km a 1.200 m y 11,85 km a 3.000 m. Volando bajo el límite queda escondido detrás de la curva del
   planeta y no se ve; apenas subís, el suelo se termina en un corte y aparece el escalón de la esfera base.

   La salida es que las celdas se agranden con la altura. A 3 km no se distingue una celda de 6 m de una de
   24 m, pero sí se nota que el mundo se termina. Se multiplica el tamaño de todas las celdas por lodK, que
   va en potencias de 2 para que los anillos no se rearmen todo el tiempo, y con histéresis para que volando
   justo en el límite no esté cambiando a cada rato. Los triángulos son los mismos: esto no cuesta nada. */
/* A qué altura pasa a 2, 4 y 8, y a qué altura vuelve. La histéresis es ancha a propósito: cada cambio pone
   los seis anillos a rearmar, y el código original rearmaba dos por cuadro justamente porque rearmar es caro.
   Medido volando normal con la banda angosta de antes (260/200): tres cambios en 60 s, o sea tres tirones.
   Con esta banda, volar a media altura sobre terreno irregular no los dispara. */
const LOD_SUBE=[330,1250,4600],LOD_BAJA=[150,700,3000];
let lodK=1;
function ajustarLOD(){
  const alt=Math.max(ship.alt||0,0);
  let n=lodK;
  // sube de escalón antes de que el horizonte pase el alcance; baja más tarde, para no oscilar
  while(n<lodTope&&alt>LOD_SUBE[Math.log2(n)])n*=2;
  while(n>1&&alt<LOD_BAJA[Math.log2(n)-1])n/=2;
  if(diagLod)n=diagLod;
  if(n===lodK)return false;
  lodK=n;
  // el alcance cambió: la esfera base se tiene que hundir más lejos, si no asoma por abajo de los anillos
  GU.uSinkA.value=Math.cos(3300*lodK/PLANET_R);
  GU.uSinkB.value=Math.cos(3100*lodK/PLANET_R);
  rings.forEach(r=>{r.cu=NaN;r.cv=NaN;});
  return true;
}
/* Y la cámara tiene que llegar hasta el horizonte. A 6.000 m el horizonte está a 17,3 km y el plano lejano
   cortaba en 14 km. El plano cercano sube con la altura: a 4 km de altura no hay nada a un metro de la nave,
   y subirlo es lo que mantiene la precisión del buffer de profundidad con un plano lejano tan grande. */
function ajustarCamara(){
  const alt=Math.max(ship.alt||0,0);
  const horizonte=Math.sqrt(2*PLANET_R*alt+alt*alt);
  const lejos=diagCam?14000:Math.min(lejosTope,Math.max(14000,horizonte*1.2+2000));
  /* El plano cercano sube un poco con la altura, para no perder precisión del buffer de profundidad con un
     plano lejano de 30 km. Tope de 4 m, y no más: la cámara va a unos 12 m detrás de la nave, así que un
     plano cercano más grande que eso le recorta la nave al jugador. */
  const cerca=Math.min(4,Math.max(1,alt/900));
  if(Math.abs(lejos-camera.far)>600||Math.abs(cerca-camera.near)>.6){
    camera.far=lejos;camera.near=cerca;camera.updateProjectionMatrix();
  }
}
// Como mucho dos anillos por cuadro, empezando por los cercanos: evita tirones al volar rápido
let anchored=false;
function stepTerrain(force){
  _v.copy(ship.pos).normalize();
  GU.uCenter.value.copy(_v);GU.uNave.value.copy(ship.pos);
  const A=chart.A;
  let k=PLANET_R/_v.dot(A),u=_v.dot(chart.E1)*k,w=_v.dot(chart.E2)*k;
  let budget=force?99:2;
  if(!anchored||_v.dot(A)<.2||Math.abs(u)>1800||Math.abs(w)>1800){
    setAnchor(_v);anchored=true;u=0;w=0;budget=99;
    rings.forEach(r=>{r.cu=NaN;r.cv=NaN;});
  }
  if(ajustarLOD())budget=3;   // reparte el rearme en dos cuadros en vez de clavar los seis en uno
  // En un rearme completo van primero los gruesos, así los finos encuentran calculadas las alturas de la transición
  for(const r of (budget>=99?rings.slice().reverse():rings)){
    const st=r.s*lodK*2,cu=Math.round(u/st)*st,cv=Math.round(w/st)*st;
    if((cu!==r.cu||cv!==r.cv)&&budget>0){updateRing(r,cu,cv);budget--;}
  }
  /* El hundido de la esfera de fondo se centra en el anillo más grueso tal como está dibujado, no en la nave.
     Ese anillo se corre de a 384 m (x lodK), así que su borde puede quedar hasta 192 m más cerca que su alcance
     de 3.456 m: en ese lado terminaba a 3.264 m y la esfera, centrada en la nave, recién estaba entera a
     3.300 m. Centrada en el anillo, el círculo de 3.300 m queda siempre adentro del cuadrado del anillo. */
  const rG=rings[rings.length-1];
  if(!Number.isNaN(rG.cu))chartDir(rG.cu,rG.cv,GU.uCenter.value);
}

const softTex=(function(){
  const c=document.createElement('canvas');c.width=c.height=64;
  const x=c.getContext('2d'),g=x.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.25,'rgba(255,255,255,.6)');g.addColorStop(1,'rgba(255,255,255,0)');
  x.fillStyle=g;x.fillRect(0,0,64,64);return new T.CanvasTexture(c);
})();
const glow=(color,scale)=>{const s=new T.Sprite(new T.SpriteMaterial({map:softTex,color,blending:T.AdditiveBlending,transparent:true,depthWrite:false,fog:false}));s.scale.setScalar(scale);return s;};

/* ---------- La nave: un triángulo delta. Lomo claro y panza azul para leer al toque si está dada vuelta ---------- */
const WING_L=new V3(-2.4,-.1,1.6),WING_R=new V3(2.4,-.1,1.6),TAIL=new V3(0,.05,1.7);
const shipGroup=new T.Group();scene.add(shipGroup);
// La nave del jugador: modelo y colores salen de Ajustes → Gráficos (src/nave.js). Todos tienen la misma silueta.
let shipMesh=null;
function shipMat(fog){
  return GQ.ship==='lisa'?new T.MeshLambertMaterial({vertexColors:true,fog,emissive:0x15151c,side:T.DoubleSide}):naveMaterial(T,{fog});
}
/* ---------- Naves nuevas por piezas (src/naves/) ----------
   Reemplazan a las mallas viejas del jugador, los compañeros y los enemigos caza, interceptor y pesada.
   Los drones, las torretas, los lanzamisiles y la nodriza siguen con las mallas de antes.
   main.js solo copia posición, rotación y mandos; todo lo demás vive en src/naves/. */
let naves=null,navePropia=null;
const navesActivas=()=>!!naves;
function navesIniciar(){
  if(naves)return;
  naves=new NavesJuego(scene,{detalleTex:GQ.name==='baja'?null:naveTextura(T)});
  naves.renderer=renderer;naves.setCentro(new V3(0,0,0)); // los pedazos caen hacia el centro del planeta
  navePropia=naves.agregar({id:NAVE_PROPIA,propia:true,pintura:settings.shipPaint});
  if(shipMesh)shipMesh.visible=false;
  acomodarPuntosNave();
}
// Las llamas, las bocas de los cañones y las luces salen del diseño nuevo, no de NAVES[modelo]
function acomodarPuntosNave(){
  if(!navesActivas())return;
  const P=naves.puntos(NAVE_PROPIA);
  if(!P)return;
  flames.forEach((f,i)=>{const e=P.motores[i]||P.motores[0];if(!e)return;f.cone.position.set(e[0],e[1],e[2]);f.glow.position.set(e[0],e[1],e[2]+.08);});
  if(P.bocas&&P.bocas.length>=2){muzzleL.fromArray(P.bocas[0]);muzzleR.fromArray(P.bocas[1]);flashL.position.copy(muzzleL);flashR.position.copy(muzzleR);}
}
// Mandos del jugador: lo que está pidiendo con la palanca, no lo que terminó haciendo la nave
function navesMandosJugador(){
  const m=navePropia.mandos;
  // input.x: palanca a los costados. input.y: tirar o empujar. Los botones de tonel mandan el alabeo.
  const btn=(input.rollL?1:0)-(input.rollR?1:0);
  m.roll=clamp(btn||input.x,-1,1);
  m.pitch=clamp(input.y,-1,1);
  m.yaw=clamp(btn?0:input.x*.35,-1,1);   // en asistido la nave dobla con el alabeo: un poco de timón acompaña
  m.empuje=clamp(ship.throttle,0,1);m.turbo=(ship.tf||0)>.05;m.freno=ship.throttle<.08;m.velocidad=ship.speed;
}
function buildPlayerShip(){
  if(shipMesh){shipGroup.remove(shipMesh);shipMesh.geometry.dispose();shipMesh.material.dispose();}
  if(navesActivas()){shipMesh=null;}
  const model=NAVES[settings.shipModel]?settings.shipModel:'actual',paint=PALETAS[settings.shipPaint]?settings.shipPaint:'actual';
  shipMesh=new T.Mesh(naveGeometria(T,model,paint),shipMat(false));
  shipGroup.add(shipMesh);
  const N=NAVES[model];
  if(typeof flames!=='undefined')flames.forEach((f,i)=>{const e=N.engines[i]||N.engines[0];f.cone.position.set(e[0],e[1],e[2]);f.glow.position.set(e[0],e[1],e[2]+.08);});
  muzzleL.fromArray(N.muzzles[0]);muzzleR.fromArray(N.muzzles[1]);flashL.position.copy(muzzleL);flashR.position.copy(muzzleR);
}
(function buildShip(){
  // luces de navegación: rojo a babor, verde a estribor
  const nl=glow(0xff3b30,.6);nl.position.copy(WING_L);shipGroup.add(nl);
  const nr=glow(0x3dff8b,.6);nr.position.copy(WING_R);shipGroup.add(nr);
})();
const flames=[-.55,.55].map(x=>{
  const g=new T.ConeGeometry(.27,1,10);g.rotateX(Math.PI/2);g.translate(0,0,.5);
  const m=new T.Mesh(g,new T.MeshBasicMaterial({color:0x4fd8c8,blending:T.AdditiveBlending,transparent:true,depthWrite:false,fog:false}));
  m.position.set(x,.04,1.42);shipGroup.add(m);
  const s=glow(0x7ff0e1,2);s.position.set(x,.04,1.5);shipGroup.add(s);
  return {cone:m,glow:s};
});
const muzzleL=new V3(-1.55,-.02,.3),muzzleR=new V3(1.55,-.02,.3);
const flashL=glow(0xbafff5,1.8),flashR=glow(0xbafff5,1.8);
flashL.position.copy(muzzleL);flashR.position.copy(muzzleR);flashL.material.opacity=flashR.material.opacity=0;
shipGroup.add(flashL,flashR);
buildPlayerShip();

/* ---------- Estado ---------- */
const ship={pos:new V3(),q:new Q(),vel:new V3(0,0,-TUNE.cruise*TUNE.vmax),speed:TUNE.cruise*TUNE.vmax,fall:0,grav:0,w:new V3(),throttle:TUNE.cruise,pull:0,turn:0,bank:0,pitchA:0,heading:0,cool:0,side:0,rocks:0,kills:0,alt:100,biome:2,thin:0,tf:0,turnBtn:0,t:0};
const input={x:0,y:0,rollL:false,rollR:false,fire:false};
const fwd=new V3(0,0,-1),right=new V3(1,0,0),up=new V3(0,1,0),U=new V3(0,1,0); // U: el arriba local, desde el centro del planeta
let horiz=1;
let dead=0,inv=0; // dead: segundos hasta reaparecer. inv: segundos sin poder chocar.
let heat=0,overheat=0,hull=TUNE.hull,shield=SHIELD_MAX,shieldWait=0,bounceT=0,hitInv=0;
const dodge={t:0,cool:0,dir:0,side:new V3()};
let missileRegen=true; // las misiones pueden arrancar sin que los misiles se recarguen solos
let missiles=TUNE.missiles,missileT=0,lockOn=false,lockTarget=null,lockP=0,lockBeep=0,repairT=0,repairCool=0,repairFxT=0;
let camTarget=null,camBlend=0,tgtTimer=0,tgtHint=false; // camTarget: el enemigo elegido con el botón Blanco
const TGT_HOLD=FIJADO.tgtHold;
let score=0,combo=0,lastKill=-99,record=(()=>{try{return +localStorage.getItem('delta-uno-record')||0;}catch(e){return 0;}})();
const camFwd=new V3(0,0,-1),camUp=new V3(0,1,0),_upT=new V3(),_look=new V3();

// Punto de partida: de día, en verde, con vía libre y una montaña bien visible adelante
(function pickStart(){
  let s=7321;
  const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
  const cand=new V3(),f=new V3(),e=new V3(),n=new V3(),q=new V3();
  let best=-1,bestU=new V3(0,1,0),bestF=new V3(0,0,-1),bestH=120;
  for(let c=0;c<220;c++){
    cand.set(rnd()*1.5-.75,1,rnd()*1.5-.75).normalize();
    if(cand.dot(SUN_BASE)<.42)continue;
    const h0=terrain(cand.x,cand.y,cand.z,64,true),bio=S.biome;
    if((bio!==2&&bio!==3)||h0<3)continue;
    e.set(1,0,0).addScaledVector(cand,-cand.x).normalize();n.crossVectors(cand,e);
    for(let k=0;k<8;k++){
      const a=k/8*Math.PI*2;
      f.copy(e).multiplyScalar(Math.cos(a)).addScaledVector(n,Math.sin(a));
      let near=0,far=0;
      for(let t=0;t<=1700;t+=170){
        const ang=t/PLANET_R,cc=Math.cos(ang),ss=Math.sin(ang);
        q.copy(cand).multiplyScalar(cc).addScaledVector(f,ss);
        const h=heightAt(q.x,q.y,q.z,64);
        if(t<=680)near=Math.max(near,h);else far=Math.max(far,h);
      }
      const score=far-near*1.3+f.dot(SUN_BASE)*60;
      if(far>260&&near<h0+90&&score>best){best=score;bestU.copy(cand);bestF.copy(f);bestH=near;}
    }
  }
  U.copy(bestU);
  setLevel(ship.q,U,bestF);
  ship.pos.copy(U).multiplyScalar(PLANET_R+bestH+105);
  fwd.set(0,0,-1).applyQuaternion(ship.q);right.set(1,0,0).applyQuaternion(ship.q);up.set(0,1,0).applyQuaternion(ship.q);
  ship.vel.copy(fwd).multiplyScalar(ship.speed);
  camFwd.copy(fwd);camUp.copy(U);
})();

const origenCasa=U.clone(),origenCasaF=fwd.clone();  // Costa Clara: de donde sale el juego normal
/* El punto desde donde arranca la partida. Vuelo libre lo puede mover a cualquiera de los 37 hitos
   (acceso de pruebas a regiones, entrega P1); los demás modos salen siempre de casa. */
const origenU=origenCasa.clone(),origenF=origenCasaF.clone();
let origenId=null;  // null = casa
function ponerOrigen(id){
  const c=id&&hitos&&hitos.centros.get(id);
  origenId=c?id:null;
  origenU.copy(c?c.u:origenCasa);
  // adelante: una tangente al suelo en ese punto, mirando hacia el polo norte del mapa
  if(c){
    _v.set(0,1,0);_v.addScaledVector(origenU,-_v.dot(origenU));
    if(_v.lengthSq()<1e-6)_v.set(1,0,0).addScaledVector(origenU,-origenU.x);
    origenF.copy(_v).normalize();
  }else origenF.copy(origenCasaF);
  // y la hora se acomoda para que el lugar esté con luz: de noche no se ve nada de lo que vas a mirar
  ponerHora(origenId?horaParaLuz(origenU):0);
  return origenId;
}

/* ---------- Física de vuelo ---------- */
const POLE=new V3(-1,0,0),_e=new V3(),_n=new V3();
function headingNow(){
  _e.crossVectors(POLE,U);
  if(_e.lengthSq()<1e-6)return ship.heading;
  _e.normalize();_n.crossVectors(U,_e);
  return (Math.atan2(fwd.dot(_e),fwd.dot(_n))*180/Math.PI+360)%360;
}
function stepFlight(dt){
  const s=ship,k=SENS[settings.sens]||1,assisted=settings.mode==='asistido';
  U.copy(s.pos).normalize();
  fwd.set(0,0,-1).applyQuaternion(s.q);right.set(1,0,0).applyQuaternion(s.q);up.set(0,1,0).applyQuaternion(s.q);
  const py=input.y*(settings.invert?-1:1); // como avión: palanca abajo levanta la trompa
  const sx=input.x*(settings.invertX?-1:1);
  const dodging=dodge.t>0;
  const btn=dodging?0:(input.rollL?1:0)-(input.rollR?1:0); // +1: botón izquierdo
  // turnIn: inclinar y doblar (-1 izquierda). rollIn: girar sobre el eje (+1 izquierda).
  let turnIn=sx,rollIn=btn;
  if(assisted&&settings.lateral==='rota'){ // palanca gira sobre el eje, botones inclinan y doblan
    s.turnBtn+=(-btn-s.turnBtn)*(1-Math.exp(-7*dt)); // entra de a poco: un toque corto corrige poco
    if(Math.abs(s.turnBtn)<.003)s.turnBtn=0;
    turnIn=s.turnBtn;rollIn=-sx;
  }else s.turnBtn=0;
  const fu=fwd.dot(U),ru=right.dot(U);
  const bank=Math.atan2(ru,up.dot(U)); // >0: ala derecha arriba, inclinada a la izquierda
  horiz=smooth01((1-Math.abs(fu))/.12); // 0 mirando recto arriba o abajo, donde la inclinación no tiene sentido

  // Techo: al subir falta presión, el motor rinde menos y la trompa cae
  const r0=s.pos.length(),altSea=r0-PLANET_R;
  const thin=s.thin=sstep(CEIL_PUSH,CEIL_MAX,altSea);
  // Gravedad regulada: entre GRAVEDAD.baja y el techo se va sintiendo de a poco; además, muy lento las alas no sostienen
  const grav=s.grav=sstep(GRAVEDAD.baja,GRAVEDAD.alta,altSea),sust=sustentacion(s.speed,TUNE.vmax);
  const term=s.termica=stepTermica(dt);   // térmica volcánica: ver TERMICA

  let wx=py*TUNE.pitch*k*factorCabeceo(s.speed,TUNE.vmax),wy=0,wz=0,headingInput=0;
  if(term>.02){ // el aire caliente no sube parejo: sacude la trompa y el alabeo
    s.termT=(s.termT||0)+dt;
    wx+=Math.sin(s.termT*5.3)*Math.sin(s.termT*2.1+1.7)*term*TERMICA.sacudon;
    wz+=Math.sin(s.termT*3.7+.9)*Math.sin(s.termT*1.6)*term*TERMICA.sacudon*1.4;
  }
  if(thin>0&&fu>-.25)wx-=thin*1.7;
  if(fu>0)wx-=grav*.4*Math.min(1,fu*4); // subiendo con gravedad, la trompa se va hacia abajo (volando nivelado no molesta)
  if(fu>-.5)wx-=(1-sust)*.7*horiz;          // sin velocidad, las alas no sostienen y la trompa cae
  if(assisted){
    headingInput=-turnIn*TUNE.yaw*k*horiz;
    if(Math.abs(rollIn)>.02){wz=rollIn*TUNE.roll*k;}
    else{
      const err=wrapPi(-turnIn*TUNE.maxBank-bank);
      // trompa a fondo y sin doblar: deja hacer un rizo completo sin nivelar
      const hold=Math.abs(turnIn)>.02?1:1-Math.min(1,Math.abs(py)*1.15);
      wz=clamp(err*TUNE.level,-TUNE.roll,TUNE.roll)*hold*horiz+(-turnIn*TUNE.roll*.55*k)*(1-horiz);
    }
  }else if(settings.lateral==='rota'){ // palanca alerón, botones timón
    wz=-sx*TUNE.roll*k;
    wy=btn*TUNE.rudder*k;
  }else{ // palanca timón: mueve la trompa sin inclinar. Botones alerón: la nave queda inclinada.
    wy=-sx*TUNE.rudder*k;
    wz=btn*TUNE.roll*k;
  }
  if(dodging)wz=0;
  const a=1-Math.exp(-TUNE.resp*dt),ap=1-Math.exp(-TUNE.pitchResp*dt);
  s.w.x+=(wx-s.w.x)*ap;s.w.y+=(wy-s.w.y)*a;s.w.z+=(wz-s.w.z)*a;

  _q.set(s.w.x*dt*.5,s.w.y*dt*.5,s.w.z*dt*.5,1).normalize();
  s.q.multiply(_q);
  if(dodging){ // la evasión hace un giro completo mientras se desplaza
    _q.setFromAxisAngle(Z_AXIS,dodge.dir*Math.PI*2/DODGE_TIME*Math.min(dt,dodge.t));
    s.q.multiply(_q);
  }

  // Giro coordinado: estar inclinada hace doblar, igual que un avión. Se aplica sobre la vertical local para que la nariz no se caiga.
  const lift=clamp(s.speed/45,.2,1);
  s.turn=TUNE.bankTurn*k*(assisted?1:.75)*ru*lift;
  _q.setFromAxisAngle(U,(s.turn+headingInput)*dt);
  s.q.premultiply(_q).normalize();

  const thrustNow=overheat>0?TUNE.overheatThrust:s.throttle;
  s.speed+=(thrustNow*TUNE.vmax*(1-thin*.5)-s.speed)*(1-Math.exp(-TUNE.engine*dt));
  if(grav>0&&fu>0)s.speed=Math.max(0,s.speed-grav*fu*9*dt); // subir con gravedad cuesta velocidad
  // Caída: se acumula mientras las alas no sostienen o la gravedad aprieta, y se va cuando vuelven a sostener
  const g=GRAVEDAD.caida*((1-sust)+grav*.35);
  s.fall=g>.05?Math.min(45,(s.fall||0)+g*dt):Math.max(0,(s.fall||0)-30*dt);
  fwd.set(0,0,-1).applyQuaternion(s.q);
  s.vel.lerp(_v.copy(fwd).multiplyScalar(s.speed),1-Math.exp(-(bounceT>0?1.2:TUNE.grip)*dt));

  // Avanza sobre la esfera: al moverse, la nave y su velocidad giran con el suelo. Por eso volar recto da la vuelta al planeta.
  const vr=s.vel.dot(U);
  s.pos.addScaledVector(s.vel,dt);
  s.pos.setLength(r0+vr*dt-thin*175*dt-(s.fall||0)*dt+term*TERMICA.subida*dt);
  if(dodging){ // desplazamiento lateral: rápido al medio, suave al principio y al final
    const u=1-dodge.t/DODGE_TIME;
    s.pos.addScaledVector(dodge.side,DODGE_DIST/DODGE_TIME*(Math.PI/2)*Math.sin(Math.PI*u)*dt);
  }
  _v.copy(s.pos).normalize();
  _q.setFromUnitVectors(U,_v);
  s.q.premultiply(_q).normalize();
  s.vel.applyQuaternion(_q);camFwd.applyQuaternion(_q);camUp.applyQuaternion(_q);
  U.copy(_v);
  if(thin>.02&&!reduceMotion)shake=Math.max(shake,thin*.45);

  fwd.set(0,0,-1).applyQuaternion(s.q);right.set(1,0,0).applyQuaternion(s.q);up.set(0,1,0).applyQuaternion(s.q);
  s.bank=Math.atan2(right.dot(U),up.dot(U));
  s.pitchA=Math.asin(clamp(fwd.dot(U),-1,1));
  s.heading=headingNow();
  s.pull=(Math.abs(s.w.x)+Math.abs(s.turn+headingInput))*(s.speed/TUNE.vmax);

  shipGroup.position.copy(s.pos);shipGroup.quaternion.copy(s.q);
}

/* ---------- Cámara de persecución: la nariz la sigue rápido, el "arriba" despacio, y así se ve la nave rotar contra el horizonte ---------- */
let shake=0,lastFov=0;
const _cd=new V3(),fogDay=new T.Color(.70,.79,.88),fogNight=new T.Color(.07,.10,.18);
const _tD=new V3(),_ax=new V3();
// Gira el vector v hacia t una fracción k del ángulo, sin pasar por cero cuando t queda del otro lado
function turnToward(v,t,k){
  const ang=Math.acos(clamp(v.dot(t),-1,1));
  if(ang<1e-5)return;
  _ax.crossVectors(v,t);
  if(_ax.lengthSq()<1e-10)_ax.copy(camUp);
  _ax.normalize();
  _q.setFromAxisAngle(_ax,ang*k);v.applyQuaternion(_q).normalize();
}
const CAM_TGT_MAX=35*Math.PI/180,_tAx=new V3();
function stepCamera(dt,time){
  const sf=ship.speed/TUNE.vmax,tf=ship.tf=sstep(.52,.95,sf); // tf: cuánto turbo hay en este momento
  // Con un blanco elegido, la cámara se pone detrás de la nave en la línea hacia el enemigo: se ven los dos
  const tgtCam=camTarget&&camTarget.on&&settings.tgtCam==='camara'&&dead<=0;
  let wantF=fwd;
  if(tgtCam){
    _tD.copy(camTarget.pos).sub(ship.pos);
    const dd=_tD.length();
    _tD.divideScalar(dd||1);
    const near=sstep(20,55,dd); // muy cerca, vuelve a mirar hacia adelante para no marear
    if(near<1)_tD.lerp(fwd,1-near).normalize();
    // gira como mucho 35° desde la trompa: la nave siempre se ve de atrás y no perdés para dónde vas.
    // Si el blanco queda más afuera, lo señala la flecha en el borde de la pantalla.
    const ang=Math.acos(clamp(fwd.dot(_tD),-1,1));
    if(ang>CAM_TGT_MAX){_tAx.crossVectors(fwd,_tD);if(_tAx.lengthSq()>1e-8){_tAx.normalize();_tD.copy(fwd).applyAxisAngle(_tAx,CAM_TGT_MAX);}else _tD.copy(fwd);}
    wantF=_tD;
  }
  camBlend+=((tgtCam?1:0)-camBlend)*(1-Math.exp(-3.5*dt));
  turnToward(camFwd,wantF,1-Math.exp(-(tgtCam?4.2:7)*dt));
  _upT.copy(up);
  if(settings.mode==='asistido')_upT.addScaledVector(U,.9*horiz*horiz);
  if(camBlend>.01)_upT.addScaledVector(U,2.2*camBlend); // mirando al blanco, el horizonte queda más derecho
  if(_upT.lengthSq()<1e-4)_upT.copy(up);
  _upT.normalize();
  camUp.lerp(_upT,1-Math.exp(-2.8*dt));
  camUp.addScaledVector(camFwd,-camUp.dot(camFwd));
  if(camUp.lengthSq()<1e-4)camUp.copy(up);
  camUp.normalize();
  const cp=camera.position;
  cp.copy(ship.pos).addScaledVector(camFwd,-(11.5+tf*5+camBlend*3)).addScaledVector(camUp,5.2+camBlend*1.4);
  let camR=cp.length();
  _cd.copy(cp).divideScalar(camR);
  const camFloor=PLANET_R+heightAt(_cd.x,_cd.y,_cd.z,16)+1.8;
  if(camR<camFloor){cp.copy(_cd).multiplyScalar(camFloor);camR=camFloor;} // la cámara no se mete bajo tierra
  if(shake>.001){
    cp.x+=(Math.random()-.5)*shake;cp.y+=(Math.random()-.5)*shake;cp.z+=(Math.random()-.5)*shake;
    shake*=Math.exp(-5*dt);
  }
  camera.up.copy(camUp);
  // Cuanto más alto, más mira hacia abajo: el horizonte cae con la altura. Con tope, para que la mira nunca salga de cuadro.
  const dip=Math.acos(clamp(PLANET_R/Math.max(camR,PLANET_R),0,1));
  camera.lookAt(_look.copy(ship.pos).addScaledVector(camFwd,20+camBlend*16).addScaledVector(U,-Math.min(Math.tan(dip*.5),.2)*31*(1-camBlend)));
  const fov=reduceMotion?60:62+tf*15;
  if(Math.abs(fov-lastFov)>.04){camera.fov=fov;camera.updateProjectionMatrix();lastFov=fov;}
  sky.position.copy(cp);stars.position.copy(cp);viaLactea.position.copy(cp);
  GU.uOrg.value.set(Math.round(cp.x/100)*100,Math.round(cp.y/100)*100,Math.round(cp.z/100)*100);
  // Luz y aire según dónde está la cámara: más alto hay menos aire, y del otro lado del planeta es de noche
  const air=Math.exp(-Math.max(camR-PLANET_R,0)/550),sunH=_cd.dot(SUN),dayL=sstep(-.14,.14,sunH);
  airU.value=air;
  skyU.uU.value.copy(_cd);skyU.uCamR.value=camR;
  GU.uTime.value=time;
  stars.material.opacity=clamp(1-sstep(-.2,.2,sunH)*air*1.2,0,1);
  if(viaLactea.visible)viaLactea.material.opacity=stars.material.opacity*.85;
  hemi.position.copy(_cd);hemi.intensity=.42+.12*dayL; // de noche las naves también se tienen que ver
  sunLight.intensity=.72*dayL;
  scene.fog.color.copy(fogNight).lerp(fogDay,sstep(-.22,.18,sunH));
}

/* Sombra de la nave en el suelo: la mejor pista para calcular la altura. Cae hacia adelante para que siempre entre en cuadro, y se acerca a la nave a medida que bajás. */
const SHADOW_PTS=[new V3(0,0,-3),WING_L,WING_R],_sh=[new T.Vector2(),new T.Vector2(),new T.Vector2()],_hf=new V3(),_g=new V3(),_tA=new V3(),_tB=new V3();
function updateShadow(){
  const rad=ship.pos.length(),g=heightAt(U.x,U.y,U.z,0),vis=dead>0?0:1-sstep(60,170,rad-PLANET_R-g);
  GU.uShadow.value=vis;
  if(vis<=.002)return;
  _hf.copy(fwd).addScaledVector(U,-fwd.dot(U));
  const hfl=_hf.length();
  if(hfl>1e-3)_tB.copy(_hf).divideScalar(hfl);else _tB.copy(right).addScaledVector(U,-right.dot(U)).normalize();
  _tA.crossVectors(_tB,U).normalize();
  _g.copy(U).multiplyScalar(PLANET_R+g);
  GU.uG.value.copy(_g);GU.uT1.value.copy(_tA);GU.uT2.value.copy(_tB);
  SHADOW_PTS.forEach((pt,i)=>{
    _a.copy(pt).applyQuaternion(ship.q).add(ship.pos);
    const t=Math.max(_a.length()-PLANET_R-g,0)*.9;
    _a.sub(_g);
    _sh[i].set(_a.dot(_tA),_a.dot(_tB)+t*hfl);
  });
  const A=_sh[0],B=_sh[1],C=_sh[2],area=(B.x-A.x)*(C.y-A.y)-(B.y-A.y)*(C.x-A.x);
  if(Math.abs(area)<.05){GU.uShadow.value=0;return;} // nave de canto: casi no proyecta
  const sg=area>0?1:-1;
  [[A,B,GU.uE0],[B,C,GU.uE1],[C,A,GU.uE2]].forEach(e=>{
    const p=e[0],q=e[1];
    let nx=-(q.y-p.y)*sg,ny=(q.x-p.x)*sg;
    const l=1/(Math.sqrt(nx*nx+ny*ny)||1);nx*=l;ny*=l;
    e[2].value.set(nx,ny,-(nx*p.x+ny*p.y));
  });
}

/* ---------- Estelas ---------- */
function Ribbon(n,r,g,b){
  this.n=n;this.pos=new Float32Array(n*6);this.col=new Float32Array(n*6);this.amt=new Float32Array(n);this.r=r;this.g=g;this.b=b;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(this.pos,3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('color',new T.BufferAttribute(this.col,3).setUsage(T.DynamicDrawUsage));
  const idx=[];for(let i=0;i<n-1;i++){const a=i*2;idx.push(a,a+1,a+2,a+1,a+3,a+2);}
  geo.setIndex(idx);this.geo=geo;
  const m=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,blending:T.AdditiveBlending,transparent:true,depthWrite:false,side:T.DoubleSide,fog:false}));
  m.frustumCulled=false;scene.add(m);
}
Ribbon.prototype.push=function(p,w,amt){
  const P=this.pos,C=this.col,A=this.amt,n=this.n,cam=camera.position;
  P.copyWithin(6,0,(n-1)*6);A.copyWithin(1,0,n-1);
  P[0]=p.x+w.x;P[1]=p.y+w.y;P[2]=p.z+w.z;P[3]=p.x-w.x;P[4]=p.y-w.y;P[5]=p.z-w.z;A[0]=amt;
  for(let i=0;i<n;i++){
    const j=i*6,cx=(P[j]+P[j+3])*.5-cam.x,cy=(P[j+1]+P[j+4])*.5-cam.y,cz=(P[j+2]+P[j+5])*.5-cam.z;
    const f=A[i]*Math.pow(1-i/(n-1),1.25)*smooth01((Math.sqrt(cx*cx+cy*cy+cz*cz)-7)/18);
    C[j]=C[j+3]=this.r*f;C[j+1]=C[j+4]=this.g*f;C[j+2]=C[j+5]=this.b*f;
  }
  this.geo.attributes.position.needsUpdate=true;this.geo.attributes.color.needsUpdate=true;
};
const trailL=new Ribbon(64,.86,.92,1),trailR=new Ribbon(64,.86,.92,1),trailE=new Ribbon(64,.34,.86,.8);
let contrail=0;
function stepTrails(dt){
  const target=Math.max(smooth01((ship.pull-.32)/.7),ship.tf*.8);
  contrail+=((dead>0?0:target)-contrail)*(1-Math.exp(-6*dt));
  const live=dead>0?0:1;
  _w.copy(up).multiplyScalar(.055);
  _a.copy(WING_L).applyQuaternion(ship.q).add(ship.pos);trailL.push(_a,_w,contrail*.6);
  _a.copy(WING_R).applyQuaternion(ship.q).add(ship.pos);trailR.push(_a,_w,contrail*.6);
  _w.copy(right).multiplyScalar(.17);
  _a.copy(TAIL).applyQuaternion(ship.q).add(ship.pos);trailE.push(_a,_w,live*(.1+ship.speed/TUNE.vmax*.34));
  const th=ship.speed/TUNE.vmax,fl=.82+Math.random()*.36;
  flames.forEach(f=>{f.cone.scale.set(1,1,(.45+th*2.6)*fl);f.glow.scale.setScalar((.5+th*.95)*fl);f.glow.material.opacity=.3+th*.4;});
}

/* ---------- Polvo: rayas que dan la sensación de velocidad ---------- */
const DUST=170,DUST_BOX=190;
const dustBase=new Float32Array(DUST*3),dustPos=new Float32Array(DUST*6),dustCol=new Float32Array(DUST*6);
for(let i=0;i<DUST*3;i++)dustBase[i]=Math.random()*DUST_BOX;
const dustGeo=new T.BufferGeometry();
dustGeo.setAttribute('position',new T.BufferAttribute(dustPos,3).setUsage(T.DynamicDrawUsage));
dustGeo.setAttribute('color',new T.BufferAttribute(dustCol,3).setUsage(T.DynamicDrawUsage));
const dust=new T.LineSegments(dustGeo,new T.LineBasicMaterial({vertexColors:true,blending:T.AdditiveBlending,transparent:true,depthWrite:false,fog:false}));
dust.frustumCulled=false;scene.add(dust);
function stepDust(){
  const c=camera.position,v=ship.vel,len=.08+ship.tf*.14,h=DUST_BOX/2,bright=clamp(ship.speed/TUNE.vmax*1.7,.15,1);
  for(let i=0;i<DUST;i++){
    const b=i*3,j=i*6;
    const rx=(((dustBase[b]-c.x)%DUST_BOX)+DUST_BOX)%DUST_BOX-h;
    const ry=(((dustBase[b+1]-c.y)%DUST_BOX)+DUST_BOX)%DUST_BOX-h;
    const rz=(((dustBase[b+2]-c.z)%DUST_BOX)+DUST_BOX)%DUST_BOX-h;
    const x=c.x+rx,y=c.y+ry,z=c.z+rz;
    dustPos[j]=x;dustPos[j+1]=y;dustPos[j+2]=z;
    dustPos[j+3]=x-v.x*len;dustPos[j+4]=y-v.y*len;dustPos[j+5]=z-v.z*len;
    const f=bright*(1-Math.min(1,Math.sqrt(rx*rx+ry*ry+rz*rz)/h))*.95;
    dustCol[j]=f;dustCol[j+1]=f*.95;dustCol[j+2]=f*.88;
  }
  dustGeo.attributes.position.needsUpdate=true;dustGeo.attributes.color.needsUpdate=true;
}

/* ---------- Rocas: sólidas y de tamaño fijo, repartidas por todo el planeta. Unas apoyadas en el suelo, otras flotando. ---------- */
const rockRadius=(seed,x,y,z)=>1+.26*Math.sin(x*3.1+seed*1.7)*Math.cos(y*2.7-seed)+.15*Math.sin(z*5.3+seed*2.9);
const rockGeos=[0,1,2,3].map(seed=>{
  const g=new T.IcosahedronGeometry(1,1),p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    _v.fromBufferAttribute(p,i);
    _v.multiplyScalar(rockRadius(seed,_v.x,_v.y,_v.z));p.setXYZ(i,_v.x,_v.y,_v.z);
  }
  g.computeVertexNormals();return g;
});
const ROCK_N=520,ROCK_POOL=110,ROCK_SEE=1250,ROCK_HIDE=1600;
const ROCK_HEX=[0x74677a,0x8a6250,0x8f8a96];
// Solo las rocas cercanas ocupan una malla: así puede haber cientos sin pesar
const rockPool=[];
for(let i=0;i<ROCK_POOL;i++){
  const m=new T.Mesh(rockGeos[0],new T.MeshLambertMaterial({color:ROCK_HEX[0]}));
  m.visible=false;scene.add(m);rockPool.push(m);
}
const rocks=[],activeRocks=[];
const _rl=new V3(),_iq=new Q();
let rockSeed=424242;
const rockRnd=()=>{rockSeed=(rockSeed*1664525+1013904223)>>>0;return rockSeed/4294967296;};
function randomDir(out){const z=rockRnd()*2-1,t=rockRnd()*Math.PI*2,s=Math.sqrt(1-z*z);return out.set(Math.cos(t)*s,z,Math.sin(t)*s);}
function sizeRock(r){r.bound=r.r*Math.max(r.sx,r.sy,r.sz)*1.45;r.hp=Math.ceil(r.r/9);if(r.mesh)r.mesh.scale.set(r.r*r.sx,r.r*r.sy,r.r*r.sz);}
function seatRock(r){
  const h=heightAt(r.dir.x,r.dir.y,r.dir.z,0);
  r.onGround=r.ground&&h>1.5; // sobre el mar, las de suelo no tienen dónde apoyarse y flotan
  r.pos.copy(r.dir).multiplyScalar(PLANET_R+(r.onGround?h-r.r*.3:h+r.lift));
}
function placeRockAt(r,world){
  r.dir.copy(world).normalize();
  r.ground=false;r.onGround=false;
  r.lift=world.length()-PLANET_R-heightAt(r.dir.x,r.dir.y,r.dir.z,0);
  r.pos.copy(world);
}
for(let i=0;i<ROCK_N;i++){
  const ground=i%5<2,rr=(ground?6:5)+Math.pow(rockRnd(),1.7)*(ground?26:20);
  const rock={mesh:null,dir:new V3(),pos:new V3(),seed:i%4,hex:ROCK_HEX[i%3],ground,onGround:false,r:rr,lift:rr*1.7+25+Math.pow(rockRnd(),1.5)*380,hp:1,bound:1,
    sx:.8+rockRnd()*.45,sy:.75+rockRnd()*.45,sz:.8+rockRnd()*.45,
    spin:new V3(rockRnd()-.5,rockRnd()-.5,rockRnd()-.5).normalize(),rate:.08+rockRnd()*.3,q:new Q()};
  rock.q.setFromAxisAngle(rock.spin,rockRnd()*6);
  randomDir(rock.dir);
  sizeRock(rock);seatRock(rock);
  rocks.push(rock);
}
// El primer tramo queda libre, salvo tres rocas a los costados de la ruta para tener blanco desde el primer segundo
for(const r of rocks){
  const d=r.pos.distanceTo(ship.pos);
  if(d<1000){randomDir(r.dir);seatRock(r);while(r.pos.distanceTo(ship.pos)<1000){randomDir(r.dir);seatRock(r);}}
}
[[-34,14,170,9],[46,-14,250,13],[-6,44,340,18]].forEach((d,i)=>{
  const r=rocks[i];
  r.r=d[3];sizeRock(r);
  _v.copy(ship.pos).addScaledVector(right,d[0]).addScaledVector(U,d[1]).addScaledVector(fwd,d[2]);
  placeRockAt(r,_v);
});
function takeRock(r){
  const m=rockPool.pop();
  m.geometry=rockGeos[r.seed];m.material.color.setHex(r.hex);
  m.scale.set(r.r*r.sx,r.r*r.sy,r.r*r.sz);m.quaternion.copy(r.q);m.position.copy(r.pos);m.visible=true;
  r.mesh=m;
}
function freeRock(r){
  r.q.copy(r.mesh.quaternion);r.mesh.visible=false;rockPool.push(r.mesh);r.mesh=null;
}
// ¿Este punto está dentro de la forma que se ve de la roca? Sirve igual para la nave y para los disparos.
function insideRock(r,pt){
  _rl.copy(pt).sub(r.pos).applyQuaternion(_iq.copy(r.mesh.quaternion).conjugate());
  const x=_rl.x/(r.r*r.sx),y=_rl.y/(r.r*r.sy),z=_rl.z/(r.r*r.sz),len=Math.sqrt(x*x+y*y+z*z);
  if(len>1.5)return false;
  if(len<1e-4)return true;
  return len<rockRadius(r.seed,x/len,y/len,z/len)*.95;
}
// La roca destruida vuelve lejos, oculta por la distancia: nunca aparece a la vista
function respawnRock(r){
  if(r.mesh)freeRock(r);
  do{randomDir(r.dir);seatRock(r);}while(r.pos.distanceTo(ship.pos)<ROCK_HIDE+60);
  r.hp=Math.ceil(r.r/9);
}
function stepRocks(dt){
  const p=ship.pos,canHit=dead<=0,hide2=ROCK_HIDE*ROCK_HIDE; // las rocas son sólidas siempre, también en los segundos de gracia
  activeRocks.length=0;
  for(const r of rocks){
    const dx=r.pos.x-p.x,dy=r.pos.y-p.y,dz=r.pos.z-p.z,d2=dx*dx+dy*dy+dz*dz;
    if(d2>=hide2){if(r.mesh)freeRock(r);continue;}
    if(!r.mesh){if(!rockPool.length)continue;takeRock(r);}
    activeRocks.push(r);
    const d=Math.sqrt(d2),al=1-sstep(ROCK_SEE,ROCK_HIDE,d),m=r.mesh,mat=m.material;
    mat.transparent=al<.995;mat.opacity=mat.transparent?al:1;
    if(!r.onGround){_q.setFromAxisAngle(r.spin,r.rate*dt);m.quaternion.premultiply(_q);}
    if(canHit&&d<r.bound+3.4){
      for(const pt of SHIP_PTS){
        _a.copy(pt).applyQuaternion(ship.q).add(p);
        if(insideRock(r,_a)){rockHit(r);break;}
      }
    }
  }
}

/* ---------- Explosión según la distancia ----------
   Medido en la Batalla campal: una y media explosión por segundo, con una distancia mediana de 1.822 m y 39
   de cada 61 a más de 1.200 m. Cada una gastaba 15 partículas de fuego, 9 de humo, 8 restos y una onda
   expansiva a tamaño completo, para algo que a esa distancia es un punto. Las ondas son transparencias
   aditivas grandes, que es lo que ahoga a un GPU de teléfono.
   De cerca no cambia nada; de lejos se achica, pierde la onda, y más allá de 3,5 km no se dibuja. */
function nivelExplosion(pos){
  const d=ship.pos.distanceTo(pos);
  return d>3500?'nada':d<350?'entera':d<1200?'chica':'destello';
}
function explosionA(pos,radio){
  switch(nivelExplosion(pos)){
    case 'nada':return;                                  // ni se ve: no vale un solo píxel
    case 'entera':explode(pos,radio);return;             // cerca, entera, con onda expansiva
    case 'chica':explode(pos,Math.min(radio,3.6));return;// bajo 4 no hay onda expansiva
    default:burst(pos,8,34,1,.72,.38,.55);               // lejos: un destello y nada más
  }
}
/* Le pega a una pieza de un hito. Si la tira abajo, la revienta con fuego y restos, como cae una nave.
   mio: el tiro salió del jugador, así que suma puntos. Si no, es un choque o un tiro enemigo. */
function romperCaja(caja,punto,mio,dano){
  const r=hitos.pegar(caja,dano||1);
  if(r==='nada')return false;
  if(r==='daño'){burst(punto,16,38,.62,.58,.52,.9);sfxTick();return true;}
  const tam=Math.max(caja.half.x,caja.half.y,caja.half.z);
  explode(caja.centro,Math.min(tam,26));   // explode ya hace el ruido y el sacudón
  if(mio)addScore(Math.round(10+tam*1.6),false);
  return true;
}
/* ---------- Batalla campal ----------
   Tres bandos peleando entre sí, para ver cómo se ve y cuánto cuesta. La lógica vive en src/modos/batalla.js,
   aparte de la IA de enemigos del juego; acá solo se la arma, se la dibuja y se la conecta con el jugador. */
let batalla=null,batallaBalas=null;
/* Tamaño de los bandos y meta de bajas. El jugador cuenta aparte, así que guardia:19 + él son 20 contra 20 y 20.
   Santiago lo pidió así: "que el bando que llegue a cierta cantidad de bajas gane, ejemplo el que llegue
   primero a 100". El tamaño se elige en la pantalla de preparación (BATALLA_TAMANOS). */
const BATALLA_TAMANOS=[
  {id:'chica',nombre:'Escaramuza',n:{guardia:5,directorio:6,desligados:6},meta:25},
  {id:'media',nombre:'Batalla',n:{guardia:11,directorio:12,desligados:12},meta:50},
  {id:'campal',nombre:'Batalla campal',n:{guardia:19,directorio:20,desligados:20},meta:100},
  {id:'enorme',nombre:'Frente abierto',n:{guardia:29,directorio:30,desligados:30},meta:150}
];
function batallaTamano(){return BATALLA_TAMANOS.find(t=>t.id===settings.batSize)||BATALLA_TAMANOS[2];}
const elBatScore=$('#batScore');
let batBajasTot=-1;
const BAT_BALA_MAX=320;
function batallaIniciar(){
  if(!batalla)batalla=crearBatalla(T,{naves,PLANET_R,heightAt});
  if(!batallaBalas){
    /* 0,55 de ancho y no 0,34, y además se engorda con la distancia (ver más abajo). La pelea ajena pasa a
       200-900 m del jugador, y a 400 m una bala de 0,34 m mide 0,26 píxeles: no se ve. Santiago lo dijo así:
       "no veo las balas que me están disparando". De cerca queda del grosor de los disparos propios. */
    batallaBalas=new T.InstancedMesh(new T.BoxGeometry(.55,.55,14),
      new T.MeshBasicMaterial({vertexColors:true,blending:T.AdditiveBlending,transparent:true,depthWrite:false,fog:false}),BAT_BALA_MAX);
    batallaBalas.instanceMatrix.setUsage(T.DynamicDrawUsage);batallaBalas.frustumCulled=false;batallaBalas.count=0;
    scene.add(batallaBalas);
  }
  batallaBalas.visible=true;
  return batalla;
}
function batallaParar(){
  if(batalla)batalla.limpiar();
  if(batallaBalas){batallaBalas.count=0;batallaBalas.visible=false;}
  if(elBatScore)elBatScore.hidden=true;
}
const _bq=new Q(),_bf=new V3(),_bc=new T.Color(),_UZ=new V3(0,0,1),_bcen=new V3(),_bsc=new V3();
let batAviso=0;
const _bobj={pos:new V3(),label:''};
/* Dónde está el revoleo, para que el jugador sepa volver. Medido: la batalla no se dispersa —cada nave tiene
   un rival a unos 80 m— pero el jugador que vuela derecho se va a 4 km en medio minuto y no tiene cómo saberlo. */
let batObjT=-1,batObjV=null;
function batallaObjetivo(){
  // una vez por cuadro y se reparte: lo piden el HUD, el aviso y el paso de la batalla
  if(batObjT===run.t)return batObjV;
  batObjT=run.t;batObjV=batallaObjetivoCalc();
  return batObjV;
}
function batallaObjetivoCalc(){
  if(!batalla)return null;
  const vivos=batalla.combatientes.filter(c=>!c.esJugador&&c.muerto<=0);
  if(!vivos.length)return null;
  _bcen.set(0,0,0);
  for(const c of vivos)_bcen.add(c.pos);
  _bcen.divideScalar(vivos.length);
  const d=ship.pos.distanceTo(_bcen);
  if(d<700)return null;                       // estás adentro: sin marca, que no moleste
  _bobj.pos.copy(_bcen);_bobj.label='Combate '+Math.round(d);return _bobj;
}
/* Registro de los últimos golpes recibidos en la batalla: quién, desde qué distancia, y si en ese momento
   estaba dibujado como nave o era una baliza. Sirve para medir el reclamo de Santiago sin adivinar. */
const batGolpes=[];
let avisoGolpe=-9;
function anotarGolpe(g){
  const d=g.de?g.de.pos.distanceTo(ship.pos):-1;
  /* Marcar al que tiró, para que el HUD le pinte la marca y se pueda ver DE QUIÉN viene. Sin esto el escudo
     bajaba y no había forma de saber cuál de las cuarenta marcas naranjas era la que te estaba pegando. */
  if(g.de&&g.de.ent)g.de.ent.golpeoT=ship.t;
  if(d>0&&ship.t-avisoGolpe>2.5&&dead<=0){
    avisoGolpe=ship.t;
    const b=BANDOS_BATALLA.find(x=>x.id===g.bando);
    toast(((b&&b.nombre)||'Un rival')+' te tira desde '+Math.round(d)+' m',1.5);
  }
  batGolpes.push({t:+ship.t.toFixed(1),bando:g.bando,dist:Math.round(d),roce:g.roce,
    comoNave:d>=0&&d<900,enPantalla:g.de?enCuadro(g.de.pos):false});
  if(batGolpes.length>60)batGolpes.shift();
}
/* Marcador de bajas de los tres bandos. Se redibuja sólo cuando cae alguien, no cada cuadro: tocar el DOM
   60 veces por segundo para escribir los mismos tres números es tirar cuadros a la basura. */
function refrescarMarcadorBat(){
  if(!batalla||run.mode!=='batalla'){if(!elBatScore.hidden)elBatScore.hidden=true;return;}
  const b=batalla.bajas(),meta=batalla.meta();
  elBatScore.textContent='';
  for(const B of BANDOS_BATALLA){
    const s=document.createElement('span');
    if(B.id==='guardia')s.className='yo';
    const pt=document.createElement('s');
    pt.style.background='#'+B.color.toString(16).padStart(6,'0');
    const bo=document.createElement('b');bo.textContent=b[B.id]||0;
    s.append(pt,bo);
    elBatScore.append(s);
  }
  const i=document.createElement('i');i.textContent='/ '+meta;
  elBatScore.append(i);
  elBatScore.hidden=false;
}
// ¿este punto del mundo cae dentro de la pantalla?
const _ec=new V3();
function enCuadro(p){
  _ec.copy(p).project(camera);
  return _ec.z>-1&&_ec.z<1&&Math.abs(_ec.x)<=1&&Math.abs(_ec.y)<=1;
}
function stepBatalla(dt){
  if(!batalla||run.mode!=='batalla')return;
  const r=batalla.paso(dt,{pos:ship.pos,quat:ship.q,bando:'guardia',vivo:dead<=0&&inv<=0,vel:ship.speed,
    blanco:(target&&target.bat)||(lockTarget&&lockTarget.bat)||null});   // las escoltas atacan lo que elegiste
  batAviso-=dt;
  if(batAviso<=0&&dead<=0){
    const o=batallaObjetivo();
    if(o&&ship.pos.distanceTo(o.pos)>1800){toast('Te alejás del combate',1.6);batAviso=8;}
  }
  for(const m of r.muertes)explosionA(m.pos,9);
  /* El marcador se refresca cuando cambia el total, no cuando llega una muerte por el paso: las bajas que
     hace el jugador se anotan desde hitEnemy, fuera del paso, y por ese camino no aparecen en r.muertes.
     Mirar el total son tres sumas por cuadro y no se puede desincronizar. */
  const bj=batalla.bajas(),tot=bj.guardia+bj.directorio+bj.desligados;
  if(tot!==batBajasTot){batBajasTot=tot;refrescarMarcadorBat();}
  // gana el primero que llega a la meta de bajas
  const gana=batalla.ganador();
  if(gana&&endEl.hidden){run.batGanador=gana;showEnd(gana==='guardia'?'victoria':'derrota');return;}
  // con la dirección, no con null: así el arco del HUD te dice de dónde vino, como con cualquier otro tiro
  if(r.impactosJugador>0)damage(r.impactosJugador*4,r.impactoDir);
  for(const g of r.golpes)anotarGolpe(g);
  // dibujar las balas: una sola llamada para todas
  let n=0;
  for(const z of batalla.balas){
    if(n>=BAT_BALA_MAX)break;
    _bf.copy(z.v).normalize();
    _bq.setFromUnitVectors(_UZ,_bf);
    // engordar con la distancia: lo que a 60 m es un tiro fino, a 800 m tiene que seguir midiendo un píxel
    const dz=z.p.distanceTo(camera.position);
    _bsc.set(1,1,1).multiplyScalar(Math.min(6,Math.max(1,dz/120)));
    _bsc.z=Math.min(2.2,Math.max(1,dz/300));
    _m.compose(z.p,_bq,_bsc);
    batallaBalas.setMatrixAt(n,_m);
    batallaBalas.setColorAt(n,_bc.setHex(z.color));
    n++;
  }
  batallaBalas.count=n;
  batallaBalas.instanceMatrix.needsUpdate=true;
  if(batallaBalas.instanceColor)batallaBalas.instanceColor.needsUpdate=true;
}
/* ---------- Los 37 hitos del plano maestro ----------
   Los lugares con nombre, en bloques, para que el mundo se lea como habitado y las misiones tengan a dónde ir.
   Una sola malla instanciada: 37 lugares cuestan una llamada de dibujo. */
let hitos=null;
function hitosIniciar(){
  if(hitos)return hitos;
  hitos=crearHitos(T,scene,{PLANET_R,heightAt});
  return hitos;
}
hitosIniciar();

/* ---------- Disparos ---------- */
const BOLT_MAX=48,BOLT_SPEED=COMBATE.balas,BOLT_LIFE=1.15,FIRE_EVERY=.115;
const boltMesh=new T.InstancedMesh(new T.BoxGeometry(.3,.3,8),new T.MeshBasicMaterial({color:0xb4fff4,blending:T.AdditiveBlending,transparent:true,depthWrite:false,fog:false}),BOLT_MAX);
boltMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);boltMesh.frustumCulled=false;boltMesh.count=0;scene.add(boltMesh);
const bolts=Array.from({length:BOLT_MAX},()=>({on:false,p:new V3(),prev:new V3(),v:new V3(),q:new Q(),life:0}));
let boltNext=0;
const Z_AXIS=new V3(0,0,1);
function spawnBolt(){
  const side=ship.side=1-ship.side,local=side?muzzleR:muzzleL;
  const b=bolts[boltNext];boltNext=(boltNext+1)%BOLT_MAX;
  b.p.copy(local).applyQuaternion(ship.q).add(ship.pos);b.prev.copy(b.p);
  _v.copy(ship.pos).addScaledVector(fwd,240).sub(b.p).normalize();
  if(target&&targetAssist>0){ // asistencia suave: si la mira está cerca del punto de impacto, el tiro se corrige hacia ahí
    _v2.copy(leadPoint).sub(b.p).normalize();
    _v.lerp(_v2,targetAssist).normalize();
  }
  b.q.setFromUnitVectors(Z_AXIS,_v);
  b.v.copy(_v).multiplyScalar(BOLT_SPEED+ship.speed);
  b.life=BOLT_LIFE;b.on=true;
  (side?flashR:flashL).material.opacity=1;
  sfxShot();
}
function segmentSphereHit(a,b,c,rad){
  _v.copy(b).sub(a);_v2.copy(c).sub(a);
  const len2=_v.lengthSq(),t=len2>0?clamp(_v2.dot(_v)/len2,0,1):0;
  _v2.copy(a).addScaledVector(_v,t);
  return _v2.distanceToSquared(c)<=rad*rad?_v2:null;
}
function stepBolts(dt){
  ship.cool-=dt;
  if(input.fire&&dead<=0&&ship.cool<=0){spawnBolt();ship.cool=FIRE_EVERY;}
  let count=0;
  for(const b of bolts){
    if(!b.on)continue;
    b.prev.copy(b.p);b.p.addScaledVector(b.v,dt);b.life-=dt;
    if(b.life<=0){b.on=false;continue;}
    const br=b.p.length();
    if(br-PLANET_R<MAX_H&&br<=PLANET_R+heightAt(b.p.x/br,b.p.y/br,b.p.z/br,64)){ // el planeta también frena los disparos
      burst(b.p,9,24,.5,.6,.5,.4);sfxTick();b.on=false;continue;
    }
    for(const e of enemies){
      const h=segmentSphereHit(b.prev,b.p,e.pos,e.def.hit);
      if(!h)continue;
      _hit.copy(h);b.on=false;hitEnemy(e,_hit);
      break;
    }
    if(!b.on)continue;
    for(const r of activeRocks){
      if(!r.mesh||!segmentSphereHit(b.prev,b.p,r.pos,r.bound+1))continue;
      let hit=false;
      for(let t=0;t<=1.001;t+=.2){_hit.copy(b.prev).lerp(b.p,t);if(insideRock(r,_hit)){hit=true;break;}}
      if(!hit)continue;
      b.on=false;r.hp--;
      if(r.hp<=0){explode(r.pos,r.r);ship.rocks++;addScore(20,false);maybeDrop(r.pos,.25);respawnRock(r);}
      else{burst(_hit,14,46,.45,.75,1,.95);sfxTick();}
      break;
    }
    if(!b.on)continue;
    if(batalla&&run.mode==='batalla'){ // los combatientes de la batalla también se comen los tiros
      const caido=batalla.golpeDelJugador(b.p,'guardia');
      if(caido!==undefined){
        b.on=false;
        if(caido){explosionA(caido.pos,9);ship.kills++;addScore(60,true);}
        else{burst(b.p,14,46,.45,.75,1,.95);sfxTick();}
        continue;
      }
    }
    if(hitos){ // las construcciones de los 37 hitos también paran y se comen los tiros
      const caja=hitos.golpea(b.p,.45);
      if(caja){b.on=false;romperCaja(caja,b.p,true);continue;}
    }
    _m.compose(b.p,b.q,_one);boltMesh.setMatrixAt(count++,_m);
  }
  boltMesh.count=count;boltMesh.instanceMatrix.needsUpdate=true;
  const fade=Math.exp(-22*dt);flashL.material.opacity*=fade;flashR.material.opacity*=fade;
}

/* ---------- Explosiones ---------- */
const P_MAX=460;
const pPos=new Float32Array(P_MAX*3),pCol=new Float32Array(P_MAX*3),pVel=new Float32Array(P_MAX*3),pBase=new Float32Array(P_MAX*3),pLife=new Float32Array(P_MAX),pMaxL=new Float32Array(P_MAX);
let pNext=0;
const pGeo=new T.BufferGeometry();
pGeo.setAttribute('position',new T.BufferAttribute(pPos,3).setUsage(T.DynamicDrawUsage));
pGeo.setAttribute('color',new T.BufferAttribute(pCol,3).setUsage(T.DynamicDrawUsage));
const pPoints=new T.Points(pGeo,new T.PointsMaterial({size:2.1,map:softTex,vertexColors:true,transparent:true,blending:T.AdditiveBlending,depthWrite:false,sizeAttenuation:true,fog:false}));
pPoints.frustumCulled=false;scene.add(pPoints);
function burst(at,n,speed,life,r,g,b){
  for(let i=0;i<n;i++){
    const k=pNext;pNext=(pNext+1)%P_MAX;
    const j=k*3;
    _v2.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize().multiplyScalar(speed*(.3+Math.random()*.85));
    pPos[j]=at.x;pPos[j+1]=at.y;pPos[j+2]=at.z;
    pVel[j]=_v2.x+ship.vel.x*.2;pVel[j+1]=_v2.y+ship.vel.y*.2;pVel[j+2]=_v2.z+ship.vel.z*.2;
    pBase[j]=r;pBase[j+1]=g;pBase[j+2]=b;
    pLife[k]=pMaxL[k]=life*(.55+Math.random()*.6);
  }
}
const flashes=Array.from({length:5},()=>{const s=glow(0xffc48a,1);s.material.opacity=0;scene.add(s);return {s,t:1,size:1};});
let flashNext=0;
const FX=createEffects(T,scene,camera,()=>GQ); // fuego, humo, restos y onda expansiva (src/efectos.js)
function explode(at,radius){
  const c=at.clone();
  burst(c,Math.round(Math.min(60,20+radius*2)*GQ.fx),30+radius*5,1.1,1,.66,.34);
  burst(c,Math.round(Math.min(24,8+radius)*GQ.fx),14+radius*2.6,1.5,.9,.86,.82);
  FX.explode(c,radius);
  const f=flashes[flashNext];flashNext=(flashNext+1)%flashes.length;
  f.s.position.copy(c);f.t=0;f.size=radius*5+10;
  sfxBoom(radius,c);
  shake=reduceMotion?0:Math.max(shake,Math.min(1.4,radius*.05*(120/(40+c.distanceTo(ship.pos)))));
}
function stepParticles(dt){
  const drag=Math.exp(-1.1*dt);
  for(let k=0;k<P_MAX;k++){
    if(pLife[k]<=0)continue;
    const j=k*3;
    pLife[k]-=dt;
    pPos[j]+=pVel[j]*dt;pPos[j+1]+=pVel[j+1]*dt;pPos[j+2]+=pVel[j+2]*dt;
    pVel[j]*=drag;pVel[j+1]*=drag;pVel[j+2]*=drag;
    const f=pLife[k]<=0?0:Math.pow(pLife[k]/pMaxL[k],1.4);
    pCol[j]=pBase[j]*f;pCol[j+1]=pBase[j+1]*f;pCol[j+2]=pBase[j+2]*f;
  }
  pGeo.attributes.position.needsUpdate=true;pGeo.attributes.color.needsUpdate=true;
  for(const f of flashes){
    if(f.t>=1)continue;
    f.t=Math.min(1,f.t+dt/.38);
    f.s.scale.setScalar(f.size*(.45+f.t*.75));
    f.s.material.opacity=(1-f.t)*(1-f.t);
  }
}

/* ---------- Choques: el planeta y las rocas destruyen la nave. Reaparece sola, con unos segundos de gracia ---------- */
const SHIP_PTS=[new V3(0,0,-3),WING_L,WING_R,new V3(0,-.3,.7),new V3(0,.6,.55)];
const CRASH_TIME=2.6,GRACE=2.4,GRACIA_PISO=30,SUELO_AVISO=35,SUELO_SIEMPRE=12;
const crashMsg=$('#crashMsg'),warnEl=$('#warn');
const CRASH_TEXT={combate:'Nave destruida',suelo:'Te estrellaste contra el planeta',mar:'Te estrellaste contra el mar',sector:'Saliste del sector'};
let warning=false,sueloCerca=false,sueloPrev=-1e9,warnDt=0,amenazaEnCartel=false,thinWarn=false,warnT=0,beepT=0,puffT=0;
function crash(kind){
  const out=kind==='sector'; // salir del sector de una misión: se pierde la parte, sin explosión
  if(dead>0||(inv>0&&!out))return;
  dead=out?1.8:CRASH_TIME;
  run.crashes++;
  stats.track('caida',{causa:kind,t_partida:Math.round(run.t),cerca_de:curZone?curZone.kind.name:run.mode==='historia'&&mis.def?mis.def.id:undefined});
  const at=ship.pos.clone();
  if(!out){explode(at,24);burst(at,60,70,1.3,1,.8,.55);shipGroup.visible=false;shake=reduceMotion?0:3.4;
    if(navesActivas()&&kind==='combate')naves.romper(navePropia,ship.vel);} // derribada: se parte; contra el suelo, la explosión alcanza
  ship.w.set(0,0,0);ship.vel.set(0,0,0);
  crashMsg.textContent=CRASH_TEXT[kind];
  const card=document.createElement('small');
  card.textContent=onCrash();
  crashMsg.appendChild(card);
  crashMsg.hidden=false;
  warning=false;sueloCerca=false;sueloPrev=-1e9;amenazaEnCartel=false;warnEl.hidden=true;
  hull=0;shield=0;
  lockCancel();repairT=0;camTarget=null;
}
function respawn(){
  dead=0;inv=GRACE;
  U.copy(ship.pos).normalize();
  _hf.copy(fwd);
  // Si cayó en una zona enemiga, reaparece afuera y mirando hacia afuera
  groups.forEach(g=>{g.alert=false;g.lostT=0;});
  [roamZone,waveZone,carrierZone].forEach(z=>{z.seen=false;});
  if(run.mode==='carrera')raceRespawnSpot(U,_hf); // en la carrera vuelve al último anillo
  else if(run.mode==='historia')histRestart(U,_hf); // en una misión se repite la parte
  else for(const z of zones){
    z.seen=false;
    if(z.state!=='hostil')continue;
    if(arcTo(U,z.dir)<z.r+ZONE_LEASH){
      _a.copy(U).addScaledVector(z.dir,-U.dot(z.dir));
      if(_a.lengthSq()<1e-6)_a.copy(z.e1);
      _a.normalize();
      const ang=(z.r+ZONE_LEASH+150)/PLANET_R,c=Math.cos(ang),sn=Math.sin(ang);
      U.copy(z.dir).multiplyScalar(c).addScaledVector(_a,sn).normalize();
      _hf.copy(z.dir).multiplyScalar(-sn).addScaledVector(_a,c);
    }
  }
  resetVitals();
  if(run.mode==='historia'&&mis.P)histApplyStart(mis.P); // la parte puede arrancar con menos, según la historia
  if(run.mode==='libre'){score=0;combo=0;} // en Conquista y Supervivencia los puntos se conservan entre vidas
  shipAt(U,_hf,75);
  ship.speed=Math.max(ship.speed,25);ship.vel.copy(fwd).multiplyScalar(ship.speed);
  shipGroup.visible=true;crashMsg.hidden=true;
  run.prev.copy(ship.pos);
}
function resetVitals(){
  hull=TUNE.hull;shield=SHIELD_MAX;shieldWait=0;heat=0;overheat=0;bounceT=0;hitInv=0;
  dodge.t=0;dodge.cool=0;
  missiles=TUNE.missiles;missileT=0;repairT=0;repairCool=0;lockCancel();
  rockets.forEach(m=>{m.on=false;m.mesh.visible=false;});
  ship.throttle=TUNE.cruise;turbo.on=false;showThrust();
  bolts.forEach(b=>{b.on=false;});eBolts.forEach(b=>{b.on=false;});
}
// Pone la nave nivelada sobre la dirección u, mirando hacia f, a "extra" metros sobre lo más alto del terreno
function shipAt(u,f,extra){
  anchored=false;
  U.copy(u);
  setLevel(ship.q,U,f);
  ship.w.set(0,0,0);
  fwd.set(0,0,-1).applyQuaternion(ship.q);right.set(1,0,0).applyQuaternion(ship.q);up.set(0,1,0).applyQuaternion(ship.q);
  ship.pos.copy(U).multiplyScalar(PLANET_R+clearance(U,fwd)+extra);
  ship.alt=ship.pos.length()-PLANET_R-heightAt(U.x,U.y,U.z,0);ship.bank=0;ship.pitchA=0;
  ship.vel.copy(fwd).multiplyScalar(ship.speed);
  camFwd.copy(fwd);camUp.copy(U);
  shipGroup.position.copy(ship.pos);shipGroup.quaternion.copy(ship.q);
}
function groundCheck(dt){
  const p=ship.pos,rad=p.length(),g=terrain(U.x,U.y,U.z,0,true);
  ship.biome=S.biome;
  ship.lava=S.lava;ship.volc=S.volc;   // roca volcánica caliente: de acá salen las térmicas (ver TERMICA)
  ship.alt=rad-PLANET_R-g;
  const overWater=S.water>.5;
  /* Volar rasante sobre el mar lo aplasta y levanta espuma. Se apaga a los 60 m, porque más arriba el chorro
     ya no llega al agua, y necesita velocidad: una nave quieta no abre nada. El shader hace el resto. */
  const rasante=overWater?(1-sstep(8,60,Math.max(ship.alt,0)))*sstep(25,110,ship.speed):0;
  GU.uOla.value.y+=(rasante-GU.uOla.value.y)*(1-Math.exp(-7*dt));
  const pr=S.r,pg=S.g,pb=S.b;
  if(inv>0){
    /* Durante la gracia el suelo no mata, pero tampoco puede dejar la nave pegada a una ladera: antes la
       sostenía a 6 m, rozando, y al terminarse la gracia el primer roce de un ala la destruía, sin aviso
       (el aviso de terreno estaba apagado en la gracia). Era el choque a los 2,6 s de la Batalla campal.
       Ahora la levanta a GRACIA_PISO metros y le saca la caída, así sale de la gracia con margen. */
    if(ship.alt<GRACIA_PISO){
      p.setLength(PLANET_R+g+GRACIA_PISO);ship.alt=GRACIA_PISO;
      const vr=ship.vel.dot(U);if(vr<0)ship.vel.addScaledVector(U,-vr);
    }
  }else{
    for(const pt of SHIP_PTS){ // trompa, puntas de ala y panza: raspar un ala también cuenta
      _a.copy(pt).applyQuaternion(ship.q).add(p);
      const ar=_a.length();
      if(ar<=PLANET_R+heightAt(_a.x/ar,_a.y/ar,_a.z/ar,0)+.1){crash(ship.biome===0?'mar':'suelo');return;}
    }
  }
  puffT-=dt;
  if(ship.alt<14&&ship.speed>25&&puffT<=0){ // arena, nieve o agua levantada en vuelo rasante
    puffT=.05;_hit.copy(U).multiplyScalar(PLANET_R+g+.5);
    if(overWater)burst(_hit,2,10,.6,.5,.55,.6);else burst(_hit,2,9,.6,pr*.45,pg*.45,pb*.45);
  }
  warnT-=dt;warnDt+=dt;
  if(warnT<=0){ // mira dónde va a estar la nave en los próximos 2 segundos
    warnT=.1;warning=false;
    if(ship.speed>12){ // también en la gracia: es cuando más hace falta saber que adelante hay una ladera
      const v=ship.vel;
      /* Muestras de 0,25 s a 2,2 s. Antes empezaban en 0,7 s: a 130 km/h eso es 90 m adelante, y una ladera
         más cerca que eso no se veía; en la prueba de dic 2026 el aviso se apagaba a 53 m del suelo y la nave
         chocaba medio segundo después. */
      for(let t=.25;t<2.3;t+=.35){
        _a.copy(p).addScaledVector(v,t);
        const ar=_a.length();
        if(ar<PLANET_R+heightAt(_a.x/ar,_a.y/ar,_a.z/ar,t<.7?0:64)+5){warning=true;break;} // de cerca, el relieve fino
      }
    }
    /* Suelo cerca (dic 2026): el aviso de arriba mira sólo hacia donde va la velocidad, así que no salta al
       bajar despacio, al girar cerca de una ladera ni al picar sobre una torreta y levantar tarde. En la parte
       de torretas de la Historia la nave se estrellaba sin aviso. Salta por debajo de SUELO_AVISO metros si
       la nave baja, o por debajo de SUELO_SIEMPRE metros aunque vaya pareja. */
    // "baja" es lo que se acerca el suelo, no sólo lo que cae la nave: volando parejo hacia una ladera que sube
    // la nave no cae, pero el suelo se le viene encima
    const vBaja=sueloPrev>-1e8?(sueloPrev-ship.alt)/Math.max(warnDt,1e-3):-ship.vel.dot(U);
    sueloPrev=ship.alt;warnDt=0;
    sueloCerca=!warning&&ship.speed>12&&(ship.alt<SUELO_SIEMPRE||(ship.alt<SUELO_AVISO&&vBaja>2));
    thinWarn=rad-PLANET_R>CEIL_WARN;
    const hotNow=overheat>0||heat>.75;
    // el aviso de misil (updateThreat) usa el mismo cartel: el suelo le gana, porque el choque es más inmediato
    if(!amenazaEnCartel||warning||sueloCerca){
      warnEl.classList.remove('msl','blink');amenazaEnCartel=false;
      warnEl.textContent=warning?'Terreno adelante':sueloCerca?'Suelo cerca · Subí':mis.warn?mis.warn:thinWarn?'Gravedad alta · Bajá':overheat>0?'Motor recalentado':'Motor caliente';
      warnEl.hidden=!(warning||sueloCerca||mis.warn||thinWarn||hotNow);
    }
  }
  if(sueloCerca&&!warning&&!thinWarn&&!mis.out){beepT-=dt;if(beepT<=0){beepT=.8;blip(760,760,.06,.025,'square');}}
  else if(warning||thinWarn||mis.out){beepT-=dt;if(beepT<=0){beepT=.45;blip(920,920,.07,.03,'square');}}else beepT=0;
}

/* ---------- Sonido (src/sonido.js) ---------- */
const sfx=createSound(T,camera,()=>settings.sound);
const audioInit=()=>sfx.init();
// El motor: empuje pedido, velocidad y turbo. Callado si la nave cayó o no hay partida.
function sfxEngine(){sfx.engine(ship.throttle,clamp(ship.speed/TUNE.vmax,0,1),ship.tf||0,dead>0||!run.live);}
const blip=(from,to,dur,vol,type)=>sfx.blip(from,to,dur,vol,type);
function sfxShot(){sfx.shot();}
function sfxTick(){sfx.tick();}
function sfxEnemyShot(at){sfx.enemyShot(at);}
function sfxShieldHit(){sfx.shieldHit();}
function sfxHullHit(){sfx.hullHit();}
function sfxPickup(){sfx.pickup();}
function sfxDodge(){sfx.dodge();}
function sfxMissile(){sfx.missile();}
function sfxWhoosh(){sfx.whoosh();}
function sfxBoom(r,at){sfx.boom(r,at);}
function applySound(){sfx.apply();}

/* ---------- Pantalla: siempre en horizontal, aunque el teléfono tenga bloqueada la rotación ---------- */
let rot=0,gw=1,gh=1,viewW=1,viewH=1;
const coarse=!!(window.matchMedia&&matchMedia('(pointer:coarse)').matches);
let cueDone=false;
function hideCue(){$('#turnCue').hidden=true;}
function dismissCue(){cueDone=true;hideCue();}
function layout(){
  const prevRot=rot;
  viewW=Math.max(1,stage.clientWidth);viewH=Math.max(1,stage.clientHeight);
  rot=(coarse&&viewH>viewW)?(settings.flip?-90:90):0;
  gw=rot?viewH:viewW;gh=rot?viewW:viewH;
  game.style.width=gw+'px';game.style.height=gh+'px';
  game.style.transform=rot===90?`translateX(${viewW}px) rotate(90deg)`:rot===-90?`translateY(${viewH}px) rotate(-90deg)`:'none';
  game.classList.toggle('rot90',rot===90);game.classList.toggle('rotm90',rot===-90);
  game.classList.toggle('compact',gw<600);
  renderer.setSize(gw,gh,false);
  camera.aspect=gw/gh;camera.updateProjectionMatrix();
  $('#flipBtn').hidden=!rot;
  if(!rot)hideCue();else if(!cueDone)$('#turnCue').hidden=false;
  if(rot!==prevRot)releaseAll();
}
function toGame(cx,cy){
  if(rot===90)return {x:cy,y:viewW-cx};
  if(rot===-90)return {x:viewH-cy,y:cx};
  return {x:cx,y:cy};
}

/* ---------- Controles táctiles: cada dedo se sigue por separado, para volar y disparar a la vez ---------- */
const releases=[];
function releaseAll(){releases.forEach(f=>f());}
let unlocked=false,wakeLock=null;
function requestWake(){
  try{if(navigator.wakeLock&&!wakeLock)navigator.wakeLock.request('screen').then(l=>{wakeLock=l;l.addEventListener('release',()=>{wakeLock=null;});}).catch(()=>{});}catch(e){}
}
function unlock(){
  if(cueDone===false&&!$('#turnCue').hidden)dismissCue();
  if(unlocked){if(sfx.ctx&&sfx.ctx.state==='suspended')sfx.ctx.resume();return;}
  unlocked=true;audioInit();requestWake();
}

// cancel: lo que pasa si el sistema corta el toque; off: lo que pasa cuando el dedo se levanta de verdad
function hold(el,on,off,cancel){
  const ids=new Set();
  el.addEventListener('pointerdown',e=>{
    e.preventDefault();ids.add(e.pointerId);
    try{el.setPointerCapture(e.pointerId);}catch(_){}
    el.classList.add('on');on();unlock();
  });
  const up=e=>{if(!ids.delete(e.pointerId))return;if(!ids.size){el.classList.remove('on');(e.type==='pointerup'?off:(cancel||off))();}};
  el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);el.addEventListener('lostpointercapture',up);
  releases.push(()=>{ids.clear();el.classList.remove('on');(cancel||off)();});
}
const touchFire={on:false};
hold($('#fire'),()=>{touchFire.on=true;},()=>{touchFire.on=false;});
hold($('#rollL'),()=>{input.rollLT=true;tapRoll(1);},()=>{input.rollLT=false;});
hold($('#rollR'),()=>{input.rollRT=true;tapRoll(-1);},()=>{input.rollRT=false;});
hold($('#missile'),lockStart,lockRelease,lockCancel);
hold($('#repair'),tryRepair,()=>{});
hold($('#tgtBtn'),tgtPress,tgtRelease,tgtCancel);
// Dos toques seguidos en el mismo botón: evasión hacia ese lado
const lastTap={side:0,t:-9};
function tapRoll(side){
  const now=performance.now()/1000;
  if(lastTap.side===side&&now-lastTap.t<DOUBLE_TAP){tryDodge(side);lastTap.t=-9;}
  else{lastTap.side=side;lastTap.t=now;}
}
function tryDodge(dir){
  if(dodge.cool>0||dodge.t>0||dead>0)return false;
  dodge.t=DODGE_TIME;dodge.cool=DODGE_COOL;dodge.dir=dir;
  dodge.side.copy(right).addScaledVector(U,-right.dot(U)).normalize().multiplyScalar(dir>0?-1:1);
  sfxDodge();
  $('#rollTag').classList.add('gone');
  return true;
}

/* Consejos fijos de los mandos ("Doblar · Abajo levanta la trompa", "Dos toques: esquivar"), dic 2026.
   Antes se iban sólo al tocar la palanca o al esquivar: quien nunca esquivaba los tenía en pantalla para
   siempre. Ahora se van a los CONSEJOS_S segundos de cada partida, y después de CONSEJOS_PARTIDAS partidas ya
   no aparecen. Se siguen yendo antes si usás el mando que explican. */
const CONSEJOS_S=20,CONSEJOS_PARTIDAS=3,CONSEJOS_KEY='delta-uno-consejos';
let consejosT=0;
function mostrarConsejos(){
  let n=0;try{n=+localStorage.getItem(CONSEJOS_KEY)||0;localStorage.setItem(CONSEJOS_KEY,String(n+1));}catch(e){}
  const tags=[$('#rollTag'),$('#stickTag')];
  clearTimeout(consejosT);
  if(n>=CONSEJOS_PARTIDAS){tags.forEach(t=>t.classList.add('gone'));return;}
  tags.forEach(t=>t.classList.remove('gone'));
  consejosT=setTimeout(()=>tags.forEach(t=>t.classList.add('gone')),CONSEJOS_S*1000);
}
/* Palanca flotante: aparece donde apoyás el pulgar, así no hace falta mirarla */
const zone=$('#stickZone'),stickEl=$('#stick'),knob=$('#knob'),stickTag=$('#stickTag');
const STICK_R=58;
const st={id:null,cx:0,cy:0,x:0,y:0};
function stickRest(){return {x:zone.offsetLeft+stickEl.offsetLeft+stickEl.offsetWidth/2,y:zone.offsetTop+stickEl.offsetTop+stickEl.offsetHeight/2};}
const curve=v=>{const a=Math.abs(v);if(a<.1)return 0;return Math.sign(v)*Math.pow((a-.1)/.9,1.45);};
function stickMove(cx,cy){
  const p=toGame(cx,cy);
  let dx=p.x-st.cx,dy=p.y-st.cy;
  const d=Math.hypot(dx,dy);
  if(d>STICK_R){dx*=STICK_R/d;dy*=STICK_R/d;}
  knob.style.transform=`translate(${dx}px,${dy}px)`;
  st.x=curve(dx/STICK_R);st.y=curve(-dy/STICK_R);
}
function stickRelease(){
  st.id=null;st.x=0;st.y=0;
  knob.style.transform='';stickEl.style.transform='';stickEl.classList.remove('live');
}
zone.addEventListener('pointerdown',e=>{
  if(st.id!==null)return;
  e.preventDefault();unlock();
  st.id=e.pointerId;
  try{zone.setPointerCapture(e.pointerId);}catch(_){}
  const p=toGame(e.clientX,e.clientY),rest=stickRest();
  st.cx=clamp(p.x,rest.x,Math.max(rest.x,zone.offsetLeft+zone.offsetWidth-STICK_R));
  st.cy=clamp(p.y,Math.min(rest.y,zone.offsetTop+STICK_R),rest.y);
  stickEl.classList.add('live');
  stickEl.style.transform=`translate(${st.cx-rest.x}px,${st.cy-rest.y}px)`;
  stickMove(e.clientX,e.clientY);
  stickTag.classList.add('gone');
});
zone.addEventListener('pointermove',e=>{if(e.pointerId===st.id)stickMove(e.clientX,e.clientY);});
const zoneUp=e=>{if(e.pointerId===st.id)stickRelease();};
zone.addEventListener('pointerup',zoneUp);zone.addEventListener('pointercancel',zoneUp);zone.addEventListener('lostpointercapture',zoneUp);
releases.push(stickRelease);

/* Empuje: queda donde lo dejás, así el pulgar puede volver al disparo */
const thrust=$('#thrust'),thrustTrack=$('#thrustTrack'),thrustFill=$('#thrustFill'),thrustGrip=$('#thrustGrip'),thrustVal=$('#thrustVal');
let thrustId=null;
function showThrust(){
  const pct=Math.round(ship.throttle*100),track=(ship.throttle-TUNE.throttleMin)/(1-TUNE.throttleMin)*100;
  thrustFill.style.height=track+'%';thrustGrip.style.bottom=track+'%';thrustVal.textContent=pct;
  thrust.setAttribute('aria-valuenow',pct);
}
function thrustFrom(cx,cy){
  const p=toGame(cx,cy),top=thrust.offsetTop+thrustTrack.offsetTop,h=thrustTrack.offsetHeight;
  ship.throttle=clamp(TUNE.throttleMin+(1-TUNE.throttleMin)*(1-(p.y-top)/h),TUNE.throttleMin,1);showThrust();
}
thrust.addEventListener('pointerdown',e=>{
  e.preventDefault();unlock();thrustId=e.pointerId;
  try{thrust.setPointerCapture(e.pointerId);}catch(_){}
  thrustFrom(e.clientX,e.clientY);
});
thrust.addEventListener('pointermove',e=>{if(e.pointerId===thrustId)thrustFrom(e.clientX,e.clientY);});
const thrustUp=e=>{if(e.pointerId===thrustId)thrustId=null;};
thrust.addEventListener('pointerup',thrustUp);thrust.addEventListener('pointercancel',thrustUp);thrust.addEventListener('lostpointercapture',thrustUp);
releases.push(()=>{thrustId=null;});

/* El navegador no debe hacer zoom, scroll ni menú mientras se juega */
document.addEventListener('touchmove',e=>{if(!e.target.closest||!e.target.closest('#sheetBody,#menuBody,#endBody'))e.preventDefault();},{passive:false});
['gesturestart','gesturechange','contextmenu','selectstart','dblclick'].forEach(t=>document.addEventListener(t,e=>e.preventDefault()));

/* ---------- Teclado, mouse y mando: cada acción tiene hasta dos teclas o botones, y se cambian en Ajustes ---------- */
const ACTIONS=[
  {id:'up',name:'Palanca arriba'},{id:'down',name:'Palanca abajo'},
  {id:'left',name:'Palanca a la izquierda'},{id:'right',name:'Palanca a la derecha'},
  {id:'btnL',name:'Botón izquierdo'},{id:'btnR',name:'Botón derecho'},
  {id:'fire',name:'Disparar'},
  {id:'missile',name:'Misil',hint:'mantené para fijar, soltá para disparar'},
  {id:'target',name:'Blanco',hint:'tocá para elegir, mantené para soltar'},
  {id:'turbo',name:'Turbo',hint:'mientras lo mantenés'},
  {id:'faster',name:'Más empuje'},{id:'slower',name:'Menos empuje'},
  {id:'repair',name:'Reparar'},
  {id:'camera',name:'Cámara',hint:'sigue al blanco o normal'}
];
// Esquema de fábrica. Teclado: el que definió Santiago; las flechas, F y T quedan de alternativa.
const DEFAULT_BINDS={
  kb:{up:['KeyW','ArrowUp'],down:['KeyS','ArrowDown'],left:['KeyQ','ArrowLeft'],right:['KeyE','ArrowRight'],btnL:['KeyA',''],btnR:['KeyD',''],
    fire:['Mouse0',''],missile:['Mouse2','KeyF'],target:['Space','KeyT'],turbo:['ShiftLeft','ShiftRight'],
    faster:['WheelUp',''],slower:['WheelDown',''],repair:['KeyR',''],camera:['KeyC','']},
  // Mando con distribución estándar (Xbox; en PlayStation, A=✕ B=○ X=□ Y=△)
  pad:{up:['a1-',''],down:['a1+',''],left:['a0-',''],right:['a0+',''],btnL:['b4',''],btnR:['b5',''],
    fire:['b7',''],missile:['b6',''],target:['b3',''],turbo:['b0',''],
    faster:['a3-','b12'],slower:['a3+','b13'],repair:['b2',''],camera:['b1','']}
};
const PAD_PAUSE=9; // Start: pausa, fijo
function loadBinds(dev){
  const d=DEFAULT_BINDS[dev],sv=settings[dev+'Binds']||{},o={};
  for(const a of ACTIONS){const v=sv[a.id];o[a.id]=Array.isArray(v)&&v.length===2?v.slice():d[a.id].slice();}
  return o;
}
const binds={kb:loadBinds('kb'),pad:loadBinds('pad')};
function saveBinds(){settings.kbBinds=binds.kb;settings.padBinds=binds.pad;saveSettings();}
const KEY_NAMES={Space:'Espacio',ShiftLeft:'Shift',ShiftRight:'Shift der.',ControlLeft:'Ctrl',ControlRight:'Ctrl der.',AltLeft:'Alt',AltRight:'Alt der.',
  Enter:'Enter',Tab:'Tab',CapsLock:'Mayús',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→',
  Mouse0:'Clic izq.',Mouse1:'Clic medio',Mouse2:'Clic der.',Mouse3:'Botón 4',Mouse4:'Botón 5',WheelUp:'Rueda ↑',WheelDown:'Rueda ↓'};
function keyName(c){
  if(!c)return '';if(KEY_NAMES[c])return KEY_NAMES[c];
  if(/^Key[A-Z]$/.test(c))return c.slice(3);if(/^Digit\d$/.test(c))return c.slice(5);
  if(/^Numpad/.test(c))return 'Num '+c.slice(6);return c;
}
const PAD_NAMES=['A','B','X','Y','LB','RB','LT','RT','Back','Start','Clic stick I','Clic stick D','Cruz ↑','Cruz ↓','Cruz ←','Cruz →','Guía'];
const AXIS_NAMES=[['Stick I ←','Stick I →'],['Stick I ↑','Stick I ↓'],['Stick D ←','Stick D →'],['Stick D ↑','Stick D ↓']]; // I: izquierdo, D: derecho
function padName(c){
  if(!c)return '';
  if(c[0]==='b')return PAD_NAMES[+c.slice(1)]||('Botón '+c.slice(1));
  const i=+c.slice(1,-1),pos=c.slice(-1)==='+'?1:0;
  return (AXIS_NAMES[i]||['Eje '+i+' −','Eje '+i+' +'])[pos];
}
const bindName=(dev,c)=>dev==='kb'?keyName(c):padName(c);

/* Con qué está jugando: en PC se esconden los botones táctiles. En teléfonos el teclado no los esconde; el mando sí. */
let inputDev=coarse?'touch':'kbd',lastTouch=-9e9;
function useDev(d){if(inputDev===d)return;inputDev=d;applyTouchUI();}
function applyTouchUI(){
  const m=settings.touchUI||'auto';
  const show=m==='siempre'||(m==='auto'&&inputDev==='touch');
  hud.classList.toggle('kbd',!show);
  const dev=inputDev==='pad'?'pad':'kb';
  [['#kbMissile','missile'],['#kbRepair','repair'],['#kbTarget','target']].forEach(([sel,id])=>{const el=$(sel);if(el)el.textContent=bindName(dev,binds[dev][id][0]||binds[dev][id][1]);});
}

/* Acciones */
const keys=new Set(); // teclas y botones del mouse apretados ahora
const kbHeld=id=>{const b=binds.kb[id];return !!((b[0]&&keys.has(b[0]))||(b[1]&&keys.has(b[1])));};
const turbo={on:false,prev:TUNE.cruise};
function turboStart(){if(turbo.on)return;turbo.on=true;turbo.prev=ship.throttle;ship.throttle=1;showThrust();}
function turboEnd(){if(!turbo.on)return;turbo.on=false;ship.throttle=Math.min(ship.throttle,turbo.prev);showThrust();}
function toggleCam(){
  settings.tgtCam=settings.tgtCam==='camara'?'marca':'camara';saveSettings();syncSheet();
  toast(settings.tgtCam==='camara'?'Cámara: sigue al blanco':'Cámara normal: el blanco solo se marca',1.8);
}
function actPress(id){
  if(id==='btnL')tapRoll(1);else if(id==='btnR')tapRoll(-1);
  else if(id==='missile')lockStart();else if(id==='target')tgtPress();
  else if(id==='repair')tryRepair();else if(id==='camera')toggleCam();
  else if(id==='turbo')turboStart();
}
function actRelease(id){
  if(id==='missile')lockRelease();else if(id==='target')tgtRelease();else if(id==='turbo')turboEnd();
}
function codeDown(code){
  if(keys.has(code))return;
  const before=ACTIONS.map(a=>kbHeld(a.id));
  keys.add(code);
  ACTIONS.forEach((a,i)=>{if(!before[i]&&kbHeld(a.id))actPress(a.id);});
}
function codeUp(code){
  if(!keys.has(code))return;
  const before=ACTIONS.map(a=>kbHeld(a.id));
  keys.delete(code);
  ACTIONS.forEach((a,i)=>{if(before[i]&&!kbHeld(a.id))actRelease(a.id);});
}
// Al abrir un menú o perder el foco: se sueltan todas sin disparar el misil a medio fijar
function dropKeys(){
  const was=ACTIONS.filter(a=>kbHeld(a.id)).map(a=>a.id);
  keys.clear();
  was.forEach(id=>{if(id==='missile')lockCancel();else if(id==='target')tgtCancel();else if(id==='turbo')turboEnd();});
}
const isAction=(dev,code)=>!!code&&ACTIONS.some(a=>binds[dev][a.id].includes(code));

window.addEventListener('keydown',e=>{
  if(overlayOpen()&&!sheetOpen())return;
  if(e.code==='Escape'){sheetOpen()?closeSheet():openSheet();return;}
  if(sheetOpen())return;
  if(!coarse)useDev('kbd');
  if(isAction('kb',e.code)||e.code==='Space')e.preventDefault();
  if(!e.repeat)codeDown(e.code);
  unlock();
});
window.addEventListener('keyup',e=>codeUp(e.code));
window.addEventListener('blur',()=>{dropKeys();releaseAll();});
// Mouse: clics sobre el juego (no sobre botones ni paneles) y la rueda
const MOUSE_SKIP='button,#sheet,#menu,#end,#thrust,#gear,#fatal';
window.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'){lastTouch=performance.now();useDev('touch');}},true);
window.addEventListener('mousedown',e=>{
  if(performance.now()-lastTouch<900)return; // el navegador repite los toques como clics
  if(overlayOpen()||sheetOpen())return;
  if(e.target.closest&&e.target.closest(MOUSE_SKIP))return;
  useDev('kbd');unlock();
  codeDown('Mouse'+e.button);
});
window.addEventListener('mouseup',e=>codeUp('Mouse'+e.button));
window.addEventListener('wheel',e=>{
  if(overlayOpen()||sheetOpen())return; // en los paneles la rueda desplaza
  e.preventDefault();
  const code=e.deltaY<0?'WheelUp':'WheelDown';
  for(const a of ACTIONS){
    if(!binds.kb[a.id].includes(code))continue;
    if(a.id==='faster'||a.id==='slower'){if(!turbo.on){ship.throttle=clamp(ship.throttle+(a.id==='faster'?.1:-.1),TUNE.throttleMin,1);showThrust();}}
    else{actPress(a.id);actRelease(a.id);}
  }
  if(!coarse)useDev('kbd');
},{passive:false});

/* Mando: se lee en cada cuadro. Los sticks dan valores intermedios, así se puede apuntar fino. */
const pad={on:false,id:'',val:{},start:false};
function padGet(){
  const list=navigator.getGamepads?navigator.getGamepads():[];
  for(const g of list)if(g&&g.connected)return g;
  return null;
}
function padCodeValue(gp,code){
  if(!code)return 0;
  if(code[0]==='b'){const b=gp.buttons[+code.slice(1)];if(!b)return 0;return typeof b==='object'?(b.value||(b.pressed?1:0)):+b;}
  const i=+code.slice(1,-1),x=(gp.axes[i]||0)*(code.slice(-1)==='+'?1:-1);
  return x<=.15?0:Math.min(1,(x-.15)/.85); // zona muerta del stick
}
function stepPad(){
  const gp=padGet();
  pad.on=!!gp;pad.id=gp?gp.id:'';
  if(!gp){for(const a of ACTIONS)pad.val[a.id]=0;return;}
  const paused=sheetOpen()||overlayOpen();
  let any=false;
  for(const a of ACTIONS){
    const b=binds.pad[a.id],v=Math.max(padCodeValue(gp,b[0]),padCodeValue(gp,b[1]));
    const was=(pad.val[a.id]||0)>.5,is=v>.5;
    pad.val[a.id]=paused?0:v;
    if(v>.25)any=true;
    if(paused||capture.on)continue;
    if(is&&!was)actPress(a.id);else if(!is&&was)actRelease(a.id);
  }
  const st9=gp.buttons[PAD_PAUSE],start=!!(st9&&st9.pressed);
  if(start&&!pad.start&&!capture.on&&(!overlayOpen()||sheetOpen()))sheetOpen()?closeSheet():openSheet();
  pad.start=start;
  if(any&&!paused){useDev('pad');unlock();}
}
window.addEventListener('gamepadconnected',()=>{renderBinds();toast('Mando conectado',1.6);});
window.addEventListener('gamepaddisconnected',()=>{renderBinds();toast('Se desconectó el mando',1.6);});

/* Elegir teclas y botones (Ajustes → Teclado y mouse / Mando) */
const capture={on:false,dev:'',act:'',i:0,el:null,armed:false,raf:0,base:null,mouseAt:-9e9};
function bindHint(id){
  const manual=settings.mode==='manual',rolls=settings.lateral==='rota';
  if(id==='up')return (settings.invert?'baja':'sube')+' la trompa';
  if(id==='down')return (settings.invert?'sube':'baja')+' la trompa';
  if(id==='left'||id==='right')return rolls?'gira sobre su eje':manual?'timón':'dobla';
  if(id==='btnL'||id==='btnR')return (!rolls?'rota':manual?'timón':'dobla')+'; dos toques esquivan';
  const a=ACTIONS.find(x=>x.id===id);return a&&a.hint||'';
}
function renderBinds(){
  for(const [dev,box] of [['kb','#bindsKb'],['pad','#bindsPad']]){
    const el=$(box);if(!el)continue;
    el.textContent='';
    for(const a of ACTIONS){
      const row=document.createElement('div');row.className='bind';
      const n=document.createElement('span');n.className='bName';n.textContent=a.name;
      const h=bindHint(a.id);if(h){const sm=document.createElement('small');sm.textContent=h;n.appendChild(sm);}
      row.appendChild(n);
      for(let i=0;i<2;i++){
        const b=document.createElement('button');b.type='button';b.className='slot';
        b.dataset.dev=dev;b.dataset.act=a.id;b.dataset.i=i;
        const code=binds[dev][a.id][i];
        b.textContent=code?bindName(dev,code):'—';b.classList.toggle('empty',!code);
        b.setAttribute('aria-label',a.name+', '+(i?'alternativa':'principal')+': '+(code?bindName(dev,code):'vacío'));
        if(capture.on&&capture.dev===dev&&capture.act===a.id&&capture.i===i){b.classList.add('wait');b.textContent=dev==='kb'?'Apretá…':'Mové o apretá…';capture.el=b;}
        row.appendChild(b);
      }
      el.appendChild(row);
    }
  }
  const ps=$('#padStatus');
  if(ps){const gp=padGet();ps.textContent=gp?'Mando conectado: '+gp.id.replace(/\s*\(.*$/,'').slice(0,60)+'.':'No hay ningún mando conectado. Conectalo por cable o Bluetooth y apretá cualquier botón.';}
}
function padSnapshot(){const gp=padGet();return gp?{b:gp.buttons.map(x=>x.value||(x.pressed?1:0)),a:gp.axes.slice()}:null;}
function startCapture(el){
  stopCapture(true);
  Object.assign(capture,{on:true,dev:el.dataset.dev,act:el.dataset.act,i:+el.dataset.i,el,armed:false,base:padSnapshot()});
  setTimeout(()=>{capture.armed=true;},120); // el clic que abrió la espera no cuenta
  renderBinds();
  if(capture.dev==='pad')capture.raf=requestAnimationFrame(padCaptureLoop);
}
function stopCapture(silent){
  if(!capture.on)return;
  capture.on=false;cancelAnimationFrame(capture.raf);
  if(!silent)renderBinds();
}
function assign(code){
  const {dev,act,i}=capture,b=binds[dev];
  if(code){ // una tecla hace una sola cosa: se saca de donde estaba
    for(const a of ACTIONS)for(let j=0;j<2;j++)if(b[a.id][j]===code&&!(a.id===act&&j===i)){b[a.id][j]='';toast(bindName(dev,code)+' estaba en «'+a.name+'»: la saqué de ahí',2.4);}
  }
  b[act][i]=code;
  saveBinds();stopCapture();syncSheet();
}
function padCaptureLoop(){
  if(!capture.on)return;
  const gp=padGet();
  if(gp){
    if(!capture.base)capture.base=padSnapshot();
    for(let i=0;i<gp.buttons.length;i++){
      if(i===PAD_PAUSE)continue;
      const v=gp.buttons[i].value||(gp.buttons[i].pressed?1:0);
      if(v>.6&&(capture.base.b[i]||0)<.3){assign('b'+i);return;}
    }
    for(let i=0;i<gp.axes.length;i++){
      const v=gp.axes[i],b0=capture.base.a[i]||0;
      if(Math.abs(v)>.6&&Math.abs(b0)<.3){assign('a'+i+(v>0?'+':'-'));return;}
    }
  }
  capture.raf=requestAnimationFrame(padCaptureLoop);
}
window.addEventListener('keydown',e=>{
  if(!capture.on)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.code==='Escape'){stopCapture();return;}
  if(capture.dev!=='kb')return;
  if(e.code==='Backspace'||e.code==='Delete'){assign('');return;}
  assign(e.code);
},true);
window.addEventListener('mousedown',e=>{
  if(!capture.on||capture.dev!=='kb'||!capture.armed)return;
  const onSlot=e.target.closest&&e.target.closest('.slot')===capture.el;
  if(e.button===0&&!onSlot){stopCapture();return;} // clic izquierdo afuera: cancela
  e.preventDefault();e.stopImmediatePropagation();
  if(e.button===0)capture.mouseAt=performance.now(); // el clic que sigue al botón izquierdo no tiene que abrir otra espera
  assign('Mouse'+e.button);
},true);
window.addEventListener('wheel',e=>{
  if(!capture.on||capture.dev!=='kb')return;
  e.preventDefault();e.stopImmediatePropagation();
  assign(e.deltaY<0?'WheelUp':'WheelDown');
},{capture:true,passive:false});
$('#sheetBody').addEventListener('click',e=>{
  const slot=e.target.closest&&e.target.closest('.slot');
  if(slot){if(performance.now()-capture.mouseAt<600){capture.mouseAt=-9e9;return;}startCapture(slot);return;}
  const tab=e.target.closest&&e.target.closest('.tab');
  if(tab){showTab(tab.dataset.tab);return;}
  const rs=e.target.closest&&e.target.closest('.resetBinds');
  if(rs){
    const dev=rs.dataset.dev;
    for(const a of ACTIONS)binds[dev][a.id]=DEFAULT_BINDS[dev][a.id].slice();
    saveBinds();syncSheet();toast(dev==='kb'?'Teclas de fábrica':'Botones de fábrica',1.6);
  }
});
function showTab(name){
  stopCapture(true);
  document.querySelectorAll('.tab').forEach(t=>t.setAttribute('aria-selected',t.dataset.tab===name?'true':'false'));
  document.querySelectorAll('#sheetBody [data-panel]').forEach(p=>{p.hidden=p.dataset.panel!==name;});
  renderBinds();
  $('#sheetBody').scrollTop=0;scrollHints();
}

function readInput(dt){
  const v=id=>Math.max(kbHeld(id)?1:0,pad.val[id]||0);
  const kx=v('right')-v('left'),ky=v('up')-v('down');
  if(st.id!==null){input.x=st.x;input.y=st.y;}
  else{
    const a=1-Math.exp(-11*dt);
    input.x+=(kx-input.x)*a;input.y+=(ky-input.y)*a;
    if(Math.abs(input.x)<.003)input.x=0;if(Math.abs(input.y)<.003)input.y=0;
  }
  input.rollL=!!input.rollLT||v('btnL')>.5;
  input.rollR=!!input.rollRT||v('btnR')>.5;
  input.fire=touchFire.on||v('fire')>.5;
  const dT=v('faster')-v('slower');
  if(dT&&!turbo.on){ship.throttle=clamp(ship.throttle+dT*.55*dt,TUNE.throttleMin,1);showThrust();}
  if(turbo.on&&ship.throttle<1){ship.throttle=1;showThrust();}
}

/* ---------- Ajustes ---------- */
const sheet=$('#sheet');
const sheetOpen=()=>!sheet.hidden;
const MODE_NOTE={
  asistido_dobla:'La palanca a los costados inclina y dobla la nave. Los botones la giran sobre su eje. Al soltar, se nivela sola.',
  asistido_rota:'La palanca a los costados gira la nave sobre su eje. Los botones la inclinan y la hacen doblar. Al soltar, se nivela sola.',
  manual_dobla:'La palanca a los costados es el timón: mueve la trompa sin inclinar la nave. Los botones la giran sobre su eje y queda inclinada hasta que la corrijas.',
  manual_rota:'La palanca gira la nave sobre su eje como un alerón y queda inclinada hasta que la corrijas. Los botones son el timón.'
};
function syncSheet(){
  document.querySelectorAll('.seg').forEach(seg=>{
    const cur=String(settings[seg.dataset.key]);
    seg.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.val===cur?'true':'false'));
  });
  const manual=settings.mode==='manual',stickRolls=settings.lateral==='rota';
  $('#modeNote').textContent=MODE_NOTE[(manual?'manual_':'asistido_')+(stickRolls?'rota':'dobla')];
  $('#lateralNote').textContent='Vale para los dos modos. Dos toques seguidos en un botón siguen esquivando.';
  // los botones hacen lo contrario que la palanca: si ella dobla, ellos giran sobre el eje
  hud.classList.toggle('rudderbtn',stickRolls&&manual);
  hud.classList.toggle('turnbtn',stickRolls&&!manual);
  const stickWord=stickRolls?'Girar sobre el eje':manual?'Timón':'Doblar';
  stickTag.textContent=stickWord+' · '+(settings.invert?'Abajo':'Arriba')+' levanta la trompa';
  $('#invertNote').textContent=settings.invert?'Hacia abajo levanta la trompa, como el mando de un avión.':'Hacia arriba levanta la trompa.';
  const word=!stickRolls?'Rotar':manual?'Timón':'Doblar';
  document.querySelectorAll('.rollWord').forEach(w=>{w.textContent=word;});
  $('#rollL').setAttribute('aria-label',word+' a la izquierda');
  $('#rollR').setAttribute('aria-label',word+' a la derecha');
  $('#keys').textContent=keysLine(stickWord,word);
  applyTouchUI();renderBinds();
  applySound();
}
function keysLine(stickWord,word){
  const k=id=>binds.kb[id][0]||binds.kb[id][1],pair=(a,b)=>{const x=keyName(k(a)),y=keyName(k(b));return /^Rueda/.test(x)&&/^Rueda/.test(y)?'Rueda':x+' '+y;};
  const sw=stickWord.toLowerCase().replace('girar sobre el eje','girar');
  return pair('up','down')+': trompa · '+pair('left','right')+': '+sw+' · '+pair('btnL','btnR')+': '+word.toLowerCase()+', dos toques esquivan · '+
    keyName(k('fire'))+': disparar · '+keyName(k('missile'))+': misil · '+keyName(k('target'))+': blanco · '+keyName(k('turbo'))+': turbo · '+
    pair('faster','slower')+': empuje · '+keyName(k('repair'))+': reparar · '+keyName(k('camera'))+': cámara · Esc: pausa';
}
// Al cerrar los ajustes se avisa qué cambió (sin el modo elegido en el menú, que se mide al despegar)
let settingsSnap=null;
function noteSettings(){
  if(!settingsSnap)return;
  const before=settingsSnap;settingsSnap=null;
  const ch={};
  for(const k in settings)if(!['lastMode','diff','statsSeen'].includes(k)&&String(settings[k])!==String(before.s[k]))ch[k]=settings[k];
  const keys=JSON.stringify(binds)!==before.b;
  if(Object.keys(ch).length||keys)stats.track('ajustes',Object.assign({teclas_cambiadas:keys},ch));
}
function openSheet(){if(!settingsSnap)settingsSnap={s:Object.assign({},settings),b:JSON.stringify(binds)};releaseAll();dropKeys();sheet.hidden=false;syncSheet();$('#sheetBody').scrollTop=0;scrollHints();if(sfx.ctx&&sfx.ctx.state==='running')sfx.ctx.suspend();}
function closeSheet(){stopCapture(true);sheet.hidden=true;if(menuEl.hidden)noteSettings();if(!overlayOpen()&&sfx.ctx&&sfx.ctx.state==='suspended')sfx.ctx.resume();}
$('#gear').addEventListener('click',()=>{unlock();openSheet();});
$('#resume').addEventListener('click',closeSheet);
document.querySelectorAll('.seg').forEach(seg=>{
  seg.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    const k=seg.dataset.key;let v=b.dataset.val;
    if((k==='shipModel'||k==='shipPaint')&&run.live)return;
    if(v==='true')v=true;else if(v==='false')v=false;
    settings[k]=v;saveSettings();syncSheet();
    if(k==='stats'&&!v)stats.optOut();
    if(k==='quality')applyQuality();
    if(k==='shipModel'||k==='shipPaint'){buildPlayerShip();restyleAllies();pintarNavesNuevas();prepSummary();}
    if(!menuEl.hidden)syncMenu();
  });
});
function straighten(){
  U.copy(ship.pos).normalize();
  fwd.set(0,0,-1).applyQuaternion(ship.q);
  setLevel(ship.q,U,fwd);
  ship.w.set(0,0,0);
  fwd.set(0,0,-1).applyQuaternion(ship.q);right.set(1,0,0).applyQuaternion(ship.q);up.set(0,1,0).applyQuaternion(ship.q);
  ship.vel.copy(fwd).multiplyScalar(ship.speed);
  const top=PLANET_R+clearance(U,fwd)+40;
  if(ship.pos.length()<top)ship.pos.setLength(top);
  camFwd.copy(fwd);camUp.copy(U);
  inv=Math.max(inv,1.5);
}
$('#straighten').addEventListener('click',()=>{straighten();closeSheet();});
$('#flipBtn').addEventListener('click',()=>{settings.flip=!settings.flip;saveSettings();layout();});
const fsBtn=$('#fsBtn');
fsBtn.hidden=stats.native()||!(document.fullscreenEnabled||document.webkitFullscreenEnabled);
fsBtn.addEventListener('click',()=>{
  try{
    const r=(stage.requestFullscreen||stage.webkitRequestFullscreen).call(stage);
    if(r&&r.then)r.then(()=>{if(screen.orientation&&screen.orientation.lock)return screen.orientation.lock('landscape');}).catch(()=>{});
  }catch(e){}
});
$('#keys').hidden=false; // lo muestra o esconde el estilo, según con qué se juegue
applyTouchUI();

/* ---------- Instrumentos ---------- */
const cellAlt=$('#cellAlt'),elAlt=$('#vAlt'),elZone=$('#zone');
const elBall=$('#ballInner'),elVel=$('#vVel'),elBank=$('#vBank'),elPitch=$('#vPitch'),elHead=$('#vHead'),elScore=$('#vScore');
const elRet=$('#reticle'),elFpm=$('#fpm');
let hudT=0;
const signed=n=>{const r=Math.round(n);return (r>0?'+':r<0?'−':' ')+String(Math.abs(r)).padStart(2,'0')+'°';};
function place(el,world,w,h){
  _v.copy(world).sub(camera.position);
  camera.getWorldDirection(_v2);
  if(_v.dot(_v2)<=1){if(el.style.visibility!=='hidden')el.style.visibility='hidden';return;}
  _v.copy(world).project(camera);
  const x=(_v.x*.5+.5)*gw,y=(-_v.y*.5+.5)*gh;
  if(el.style.visibility==='hidden')el.style.visibility='';
  el.style.transform=`translate(${(x-w/2).toFixed(1)}px,${(y-h/2).toFixed(1)}px)`;
}
const _aim=new V3();
function updateHud(dt){
  if(dead>0){elRet.style.visibility='hidden';elFpm.style.visibility='hidden';}
  else{
    place(elRet,_aim.copy(ship.pos).addScaledVector(fwd,240),56,56);
    if(ship.vel.lengthSq()>25){
      _aim.copy(ship.vel).normalize().multiplyScalar(240).add(ship.pos);
      place(elFpm,_aim,44,26);
    }else if(elFpm.style.visibility!=='hidden')elFpm.style.visibility='hidden';
  }
  const px=ship.pitchA*180/Math.PI;
  elBall.style.transform=`rotate(${(ship.bank*180/Math.PI).toFixed(1)}deg) translateY(${(clamp(px,-90,90)*.42).toFixed(1)}px)`;
  hudT+=dt;
  if(hudT>.1){
    hudT=0;
    elVel.textContent=String(Math.round(ship.vel.length())).padStart(3,'0');
    elAlt.textContent=String(Math.max(0,Math.round(ship.alt))).padStart(3,'0');
    cellAlt.classList.toggle('alert',warning||thinWarn||ship.alt<18);
    elBank.textContent=signed(-ship.bank*180/Math.PI);
    elPitch.textContent=signed(px);
    elHead.textContent=String(Math.round(ship.heading)%360).padStart(3,'0')+'°';
    elScore.textContent=score;
    elZone.textContent=modeLine();
    elZone.classList.toggle('enemy',!!curZone);
    elZone.hidden=false;
  }
}

/* ---------- Zonas enemigas: cada una tiene su territorio, sus escuadrones y su reserva. Los enemigos solo nacen adentro. ---------- */
const zones=[],groups=[],enemies=[],lost={suelo:0,roca:0};
let curZone=null,zoneT=0;
const arcTo=(a,b)=>Math.acos(clamp(a.dot(b),-1,1))*PLANET_R;
function zoneWall(z,color){
  color=color||[.85,.26,.09];
  const N=96,pos=new Float32Array((N+1)*6),col=new Float32Array((N+1)*6),a=z.r/PLANET_R,ca=Math.cos(a),sa=Math.sin(a);
  for(let i=0;i<=N;i++){
    const t=i/N*Math.PI*2,c=Math.cos(t),s=Math.sin(t);
    _d.copy(z.dir).multiplyScalar(ca).addScaledVector(z.e1,sa*c).addScaledVector(z.e2,sa*s).normalize();
    const h=heightAt(_d.x,_d.y,_d.z,16),j=i*6;
    pos[j]=_d.x*(PLANET_R+h-6);pos[j+1]=_d.y*(PLANET_R+h-6);pos[j+2]=_d.z*(PLANET_R+h-6);
    pos[j+3]=_d.x*(PLANET_R+h+170);pos[j+4]=_d.y*(PLANET_R+h+170);pos[j+5]=_d.z*(PLANET_R+h+170);
    col[j]=color[0];col[j+1]=color[1];col[j+2]=color[2];
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(pos,3));g.setAttribute('color',new T.BufferAttribute(col,3));
  const idx=[];for(let i=0;i<N;i++){const k=i*2;idx.push(k,k+1,k+2,k+1,k+3,k+2);}
  g.setIndex(idx);
  const m=new T.Mesh(g,new T.MeshBasicMaterial({vertexColors:true,blending:T.AdditiveBlending,transparent:true,opacity:.42,depthWrite:false,side:T.DoubleSide,fog:false}));
  scene.add(m);return m;
}
function makeZone(dir){
  const e1=new V3(Math.abs(dir.y)<.9?0:1,Math.abs(dir.y)<.9?1:0,0);
  e1.addScaledVector(dir,-e1.dot(dir)).normalize();
  const kind=ZONE_KIND[ZONE_ORDER[zones.length%ZONE_ORDER.length]];
  const z={dir:dir.clone(),e1,e2:new V3().crossVectors(e1,dir).normalize(),kind,r:kind.r,state:'hostil',reserve:kind.groups,level:1,spawned:0,spawnT:0,regrow:0,seen:false,arc:1e9,wall:null,sites:[]};
  // Lugares de las defensas de tierra: en terreno abierto y parejo (no en montañas ni volcanes, donde quedan tapadas),
  // separados entre sí y, entre varios candidatos, el más plano y un poco elevado
  const cand=new V3(),best=new V3(),need=kind.turrets+kind.launchers;
  for(let k=0;k<need;k++){
    let bestScore=-1e9;
    for(let t=0;t<110;t++){
      const strict=t<70; // si en tierra firme no hay lugar (zona en el mar), queda como plataforma sobre el agua
      const frac=.15+Math.random()*.6,a=frac*z.r/PLANET_R,ang=Math.random()*Math.PI*2,sa=Math.sin(a);
      cand.copy(z.dir).multiplyScalar(Math.cos(a)).addScaledVector(z.e1,sa*Math.cos(ang)).addScaledVector(z.e2,sa*Math.sin(ang)).normalize();
      terrain(cand.x,cand.y,cand.z,0,true);
      if(strict&&(S.water>.3||S.lava>.3||S.biome>=7))continue;
      if(z.sites.some(q=>arcTo(q.dir,cand)<160))continue;
      const h=Math.max(heightAt(cand.x,cand.y,cand.z,0),0),sl=siteSlope(cand,h);
      if(strict&&sl>.45)continue;
      const score=Math.min(h,160)*.25-sl*220+Math.random()*20;
      if(score>bestScore){bestScore=score;best.copy(cand);}
      if(t===69&&bestScore>-1e9)break; // ya hay un lugar en tierra firme
    }
    if(bestScore>-1e9)z.sites.push({dir:best.clone(),alive:true,on:false,kind:k<kind.turrets?'torreta':'lanzamisiles'});
  }
  z.wall=zoneWall(z);
  zones.push(z);
}
function buildZones(){
  // La primera (dispersa, para empezar tranquilo) queda adelante del punto de partida; las demás, repartidas por el planeta
  const a=(ZONE_KIND[ZONE_ORDER[0]].r+1150)/PLANET_R;
  makeZone(_v.copy(origenU).multiplyScalar(Math.cos(a)).addScaledVector(origenF,Math.sin(a)).normalize().clone());
  let s=2718;
  const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
  // Las zonas van en un frente de unos 6,5 km alrededor del punto de partida, no repartidas por todo
  // el planeta: con el planeta grande, al azar quedarían a cuatro minutos de vuelo una de otra.
  const FRENTE=6500/PLANET_R;
  const b1=new V3(Math.abs(origenU.y)<.9?0:1,Math.abs(origenU.y)<.9?1:0,0);
  b1.addScaledVector(origenU,-b1.dot(origenU)).normalize();
  const b2=new V3().crossVectors(b1,origenU).normalize();
  for(let tries=0;tries<900&&zones.length<6;tries++){
    const a=FRENTE*Math.sqrt(rnd()),t=rnd()*Math.PI*2,sa=Math.sin(a);
    const d=new V3().copy(origenU).multiplyScalar(Math.cos(a)).addScaledVector(b1,sa*Math.cos(t)).addScaledVector(b2,sa*Math.sin(t)).normalize();
    if(arcTo(d,origenU)<ZONE_KIND.dispersa.r+1100)continue;
    if(zones.every(z=>arcTo(d,z.dir)>3400))makeZone(d);
  }
}
// dirección (unitaria) dentro de la zona: a "frac" del radio y con ángulo "t"
// Pendiente del terreno alrededor de un punto (0 plano, 1 a 45°)
const _slA=new V3(),_slB=new V3(),_slT=new V3();
function siteSlope(u,h){
  _slA.set(Math.abs(u.y)<.9?0:1,Math.abs(u.y)<.9?1:0,0);_slA.addScaledVector(u,-_slA.dot(u)).normalize();
  _slB.crossVectors(u,_slA);
  let m=0;
  for(const [e,sg] of [[_slA,1],[_slA,-1],[_slB,1],[_slB,-1]]){
    _slT.copy(u).addScaledVector(e,sg*14/PLANET_R).normalize();
    m=Math.max(m,Math.abs(heightAt(_slT.x,_slT.y,_slT.z,0)-h)/14);
  }
  return m;
}
function zoneDir(z,frac,t,out){
  const a=frac*z.r/PLANET_R,sa=Math.sin(a);
  return out.copy(z.dir).multiplyScalar(Math.cos(a)).addScaledVector(z.e1,sa*Math.cos(t)).addScaledVector(z.e2,sa*Math.sin(t)).normalize();
}
function zonePoint(z,minF,maxF,alt,out){
  zoneDir(z,minF+(maxF-minF)*Math.sqrt(Math.random()),Math.random()*Math.PI*2,_d);
  return out.copy(_d).multiplyScalar(PLANET_R+heightAt(_d.x,_d.y,_d.z,64)+alt);
}
// punto al azar a menos de "rad" metros de la dirección c, a "alt" metros del suelo
const _apE1=new V3(),_apE2=new V3();
function aroundPoint(c,rad,alt,out){
  _apE1.set(Math.abs(c.y)<.9?0:1,Math.abs(c.y)<.9?1:0,0);_apE1.addScaledVector(c,-_apE1.dot(c)).normalize();
  _apE2.crossVectors(_apE1,c);
  const t=Math.random()*Math.PI*2,a=rad*Math.sqrt(Math.random())/PLANET_R,sa=Math.sin(a);
  _d.copy(c).multiplyScalar(Math.cos(a)).addScaledVector(_apE1,sa*Math.cos(t)).addScaledVector(_apE2,sa*Math.sin(t)).normalize();
  return out.copy(_d).multiplyScalar(PLANET_R+heightAt(_d.x,_d.y,_d.z,64)+alt);
}

/* Naves enemigas: dardos oscuros con marcas naranjas, para no confundirlas con la propia */
function enemyGeometry(N,L,R,Sp,B,TL,TR){
  const top=[.22,.20,.24],aft=[1,.34,.12],belly=[.36,.10,.08],bellyD=[.22,.07,.07];
  const pos=[],col=[],tri=(a,b,c,k)=>{pos.push(...a,...b,...c);col.push(...k,...k,...k);};
  tri(N,L,Sp,top);tri(N,Sp,R,top);tri(L,TL,Sp,aft);tri(TL,TR,Sp,top);tri(TR,R,Sp,aft);
  tri(N,B,L,belly);tri(N,R,B,belly);tri(L,B,TL,bellyD);tri(TL,B,TR,bellyD);tri(TR,B,R,bellyD);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('color',new T.Float32BufferAttribute(col,3));
  g.computeVertexNormals();return g;
}
// Torreta: cúpula baja con un cañón largo hacia -Z
function turretGeometry(){
  const pos=[],col=[],tri=(a,b,c,k)=>{pos.push(...a,...b,...c);col.push(...k,...k,...k);};
  const top=[.24,.21,.25],side=[.18,.12,.12],gun=[.9,.3,.1];
  const n=6,R=2.1,H=1.3,ring=[];
  for(let i=0;i<n;i++){const a=i/n*Math.PI*2;ring.push([Math.cos(a)*R,0,Math.sin(a)*R]);}
  for(let i=0;i<n;i++){const a=ring[i],b=ring[(i+1)%n];tri([0,H,0],b,a,i%2?top:side);tri([0,-.6,0],a,b,side);}
  const bx=.32,y0=.55,z0=-.6,z1=-4.6,c=[[-bx,y0-bx],[bx,y0-bx],[bx,y0+bx],[-bx,y0+bx]];
  for(let i=0;i<4;i++){const [x1,yA]=c[i],[x2,yB]=c[(i+1)%4];tri([x1,yA,z0],[x2,yB,z0],[x2,yB,z1],gun);tri([x1,yA,z0],[x2,yB,z1],[x1,yA,z1],gun);}
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('color',new T.Float32BufferAttribute(col,3));
  g.computeVertexNormals();return g;
}
// Cajas sueltas con color propio: para armar piezas simples sin modelos
function boxesGeometry(list){
  const pos=[],col=[];
  for(const [x0,y0,z0,x1,y1,z1,c] of list){
    const v=[[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0],[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1]];
    for(const [a,b,cc,d] of [[0,3,2,1],[4,5,6,7],[0,4,7,3],[1,2,6,5],[3,7,6,2],[0,1,5,4]]){
      pos.push(...v[a],...v[b],...v[cc],...v[a],...v[cc],...v[d]);
      for(let k=0;k<6;k++)col.push(...c);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('color',new T.Float32BufferAttribute(col,3));
  g.computeVertexNormals();return g;
}
// Lanzamisiles: una base con un cajón de cuatro tubos que apunta hacia -Z
function launcherGeometry(){
  const base=[.22,.2,.22],rack=[.30,.26,.20],tube=[.12,.11,.12],tip=[.95,.32,.12];
  return boxesGeometry([
    [-1.5,-.6,-1.5,1.5,.3,1.5,base],
    [-1.25,.3,-2.2,1.25,2.1,1.6,rack],
    [-1.05,.45,-2.35,-.2,1.15,-2.2,tube],[.2,.45,-2.35,1.05,1.15,-2.2,tube],
    [-1.05,1.25,-2.35,-.2,1.95,-2.2,tube],[.2,1.25,-2.35,1.05,1.95,-2.2,tube],
    [-.9,.55,-2.4,-.35,1.05,-2.35,tip],[.35,1.35,-2.4,.9,1.85,-2.35,tip]
  ]);
}
const ENEMY_GEO={
  caza:enemyGeometry([0,0,-3.4],[-2,-.05,1.5],[2,-.05,1.5],[0,.6,.5],[0,-.3,.6],[-.6,.06,1.2],[.6,.06,1.2]),
  pesada:enemyGeometry([0,0,-2.6],[-3,-.1,1.2],[3,-.1,1.2],[0,1,.2],[0,-.6,.4],[-1,.1,1.3],[1,.1,1.3]),
  interceptor:enemyGeometry([0,0,-4.6],[-1.5,-.05,1.9],[1.5,-.05,1.9],[0,.45,.8],[0,-.25,.9],[-.4,.05,1.7],[.4,.05,1.7]),
  dron:enemyGeometry([0,0,-2],[-1.6,0,.9],[1.6,0,.9],[0,.9,.2],[0,-.9,.2],[-.5,0,.9],[.5,0,.9]),
  torreta:turretGeometry(),
  lanzamisiles:launcherGeometry(),
  nodriza:enemyGeometry([0,0,-3],[-3.2,-.2,1.6],[3.2,-.2,1.6],[0,1.3,.4],[0,-.9,.3],[-1.6,.2,1.8],[1.6,.2,1.8])
};
// ram: daño si te choca (los drones se tiran encima). ground: fija en el suelo. carrier: la nodriza.
// Escuadrones posibles: cada tipo de zona va rotando entre los suyos
const GROUP_T={
  par:['caza','caza'],cazas:['caza','caza','caza'],escolta:['pesada','caza','caza'],
  intercept:['interceptor','interceptor'],enjambre:['dron','dron','dron','dron','dron','dron'],enjambre4:['dron','dron','dron','dron']
};
const enemyMat=new T.MeshLambertMaterial({vertexColors:true,emissive:0x1a0a08});
const enemySlots=Array.from({length:ENEMY_MAX},()=>{
  const mesh=new T.Mesh(ENEMY_GEO.caza,enemyMat);mesh.visible=false;
  const g=glow(0xff7a3c,2);g.position.set(0,.04,1.7);mesh.add(g);
  scene.add(mesh);
  return {mesh,free:true};
});
const freeSlots=()=>enemySlots.reduce((n,s)=>n+(s.free?1:0),0);
// Torres de las defensas de tierra: verticales, con la cabeza a 14 m. Se hunden 26 m en el suelo, así el terreno
// lejano (que se dibuja con menos detalle y puede quedar más alto o más bajo) nunca las deja flotando ni tapadas.
const TOWER_H=18,Y_AXIS=new V3(0,1,0);
const towerMat=new T.MeshLambertMaterial({color:0x50555f,emissive:0x0d0a0a});
const towerGeo=new T.CylinderGeometry(1.3,2.3,TOWER_H+26,6);towerGeo.translate(0,-(TOWER_H+26)/2,0);
const platGeo=new T.CylinderGeometry(3.4,3.0,1.1,6);platGeo.translate(0,-.55,0);
const towers=Array.from({length:12},()=>{
  const g=new T.Group();g.add(new T.Mesh(towerGeo,towerMat),new T.Mesh(platGeo,towerMat));
  g.visible=false;scene.add(g);return {g,free:true};
});
const _sp=new V3(),_eU=new V3(),_eT=new V3(),_eD=new V3(),_eP=new V3(),_eL=new V3(),_eR=new V3(),_eV=new V3(),_ex=new V3(),_ey=new V3(),_ez=new V3(),_eA=new V3();
const FORM_SLOTS=[[0,0,0],[-18,2,16],[18,2,16],[0,6,32],[-34,4,30],[34,4,30]];
function spawnGroup(z){
  const K=z.kind,idx=z.spawned++;
  const kinds=GROUP_T[K.mix[idx%K.mix.length]].slice();
  // Cada grupo tiene su lugar en la zona. En las dispersas, lo más lejos posible de los otros grupos.
  const others=groups.filter(o=>o.zone===z).map(o=>o.anchor);
  const anchor=new V3(),cand=new V3(),home=new V3();let best=-1;
  for(let t=0;t<12;t++){
    zoneDir(z,K.anchor[0]+(K.anchor[1]-K.anchor[0])*Math.random(),Math.random()*Math.PI*2,cand);
    aroundPoint(cand,K.patrol*.5,150+Math.random()*110,_sp);
    if(_sp.distanceTo(ship.pos)<520)continue; // que no nazcan en la cara
    const sep=others.length?Math.min(...others.map(o=>arcTo(cand,o))):1e9;
    const score=K.form>1?sep:Math.random();
    if(score>best){best=score;anchor.copy(cand);home.copy(_sp);}
  }
  if(best<0){zoneDir(z,K.anchor[1],Math.random()*Math.PI*2,anchor);aroundPoint(anchor,K.patrol*.5,200,home);}
  return makeGroup(z,kinds,home,anchor,K.form,false);
}
// Arma un escuadrón en "home", que después patrulla alrededor de "anchor" (dirección unitaria)
function makeGroup(z,kinds,home,anchor,form,alert){
  const g={zone:z,leader:null,members:[],wp:new V3(),anchor:anchor.clone(),state:'patrol',alert:!!alert,lostT:0};
  const u=home.clone().normalize();
  aroundPoint(anchor,z.kind.patrol,170,g.wp);
  const heading=g.wp.clone().sub(home);heading.addScaledVector(u,-heading.dot(u));
  if(heading.lengthSq()<1e-6)heading.copy(z.e1||_v.set(1,0,0)).addScaledVector(u,-heading.dot(u));
  heading.normalize();
  const side=new V3().crossVectors(heading,u).normalize();
  kinds.slice(0,freeSlots()).forEach((k,i)=>{
    const def=ENEMY_DEF[k],f=form*(k==='dron'?.55:1);
    const sl=FORM_SLOTS[i%FORM_SLOTS.length].map(v=>v*f),slot=enemySlots.find(s=>s.free); // formación más apretada o más abierta según la zona
    slot.free=false;
    slot.mesh.geometry=ENEMY_GEO[k];slot.mesh.material=enemyMat;slot.mesh.scale.setScalar(def.scale);slot.mesh.visible=true;
    const gl=slot.mesh.children[0];gl.position.set(0,.04,1.7);gl.material.color.set(0xff7a3c);gl.scale.setScalar(2);gl.material.opacity=1;
    // Nave nueva por piezas: trae su propio tamaño, así que no se le aplica def.scale
    const nueva=navesActivas()&&TIPO_ENEMIGO[k]?naves.agregar({id:TIPO_ENEMIGO[k]}):null;
    if(nueva)slot.mesh.visible=false;
    const e={kind:k,def,group:g,slot,mesh:slot.mesh,nueva,qPrev:new T.Quaternion(),on:true,hp:def.hp*run.ventaja,hpMax:def.hp*run.ventaja,speed:def.patrol,bank:0,cool:.6+Math.random()*2,burst:0,gap:0,breakT:0,
      breakDir:new V3(),ox:(Math.random()-.5)*120,oy:(Math.random()-.5)*60,sx:sl[0],sy:sl[1],sz:sl[2],
      pos:home.clone().addScaledVector(side,sl[0]).addScaledVector(u,sl[1]).addScaledVector(heading,-sl[2]),fwd:heading.clone()};
    e.mesh.position.copy(e.pos);
    enemies.push(e);g.members.push(e);
  });
  g.leader=g.members[0]||null;
  if(g.leader)groups.push(g);
  // Si nacen a la vista, un destello: no aparecen de la nada
  if(home.distanceTo(ship.pos)<900)flashAt(home,26);
  return g;
}
// Defensas de tierra (torretas y lanzamisiles): fijas sobre una torre. Cada una es un "grupo" de uno,
// así comparte la detección y el aviso con los escuadrones de su zona.
function spawnTurret(z,site){
  const kind=site.kind||'torreta',def=ENEMY_DEF[kind],slot=enemySlots.find(s=>s.free),tw=towers.find(t=>t.free);
  if(!slot||!tw)return null;
  slot.free=false;tw.free=false;site.on=true;
  const d=site.dir,top=PLANET_R+Math.max(heightAt(d.x,d.y,d.z,0),0)+TOWER_H;
  tw.g.position.copy(d).multiplyScalar(top);tw.g.quaternion.setFromUnitVectors(Y_AXIS,d);tw.g.visible=true;
  slot.mesh.geometry=ENEMY_GEO[kind];slot.mesh.material=enemyMat;slot.mesh.scale.setScalar(def.scale);slot.mesh.visible=true;
  // la luz del motor pasa a ser una baliza roja arriba de la cabeza
  const bc=slot.mesh.children[0];bc.position.set(0,1.9,0);bc.material.color.set(0xff2a1a);bc.scale.setScalar(7);
  const pos=d.clone().multiplyScalar(top+.65*def.scale);
  const fwd=z.e1.clone().addScaledVector(d,-z.e1.dot(d)).normalize().addScaledVector(d,.35).normalize();
  const g={zone:z,leader:null,members:[],wp:pos.clone(),anchor:d.clone(),state:'patrol',alert:false,lostT:0,ground:true,site};
  const e={kind,def,group:g,slot,mesh:slot.mesh,on:true,hp:def.hp*run.ventaja,hpMax:def.hp*run.ventaja,speed:0,bank:0,cool:1+Math.random()*2,burst:0,gap:0,breakT:0,
    breakDir:new V3(),ox:0,oy:0,sx:0,sy:0,sz:0,pos,fwd,tower:tw,lockT:0,reload:2+Math.random()*3,los:false,losT:0,blink:Math.random()*6};
  e.mesh.position.copy(pos);
  enemies.push(e);g.members.push(e);g.leader=e;groups.push(g);
  return g;
}
function flashAt(at,size){
  const f=flashes[flashNext];flashNext=(flashNext+1)%flashes.length;
  f.s.position.copy(at);f.t=0;f.size=size;
}
function removeEnemy(e){
  const i=enemies.indexOf(e);if(i>=0)enemies.splice(i,1);
  e.on=false;e.slot.free=true;if(e.nueva&&naves){naves.quitar(e.nueva);e.nueva=null;}e.mesh.visible=false;
  const g=e.group,mi=g.members.indexOf(e);if(mi>=0)g.members.splice(mi,1);
  if(g.leader===e)g.leader=g.members[0]||null;
  if(!g.members.length){const gi=groups.indexOf(g);if(gi>=0)groups.splice(gi,1);}
  if(g.site)g.site.on=false;
  if(e.tower){e.tower.free=true;e.tower.g.visible=false;e.tower=null;}
  if(target===e)target=null;
}
function killEnemy(e,scored){
  explode(e.pos,e.def.boom);
  if(e.nueva&&naves)naves.romper(e.nueva,_v.copy(e.fwd).multiplyScalar(e.speed||0)); // se parte en sus piezas
  if(e.misPart!==undefined&&e.misPart===mis.part)mis.kills++; // blanco de una misión
  if(e.group.site)e.group.site.alive=false; // torreta destruida: no vuelve
  if(scored){ship.kills++;addScore(e.def.score,true);maybeDrop(e.pos,e.def.drop);}
  removeEnemy(e);
  if(e.def.carrier)carrierDown(scored);
}
function alertGroup(g){g.alert=true;g.lostT=0;}
function hitEnemy(e,at,n){
  if(e.bat&&batalla){ // combatiente de la Batalla campal: no tiene slot ni grupo, se resuelve en su módulo
    hitFlash=.14;
    const caido=batalla.pegarEnt(e,n||1);
    if(caido){explosionA(caido.pos,9);ship.kills++;addScore(60,true);}
    else{burst(at,10,40,.4,1,.72,.35);FX.sparks(at,5,26);sfxTick();}
    return;
  }
  e.hp-=n||1;hitFlash=.14;
  alertGroup(e.group); // el que recibe un tiro te descubre, y avisa a los grupos cercanos
  burst(at,10,40,.4,1,.72,.35);FX.sparks(at,5,26);sfxTick();
  if(e.hp<=0)killEnemy(e,true);
}
function stepZones(dt){
  zoneT-=dt;
  if(zoneT>0)return;
  zoneT=.25;
  _d.copy(ship.pos).normalize();
  const here=_v2.copy(_d);
  let inside=null;
  for(const z of zones){
    if(z.state!=='hostil')continue; // libre (ya la despejaste) o apagada (en los modos sin zonas)
    const arc=z.arc=arcTo(here,z.dir);
    if(dead<=0&&arc<=z.r)inside=z;
    const mine=groups.filter(g=>g.zone===z);
    const seen=detectGroups(z,mine,arc);
    if(arc<z.r+ZONE_WAKE){
      for(const s of z.sites)if(s.alive&&!s.on&&freeSlots()>=1)spawnTurret(z,s);
      const squads=mine.filter(g=>!g.ground).length;
      z.spawnT-=.25;
      const slack=carrier&&carrier.on&&carrier.group.alert?3:0; // deja lugar para los drones de la nodriza
      if(z.reserve>0&&z.spawnT<=0&&squads<z.kind.active&&freeSlots()>=2+slack){
        spawnGroup(z);z.reserve--;z.spawnT=seen?7:2;
      }
      if(z.reserve<=0&&!mine.length&&z.spawned>0&&z.sites.every(s=>!s.alive)&&dead<=0){ // sin reserva, sin naves y sin torretas: zona despejada
        z.state='libre';z.seen=false;z.wall.visible=false;
        if(curZone===z){curZone=null;inside=null;}
        addScore(z.kind.bonus,false);toast('Zona despejada · +'+z.kind.bonus,3);
        onZoneCleared(z);
      }
    }else if(arc>z.r+ZONE_SLEEP&&!seen&&mine.length){ // lejos de la nave se guardan, para no gastar teléfono
      mine.forEach(g=>{if(!g.ground)z.reserve++;g.members.slice().forEach(removeEnemy);});
    }
  }
  if(inside!==curZone){
    if(inside)toast('Entraste en zona '+inside.kind.name.toLowerCase(),2.5);
    else if(curZone&&dead<=0)toast('Saliste de la zona enemiga',1.8);
    curZone=inside;
  }
}
// Quién te ve: cada grupo por su cuenta según la distancia (de frente ven más lejos que de costado o de atrás),
// y el que te ve avisa a los grupos de su zona que estén cerca. En las zonas densas el aviso llega a todos.
function detectGroups(z,mine,arc){
  const out=dead>0||arc>z.r+ZONE_LEASH;
  for(const g of mine){
    const L=g.leader;if(!L)continue;
    _eA.copy(ship.pos).sub(L.pos);
    const d=_eA.length();
    if(g.alert){
      if(out||d>DETECT_LOSE){g.lostT+=.25;if(g.lostT>=DETECT_FORGET){g.alert=false;g.lostT=0;}}
      else g.lostT=0;
    }else if(!out){
      if(g.ground||L.def.carrier){if(d<(L.def.radar||L.def.range+120))alertGroup(g);} // defensas de tierra y nodriza: radar, ven para todos lados
      else{
        const front=Math.max(0,L.fwd.dot(_eA)/(d||1));
        if(d<DETECT_SIDE+(DETECT_FRONT-DETECT_SIDE)*front)alertGroup(g);
      }
    }
  }
  if(!out){
    for(let changed=true;changed;){
      changed=false;
      for(const g of mine){
        if(g.alert||!g.leader)continue;
        for(const o of mine){
          if(o.alert&&o.lostT===0&&o.leader&&o.leader.pos.distanceTo(g.leader.pos)<z.kind.link){alertGroup(g);changed=true;break;}
        }
      }
    }
  }
  const seen=mine.some(g=>g.alert);
  if(seen&&!z.seen&&dead<=0&&z!==waveZone)toast(mine.every(g=>g.alert)&&mine.length>1?'Te detectaron · vienen todos':'Te detectaron',2);
  z.seen=seen;
  return seen;
}
function stepEnemies(dt){
  seenVel.lerp(ship.vel,1-Math.exp(-dt/AIM.lag));
  for(const g of groups)g.state=(g.alert&&dead<=0)?'attack':'patrol';
  for(let i=enemies.length-1;i>=0;i--)stepEnemy(enemies[i],dt);
}
function stepEnemy(e,dt){
  if(e.def.ground){stepTurret(e,dt);return;}
  const g=e.group,def=e.def,p=e.pos,attacking=g.state==='attack'&&!def.carrier; // la nodriza no persigue: sigue su ruta y usa los cañones
  const r=p.length();
  _eU.copy(p).divideScalar(r);
  _eP.copy(ship.pos).sub(p);
  const dP=_eP.length();
  let wantSpeed=def.patrol;
  if(attacking&&def.ram){ // los que todavía embisten van derecho adonde vas a estar
    _eT.copy(ship.pos).addScaledVector(seenVel,clamp(dP/(e.speed+30),0,2.5));
    wantSpeed=def.attack;
  }else if(attacking){
    e.breakT-=dt;
    if(e.breakT>0){ // pasó cerca: sigue de largo y después vuelve a buscarte
      _eT.copy(p).addScaledVector(e.fwd,200).addScaledVector(e.breakDir,120);
      wantSpeed=def.attack*1.1;
    }else{
      // de lejos se abren para rodearte; al entrar en alcance de tiro apuntan la trompa adonde vas a estar
      const k=clamp((dP-120)/320,0,1);
      _eT.copy(ship.pos).addScaledVector(seenVel,clamp(dP/(EB_SPEED+e.speed),0,1.6)).addScaledVector(right,e.ox*k).addScaledVector(U,e.oy*k);
      wantSpeed=dP>320?def.attack*1.25:def.attack;
      if(dP<def.breakDist){
        e.breakT=(def.breakTime||1.3)+Math.random()*.9;
        e.breakDir.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize();
      }
    }
  }else if(e===g.leader){
    if(def.carrier){if(p.distanceTo(g.wp)<260)carrierNextWp(g);}
    else if(p.distanceTo(g.wp)<90)aroundPoint(g.anchor,g.zone.kind.patrol,170,g.wp); // patrulla alrededor de su lugar
    _eT.copy(g.wp);
  }else if(g.leader){ // en formación con el líder
    const L=g.leader;
    _eA.copy(L.pos).normalize();
    _eR.crossVectors(L.fwd,_eA).normalize();
    _eT.copy(L.pos).addScaledVector(_eR,e.sx).addScaledVector(_eA,e.sy).addScaledVector(L.fwd,-e.sz);
    wantSpeed=L.speed*clamp(.85+p.distanceTo(_eT)/70,.85,1.7);
  }
  _eD.copy(_eT).sub(p).normalize();

  // Evita el terreno, las rocas y a sus compañeros
  const altH=r-PLANET_R-heightAt(_eU.x,_eU.y,_eU.z,64);
  _eL.copy(p).addScaledVector(e.fwd,e.speed*.8);
  const rl=_eL.length(),altA=rl-PLANET_R-heightAt(_eL.x/rl,_eL.y/rl,_eL.z/rl,64);
  _eL.copy(p).addScaledVector(e.fwd,e.speed*1.7);
  const rl2=_eL.length(),altB=rl2-PLANET_R-heightAt(_eL.x/rl2,_eL.y/rl2,_eL.z/rl2,64);
  const need=attacking?45:70;
  const lift=Math.max(altA<need?(need-altA)/need:0,altB<need?(need-altB)/need:0,altH<need?(need-altH)/need:0);
  if(lift>0)_eD.addScaledVector(_eU,lift*4);
  if(r-PLANET_R>1050)_eD.addScaledVector(_eU,-(r-PLANET_R-1050)/100);
  for(const rk of activeRocks){
    _eA.copy(p).sub(rk.pos);
    const d=_eA.length();
    if(d<rk.bound+40){
      if(d<rk.bound*.62){lost.roca++;killEnemy(e,false);return;}
      _eD.addScaledVector(_eA,(1-(d-rk.bound)/40)*2.2/(d||1));
    }
  }
  for(const o of enemies){
    if(o===e)continue;
    _eA.copy(p).sub(o.pos);
    const d=_eA.length();
    if(d>0&&d<24)_eD.addScaledVector(_eA,(1-d/24)*1.2/d);
  }
  _eD.normalize();

  // Gira de a poco hacia donde quiere ir e inclina las alas al doblar
  const ang=Math.acos(clamp(e.fwd.dot(_eD),-1,1));
  let turnRate=0;
  if(ang>1e-4){
    _eA.crossVectors(e.fwd,_eD);
    if(_eA.lengthSq()<1e-8)_eA.copy(_eU);
    _eA.normalize();
    const step=Math.min(ang,def.turn*dt);
    _q.setFromAxisAngle(_eA,step);e.fwd.applyQuaternion(_q).normalize();
    turnRate=_eA.dot(_eU)*step/dt;
  }
  e.bank+=(clamp(turnRate,-1.2,1.2)-e.bank)*(1-Math.exp(-4*dt));
  e.speed+=(wantSpeed-e.speed)*(1-Math.exp(-1.2*dt));
  p.addScaledVector(e.fwd,e.speed*dt);

  _eR.crossVectors(e.fwd,_eU);
  if(_eR.lengthSq()<1e-6)_eR.set(1,0,0).addScaledVector(e.fwd,-e.fwd.x);
  _eR.normalize();
  _eV.crossVectors(_eR,e.fwd).normalize();
  const cb=Math.cos(e.bank),sb=Math.sin(e.bank);
  _ex.copy(_eR).multiplyScalar(cb).addScaledVector(_eV,sb);
  _ey.copy(_eV).multiplyScalar(cb).addScaledVector(_eR,-sb);
  _ez.copy(e.fwd).negate();
  _m.makeBasis(_ex,_ey,_ez);e.mesh.quaternion.setFromRotationMatrix(_m);
  e.mesh.position.copy(p);
  if(e.nueva){
    e.nueva.pos.copy(p);e.nueva.quat.copy(e.mesh.quaternion);e.nueva.visible=e.on;
    e.nueva.dano=1-e.hp/(e.hpMax||e.def.hp); // humo, fuego y placas quemadas según la vida que le queda
    mandosDesdeGiro(e.nueva,e.qPrev,dt,{empuje:clamp(e.speed/160,0,1),velocidad:e.speed});
    e.qPrev.copy(e.mesh.quaternion);
  }

  // Dispara en ráfagas cuando tiene la trompa apuntada adonde cree que vas a estar
  if(g.state==='attack'&&def.burstN>0&&dead<=0)enemyGuns(e,dP,dt);
  // Choques
  if(altH<1.5){lost.suelo++;killEnemy(e,false);return;}
  if(dead<=0&&inv<=0&&dodge.t<=0&&dP<def.hit+2.4){
    _eA.copy(_eP).negate();
    if(def.carrier){damage(ROCK_DAMAGE,_eA);inv=Math.max(inv,.8);} // chocar la nodriza duele, pero ella sigue
    else if(def.ram){damage(def.ram*run.ventaja,_eA);killEnemy(e,false);} // los que embisten a propósito mueren en el intento
    else{
      /* Un caza que te roza ya no se mata solo. Antes se moría él y vos no, que es un intercambio que no
         tiene sentido: te sacabas enemigos de encima dejándote chocar. Ahora se separan los dos, los dos se
         llevan daño, y el enemigo sigue volando. */
      damage(Math.round(ROCK_DAMAGE*.55),_eA);
      hitEnemy(e,_eP,Math.max(1,Math.round(e.hpMax*.25)));
      e.pos.addScaledVector(_eP,def.hit+6-dP);
      e.breakT=Math.max(e.breakT,1.1);   // y se abre: deja de venirte encima por un rato
      inv=Math.max(inv,.5);
    }
  }
}
function enemyGuns(e,dP,dt){
  const def=e.def,p=e.pos;
  {
    e.cool-=dt;
    _eA.copy(ship.pos).addScaledVector(seenVel,dP/(EB_SPEED+e.speed)).sub(p).normalize();
    const facing=e.fwd.dot(_eA);
    if(e.cool<=0&&e.burst===0&&dP<def.range&&facing>def.cone){
      e.burst=def.burstN;
      /* Enjambre: el primer dron que tiene el tiro arrastra a los demás del grupo. Los que todavía no están
         apuntando no disparan al aire; se les acorta el enfriamiento para que entren en la misma andanada. */
      if(def.enjambre)for(const o of e.group.members)if(o!==e&&o.on&&o.def.enjambre&&o.burst===0&&o.cool>.35)o.cool=.12+Math.random()*.18;
    }
    if(e.burst>0){
      e.gap-=dt;
      if(e.gap<=0){
        fireEnemyBolt(e,dP);e.gap=.14;e.burst--;
        if(e.burst===0)e.cool=def.coolA+Math.random()*def.coolB;
      }
    }
  }
}
// Torreta: no se mueve. Gira el cañón hacia adonde vas a estar, nunca por debajo del horizonte.
const _tU=new V3();
function stepTurret(e,dt){
  const g=e.group,def=e.def,p=e.pos;
  _tU.copy(p).normalize();
  _eP.copy(ship.pos).sub(p);
  const dP=_eP.length(),attacking=g.state==='attack'&&dead<=0;
  if(attacking)_eD.copy(ship.pos).addScaledVector(seenVel,dP/EB_SPEED).sub(p).normalize();
  else{_q.setFromAxisAngle(_tU,.35*dt);_eD.copy(e.fwd).applyQuaternion(_q);} // vigila dando vueltas
  const el=_eD.dot(_tU),minEl=attacking?.06:.3;
  if(el<minEl)_eD.addScaledVector(_tU,minEl-el).normalize();
  const ang=Math.acos(clamp(e.fwd.dot(_eD),-1,1));
  if(ang>1e-4){
    _eA.crossVectors(e.fwd,_eD);
    if(_eA.lengthSq()>1e-10){_eA.normalize();_q.setFromAxisAngle(_eA,Math.min(ang,def.turn*dt));e.fwd.applyQuaternion(_q).normalize();}
  }
  _eR.crossVectors(e.fwd,_tU);
  if(_eR.lengthSq()<1e-6)_eR.set(1,0,0);
  _eR.normalize();
  _ey.crossVectors(_eR,e.fwd).normalize();
  _ez.copy(e.fwd).negate();
  _m.makeBasis(_eR,_ey,_ez);e.mesh.quaternion.setFromRotationMatrix(_m);
  e.blink+=dt;const bc=e.mesh.children[0];bc.material.opacity=(e.blink%1.4)<.25?1:.18; // baliza que titila: se las ve de lejos
  if(def.launcher)launcherStep(e,dt,dP,attacking);
  else if(attacking&&_eP.dot(_tU)/(dP||1)>.08)enemyGuns(e,dP,dt);
  if(dead<=0&&inv<=0&&dodge.t<=0&&dP<def.hit+2.4){_eA.copy(_eP).negate();damage(ROCK_DAMAGE,_eA);killEnemy(e,true);}
}

/* Disparos enemigos */
const EB_MAX=36,EB_SPEED=COMBATE.balasEnemigas;
const eBoltMesh=new T.InstancedMesh(new T.BoxGeometry(.42,.42,6),new T.MeshBasicMaterial({color:0xff8a4a,blending:T.AdditiveBlending,transparent:true,depthWrite:false,fog:false}),EB_MAX);
eBoltMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);eBoltMesh.frustumCulled=false;eBoltMesh.count=0;scene.add(eBoltMesh);
const eBolts=Array.from({length:EB_MAX},()=>({on:false,p:new V3(),prev:new V3(),v:new V3(),q:new Q(),life:0,dmg:8}));
let eBoltNext=0;
const seenVel=new V3(); // tu velocidad como la ven ellos: con retraso
const _aimR=new V3(),_aimAx=new V3(),_aimQ=new Q();
function fireEnemyBolt(e,dP){
  const b=eBolts[eBoltNext];eBoltNext=(eBoltNext+1)%EB_MAX;
  if(e.def.carrier)b.p.copy(e.pos).addScaledVector(_aimR.copy(e.pos).normalize(),1.3*e.def.scale); // cañones arriba del casco
  else b.p.copy(e.pos).addScaledVector(e.fwd,3*e.def.scale);
  b.prev.copy(b.p);
  const speed=EB_SPEED+e.speed,gimbal=e.def.gimbal||AIM.gimbal;
  // adonde cree que vas a estar, más un error en metros que nunca baja de AIM.errMin
  do{_aimR.set(Math.random()*2-1,Math.random()*2-1,Math.random()*2-1);}while(_aimR.lengthSq()>1);
  _eA.copy(ship.pos).addScaledVector(seenVel,dP/speed).addScaledVector(_aimR,(AIM.errMin+dP*AIM.errK)/(e.def.punteria||1)).sub(b.p).normalize();
  // el cañón sale por la trompa y corrige poco: si la nave no te apunta, la bala no te busca
  const ang=Math.acos(clamp(e.fwd.dot(_eA),-1,1));
  if(ang>gimbal){
    _aimAx.crossVectors(e.fwd,_eA);
    if(_aimAx.lengthSq()>1e-10){_aimAx.normalize();_aimQ.setFromAxisAngle(_aimAx,gimbal);_eA.copy(e.fwd).applyQuaternion(_aimQ);}
    else _eA.copy(e.fwd);
  }
  b.q.setFromUnitVectors(Z_AXIS,_eA);
  b.v.copy(_eA).multiplyScalar(speed);
  b.life=1.7;b.dmg=e.def.dmg*(e.dmgK||1);b.on=true;b.dmg*=run.ventaja;b.area=e.def.area||0;
  if(navesActivas())naves.fogonazo(b.p,e.def.scale||1); // dmgK: munición de práctica; ventaja: la dificultad // dmgK: munición de práctica en las misiones
  if(dP+80>speed*1.7)b.life=(dP+80)/speed; // las torretas tiran más lejos
  sfxEnemyShot(b.p);
}
/* Cuánto se infla la silueta de la nave para decidir si una bala pegó: es el grosor de la bala.
   Va atado a la dificultad, así que en Fácil te pasan más cerca sin tocarte y en Extremo te rozan.
   Medido con bisección sobre la silueta del Caza A, la frontera arriba y abajo queda así:
     Fácil 0,90 m · Medio 1,035 m · Difícil 1,17 m · Extremo 1,26 m
   El casco llega a 1,04 m, así que en Extremo te pegan balas que pasan 22 cm por afuera y en Fácil ves
   balas que lo atraviesan sin hacerte nada. Es el precio de que la dificultad se sienta, y está elegido. */
const MARGEN_BASE=.45;
function margenImpacto(){ return MARGEN_BASE*((DIFF[run.diff]||DIFF.medio).ventaja); }
// ¿La bala tocó la nave? Primero una bola grande (barato) y después la forma real:
// el triángulo de la nave visto desde arriba y su poco espesor.
const _hInv=new Q(),_hS=new V3(),_hP=new V3();
function boltHitsShip(a,b){
  if(navesActivas()&&navePropia){   // silueta de verdad del diseño nuevo, no el triángulo
    _hS.copy(b).sub(a);
    const n=Math.max(1,Math.min(48,Math.ceil(_hS.length()/.35))); // al menos 1: con un tramo de largo 0, i/n daba NaN y contaba como golpe
    for(let i=0;i<=n;i++){
      _hP.copy(a).addScaledVector(_hS,i/n);
      if(naves.golpea(navePropia,_hP,margenImpacto()))return true;
    }
    return false;
  }
  if(!segmentSphereHit(a,b,ship.pos,3.4))return false;
  _hInv.copy(ship.q).invert();
  _hS.copy(b).sub(a);
  const n=Math.max(1,Math.min(48,Math.ceil(_hS.length()/.35))); // al menos 1: con un tramo de largo 0, i/n daba NaN y contaba como golpe
  for(let i=0;i<=n;i++){
    _hP.copy(a).addScaledVector(_hS,i/n).sub(ship.pos).applyQuaternion(_hInv);
    if(Math.abs(_hP.y-.12)>.62)continue;
    // dentro del triángulo punta (0,-3), alas (±2.4,1.6), con medio metro de margen por el grosor de la bala
    const x=Math.abs(_hP.x),z=_hP.z,m=.45;
    if(z>1.6+m||z<-3-m)continue;
    if(x*4.6-(z+3)*2.4>m*5.19)continue; // borde de la punta al ala (5.19 = largo del borde)
    return true;
  }
  return false;
}
// distancia de un punto a un tramo (de dónde a dónde viajó la bala en este cuadro)
const _sdA=new V3(),_sdB=new V3();
function segDist(a,b,p){
  _sdA.copy(b).sub(a);const l2=_sdA.lengthSq();
  const t=l2>0?clamp(_sdB.copy(p).sub(a).dot(_sdA)/l2,0,1):0;
  return _sdB.copy(a).addScaledVector(_sdA,t).distanceTo(p);
}
/* Compañeros: todavía no tienen vida (llega con las misiones que la necesiten). Mientras tanto simulan los golpes:
   un tiro que les pega larga chispas y les deja humo y placas quemadas por un rato, pero nunca los derriba.
   Un tiro que pasa cerca los hace esquivar. */
const ALIADO_DANO_MAX=.7; // humo y placas quemadas, sin fuego ni caída
function aliadoTocado(b){
  if(!allies.length)return false;
  for(const a of allies){
    if(!a.mesh.visible)continue;
    const d=segDist(b.prev,b.p,a.pos);
    if(d<3.2){
      b.on=false;
      a.danoSim=Math.min(ALIADO_DANO_MAX,(a.danoSim||0)+b.dmg/45);
      if(navesActivas())naves.chispas(b.p,7);else burst(b.p,6,20,.4,1,.8,.5);
      esquivarAliado(a,b);
      return true;
    }
    if(d<28)esquivarAliado(a,b);
  }
  return false;
}
function esquivarAliado(a,b){
  if(a.man||a.evade>0)return;
  _aX.copy(a.pos).sub(b.p);
  // para el costado contrario al tiro
  a.evade=1.1;a.evDir=_aX.dot(_aR)>=0?1:-1;
}
function stepEnemyBolts(dt){
  let count=0;
  for(const b of eBolts){
    if(!b.on)continue;
    b.prev.copy(b.p);b.p.addScaledVector(b.v,dt);b.life-=dt;
    if(b.life<=0){b.on=false;continue;}
    const br=b.p.length();
    if(br-PLANET_R<MAX_H&&br<=PLANET_R+heightAt(b.p.x/br,b.p.y/br,b.p.z/br,64)){burst(b.p,6,20,.4,.6,.5,.4);b.on=false;continue;}
    if(dead<=0&&inv<=0&&dodge.t<=0&&boltHitsShip(b.prev,b.p)){
      b.on=false;damage(b.dmg,b.v);
      continue;
    }
    // la pesada: un tiro que pasa cerca igual hace parte del daño, con una explosión chica
    if(b.area&&dead<=0&&inv<=0&&dodge.t<=0&&segDist(b.prev,b.p,ship.pos)<b.area){
      b.on=false;burst(b.p,10,26,.5,1,.7,.4);damage(b.dmg*.4,b.v);
      continue;
    }
    if(aliadoTocado(b))continue;
    _m.compose(b.p,b.q,_one);eBoltMesh.setMatrixAt(count++,_m);
  }
  eBoltMesh.count=count;eBoltMesh.instanceMatrix.needsUpdate=true;
}

/* ---------- Daño, escudo y recalentamiento ---------- */
const elBarShield=$('#barShield'),elBarHull=$('#barHull'),elBarDodge=$('#barDodge'),elVitals=$('#vitals'),elHeat=$('#heatBar'),elFx=$('#speedFx'),elHurt=$('#hurt'),elDmg=$('#dmgDir'),elToast=$('#toast'),elLead=$('#lead'),elZoneMk=$('#zoneMk'),elZoneDist=$('#zoneDist');
let hurtA=0,dmgA=0,toastT=0,hitFlash=0,smokeT=0,sparkT=0,alarmT=0,wasTurbo=false,vitT=0,zoneMkT=0;
const shieldFx=createShield(T,shipGroup),_shD=new V3(); // se ilumina más donde pegó el tiro
/* Los últimos avisos, para las pruebas: el cartel muestra uno solo, así que si dos avisos caen juntos el
   segundo tapa al primero y una prueba que lee el cartel sale cara o cruz. Con esto puede mirar los últimos. */
const toastLog=[];
function toast(text,secs){
  elToast.textContent=text;elToast.hidden=false;toastT=secs||1.2;
  toastLog.push(text);if(toastLog.length>12)toastLog.shift();
}
function damage(n,dir){
  if(dead>0||inv>0)return;
  shieldWait=SHIELD_DELAY;
  const onShield=Math.min(shield,n);
  shield-=onShield;hull-=n-onShield;
  if(run.mode==='historia')mis.dmg+=Math.min(n,shield+hull+n); // shield+hull+n: lo que había antes del golpe
  if(repairT>0)endRepair(true); // cualquier golpe corta la reparación
  if(settings.vibrate&&navigator.vibrate)try{navigator.vibrate(n>=20?60:30);}catch(e){}
  elHurt.classList.toggle('shield',n-onShield<=0);
  hurtA=n-onShield<=0?.55:1;
  if(n-onShield<=0){
    // de dónde vino, en coordenadas de la nave
    if(dir)_shD.copy(dir).negate().applyQuaternion(_q.copy(ship.q).invert());else _shD.set(0,0,-1);
    shieldFx.hit(_shD);sfxShieldHit();
  }
  else{sfxHullHit();if(!reduceMotion)shake=Math.max(shake,1.1);}
  if(dir){ // arco que marca de dónde vino el golpe
    _eA.copy(ship.pos).sub(_v.copy(dir).normalize().multiplyScalar(60)).applyMatrix4(camera.matrixWorldInverse);
    elDmg.style.transform='rotate('+(Math.atan2(_eA.x,_eA.y)*180/Math.PI).toFixed(1)+'deg)';
    dmgA=1;
  }
  if(hull<=0){hull=0;crash('combate');}
}
/* ---------- Chocar contra una construcción ----------
   Las ciudades, las bases y los puentes paran la nave: antes se los atravesaba. Rebota como contra una roca,
   te hace daño, y la pieza que golpeaste se viene abajo — un avión que se lleva puesto un hangar lo rompe. */
const _cl=new V3(),_cn=new V3(),_cq=new Q();
function stepChoqueHitos(){
  // inv no se mira acá: aunque seas invulnerable el edificio te para igual, lo que no hace es dañarte
  if(!hitos||dead>0||bounceT>0)return;
  const caja=hitos.golpea(ship.pos,2.6);
  if(!caja)return;
  // de qué cara salir: la que está más cerca en proporción a lo que mide la caja en ese eje
  _cl.copy(ship.pos).sub(caja.centro).applyQuaternion(_cq.copy(caja.q).invert());
  const rx=Math.abs(_cl.x)/caja.half.x,ry=Math.abs(_cl.y)/caja.half.y,rz=Math.abs(_cl.z)/caja.half.z;
  if(rx>=ry&&rx>=rz)_cn.set(Math.sign(_cl.x)||1,0,0);
  else if(ry>=rz)_cn.set(0,Math.sign(_cl.y)||1,0);
  else _cn.set(0,0,Math.sign(_cl.z)||1);
  _cn.applyQuaternion(caja.q).normalize();
  ship.pos.addScaledVector(_cn,3.2);
  const vn=fwd.dot(_cn);
  if(vn<0){
    _d.copy(fwd).addScaledVector(_cn,-1.6*vn).normalize();
    _q.setFromUnitVectors(fwd,_d);
    ship.q.premultiply(_q).normalize();
    fwd.copy(_d);right.set(1,0,0).applyQuaternion(ship.q);up.set(0,1,0).applyQuaternion(ship.q);
  }
  ship.vel.copy(_cn).multiplyScalar(Math.max(ship.speed*.75,40));
  bounceT=.6;
  // la pieza que te llevaste puesta se cae igual, aunque te mates
  romperCaja(caja,ship.pos,false,Math.round(4+Math.min(1,ship.speed/TUNE.vmax)*8));
  /* Chocar una construcción te destruye, igual que el suelo. Decisión de Santiago: una nave a 150 m/s
     contra un edificio no se rasguña. Si sos invulnerable, el edificio te para pero no te mata. */
  if(inv<=0){toast('Chocaste '+caja.lugar.nombre,1.3);crash('choque');}
}
const _n2=new V3();
function rockHit(r){
  _n2.copy(ship.pos).sub(r.pos).normalize();
  ship.pos.addScaledVector(_n2,2.4);
  const vn=fwd.dot(_n2);
  if(vn<0){ // la trompa rebota contra la roca
    _d.copy(fwd).addScaledVector(_n2,-1.6*vn).normalize();
    _q.setFromUnitVectors(fwd,_d);
    ship.q.premultiply(_q).normalize();
    fwd.copy(_d);right.set(1,0,0).applyQuaternion(ship.q);up.set(0,1,0).applyQuaternion(ship.q);
  }
  ship.vel.copy(_n2).multiplyScalar(Math.max(ship.speed*.8,40));
  bounceT=.55;
  // Chocar un asteroide también te destruye, igual que una construcción y que el suelo
  if(inv<=0){
    burst(ship.pos,24,40,.5,1,.7,.4);
    toast('Chocaste un asteroide',1.3);
    crash('choque');
  }
}
/* ---------- Térmicas volcánicas ----------
   Sobre roca volcánica el suelo está caliente y el aire sube. Cuanto más bajo volás, más te levanta, y además
   sacude: Corona Negra se vuela distinto del resto del planeta, que es de lo que se trata.
   No cuesta nada medirlo: groundCheck ya saca la muestra completa del terreno debajo de la nave en cada cuadro,
   así que la térmica sale de S.lava, que ya estaba calculado. */
const TERMICA={
  subida:19,     // m/s de empuje hacia arriba, pegado al suelo y sobre lava pura
  techo:1100,    // a esta altura sobre el suelo ya no se siente
  sacudon:.85,   // cuánto zarandea la trompa y el alabeo
  calor:2.2      // el motor se calienta esto de veces más rápido volando sobre la lava
};
let termSuave=0;
function stepTermica(dt){
  const alto=Math.max(ship.alt||0,0);
  const caida=1-sstep(0,TERMICA.techo,alto);
  // la roca volcánica ya levanta aire; sobre los charcos de lava levanta bastante más
  const obj=Math.min(1,(ship.volc||0)*.7+(ship.lava||0)*.6)*caida*caida;
  termSuave+=(obj-termSuave)*(1-Math.exp(-2.4*dt));   // el aire no cambia de golpe: entra y sale suave
  return termSuave;
}
function stepHeat(dt){
  if(overheat>0){
    overheat=Math.max(0,overheat-dt);
    heat=Math.max(0,heat-dt/TUNE.coolTime);
    return;
  }
  const over=ship.throttle-TUNE.cruise;
  // volando bajo sobre la lava el motor traga aire caliente y se recalienta antes: el turbo dura menos
  const lava=1+(ship.termica||0)*(TERMICA.calor-1);
  heat=clamp(over>.001?heat+over/(1-TUNE.cruise)*dt/TUNE.heatTime*lava:heat-dt/TUNE.coolTime,0,1);
  if(heat>=1){ // se pasó: el motor cae un rato y la barra vuelve a crucero
    overheat=TUNE.overheatLock;ship.throttle=TUNE.cruise;showThrust();
    blip(240,70,.5,.08,'sawtooth');
  }
}
/* Mira de punto de impacto: el enemigo más cerca de la nariz, y hacia dónde conviene apuntar para pegarle */
let target=null,targetAssist=0;
const leadPoint=new V3();
function updateTarget(){
  target=null;targetAssist=0;
  if(!run.assist)return; // Extremo: sin marca de impacto ni corrección de tiros
  let best=.978;
  for(const e of enemies){
    _eA.copy(e.pos).sub(ship.pos);
    const d=_eA.length();
    if(d>620||d<5)continue;
    const c=_eA.dot(fwd)/d;
    if(c>best){best=c;target=e;}
  }
  if(camTarget&&camTarget.on&&camTarget!==target){ // el blanco elegido tiene prioridad si está al alcance de la mira
    _eA.copy(camTarget.pos).sub(ship.pos);
    const d=_eA.length();
    if(d<=620&&d>=5&&_eA.dot(fwd)/d>.978)target=camTarget;
  }
  if(target){
    const t=target.pos.distanceTo(ship.pos)/(BOLT_SPEED+ship.speed);
    // si el blanco no trae rumbo o velocidad no se adelanta nada, pero no se cae el cuadro: un error acá
    // congela la pantalla mientras la partida sigue
    leadPoint.copy(target.pos);
    if(target.fwd&&typeof target.speed==='number')leadPoint.addScaledVector(target.fwd,target.speed*t);
    _eA.copy(leadPoint).sub(ship.pos).normalize();
    targetAssist=sstep(.978,.995,_eA.dot(fwd));
  }
}
/* ---------- Botón Blanco: tocar elige o cambia de enemigo, mantener lo suelta ---------- */
// Qué enemigos valen para fijar: los que se ven (sin montaña ni planeta en el medio) y son de tu sector o te están atacando.
// La línea de vista se recalcula cada cuarto de segundo por enemigo.
function fijable(e){
  const g=e.group,z=g&&g.zone;
  const sector=!z||z.r>=1e9||g.state==='attack'||z===curZone||(mis.sector&&z===mis.sector)||e.pos.distanceTo(ship.pos)<FIJADO.cerca;
  if(!sector)return false;
  const now=run.t;
  if(e.visT===undefined||now-e.visT>.25||now<e.visT){e.visT=now;e.vis=lineOfSight(ship.pos,e.pos);}
  return e.vis;
}
/* En la Batalla campal los blancos no son los enemigos del juego sino los combatientes de los otros bandos.
   Sin esto no tienen marca, no se los puede elegir y el misil no los fija: fue lo que pasó en la primera
   prueba, con 59 naves disparándole al jugador y cero presencia en el HUD. */
function blancosActivos(){return run.mode==='batalla'&&batalla?batalla.blancos('guardia'):enemies;}
function tgtBest(){return mejorBlanco(blancosActivos(),ship.pos,fwd,fijable);}
function tgtNext(){return siguienteBlanco(enemies,ship.pos,fwd,camTarget,fijable);}
function tgtTap(){
  if(dead>0)return;
  const t=camTarget&&camTarget.on?tgtNext():tgtBest();
  if(!t){toast('No hay enemigos cerca',1.2);return;}
  if(t===camTarget){toast('Es el único enemigo cerca',1.1);return;}
  camTarget=t;blip(1150,1500,.06,.03,'square');
  if(!tgtHint){tgtHint=true;toast('Tocá para cambiar · Mantené para soltar',2.6);}
}
function tgtOff(silent){
  if(camTarget&&!silent){blip(900,560,.09,.03,'square');toast('Blanco suelto',1);}
  camTarget=null;
}
function tgtPress(){
  if(tgtTimer)clearTimeout(tgtTimer);
  tgtTimer=setTimeout(()=>{tgtTimer=0;tgtOff(false);},TGT_HOLD);
}
function tgtRelease(){
  if(!tgtTimer)return; // ya lo soltó al mantener
  clearTimeout(tgtTimer);tgtTimer=0;tgtTap();
}
function tgtCancel(){if(tgtTimer){clearTimeout(tgtTimer);tgtTimer=0;}}
function stepCamTarget(){
  if(!camTarget)return;
  if(dead>0){camTarget=null;return;}
  if(!camTarget.on){ // el blanco cayó o se retiró: pasa solo al siguiente
    camTarget=tgtBest();
    if(camTarget)blip(1150,1500,.06,.025,'square');else toast('Sin blancos cerca',1.2);
    return;
  }
  if(blancoPerdido(camTarget,ship.pos)){camTarget=null;toast('Blanco perdido',1.2);}
}

/* ---------- Reparación: se activa con un toque y cualquier golpe la corta ---------- */
const repairFx=glow(0xa5e36f,7);repairFx.material.opacity=0;shipGroup.add(repairFx);
function tryRepair(){
  if(dead>0||repairT>0)return;
  if(repairCool>0){toast('Reparación en recarga · '+Math.ceil(repairCool)+' s',1.2);return;}
  if(hull>=TUNE.hull){toast('La vida está completa',1.2);return;}
  if(run.repUsadas>=run.reparaciones){toast('Sin reparaciones en esta partida',1.4);return;}
  run.repUsadas=(run.repUsadas||0)+1;
  repairT=REPAIR_TIME;toast('Reparando',1.2);sfxPickup();
}
function endRepair(cut){
  repairT=0;repairCool=REPAIR_COOL;
  if(cut)toast('Reparación cortada',1.6);
}
function stepRepair(dt){
  if(repairT>0&&dead<=0){
    repairT-=dt;
    hull=Math.min(TUNE.hull,hull+REPAIR_AMOUNT/REPAIR_TIME*dt);
    repairFx.material.opacity=.26+.16*Math.sin(ship.t*9);
    repairFxT-=dt;
    if(repairFxT<=0){
      repairFxT=.07;
      _a.copy(ship.pos).add(_v.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize().multiplyScalar(2+Math.random()*2));
      burst(_a,1,5,.5,.42,.95,.45);
    }
    if(repairT<=0||hull>=TUNE.hull)endRepair(false);
  }else{
    repairFx.material.opacity=0;
    if(repairCool>0)repairCool=Math.max(0,repairCool-dt);
  }
}

/* ---------- Misiles guiados: se mantiene apretado el botón para fijar el blanco y se dispara al soltar ---------- */
function lockCancel(){lockOn=false;lockTarget=null;lockP=0;}
function lockStart(){
  if(dead>0)return;
  if(missiles<=0){toast('Sin misiles',1);return;}
  lockOn=true;lockTarget=null;lockP=0;lockBeep=0;
}
function lockRelease(){
  if(!lockOn)return;
  const t=lockTarget,ready=t&&t.on&&lockP>=1&&missiles>0&&dead<=0;
  lockCancel();
  if(ready)launchMissile(t);
  else if(dead<=0&&missiles>0)toast('Sin blanco fijado',1); // no gasta el misil
}
function stepLock(dt){
  if(!lockOn)return;
  const r=pasoFijado(blancosActivos(),ship.pos,fwd,lockTarget,camTarget,fijable);
  if(r.reinicia){lockTarget=r.blanco;lockP=0;}
  if(!lockTarget)return;
  lockP=Math.min(1,lockP+dt/FIJADO.lockTime);
  lockBeep-=dt;
  if(lockBeep<=0){
    lockBeep=lockP>=1?.11:.26;
    if(lockP>=1)blip(1640,1640,.06,.035,'square');else blip(980,980,.05,.025,'square');
  }
}
const rocketGeo=new T.ConeGeometry(.3,2.6,8);rocketGeo.rotateX(-Math.PI/2);
const NOSE=new V3(0,0,-1);
const rockets=Array.from({length:6},()=>{
  const mesh=new T.Mesh(rocketGeo,new T.MeshLambertMaterial({color:0xf0ece2,emissive:0x2a2a2a,fog:false}));
  const g=glow(0xffb45c,3.4);g.position.z=1.5;mesh.add(g);
  mesh.visible=false;scene.add(mesh);
  return {mesh,on:false,pos:new V3(),prev:new V3(),dir:new V3(),speed:0,life:0,target:null,smokeT:0,warned:false};
});
// Misiles colgados del diseño: cuántos lugares tiene y de cuál sale el próximo (quedan: los que había antes de tirar)
function misilesColgados(){const P=navesActivas()&&naves.puntos(NAVE_PROPIA);return P&&P.misiles?P.misiles.length:0;}
function misilColgado(quedan){
  const P=navesActivas()&&naves.puntos(NAVE_PROPIA);if(!P||!P.misiles||!P.misiles.length)return null;
  const i=P.misiles.length-quedan;return P.misiles[clamp(i,0,P.misiles.length-1)];
}
function launchMissile(t){
  const m=rockets.find(x=>!x.on);if(!m)return;
  missiles--;
  if(missileT<=0&&missileRegen)missileT=MISSILE_RELOAD;
  const side=ship.side=1-ship.side;
  const lug=misilColgado(missiles+1); // sale del misil colgado que toca, si la nave los tiene
  if(lug)m.pos.fromArray(lug).applyQuaternion(ship.q).add(ship.pos);
  else m.pos.copy(side?muzzleR:muzzleL).applyQuaternion(ship.q).add(ship.pos).addScaledVector(up,-.5);
  m.prev.copy(m.pos);m.dir.copy(fwd);m.speed=ship.speed+25;m.life=MISSILE_LIFE;m.target=t;m.on=true;m.smokeT=0;m.warned=false;
  m.mesh.position.copy(m.pos);m.mesh.quaternion.setFromUnitVectors(NOSE,m.dir);m.mesh.visible=true;
  (side?flashR:flashL).material.opacity=1;
  alertGroup(t.group); // un misil lanzado delata tu posición al grupo de su blanco
  sfxMissile();
}
function blowMissile(m){
  const at=m.pos.clone();
  m.on=false;m.mesh.visible=false;
  explode(at,8);
  // Daño de lleno al que esté pegado, y una parte a los que estén cerca
  enemies.slice().forEach(e=>{
    const d=e.pos.distanceTo(at);
    if(d<e.def.hit+4)hitEnemy(e,at,MISSILE_DMG);
    else if(d<SPLASH_R)hitEnemy(e,at,SPLASH_DMG);
  });
}
function stepMissiles(dt){
  for(const m of rockets){
    if(!m.on)continue;
    m.life-=dt;
    if(m.life<=0){blowMissile(m);continue;}
    if(m.target&&!m.target.on){ // si el blanco ya cayó, busca al más cercano adelante
      m.target=null;
      let bd=500;
      for(const e of enemies){
        _eA.copy(e.pos).sub(m.pos);
        const d=_eA.length();
        if(d<bd&&_eA.dot(m.dir)/(d||1)>.5){bd=d;m.target=e;}
      }
    }
    if(m.target){
      const tg=m.target,dist=tg.pos.distanceTo(m.pos);
      _eT.copy(tg.pos).addScaledVector(tg.fwd,tg.speed*dist/Math.max(m.speed,60)*.6);
      _eD.copy(_eT).sub(m.pos).normalize();
      const ang=Math.acos(clamp(m.dir.dot(_eD),-1,1));
      if(ang>1e-4){
        _eA.crossVectors(m.dir,_eD);
        if(_eA.lengthSq()>1e-8){
          _q.setFromAxisAngle(_eA.normalize(),Math.min(ang,MISSILE_TURN*dt));
          m.dir.applyQuaternion(_q).normalize();
        }
      }
      // Algunos enemigos intentan esquivar en el último momento
      if(!m.warned&&dist<170){
        m.warned=true;
        if(Math.random()<.4){tg.breakT=1.1;tg.breakDir.set(Math.random()-.5,Math.random()-.5,Math.random()-.5).normalize();}
      }
    }
    m.speed+=(MISSILE_SPEED-m.speed)*(1-Math.exp(-1.7*dt));
    m.prev.copy(m.pos);m.pos.addScaledVector(m.dir,m.speed*dt);
    m.mesh.position.copy(m.pos);m.mesh.quaternion.setFromUnitVectors(NOSE,m.dir);
    m.smokeT-=dt;
    if(m.smokeT<=0){m.smokeT=.045;emitSmoke(m.pos,1.5,.6,.72,false);}

    let boom=false;
    for(const e of enemies){if(segmentSphereHit(m.prev,m.pos,e.pos,e.def.hit+2)){boom=true;break;}}
    if(!boom){
      const mr=m.pos.length();
      if(mr-PLANET_R<MAX_H&&mr<=PLANET_R+heightAt(m.pos.x/mr,m.pos.y/mr,m.pos.z/mr,64))boom=true;
    }
    if(!boom)for(const r of activeRocks){if(r.mesh&&m.pos.distanceTo(r.pos)<r.bound&&insideRock(r,m.pos)){boom=true;break;}}
    if(boom)blowMissile(m);
  }
}

function stepCombat(dt){
  stepHeat(dt);
  stepRepair(dt);
  if(missileRegen&&missiles<TUNE.missiles&&missileT>0){
    missileT-=dt;
    if(missileT<=0){missiles++;missileT=missiles<TUNE.missiles?MISSILE_RELOAD:0;}
  }
  stepCamTarget();
  stepLock(dt);
  if(dodge.t>0)dodge.t=Math.max(0,dodge.t-dt);
  if(dodge.cool>0)dodge.cool=Math.max(0,dodge.cool-dt);
  if(bounceT>0)bounceT-=dt;
  if(hitInv>0)hitInv-=dt;
  if(hitFlash>0)hitFlash-=dt;
  shieldFx.step(dt);
  if(dead<=0){
    if(shieldWait>0)shieldWait-=dt;
    else if(shield<SHIELD_MAX)shield=Math.min(SHIELD_MAX,shield+SHIELD_REGEN*dt);
    // Daño visible: humo con media vida, chispas y alarma cuando queda poca
    if(hull<50){
      smokeT-=dt;
      if(smokeT<=0){smokeT=hull<25?.045:.09;_a.copy(TAIL).applyQuaternion(ship.q).add(ship.pos);emitSmoke(_a,hull<25?3.4:2.4,1.1);}
    }
    if(hull<25){
      sparkT-=dt;
      if(sparkT<=0){sparkT=.22;_a.copy(Math.random()<.5?WING_L:WING_R).applyQuaternion(ship.q).add(ship.pos);burst(_a,5,18,.35,1,.6,.25);}
      alarmT-=dt;
      if(alarmT<=0){alarmT=.8;blip(660,520,.16,.04,'sawtooth');}
    }
    const tf=ship.tf;
    if(tf>.05&&!reduceMotion)shake=Math.max(shake,tf*.16);
    if(tf>.3&&!wasTurbo){wasTurbo=true;startShock();sfxWhoosh();}
    else if(tf<.1)wasTurbo=false;
  }
  if(combo>0&&ship.t-lastKill>COMBO_TIME)combo=0;
  stepShock(dt);
  updateTarget();
}
/* Estallido al entrar en turbo */
const shockRing=new T.Mesh(new T.RingGeometry(.86,1,48),new T.MeshBasicMaterial({color:0xcffcf4,blending:T.AdditiveBlending,transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide,fog:false}));
shockRing.visible=false;scene.add(shockRing);
let shockT=1;
function startShock(){shockT=0;shockRing.visible=true;shockRing.position.copy(ship.pos);shockRing.quaternion.copy(ship.q);if(!reduceMotion)shake=Math.max(shake,.7);}
function stepShock(dt){
  if(shockT>=1)return;
  shockT=Math.min(1,shockT+dt/.5);
  shockRing.scale.setScalar(2+shockT*26);
  shockRing.material.opacity=(1-shockT)*.8;
  if(shockT>=1)shockRing.visible=false;
}

/* ---------- Misiles enemigos: los lanzamisiles te fijan con línea de vista y tiran un misil que te persigue ----------
   Se esquiva con la evasión (le hace perder el rastro), con turbo a fondo (va apenas más lento que tu velocidad máxima)
   o poniendo una montaña en el medio. */
const EM={speed:COMBATE.misilEnemigo,turn:1.25,life:11,dmg:30,fuse:7,accel:90}; // más lento que cualquier nave a fondo: con turbo se lo deja atrás
const threat={lock:0,incoming:0,beepT:0};
const eMslMat=new T.MeshLambertMaterial({color:0xb8392b,emissive:0x3a0a06,fog:false});
const eMsl=Array.from({length:6},()=>{
  const mesh=new T.Mesh(rocketGeo,eMslMat);mesh.scale.setScalar(1.4);
  const g=glow(0xff5a2a,3.6);g.position.z=1.5;mesh.add(g);
  mesh.visible=false;scene.add(mesh);
  return {mesh,on:false,pos:new V3(),vel:new V3(),life:0,track:false,smokeT:0};
});
const _los=new V3();
function lineOfSight(a,b){
  for(let i=1;i<10;i++){
    _los.copy(a).lerp(b,i/10);
    const r=_los.length();_los.divideScalar(r);
    if(r<PLANET_R+heightAt(_los.x,_los.y,_los.z,64)+2)return false;
  }
  return true;
}
function launcherStep(e,dt,dP,attacking){
  const def=e.def;
  e.reload=Math.max(0,e.reload-dt);
  e.losT-=dt;
  if(e.losT<=0){e.losT=.25;e.los=attacking&&dP<def.range&&lineOfSight(e.pos,ship.pos);}
  const can=attacking&&dead<=0&&e.reload<=0&&dP<def.range&&e.los&&dodge.t<=0;
  if(can)e.lockT+=dt;else e.lockT=Math.max(0,e.lockT-dt*1.5);
  if(e.lockT>0)threat.lock=Math.max(threat.lock,Math.min(1,e.lockT/def.lockTime));
  if(e.lockT>=def.lockTime){e.lockT=0;e.reload=def.reload;fireEnemyMissile(e);}
}
function fireEnemyMissile(e){
  const m=eMsl.find(x=>!x.on);if(!m)return;
  const u=_v.copy(e.pos).normalize();
  m.pos.copy(e.pos).addScaledVector(u,3);
  m.vel.copy(ship.pos).sub(m.pos).normalize().addScaledVector(u,.6).normalize().multiplyScalar(40); // sale hacia arriba y se endereza
  m.life=EM.life;m.track=true;m.on=true;m.smokeT=0;m.mesh.visible=true;
  m.mesh.position.copy(m.pos);
  blip(160,520,.45,.05,'sawtooth');
}
function killEnemyMissile(m,boom){if(boom)explode(m.pos,boom);m.on=false;m.mesh.visible=false;}
const _mT=new V3(),_mD=new V3(),_mA=new V3();
function stepEnemyMissiles(dt){
  let incoming=0;
  for(const m of eMsl){
    if(!m.on)continue;
    m.life-=dt;
    if(m.life<=0){killEnemyMissile(m,5);continue;}
    if(m.track&&(dodge.t>0||dead>0))m.track=false; // la evasión le hace perder el rastro
    _mT.copy(ship.pos).sub(m.pos);
    const d=_mT.length(),sp=m.vel.length(),nsp=Math.min(EM.speed,sp+EM.accel*dt);
    if(m.track&&m.vel.dot(_mT)<-.3*d*sp)m.track=false; // ya te pasó de largo
    if(m.track){
      _mD.copy(ship.pos).addScaledVector(ship.vel,Math.min(d/EM.speed,2)*.6).sub(m.pos).normalize();
      _mA.copy(m.vel).normalize();
      const ang=Math.acos(clamp(_mA.dot(_mD),-1,1));
      if(ang>1e-4){_eA.crossVectors(_mA,_mD);if(_eA.lengthSq()>1e-10){_eA.normalize();_mA.applyAxisAngle(_eA,Math.min(ang,EM.turn*dt));}}
      m.vel.copy(_mA).multiplyScalar(nsp);
      incoming++;
    }else m.vel.setLength(nsp);
    m.pos.addScaledVector(m.vel,dt);
    m.mesh.position.copy(m.pos);m.mesh.quaternion.setFromUnitVectors(NOSE,_mA.copy(m.vel).normalize());
    m.smokeT-=dt;if(m.smokeT<=0){m.smokeT=.05;emitSmoke(m.pos,1.8,.8,.6,false);}
    const r=m.pos.length();_mD.copy(m.pos).divideScalar(r);
    if(r<PLANET_R+heightAt(_mD.x,_mD.y,_mD.z,64)+1){killEnemyMissile(m,8);continue;} // contra el suelo o la montaña
    if(m.track&&dead<=0&&inv<=0&&_mT.copy(ship.pos).sub(m.pos).length()<EM.fuse){
      damage(EM.dmg*run.ventaja,_mA.copy(_mT).negate().normalize());killEnemyMissile(m,11);
    }
  }
  threat.incoming=incoming;
}

// Aviso en pantalla: ámbar mientras te fijan (pita cada vez más rápido), rojo con un misil en camino
const elWarn=$('#warn'),emks=[];
for(let i=0;i<6;i++){const d=document.createElement('i');d.className='emk';d.hidden=true;$('#emks').appendChild(d);emks.push(d);}
/* El cartel #warn es uno solo y lo usan dos: el suelo (groundCheck) y esto. Hasta dic 2026 esto lo escondía en
   cada cuadro sin amenaza, así que el aviso de terreno se prendía y se apagaba en el mismo cuadro y nunca se
   veía: se chocaba sin aviso. Ahora esto sólo esconde el cartel si lo había puesto él, y el suelo tiene
   prioridad (ver amenazaEnCartel en groundCheck). */
function updateThreat(dt){
  const inc=threat.incoming>0&&dead<=0,lk=threat.lock>0&&!inc&&dead<=0;
  if((inc||lk)&&!warning&&!sueloCerca){
    amenazaEnCartel=true;
    elWarn.hidden=false;elWarn.classList.toggle('msl',inc);
    const txt=inc?'¡Misil! Esquivá o acelerá':'Te están fijando';
    if(elWarn.textContent!==txt)elWarn.textContent=txt;
    threat.beepT-=dt;
    if(threat.beepT<=0){
      threat.beepT=inc?.13:.55-.4*threat.lock;
      if(inc)blip(2100,1800,.06,.035,'square');else blip(1300,1300,.07,.03,'square');
      elWarn.classList.toggle('blink');
    }
  }else if(amenazaEnCartel){amenazaEnCartel=false;elWarn.hidden=true;elWarn.classList.remove('msl','blink');threat.beepT=0;warnT=0;}
  eMsl.forEach((m,i)=>{
    const el=emks[i];
    if(!m.on||!m.track||dead>0){if(!el.hidden)el.hidden=true;return;}
    screenSpot(m.pos,_spot);el.hidden=false;
    el.style.transform='translate('+_spot.x.toFixed(1)+'px,'+_spot.y.toFixed(1)+'px) rotate(45deg)';
  });
}

/* ---------- Humo ---------- */
const SMOKE_N=120,smG=new Float32Array(SMOKE_N),smPos=new Float32Array(SMOKE_N*3),smA=new Float32Array(SMOKE_N),smS=new Float32Array(SMOKE_N),smVel=new Float32Array(SMOKE_N*3),smLife=new Float32Array(SMOKE_N),smMax=new Float32Array(SMOKE_N),smBase=new Float32Array(SMOKE_N);
let smNext=0;
const smGeo=new T.BufferGeometry();
smGeo.setAttribute('position',new T.BufferAttribute(smPos,3).setUsage(T.DynamicDrawUsage));
smGeo.setAttribute('aA',new T.BufferAttribute(smA,1).setUsage(T.DynamicDrawUsage));
smGeo.setAttribute('aS',new T.BufferAttribute(smS,1).setUsage(T.DynamicDrawUsage));
smGeo.setAttribute('aG',new T.BufferAttribute(smG,1).setUsage(T.DynamicDrawUsage));
const smU={uMap:{value:softTex},uScale:{value:400}};
const smoke=new T.Points(smGeo,new T.ShaderMaterial({uniforms:smU,transparent:true,depthWrite:false,fog:false,
  vertexShader:`attribute float aA;attribute float aS;attribute float aG;uniform float uScale;varying float vA;varying float vG;
    void main(){vA=aA;vG=aG;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=aS*uScale/max(-mv.z,1.);gl_Position=projectionMatrix*mv;}`,
  fragmentShader:`uniform sampler2D uMap;varying float vA;varying float vG;
    void main(){gl_FragColor=vec4(vec3(vG),texture2D(uMap,gl_PointCoord).a*vA);}`}));
smoke.frustumCulled=false;scene.add(smoke);
// grey: tono del humo. drift: si arrastra parte de la velocidad de la nave.
function emitSmoke(at,size,life,grey,drift){
  // el humo nuevo (bocanadas con forma irregular) está en src/efectos.js
  const dv=drift===false?0:.25;
  FX.puff(at,ship.vel.x*dv+(Math.random()-.5)*5,ship.vel.y*dv+(Math.random()-.5)*5,ship.vel.z*dv+(Math.random()-.5)*5,size,life*(.7+Math.random()*.5),grey===undefined?.13:grey,.85);
}
function emitSmokeOld(at,size,life,grey,drift){
  const k=smNext;smNext=(smNext+1)%SMOKE_N;
  const j=k*3,dv=drift===false?0:.25;
  smPos[j]=at.x;smPos[j+1]=at.y;smPos[j+2]=at.z;
  smVel[j]=ship.vel.x*dv+(Math.random()-.5)*5;smVel[j+1]=ship.vel.y*dv+(Math.random()-.5)*5;smVel[j+2]=ship.vel.z*dv+(Math.random()-.5)*5;
  smLife[k]=smMax[k]=life*(.7+Math.random()*.5);smBase[k]=size;smG[k]=grey===undefined?.13:grey;
}
function stepSmoke(dt){
  for(let k=0;k<SMOKE_N;k++){
    if(smLife[k]<=0){smA[k]=0;continue;}
    const j=k*3;
    smLife[k]-=dt;
    smPos[j]+=smVel[j]*dt;smPos[j+1]+=smVel[j+1]*dt;smPos[j+2]+=smVel[j+2]*dt;
    const u=Math.max(smLife[k],0)/smMax[k];
    smA[k]=u*.8;smS[k]=smBase[k]*(1+(1-u)*2.4);
  }
  const at=smGeo.attributes;at.position.needsUpdate=true;at.aA.needsUpdate=true;at.aS.needsUpdate=true;at.aG.needsUpdate=true;
  smU.uScale.value=canvas.height*.85;
}

/* ---------- Repuestos ---------- */
const DROP_KIND={
  escudo:{color:0x86f2e4,text:'+40 Escudo',use(){shield=Math.min(SHIELD_MAX,shield+40);}},
  vida:{color:0xa5e36f,text:'+25 Vida',use(){hull=Math.min(TUNE.hull,hull+25);}},
  frio:{color:0xffc04d,text:'Motor enfriado',use(){heat=0;overheat=0;}},
  misil:{color:0xf6ead6,text:'+2 Misiles',use(){missiles=Math.min(TUNE.missiles,missiles+2);if(missiles>=TUNE.missiles)missileT=0;}}
};
const dropGeo=new T.OctahedronGeometry(1.7,0);
const drops=Array.from({length:8},()=>{
  const mesh=new T.Mesh(dropGeo,new T.MeshBasicMaterial({color:0xffffff,fog:false}));
  const g=glow(0xffffff,9);mesh.add(g);
  mesh.visible=false;scene.add(mesh);
  return {mesh,glow:g,on:false,kind:'escudo',life:0,pos:new V3()};
});
function maybeDrop(at,chance){
  if(Math.random()>chance)return;
  const d=drops.find(x=>!x.on);if(!d)return;
  const kind=hull<50&&Math.random()<.6?'vida':shield<40&&Math.random()<.6?'escudo':missiles<2&&Math.random()<.6?'misil':['escudo','vida','frio','misil'][Math.random()*4|0];
  spawnDrop(d,at,kind);
}
function spawnDrop(d,at,kind){
  d.on=true;d.kind=kind;d.life=25;d.pos.copy(at);
  d.mesh.material.color.setHex(DROP_KIND[kind].color);d.glow.material.color.setHex(DROP_KIND[kind].color);
  d.mesh.position.copy(at);d.mesh.visible=true;
}
function stepDrops(dt){
  for(const d of drops){
    if(!d.on)continue;
    d.life-=dt;
    if(d.life<=0){d.on=false;d.mesh.visible=false;continue;}
    d.mesh.visible=d.life>5||Math.floor(d.life*6)%2===0;
    d.mesh.rotation.y+=dt*2.2;d.mesh.rotation.x+=dt*1.1;
    if(dead>0)continue;
    _eA.copy(ship.pos).sub(d.pos);
    const dist=_eA.length();
    if(dist<80)d.pos.addScaledVector(_eA,(90-dist)*1.2*dt/(dist||1)*3); // se acerca a la nave cuando pasás cerca
    d.mesh.position.copy(d.pos);
    if(dist<9){
      DROP_KIND[d.kind].use();toast(DROP_KIND[d.kind].text,1.4);sfxPickup();
      d.on=false;d.mesh.visible=false;
    }
  }
}

/* ---------- Puntaje ---------- */
function addScore(base,withCombo){
  let pts=base;
  if(withCombo){
    combo=ship.t-lastKill<COMBO_TIME?Math.min(5,combo+1):1;
    lastKill=ship.t;
    pts=base*combo;
    toast('+'+pts+(combo>1?' · ×'+combo:''),1.1);
  }
  score+=pts;
  if(score>record&&run.mode!=='carrera'){
    record=score;records[recKey()]=record;saveRecords();
  }
}

/* ---------- Modos de juego ---------- */
const MODES={
  conquista:{name:'Conquista',diff:true,desc:'Liberá las seis zonas enemigas. Para despejar una zona tenés que destruir sus torretas y todos sus escuadrones. Una nave nodriza recorre el planeta: si la derribás, cada zona pierde refuerzos y una torreta.'},
  supervivencia:{name:'Supervivencia',diff:true,desc:'Oleadas cada vez más grandes vienen a buscarte. Cada cinco oleadas llega una nodriza. Tenés una sola vida.'},
  libre:{name:'Vuelo libre',diff:false,desc:'Recorré el planeta sin objetivo. De vez en cuando aparecen escuadrones al azar. Vidas infinitas.'},
  carrera:{name:'Carrera',diff:false,desc:'Doce anillos contra reloj, siempre el mismo recorrido. Si te estrellás, volvés al último anillo con 5 segundos de castigo.'},
  batalla:{name:'Batalla campal',diff:false,desc:'Tres bandos peleando entre sí en un sector de 3,2 km: la Guardia de Nácar (los tuyos), el Directorio y los Desligados. Sesenta naves con inteligencia propia, que vuelven a entrar al rato de caer. Está para ver cómo se ve una batalla grande y cuánto cuesta; vidas infinitas.'},
  historia:{name:'Historia',diff:true,desc:''} // la descripción sale de la misión (ver Historia)
};
const run={mode:null,diff:'medio',ventaja:1,reparaciones:Infinity,lives:Infinity,assist:true,t:0,wave:0,waveT:0,queue:[],randT:0,ring:0,raceT:0,over:null,endT:0,stepT:0,prev:new V3(),live:false,crashes:0,count:0};
// Cada evento de uso lleva el modo y la dificultad de la partida en curso, y con qué se está jugando
stats.context(()=>Object.assign({entrada:inputDev},run.live?{modo:run.mode,dificultad:MODES[run.mode].diff?run.diff:undefined}:{}));
function endRunStats(res){
  if(!run.live)return;
  const p={resultado:res,duracion_s:Math.round(run.t),puntos:score,derribos:ship.kills,caidas:run.crashes,fps_prom:perf.runT>3?Math.round(perf.runF/perf.runT):undefined};
  if(run.mode==='conquista'){p.zonas_libres=zones.filter(z=>z.state==='libre').length;p.vidas=run.lives===Infinity?'inf':run.lives;}
  if(run.mode==='supervivencia')p.oleada=run.wave;
  if(run.mode==='carrera'){p.anillos=run.ring;p.tiempo_carrera=Math.round(run.raceT*10)/10;}
  if(run.mode==='historia'&&mis.def){p.mision=mis.def.id;p.parte=mis.P?mis.P.id:undefined;}
  stats.track('partida_fin',p);
  run.live=false;
}
// Zonas "de mentira" para los enemigos que no son de una zona fija: los que aparecen al azar, las oleadas y la nodriza
function pseudoZone(name,patrol,link){return {kind:{name,patrol,form:1,link},r:1e9,dir:new V3(0,1,0),e1:new V3(1,0,0),e2:new V3(0,0,1),seen:false,state:'pseudo'};}
const roamZone=pseudoZone('Al azar',300,700),waveZone=pseudoZone('Oleada',300,4000),carrierZone=pseudoZone('Nodriza',300,1500);
const records=(()=>{try{return JSON.parse(localStorage.getItem('delta-uno-records'))||{};}catch(e){return {};}})();
if(!records.libre)records.libre=record; // el récord de antes queda para Vuelo libre
function recKey(m){m=m||run.mode;return MODES[m]&&MODES[m].diff?m+'-'+(m===run.mode?run.diff:settings.diff):m;}
function saveRecords(){try{localStorage.setItem('delta-uno-records',JSON.stringify(records));}catch(e){}}
const fmtTime=s=>{const m=Math.floor(s/60),r=s-m*60;return m+':'+(r<10?'0':'')+r.toFixed(1);};
const fmtNum=n=>String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
let carrier=null,keysHintT=0;
const _cw=new V3();

function clearWorld(){
  enemies.slice().forEach(removeEnemy);
  groups.length=0;carrier=null;
  eBolts.forEach(b=>{b.on=false;});bolts.forEach(b=>{b.on=false;});
  rockets.forEach(m=>{m.on=false;m.mesh.visible=false;});
  drops.forEach(d=>{d.on=false;d.mesh.visible=false;});
  eMsl.forEach(m=>{m.on=false;m.mesh.visible=false;});threat.lock=0;threat.incoming=0;
  camTarget=null;target=null;lockCancel();
  [roamZone,waveZone,carrierZone].forEach(z=>{z.seen=false;});
}
function setupZones(on){
  for(const z of zones){
    z.state=on?'hostil':'off';z.wall.visible=on;
    z.reserve=z.kind.groups;z.spawned=0;z.spawnT=0;z.seen=false;z.arc=1e9;
    z.sites.forEach(s=>{s.alive=true;s.on=false;});
  }
  curZone=null;
}
const BALIZAS_BATALLA=10; // en la Batalla campal, sólo las 10 enemigas más cercanas llevan baliza (ver flota.js)
function startRun(mode,diff,missionId){
  if(run.live)endRunStats('reinicio');
  noteSettings();
  navesIniciar();
  if(naves)naves.flota.maxBalizas=mode==='batalla'?BALIZAS_BATALLA:Infinity;
  histStop();
  aplicarFicha(FICHAS[equipo().clase]||FICHAS.caza);
  batallaParar();                 // si venías de una batalla, se desarma
  if(hitos)hitos.reconstruir();   // lo que se rompió en la partida anterior vuelve a estar en pie
  run.mode=mode;run.diff=MODES[mode].diff?(diff||'medio'):'medio';
  /* La hora del planeta. En la Historia la decide la misión y queda quieta: la luz es parte de cómo se cuenta
     (el corredor nocturno del Deshielo pide noche). En los modos libres corre, así que el día pasa mientras volás. */
  horaCorre=mode!=='historia';
  if(mode!=='historia')ponerHora(origenId?horaParaLuz(origenU):horaActual());
  const D=DIFF[run.diff];
  Object.assign(AIM,D.aim);
  run.ventaja=MODES[mode].diff?D.ventaja:1;
  run.reparaciones=MODES[mode].diff&&D.reparaciones?D.reparaciones:Infinity;run.repUsadas=0;
  if(MODES[mode].diff&&D.misiles)TUNE.missiles=Math.min(TUNE.missiles,D.misiles);
  run.assist=MODES[mode].diff?D.assist:true;
  run.lives=mode==='conquista'?D.lives:mode==='supervivencia'?1:Infinity;
  run.t=0;run.wave=0;run.waveT=2;run.queue=[];run.randT=10;run.ring=0;run.raceT=0;run.over=null;run.endT=0;run.stepT=0;
  clearWorld();
  setupZones(mode==='conquista');
  ringsGroup.visible=mode==='carrera';
  if(mode==='carrera')buildCourse();
  if(mode==='batalla'){const tb=batallaTamano();batallaIniciar().armar(tb.n,origenU,tb.meta);run.batMeta=tb.meta;run.batTam=tb.nombre;run.batGanador=null;batBajasTot=-1;}
  score=0;combo=0;ship.kills=0;
  record=mode==='carrera'?0:(records[recKey()]||0);run.best0=record;
  resetVitals();
  dead=0;inv=GRACE;crashMsg.hidden=true;shipGroup.visible=true;
  ship.speed=TUNE.cruise*TUNE.vmax;ship.fall=0;
  if(mode==='batalla'&&batalla){
    /* El jugador sale con los suyos y mirando al centro, que es donde se van a cruzar los tres frentes.
       Antes salía en el punto de siempre y los rivales le quedaban a un kilómetro: no había combate. */
    const _bs=batalla.salidaDe('guardia'),_bu=_bs.clone().normalize();
    _v.copy(origenU).multiplyScalar(PLANET_R).sub(_bs);
    _v.addScaledVector(_bu,-_v.dot(_bu)).normalize();
    shipAt(_bu,_v,160);
    /* shipAt sube la nave usando el despeje del terreno que tiene adelante, no la altura del punto que se le
       pide, y eso la dejaba 356 m por encima de su formación: desde ahí los aliados quedaban a 400 m y no se
       veían. Así que después de orientarla se la clava en el lugar exacto que le toca en la cuña. */
    ship.pos.copy(_bs);
    /* El lugar en la cuña se calcula con el suelo de ese punto, pero la salida puede caer en un valle con
       laderas más altas adelante: la nave quedaba por debajo y se estrellaba al terminar la gracia. Si el
       terreno de los próximos 900 m es más alto, se sube lo justo para pasarlo con 80 m de margen. */
    const _bmin=PLANET_R+clearance(_bu,fwd)+80;
    if(ship.pos.length()<_bmin)ship.pos.setLength(_bmin);
    ship.alt=ship.pos.length()-PLANET_R-heightAt(_bu.x,_bu.y,_bu.z,0);
    shipGroup.position.copy(ship.pos);
    refrescarMarcadorBat();
  }else shipAt(origenU,origenF,105);
  run.prev.copy(ship.pos);
  if(mode==='conquista')spawnCarrier();
  updateRings();
  if(mode==='historia')histStart(MISIONES.find(m=>m.id===missionId)||MISIONES[0]);
  menuEl.hidden=true;endEl.hidden=true;briefEl.hidden=true;sheet.hidden=true;hud.classList.remove('off');
  $('#keys').classList.remove('gone');clearTimeout(keysHintT);keysHintT=setTimeout(()=>$('#keys').classList.add('gone'),15000);
  mostrarConsejos();
  if(sfx.ctx&&sfx.ctx.state==='suspended')sfx.ctx.resume();
  last=performance.now();
  toast(mode==='historia'?mis.def.titulo+' · '+mis.P.objetivo.toLowerCase():{conquista:'Conquista · liberá las 6 zonas',supervivencia:'Supervivencia · preparate',libre:'Vuelo libre',carrera:'Carrera · pasá por los anillos'}[mode],2.5);
  run.live=true;run.crashes=0;run.count++;perfReset();
  stats.track('partida_inicio',{numero:run.count});
}
// Lo que pasa al caer, según el modo. Devuelve el texto de la tarjeta.
function onCrash(){
  if(run.mode==='carrera'){run.raceT+=5;return 'Volvés al último anillo · +5 s';}
  if(run.mode==='historia'){mis.falls++;return 'Repetís esta prueba';}
  if(run.mode==='supervivencia'){run.over='derrota';return 'Caíste en la oleada '+run.wave;}
  if(run.mode==='conquista'){
    if(run.lives!==Infinity)run.lives--;
    if(run.lives<=0){run.over='derrota';return 'Sin vidas · Puntos '+fmtNum(score);}
    return (run.lives===Infinity?'Vidas infinitas':'Te quedan '+run.lives+(run.lives===1?' vida':' vidas'))+' · Puntos '+fmtNum(score);
  }
  return (score>0&&score>=record?'¡Nuevo récord! ':'')+'Puntos '+score+' · Récord '+record;
}
// un punto a "dist" metros por la superficie, hacia adelante con un desvío al azar de hasta ±spread radianes
const _pfU=new V3(),_pfF=new V3();
function dirFromShip(dist,spread,out){
  _pfU.copy(ship.pos).normalize();
  _pfF.copy(fwd).addScaledVector(_pfU,-fwd.dot(_pfU));
  if(_pfF.lengthSq()<1e-6)_pfF.copy(right).cross(_pfU);
  _pfF.normalize().applyAxisAngle(_pfU,(Math.random()*2-1)*spread);
  const a=dist/PLANET_R;
  return out.copy(_pfU).multiplyScalar(Math.cos(a)).addScaledVector(_pfF,Math.sin(a)).normalize();
}
const groundPoint=(u,alt,out)=>out.copy(u).multiplyScalar(PLANET_R+heightAt(u.x,u.y,u.z,64)+alt);
// Los grupos sueltos que quedaron muy lejos y no te vieron, se guardan
function cleanupPseudo(z){
  for(const g of groups.slice()){
    if(g.zone!==z||g.alert||!g.leader||g.leader.def.carrier)continue;
    if(g.leader.pos.distanceTo(ship.pos)>3600)g.members.slice().forEach(removeEnemy);
  }
}

/* Nave nodriza: recorre las zonas, te ve con radar y larga drones */
function spawnCarrier(u){
  if(freeSlots()<1)return;
  if(!u){ // lejos del punto de partida, entre las zonas
    const far=zones.slice().sort((a,b)=>arcTo(b.dir,origenU)-arcTo(a.dir,origenU))[0];
    u=new V3().copy(far?far.dir:origenU).addScaledVector(far?far.e1:origenF,.25).normalize();
  }
  const home=groundPoint(u,450,new V3());
  carrierZone.dir.copy(u);
  const g=makeGroup(carrierZone,['nodriza'],home,u,1,false);
  carrier=g.leader;carrier.launchT=4;g.wpI=Math.floor(Math.random()*6);
  carrierNextWp(g);
  return carrier;
}
function carrierNextWp(g){
  const list=zones.filter(z=>z.state==='hostil');
  if(list.length){g.wpI=(g.wpI||0)+1;groundPoint(list[g.wpI%list.length].dir,450,g.wp);}
  else groundPoint(dirFromShip(1200,Math.PI,_cw),450,g.wp); // sin zonas (oleadas): te ronda
}
function stepCarrier(){
  if(!carrier||!carrier.on)return;
  const g=carrier.group;
  if(run.mode==='supervivencia')alertGroup(g);
  if(!g.alert||dead>0)return;
  carrier.launchT-=.25;
  const swarms=groups.filter(o=>o.zone===carrierZone&&o!==g).length;
  if(carrier.launchT<=0&&swarms<2&&freeSlots()>=2){
    carrier.launchT=13;
    const u=carrier.pos.clone().normalize();
    makeGroup(carrierZone,['dron','dron','dron','dron','dron'],carrier.pos.clone().addScaledVector(u,-22),u,1,true); // larga los que entren
    toast('La nodriza larga drones',1.6);
  }
}
function carrierDown(scored){
  carrier=null;
  if(!scored)return;
  if(run.mode==='conquista'){
    for(const z of zones){
      if(z.state!=='hostil')continue;
      z.reserve=Math.max(0,z.reserve-1);
      const s=z.sites.find(s=>s.alive&&!s.on)||z.sites.find(s=>s.alive);
      if(s){const t=s.on&&enemies.find(e=>e.group.site===s);if(t)killEnemy(t,false);s.alive=false;}
    }
    if(run.lives!==Infinity)run.lives++;
    toast('Nodriza derribada · cada zona pierde refuerzos y una torreta'+(run.lives!==Infinity?' · +1 vida':''),3.5);
  }else toast('Nodriza derribada',2.5);
}
function onZoneCleared(){
  if(run.mode==='conquista'&&zones.every(z=>z.state!=='hostil')&&!run.over){run.over='victoria';run.endT=2.5;}
}

/* Vuelo libre: escuadrones al azar */
function stepRoam(){
  cleanupPseudo(roamZone);cleanupPseudo(carrierZone);
  run.randT-=.25;
  if(run.randT>0)return;
  run.randT=20+Math.random()*20;
  if(groups.filter(g=>g.zone===roamZone).length>=3||freeSlots()<4||dead>0)return;
  const tpl=['par','cazas','intercept','enjambre','escolta','enjambre4'][Math.floor(Math.random()*6)];
  const u=dirFromShip(1300+Math.random()*500,1.4,new V3());
  makeGroup(roamZone,GROUP_T[tpl],groundPoint(u,180+Math.random()*120,new V3()),u,1,false);
  toast('Contacto en el radar',1.6);
}

/* Supervivencia: oleadas */
function startWave(n){
  run.wave=n;
  const pool=n<2?['par']:n<3?['cazas','par']:n<4?['cazas','enjambre4','intercept']:['escolta','enjambre','intercept','cazas','enjambre4'];
  const extra={facil:0,medio:.3,dificil:.6,extremo:.6}[run.diff];
  const count=Math.min(5,1+Math.floor(n*.55+extra));
  run.queue=[];
  for(let i=0;i<count;i++)run.queue.push(pool[(n+i)%pool.length]);
  if(n%5===0)run.queue.push('nodriza');
  if(n>1)addScore(150*(n-1),false);
  toast('Oleada '+n,2.5);sfxPickup();
}
function stepWaves(){
  cleanupPseudo(carrierZone);
  for(const g of groups)if(g.zone===waveZone)alertGroup(g); // las oleadas te buscan siempre
  if(run.queue.length){
    const tpl=run.queue[0];
    if(tpl==='nodriza'){if(!carrier&&freeSlots()>=1){spawnCarrier(dirFromShip(1500,Math.PI,new V3()));run.queue.shift();}}
    else if(freeSlots()>=Math.min(4,GROUP_T[tpl].length)){
      const u=dirFromShip(1000+Math.random()*350,Math.PI,new V3());
      makeGroup(waveZone,GROUP_T[tpl],groundPoint(u,200,new V3()),u,1,true);
      run.queue.shift();
    }
    return;
  }
  if(groups.some(g=>g.zone===waveZone||g.zone===carrierZone))return;
  run.waveT-=.25;
  if(run.waveT<=0&&dead<=0){startWave(run.wave+1);run.waveT=4;}
}

/* Carrera: anillos */
/* RING_R: radio de los anillos (carrera y misiones). Es lo único que hay que tocar para agrandarlos o achicarlos:
   el dibujo y el cruce salen de acá. Era 17 m; a 130 m/s el agujero de 34 m se cruza en un cuarto de segundo y
   Santiago (21/12) dijo que cuesta embocarle. Con 30 m el agujero mide 60 m, con casi el triple de superficie. */
const RING_N=12,RING_R=30;
const ringsGroup=new T.Group();ringsGroup.visible=false;scene.add(ringsGroup);
const ringGeo=new T.TorusGeometry(RING_R,RING_R*.075,8,64); // el grosor crece con el anillo
const ringMatNext=new T.MeshBasicMaterial({color:0xffcf6e}),ringMatRest=new T.MeshBasicMaterial({color:0x86f2e4,transparent:true,opacity:.4,depthWrite:false});
const course=[];
function buildCourse(){
  if(course.length)return; // siempre el mismo recorrido, para que el récord valga
  let s=4242;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
  const u=origenU.clone(),f=origenF.clone().addScaledVector(origenU,-origenF.dot(origenU)).normalize();
  let dist=650;
  for(let i=0;i<RING_N;i++){
    const a=dist/PLANET_R,nu=u.clone().multiplyScalar(Math.cos(a)).addScaledVector(f,Math.sin(a)).normalize();
    f.multiplyScalar(Math.cos(a)).addScaledVector(u,-Math.sin(a)).normalize();u.copy(nu);
    const alt=i%3===2?240+rnd()*120:70+rnd()*80;
    course.push({u:u.clone(),pos:u.clone().multiplyScalar(PLANET_R+Math.max(heightAt(u.x,u.y,u.z,0),0)+alt),n:new V3()});
    f.applyAxisAngle(u,(rnd()-.5)*1.0);
    dist=430+rnd()*170;
  }
  course.forEach((c,i)=>{
    const prev=i?course[i-1].pos:origenU.clone().multiplyScalar(PLANET_R+heightAt(origenU.x,origenU.y,origenU.z,0)+105);
    const next=course[i+1]?course[i+1].pos:c.pos.clone().multiplyScalar(2).sub(prev);
    c.n.copy(next).sub(prev).normalize();
    const m=new T.Mesh(ringGeo,ringMatRest);m.position.copy(c.pos);m.quaternion.setFromUnitVectors(Z_AXIS,c.n);
    ringsGroup.add(m);c.mesh=m;
  });
}
function updateRings(){
  course.forEach((c,i)=>{c.mesh.visible=i>=run.ring;c.mesh.material=i===run.ring?ringMatNext:ringMatRest;});
}
const _rA=new V3(),_rB=new V3();
function stepRace(dt){
  if(run.over)return;
  if(dead<=0)run.raceT+=dt;
  const c=course[run.ring];
  if(c&&dead<=0){
    const s1=_rA.copy(run.prev).sub(c.pos).dot(c.n),s2=_rB.copy(ship.pos).sub(c.pos).dot(c.n);
    if((s1<0&&s2>=0)||(s1>0&&s2<=0)){
      const t=s1/(s1-s2);
      _rA.copy(run.prev).lerp(ship.pos,t);
      if(_rA.distanceTo(c.pos)<RING_R+.6){
        run.ring++;updateRings();
        blip(880,1320,.12,.05,'triangle');
        if(run.ring>=RING_N){run.over='carrera';run.endT=1.4;toast('¡Llegada! · '+fmtTime(run.raceT),3);}
        else toast('Anillo '+run.ring+'/'+RING_N+' · '+fmtTime(run.raceT),1.4);
      }
    }
  }
  c&&c.mesh&&c.mesh.scale.setScalar(1+.06*Math.sin(ship.t*6));
  run.prev.copy(ship.pos);
}
function raceRespawnSpot(u,f){
  const from=run.ring?course[run.ring-1].u:origenU,to=course[Math.min(run.ring,RING_N-1)].u;
  u.copy(from);
  f.copy(to).sub(from).addScaledVector(from,-to.clone().sub(from).dot(from));
  if(f.lengthSq()<1e-8)f.copy(origenF);
  f.normalize();
}

/* Paso del modo: cada cuarto de segundo, salvo la carrera que mide cada cuadro */
function stepRun(dt){
  if(!run.mode)return;
  run.t+=dt;
  if(run.endT>0){run.endT-=dt;if(run.endT<=0)showEnd(run.over);}
  if(run.mode==='carrera'){stepRace(dt);return;}
  if(run.mode==='historia')histStep(dt);
  run.stepT-=dt;if(run.stepT>0)return;run.stepT=.25;
  if(mis.sector){ // los blancos de la misión te ven y se avisan como los de una zona
    const mine=groups.filter(g=>g.zone===mis.sector);
    if(mine.length)detectGroups(mis.sector,mine,arcTo(_cw.copy(ship.pos).normalize(),mis.sector.dir));
  }
  for(const z of [roamZone,waveZone,carrierZone]){
    const mine=groups.filter(g=>g.zone===z);
    if(mine.length)detectGroups(z,mine,0);
  }
  stepCarrier();
  if(run.mode==='libre')stepRoam();
  else if(run.mode==='supervivencia')stepWaves();
}
function modeLine(){
  if(run.mode==='historia')return histLine();
  if(run.mode==='carrera')return 'Anillo '+Math.min(run.ring+1,RING_N)+'/'+RING_N+' · '+fmtTime(run.raceT)+(records.carrera?' · Récord '+fmtTime(records.carrera):'');
  if(run.mode==='supervivencia'){
    const n=enemies.length+run.queue.length;
    return 'Oleada '+run.wave+' · '+(n?n+' enemigos':'próxima oleada')+' · '+DIFF[run.diff].name;
  }
  if(run.mode==='conquista'){
    const freed=zones.filter(z=>z.state==='libre').length;
    let s=(curZone?'Zona '+curZone.kind.name.toLowerCase()+(curZone.seen?' · te vieron':'')+' · '+curZone.sites.filter(t=>t.alive).length+' defensas · ':'')+
      'Vidas '+(run.lives===Infinity?'∞':run.lives)+' · Libres '+freed+'/'+zones.length;
    if(carrier&&carrier.on)s+=' · Nodriza '+(carrier.pos.distanceTo(ship.pos)/1000).toFixed(1).replace('.',',')+' km';
    return s;
  }
  if(run.mode==='batalla')return BIOMES[ship.biome]+' · Batalla campal'; // antes caía en "Vuelo libre"
  return BIOMES[ship.biome]+' · Vuelo libre';
}

/* ---------- Historia: misiones, radio y aliados ----------
   Las misiones son datos (src/historia/, formato en docs/historia/formato.md). Cada una se juega en un sector
   con borde visible: si salís, tenés unos segundos para volver o se pierde la parte. Al caer o perder la parte,
   se repite desde su comienzo, con la nave reparada. */
const SECTOR_OUT=8,SECTOR_NEAR=.92,PART_GAP=4.5,END_GAP=5.5,RADIO_GAP=4,RADIO_STALE=6;
const HIST_KEY='delta-uno-historia';
const progress=(()=>{try{return JSON.parse(localStorage.getItem(HIST_KEY))||{};}catch(e){return {};}})();
function saveProgress(){try{localStorage.setItem(HIST_KEY,JSON.stringify(progress));}catch(e){}}
const mis={def:null,sector:null,wall:null,part:-1,P:null,partT:0,t:0,events:[],emitted:new Set(),won:false,state:'off',gapT:0,
  ring:0,kills:0,spawned:0,pose:{u:new V3(),f:new V3()},outT:0,out:false,warn:'',falls:0,dmg:0,partFalls:0,partT0:0,sites:[],th0:0,result:null};
const sectorCache={};
const _hA=new V3(),_hB=new V3(),_hC=new V3(),_hD=new V3();
function basisOf(dir,e1,e2){
  e1.set(Math.abs(dir.y)<.9?0:1,Math.abs(dir.y)<.9?1:0,0).addScaledVector(dir,-(Math.abs(dir.y)<.9?dir.y:dir.x)).normalize();
  e2.crossVectors(e1,dir).normalize();
}
// Busca en el planeta un lugar que sirva para la misión. 'costa': de día, tierra pareja en el centro y mar alrededor.
function findSector(spec){
  const key=spec.busca+':'+spec.radio;
  if(sectorCache[key])return sectorCache[key];
  let s=9157;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
  const c=new V3(),e1=new V3(),e2=new V3(),q=new V3();
  let best=-1e9;const out=origenU.clone();
  for(let k=0;k<500;k++){
    const y=rnd()*1.6-.8,t=rnd()*Math.PI*2,r=Math.sqrt(1-y*y);
    c.set(Math.cos(t)*r,y,Math.sin(t)*r);
    if(c.dot(SUN_BASE)<.4)continue;
    basisOf(c,e1,e2);
    // centro: tierra firme y verde; el círculo de los anillos y el borde: algo de mar, nada de montaña
    let land=0,green=0,sea=0,bad=0,high=0;
    for(const [frac,cnt] of [[0,1],[.22,6],[.45,10],[.8,10]]){
      for(let i=0;i<cnt;i++){
        const ang=i/cnt*Math.PI*2+frac*3,a=frac*spec.radio/PLANET_R,sa=Math.sin(a);
        q.copy(c).multiplyScalar(Math.cos(a)).addScaledVector(e1,sa*Math.cos(ang)).addScaledVector(e2,sa*Math.sin(ang)).normalize();
        const h=terrain(q.x,q.y,q.z,64,true),water=S.water>.5,b=S.biome;
        if(b>=6||S.lava>.2)bad++;
        high=Math.max(high,h);
        if(!water&&b>=1&&b<=3)green++;
        if(frac<.3){if(!water&&b<6)land++;}
        else if(water)sea++;
      }
    }
    if(land<6)continue;
    const score=green*2-bad*3-Math.abs(sea-7)*1.5-Math.max(0,high-220)*.05+c.dot(SUN_BASE)*4;
    if(score>best){best=score;out.copy(c);}
  }
  sectorCache[key]=out;
  return out;
}
function makeSector(def){
  const dir=findSector(def.sector),e1=new V3(),e2=new V3();
  basisOf(dir,e1,e2);
  return {dir:dir.clone(),e1,e2,r:def.sector.radio,kind:{name:def.sector.nombre,patrol:320,form:1,link:1400},seen:false,state:'mision',arc:0};
}
// Lugares para las torretas de práctica: cerca del centro, en tierra pareja
function sectorSites(z,n){
  const out=[],cand=new V3();
  let s=4517;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
  for(let k=0;k<n;k++){
    let best=-1e9,bd=null;
    for(let t=0;t<90;t++){
      const strict=t<60;
      zoneDir(z,.06+rnd()*.22,rnd()*Math.PI*2,cand);
      terrain(cand.x,cand.y,cand.z,0,true);
      if(strict&&(S.water>.3||S.lava>.3||S.biome>=7))continue;
      if(out.some(o=>arcTo(o.dir,cand)<150))continue;
      const h=Math.max(heightAt(cand.x,cand.y,cand.z,0),0),sl=siteSlope(cand,h);
      if(strict&&sl>.45)continue;
      const score=-sl*220+rnd()*20;
      if(score>best){best=score;bd=cand.clone();}
    }
    if(bd)out.push({dir:bd,alive:true,on:false,kind:'torreta'});
  }
  return out;
}

/* Anillos de la misión: sobre un círculo alrededor del centro del sector */
const misRings=new T.Group();scene.add(misRings);
const MIS_RING_RHO=.45,MIS_RING_STEP=430,MIS_RING_ALT=[85,120,175,100,145,205,110,160];
const misCourse=[];
function misRingAt(i,out){
  const z=mis.sector,dth=MIS_RING_STEP/(MIS_RING_RHO*z.r);
  return zoneDir(z,MIS_RING_RHO,mis.th0+i*dth,out);
}
function buildMisRings(n){
  clearMisRings();
  const prev=new V3();
  misRingAt(-1.2,_hA);prev.copy(_hA).multiplyScalar(PLANET_R+Math.max(heightAt(_hA.x,_hA.y,_hA.z,0),0)+100);
  for(let i=0;i<n;i++){
    misRingAt(i+1,_hA);
    const u=_hA.clone(),h=Math.max(heightAt(u.x,u.y,u.z,0),0);
    misCourse.push({u,pos:u.clone().multiplyScalar(PLANET_R+h+MIS_RING_ALT[i%MIS_RING_ALT.length]),n:new V3()});
  }
  misCourse.forEach((c,i)=>{
    const a=i?misCourse[i-1].pos:prev,b=misCourse[i+1]?misCourse[i+1].pos:c.pos.clone().multiplyScalar(2).sub(a);
    c.n.copy(b).sub(a).normalize();
    const m=new T.Mesh(ringGeo,ringMatRest);m.position.copy(c.pos);m.quaternion.setFromUnitVectors(Z_AXIS,c.n);
    misRings.add(m);c.mesh=m;
  });
  updateMisRings();
}
function clearMisRings(){misRings.clear();misCourse.length=0;}
function updateMisRings(){misCourse.forEach((c,i)=>{c.mesh.visible=i>=mis.ring;c.mesh.material=i===mis.ring?ringMatNext:ringMatRest;});}
// ¿El tramo a→b cruzó el anillo c por adentro?
function crossedRing(c,a,b){
  const s1=_rA.copy(a).sub(c.pos).dot(c.n),s2=_rB.copy(b).sub(c.pos).dot(c.n);
  if(!((s1<0&&s2>=0)||(s1>0&&s2<=0)))return false;
  _rA.copy(a).lerp(b,s1/(s1-s2));
  return _rA.distanceTo(c.pos)<RING_R+.6;
}

/* Arranque, partes y final */
/* La hora de una misión. La ficha puede pedirla por nombre ('amanecer', 'mediodia', 'tarde', 'noche') o
   dar el número crudo del día (0 a 1). Por nombre se resuelve sobre el centro del sector, así que "amanecer"
   es el amanecer de ahí y no de otro lado del planeta. Sin nada, luz de día. */
const LUZ={amanecer:4,mañana:24,manana:24,mediodia:52,tarde:16,atardecer:3,noche:-16,cerrada:-32};
function horaDeMision(def,u){
  if(typeof def.hora==='number')return def.hora;
  const g=LUZ[String(def.hora||'').toLowerCase()];
  return horaParaLuz(u,g===undefined?32:g);
}
function histStart(def){
  mis.def=def;mis.sector=makeSector(def);
  horaCorre=false;ponerHora(horaDeMision(def,mis.sector.dir));  // la luz la decide la misión y queda quieta
  mis.wall=zoneWall(mis.sector,[.25,.62,.95]);
  mis.sites=sectorSites(mis.sector,Math.max(0,...def.partes.map(p=>p.torretas||0)));
  mis.th0=0;mis.t=0;mis.falls=0;mis.dmg=0;mis.result=null;mis.state='jugando';mis.part=-1;
  radio.q.length=0;radio.heard.clear();radio.cur=null;radio.gapT=0;elRadio.hidden=true;sfx.radioClose(true);
  histPart(0,false);
  // posición de partida: sobre el círculo de los anillos, mirando al primero
  misRingAt(-1.2,_hA);misRingAt(0,_hB);
  _hC.copy(_hB).sub(_hA);_hC.addScaledVector(_hA,-_hC.dot(_hA)).normalize();
  ship.speed=TUNE.cruise*TUNE.vmax;ship.fall=0;
  shipAt(_hA,_hC,90);
  run.prev.copy(ship.pos);
  mis.pose.u.copy(_hA);mis.pose.f.copy(_hC);
  makeAllies(def.aliados);
  stats.track('mision_inicio',{mision:def.id});
}
function histStop(){
  missileRegen=true;
  if(mis.wall){scene.remove(mis.wall);mis.wall.geometry.dispose();mis.wall.material.dispose();mis.wall=null;}
  clearMisRings();removeAllies();
  mis.def=null;mis.sector=null;mis.state='off';mis.part=-1;mis.P=null;mis.warn='';mis.out=false;
  radio.q.length=0;radio.cur=null;elRadio.hidden=true;sfx.radioClose(true);
}
// Arma la parte i. restart: se repite después de caer o de salir del sector.
function histPart(i,restart){
  const def=mis.def,P=def.partes[i];
  // lo que quedaba de la parte anterior (o de este intento) se saca
  enemies.slice().forEach(e=>{if(e.misPart!==undefined)removeEnemy(e);});
  eBolts.forEach(b=>{b.on=false;});
  mis.part=i;mis.P=P;mis.partT=0;mis.won=false;mis.kills=0;mis.spawned=0;mis.ring=0;mis.outT=0;mis.out=false;mis.warn='';
  mis.emitted.clear();
  mis.events=P.eventos.map(ev=>({ev,done:false}));
  if(!restart){mis.partFalls=0;mis.partT0=mis.t;}
  clearMisRings();
  if(P.tipo==='anillos')buildMisRings(P.anillos);
  else if(P.tipo==='torretas'){
    mis.sites.slice(0,P.torretas).forEach(site=>{
      site.alive=true;site.on=false;
      const g=spawnTurret(mis.sector,site);
      if(g){g.members.forEach(e=>practice(e,P));mis.spawned++;}
    });
  }else if(P.tipo==='naves'){
    // salen del otro lado del centro del sector y vienen a buscarte
    _hA.copy(ship.pos).normalize();
    const away=arcTo(_hA,mis.sector.dir)>60?_hC.copy(mis.sector.dir).multiplyScalar(2).sub(_hA).normalize():zoneDir(mis.sector,.4,1,_hC);
    const g=makeGroup(mis.sector,P.naves,groundPoint(away,230,new V3()),away,1,true);
    g.members.forEach(e=>practice(e,P));mis.spawned=g.members.length;
  }
  allies.forEach(a=>{a.mode=P.aliados||'formacion';});
  histApplyStart(P);
  if(!restart&&i>0){toast('Prueba '+(i+1)+' de '+def.partes.length+' · '+P.objetivo,3);}
  // la posición para repetir esta parte: segura y mirando hacia el centro del sector
  if(!restart&&i>0){
    _hA.copy(ship.pos).normalize();
    const z=mis.sector;
    _hB.copy(_hA).addScaledVector(z.dir,-_hA.dot(z.dir));
    if(_hB.lengthSq()<1e-8)_hB.copy(z.e1);
    _hB.normalize();
    const a=.62*z.r/PLANET_R;
    mis.pose.u.copy(z.dir).multiplyScalar(Math.cos(a)).addScaledVector(_hB,Math.sin(a)).normalize();
    mis.pose.f.copy(z.dir).addScaledVector(mis.pose.u,-z.dir.dot(mis.pose.u)).normalize();
  }
}
/* Estado de la nave al empezar la parte (al llegar o al repetirla), si la misión lo define según la historia:
   inicio: { misiles: 0 a 4, casco: 1 a 100, escudo: 0 a 100, recargaMisiles: false }.
   Sin "inicio": al llegar seguís con lo que tenías y al repetir arrancás con todo lleno. */
function histApplyStart(P){
  const s=P.inicio;
  missileRegen=!(s&&s.recargaMisiles===false);
  if(!s)return;
  if(s.misiles!==undefined){missiles=clamp(s.misiles,0,TUNE.missiles);missileT=0;}
  if(s.casco!==undefined)hull=clamp(s.casco,1,100);
  if(s.escudo!==undefined)shield=clamp(s.escudo,0,100);
}
function practice(e,P){
  e.misPart=mis.part;e.practice=true;e.dmgK=P.danio||1;
  e.mesh.material=practiceMat;
  const gl=e.mesh.children[0];if(gl)gl.material.color.set(0xffd23f);
}
// Al caer o salir del sector: se repite la parte. Devuelve en u y f dónde reaparece la nave.
function histRestart(u,f){
  if(!mis.def)return;
  mis.partFalls++;
  radio.q.length=0;radio.cur=null;elRadio.hidden=true;sfx.radioClose(true);
  u.copy(mis.pose.u);f.copy(mis.pose.f);
  histPart(mis.part,true);
  placeAllies(u,f);
  if(mis.def.reinicio)say(...mis.def.reinicio);
}
function histStep(dt){
  if(!mis.def||mis.state==='off')return;
  mis.t+=dt;
  if(mis.state==='fin')return;
  if(mis.state==='entre'){ // pausa entre partes: se escucha la radio y aparece la siguiente
    mis.gapT-=dt;
    if(mis.gapT<=0){mis.state='jugando';histPart(mis.part+1,false);}
    return;
  }
  if(dead>0)return;
  mis.partT+=dt;
  const P=mis.P;
  if(P.tipo==='anillos'){
    const c=misCourse[mis.ring];
    if(c&&crossedRing(c,run.prev,ship.pos)){
      mis.ring++;updateMisRings();blip(880,1320,.12,.05,'triangle');
      if(mis.ring<P.anillos)toast('Anillo '+mis.ring+'/'+P.anillos,1.2);
    }
    if(c&&c.mesh)c.mesh.scale.setScalar(1+.06*Math.sin(ship.t*6));
    if(mis.ring>=P.anillos)mis.won=true;
  }else if(mis.spawned>0&&!enemies.some(e=>e.misPart===mis.part))mis.won=true;
  run.prev.copy(ship.pos);
  // eventos de la parte
  for(const x of mis.events){
    if(x.done||!histWhen(x.ev.cuando))continue;
    x.done=true;
    if(x.ev.radio)say(...x.ev.radio);
    if(x.ev.hacer)histDo(x.ev.hacer);
  }
  // borde del sector
  const arc=arcTo(_hA.copy(ship.pos).normalize(),mis.sector.dir),r=mis.sector.r;
  mis.out=arc>r;
  if(mis.out){
    mis.outT+=dt;
    const left=Math.ceil(SECTOR_OUT-mis.outT);
    mis.warn='Volvé al sector · '+Math.max(0,left);
    if(mis.outT>=SECTOR_OUT){mis.warn='';mis.out=false;crash('sector');return;}
  }else{mis.outT=0;mis.warn=arc>r*SECTOR_NEAR?'Límite del sector':'';}
  if(mis.won){
    stats.track('mision_parte',{mision:mis.def.id,parte:P.id,segundos:Math.round(mis.t-mis.partT0),caidas:mis.partFalls});
    if(mis.part+1<mis.def.partes.length){mis.state='entre';mis.gapT=PART_GAP;toast('Prueba completa',2);}
    else histComplete();
  }
}
function histWhen(c){
  if(c.t!==undefined)return mis.partT>=c.t;
  if(c.anillo!==undefined)return mis.ring>=c.anillo;
  if(c.derribos!==undefined)return mis.kills>=c.derribos;
  if(c.cascoBajo!==undefined)return hull<c.cascoBajo;
  if(c.fin)return mis.won;
  if(c.evento)return mis.emitted.has(c.evento);
  return false;
}
function histDo(a){
  if(a[0]==='firma'){const al=allies.find(x=>x.id===a[1]);if(al)origenFirma(al);}
}
function histComplete(){
  const def=mis.def,secs=mis.t,falls=mis.falls;
  mis.state='fin';inv=1e9; // ya terminó: nada te puede voltear mientras sale el resumen
  const medals=def.medallas.filter(m=>m.id==='completa'||(m.id==='sin_caer'&&falls===0)||(m.id==='tiempo'&&secs<=m.seg)).map(m=>m.id);
  const prev=progress[def.id]||{};
  const newBest=!prev.best||secs<prev.best;
  progress[def.id]={done:true,medals:[...new Set([...(prev.medals||[]),...medals])],best:newBest?secs:prev.best};
  saveProgress();
  mis.result={secs,falls,dmg:mis.dmg,medals,newBest};
  enemies.slice().forEach(e=>{if(e.misPart!==undefined)removeEnemy(e);});
  stats.track('mision_fin',{mision:def.id,segundos:Math.round(secs),caidas:falls,medallas:medals.length});
  toast('Misión cumplida',3);
  run.over='mision';run.endT=END_GAP;
}
// Qué marca el hexágono: el próximo anillo, o el centro del sector si te estás yendo
function histObjective(){
  if(!mis.def||mis.state!=='jugando')return null;
  const z=mis.sector;
  if(mis.warn)return {pos:_hD.copy(z.dir).multiplyScalar(PLANET_R+380),label:'Sector'};
  if(mis.P.tipo==='anillos'){const c=misCourse[mis.ring];return c?{pos:c.pos,label:'Anillo '+(mis.ring+1)}:null;}
  if(!enemies.some(e=>e.misPart===mis.part&&e.pos.distanceTo(ship.pos)<1400))return {pos:_hD.copy(z.dir).multiplyScalar(PLANET_R+380),label:'Blancos'};
  return null;
}
function histLine(){
  if(!mis.def)return '';
  const P=mis.P,n=mis.def.partes.length;
  let goal=P.objetivo;
  if(P.tipo==='anillos')goal+=' '+Math.min(mis.ring,P.anillos)+'/'+P.anillos;
  else goal+=' '+mis.kills+'/'+(P.torretas||P.naves.length);
  return mis.def.titulo+' · Prueba '+(mis.part+1)+'/'+n+' · '+goal;
}
// Menú
function histRecText(){
  const done=MISIONES.filter(m=>progress[m.id]&&progress[m.id].done).length;
  const med=MISIONES.reduce((k,m)=>k+((progress[m.id]&&progress[m.id].medals)||[]).length,0);
  return done?'Medallas '+med+'/'+MISIONES.reduce((k,m)=>k+m.medallas.length,0):'Nuevo';
}
function histMenuTitle(){const m=MISIONES[0];return 'Campaña '+m.campana+' · Misión '+m.numero+': '+m.titulo;}
function histMenuDesc(){
  return 'Volá con el escuadrón Delta: anillos, torretas de práctica y blancos de simulación. Si caés, repetís la prueba. Próximamente: '+PROXIMAS.length+' misiones más de la campaña 1, empezando por "'+PROXIMAS[0].titulo+'".';
}
// Pantalla de instrucciones antes de despegar
/* Preparar la salida: misión → nave → equipo → diseño. Los datos salen de src/hangar/catalogo.js.
   En Historia se abre en "Misión"; en los otros modos, en "Nave" (sin la pestaña de misión). */
const prep={step:'mision',mission:null,mode:'historia'};
const equipo=()=>{const e=settings.equipo||(settings.equipo=Object.assign({},EQUIPO_INICIAL));for(const k in EQUIPO_INICIAL)if(!e[k])e[k]=EQUIPO_INICIAL[k];return e;};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;};
function pickBtn(item,on,sub){
  const b=el('button','pick');b.type='button';b.dataset.id=item.id;
  b.append(el('b',null,item.nombre),el('small',null,item.disponible?sub||'':item.desbloqueo||'Próximamente'));
  b.setAttribute('aria-pressed',on?'true':'false');if(!item.disponible)b.classList.add('locked');
  return b;
}
function prepStep(step){
  prep.step=step;
  document.querySelectorAll('#prepTabs button').forEach(b=>b.setAttribute('aria-selected',b.dataset.step===step?'true':'false'));
  document.querySelectorAll('#brief .prep').forEach(p=>{p.hidden=p.dataset.step!==step;});
  $('#briefBody').scrollTop=0;scrollHints();
}
function prepMission(def){
  prep.mission=def;briefEl.dataset.mission=def.id;
  $('#briefKicker').textContent='Campaña '+def.campana+' · Misión '+def.numero+' · '+def.sector.nombre;
  $('#briefTitle').textContent=def.titulo;
  $('#briefText').textContent=def.instruccion;
  const pr=progress[def.id]||{},got=pr.medals||[],tm=def.medallas.find(m=>m.seg);
  const facts=[['Sector',def.sector.nombre],['Compañeros',def.aliados.map(id=>(REPARTO[id]||{radio:id}).radio).join(', ')],
    ['Duración',tm?'unos '+Math.round(tm.seg/60)+' minutos':'sin medir'],['Tu mejor tiempo',pr.best?fmtTime(pr.best):'todavía sin jugar'],['Medallas',got.length+' de '+def.medallas.length]];
  const dl=$('#briefFacts');dl.textContent='';
  facts.forEach(([k,v])=>{const d=el('div');d.append(el('dt',null,k),el('dd',null,v));dl.append(d);});
  const ol=$('#briefParts');ol.textContent='';
  def.partes.forEach(p=>ol.append(el('li',null,p.objetivo)));
  const ul=$('#briefMedals');ul.textContent='';
  def.medallas.forEach(m=>ul.append(el('li',null,(got.includes(m.id)?'★ ':'☆ ')+m.texto)));
  const list=$('#misList');list.textContent='';
  MISIONES.forEach(m=>{const d=progress[m.id]&&progress[m.id].done;list.append(pickBtn({id:m.id,nombre:m.numero+'. '+m.titulo,disponible:true},m.id===def.id,d?'Completa':'Disponible'));});
  PROXIMAS.forEach(m=>list.append(pickBtn({id:'',nombre:m.numero+'. '+m.titulo,desbloqueo:'Próximamente'},false)));
}
function prepShip(){
  const e=equipo(),list=$('#classList');list.textContent='';
  CLASES.forEach(c=>list.append(pickBtn(c,c.id===prep.viewClass,c.id===e.clase?'Elegida':'Disponible')));
  const c=CLASES.find(x=>x.id===prep.viewClass)||CLASES[0];
  $('#classSide').textContent=c.bando+(c.disponible?'':' · se desbloquea en '+c.desbloqueo);
  $('#className').textContent=c.nombre;$('#classDesc').textContent=c.desc;
  const st=$('#classStats');st.textContent='';
  const B=barrasClase(c);
  Object.keys(STAT_NOMBRE).forEach(k=>{
    const row=el('div','stat');row.append(el('span',null,STAT_NOMBRE[k]));
    const bar=el('i');bar.style.setProperty('--v',B[k]);bar.setAttribute('aria-label',B[k]+' de 5');row.append(bar);st.append(row);
  });
}
// Barras de 1 a 5 a partir de la ficha de vuelo real de la clase
function barrasClase(c){
  const F=FICHAS[c.id];if(!F)return c.stats;
  const r=(v,a,b)=>clamp(Math.round(1+4*(v-a)/(b-a)),1,5);
  return {velocidad:r(F.vmax,160,235),agilidad:r(F.pitch+F.roll,2.9,5.6),casco:r(F.hull,60,160),fuego:c.stats.fuego};
}
// Qué diseño por piezas lleva la nave del jugador según la clase y la carrocería
function disenoClase(c){return c.id==='caza'?(settings.carroceria||'A'):c.diseno;}
let vitrina=null;
function stepVitrina(dt){
  if(briefEl.hidden||(prep.step!=='nave'&&prep.step!=='diseno'))return;
  const cv=prep.step==='nave'?$('#classShip'):$('#designShip');
  if(!cv||!cv.offsetWidth)return;
  if(!vitrina){try{vitrina=new Vitrina({ids:CLASES.map(c=>c.diseno),detalleTex:GQ.name==='baja'?null:naveTextura(T)});}catch(e){vitrina=false;}}
  if(!vitrina)return;
  const c=prep.step==='nave'?(CLASES.find(x=>x.id===prep.viewClass)||CLASES[0]):(CLASES.find(x=>x.id===equipo().clase)||CLASES[0]);
  // el lienzo sigue al tamaño en pantalla, con un tope para no leer de más en los teléfonos
  const k=Math.min(devicePixelRatio||1,1.5),w=Math.min(560,Math.round(cv.offsetWidth*k)),h=Math.round(w*19/36);
  if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;}
  vitrina.mostrar(disenoClase(c),settings.shipPaint);
  vitrina.paso(renderer,cv,dt);
}
function prepBody(){
  const list=$('#bodyList');if(!list)return;list.textContent='';
  CARROCERIAS.forEach(b=>list.append(pickBtn(b,b.id===settings.carroceria,b.id===settings.carroceria?'Elegida':'Disponible')));
  $('#bodyDesc').textContent=(CARROCERIAS.find(b=>b.id===settings.carroceria)||CARROCERIAS[0]).desc||'';
}
function prepGear(){
  const e=equipo(),box=$('#gearSlots');box.textContent='';
  Object.keys(RANURA_NOMBRE).forEach(slot=>{
    const sec=el('section','opt wide');sec.append(el('h3',null,RANURA_NOMBRE[slot]));
    const list=el('div','pickList');list.dataset.slot=slot;
    ARMAS.filter(a=>a.ranura===slot).forEach(a=>list.append(pickBtn(a,a.id===e[slot],a.desc)));
    sec.append(list);box.append(sec);
  });
}
function prepSummary(){
  const e=equipo(),n=(arr,id)=>(arr.find(x=>x.id===id)||arr[0]).nombre;
  $('#prepSummary').textContent=n(CLASES,e.clase)+' · '+n(CARROCERIAS,settings.carroceria)+' · '+n(ARMAS,e.principal)+' · '+n(ARMAS,e.secundaria)+' · pintura '+n(PINTURAS,settings.shipPaint);
  $('#paintDesc').textContent=(PINTURAS.find(p=>p.id===settings.shipPaint)||PINTURAS[0]).desc;
}
function prepSync(){prepShip();prepGear();prepBody();prepSummary();}
// def: la misión (Historia). Sin def: preparar la nave para el modo elegido en el menú.
function openBrief(def){
  releaseAll();dropKeys();
  menuEl.hidden=true;endEl.hidden=true;
  prep.mode=def?'historia':(settings.lastMode||'conquista');
  $('#prepTabs [data-step="mision"]').hidden=!def;
  prep.viewClass=equipo().clase;
  if(def)prepMission(def);else delete briefEl.dataset.mission;
  prepSync();
  briefEl.hidden=false;hud.classList.add('off');
  prepStep(def?'mision':'nave');
}
$('#prepTabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b)prepStep(b.dataset.step);});
$('#misList').addEventListener('click',e=>{const b=e.target.closest('.pick');if(!b||!b.dataset.id)return;const m=MISIONES.find(x=>x.id===b.dataset.id);if(m)prepMission(m);});
$('#classList').addEventListener('click',e=>{
  const b=e.target.closest('.pick');if(!b)return;
  const c=CLASES.find(x=>x.id===b.dataset.id);prep.viewClass=c.id; // las bloqueadas se pueden mirar, no elegir
  if(c.disponible){equipo().clase=c.id;saveSettings();}
  prepSync();
});
$('#bodyList').addEventListener('click',e=>{
  const b=e.target.closest('.pick');if(!b)return;
  const c=CARROCERIAS.find(x=>x.id===b.dataset.id);if(!c||!c.disponible)return;
  settings.carroceria=c.id;saveSettings();prepSync();
});
$('#gearSlots').addEventListener('click',e=>{
  const b=e.target.closest('.pick');if(!b)return;
  const a=ARMAS.find(x=>x.id===b.dataset.id);if(!a||!a.disponible)return;
  equipo()[a.ranura]=a.id;saveSettings();prepSync();
});
$('#briefGo').addEventListener('click',()=>{unlock();if(prep.mode==='historia')startRun('historia',settings.diff,briefEl.dataset.mission);else startRun(prep.mode,settings.diff);});
$('#briefBack').addEventListener('click',openMenu);

/* Radio: un mensaje por vez, con al menos 4 segundos entre uno y otro. Primero los importantes;
   los comentarios que quedaron atrasados se descartan. Al repetir una parte, se vacía. */
const elRadio=$('#radio'),elRadioWho=$('#radioWho'),elRadioText=$('#radioText');
const radio={q:[],gapT:0,showT:0,cur:null,heard:new Set(),log:[]};
function say(who,text,prio){
  const k=who+'|'+text;
  if(prio==='baja'&&radio.heard.has(k))return; // un comentario ya escuchado no se repite al reintentar
  radio.q.push({who,text,prio:prio||'alta',part:mis.part,fin:!!mis.won,at:ship.t});
}
function stepRadio(dt){
  if(radio.showT>0){radio.showT-=dt;if(radio.showT<=0){elRadio.hidden=true;radio.cur=null;sfx.radioClose();}}
  radio.gapT-=dt;
  if(radio.gapT>0||!radio.q.length)return;
  // fuera lo de partes anteriores (salvo el cierre de la parte) y los comentarios viejos
  radio.q=radio.q.filter(m=>(m.part===mis.part||m.fin)&&!(m.prio==='baja'&&ship.t-m.at>RADIO_STALE));
  if(!radio.q.length)return;
  let i=radio.q.findIndex(m=>m.prio==='alta');if(i<0)i=0;
  const m=radio.q.splice(i,1)[0],R=REPARTO[m.who]||{radio:m.who};
  radio.cur=m;radio.heard.add(m.who+'|'+m.text);radio.log.push({who:m.who,text:m.text,t:ship.t});
  if(radio.log.length>60)radio.log.shift();
  elRadioWho.textContent=R.radio;elRadioText.textContent=m.text;
  elRadio.style.setProperty('--who',R.marca?'rgb('+R.marca.map(v=>Math.round(v*255)).join(',')+')':'var(--paper)');
  elRadio.hidden=false;
  radio.showT=clamp(2.4+m.text.length*.05,3.6,6.5);radio.gapT=RADIO_GAP;
  sfx.radioOpen();
}

/* Aliados: vuelan solos en formación atrás del jugador, o en círculo arriba del sector mirando la prueba.
   Por ahora no combaten (llega con la misión 2). Rastro tiene su maniobra: la "firma". */
// x: a la derecha, y: arriba, z: atrás (negativo: adelante). Los de adelante se ven desde la cámara.
const ALLY_SLOTS=[[-34,0,-42],[34,0,-42],[-46,3,-24],[46,3,-24],[0,12,60],[0,18,90]];
const practiceMat=new T.MeshLambertMaterial({color:0xe2c24a,emissive:0x2a2006});
const allies=[];
const allyMarks=Array.from({length:ALLY_SLOTS.length},()=>{
  const el=document.createElement('div');el.className='amk';el.hidden=true;
  el.innerHTML='<span></span><i></i>';$('#amks').appendChild(el);
  return {el,label:el.querySelector('span')};
});
function makeAllies(ids){
  removeAllies();
  ids.forEach((id,i)=>{
    const R=REPARTO[id]||{radio:id};
    const mesh=new T.Group();
    // misma nave que el jugador, con el color de marca de cada uno
    const nueva=navesActivas()?naves.agregar({id:NAVE_PROPIA,pintura:settings.shipPaint}):null; // el escuadrón vuela con la misma pintura
    if(!nueva)mesh.add(new T.Mesh(naveGeometria(T,NAVES[settings.shipModel]?settings.shipModel:'actual',PALETAS[settings.shipPaint]?settings.shipPaint:'actual',R.marca),shipMat(true)));
    const flames=[-.55,.55].map(x=>{const g=glow(0x7ff0e1,1.7);g.position.set(x,.04,1.6);mesh.add(g);return g;});
    scene.add(mesh);
    allies.push({id,name:R.radio,mesh,flames,nueva,qPrev:new T.Quaternion(),pos:new V3(),fwd:new V3(),speed:60,bank:0,roll:0,lat:0,mode:(mis.P&&mis.P.aliados)||'formacion',slot:ALLY_SLOTS[i%ALLY_SLOTS.length],orbitA:i/ids.length*Math.PI*2,man:null,seen:0});
  });
  placeAllies(U,fwd);
}
// Cambia el diseño o el material de los compañeros sin sacarlos de donde están (ni cortarles la maniobra)
function pintarNavesNuevas(){
  if(!navesActivas())return;
  navePropia.pintura=settings.shipPaint;
  allies.forEach(a=>{if(a.nueva)a.nueva.pintura=settings.shipPaint;});
}
function restyleAllies(){
  if(navesActivas())return;   // las naves nuevas traen su propia pintura
  allies.forEach(a=>{
    const m=a.mesh.children[0],R=REPARTO[a.id]||{};
    m.geometry.dispose();m.material.dispose();
    m.geometry=naveGeometria(T,NAVES[settings.shipModel]?settings.shipModel:'actual',PALETAS[settings.shipPaint]?settings.shipPaint:'actual',R.marca);
    m.material=shipMat(true);
  });
}
function removeAllies(){
  if(naves)allies.forEach(a=>{if(a.nueva)naves.quitar(a.nueva);});
  allies.forEach(a=>{scene.remove(a.mesh);a.mesh.children[0].geometry.dispose();a.mesh.children[0].material.dispose();a.flames.forEach(f=>f.material.dispose());});
  allies.length=0;allyMarks.forEach(m=>{m.el.hidden=true;});
}
// Los pone en su lugar de la formación alrededor de la nave (en u, mirando hacia f)
function placeAllies(u,f){
  _hB.copy(f).addScaledVector(u,-f.dot(u)).normalize();
  _hC.crossVectors(_hB,u).normalize();
  allies.forEach(a=>{
    a.man=null;a.lat=0;a.roll=0;a.bank=0;
    const base=_hD.copy(u).multiplyScalar(PLANET_R+clearance(u,_hB)+90);
    a.pos.copy(base).addScaledVector(_hC,a.slot[0]).addScaledVector(u,a.slot[1]).addScaledVector(_hB,-a.slot[2]);
    a.fwd.copy(_hB);a.speed=Math.max(ship.speed,50);
    a.flames.forEach(fl=>fl.scale.setScalar(1.7));
  });
}
const _aU=new V3(),_aH=new V3(),_aR=new V3(),_aT=new V3(),_aD=new V3(),_aA=new V3(),_aL=new V3(),_aX=new V3(),_aY=new V3(),_aZ=new V3(),_aV=new V3();
function stepAllies(dt){
  if(!allies.length)return;
  // rumbo del jugador, sin la componente vertical
  _aH.copy(fwd).addScaledVector(U,-fwd.dot(U));
  if(_aH.lengthSq()<1e-6)_aH.copy(up).addScaledVector(U,-up.dot(U));
  _aH.normalize();_aR.crossVectors(_aH,U).normalize();
  for(const a of allies)stepAlly(a,dt);
}
function stepAlly(a,dt){
  const p=a.pos,r=p.length(),ps=Math.max(ship.speed,40);
  _aU.copy(p).divideScalar(r);
  let want=ps;a.lat=0;
  if(a.evade>0)a.evade=Math.max(0,a.evade-dt);
  if(a.danoSim>0)a.danoSim=Math.max(0,a.danoSim-dt*.015); // se va "reparando" de a poco
  if(a.man)want=firmaStep(a,dt,ps);
  else if(a.mode==='orbita'&&mis.sector){ // en círculo arriba del sector
    a.orbitA+=dt*55/560;
    zoneDir(mis.sector,560/mis.sector.r,a.orbitA,_aD);
    groundPoint(_aD,250+a.slot[1]*4,_aT);
    want=58;
  }else{ // formación: su lugar atrás del jugador, apuntando un poco más adelante para volar en paralelo
    _aT.copy(ship.pos).addScaledVector(_aR,a.slot[0]).addScaledVector(U,a.slot[1]).addScaledVector(_aH,-a.slot[2]);
    const along=_aA.copy(_aT).sub(p).dot(_aH),d=p.distanceTo(_aT);
    want=ps*clamp(1+along/90,.6,1.9);
    if(d<160)_aT.addScaledVector(_aH,70);
  }
  _aD.copy(_aT).sub(p).normalize();
  // suelo, techo, rocas y no pegarse al jugador ni entre ellos
  const altH=r-PLANET_R-heightAt(_aU.x,_aU.y,_aU.z,64);
  _aL.copy(p).addScaledVector(a.fwd,a.speed*1.2);
  const rl=_aL.length(),altA=rl-PLANET_R-heightAt(_aL.x/rl,_aL.y/rl,_aL.z/rl,64);
  const lift=Math.max(altA<45?(45-altA)/45:0,altH<45?(45-altH)/45:0);
  if(lift>0)_aD.addScaledVector(_aU,lift*4);
  if(r-PLANET_R>1050)_aD.addScaledVector(_aU,-(r-PLANET_R-1050)/100);
  for(const rk of activeRocks){
    _aA.copy(p).sub(rk.pos);const d=_aA.length();
    if(d<rk.bound+40)_aD.addScaledVector(_aA,(1-(d-rk.bound)/40)*2.2/(d||1));
  }
  _aA.copy(p).sub(ship.pos);const dS=_aA.length();
  if(dS<20)_aD.addScaledVector(_aA,(1-dS/20)*1.5/(dS||1));
  if(!a.man){
    for(const o of allies){if(o===a)continue;_aA.copy(p).sub(o.pos);const d=_aA.length();if(d>0&&d<18)_aD.addScaledVector(_aA,(1-d/18)*1.2/d);}
  }
  _aD.normalize();
  // gira hacia donde quiere ir e inclina las alas al doblar
  const ang=Math.acos(clamp(a.fwd.dot(_aD),-1,1));
  let turnRate=0;
  if(ang>1e-4){
    _aA.crossVectors(a.fwd,_aD);if(_aA.lengthSq()<1e-8)_aA.copy(_aU);_aA.normalize();
    const step=Math.min(ang,1.5*dt);
    _q.setFromAxisAngle(_aA,step);a.fwd.applyQuaternion(_q).normalize();
    turnRate=_aA.dot(_aU)*step/dt;
  }
  let bankT=a.man&&a.man.bank!==undefined?a.man.bank:clamp(turnRate*1.1,-1.2,1.2);
  if(a.evade>0&&!a.man){ // esquiva: se tira de costado inclinado y vuelve
    const k=Math.sin(Math.PI*(1-a.evade/1.1));
    a.lat=a.evDir*55*k;bankT=-a.evDir*1.1*k;
  }
  a.bank+=(bankT-a.bank)*(1-Math.exp(-6*dt));
  a.speed+=(want-a.speed)*(1-Math.exp(-(a.man?3:1.4)*dt));
  p.addScaledVector(a.fwd,a.speed*dt);
  _aX.crossVectors(a.fwd,_aU);if(_aX.lengthSq()<1e-6)_aX.set(1,0,0);_aX.normalize();
  if(a.lat)p.addScaledVector(_aX,a.lat*dt); // desplazamiento de costado (la firma)
  if(r-PLANET_R-heightAt(_aU.x,_aU.y,_aU.z,0)<6)p.setLength(PLANET_R+heightAt(_aU.x,_aU.y,_aU.z,0)+6);
  _aV.crossVectors(_aX,a.fwd).normalize();
  const b=a.bank+a.roll,cb=Math.cos(b),sb=Math.sin(b);
  _aY.copy(_aV).multiplyScalar(cb).addScaledVector(_aX,-sb);
  _aX.multiplyScalar(cb).addScaledVector(_aV,sb);
  _aZ.copy(a.fwd).negate();
  _m.makeBasis(_aX,_aY,_aZ);a.mesh.quaternion.setFromRotationMatrix(_m);
  a.mesh.position.copy(p);
  if(a.nueva){ // la nave nueva va en el mismo lugar, y sus piezas se mueven según cómo giró
    a.nueva.pos.copy(p);a.nueva.quat.copy(a.mesh.quaternion);a.nueva.visible=a.mesh.visible!==false;
    a.nueva.dano=a.danoSim||0;
    mandosDesdeGiro(a.nueva,a.qPrev,dt,{empuje:clamp(a.speed/TUNE.vmax,0,1),velocidad:a.speed});
    a.qPrev.copy(a.mesh.quaternion);
  }
}
/* La firma de Rastro (reporte 01): se pone adelante del jugador, amaga hacia la izquierda, esquiva hacia la
   derecha con un tonel y sale con un golpe de turbo. Espera a estar a la vista antes de amagar. */
function origenFirma(a){a.man={step:'ir',t:0};}
function onScreen(p){
  _aA.copy(p).sub(camera.position);
  camera.getWorldDirection(_aV);
  if(_aA.dot(_aV)<5)return false;
  _aA.copy(p).project(camera);
  return Math.abs(_aA.x)<.55&&_aA.y>-.5&&_aA.y<.62; // lejos de los bordes y de los instrumentos de arriba
}
function firmaStep(a,dt,ps){
  const m=a.man,p=a.pos;m.t+=dt;m.bank=undefined;
  const ahead=()=>_aT.copy(ship.pos).addScaledVector(_aH,58).addScaledVector(U,3); // cerca y casi a la altura del jugador: entre la nave y la mira
  switch(m.step){
    case 'ir':{ // se adelanta
      ahead();
      if(p.distanceTo(_aT)<16||m.t>12){m.step='mostrar';m.t=0;}
      return ps*1.3+20; // alcanza al jugador aunque vaya rápido
    }
    case 'mostrar':{ // adelante y a la vista
      ahead();
      const along=_aA.copy(_aT).sub(p).dot(_aH);
      if(m.t>.9&&(onScreen(p)||m.t>4)){m.step='amague';m.t=0;a.seen=onScreen(p)?1:0;}
      return ps+clamp(along*.6,-20,25);
    }
    case 'amague':{ // inclina y se tira apenas a la izquierda
      _aT.copy(p).addScaledVector(_aH,220);
      m.bank=.95;a.lat=-16;
      if(m.t>.5){m.step='esquiva';m.t=0;}
      return ps;
    }
    case 'esquiva':{ // tonel y salto a la derecha
      _aT.copy(p).addScaledVector(_aH,220);
      const k=Math.min(1,m.t/.75);
      m.bank=0;a.lat=70*(1-k*.6);a.roll=-Math.PI*2*(k*k*(3-2*k));
      if(m.t>.75){m.step='turbo';m.t=0;a.roll=0;}
      return ps+10;
    }
    case 'turbo':{ // golpe de turbo hacia adelante
      _aT.copy(p).addScaledVector(_aH,220).addScaledVector(U,15);
      a.flames.forEach(f=>f.scale.setScalar(4.2));
      if(m.t>1.5){a.man=null;a.flames.forEach(f=>f.scale.setScalar(1.7));mis.emitted.add('firma_fin');}
      return ps+80;
    }
  }
  return ps;
}
// Nombres de los aliados en pantalla, cuando están cerca y a la vista
function updateAllyHud(){
  allyMarks.forEach((mk,i)=>{
    const a=allies[i];
    if(!a||dead>0||a.pos.distanceTo(ship.pos)>1300){if(!mk.el.hidden)mk.el.hidden=true;return;}
    screenSpot(a.pos,_spot);
    if(_spot.off){if(!mk.el.hidden)mk.el.hidden=true;return;}
    if(mk.el.hidden)mk.el.hidden=false;
    if(mk.label.textContent!==a.name)mk.label.textContent=a.name;
    mk.el.style.transform='translate('+_spot.x.toFixed(1)+'px,'+_spot.y.toFixed(1)+'px)';
  });
}

/* ---------- Menú de inicio y fin de partida ---------- */
const menuEl=$('#menu'),endEl=$('#end'),briefEl=$('#brief');
const overlayOpen=()=>!menuEl.hidden||!endEl.hidden||!briefEl.hidden;
function recText(m){
  if(m==='carrera')return records.carrera?'Récord '+fmtTime(records.carrera):'';
  if(m==='historia')return histRecText();
  const r=records[MODES[m].diff?m+'-'+settings.diff:m];
  return r?'Récord '+fmtNum(r):'';
}
function syncMenu(){
  const sel=MODES[settings.lastMode]?settings.lastMode:'conquista',M=MODES[sel];
  document.querySelectorAll('.mode').forEach(b=>{
    const m=b.dataset.mode;
    b.setAttribute('aria-pressed',m===sel?'true':'false');
    if(MODES[m])b.querySelector('small').textContent=recText(m);
  });
  $('#modeTitle').textContent=sel==='historia'?histMenuTitle():M.name;
  $('#modeDesc').textContent=sel==='historia'?histMenuDesc():M.desc;
  $('#diffBox').hidden=!M.diff;
  const D=DIFF[settings.diff]||DIFF.medio;
  $('#diffNote').textContent=sel==='historia'?NOTA_HISTORIA[settings.diff]||NOTA_HISTORIA.medio:sel==='supervivencia'?(settings.diff==='extremo'?'Sin ayudas para apuntar. ':'')+'La dificultad cambia la puntería enemiga y el tamaño de las oleadas.':D.note;
  const rt=recText(sel);
  $('#modeRec').textContent=rt?rt+(M.diff?' en '+D.name.toLowerCase():''):sel==='historia'?'Todavía sin jugar':'Todavía sin récord';
  $('#goBtn').textContent=sel==='historia'?'Ver la misión':'Despegar';$('#loadoutBtn').hidden=sel==='historia';
  // Batalla campal: elegir con cuántas naves se pelea. El total manda en el rendimiento, así que se dice.
  $('#batBox').hidden=sel!=='batalla';
  if(sel==='batalla'){
    const tb=batallaTamano(),tot=tb.n.guardia+tb.n.directorio+tb.n.desligados+1;
    $('#batNote').textContent=tot+' naves en el aire ('+(tb.n.guardia+1)+' con vos, '+tb.n.directorio+' y '+tb.n.desligados+'). Gana el primer bando que llegue a '+tb.meta+' bajas.';
  }
  syncSalida(sel);
  syncStatsNote();
  scrollHints();
}
/* Vuelo libre: elegir desde cuál de los 37 hitos se sale. Es el acceso de pruebas a regiones de la entrega P1:
   sirve para ir a mirar una región sin tener que cruzar el planeta. Los demás modos salen siempre de casa. */
let salidaArmada=false;
function armarSalida(){
  if(salidaArmada)return;salidaArmada=true;
  const sel=$('#salidaSel');
  const casa=document.createElement('option');casa.value='';casa.textContent='Casa — Costa Clara';sel.appendChild(casa);
  for(const R of REGIONES_PLANO){
    const g=document.createElement('optgroup');g.label=R.nombre;
    for(const l of LUGARES)if(l.region===R.id){
      const o=document.createElement('option');o.value=l.id;o.textContent=l.id+' · '+l.nombre;g.appendChild(o);
    }
    if(g.children.length)sel.appendChild(g);
  }
  sel.addEventListener('change',()=>{ponerOrigen(sel.value||null);syncSalida('libre');});
}
function syncSalida(modo){
  const box=$('#salidaBox');
  box.hidden=modo!=='libre';
  if(box.hidden){if(origenId)ponerOrigen(null);return;}
  armarSalida();
  $('#salidaSel').value=origenId||'';
  const l=origenId&&LUGARES.find(x=>x.id===origenId);
  $('#salidaNote').textContent=l?l.que:'El punto de siempre, en la costa de la Guardia.';
}
function openMenu(){
  if(run.live)endRunStats('abandono');
  noteSettings();
  histStop();
  releaseAll();dropKeys();sheet.hidden=true;endEl.hidden=true;briefEl.hidden=true;crashMsg.hidden=true;
  menuEl.hidden=false;hud.classList.add('off');syncMenu();
  if(sfx.ctx&&sfx.ctx.state==='running')sfx.ctx.suspend();
}
function showEnd(kind){
  endRunStats(run.mode==='carrera'?'terminada':kind==='victoria'||kind==='mision'?'victoria':'derrota');
  releaseAll();dropKeys();
  const rows=[];let isNew=false,title='',text='';
  $('#againBtn').textContent=run.mode==='historia'?'Repetir la misión':'Jugar de nuevo';
  if(run.mode==='historia'){
    const r=mis.result;
    title='Misión cumplida · '+mis.def.titulo;text=mis.def.resumen;isNew=r.newBest;
    rows.push(['Tiempo',fmtTime(r.secs)],['Caídas',r.falls],['Daño recibido',Math.round(r.dmg)]);
    mis.def.medallas.forEach(m=>rows.push([(r.medals.includes(m.id)?'★ ':'☆ ')+m.texto,r.medals.includes(m.id)?'Sí':'No']));
    const next=PROXIMAS[0];
    if(next)rows.push(['Próxima: '+next.titulo,'En desarrollo']);
  }else if(run.mode==='carrera'){
    title='Carrera terminada';
    const best=records.carrera;
    if(!best||run.raceT<best){records.carrera=run.raceT;saveRecords();isNew=true;}
    rows.push(['Tiempo',fmtTime(run.raceT)],['Récord',fmtTime(records.carrera)]);
  }else if(run.mode==='batalla'){
    const b=batalla?batalla.bajas():{},g=run.batGanador;
    const nom=id=>(BANDOS_BATALLA.find(x=>x.id===id)||{}).nombre||id;
    title=g?(g==='guardia'?'Ganó la Guardia de Nácar':'Ganó '+nom(g)):'Caíste en la batalla';
    text=run.batTam?run.batTam+' · primero a '+(run.batMeta||0)+' bajas':'';
    for(const B of BANDOS_BATALLA)rows.push([B.nombre,fmtNum(b[B.id]||0)]);
    rows.push(['Tus derribos',ship.kills],['Tiempo',fmtTime(run.t)]);
  }else{
    if(run.mode==='conquista')title=kind==='victoria'?'¡Planeta liberado!':'Sin vidas';
    else title='Caíste en la oleada '+run.wave;
    isNew=score>0&&score>run.best0;
    rows.push(['Puntos',fmtNum(score)],['Récord',fmtNum(record)],['Derribos',ship.kills]);
    if(run.mode==='conquista')rows.push(['Zonas liberadas',zones.filter(z=>z.state==='libre').length+'/'+zones.length],['Dificultad',DIFF[run.diff].name]);
    if(run.mode==='supervivencia')rows.push(['Oleada',run.wave],['Dificultad',DIFF[run.diff].name]);
    rows.push(['Tiempo',fmtTime(run.t)]);
  }
  $('#endTitle').textContent=title;
  $('#endText').textContent=text;$('#endText').hidden=!text;
  const st=$('#endStats');st.textContent='';
  rows.forEach(([k,v])=>{const d=document.createElement('div');d.append(k+' ');const b=document.createElement('b');b.textContent=v;d.append(b);st.append(d);});
  $('#endNew').hidden=!isNew;
  $('#endNew').textContent=run.mode==='historia'?'¡Mejor tiempo!':'¡Nuevo récord!';
  crashMsg.hidden=true;
  endEl.hidden=false;hud.classList.add('off');
  if(sfx.ctx&&sfx.ctx.state==='running')sfx.ctx.suspend();
}
document.querySelectorAll('.mode').forEach(b=>b.addEventListener('click',()=>{
  if(b.disabled)return;
  settings.lastMode=b.dataset.mode;saveSettings();syncMenu();
}));
$('#goBtn').addEventListener('click',()=>{
  unlock();
  if(settings.lastMode==='historia')openBrief(MISIONES[0]);
  else startRun(settings.lastMode||'conquista',settings.diff);
});
$('#menuGear').addEventListener('click',()=>{unlock();openSheet();});
$('#loadoutBtn').addEventListener('click',()=>{unlock();openBrief(settings.lastMode==='historia'?MISIONES[0]:null);});
$('#againBtn').addEventListener('click',()=>{unlock();if(run.mode==='historia')openBrief(mis.def||MISIONES[0]);else startRun(run.mode,run.diff);});
$('#endMenu').addEventListener('click',openMenu);
$('#toMenu').addEventListener('click',openMenu);
// Versión, aviso de datos de uso y "Dar tu opinión"
$('#ver').textContent='v'+APP_VERSION;
// Novedades de la versión: el mismo texto que acompaña la publicación (docs/version/novedades.md)
const nov=$('#nov');
function textoNovedades(md){
  const esc=t=>t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
  let html='',lista=false;
  for(const l of md.replace(/VERSION/g,APP_VERSION).split('\n')){
    const t=l.trim();
    if(t.startsWith('- ')){if(!lista){html+='<ul>';lista=true;}html+='<li>'+esc(t.slice(2))+'</li>';continue;}
    if(lista){html+='</ul>';lista=false;}
    if(!t||t.startsWith('# '))continue; // el título va en la cabecera
    html+=t.startsWith('## ')?'<h3>'+esc(t.slice(3))+'</h3>':'<p>'+esc(t)+'</p>';
  }
  return html+(lista?'</ul>':'');
}
function openNov(){$('#novText').innerHTML=textoNovedades(NOVEDADES);$('#novHead h2').textContent='Novedades de la '+APP_VERSION;nov.hidden=false;$('#novBody').scrollTop=0;$('#novClose').focus();}
function closeNov(){nov.hidden=true;$('#novBtn').focus();}
$('#novBtn').addEventListener('click',openNov);
$('#novClose').addEventListener('click',closeNov);
nov.addEventListener('keydown',e=>{if(e.code==='Escape'){e.stopPropagation();closeNov();}});
$('#statsOpt').hidden=!stats.configured;
function syncStatsNote(){$('#statsNote').hidden=!stats.configured||settings.statsSeen||settings.stats===false;}
$('#statsOk').addEventListener('click',()=>{settings.statsSeen=true;saveSettings();syncStatsNote();scrollHints();});
const feedbackUrl=(window.DELTA_UNO_STATS&&window.DELTA_UNO_STATS.feedback)||FEEDBACK_URL;
function openFeedback(from){
  stats.track('opinion_click',{desde:from});
  stats.flush(false);
  // en la app, Capacitor abre los enlaces de afuera en el navegador del teléfono
  if(stats.native())location.href=feedbackUrl;else window.open(feedbackUrl,'_blank','noopener');
}
['#feedbackBtn','#endFeedback'].forEach(s=>{const b=$(s);b.hidden=!feedbackUrl;b.addEventListener('click',()=>openFeedback(s==='#feedbackBtn'?'menu':'fin'));});

/* Deslizar los paneles con el dedo, también con la pantalla girada (el navegador solo no sabe hacerlo bien) */
function dragScroll(el){
  let drag=null,vel=0,raf=0,moved=false;
  const gy=e=>toGame(e.clientX,e.clientY).y;
  el.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse')return;
    cancelAnimationFrame(raf);moved=false;vel=0;
    const y=gy(e);drag={id:e.pointerId,y0:y,last:y,top:el.scrollTop,t:performance.now()};
  });
  el.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const y=gy(e),now=performance.now();
    if(!moved&&Math.abs(y-drag.y0)>7)moved=true;
    if(!moved)return;
    el.scrollTop=drag.top-(y-drag.y0);
    vel=vel*.5+((drag.last-y)/Math.max(1,now-drag.t))*.5;drag.last=y;drag.t=now;
  });
  const end=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    drag=null;
    if(!moved)return;
    let v=vel*16;
    const step=()=>{if(Math.abs(v)<.4)return;el.scrollTop+=v;v*=.93;raf=requestAnimationFrame(step);};
    raf=requestAnimationFrame(step);
  };
  el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
  el.addEventListener('click',e=>{if(moved){e.stopPropagation();e.preventDefault();moved=false;}},true); // un deslizamiento no es un toque
  el.addEventListener('scroll',scrollHints,{passive:true});
}
// "Deslizá para ver más" solo si hay algo abajo
function scrollHints(){
  document.querySelectorAll('.scrollHint').forEach(h=>{
    const el=h.parentElement;
    h.hidden=el.scrollHeight-el.clientHeight-el.scrollTop<8;
  });
}
['#sheetBody','#menuBody','#endBody','#briefBody'].forEach(s=>dragScroll($(s)));

/* ---------- Marcas en pantalla ---------- */
const marks=Array.from({length:ENEMY_MAX},()=>{
  const el=document.createElement('div');el.className='mk';el.hidden=true;
  el.innerHTML='<svg class="box" viewBox="-17 -17 34 34"><path d="M-14-7v-7h7M7-14h7v7M14 7v7h-7M-7 14h-7v-7" fill="none" stroke="currentColor" stroke-width="2"/></svg><svg class="arrow" viewBox="-17 -17 34 34"><path d="M13 0-7-9l4 9-4 9Z" fill="currentColor" stroke="#0a1022" stroke-width="1"/></svg><u><b></b></u><em></em>';
  $('#marks').appendChild(el);
  return {el,bar:el.querySelector('u b'),dist:el.querySelector('em'),dT:0};
});
const elTgt=$('#tgtBtn'),elTgtWord=$('#tgtWord');
const elLock=$('#lockMk'),elLockBox=$('#lockMk svg'),elLockText=$('#lockText'),elMissile=$('#missile'),elMissileN=$('#missileN'),elMissileBar=$('#missileBar'),elRepair=$('#repair'),elRepairWord=$('#repairWord');
const _vp=new V3();
// Devuelve la posición en pantalla; si queda afuera, la pega al borde y dice hacia dónde apunta
function screenSpot(world,out){
  _vp.copy(world).applyMatrix4(camera.matrixWorldInverse);
  const front=_vp.z<-1,cx=gw/2,cy=gh/2;
  let dx=_vp.x,dy=-_vp.y;
  if(front){
    _v.copy(_vp).applyMatrix4(camera.projectionMatrix);
    const x=(_v.x*.5+.5)*gw,y=(-_v.y*.5+.5)*gh;
    if(x>30&&x<gw-30&&y>30&&y<gh-30){out.x=x;out.y=y;out.off=false;return out;}
    dx=x-cx;dy=y-cy;
  }
  const mx=cx-52,my=cy-40,k=Math.min(mx/(Math.abs(dx)||1e-3),my/(Math.abs(dy)||1e-3));
  out.x=cx+dx*k;out.y=cy+dy*k;out.off=true;out.a=Math.atan2(dy,dx);
  return out;
}
const _spot={x:0,y:0,off:false,a:0};
/* Tope de distancia para las marcas de la batalla campal. En la batalla los 59 combatientes están en estado
   'attack', así que se mostraban las 59 marcas a la vez, flechas de borde incluidas, y en pantalla quedaba
   una mancha naranja en vez de información. Se muestran las que están dentro de los 900 m —la distancia a la
   que la nave se dibuja como nave y no como baliza, LOD_DIST en flota.js— más las MARCAS_LEJOS más cercanas
   de afuera, para no perder de vista al que viene. El blanco elegido y el que te acaba de pegar se muestran
   siempre, estén donde estén.
   Se elige el enésimo más cercano con un buffer de 6 en una sola pasada, en vez de ordenar 59 distancias por
   cuadro: son unas 360 comparaciones y no asigna nada. */
/* MARCAS_FLECHAS: cuántas flechas de borde (las de los que quedaron fuera de cuadro) se muestran a la vez.
   Medido desde el medio del revoleo: 39 de los 40 rivales están dentro de los 900 m, así que la regla de la
   distancia no limita nada ahí; se usaban las 20 ranuras y 16 eran flechas apretadas contra el borde. Eso es
   la mancha. Los recuadros de los que tenés adelante no molestan y son los que sirven, así que se dejan
   todos; de los que quedan fuera de cuadro se marcan sólo los más cercanos. Como la lista viene ordenada por
   distancia, alcanza con mirar el índice. */
/* MARCAS_FRENTE: cuántos recuadros en cuadro a la vez en la batalla (dic 2026). Con 39 rivales dentro de los
   900 m, en la captura de la salida quedaban decenas de recuadros pisándose en una fila y no se distinguía a
   quién apuntar. Ahora se marcan los MARCAS_FRENTE más cercanos que están en cuadro; el blanco elegido y el
   que te acaba de pegar siguen yendo siempre y no cuentan para el tope. */
const MARCAS_CERCA=900,MARCAS_LEJOS=6,MARCAS_FLECHAS=3,MARCAS_FRENTE=6;
const _listaBat=[];
/* En la batalla hay 40 rivales y sólo ENEMY_MAX (20) ranuras de marca, y las marcas se reparten por el orden
   de la lista: o sea que hoy se marcan veinte cualesquiera, no los veinte más cercanos. Acá se ordena por
   distancia y se cortan las que sobran, así la ranura se la queda el que importa. Se reusa el arreglo para no
   asignar por cuadro. */
function listaDeMarcas(){
  const lista=blancosActivos();
  if(run.mode!=='batalla')return lista;
  _listaBat.length=0;
  for(const e of lista)_listaBat.push(e);
  // ordenado siempre, no sólo cuando sobran: el tope de abajo cuenta sobre una lista ordenada
  _listaBat.sort((a,b)=>a.pos.distanceToSquared(ship.pos)-b.pos.distanceToSquared(ship.pos));
  if(_listaBat.length>ENEMY_MAX)_listaBat.length=ENEMY_MAX;
  return _listaBat;
}
/* Y de ésas, se muestran las que están dentro de los 900 m —la distancia a la que la nave se dibuja como nave
   y no como baliza, LOD_DIST en flota.js— más las MARCAS_LEJOS más cercanas de afuera, para no perder de
   vista al que viene. Sin esto quedaban las veinte a la vez, flechas de borde incluidas, y en pantalla había
   una mancha naranja en vez de información. El blanco elegido y el que te acaba de pegar van siempre. */
function topeMarcas(lista){
  if(run.mode!=='batalla')return Infinity;
  let n=0,tope=Infinity;
  // la lista ya viene ordenada por distancia, así que alcanza con contar
  for(const e of lista){
    const d=e.pos.distanceTo(ship.pos);
    if(d<=MARCAS_CERCA)continue;
    if(++n>=MARCAS_LEJOS){tope=d;break;}
  }
  return tope;
}
function updateCombatHud(dt){
  const lista=listaDeMarcas();
  const tope=topeMarcas(lista);
  let enCuadro=0;
  marks.forEach((m,i)=>{
    const e=lista[i];
    if(!e||dead>0){if(!m.el.hidden){m.el.hidden=true;m.el.classList.remove('sel');}return;}
    screenSpot(e.pos,_spot);
    // Las flechas de borde son solo para quien te está atacando; los que patrullan lejos no molestan
    const sel=e===camTarget;
    // el que te acaba de pegar se muestra SIEMPRE, aunque esté fuera de cuadro: es el que necesitás ubicar
    const tira=!!(e.golpeoT&&ship.t-e.golpeoT<2);
    const dJug=e.pos.distanceTo(ship.pos);
    // en la batalla, sólo los de cerca y los pocos más cercanos de lejos; en los otros modos, como siempre
    const enBatalla=run.mode==='batalla';
    // de lejos, sólo unos pocos; y fuera de cuadro, sólo los más cercanos (i es el puesto por distancia)
    const cabe=!enBatalla||((dJug<=MARCAS_CERCA||dJug<=tope)&&(!_spot.off||i<MARCAS_FLECHAS)&&(_spot.off||enCuadro<MARCAS_FRENTE));
    const show=sel||tira||(cabe&&(e.group.state==='attack'||(e.def&&e.def.carrier)||(!_spot.off&&dJug<1500)));
    if(show&&enBatalla&&!_spot.off&&!sel&&!tira)enCuadro++;
    m.el.classList.toggle('tira',tira);
    m.el.classList.toggle('sel',sel);
    if(sel){
      m.dT-=dt;
      if(m.dT<=0){m.dT=.2;m.dist.textContent='Blanco '+Math.round(dJug);}
    }
    if(!show){if(!m.el.hidden)m.el.hidden=true;return;}
    if(m.el.hidden)m.el.hidden=false;
    if(_spot.off){
      m.el.classList.add('off');
      m.el.style.transform='translate('+_spot.x.toFixed(1)+'px,'+_spot.y.toFixed(1)+'px) rotate('+_spot.a.toFixed(3)+'rad)';
    }else{
      m.el.classList.remove('off');
      m.el.style.transform='translate('+_spot.x.toFixed(1)+'px,'+_spot.y.toFixed(1)+'px)';
      // el tope sale de lo que haya: un error acá corta el cuadro antes de dibujar y la pantalla se congela
      const tope=e.hpMax||(e.def&&e.def.hp)||1;
      m.bar.style.transform='scaleX('+Math.max(0,Math.min(1,(e.hp||0)/tope)).toFixed(2)+')';
    }
    m.el.classList.toggle('tgt',e===target);
    m.el.classList.toggle('pr',!!e.practice);
  });
  if(target&&dead<=0){
    screenSpot(leadPoint,_spot);
    if(!_spot.off){elLead.removeAttribute('hidden');elLead.style.transform='translate('+(_spot.x-13).toFixed(1)+'px,'+(_spot.y-13).toFixed(1)+'px)';}
    else elLead.setAttribute('hidden','');
  }else if(!elLead.hasAttribute('hidden'))elLead.setAttribute('hidden','');
  // Recuadro de fijación: se cierra sobre el blanco a medida que avanza
  if(lockOn&&lockTarget&&dead<=0){
    screenSpot(lockTarget.pos,_spot);
    if(!_spot.off){
      if(elLock.hidden)elLock.hidden=false;
      elLock.style.transform='translate('+_spot.x.toFixed(1)+'px,'+_spot.y.toFixed(1)+'px)';
      elLockBox.style.transform='scale('+(2.1-lockP*1.1).toFixed(3)+')';
      const done=lockP>=1;
      elLock.classList.toggle('locked',done);
      const txt=done?'Fijado':'Fijando';
      if(elLockText.textContent!==txt)elLockText.textContent=txt;
    }else if(!elLock.hidden)elLock.hidden=true;
  }else if(!elLock.hidden)elLock.hidden=true;
  elMissile.classList.toggle('locking',lockOn&&lockP<1);
  elMissile.classList.toggle('locked',lockOn&&lockP>=1);
  const flashColor=hitFlash>0?'#ffffff':'';
  if(elRet.style.color!==flashColor)elRet.style.color=flashColor;

  // Zona enemiga más cercana, cuando estás afuera
  let near=null;
  for(const z of zones)if(z.state==='hostil'&&(!near||z.arc<near.arc))near=z;
  const ringNext=run.mode==='carrera'&&!run.over?course[run.ring]:null;
  const objective=dead>0?null:run.mode==='historia'?histObjective():run.mode==='batalla'?batallaObjetivo():null;
  if(objective){
    elZoneMk.hidden=false;
    screenSpot(objective.pos,_spot);
    elZoneMk.style.transform='translate('+_spot.x.toFixed(1)+'px,'+_spot.y.toFixed(1)+'px)';
    zoneMkT-=dt;
    if(zoneMkT<=0){zoneMkT=.2;elZoneDist.textContent=objective.label+' · '+Math.round(objective.pos.distanceTo(ship.pos));}
  }else if(ringNext&&dead<=0){
    elZoneMk.hidden=false;
    screenSpot(ringNext.pos,_spot);
    elZoneMk.style.transform='translate('+_spot.x.toFixed(1)+'px,'+_spot.y.toFixed(1)+'px)';
    zoneMkT-=dt;
    if(zoneMkT<=0){zoneMkT=.2;elZoneDist.textContent='Anillo '+(run.ring+1)+' · '+Math.round(ringNext.pos.distanceTo(ship.pos));}
  }else if(near&&near.arc>near.r&&dead<=0){
    elZoneMk.hidden=false;
    _a.copy(near.dir).multiplyScalar(PLANET_R+380);
    screenSpot(_a,_spot);
    elZoneMk.style.transform='translate('+_spot.x.toFixed(1)+'px,'+_spot.y.toFixed(1)+'px)';
    zoneMkT-=dt;
    if(zoneMkT<=0){zoneMkT=.25;elZoneDist.textContent=near.kind.name+' · '+Math.round(near.arc-near.r);}
  }else if(!elZoneMk.hidden)elZoneMk.hidden=true;

  if(hurtA>.01){hurtA*=Math.exp(-5*dt);elHurt.style.opacity=(hurtA*.8).toFixed(3);}
  else if(hurtA>0){hurtA=0;elHurt.style.opacity=0;}
  if(dmgA>.01){dmgA*=Math.exp(-2.6*dt);elDmg.style.opacity=dmgA.toFixed(3);}
  else if(dmgA>0){dmgA=0;elDmg.style.opacity=0;}
  elFx.style.opacity=(ship.tf*.85).toFixed(3);
  elHeat.style.transform='scaleY('+heat.toFixed(3)+')';
  if(toastT>0){toastT-=dt;if(toastT<=0)elToast.hidden=true;}
  vitT-=dt;
  if(vitT<=0){
    vitT=.08;
    elBarShield.style.transform='scaleX('+(shield/SHIELD_MAX).toFixed(3)+')';
    elBarHull.style.transform='scaleX('+(hull/TUNE.hull).toFixed(3)+')';
    elBarDodge.style.transform='scaleX('+(1-dodge.cool/DODGE_COOL).toFixed(3)+')';
    elVitals.classList.toggle('low',hull<25);
    thrust.classList.toggle('hot',overheat>0);
    $('#rollL').classList.toggle('cool',dodge.cool>0);
    $('#rollR').classList.toggle('cool',dodge.cool>0);
    const tgOn=!!(camTarget&&camTarget.on);
    elTgt.classList.toggle('active',tgOn);
    const tgTxt=tgOn?'Cambiar':'Blanco';
    if(elTgtWord.textContent!==tgTxt)elTgtWord.textContent=tgTxt;
    const mTxt=String(missiles);
    if(elMissileN.textContent!==mTxt)elMissileN.textContent=mTxt;
    elMissile.classList.toggle('empty',missiles<=0);
    elMissileBar.style.transform='scaleX('+(missiles<TUNE.missiles?1-missileT/MISSILE_RELOAD:0).toFixed(3)+')';
    const rTxt=repairT>0?Math.ceil(repairT)+' s':repairCool>0?Math.ceil(repairCool)+' s':'Reparar';
    if(elRepairWord.textContent!==rTxt)elRepairWord.textContent=rTxt;
    elRepair.classList.toggle('active',repairT>0);
    elRepair.classList.toggle('cool',repairT<=0&&repairCool>0);
  }
}

/* ---------- Bucle ---------- */
let maxPR=Math.min(window.devicePixelRatio||1,2);
let pr=maxPR,last=performance.now(),ema=16,prT=0,slowT=0;
renderer.setPixelRatio(pr);
// Calidad automática: según el equipo. Teléfono flojo → Baja; teléfono → Media; computadora → Alta (Media si la placa es flojita)
function autoQuality(){
  const gpu=gpuName(),mobile=/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent||''),mem=navigator.deviceMemory||4,cores=navigator.hardwareConcurrency||4;
  const weakGpu=/Mali-4|Mali-T[0-7]|Adreno \(TM\) [2-5]\d\d|PowerVR|SGX|Intel\(R\) HD Graphics [2-5]|SwiftShader|llvmpipe/i.test(gpu);
  // teléfonos de gama alta de los últimos años (Adreno 7xx, Mali-G7xx, Immortalis, Apple): arrancan en Alta;
  // si después no llegan a 30 cuadros por segundo, la calidad automática baja sola
  const strongGpu=/Adreno \(TM\) [7-9]\d\d|Immortalis|Mali-G7\d\d|Mali-G[6-9]\d\b|Apple GPU|Xclipse/i.test(gpu);
  if(mobile)return weakGpu||mem<=3||cores<=4?'baja':strongGpu&&mem>=6?'alta':'media';
  return weakGpu||mem<=4?'media':'alta';
}
// Las fotos del terreno solo en Media y Alta: en Baja el grano sigue siendo el de siempre
function aplicarTexturaTerreno(){
  const on=GQ.name!=='baja'&&!!GU.uDet.value;
  for(const m of [ringMat,baseMat]){
    if(!!m.defines.CON_TEXTURA===on)continue;
    if(on)m.defines.CON_TEXTURA=1;else delete m.defines.CON_TEXTURA;
    m.needsUpdate=true;
  }
}
function applyQuality(){
  const want=settings.quality==='auto'?autoQ:settings.quality;
  const prev=GQ;
  GQ=QUALITY[want]||QUALITY.media;
  maxPR=Math.min(window.devicePixelRatio||1,GQ.pr);
  pr=maxPR;renderer.setPixelRatio(pr);renderer.setSize(gw,gh,false);ema=16;
  if(prev.ship!==GQ.ship){buildPlayerShip();restyleAllies();}
  const note=$('#qualityNote');
  if(note)note.textContent=settings.quality==='auto'?'Automática: en este equipo usa '+QUALITY[autoQ].label+'.':'Elegida a mano: '+GQ.label+'.';
  aplicarTexturaTerreno();
  aplicarCalidadMundo();
}
/* Lo que agregué estos días no respondía a la calidad: el juego baja resolución y después calidad cuando no
   llega a 30 cuadros, pero el relieve del mar, la escala de detalle y el alcance de la cámara lo ignoraban.
   En Baja el mar vuelve a ser plano —se ahorran tres cosenos por píxel de agua, y el mar ocupa media pantalla
   volando bajo— y el detalle lejano y la cámara se recortan. */
let lodTope=8,lejosTope=42000;
function aplicarCalidadMundo(){
  const q=GQ.name||'media';
  GU.uOla.value.x=q==='baja'?0:q==='media'?1.25:1.7;
  lodTope=q==='baja'?2:q==='media'?4:8;
  lejosTope=q==='baja'?16000:q==='media'?26000:42000;
  if(lodK>lodTope){lodK=lodTope;GU.uSinkA.value=Math.cos(3300*lodK/PLANET_R);GU.uSinkB.value=Math.cos(3100*lodK/PLANET_R);rings.forEach(r=>{r.cu=NaN;r.cv=NaN;});}
}
// Cuadros por segundo para los datos de uso: promedio y el peor segundo de cada minuto jugado
const perf={f:0,t:0,secF:0,secT:0,min:999,runF:0,runT:0};
/* ---------- Diagnóstico de rendimiento (con #diag en el enlace) ----------
   No puedo medir el dibujo en el contenedor donde trabajo: ni con requestAnimationFrame (demasiado ruido) ni
   midiendo render() (WebGL es asincrónico y da 0,2 ms para todo). Así que el que mide es el teléfono.
   Esto prueba una configuración a la vez, 6 segundos cada una, y muestra los cuadros por segundo de cada
   paso. La que suba mucho señala al culpable. Cuesta nada cuando no está prendido. */
const DIAG=location.hash.includes('diag');
const DIAG_PASOS=[
  ['todo como está',        ()=>{}],
  ['sin relieve del mar',   ()=>{GU.uOla.value.x=0;}],   // después de applyQuality, para que gane
  ['detalle sin agrandar',  ()=>{diagLod=1;}],
  ['cámara corta (14 km)',  ()=>{diagCam=true;}],
  ['sin construcciones',    ()=>{if(hitos)hitos.malla.visible=false;}],
  ['sin texturas (calidad baja)',()=>{settings.quality='baja';applyQuality();}]
];
let diagI=-1,diagT=0,diagF=0,diagDt=0,diagRes=[],diagLod=0,diagCam=false,diagCaja=null;
function diagReset(){
  diagLod=0;diagCam=false;settings.quality='auto';applyQuality();
  if(hitos)hitos.malla.visible=true;
}
function diagStep(raw){
  if(!DIAG||!run.live)return;
  if(!diagCaja){
    diagCaja=document.createElement('div');
    diagCaja.style.cssText='position:fixed;left:8px;top:8px;z-index:99;background:#000c;color:#fff;font:11px/1.45 monospace;padding:7px 9px;border:1px solid #fff4;white-space:pre;pointer-events:none;max-width:70vw';
    (document.getElementById('game')||document.body).appendChild(diagCaja);
  }
  diagT+=raw;diagF++;
  if(diagI<0||diagT>6){
    if(diagI>=0)diagRes.push(DIAG_PASOS[diagI][0]+': '+Math.round(diagF/Math.max(diagT,.001))+' cps');
    diagI++;diagT=0;diagF=0;
    if(diagI<DIAG_PASOS.length){diagReset();DIAG_PASOS[diagI][1]();}
    else{diagI=DIAG_PASOS.length-1;diagT=-1e6;}   // terminó: queda la tabla
  }
  diagCaja.textContent='DIAGNÓSTICO'+(diagI<DIAG_PASOS.length&&diagT>=0?'  (midiendo: '+DIAG_PASOS[diagI][0]+')':'  (listo)')+'\n'+
    diagRes.join('\n')+(diagRes.length?'':'\nvolá normal, 6 s por paso');
}
function perfReset(){perf.f=perf.t=perf.secF=perf.secT=perf.runF=perf.runT=0;perf.min=999;}
function perfStep(raw){
  if(DIAG)diagStep(raw);
  perf.f++;perf.t+=raw;perf.runF++;perf.runT+=raw;perf.secF++;perf.secT+=raw;
  if(perf.secT>=1){perf.min=Math.min(perf.min,perf.secF/perf.secT);perf.secF=perf.secT=0;}
  if(perf.t>=60){
    stats.track('rendimiento',{calidad:GQ.name,fps_prom:Math.round(perf.f/perf.t),fps_min:Math.round(perf.min),resolucion:pr,enemigos:enemies.length,pantalla:gw+'x'+gh});
    perf.f=perf.t=0;perf.min=999;
  }
}
function gpuName(){
  try{const gl=renderer.getContext(),x=gl.getExtension('WEBGL_debug_renderer_info');return String(gl.getParameter(x?x.UNMASKED_RENDERER_WEBGL:gl.RENDERER)).slice(0,120);}catch(e){return '';}
}
function frame(now){
  requestAnimationFrame(frame);
  const raw=(now-last)/1000;last=now;
  if(document.hidden)return;
  const dt=clamp(raw,.001,.05);
  stepPad(); // también en pausa: Start la abre y la cierra
  if(!sheetOpen()&&!overlayOpen()){
    ship.t+=dt;
    readInput(dt);
    if(dead>0){dead-=dt;if(dead<=0){if(run.over==='derrota'){dead=1e9;showEnd('derrota');}else respawn();}}
    else{stepFlight(dt);groundCheck(dt);}
    if(inv>0){inv-=dt;if(dead<=0)shipGroup.visible=inv<=0||Math.floor(inv*12)%2===0;}
    stepCombat(dt);
    stepZones(dt);
    stepRun(dt);
    threat.lock=0;
    stepEnemies(dt);
    stepAllies(dt);
    stepRadio(dt);
    stepBolts(dt);
    stepMissiles(dt);
    stepEnemyMissiles(dt);
    stepEnemyBolts(dt);
    stepDrops(dt);
    stepRocks(dt);
    stepParticles(dt);
    stepSmoke(dt);
    FX.step(dt,canvas.height*.9);
    stepTrails(dt);
    stepTerrain(false);
    stepBatalla(dt);        // tres bandos peleando entre sí (modo Batalla campal)
    stepChoqueHitos();      // las construcciones de los hitos paran la nave
    pasarHora(dt);          // el Sol se corre: en 40 minutos el planeta da una vuelta entera
    ajustarCamara();        // el plano lejano sigue al horizonte, que crece con la altura
    stepCamera(dt,ship.t);
  if(PRUEBA_FLOTA){if(!pruebaFlota)pruebaFlota=iniciarPruebaFlota(scene,PRUEBA_FLOTA,naveTextura(T));pruebaFlota.actualizar(dt,camera,ship.pos,ship.q,U);}
  if(navesActivas()){
    navePropia.pos.copy(ship.pos);navePropia.quat.copy(ship.q);navePropia.visible=dead<=0;
    navePropia.dano=dead>0?0:1-hull/TUNE.hull;
    navePropia.disparados=Math.max(0,misilesColgados()-missiles); // los misiles colgados se van gastando
    navesMandosJugador();
    naves.danos.liviano=GQ.name==='baja'; // gráficos bajos: la mitad de humo y fuego
    naves.actualizar(dt,camera);
  }
    updateShadow();
    stepDust();
    updateHud(dt);
    updateCombatHud(dt);
    updateAllyHud();
    updateThreat(dt);
    sfxEngine();
    if(run.live&&raw<.5)perfStep(raw);
  }
  renderer.render(scene,camera);
  stepVitrina(dt);
  // Si el teléfono no da abasto, baja la resolución en vez de trabar el vuelo
  ema+=(raw*1000-ema)*.06;prT+=raw;
  if(prT>1.4){prT=0;if(ema>25&&pr>1){pr=Math.max(1,pr-.25);renderer.setPixelRatio(pr);renderer.setSize(gw,gh,false);ema=16;}}
  // en automático, si ya bajó la resolución al mínimo y sigue lento 10 segundos, baja un escalón de calidad
  if(settings.quality==='auto'&&pr<=1&&ema>30&&autoQ!=='baja'){slowT+=raw;if(slowT>10){slowT=0;autoQ=autoQ==='alta'?'media':'baja';applyQuality();stats.track('calidad_auto',{nueva:autoQ});}}
  else slowT=Math.max(0,slowT-raw*.5);
}

document.addEventListener('visibilitychange',()=>{
  if(document.hidden){releaseAll();dropKeys();if(sfx.ctx&&sfx.ctx.state==='running')sfx.ctx.suspend();}
  else{last=performance.now();if(sfx.ctx&&!sheetOpen()&&!overlayOpen())sfx.ctx.resume();if(unlocked)requestWake();}
});

function boot(data){
  const t0=performance.now();
  buildPlanet();
  buildZones();
  const buildMs=performance.now()-t0;
  try{
    const d=data&&data.ship;
    if(d&&d.world==='esfera'&&Array.isArray(d.pos)&&Array.isArray(d.q)){
      ship.pos.fromArray(d.pos);ship.q.fromArray(d.q);ship.throttle=clamp(+d.throttle||TUNE.cruise,TUNE.throttleMin,1);ship.rocks=d.rocks|0;
      U.copy(ship.pos).normalize();
      fwd.set(0,0,-1).applyQuaternion(ship.q);right.set(1,0,0).applyQuaternion(ship.q);up.set(0,1,0).applyQuaternion(ship.q);
      ship.speed=ship.throttle*TUNE.vmax;ship.vel.copy(fwd).multiplyScalar(ship.speed);
      camFwd.copy(fwd);camUp.copy(up);
      const top=PLANET_R+clearance(U,fwd);
      if(ship.pos.length()<top+40)ship.pos.setLength(top+75);
    }
  }catch(e){}
  shipGroup.position.copy(ship.pos);shipGroup.quaternion.copy(ship.q);
  stepTerrain(true);
  try{if(window.claude&&window.claude.hot&&window.claude.hot.snapshot)window.claude.hot.snapshot(()=>({ship:{world:'esfera',pos:ship.pos.toArray(),q:ship.q.toArray(),throttle:ship.throttle,rocks:ship.rocks}}));}catch(e){}
  $('#loading').hidden=true;
  autoQ=autoQuality();applyQuality();
  // Las texturas del mundo llegan después y se encienden solas: el juego no espera por ellas
  cargarTexturas(T,tex=>{
    if(tex.suelo&&tex.roca){
      afinar(tex.suelo,renderer);afinar(tex.roca,renderer);
      GU.uDet.value=tex.suelo;GU.uRoca.value=tex.roca;aplicarTexturaTerreno();
    }
    ponerCieloNocturno(tex.cielo);
  });
  // La intro de la productora va antes del menú, una sola vez por sesión
  if(window.__sinIntro||settings.intro===false)openMenu();
  else runIntro({root:document,sound:settings.sound!==false,unlock,done:info=>{stats.track('intro',info);openMenu();}});
  // Primer dato de uso: con qué equipo se juega y de dónde vino el jugador
  const ini={calidad:GQ.name,calidad_elegida:settings.quality,primera_vez:stats.firstTime,gpu:gpuName(),dpr:window.devicePixelRatio||1,memoria_gb:navigator.deviceMemory,nucleos:navigator.hardwareConcurrency,idioma:navigator.language,carga_ms:Math.round(buildMs),resolucion:pr};
  try{ini.$referrer=document.referrer||'$direct';ini.$referring_domain=document.referrer?new URL(document.referrer).hostname:'$direct';}catch(e){}
  try{const q=new URLSearchParams(location.search);['utm_source','utm_medium','utm_campaign'].forEach(k=>{if(q.get(k))ini[k]=q.get(k);});}catch(e){}
  stats.track('sesion_inicio',ini);
  window.addEventListener('pagehide',()=>{endRunStats('cierre');stats.track('sesion_fin',{duracion_s:stats.sessionSecs(),partidas:run.count});stats.flush(true);});
  window.DeltaUno={renderer,ship,input,settings,TUNE,FIJADO,FICHAS,GRAVEDAD,vitrina:()=>vitrina,fijable:e=>fijable(e),tgtBestForTest:()=>tgtBest(),launchMissileForTest:t=>launchMissile(t),ENEMY_DEF,DIFF,rocks,activeRocks,rings,chart,chartDir,straighten,terrain,heightAt,S,BIOMES,PLANET_R,CEIL:{CEIL_WARN,CEIL_PUSH,CEIL_MAX},buildMs,flags:()=>({dead,inv,warning,sueloCerca,thinWarn}),
    zones,groups,enemies,lost,drops,DROP_KIND,damage,spawnDrop,dodge,tryDodge,rockets,lockCancel,AIM,seenVel,ZONE_KIND,eBolts,boltHitsShip,
    tgt:()=>camTarget,camBlend:()=>camBlend,camera,
    binds,turbo,inputDev:()=>inputDev,stats,perf,endRunStats,quality:()=>GQ,autoQ:()=>autoQ,FX,explodeForTest:(p,r)=>explode(p,r),sfx,NAVES,REGIONES,regionAt,GU,viaLactea,LUGARES,CONEXIONES,ITINERARIOS,hitos:()=>hitos,SUN,SUN_BASE,ponerHora,horaActual,horaParaLuz,DIA_S,horaCorre:()=>horaCorre,toasts:()=>toastLog.slice(),TERMICA,termica:()=>termSuave,calor:()=>heat,lod:()=>lodK,margenImpacto,batalla:()=>batalla,BANDOS_BATALLA,golpesBat:()=>batGolpes.slice(),BATALLA_TAMANOS,batallaTamano,explosionAForTest:(p)=>nivelExplosion(p),camaraFar:()=>camera.far,camaraNear:()=>camera.near,camaraObj:()=>camera,setCalidad:v=>{settings.quality=v;applyQuality();},ola:()=>GU.uOla.value,naves:()=>naves,navePropia:()=>navePropia,applyQuality,buildPlayerShip,shieldFx,shipMesh:()=>shipMesh,muzzleL,flames,mis,allies,radio,MISIONES,REPARTO,misCourse,progress,openBrief,histObjective,crossedRing,SECTOR_OUT,RADIO_GAP,eMsl,EM,threat,lineOfSight,TOWER_H,camFwd,hitEnemyForTest:e=>hitEnemy(e,e.pos,99),setInv:v=>{inv=v;},setMissiles:n=>{missiles=n;},startRun,run,openMenu,showEnd,carrier:()=>carrier,course,RING_N,records,MODES,DIFF,ENEMY_DEF,GROUP_T,makeGroup,roamZone,waveZone,carrierZone,overlayOpen,lives:()=>run.lives,
    vit:()=>({hull,shield,heat,overheat,score,record,combo,curZone:curZone&&zones.indexOf(curZone),target:!!target,fov:camera.fov,missiles,missileT,lockOn,lockP,hasLock:!!lockTarget,repairT,repairCool})};
  last=performance.now();
  requestAnimationFrame(frame);
}
function start(data){
  syncSheet();showThrust();layout();
  if(window.ResizeObserver)new ResizeObserver(layout).observe(stage);
  window.addEventListener('resize',layout);
  window.addEventListener('orientationchange',layout);
  setTimeout(()=>boot(data),30); // deja pintar el aviso antes de calcular el planeta
}
const hot=window.claude&&window.claude.hot;
if(hot&&hot.ready)hot.ready(start);else start((hot&&hot.data)||{});
})();
