/* =============================================================================
   DISEÑA LA CASA CON IA  (sólo administradores y asesores)
   -----------------------------------------------------------------------------
   El asesor escribe en palabras lo que quiere el cliente; la Edge Function
   laureles-ia (Supabase) se lo pasa a Claude con la ficha REAL del lote y
   devuelve bloques en metros. Aquí se validan contra la envolvente y el 30 %
   —las cuentas las hace este archivo, no la IA— y se dibujan en el relieve 3D
   con el mismo motor que la Casa 30JB.

   La propuesta se guarda en Supabase (laureles_ia_casas) y analisis.js la
   lleva a la planta, el isométrico, la sombra, la tabla de áreas y el PDF.
   La llave de Anthropic vive en Supabase como secreto; esta página sólo manda
   la sesión del administrador.
   ============================================================================= */
(function(){
"use strict";
const R3D = window.__R3D;
if(!R3D || typeof window.pintarFicha!=="function") return;

const REF_W = 22.4, REF_D = 28.4;                 /* marco de referencia de CASA30 */
/* NORMA DE LAURELES (propiedad horizontal): un solo piso sobre el acceso; la
   casa entera, con su parapeto, no pasa de 6,00 m; donde el lote baja en
   ladera puede haber un piso inferior semienterrado, nunca pisos en altura. */
const ALTURA_MAX = 6.00, PARAPETO_M = 0.35, ALTO_MAX = ALTURA_MAX - PARAPETO_M, ALTO_INF = 3.00;
const idioma = ()=>{ try{ return window.ANALISIS && ANALISIS.lang ? ANALISIS.lang() : "es"; }catch(e){ return "es"; } };
const tt = (es,en,fr)=>{ const l=idioma(); return l==="en"?(en||es):l==="fr"?(fr||en||es):es; };
const esc = s=>String(s==null?"":s).replace(/[<>&"]/g, c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;"}[c]));
const ent = n=>Math.round(n).toLocaleString("es-CO");
const dec1 = n=>(Math.round(n*10)/10).toLocaleString("es-CO",{minimumFractionDigits:1,maximumFractionDigits:1});
const dec2 = n=>(Math.round(n*100)/100).toLocaleString("es-CO",{minimumFractionDigits:2,maximumFractionDigits:2});

/* ------------------------------ estilos ------------------------------- */
const est = document.createElement("style");
est.textContent =
 ".ficha .ff .anlBtn.ia{background:#7A5A23;border-color:#7A5A23}"+
 ".ficha .ff .anlBtn.ia:hover{background:#94702E}"+
 ".iaPanel{position:absolute;left:16px;bottom:118px;z-index:6;width:360px;max-width:calc(100% - 32px);"+
 "max-height:min(70vh,640px);display:flex;flex-direction:column;background:var(--surface,#FFFDF6);"+
 "border:1px solid var(--line);border-radius:var(--r-sm,10px);box-shadow:var(--shadow-md,0 8px 28px rgba(0,0,0,.18));"+
 "font-size:12.5px;color:var(--ink-2)}"+
 ".iaPanel[hidden]{display:none}"+
 ".iaPanel .cab{display:flex;align-items:center;gap:8px;padding:9px 12px;border-bottom:1px solid var(--line)}"+
 ".iaPanel .cab b{font-size:12.5px;letter-spacing:.04em;text-transform:uppercase;color:var(--forest)}"+
 ".iaPanel .cab .lote{margin-left:auto;color:var(--muted);font-size:11.5px}"+
 ".iaPanel .cab button{border:0;background:transparent;font-size:18px;line-height:1;cursor:pointer;color:var(--muted);padding:0 2px}"+
 ".iaPanel .hilo{flex:1;overflow:auto;padding:10px 12px;display:flex;flex-direction:column;gap:8px}"+
 ".iaPanel .m{max-width:92%;padding:8px 10px;border-radius:10px;line-height:1.45;white-space:pre-wrap}"+
 ".iaPanel .m.yo{align-self:flex-end;background:var(--forest);color:#F4F2EA;border-bottom-right-radius:3px}"+
 ".iaPanel .m.ia{align-self:flex-start;background:var(--surface-2,#F1EFE6);border-bottom-left-radius:3px}"+
 ".iaPanel .m.err{align-self:stretch;background:#FBECE7;color:#7A2E1B;border:1px solid #E7BFB2}"+
 ".iaPanel .cifras{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:8px}"+
 ".iaPanel .cifras div{background:rgba(0,0,0,.04);border-radius:6px;padding:6px 8px}"+
 ".iaPanel .cifras b{display:block;font-size:14px;font-variant-numeric:tabular-nums}"+
 ".iaPanel .cifras small{color:var(--muted);font-size:10.5px;text-transform:uppercase;letter-spacing:.04em}"+
 ".iaPanel .cifras .mal b{color:#A3341C}"+
 ".iaPanel .cifras .bien b{color:#2F6B3C}"+
 ".iaPanel .adv{margin:6px 0 0;padding-left:16px;color:#7A5A23}"+
 ".iaPanel .chips{display:flex;flex-wrap:wrap;gap:5px;padding:0 12px 8px}"+
 ".iaPanel .chips button{border:1px solid var(--line);background:transparent;border-radius:999px;padding:4px 9px;"+
 "font:inherit;font-size:11.5px;cursor:pointer;color:var(--ink-2)}"+
 ".iaPanel .chips button:hover{background:var(--surface-2,#F1EFE6)}"+
 ".iaPanel form{display:flex;gap:6px;padding:8px 12px;border-top:1px solid var(--line)}"+
 ".iaPanel textarea{flex:1;resize:none;height:54px;border:1px solid var(--line);border-radius:8px;padding:7px 9px;"+
 "font:inherit;font-size:12.5px;background:var(--surface,#fff);color:var(--ink)}"+
 ".iaPanel form button{border:0;background:#7A5A23;color:#F4F2EA;border-radius:8px;padding:0 14px;font:inherit;"+
 "font-weight:600;cursor:pointer}"+
 ".iaPanel form button:disabled{opacity:.55;cursor:wait}"+
 ".iaPanel .pie{padding:6px 12px 8px;color:var(--muted);font-size:10.5px;line-height:1.4}"+
 "@media (max-width:820px){.iaPanel{left:12px;right:12px;width:auto;max-width:none;bottom:120px;max-height:52vh}}";
document.head.appendChild(est);

/* ------------------------------ estado -------------------------------- */
let lote = null, historial = [], ocupado = false, conversacion = [];
const panel = document.createElement("div");
panel.className = "iaPanel"; panel.id = "iaPanel"; panel.hidden = true;
(document.querySelector(".stage")||document.querySelector("main")||document.body).appendChild(panel);

const CFGp = ()=>(typeof CFG!=="undefined" && CFG) || {};
const base = ()=>(CFGp().supabaseUrl||"").replace(/\/$/,"");

/* ------------------------- la ficha real del lote --------------------- */
function rumbo8(dx,dy){                     /* PX: x al oriente, y al sur */
  const b = (Math.atan2(dx,-dy)*180/Math.PI+360)%360;
  const d = ["norte","nororiente","oriente","suroriente","sur","suroccidente","occidente","noroccidente"];
  return d[Math.round(b/45)%8]+" ("+Math.round(b)+"°)";
}
function fichaReal(n){
  const F = ((typeof LAURELES!=="undefined" && LAURELES.lotes && LAURELES.lotes.features)||[]).find(f=>f.properties.lote===n);
  const p = F ? F.properties : null;
  const A = (window.__IMPL||{})[String(n)];
  if(!p || !A || !A.k || !A.k.o) return null;
  /* La IA trabaja con la envolvente MÁS GRANDE que cupo en el lote (la del
     tipo de 316 m², 22,4 × 28,4 m, donde cabe), no con la del tamaño que esté
     escogido en el selector: con la de 200 m² la IA se quedaba sin sitio para
     lo que pedía el cliente. Se deja puesta en A.k mientras haya casa de IA,
     para que el 3D, la planta y el PDF hablen de la misma envolvente. */
  if(A.ks){
    let mejor=null, area=0;
    for(const k in A.ks){ const v=A.ks[k]; if(!v||!v.o) continue; const a=v.L*(v.Dc||v.A||0); if(a>area){area=a; mejor=v;} }
    if(mejor && mejor!==A.k){ if(!A._kAntes) A._kAntes=A.k; A.k=mejor; A.env=+Object.keys(A.ks).find(k=>A.ks[k]===mejor)||A.env; }
  }
  const K = A.k;
  const ut = p.area_util_m2;
  return {
    lote: n,
    area_util_m2: ut,
    construible_30pct_m2: Math.round(0.30*ut),
    envolvente_m: { L: K.L, Dc: K.Dc||REF_D, nota:"rectángulo que cupo tras los aislamientos; v=0 hacia la vía" },
    rumbo_eje_u_ancho: rumbo8(K.ux[0],K.ux[1]),
    rumbo_eje_v_fondo: rumbo8(K.uv[0],K.uv[1]),
    vista_hacia: p.vista_hacia || "NO_DISPONIBLE",
    pendiente: A.pend || (p.pendiente_pct!=null ? p.pendiente_pct+" %" : "NO_DISPONIBLE"),
    desnivel_m: p.desnivel_m,
    cotas_msnm: A.cota || null,
    cota_acceso_msnm: K.z,
    frente_m: p.frente_m, fondo_m: p.fondo_m, esquina: !!p.esquina,
    implantacion: K.mod==="2p" ? "dos niveles escalonados ladera abajo" : "una plataforma",
    /* norma de la PH: un solo piso hacia arriba, 6 m con parapeto; el piso
       inferior sólo donde el análisis ya implanta dos niveles ladera abajo */
    altura_maxima_m: ALTURA_MAX,
    permite_piso_inferior: !!(K.mod==="2p" && K.zm!=null),
    cota_piso_inferior_msnm: (K.mod==="2p" && K.zm!=null) ? K.zm : null,
    banqueo: { corte_m3: K.co, lleno_m3: K.ll }
  };
}

/* ------------------------- validar y convertir ------------------------ */
function validar(cfg, f){
  const L = f.envolvente_m.L, D = f.envolvente_m.Dc, cap = f.construible_30pct_m2;
  const adv = [];
  const bl = [];
  (cfg.bloques||[]).slice(0,14).forEach(b=>{
    let u0=+b.u0,u1=+b.u1,v0=+b.v0,v1=+b.v1;
    if(!isFinite(u0+u1+v0+v1)) return;
    if(u0>u1)[u0,u1]=[u1,u0]; if(v0>v1)[v0,v1]=[v1,v0];
    const c=[Math.max(0,Math.min(L,u0)),Math.max(0,Math.min(L,u1)),Math.max(0,Math.min(D,v0)),Math.max(0,Math.min(D,v1))];
    if(Math.abs(c[0]-u0)>0.05||Math.abs(c[1]-u1)>0.05||Math.abs(c[2]-v0)>0.05||Math.abs(c[3]-v1)>0.05)
      adv.push(tt("«"+b.nombre+"» se recortó a la envolvente de "+dec1(L)+" × "+dec1(D)+" m.",
                  "“"+b.nombre+"” was clipped to the "+dec1(L)+" × "+dec1(D)+" m envelope."));
    [u0,u1,v0,v1]=c;
    if(u1-u0<0.5||v1-v0<0.5) return;
    const cls = ["muro","porche","patio","deck","piscina"].indexOf(b.clase)>=0 ? b.clase : "muro";
    const nv = +b.nivel;
    if(nv>=2){ adv.push(tt("«"+b.nombre+"» venía como piso alto y se quitó: en Laureles las casas son de un piso hacia arriba.",
                           "“"+b.nombre+"” came as an upper floor and was removed: Laureles houses are single-storey upwards.")); return; }
    let nivel = nv===-1 ? -1 : 1;
    if(nivel===-1 && !f.permite_piso_inferior){ adv.push(tt("«"+b.nombre+"» venía en piso inferior y se quitó: este lote no arranca en ladera, no admite piso inferior.",
                           "“"+b.nombre+"” came as a lower floor and was removed: this lot does not allow one.")); return; }
    if(nivel===-1 && cls!=="muro") nivel = 1;
    let alto = +b.alto; if(!isFinite(alto)||alto<=0) alto = cls==="muro"?3.4:cls==="porche"?3.2:0;
    if(cls==="muro"||cls==="porche"){
      if(alto>ALTO_MAX+0.01) adv.push(tt("«"+b.nombre+"» pedía "+dec1(alto)+" m y se bajó a "+dec2(ALTO_MAX)+" m: con el parapeto de "+dec2(PARAPETO_M)+" m la casa no pasa de "+dec2(ALTURA_MAX)+" m.",
                                      "“"+b.nombre+"” asked "+dec1(alto)+" m and was lowered to "+dec1(ALTO_MAX)+" m (6 m cap with parapet)."));
      alto=Math.min(ALTO_MAX,Math.max(2.4,alto));
    }
    if(nivel===-1) alto=ALTO_INF;
    bl.push({nombre:String(b.nombre||cls).slice(0,40),u0,v0,u1,v1,alto,clase:cls,nivel});
  });
  /* el piso inferior va debajo de algo del nivel de acceso (casa, cubierto o terraza) */
  bl.filter(b=>b.nivel===-1).forEach(b=>{
    const cu=(b.u0+b.u1)/2, cv=(b.v0+b.v1)/2;
    if(!bl.some(x=>x.nivel===1&&x.clase!=="piscina"&&cu>=x.u0&&cu<=x.u1&&cv>=x.v0&&cv<=x.v1))
      adv.push(tt("«"+b.nombre+"» (piso inferior) no queda debajo de la casa ni de una terraza.",
                  "“"+b.nombre+"” (lower floor) is not under the house or a terrace."));
  });
  /* traslapes en cada nivel (aviso, no veto: el volumen se dibuja igual) */
  const pares = [];
  [1,-1].forEach(nv=>{ const g=bl.filter(b=>b.nivel===nv && b.clase!=="patio" && b.clase!=="deck");
    for(let i=0;i<g.length;i++) for(let j=i+1;j<g.length;j++) pares.push([g[i],g[j]]); });
  for(const [a,b] of pares){
    const w=Math.min(a.u1,b.u1)-Math.max(a.u0,b.u0), h=Math.min(a.v1,b.v1)-Math.max(a.v0,b.v0);
    if(w>0.3&&h>0.3) adv.push(tt("«"+a.nombre+"» y «"+b.nombre+"» se traslapan "+dec1(w*h)+" m².",
                                 "“"+a.nombre+"” and “"+b.nombre+"” overlap by "+dec1(w*h)+" m²."));
  }
  /* zonificación: piscina, deck y social al fondo; carport hacia la vía */
  bl.forEach(b=>{
    const vc=(b.v0+b.v1)/2;
    if((b.clase==="piscina"||b.clase==="deck") && vc < D/2)
      adv.push(tt("«"+b.nombre+"» quedó hacia la vía; pídele que la lleve al fondo del lote.",
                  "“"+b.nombre+"” sits towards the road; ask it to move it to the back."));
    if(b.clase==="porche" && /carport|parq|garaje|garage/i.test(b.nombre) && b.v0 > 8)
      adv.push(tt("«"+b.nombre+"» no está sobre la vía; el parqueadero va al frente.",
                  "“"+b.nombre+"” is not by the road; parking goes at the front."));
  });
  const area = b=>(b.u1-b.u0)*(b.v1-b.v0);
  if(!bl.some(b=>b.clase==="porche" && /carport|parq|garaje|garage/i.test(b.nombre)))
    adv.push(tt("La propuesta no trae garaje doble al frente; la norma de la PH lo pide junto al acceso.",
                "No double carport at the front; the community rules require it next to the entrance."));
  /* ---- los espacios de la planta esquemática: cada uno dentro de un bloque
     muro de su nivel; se recortan a él; se avisa de traslapes, de lo que
     quedó sin asignar y de medidas por debajo del mínimo ---- */
  const MIN = {alcoba_principal:[3.4,3.4], alcoba:[2.9,2.9], bano:[1.4,2.0], vestier:[1.4,1.8], cocina:[2.6,2.6],
               sala:[3.4,3.4], comedor:[3.0,3.0], estudio:[2.6,2.6], hall:[1.6,1.6], circulacion:[0.9,0.9],
               ropas:[1.4,1.4], deposito:[1.0,1.0], terraza_cubierta:[1.5,1.5]};
  const TIPOS = Object.keys(MIN);
  const muros = bl.filter(b=>b.clase==="muro");
  const esp = [];
  (cfg.espacios||[]).slice(0,26).forEach(e=>{
    let u0=+e.u0,u1=+e.u1,v0=+e.v0,v1=+e.v1;
    if(!isFinite(u0+u1+v0+v1)) return;
    if(u0>u1)[u0,u1]=[u1,u0]; if(v0>v1)[v0,v1]=[v1,v0];
    const nivel = +e.nivel===-1 ? -1 : +e.nivel>=2 ? 2 : 1;
    /* el bloque que más lo contiene */
    let mejor=null, ab=0;
    muros.filter(m=>m.nivel===nivel).forEach(m=>{
      const w=Math.min(u1,m.u1)-Math.max(u0,m.u0), h=Math.min(v1,m.v1)-Math.max(v0,m.v0);
      if(w>0&&h>0&&w*h>ab){ ab=w*h; mejor=m; }
    });
    if(!mejor){ adv.push(tt("«"+e.nombre+"» quedó fuera de todo bloque y se descartó.","“"+e.nombre+"” fell outside every block and was dropped.")); return; }
    const c=[Math.max(mejor.u0,u0),Math.min(mejor.u1,u1),Math.max(mejor.v0,v0),Math.min(mejor.v1,v1)];
    if(c[1]-c[0]<0.6||c[3]-c[2]<0.6) return;
    [u0,u1,v0,v1]=c;
    const tipo = TIPOS.indexOf(e.tipo)>=0 ? e.tipo : "deposito";
    const mn=MIN[tipo], w=u1-u0, h=v1-v0;
    if(Math.min(w,h)<Math.min(mn[0],mn[1])-0.05 || Math.max(w,h)<Math.max(mn[0],mn[1])-0.05)
      adv.push(tt("«"+e.nombre+"» mide "+dec1(w)+" × "+dec1(h)+" m, por debajo del mínimo ("+dec1(mn[0])+" × "+dec1(mn[1])+").",
                  "“"+e.nombre+"” is "+dec1(w)+" × "+dec1(h)+" m, under the minimum ("+dec1(mn[0])+" × "+dec1(mn[1])+")."));
    esp.push({nombre:String(e.nombre||tipo).slice(0,32), tipo, u0,v0,u1,v1, nivel, bloque:mejor.nombre, area:w*h});
    if(tipo==="deposito" && w*h>8)
      adv.push(tt("«"+e.nombre+"» mide "+ent(w*h)+" m²; un depósito de más de 8 m² es área desperdiciada. Pídele que lo reparta en las alcobas o que achique el bloque.",
                  "“"+e.nombre+"” is "+ent(w*h)+" m²; storage over 8 m² is wasted area."));
    if((tipo==="sala"||tipo==="comedor") && nivel===1 && (v0+v1)/2 < D*0.4)
      adv.push(tt("«"+e.nombre+"» quedó hacia la vía; la zona social y la fachada principal van hacia el fondo del lote.",
                  "“"+e.nombre+"” faces the road; the living area and main facade go to the back of the lot."));
  });
  /* traslapes entre espacios del mismo nivel */
  for(let i=0;i<esp.length;i++) for(let j=i+1;j<esp.length;j++){
    const a=esp[i], b=esp[j]; if(a.nivel!==b.nivel) continue;
    const w=Math.min(a.u1,b.u1)-Math.max(a.u0,b.u0), h=Math.min(a.v1,b.v1)-Math.max(a.v0,b.v0);
    if(w>0.2&&h>0.2) adv.push(tt("«"+a.nombre+"» y «"+b.nombre+"» se traslapan "+dec1(w*h)+" m².","“"+a.nombre+"” and “"+b.nombre+"” overlap by "+dec1(w*h)+" m²."));
  }
  /* lo que quedó sin asignar en cada bloque */
  muros.forEach(m=>{
    const sum=esp.filter(e=>e.bloque===m.nombre&&e.nivel===m.nivel).reduce((s,e)=>s+e.area,0);
    const libre=area(m)-sum;
    if(esp.length && libre>3) adv.push(tt("En «"+m.nombre+"» quedan "+ent(libre)+" m² sin asignar a ningún espacio.","“"+m.nombre+"” has "+ent(libre)+" m² not assigned to any room."));
  });
  const construida = bl.filter(b=>b.clase==="muro"||b.clase==="porche").reduce((s,b)=>s+area(b),0);
  const huella = bl.filter(b=>b.nivel===1&&(b.clase==="muro"||b.clase==="porche")).reduce((s,b)=>s+area(b),0);
  const piscina = bl.filter(b=>b.clase==="piscina").reduce((s,b)=>s+area(b),0);
  const inferior = bl.some(b=>b.nivel===-1);
  const pisos = inferior ? 2 : 1;
  const escU = L/REF_W, escV = D/REF_D;
  const ref = bl.map(b=>Object.assign({},b,{u0:b.u0/escU,u1:b.u1/escU,v0:b.v0/escV,v1:b.v1/escV}));
  return {bloques:bl, ref, espacios:esp, construida, huella, piscina, pisos, inferior, cap, excede:Math.max(0,construida-cap), adv};
}

function aplicar(n, val, conv){
  /* bloques: en el marco de referencia (para el 3D) · reales: en metros (para el informe) */
  window.__CASA_IA = { lote:n, bloques:val.ref, reales:val.bloques, espacios:val.espacios, construida:val.construida, huella:val.huella,
                       piscina:val.piscina, pisos:val.pisos, cap:val.cap, conversacion:(conv||[]).slice(-8) };
  if(!R3D.activo()){ const b=document.getElementById("b3d"); if(b) b.click(); }
  R3D.casa(n,null,null);
  pintarIncluir();
  /* si la ficha está abierta, que la tabla de áreas cuente la casa propuesta */
  try{ if(typeof pintarFicha==="function" && document.getElementById("ficha").classList.contains("on")) pintarFicha(n); }catch(e){}
}

/* ------------------------- guardar y recuperar ------------------------ */
async function cab(){
  const t = (typeof ROL!=="undefined") ? await ROL.token() : null;
  if(!t) return null;
  return { "apikey":CFGp().supabaseKey, "Authorization":"Bearer "+t, "Content-Type":"application/json", "Prefer":"return=representation" };
}
async function guardar(n, val, cfg, conv){
  try{
    const h = await cab(); if(!h || !base()) return;
    const r = await fetch(base()+"/rest/v1/laureles_ia_casas", { method:"POST", headers:h, body: JSON.stringify([{
      lote:n, correo:(typeof ROL!=="undefined"&&ROL.correo&&ROL.correo())||null,
      conversacion:conv.slice(-8), config:cfg, bloques:val.bloques, espacios:val.espacios,
      construida:Math.round(val.construida*10)/10, huella:Math.round(val.huella*10)/10,
      piscina:Math.round(val.piscina*10)/10, pisos:val.pisos, cap:val.cap }]) });
    const j=await r.json().catch(()=>null);
    if(!r.ok){ console.warn("ia.js: no se guardó:", (j&&j.message)||r.status); return; }
    if(j&&j[0]&&window.__CASA_IA&&String(window.__CASA_IA.lote)===String(n)){ window.__CASA_IA.id=j[0].id; delete window.__CASA_IA.render_url; window.__CASA_IA.en_analisis=false; pintarIncluir(); }
  }catch(e){ console.warn("ia.js: no se guardó:", e.message); }
}
/* la última propuesta guardada de este lote; null si no hay */
async function cargar(n){
  try{
    const h = await cab(); if(!h || !base()) return null;
    const r = await fetch(base()+"/rest/v1/laureles_ia_casas?lote=eq."+n+"&order=creado.desc&limit=1&select=*",
      { headers:{ "apikey":h.apikey, "Authorization":h.Authorization } });
    if(!r.ok) return null;
    const j = await r.json(); return (j && j[0]) || null;
  }catch(e){ return null; }
}
/* pone en el 3D y en el informe una propuesta guardada */
function reponer(n, fila){
  const f = fichaReal(n); if(!f || !fila || !Array.isArray(fila.bloques)) return false;
  const val = validar({bloques:fila.bloques, espacios:fila.espacios||(fila.config&&fila.config.espacios)||[]}, f);
  if(!val.bloques.length) return false;
  conversacion = Array.isArray(fila.conversacion) ? fila.conversacion.slice() : [];
  historial = []; (fila.config ? [ {rol:"usuario", texto:(conversacion.filter(m=>m.rol==="usuario").slice(-1)[0]||{}).texto||""}, {rol:"asistente", config:fila.config} ] : []).forEach(x=>historial.push(x));
  window.__CASA_IA = { lote:n, bloques:val.ref, reales:val.bloques, espacios:val.espacios, construida:val.construida, huella:val.huella,
                       piscina:val.piscina, pisos:val.pisos, cap:val.cap, conversacion:conversacion.slice(-8), guardada:fila.creado,
                       id:fila.id, render_url:fila.render_url||null, en_analisis: !!(fila.config && fila.config.en_analisis) };
  if(R3D.activo()) R3D.casa(n,null,null);
  pintarIncluir();
  return true;
}
function quitar(){
  if(window.__CASA_IA){
    const n=window.__CASA_IA.lote, A=(window.__IMPL||{})[String(n)];
    delete window.__CASA_IA;
    if(A && A._kAntes){ A.k=A._kAntes; delete A._kAntes; }
    if(R3D.activo()&&lote!=null) R3D.casa(lote,null,null);
  }
}
/* escoger un tipo de la barra o "Sin casa" descarta la casa de IA */
["ponerTipo","quitarCasa"].forEach(k=>{ const prev=R3D[k];
  if(typeof prev==="function") R3D[k]=function(){ delete window.__CASA_IA; return prev.apply(R3D,arguments); }; });

/* ------------------------------ la llamada ---------------------------- */
async function pedir(mensaje){
  const f = fichaReal(lote);
  if(!f) throw new Error(tt("Este lote se implanta en bancales; el configurador v1 sólo cubre lotes de una plataforma.",
                            "This lot is terraced; configurator v1 only covers single-platform lots."));
  const cuerpo = { lote, ficha:f, mensaje, historial:historial.slice(-6) };
  if(typeof window.__IA_PRUEBA==="function") return window.__IA_PRUEBA(cuerpo);   /* pruebas sin red */
  if(!base()||!CFGp().supabaseKey) throw new Error("Falta configurar Supabase en Ajustes.");
  const t = (typeof ROL!=="undefined") ? await ROL.token() : null;
  if(!t) throw new Error(tt("Hace falta una sesión de administrador.","An administrator session is required."));
  const r = await fetch(base()+"/functions/v1/laureles-ia", {
    method:"POST",
    headers:{ "apikey":CFGp().supabaseKey, "Authorization":"Bearer "+t, "Content-Type":"application/json" },
    body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(j.error || (r.status+" "+r.statusText));
  return j;
}

/* llamada a laureles-ia en otro modo: "mejorar" (reescribe la idea) o "incluir" (la marca para el análisis) */
async function llamarIA(cuerpo){
  if(typeof window.__IA_PRUEBA==="function") return window.__IA_PRUEBA(cuerpo);   /* pruebas sin red */
  if(!base()||!CFGp().supabaseKey) throw new Error("Falta configurar Supabase en Ajustes.");
  const t = (typeof ROL!=="undefined") ? await ROL.token() : null;
  if(!t) throw new Error(tt("Hace falta una sesión de administrador.","An administrator session is required."));
  const r = await fetch(base()+"/functions/v1/laureles-ia", { method:"POST",
    headers:{ "apikey":CFGp().supabaseKey, "Authorization":"Bearer "+t, "Content-Type":"application/json" },
    body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(j.error || (r.status+" "+r.statusText));
  return j;
}
/* "Mejorar idea con IA de Laureles": convierte lo que escribió el asesor en un
   encargo claro y completo, con los datos del lote y la norma de la PH */
async function mejorarIdea(){
  if(ocupado) return;
  const ta=panel.querySelector("#iaTxt"), bt=panel.querySelector("#iaMejorar");
  const txt=(ta.value||"").trim();
  if(!txt){ ta.placeholder=tt("Escribe primero la idea, aunque sea corta: «casa de 3 alcobas con piscina».","Write the idea first, even a short one."); ta.focus(); return; }
  const f=fichaReal(lote); if(!f) return;
  ocupado=true; bt.disabled=true; const antes=bt.textContent; bt.textContent=tt("Mejorando…","Improving…");
  try{
    const j=await llamarIA({ modo:"mejorar", lote, ficha:f, mensaje:txt });
    if(j.texto){ ta.value=String(j.texto).trim(); ta.focus(); ta.setSelectionRange(0,0); ta.scrollTop=0;
      burbuja("ia", tt("Mejoré la idea. Revísala, cámbiale lo que quieras y dale Proponer.","Idea improved. Review it, edit anything and press Propose.")); }
  }catch(e){ burbuja("err", e.message||String(e)); }
  finally{ ocupado=false; bt.disabled=false; bt.textContent=antes; }
}
/* incluir (o quitar) la propuesta en el Análisis del lote y su PDF */
async function incluirEnAnalisis(){
  const C=window.__CASA_IA;
  if(!C||String(C.lote)!==String(lote)){ burbuja("err", tt("Primero propón una casa.","Propose a house first.")); return; }
  if(!C.id){ burbuja("err", tt("La propuesta todavía se está guardando; intenta en un momento.","The proposal is still saving; try again shortly.")); return; }
  const bt=panel.querySelector("#iaIncluir"); if(bt) bt.disabled=true;
  const poner=!C.en_analisis;
  try{
    await llamarIA({ modo:"incluir", lote, casa_id:C.id, incluir:poner });
    C.en_analisis=poner; pintarIncluir();
    if(poner){
      burbuja("ia", tt("Quedó en el Análisis del lote: la casa, la imagen y lo que pidió el cliente. También sale en el PDF.",
                       "Added to the lot analysis and its PDF: the house, the image and the client's request."));
      try{ if(window.ANALISIS && ANALISIS.abrir) ANALISIS.abrir(lote); }catch(e){}
    } else burbuja("ia", tt("Se quitó del Análisis del lote.","Removed from the lot analysis."));
  }catch(e){ burbuja("err", e.message||String(e)); }
  finally{ if(bt) bt.disabled=false; }
}
function pintarIncluir(){
  const bt=panel.querySelector("#iaIncluir"); if(!bt) return;
  const C=window.__CASA_IA, hay=C&&String(C.lote)===String(lote);
  bt.hidden=!hay;
  bt.textContent = hay&&C.en_analisis ? tt("✓ En el análisis · quitar","✓ In the analysis · remove") : tt("Incluir en el análisis del lote","Add to the lot analysis");
}

/* La lista de volúmenes que va al render, sacada de los MISMOS bloques y
   espacios de la planta: así la foto y la planta cuentan la misma casa. */
function volumenesRender(C, f){
  const D = (f && f.envolvente_m && f.envolvente_m.Dc) || REF_D;
  const zona = b=>{ const vc=(b.v0+b.v1)/2; return vc < D*0.34 ? "front (towards the road)" : vc > D*0.55 ? "back (towards the garden)" : "middle"; };
  const usos = {sala:"living",comedor:"dining",cocina:"kitchen",alcoba_principal:"master bedroom",alcoba:"bedroom",bano:"bathroom",
    vestier:"walk-in closet",estudio:"study",ropas:"laundry",circulacion:"corridor",hall:"entrance hall",deposito:"storage",terraza_cubierta:"covered terrace"};
  return (C.reales||[]).map(b=>{
    const w=(b.u1-b.u0), h=(b.v1-b.v0);
    const esp=(C.espacios||[]).filter(e=>e.bloque===b.nombre && (e.nivel||1)===(b.nivel||1)).map(e=>usos[e.tipo]||e.tipo);
    const tipo = b.clase==="muro" ? (b.nivel===-1?"half-buried lower floor":"closed volume") :
                 b.clase==="porche" ? (/carport|garaj|parq/i.test(b.nombre)?"double carport pergola":"covered open structure") :
                 b.clase==="piscina" ? "pool" : b.clase==="deck" ? "wood deck" : "stone patio";
    return tipo+" «"+b.nombre+"», "+w.toFixed(1)+" × "+h.toFixed(1)+" m"+(b.clase==="muro"||b.clase==="porche"?", "+(b.alto||3.4).toFixed(1)+" m high":"")+
           ", at the "+zona(b)+(esp.length?", contains: "+Array.from(new Set(esp)).join(", "):"");
  }).slice(0,14);
}

/* ------------------------------ el render ----------------------------- */
async function renderizar(){
  if(ocupado) return;
  const C=window.__CASA_IA;
  if(!C||String(C.lote)!==String(lote)){ burbuja("err", tt("Primero propón una casa.","Propose a house first.")); return; }
  ocupado=true; const bt=panel.querySelector("#iaRender"); if(bt) bt.disabled=true;
  const esp=burbuja("ia", tt("Preparando la vista y pidiendo el render (20–40 s)…","Framing the view and requesting the render (20–40 s)…"));
  try{
    if(!R3D.activo()){ const b=document.getElementById("b3d"); if(b) b.click(); }
    R3D.exagerar(1); R3D.casa(lote,null,null);
    /* el cuadro abarca el lote, no sólo la casa: la distancia sale del fondo
       real del lote y el foco se corre hacia su centro, para que el render
       muestre cuánto terreno queda libre alrededor */
    const fz=fichaReal(lote)||{}, fondo=+fz.fondo_m||60, frente=+fz.frente_m||30;
    const dCam=Math.max(70, Math.min(190, Math.max(fondo, frente*1.6)*1.15));
    /* desde el fondo del lote y en diagonal: la norma de la PH pone la fachada
       principal, la zona social y la piscina hacia atrás, así que la foto se
       toma desde ahí para que coincida con la planta */
    if(!(R3D.enfocarCasa && R3D.enfocarCasa(lote, dCam, 0.46, 0.30, Math.PI+0.55))) R3D.irA(lote);
    await new Promise(r=>setTimeout(r,350));
    const img=R3D.capturar(1536);
    if(!img) throw new Error(tt("No se pudo capturar el 3D.","Could not capture the 3D view."));
    if(typeof window.__RENDER_PRUEBA==="function"){ const j=await window.__RENDER_PRUEBA(img); mostrarRender(j.url, esp); return; }
    if(!base()||!CFGp().supabaseKey) throw new Error("Falta configurar Supabase en Ajustes.");
    const t=(typeof ROL!=="undefined")?await ROL.token():null;
    if(!t) throw new Error(tt("Hace falta una sesión de administrador.","An administrator session is required."));
    const extra=(conversacion.filter(m=>m.rol==="usuario").map(m=>m.texto).join(" · ")).slice(0,500);
    /* lo que la captura no deja ver: el piso inferior queda enterrado en el 3D */
    const reales=C.reales||[], fr=fichaReal(lote)||{};
    fr.casa = { piso_inferior: reales.some(b=>b.nivel===-1),
                doble_altura: reales.some(b=>b.clase==="muro"&&b.nivel!==-1&&(b.alto||0)>=4.9),
                piscina: reales.some(b=>b.clase==="piscina"), carport: reales.some(b=>b.clase==="porche"),
                huella_m2: Math.round(C.huella||0), construida_m2: Math.round(C.construida||0),
                camara: "desde el fondo del lote, en diagonal, mirando hacia la vía",
                volumenes: volumenesRender(C, fr) };
    const r=await fetch(base()+"/functions/v1/laureles-render",{ method:"POST",
      headers:{ "apikey":CFGp().supabaseKey, "Authorization":"Bearer "+t, "Content-Type":"application/json" },
      body:JSON.stringify({ lote, casa_id:C.id||null, imagen:img, ficha:fr, extra }) });
    const j=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(j.error||(r.status+" "+r.statusText));
    mostrarRender(j.url, esp);
    if(window.__CASA_IA && !window.__CASA_IA.en_analisis)
      burbuja("ia", tt("¿Te gusta? Con «Incluir en el análisis del lote» queda en el análisis y en el PDF, con la imagen y lo que pidió el cliente.",
                       "Like it? “Add to the lot analysis” puts it in the analysis and the PDF, with the image and the client's request."));
    if(j.uso&&j.uso.cupo_dia){ const p=panel.querySelector(".pie"); if(p) p.textContent += " · "+tt("Renders hoy","Renders today")+": "+j.uso.hoy+"/"+j.uso.cupo_dia; }
  }catch(e){ esp.className="m err"; esp.textContent=e.message||String(e); }
  finally{ ocupado=false; if(bt) bt.disabled=false; }
}
function mostrarRender(url, esp){
  if(window.__CASA_IA) window.__CASA_IA.render_url=url;
  const d=esp||burbuja("ia","");
  d.className="m ia"; d.innerHTML='<a href="'+esc(url)+'" target="_blank" rel="noopener"><img src="'+esc(url)+'" alt="" style="display:block;width:100%;border-radius:8px"></a>'+
    '<div style="font-size:10.5px;color:var(--muted);margin-top:6px">'+tt("Imagen ilustrativa generada por IA a partir del volumen implantado; no es diseño aprobado. Con «Incluir en el análisis del lote» entra al análisis y al PDF.",
    "Illustrative AI image generated from the placed volume; not an approved design. “Add to the lot analysis” puts it in the analysis and the PDF.")+'</div>';
  const h=panel.querySelector("#iaHilo"); if(h) h.scrollTop=h.scrollHeight;
  try{ if(typeof pintarFicha==="function" && document.getElementById("ficha").classList.contains("on")) pintarFicha(lote); }catch(e){}
}

/* ------------------------------ el panel ------------------------------ */
function pintar(){
  panel.innerHTML =
    '<div class="cab"><b>'+tt("Diseña la casa con IA","Design the house with AI","Concevoir la maison avec l’IA")+'</b>'+
    '<span class="lote">'+tt("Lote","Lot","Lot")+' '+lote+'</span><button id="iaCerrar" aria-label="Cerrar">&times;</button></div>'+
    '<div class="hilo" id="iaHilo"></div>'+
    '<div class="chips" id="iaChips">'+
      ['Un piso, tres alcobas, sala con vista y piscina','Sala en doble altura, estudio mirando a la cordillera','Alcobas de huéspedes en el piso inferior, si el lote lo permite','Casa pequeña, sin piscina, carport doble','Hazla más pequeña']
        .map(c=>'<button type="button">'+c+'</button>').join('')+'</div>'+
    '<form id="iaForm"><textarea id="iaTxt" placeholder="'+tt("Describe la casa que quiere el cliente…","Describe the house the client wants…")+'"></textarea>'+
    '<button type="submit" id="iaEnviar">'+tt("Proponer","Propose","Proposer")+'</button></form>'+
    '<div class="chips" style="padding-top:0"><button type="button" id="iaMejorar" style="border-color:#7A5A23;color:#7A5A23;font-weight:600">'+tt("✦ Mejorar idea con IA de Laureles","✦ Improve idea with Laureles AI","✦ Améliorer l’idée")+'</button></div>'+
    '<div class="chips" style="padding-top:0"><button type="button" id="iaRender" style="background:#3E5A3A;color:#F4F2EA;border-color:#3E5A3A">'+tt("Ver cómo se vería (render IA)","See how it would look (AI render)","Voir le rendu IA")+'</button>'+
    '<button type="button" id="iaIncluir" hidden style="border-color:#3E5A3A;color:#3E5A3A;font-weight:600"></button></div>'+
    '<div class="pie">'+tt("Sólo asesores. Las áreas y el 30 % los calcula el motor del sitio, no la IA. La propuesta se guarda; con «Incluir en el análisis del lote» entra al análisis y al PDF.",
                            "Advisors only. Areas and the 30 % rule are computed by the site engine, not by the AI. The proposal is saved; “Add to the lot analysis” puts it in the analysis and the PDF.")+'</div>';
  panel.querySelector("#iaCerrar").onclick = cerrar;
  panel.querySelectorAll("#iaChips button").forEach(b=>b.onclick=()=>{ panel.querySelector("#iaTxt").value=b.textContent; enviar(); });
  panel.querySelector("#iaForm").onsubmit = e=>{ e.preventDefault(); enviar(); };
  panel.querySelector("#iaRender").onclick = renderizar;
  panel.querySelector("#iaMejorar").onclick = mejorarIdea;
  panel.querySelector("#iaIncluir").onclick = incluirEnAnalisis;
  pintarIncluir();
  if(window.__CASA_IA && String(window.__CASA_IA.lote)===String(lote) && window.__CASA_IA.render_url) mostrarRender(window.__CASA_IA.render_url);
  panel.querySelector("#iaTxt").onkeydown = e=>{ if(e.key==="Enter"&&!e.shiftKey){ e.preventDefault(); enviar(); } };
  const f = fichaReal(lote);
  if(f) burbuja("ia", tt("Lote "+lote+": "+ent(f.area_util_m2)+" m² útiles, hasta "+ent(f.construible_30pct_m2)+
      " m² construibles (30 %). La casa cabe en una envolvente de "+dec1(f.envolvente_m.L)+" × "+dec1(f.envolvente_m.Dc)+
      " m; pendiente "+f.pendiente+", vista hacia el "+f.vista_hacia+". Norma: un piso, hasta "+dec1(ALTURA_MAX)+" m"+
      (f.permite_piso_inferior?"; este lote admite piso inferior ladera abajo":"; este lote no admite piso inferior")+". Dime qué quiere el cliente.",
      "Lot "+lote+": "+ent(f.area_util_m2)+" m² usable, up to "+ent(f.construible_30pct_m2)+" m² buildable (30%). Envelope "+
      dec1(f.envolvente_m.L)+" × "+dec1(f.envolvente_m.Dc)+" m; slope "+f.pendiente+", view to the "+f.vista_hacia+". Tell me what the client wants."));
  else burbuja("err", tt("Este lote se implanta en bancales (como el 48, 65, 83, 84 y 86): el configurador v1 sólo cubre los 81 lotes de una plataforma.",
                         "This lot is terraced: configurator v1 only covers single-platform lots."));
}
function burbuja(clase, html, esHtml){
  const h = panel.querySelector("#iaHilo"); if(!h) return null;
  const d = document.createElement("div"); d.className="m "+clase;
  if(esHtml) d.innerHTML=html; else d.textContent=html;
  h.appendChild(d); h.scrollTop=h.scrollHeight; return d;
}
function tarjeta(val, cfg){
  const mal = val.excede>0;
  let h = '<div>'+esc(cfg.resumen||"")+'</div>'+
    '<div class="cifras">'+
      '<div class="'+(mal?"mal":"bien")+'"><b>'+ent(val.construida)+' m²</b><small>'+tt("construidos","built")+'</small></div>'+
      '<div><b>'+ent(val.cap)+' m²</b><small>'+tt("tope 30 %","30 % cap")+'</small></div>'+
      '<div><b>'+(val.inferior?tt("1 + inf.","1 + lower"):"1")+(val.espacios&&val.espacios.length?' · '+val.espacios.length:'')+'</b><small>'+(val.espacios&&val.espacios.length?tt("pisos · espacios","floors · rooms"):tt("pisos","floors"))+(val.piscina?' · '+tt("piscina","pool")+' '+ent(val.piscina)+' m²':'')+'</small></div>'+
    '</div>';
  const adv = (cfg.advertencias||[]).map(String).concat(val.adv);
  if(mal) adv.unshift(tt("Excede el 30 % en "+ent(val.excede)+" m². Pídele que la reduzca.",
                         "Exceeds the 30 % cap by "+ent(val.excede)+" m². Ask it to reduce."));
  if(adv.length) h += '<ul class="adv">'+adv.map(a=>'<li>'+esc(a)+'</li>').join('')+'</ul>';
  return h;
}
async function enviar(){
  if(ocupado) return;
  const ta = panel.querySelector("#iaTxt"), bt = panel.querySelector("#iaEnviar");
  const txt = (ta.value||"").trim(); if(!txt) return;
  ocupado = true; bt.disabled = true; ta.value = "";
  burbuja("yo", txt);
  const esp = burbuja("ia", tt("Implantando…","Placing…","Implantation…"));
  try{
    const j = await pedir(txt);
    const cfg = j.config || {};
    if(Array.isArray(j.corregido) && j.corregido.length)
      cfg.advertencias = [tt("Se corrigió para cumplir la norma de la PH: "+j.corregido.join(" "),
                             "Fixed to meet the community rules: "+j.corregido.join(" "))].concat(cfg.advertencias||[]);
    if(Array.isArray(j.pendientes) && j.pendientes.length)
      cfg.advertencias = (cfg.advertencias||[]).concat(j.pendientes.filter(x=>!/depósito va hasta/.test(x)).map(x=>tt("Revisión del arquitecto: ","Architect review: ")+x));
    const f = fichaReal(lote);
    const val = validar(cfg, f);
    if(!val.bloques.length) throw new Error(tt("La respuesta no trajo bloques válidos.","The answer had no valid blocks."));
    historial.push({rol:"usuario", texto:txt}, {rol:"asistente", config:cfg});
    conversacion.push({rol:"usuario", texto:txt}, {rol:"asistente", texto:String(cfg.resumen||"")});
    aplicar(lote, val, conversacion);
    esp.innerHTML = tarjeta(val, cfg);
    guardar(lote, val, cfg, conversacion);
    if(j.uso && j.uso.cupo_dia) { const p=panel.querySelector(".pie"); if(p) p.textContent += " · "+tt("Consultas hoy","Today","Aujourd’hui")+": "+j.uso.hoy+"/"+j.uso.cupo_dia; }
  }catch(e){
    esp.className="m err"; esp.textContent = e.message || String(e);
  }finally{ ocupado=false; bt.disabled=false; ta.focus(); }
}
function abrir(n){
  if(!esC21()){ try{ avisar && avisar(tt("El diseño con IA es sólo para el equipo de Century 21.","AI design is for the Century 21 team only.")); }catch(e){} return; }
  if(lote!==n){ lote=n; historial=[]; conversacion=[]; }
  panel.hidden=false; pintar();
  /* si hay una propuesta guardada y todavía no está puesta, se recupera */
  if(!(window.__CASA_IA && String(window.__CASA_IA.lote)===String(n))){
    cargar(n).then(f=>{ if(f && lote===n && reponer(n,f)){
      const ult = (conversacion.filter(m=>m.rol==="asistente").slice(-1)[0]||{}).texto || "";
      burbuja("ia", tt("Propuesta guardada el "+new Date(f.creado).toLocaleString("es-CO")+(f.correo?" por "+f.correo:"")+". "+ult,
                       "Saved proposal from "+new Date(f.creado).toLocaleString("en")+". "+ult));
      if(f.render_url) mostrarRender(f.render_url);
    } });
  } else if(window.__CASA_IA.guardada){
    burbuja("ia", tt("Propuesta guardada el "+new Date(window.__CASA_IA.guardada).toLocaleString("es-CO")+".",
                     "Saved proposal from "+new Date(window.__CASA_IA.guardada).toLocaleString("en")+"."));
  }
  if(!R3D.activo()){ const b=document.getElementById("b3d"); if(b) b.click(); }
  setTimeout(()=>{ const t=panel.querySelector("#iaTxt"); if(t) t.focus(); }, 50);
}
function cerrar(){ panel.hidden=true; }

/* ------------------------- el botón en la ficha ----------------------- */
/* el diseño con IA es sólo para el equipo de Century 21 (canal c21); la
   función de Supabase lo exige igual, esto es para no mostrar el botón */
const esC21 = ()=>{ try{ const pf=ROL.perfil && ROL.perfil(); return !!(pf && pf.canal==="c21"); }catch(e){ return false; } };
let esperandoPerfil = false;
const prevPintar = window.pintarFicha;
window.pintarFicha = function(n){
  const r = prevPintar.apply(this, arguments);
  try{
    if(typeof ROL!=="undefined" && ROL.esVentas() && !esC21() && !(ROL.perfil && ROL.perfil()) && !esperandoPerfil && ROL.asegurarPerfil){
      /* el perfil (con su canal) todavía no ha llegado: se pide y se repinta */
      esperandoPerfil = true;
      ROL.asegurarPerfil().then(pf=>{ esperandoPerfil=false; if(pf && pf.canal==="c21"){ try{ pintarFicha(n); }catch(e){} } }).catch(()=>{ esperandoPerfil=false; });
    }
    if(typeof ROL!=="undefined" && ROL.esVentas() && esC21()){
      const ff = document.querySelector(".ficha .ff");
      const ancla = ff && ff.querySelector("#bAnl");
      if(ancla && !ff.querySelector("#bIA")){
        const b = document.createElement("button");
        b.className="anlBtn ia"; b.id="bIA"; b.type="button";
        b.textContent = tt("Diseña la casa con IA","Design the house with AI","Concevoir la maison avec l’IA");
        ancla.insertAdjacentElement("afterend", b);
        b.onclick = ()=>abrir(n);
        /* la propuesta guardada entra al informe aunque no se abra el panel */
        if(!(window.__CASA_IA && String(window.__CASA_IA.lote)===String(n)) && fichaReal(n))
          cargar(n).then(f=>{ if(f && reponer(n,f)){ b.textContent += " · "+tt("hay propuesta guardada","saved proposal","proposition enregistrée");
            try{ pintarFicha(n); }catch(e){} } });
      }
    }
    if(lote!=null && n!==lote && !panel.hidden){ lote=n; historial=[]; pintar(); }
  }catch(e){ console.warn("ia.js:", e); }
  return r;
};
const prevCerrar = window.cerrarFicha;
if(typeof prevCerrar==="function") window.cerrarFicha = function(){ const r=prevCerrar.apply(this,arguments); cerrar(); return r; };

window.__IA = { abrir, cerrar, validar, fichaReal, quitar };
})();
