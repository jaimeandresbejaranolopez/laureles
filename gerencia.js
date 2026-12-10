/* =============================================================================
   TABLERO GERENCIAL — gerencia y propietarios; cada cambio queda firmado con quién lo hizo.
   -----------------------------------------------------------------------------
   Reúne en una sola pantalla lo que hace falta para verificar el día a día:
   · inventario: disponibles, separados y vendidos, por canal (Promotora Laureles Campestre / C21);
   · cartera: precio pactado, forma de pago, lo recaudado y lo que falta, lote
     por lote, con las cuotas vencidas sin pagar;
   · recaudo mes a mes: lo programado contra lo recibido, y lo que se espera
     recibir hasta diciembre de este año y en los dos siguientes;
   · el día a día: movimientos de lotes, pagos registrados, visitas y alertas.

   De dónde sale cada número (nada se estima):
   · estados y negocios: laureles_lotes y laureles_negocios (lo que ya usa el mapa);
   · precio pactado y cronograma: laureles_planes (lo registra la gerencia aquí);
   · pagos recibidos: laureles_recaudos (lo registra la gerencia aquí; un pago no
     se edita, se anula con motivo y queda la huella).
   Si un negocio no tiene forma de pago registrada, el tablero lo dice
   (NO_DISPONIBLE) y no lo suma en las proyecciones.

   La base de datos decide quién ve esto: las tablas nuevas sólo responden a
   laureles_es_gerencia(). Una sesión de asesor recibe listas vacías.
   Usa del mapa (globales de index.html): LOTES, ETAPAS, S, precio, planPago,
   SEPARACION, cop, ROL, CFG, CANAL, ESTADOS, normEstado, avisar.
   ============================================================================= */
const GERENCIA = window.GERENCIA = (()=>{
  const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  const MEDIOS = {dinero:"Dinero", vehiculo:"Vehículo", cdt:"CDT", inmueble:"Inmueble", otro:"Otro"};
  const TIPO = {etapa:"Plan estándar", personalizado:"Personalizado", por_definir:"Por definir"};
  const LIM_INI = "2026-12", CUO_INI = "2027-01", FINAL = "2028-12";
  const C_REAL = "#1F7A4D", C_PROG = "#C7891F";        /* validados: CVD ΔE 12,2 · normal 22,8 */
  const SIN = "NO_DISPONIBLE";
  const E1_CUPO = 0.30;                                /* la etapa 1 es el 30 % del área vendible */
  const m2f = v => Math.round(v).toLocaleString("es-CO")+" m²";
  const esc = s => String(s==null?"":s).replace(/[<>&"]/g, c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;"}[c]));
  const num = s => { const n=Number(String(s==null?"":s).replace(/[^\d]/g,"")); return isFinite(n)?n:0; };
  const fmtN = n => n ? Math.round(n).toLocaleString("es-CO") : "";
  const mm = v => { const a=Math.abs(v); return (v<0?"−":"")+"$"+(a>=1e9?(a/1e9).toLocaleString("es-CO",{maximumFractionDigits:2})+" mil M":(a/1e6).toLocaleString("es-CO",{maximumFractionDigits:1})+" M"); };
  const mesDe = d => { const x=new Date(d); return x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0"); };
  const mesHoy = () => mesDe(Date.now());
  const sumaMes = (m,k) => { let [a,b]=m.split("-").map(Number); b+=k; a+=Math.floor((b-1)/12); b=((b-1)%12+12)%12+1; return a+"-"+String(b).padStart(2,"0"); };
  const mesTxt = m => { if(!/^\d{4}-\d{2}$/.test(m||"")) return "—"; const [a,b]=m.split("-"); return MESES[+b-1]+"-"+a.slice(2); };
  const mesLargo = m => { if(!/^\d{4}-\d{2}$/.test(m||"")) return "—"; const [a,b]=m.split("-"); return MESES[+b-1]+" "+a; };
  const fecha = d => d ? new Date(d).toLocaleDateString("es-CO",{day:"2-digit",month:"short",year:"numeric"}) : "—";
  const fechaHora = d => d ? new Date(d).toLocaleString("es-CO",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}) : "—";
  const dias = d => Math.floor((Date.now()-new Date(d).getTime())/86400000);
  const base = () => (CFG.supabaseUrl||"").replace(/\/$/,"");
  const fhA = d => d ? new Date(d).toLocaleString("es-CO",{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}) : "—";
  /* la marca de cada movimiento: quién puso o quitó la venta */
  function marcaMov(x){
    const quien = esc(x.registrado_por||x.correo||"sin nombre");
    if(x.estado==="disponible") return 'Quitó la venta: <b>'+quien+'</b>';
    return (x.cliente?esc(x.cliente)+' · ':'')+'Puso: <b>'+quien+'</b>';
  }
  function historialLote(n){
    const mv=(D.negocios||[]).filter(x=>x.lote===n).map(x=>({c:x.creado, h:(x.estado_anterior?esc(estadoTxt(normEstado(x.estado_anterior)))+' → ':'')+'<b>'+esc(estadoTxt(normEstado(x.estado)))+'</b>'+(x.canal&&CANAL[x.canal]?' · '+esc(CANAL[x.canal].corto):''), m:marcaMov(x)}));
    const pl=(D.hist||[]).filter(x=>x.lote===n).map(x=>({c:x.cuando, h:'Forma de pago modificada', m:'Modificó: <b>'+esc(x.quien||"sin nombre")+'</b>'}));
    const pg=(D.recaudos||[]).filter(x=>x.lote===n).flatMap(x=>{ const a=[{c:x.creado, h:'Pago registrado '+cop(x.valor), m:'Puso: <b>'+esc(x.registrado_por||"sin nombre")+'</b>'}];
      if(x.anulado) a.push({c:x.anulado_en||x.creado, h:'Pago anulado '+cop(x.valor)+(x.anulado_motivo?' · '+esc(x.anulado_motivo):''), m:'Quitó: <b>'+esc(x.anulado_por||"sin nombre")+'</b>'});
      if(x.verificado) a.push({c:x.verificado_en, h:'Pago verificado '+cop(x.valor), m:'Verificó: <b>'+esc(x.verificado_por||"")+'</b>'}); return a; });
    const dc=(D.docs||[]).filter(x=>x.ambito==="lote" && x.lote===n).flatMap(x=>{ const a=[{c:x.creado, h:'Documento cargado: '+esc(x.titulo)+' <span class="mut">('+esc(catTxt("lote",x.categoria))+')</span>', m:'Subió: <b>'+esc(x.subido_por||"sin nombre")+'</b>'}];
      if(x.retirado) a.push({c:x.retirado_en, h:'Documento retirado: '+esc(x.titulo)+(x.retirado_motivo?' · '+esc(x.retirado_motivo):''), m:'Retiró: <b>'+esc(x.retirado_por||"sin nombre")+'</b>'}); return a; });
    const sl=(D.sols||[]).filter(x=>x.lote===n).flatMap(x=>{ const a=[{c:x.creado, h:'Solicitud de separación para '+esc(x.cliente), m:'Solicitó: <b>'+esc(x.solicitado_por||"agente")+'</b>'}];
      if(x.estado!=="pendiente") a.push({c:x.resuelta_en, h:'Solicitud '+esc(x.estado)+(x.motivo?' · '+esc(x.motivo):''), m:({aprobada:"Aprobó",rechazada:"Rechazó",cancelada:"Canceló"}[x.estado]||"")+': <b>'+esc(x.resuelta_por||"")+'</b>'}); return a; });
    const t=mv.concat(pl,pg,dc,sl).filter(x=>x.c).sort((a,b)=>String(b.c).localeCompare(String(a.c)));
    return '<section class="gzSec"><h3>Historial del lote</h3><p class="gzSub">Todo lo que se puso o se quitó en este lote, con quién lo hizo. No se puede borrar.</p>'+
      (t.length?'<div class="gzLst">'+t.map(x=>'<div><span class="cu">'+fhA(x.c)+'</span><span class="tx">'+x.h+'<br><span class="mut">'+x.m+'</span></span></div>').join("")+'</div>':'<div class="gzMsg" style="padding:14px 0">Sin movimientos registrados.</div>')+'</section>';
  }
  const estadoTxt = e => e==="vendido" ? "Vendido" : e==="separado" ? "Separado" : "Disponible";
  const canalTxt = c => (CANAL[c] && CANAL[c].corto) || "Sin canal";
  const PENDIENTE = /^(por confirmar|por averiguar|en espera|)$/i;

  let raiz=null, tab="resumen", D=null, M=null, filtroC="todos", filtroE="todos", filtroP="todos", canalMes="todos", cargando=false, buscaC="";

  /* ------------------------------ datos ------------------------------ */
  async function pedir(ruta, t){
    const r = await fetch(base()+"/rest/v1/"+ruta, {headers:{"apikey":CFG.supabaseKey, "Authorization":"Bearer "+t}});
    if(!r.ok){ const j=await r.json().catch(()=>({})); throw new Error(j.message || (r.status+" "+r.statusText)); }
    return r.json();
  }
  async function escribir(ruta, metodo, cuerpo, extra){
    const t = await ROL.token(); if(!t) throw new Error("La sesión venció: vuelve a entrar como administrador.");
    const r = await fetch(base()+"/rest/v1/"+ruta, {method:metodo,
      headers:Object.assign({"apikey":CFG.supabaseKey, "Authorization":"Bearer "+t, "Content-Type":"application/json", "Prefer":"return=representation"}, extra||{}),
      body:JSON.stringify(cuerpo)});
    const j = await r.json().catch(()=>null);
    if(!r.ok) throw new Error((j && (j.message||j.msg)) || (r.status+" "+r.statusText));
    return j;
  }
  async function cargar(){
    if(cargando) return; cargando=true;
    pintarCargando();
    try{
      const t = await ROL.token(); if(!t) throw new Error("Hace falta una sesión de administrador.");
      const r = await fetch(base()+"/rest/v1/rpc/laureles_es_gerencia", {method:"POST",
        headers:{"apikey":CFG.supabaseKey, "Authorization":"Bearer "+t, "Content-Type":"application/json"}, body:"{}"});
      const ok = r.ok && (await r.json().catch(()=>false)) === true;
      if(!ok){ D=null; M=null; pintarSinPermiso(); return; }
      const [lotes, negocios, planes, recaudos, hist, visitantes, visitas, prospectos, docs, sols] = await Promise.all([
        pedir("laureles_lotes?select=lote,estado,actualizado", t),
        pedir("laureles_negocios?select=*&order=creado.desc&limit=3000", t),
        pedir("laureles_planes?select=*", t),
        pedir("laureles_recaudos?select=*&order=fecha.desc,id.desc&limit=5000", t),
        pedir("laureles_planes_hist?select=lote,cuando,quien&order=cuando.desc&limit=200", t).catch(()=>[]),
        pedir("laureles_visitantes?select=id,creado,origen,estado_seg&order=creado.desc&limit=5000", t).catch(()=>[]),
        pedir("laureles_visitas?select=id,nombre,lote,fecha,hora,franja,estado,creado&order=fecha.desc&limit=500", t).catch(()=>[]),
        pedir("laureles_prospectos?select=id,lote,nombre,etapa,precio_cop,origen,creado&order=creado.desc&limit=300", t).catch(()=>[]),
        pedir("laureles_documentos?select=*&order=creado.desc&limit=5000", t).catch(()=>null),
        pedir("laureles_solicitudes?select=*&order=creado.desc&limit=500", t).catch(()=>null)
      ]);
      const fase1=true;   /* constancias, verificación y recibos: activos en la base desde el 4-dic-2026 */
      D = {lotes, negocios, planes, recaudos, hist, visitantes, visitas, prospectos, docs, sols:sols||[], cuando:new Date(), fase1};
      modelo(); pintar();
    }catch(e){
      const L=raiz && raiz.querySelector(".gzL");
      if(L) L.innerHTML='<div class="gzMsg"><b>No se pudo cargar el tablero.</b><br>'+esc(e.message)+'<br><button class="gzBtn" id="gzReint">Reintentar</button></div>';
      const b=raiz && raiz.querySelector("#gzReint"); if(b) b.onclick=cargar;
    }finally{ cargando=false; }
  }

  /* ------------------- archivos privados y recibos (04/12/2026) -------------------
     Constancias en el espacio privado "laureles-gerencia": se suben y se leen con un
     enlace que vence en 5 minutos; no se borran. El recibo toma su número consecutivo
     de la base (laureles_emitir_recibo) y se imprime o guarda en PDF desde el navegador. */
  const BUCKET="laureles-gerencia";
  const TIPOS_OK=["image/jpeg","image/png","image/webp","image/heic","image/heif","application/pdf"];
  async function subirArchivo(file, carpeta){
    if(!file) return null;
    if(file.size>15*1024*1024) throw new Error("El archivo pesa más de 15 MB.");
    if(file.type && !TIPOS_OK.includes(file.type)) throw new Error("Sube una foto (JPG, PNG) o un PDF.");
    const t=await ROL.token(); if(!t) throw new Error("La sesión venció: vuelve a entrar.");
    const nom=(file.name||"archivo").normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^\w.\-]+/g,"_").slice(-60);
    const ruta=carpeta+"/"+Date.now()+"-"+nom;
    const r=await fetch(base()+"/storage/v1/object/"+BUCKET+"/"+ruta,{method:"POST",
      headers:{"apikey":CFG.supabaseKey,"Authorization":"Bearer "+t,"Content-Type":file.type||"application/octet-stream","x-upsert":"false"},body:file});
    if(!r.ok){ const j=await r.json().catch(()=>({})); throw new Error("No se pudo subir el archivo: "+(j.message||j.error||r.status)); }
    return ruta;
  }
  async function abrirArchivo(ruta){
    const w=window.open("","_blank");
    try{
      const t=await ROL.token(); if(!t) throw new Error("La sesión venció: vuelve a entrar.");
      const r=await fetch(base()+"/storage/v1/object/sign/"+BUCKET+"/"+ruta.split("/").map(encodeURIComponent).join("/"),{method:"POST",
        headers:{"apikey":CFG.supabaseKey,"Authorization":"Bearer "+t,"Content-Type":"application/json"},body:JSON.stringify({expiresIn:300})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok||!j.signedURL) throw new Error(j.message||"No se pudo abrir el archivo.");
      if(w) w.location=base()+"/storage/v1"+j.signedURL; else location.href=base()+"/storage/v1"+j.signedURL;
    }catch(e){ if(w) w.close(); avisar(e.message,5000); }
  }
  function letras(n){
    n=Math.round(n); if(n===0) return "cero";
    const U=["","uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve","diez","once","doce","trece","catorce","quince","dieciséis","diecisiete","dieciocho","diecinueve","veinte","veintiuno","veintidós","veintitrés","veinticuatro","veinticinco","veintiséis","veintisiete","veintiocho","veintinueve"];
    const D=["","","","treinta","cuarenta","cincuenta","sesenta","setenta","ochenta","noventa"];
    const C=["","ciento","doscientos","trescientos","cuatrocientos","quinientos","seiscientos","setecientos","ochocientos","novecientos"];
    const cien=x=>{ if(x===100) return "cien"; const c=Math.floor(x/100), r=x%100; let t=c?C[c]:"";
      if(r){ const rr = r<30 ? U[r] : D[Math.floor(r/10)]+(r%10?" y "+U[r%10]:""); t=(t?t+" ":"")+rr; } return t; };
    const mil=x=>{ const m=Math.floor(x/1000), r=x%1000; let t=m ? (m===1?"mil":cien(m).replace(/uno$/,"un").replace(/veintiun$/,"veintiún")+" mil") : ""; if(r) t=(t?t+" ":"")+cien(r); return t; };
    const M=Math.floor(n/1e6), r=n%1e6; let t="";
    if(M) t = M===1 ? "un millón" : mil(M).replace(/uno$/,"un").replace(/veintiun$/,"veintiún")+" millones";
    if(r) t=(t?t+" ":"")+mil(r);
    return t+((M && !r)?" de":"");
  }
  async function imprimirRecibo(x){
    const w=window.open("","_blank");
    if(!w){ avisar("El navegador bloqueó la ventana: permite ventanas emergentes para este sitio.",6000); return null; }
    w.document.write('<p style="font-family:Arial;padding:30px">Preparando el recibo…</p>');
    try{
      const row = x.recibo_no ? x : await escribir("rpc/laureles_emitir_recibo","POST",{p_id:x.id});
      const f=M && M.filas.find(z=>z.n===row.lote), pac=f&&f.pactado ? Number(f.pactado) : 0;
      const hasta=D.recaudos.filter(z=>z.lote===row.lote && !z.anulado && (z.fecha<row.fecha || (z.fecha===row.fecha && z.id<=row.id))).reduce((a,z)=>a+Number(z.valor),0);
      const logo = window.__LOGO_PDF_B64 ? '<img class="logo" src="data:image/jpeg;base64,'+window.__LOGO_PDF_B64+'" alt="Laureles Campestre">' : '<b style="color:#F4F2EA;font-size:18px">LAURELES CAMPESTRE</b>';
      const no=String(row.recibo_no).padStart(5,"0");
      const fila=(k,v)=>'<tr><th>'+k+'</th><td>'+v+'</td></tr>';
      const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Recibo '+no+' · Lote '+row.lote+'</title><style>'+
        '@page{size:letter;margin:14mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#23291F;margin:0;font-size:12.5px;background:#fff}.hoja{max-width:760px;margin:24px auto;padding:0 16px}@media print{.hoja{max-width:none;margin:0;padding:0}}'+
        '.cab{background:#32402F;color:#F4F2EA;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #9B7A48}.logo{height:46px}'+
        '.cab .d{text-align:right}.cab .d small{display:block;color:#C9B48E;font-size:10px;letter-spacing:.12em;text-transform:uppercase}.cab .d b{font-size:22px;letter-spacing:.04em}'+
        'h1{font-size:15px;color:#32402F;margin:18px 0 8px}table{width:100%;border-collapse:collapse}th{width:34%;text-align:left;color:#6B6F63;font-weight:normal;padding:7px 8px;border-bottom:1px solid #E2DED2;vertical-align:top}'+
        'td{padding:7px 8px;border-bottom:1px solid #E2DED2;font-weight:bold}.valor{font-size:20px;color:#32402F}.letras{font-weight:normal;font-style:italic;color:#3E4A3D;font-size:11.5px;display:block;margin-top:3px}'+
        '.est{margin-top:12px;padding:8px 10px;border-radius:4px;font-size:11.5px}.ok{background:#E7F2EA;color:#2E6B45}.pend{background:#FBF3E2;color:#8A6A2E}'+
        '.firmas{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:56px}.firmas div{border-top:1px solid #23291F;padding-top:6px;font-size:11px;color:#6B6F63}'+
        '.sal{font-size:9.5px;color:#6B6F63;font-style:italic;margin-top:22px}</style></head><body>'+
        '<div class="hoja">'+'<div class="cab">'+logo+'<div class="d"><small>Recibo de caja</small><b>Nº '+no+'</b></div></div>'+
        '<h1>Laureles Campestre · El Caimo, Armenia, Quindío</h1>'+
        '<table>'+fila("Fecha del pago",esc(fecha(row.fecha+"T12:00:00")))+fila("Lote",row.lote)+fila("Recibimos de",esc((f&&f.cliente)||"—"))+
          fila("La suma de",'<span class="valor">'+cop(row.valor)+'</span><span class="letras">'+esc(letras(Number(row.valor)))+' pesos m/cte.</span>')+
          fila("Por concepto de",esc(row.concepto||"Abono al lote "+row.lote))+fila("Medio",esc(MEDIOS[row.medio]||row.medio))+
          (row.referencia?fila("Soporte o referencia",esc(row.referencia)):"")+
          (pac?fila("Valor pactado del lote",cop(pac))+fila("Total recibido con este pago",cop(hasta))+fila("Saldo pendiente",cop(Math.max(0,pac-hasta))):"")+
        '</table>'+
        (row.verificado?'<div class="est ok">Pago verificado por '+esc(row.verificado_por||"")+' el '+esc(fecha(row.verificado_en))+'.</div>':'<div class="est pend">Pago registrado, pendiente de verificación contra el extracto.</div>')+
        '<div class="firmas"><div>Firma y sello · recibe</div><div>Registrado por '+esc(row.registrado_por||"")+'</div></div>'+
        '<div class="sal">Emitido el '+esc(new Date().toLocaleDateString("es-CO",{dateStyle:"long"}))+'. Este recibo no reemplaza la factura electrónica cuando la ley la exija.</div></div>'+
        '<script>window.onload=()=>setTimeout(()=>window.print(),350)<\/script></body></html>';
      w.document.open(); w.document.write(html); w.document.close();
      return row;
    }catch(e){ w.close(); avisar(e.message,6000); return null; }
  }

  /* ------------------------------ modelo ------------------------------ */
  function cuotasDe(plan){
    const q = (plan && Array.isArray(plan.cuotas) ? plan.cuotas : [])
      .map(x=>{ const o={mes:String(x.mes||""), valor:num(x.valor), medio:MEDIOS[x.medio]?x.medio:"dinero", concepto:String(x.concepto||"")};
        const d=num(x.dia); if(d>=1 && d<=31) o.dia=d; if(["inicial","mensual","final"].includes(x.grupo)) o.grupo=x.grupo; return o; })
      .filter(x=>/^\d{4}-\d{2}$/.test(x.mes) && x.valor>0);
    return q.sort((a,b)=>a.mes<b.mes?-1:a.mes>b.mes?1:0);
  }
  function modelo(){
    const hoyM = mesHoy(), cerrado = sumaMes(hoyM,-1);
    const estado = {}; D.lotes.forEach(x=>{ estado[x.lote]=normEstado(x.estado); });
    const neg = {}; D.negocios.forEach(x=>{ x.estado=normEstado(x.estado); if(!neg[x.lote]) neg[x.lote]=x; });
    const plan = {}; D.planes.forEach(x=>{ plan[x.lote]=x; });
    const rec = {}; D.recaudos.filter(x=>!x.anulado).forEach(x=>{ (rec[x.lote]=rec[x.lote]||[]).push(x); });
    const filas = [];
    LOTES.features.forEach(f=>{
      const p=f.properties, n=p.lote, e=estado[n] || normEstado(p.real||p.estado) || "disponible";
      if(e==="disponible") return;
      const ng=neg[n] && neg[n].estado===e ? neg[n] : (neg[n]||null), pl=plan[n]||null, q=cuotasDe(pl);
      const rs=(rec[n]||[]), recTot=rs.reduce((s,x)=>s+Number(x.valor||0),0);
      const prog=q.reduce((s,x)=>s+x.valor,0);
      const hasta = m => q.filter(x=>x.mes<=m).reduce((s,x)=>s+x.valor,0);
      const venc = hasta(cerrado), mora=Math.max(0, venc-recTot);
      let acum=0, prox=null;
      for(const x of q){ acum+=x.valor; if(acum>recTot+0.5){ prox={mes:x.mes, dia:x.dia, valor:Math.min(x.valor, acum-recTot), medio:x.medio, concepto:x.concepto}; break; } }
      const pactado = pl && pl.precio_pactado ? Number(pl.precio_pactado) : null;
      const cliente = (pl && pl.cliente) || (ng && ng.cliente) || "";
      filas.push({n, p, e, canal:(pl&&pl.canal)||(ng&&ng.canal)||null, cliente, agente:ng?ng.agente:"", desde:ng?ng.creado:null,
        neg:ng, plan:pl, q, prog, recTot, rs, venc, mora, prox, pactado,
        tipo: pl ? (q.length ? pl.tipo : "por_definir") : null,
        etapa: pl && pl.etapa ? Number(pl.etapa) : null,
        saldo: pactado!=null ? pactado-recTot : null,
        pend: m => Math.max(0, hasta(m)-recTot),
        clientePend: PENDIENTE.test(String(cliente).trim()) });
    });
    filas.sort((a,b)=>a.n-b.n);
    /* totales */
    const T = {disp:0, sep:0, ven:0, canal:{fajardo:{sep:0,ven:0,pact:0,rec:0,n:0}, c21:{sep:0,ven:0,pact:0,rec:0,n:0}, sin:{sep:0,ven:0,pact:0,rec:0,n:0}}};
    LOTES.features.forEach(f=>{ const e=estado[f.properties.lote] || normEstado(f.properties.real||f.properties.estado); if(!e||e==="disponible") T.disp++; });
    filas.forEach(r=>{ const k=r.canal&&T.canal[r.canal]?r.canal:"sin", c=T.canal[k];
      if(r.e==="vendido"){ T.ven++; c.ven++; } else { T.sep++; c.sep++; }
      if(r.pactado){ c.pact+=r.pactado; c.n++; } c.rec+=r.recTot; });
    const conPlan = filas.filter(r=>r.q.length), conPrecio = filas.filter(r=>r.pactado);
    T.pactado = conPrecio.reduce((s,r)=>s+r.pactado,0);
    T.recaudado = D.recaudos.filter(x=>!x.anulado).reduce((s,x)=>s+Number(x.valor||0),0);
    T.mora = filas.reduce((s,r)=>s+r.mora,0);
    const a=hoyM.slice(0,4);
    T.anio = a;
    T.pend1 = conPlan.reduce((s,r)=>s+r.pend(a+"-12"),0);
    T.pend2 = conPlan.reduce((s,r)=>s+r.pend((+a+1)+"-12"),0) - T.pend1;
    T.pend3 = conPlan.reduce((s,r)=>s+r.pend((+a+2)+"-12"),0) - T.pend1 - T.pend2;
    T.pendTot = conPlan.reduce((s,r)=>s+Math.max(0,r.prog-r.recTot),0);
    T.conPlan = conPlan.length; T.conPrecio = conPrecio.length; T.neg = filas.length;
    /* inventario disponible a cada lista */
    T.inv = ETAPAS.map(et=>({et, v:LOTES.features.filter(f=>{ const e=estado[f.properties.lote]||normEstado(f.properties.real||f.properties.estado); return !e||e==="disponible"; })
      .reduce((s,f)=>s+(precio(f.properties,et.n)||0),0)}));
    /* referencia: lo comprometido sin precio registrado, a lista E1 (no es lo pactado) */
    T.sinPrecioE1 = filas.filter(r=>!r.pactado).reduce((s,r)=>s+(precio(r.p,4)||0),0);
    /* medios */
    T.medProg = {}; T.medRec = {};
    conPlan.forEach(r=>r.q.forEach(x=>{ T.medProg[x.medio]=(T.medProg[x.medio]||0)+x.valor; }));
    D.recaudos.filter(x=>!x.anulado).forEach(x=>{ T.medRec[x.medio]=(T.medRec[x.medio]||0)+Number(x.valor||0); });
    T.tipos = {};
    filas.forEach(r=>{ const k = !r.plan ? "sin" : (r.q.length ? (r.plan.tipo==="etapa" ? "estandar" : "personalizado") : "por_definir");
      T.tipos[k]=(T.tipos[k]||0)+1; });
    /* planes de lotes que hoy están disponibles (liberados después de registrar el plan) */
    T.huerfanos = D.planes.filter(pl=>{ const e=estado[pl.lote]; return !e || e==="disponible"; }).map(pl=>pl.lote);
    /* cupo de la etapa 1: sólo el 30 % del área vendible (área total de los 86 lotes) se vende a precio E1 */
    const areaTot = LOTES.features.reduce((x,f)=>x+(f.properties.area_m2||0),0);
    const e1 = {total:areaTot, cupo:areaTot*E1_CUPO, ven:0, sep:0, sinEt:0, nVen:0, nSep:0, nSin:0, lotes:[]};
    filas.forEach(r=>{ const a=r.p.area_m2||0;
      if(r.etapa===1){ if(r.e==="vendido"){ e1.ven+=a; e1.nVen++; } else { e1.sep+=a; e1.nSep++; } e1.lotes.push(r.n); }
      else if(!r.etapa){ e1.sinEt+=a; e1.nSin++; } });
    e1.usado=e1.ven+e1.sep; e1.libre=Math.max(0,e1.cupo-e1.usado); e1.prom=areaTot/LOTES.features.length;
    T.e1=e1;
    M = {filas, T, hoyM, cerrado};
  }
  /* series por mes, filtradas por canal */
  function serieMeses(canal){
    const filas = M.filas.filter(r=>canal==="todos" || (r.canal||"sin")===canal);
    const lotes = new Set(filas.map(r=>r.n));
    const prog={}, real={};
    filas.forEach(r=>r.q.forEach(x=>{ prog[x.mes]=(prog[x.mes]||0)+x.valor; }));
    D.recaudos.filter(x=>!x.anulado && (canal==="todos" || lotes.has(x.lote))).forEach(x=>{ const m=mesDe(x.fecha+"T12:00:00"); real[m]=(real[m]||0)+Number(x.valor||0); });
    const todos = Object.keys(prog).concat(Object.keys(real), [M.hoyM]).sort();
    let ini = todos[0] < "2026-09" ? todos[0] : "2026-09", fin = todos[todos.length-1] > FINAL ? todos[todos.length-1] : FINAL;
    const out=[]; for(let m=ini; m<=fin; m=sumaMes(m,1)) out.push({m, prog:prog[m]||0, real:real[m]||0});
    let ap=0, ar=0; out.forEach(o=>{ ap+=o.prog; ar+=o.real; o.ap=ap; o.ar=ar; });
    return out;
  }

  /* ------------------------------ estilos ------------------------------ */
  function css(){
    if(document.getElementById("gzCss")) return;
    const s=document.createElement("style"); s.id="gzCss";
    s.textContent=`
#gzP{position:fixed;inset:0;z-index:72;background:var(--paper);display:flex;flex-direction:column;color:var(--ink);font-size:14px}
#gzP[hidden],#gzP [hidden],.gzEd [hidden]{display:none!important}
.gzH{flex-shrink:0;background:var(--forest);color:var(--on-forest,#F4F2EA);padding:14px clamp(16px,3vw,32px) 0;padding-top:calc(14px + env(safe-area-inset-top,0px))}
.gzT{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.gzT h2{margin:0;font-family:var(--serif);font-weight:600;font-size:26px}
.gzT .eb{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:#EBD9AE;display:block;margin-bottom:2px}
.gzT .sp{flex:1}
.gzT .corte{font-size:12px;opacity:.75;margin-right:4px}
.gzHB{border:1px solid rgba(246,244,236,.35);background:transparent;color:inherit;border-radius:999px;padding:8px 14px;font-size:13px;font-weight:600;cursor:pointer;min-height:36px}
.gzHB:hover{background:rgba(246,244,236,.1)}
.gzHB.x{width:38px;padding:0;font-size:20px}
.gzTabs{display:flex;gap:2px;margin-top:10px;overflow-x:auto}
.gzTabs button{border:0;background:transparent;color:inherit;opacity:.72;padding:10px 14px 11px;font-weight:700;font-size:13.5px;border-bottom:3px solid transparent;cursor:pointer;white-space:nowrap}
.gzTabs button.on{opacity:1;border-bottom-color:#C9A86B}
.gzTabs button .nb{display:inline-block;min-width:18px;padding:0 5px;margin-left:6px;border-radius:9px;background:#C0392B;color:#fff;font-size:11px;line-height:18px}
.gzL{flex:1;overflow:auto;padding:18px clamp(16px,3vw,32px) 48px}
.gzW{max-width:1240px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
.gzW.ancho{max-width:1640px}
.gzMsg{color:var(--muted);padding:40px 0;text-align:center;max-width:560px;margin:0 auto;line-height:1.55}
.gzSec{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.gzSec h3{margin:0 0 2px;font-family:var(--serif);font-size:19px;font-weight:600;color:var(--forest)}
.gzSec .gzSub{color:var(--muted);font-size:12.5px;margin:0 0 12px;line-height:1.45}
.gzK{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.gzK>div{border:1px solid var(--line);border-radius:12px;padding:11px 13px;background:var(--surface)}
.gzK b{display:block;font-family:var(--serif);font-size:26px;font-weight:600;line-height:1.1;font-variant-numeric:tabular-nums}
.gzK span{font-size:11.5px;color:var(--muted);display:block;margin-top:3px;line-height:1.35}
.gzK small{display:block;font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:var(--gold);font-weight:700;margin-bottom:4px}
.gzK .mal b{color:#B23A2A}.gzK .ok b{color:#1F7A4D}
.gzBar{display:flex;height:30px;border-radius:8px;overflow:hidden;gap:2px;background:var(--surface)}
.gzBar i{display:flex;align-items:center;justify-content:center;color:#fff;font-style:normal;font-size:12px;font-weight:700;min-width:0;white-space:nowrap;overflow:hidden}
.gzLey{display:flex;gap:14px;flex-wrap:wrap;font-size:12.5px;margin-top:8px;color:var(--ink-2)}
.gzLey span{display:inline-flex;align-items:center;gap:6px}.gzLey i{width:11px;height:11px;border-radius:3px;display:inline-block}
.gzG2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:18px}
.gzTb{overflow-x:auto;border-radius:10px}
.gzTb table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.gzTb th{text-align:left;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:700;padding:8px 10px;border-bottom:1.5px solid var(--line);white-space:nowrap;background:var(--surface-2)}
.gzTb td{padding:8px 10px;border-bottom:1px solid var(--line-soft,#ECEAE1);vertical-align:top}
.gzTb td.n,.gzTb th.n{text-align:right;white-space:nowrap}
.gzTb tr.tot td{font-weight:700;border-top:1.5px solid var(--forest);border-bottom:0}
.gzTb tbody tr.clic{cursor:pointer}.gzTb tbody tr.clic:hover td{background:#F3F1E8}
.gzTb .nd{color:#A3543F;font-size:11.5px;font-weight:700;letter-spacing:.02em}
.gzTb .mut{color:var(--muted);font-size:12px}
.gzChip{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:700;border-radius:999px;padding:2px 9px;white-space:nowrap}
.gzChip.ven{background:#F6E3DF;color:#9E2F22}.gzChip.sep{background:#F7EEDB;color:#8A5F12}.gzChip.disp{background:#E3F0E7;color:#2E6B45}
.gzChip.mora{background:#B23A2A;color:#fff}.gzChip.al{background:#F7EEDB;color:#8A5F12}.gzChip.okc{background:#E3F0E7;color:#1F6A42}
.gzDot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}
.gzF{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
.gzF .lab{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:700;margin-right:2px}
.gzF button{border:1px solid var(--line);background:var(--surface);border-radius:999px;padding:6px 11px;font-size:12.5px;cursor:pointer;color:var(--ink)}
.gzF button.on{background:var(--forest);border-color:var(--forest);color:#F4F2EA}
.gzF .sp{flex:1}
.gzBtn{border:1px solid var(--forest);background:var(--forest);color:#F4F2EA;border-radius:999px;padding:9px 16px;font:600 13px var(--sans,sans-serif);cursor:pointer;margin-top:10px}
.gzBtn.sec{background:transparent;color:var(--forest)}
.gzBtn:disabled{opacity:.55;cursor:default}
.gzAviso{border-radius:10px;padding:10px 13px;font-size:13px;line-height:1.45;background:#FBF3E2;border:1px solid #EBD3A0;color:#5E4512}
.gzAviso.rojo{background:#F9E7E3;border-color:#E8B9AE;color:#7E2A1E}
.gzGraf{overflow-x:auto;position:relative}
.gzGraf svg{display:block}
.gzGraf text{font:11px var(--sans,sans-serif);fill:var(--muted)}
.gzTip{position:absolute;pointer-events:none;background:#1C221B;color:#F4F2EA;border-radius:8px;padding:8px 10px;font-size:12px;line-height:1.45;white-space:nowrap;transform:translateX(-50%);z-index:3;font-variant-numeric:tabular-nums}
.gzTip i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px}
.gzLst{display:flex;flex-direction:column}
.gzLst>div{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-bottom:1px solid var(--line-soft,#ECEAE1);font-size:13px;line-height:1.4}
.gzLst>div:last-child{border-bottom:0}
.gzLst .cu{flex:0 0 92px;color:var(--muted);font-size:12px;font-variant-numeric:tabular-nums}
.gzLst .tx{flex:1;min-width:0}
.gzLst .va{font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}
/* editor del lote */
.gzEd{position:fixed;inset:0;z-index:74;background:rgba(20,26,18,.55);display:flex;justify-content:flex-end}
.gzEdC{width:min(760px,100%);height:100%;background:var(--paper);display:flex;flex-direction:column;box-shadow:-18px 0 50px rgba(0,0,0,.25)}
.gzEdH{background:var(--forest);color:#F4F2EA;padding:14px 18px;padding-top:calc(14px + env(safe-area-inset-top,0px));display:flex;align-items:center;gap:10px}
.gzEdH h3{margin:0;font-family:var(--serif);font-size:22px;font-weight:600;flex:1}
.gzEdB{flex:1;overflow:auto;padding:16px 18px 40px;display:flex;flex-direction:column;gap:16px}
.gzFm{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px 12px}
.gzFm label{display:flex;flex-direction:column;gap:4px;font-size:11.5px;font-weight:700;color:var(--ink-2)}
.gzFm input,.gzFm select,.gzFm textarea,.gzQ input,.gzQ select{font:inherit;font-size:13.5px;font-weight:400;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);min-width:0;width:100%;box-sizing:border-box}
.gzFm .ayuda{font-weight:400;color:var(--muted);font-size:11.5px}
.gzSeg{display:flex;gap:6px;flex-wrap:wrap}
.gzSeg button{border:1px solid var(--line);background:var(--surface);border-radius:999px;padding:7px 12px;font-size:12.5px;cursor:pointer}
.gzSeg button.on{background:var(--forest);color:#F4F2EA;border-color:var(--forest)}
.gzQ{width:100%;min-width:560px;border-collapse:collapse;font-size:13px}
.gzTb table.ancha{min-width:880px}.gzTb table.media{min-width:520px}
.gzQ th{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);text-align:left;padding:6px 4px}
.gzQ td{padding:3px 4px}
.gzQ td:last-child{width:34px}
.gzQ .del{border:0;background:transparent;font-size:18px;cursor:pointer;color:#A3543F}
.gzSum{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:var(--surface-2);font-size:13px;font-variant-numeric:tabular-nums}
.gzSum b{font-size:14px}
.gzErr{color:#A3543F;font-size:12.5px;min-height:18px}
@media (max-width:700px){.gzT h2{font-size:21px}.gzT .corte{display:none}.gzK b{font-size:22px}.gzHB .tx{display:none}.gzHB{min-height:34px;padding:6px 10px}.gzHB.x{width:34px}.gzK{grid-template-columns:1fr 1fr}.gzSec{padding:14px}}
/* documentos */
.gzMini{border:1px solid var(--forest);background:var(--forest);color:#F4F2EA;border-radius:999px;padding:4px 11px;font:600 12px var(--sans,sans-serif);cursor:pointer;white-space:nowrap}
.gzMini.sec{background:transparent;color:var(--forest)}.gzMini.ok{background:#E3F0E7;border-color:#9CC7AC;color:#1F6A42}.gzMini:disabled{opacity:.55}
.gzMini:focus-visible,.gzBtn:focus-visible,.gzHB:focus-visible{outline:2px solid #C9A86B;outline-offset:2px}
.gzDocs{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:14px;align-items:start}
.gzDoc .hd{display:flex;gap:10px;align-items:flex-start;justify-content:space-between}
.gzDoc h3{font-size:17px}
.gzDocF{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-top:1px solid var(--line-soft,#ECEAE1);font-size:13px;line-height:1.45}
.gzDocF .ic{flex:0 0 38px;height:38px;border-radius:8px;background:var(--surface-2);border:1px solid var(--line);display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;letter-spacing:.06em;color:var(--forest)}
.gzDocF .tx{flex:1;min-width:0;overflow-wrap:anywhere}.gzDocF .mut{color:var(--muted);font-size:12px}
.gzDocF .ac{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.gzDocF.ret .tx b:first-child{text-decoration:line-through}.gzDocF.ret{opacity:.7}
.gzMas summary{cursor:pointer;font-size:12.5px;color:var(--forest);font-weight:700;padding:8px 0}
.gzH4{margin:14px 0 2px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--gold);font-weight:800}
.gzTb table.gzTG{min-width:1180px}.gzTb td.dc{white-space:nowrap}.gzTG td:nth-child(1),.gzTG td:nth-child(2){white-space:nowrap}.gzTG td:nth-child(3){min-width:150px}
.gzMd{position:fixed;inset:0;z-index:78;background:rgba(20,26,18,.55);display:flex;align-items:center;justify-content:center;padding:16px}
.gzMdC{width:min(620px,100%);max-height:100%;background:var(--paper);border-radius:14px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 30px 70px rgba(0,0,0,.35)}
.gzMdB{padding:16px 18px 20px;overflow:auto}
/* solicitudes de separación */
.gzSecAlerta{border-color:#C9A86B;box-shadow:0 0 0 3px rgba(201,168,107,.18)}
.gzSolG{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:12px}
.gzSol{border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:var(--surface)}
.gzSol .hd{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}.gzSol .hd b{font-family:var(--serif);font-size:18px;color:var(--forest)}
.gzSol dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0;font-size:13px}.gzSol dt{color:var(--muted)}.gzSol dd{margin:0;text-align:right;font-weight:600}
.gzSol .nt{margin:8px 0 0;font-size:12.5px;background:var(--surface-2);border-radius:8px;padding:7px 9px}
.gzSol .ac{margin-top:10px;display:flex;gap:6px;flex-wrap:wrap}
/* puesta al día */
.gzPuG{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.gzPu{border:1px solid var(--line);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;align-items:flex-start}
.gzPu .t{display:flex;justify-content:space-between;width:100%;font-size:13px}.gzPu .t span{color:var(--muted);font-variant-numeric:tabular-nums}
.gzPu .b{width:100%;height:8px;border-radius:4px;background:var(--surface-2);overflow:hidden}.gzPu .b i{display:block;height:100%;background:#1F7A4D;border-radius:4px}
.gzBusC{font:inherit;font-size:13.5px;padding:8px 12px;border:1px solid var(--line);border-radius:999px;background:var(--surface);color:var(--ink);min-width:min(260px,100%)}
.gzAcc{white-space:nowrap}
/* armador de la forma de pago */
.gzArm{display:flex;flex-direction:column;gap:12px;margin-top:12px}
.gzArmB{border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:var(--surface)}
.gzArmB .hd,.gzArmR .hd{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:4px}
.gzArmB h4,.gzArmR h4{margin:0;font-family:var(--serif);font-size:16px;color:var(--forest)}
.gzArmB .tt{font-weight:700;font-variant-numeric:tabular-nums}
.gzArmB .ayuda{color:var(--muted);font-size:12px;margin:0 0 8px}
.gzArmT{min-width:600px}
.gzArmR{border:1.5px solid var(--forest);border-radius:12px;padding:12px 14px;background:var(--surface-2)}
.gzArmS{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.gzArmS td{padding:5px 4px;border-bottom:1px solid var(--line-soft,#ECEAE1)}
.gzArmS td.n{text-align:right;font-weight:600}
.gzArmS tr.tot td{border-top:1.5px solid var(--forest);border-bottom:0;font-weight:700}
.gzFrase{margin:10px 0 0;font-size:13px;line-height:1.5;background:var(--surface);border:1px dashed var(--line);border-radius:8px;padding:8px 10px}
/* mapa del estado de ventas */
.gzMapa{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(260px,1fr);gap:18px;align-items:start}
.gzMapaSvg{background:var(--surface-2);border:1px solid var(--line);border-radius:12px;padding:8px}
.gzMapaSvg svg{display:block;width:100%;height:auto;max-height:440px}
.gzMapaSvg path{stroke:#fff;stroke-width:1.6;cursor:pointer;transition:opacity .15s}
.gzMapaSvg path:hover{opacity:.82}
.gzMapaSvg path.apaga{opacity:.22}
.gzMapaSvg path.sel{stroke:#1C221B;stroke-width:5;opacity:1}
.gzMapaSvg .nums text{font:700 16px var(--sans,sans-serif);fill:#fff;text-anchor:middle;dominant-baseline:central;pointer-events:none;paint-order:stroke;stroke:rgba(0,0,0,.25);stroke-width:2px}
.gzMapaLado input[type=search]{width:100%;font:inherit;font-size:14px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--surface);color:var(--ink)}
.gzBusR{display:flex;flex-direction:column;gap:4px;margin:6px 0}
.gzBusR button{text-align:left;border:1px solid var(--line);background:var(--surface);border-radius:8px;padding:7px 10px;font:inherit;font-size:13px;cursor:pointer;color:var(--ink)}
.gzBusR button:hover{border-color:var(--forest)}
.gzMapaCard{margin-top:12px;border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:var(--surface)}
.gzMapaCard.vacia{color:var(--muted);font-size:13px}
.gzMapaCard .hd{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}
.gzMapaCard .hd b{font-family:var(--serif);font-size:20px;color:var(--forest)}
.gzMapaCard dl{display:grid;grid-template-columns:auto 1fr;gap:5px 12px;margin:0;font-size:13px}
.gzMapaCard dt{color:var(--muted)}.gzMapaCard dd{margin:0;text-align:right;font-weight:600;font-variant-numeric:tabular-nums}
.gzMapaCard .mut{color:var(--muted);font-weight:400}
@media (max-width:860px){.gzMapa{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){#gzP *{transition:none!important}}
`;
    document.head.appendChild(s);
  }

  /* ------------------------------ documentos ------------------------------
     Contratos, facturas y recibos de cada lote, y los papeles de la parcelación
     (licencia, escrituras, tradición, servicios, CRQ, comunicaciones). Los cargan
     la gerencia y los propietarios desde aquí. Nada se borra: un documento mal
     cargado se retira con motivo y queda la marca de quién lo subió y quién lo retiró. */
  const DOC_LOTE = [
    ["contrato","Promesa o contrato","La promesa de compraventa firmada y sus otrosíes."],
    ["factura","Factura","Facturas emitidas al comprador."],
    ["recibo","Recibo o certificado de pago","Recibos firmados o certificados de pago entregados al cliente."],
    ["escritura","Escritura del lote","Escritura pública del lote y su registro."],
    ["otro","Otro documento","Cualquier otro soporte del negocio."]];
  const DOC_PARC = [
    ["licencia","Licencia de parcelación","Licencia, resoluciones y prórrogas de la curaduría o de planeación."],
    ["planos","Planos aprobados","Planos sellados del proyecto urbanístico y del loteo."],
    ["escrituracion","Escrituración","Escrituras del predio, loteo, englobes y reglamento."],
    ["tradicion","Certificado de tradición","Certificados de tradición y libertad del predio y de los lotes."],
    ["agua","Agua","Disponibilidad, factibilidad o concesión del servicio de agua."],
    ["energia","Energía","Disponibilidad y factibilidad del servicio de energía."],
    ["gas","Gas","Disponibilidad del servicio de gas."],
    ["crq","CRQ · pozos sépticos","Permiso de vertimientos, sistemas sépticos y conceptos de la CRQ."],
    ["predial","Predial y paz y salvos","Impuesto predial, valorización y paz y salvos."],
    ["comunicaciones","Comunicaciones","Oficios enviados y recibidos, radicados y respuestas."],
    ["otro","Otros documentos","Lo que no encaje en las anteriores."]];
  const catTxt = (amb, c) => { const x=(amb==="lote"?DOC_LOTE:DOC_PARC).find(z=>z[0]===c); return x?x[1]:c; };
  let tablaVer="negocios";
  const docsOk = () => !!(D && Array.isArray(D.docs));
  function docsDe(amb, lote, cat, conRet){
    if(!docsOk()) return [];
    return D.docs.filter(d=>d.ambito===amb && (amb!=="lote" || d.lote===lote) && (!cat || d.categoria===cat) && (conRet || !d.retirado))
      .sort((a,b)=>String(b.fecha||b.creado).localeCompare(String(a.fecha||a.creado)) || b.id-a.id);
  }
  function venceDe(d){
    if(!d.vence) return null;
    const dias=Math.floor((new Date(d.vence+"T23:59:59")-Date.now())/864e5);
    if(dias<0) return {c:"mora", t:"Vencido el "+fecha(d.vence+"T12:00:00"), n:dias};
    if(dias<=30) return {c:"al", t:"Vence en "+dias+(dias===1?" día":" días"), n:dias};
    return {c:"okc", t:"Vigente hasta "+fecha(d.vence+"T12:00:00"), n:dias};
  }
  const sinDocs = '<div class="gzAviso">Los documentos se activan cuando quede aplicado el cambio de la base de datos que está pendiente de aprobar en Supabase.</div>';
  function filaDoc(d){
    const v=venceDe(d), ext=/pdf$/i.test(d.tipo_mime||d.ruta||"")?"PDF":"Foto";
    return '<div class="gzDocF'+(d.retirado?' ret':'')+'"><span class="ic">'+ext+'</span><span class="tx"><b>'+esc(d.titulo)+'</b>'+
      (d.numero?' · Nº '+esc(d.numero):'')+(d.fecha?' · '+fecha(d.fecha+"T12:00:00"):'')+(v&&!d.retirado?' <span class="gzChip '+v.c+'">'+v.t+'</span>':'')+
      (d.notas?'<br><span class="mut">'+esc(d.notas)+'</span>':'')+
      '<br><span class="mut">Subió <b>'+esc(d.subido_por||"sin nombre")+'</b> el '+fhA(d.creado)+
      (d.retirado?' · Retiró <b>'+esc(d.retirado_por||"sin nombre")+'</b> el '+fhA(d.retirado_en)+': '+esc(d.retirado_motivo||""):'')+'</span></span>'+
      '<span class="ac"><button class="gzMini" data-dver="'+d.id+'">Ver</button>'+(d.retirado?'':'<button class="gzMini sec" data-dret="'+d.id+'">Retirar</button>')+'</span></div>';
  }
  function listaDocs(arr, max){
    const vis=arr.filter(d=>!d.retirado), ret=arr.filter(d=>d.retirado);
    let h=vis.slice(0,max||vis.length).map(filaDoc).join("");
    if(max && vis.length>max) h+='<details class="gzMas"><summary>Ver los otros '+(vis.length-max)+'</summary>'+vis.slice(max).map(filaDoc).join("")+'</details>';
    if(ret.length) h+='<details class="gzMas"><summary>'+ret.length+(ret.length===1?' retirado':' retirados')+'</summary>'+ret.map(filaDoc).join("")+'</details>';
    return h;
  }
  /* inicial pactada: los pagos del plan que se llaman inicial o separación; si no hay, el 20 % del pactado */
  function inicialDe(r){
    const xs=r.q.filter(x=>/inicial|separaci/i.test(x.concepto||""));
    if(xs.length) return {v:xs.reduce((s,x)=>s+x.valor,0), de:"del plan"};
    return r.pactado ? {v:Math.round(r.pactado*0.2), de:"20 % del pactado"} : null;
  }
  function recibosCaja(n){ return (D.recaudos||[]).filter(x=>x.lote===n && x.recibo_no && !x.anulado); }
  function vTabla(){
    const disp=new Set(LOTES.features.map(f=>f.properties.lote));
    const filas = tablaVer==="todos" ? LOTES.features.map(f=>f.properties).sort((a,b)=>a.lote-b.lote).map(p=>M.filas.find(r=>r.n===p.lote)||{n:p.lote,p,e:"disponible",q:[],rs:[],recTot:0}) : M.filas;
    let h='<section class="gzSec"><h3>Tabla general</h3><p class="gzSub">Cada lote con sus áreas, valor, forma de pago, lo pagado y sus documentos. Toca un lote vendido para cargar su contrato, facturas o recibos.</p>'+
      '<div class="gzF"><span class="lab">Ver</span><button data-tver="negocios" class="'+(tablaVer==="negocios"?"on":"")+'">Vendidos y separados</button><button data-tver="todos" class="'+(tablaVer==="todos"?"on":"")+'">Los '+disp.size+' lotes</button><span class="sp"></span>'+
      '<button data-dcsv="1">⤓ Descargar para Excel</button></div>'+
      (docsOk()?'':sinDocs)+
      '<div class="gzTb"><table class="gzTG"><thead><tr><th>Lote</th><th>Estado</th><th>Cliente</th><th class="n">Área total</th><th class="n">Útil</th><th class="n">Protección</th><th class="n">Valor</th><th>Forma de pago</th><th class="n">Cuota inicial</th><th class="n">Pagos</th><th class="n">Recaudado</th><th class="n">Saldo</th><th>Documentos</th></tr></thead><tbody>';
    const t={at:0,au:0,ap:0,val:0,rec:0,sal:0,pg:0};
    filas.forEach(r=>{
      const p=r.p, at=+p.area_m2||0, au=+p.area_util_m2||0, ap=+p.area_proteccion_m2||0, neg=r.e!=="disponible";
      const val = neg ? r.pactado : precio(p,4);
      t.at+=at; t.au+=au; t.ap+=ap; if(val) t.val+=val; t.rec+=r.recTot||0; if(r.saldo!=null) t.sal+=r.saldo; t.pg+=(r.rs||[]).length;
      const ini = neg ? inicialDe(r) : null;
      const fp = !neg ? '<span class="mut">—</span>' : !r.plan ? '<span class="nd">'+SIN+'</span>' :
        (r.q.length ? TIPO[r.plan.tipo]||"Personalizado" : 'Por definir')+(r.q.length?'<div class="mut">'+r.q.length+' cuotas · hasta '+mesTxt(r.q[r.q.length-1].mes)+'</div>':'');
      let dc='<span class="mut">—</span>';
      if(neg){
        const con=docsDe("lote",r.n,"contrato"), fac=docsDe("lote",r.n,"factura"), rcs=docsDe("lote",r.n,"recibo").length+recibosCaja(r.n).length;
        dc = (con.length?'<button class="gzMini ok" data-dver="'+con[0].id+'" title="Abrir el contrato">Contrato ✓</button>':'<span class="gzChip al">Sin contrato</span>')+
          ' <span class="gzChip '+(fac.length?'okc':'')+'">'+fac.length+' fact.</span> <span class="gzChip '+(rcs?'okc':'')+'">'+rcs+' rec.</span>';
      }
      h+='<tr'+(neg?' class="clic" data-lote="'+r.n+'"':'')+'><td><b>'+r.n+'</b></td>'+
        '<td><span class="gzChip '+(r.e==="vendido"?"ven":r.e==="separado"?"sep":"disp")+'">'+estadoTxt(r.e)+'</span>'+(neg&&r.canal&&CANAL[r.canal]?'<div class="mut">'+esc(CANAL[r.canal].corto)+'</div>':'')+'</td>'+
        '<td>'+(neg?esc(r.cliente||"")+(r.desde?'<div class="mut">'+fecha(r.desde)+'</div>':''):'<span class="mut">—</span>')+'</td>'+
        '<td class="n">'+m2f(at)+'</td><td class="n">'+m2f(au)+'</td><td class="n">'+(ap?m2f(ap):'<span class="mut">0</span>')+'</td>'+
        '<td class="n">'+(val?cop(val):'<span class="nd">'+SIN+'</span>')+'<div class="mut">'+(neg?(r.pactado?'pactado':'sin precio pactado'):'precio vigente')+'</div></td>'+
        '<td>'+fp+'</td>'+
        '<td class="n">'+(ini?cop(ini.v)+'<div class="mut">'+ini.de+'</div>':'<span class="mut">—</span>')+'</td>'+
        '<td class="n">'+(neg?(r.rs||[]).length:'<span class="mut">—</span>')+'</td>'+
        '<td class="n">'+(neg?cop(r.recTot)+(r.pactado?'<div class="mut">'+Math.round(r.recTot/r.pactado*100)+' %</div>':''):'<span class="mut">—</span>')+'</td>'+
        '<td class="n">'+(neg&&r.saldo!=null?cop(r.saldo):'<span class="mut">—</span>')+'</td>'+
        '<td class="dc">'+dc+'</td></tr>';
    });
    h+='<tr class="tot"><td colspan="3">'+filas.length+(filas.length===1?' lote':' lotes')+'</td><td class="n">'+m2f(t.at)+'</td><td class="n">'+m2f(t.au)+'</td><td class="n">'+m2f(t.ap)+'</td><td class="n">'+cop(t.val)+'</td><td></td><td></td><td class="n">'+t.pg+'</td><td class="n">'+cop(t.rec)+'</td><td class="n">'+cop(t.sal)+'</td><td></td></tr>';
    return h+'</tbody></table></div><p class="gzSub" style="margin:10px 0 0">Valor: en los negocios es el precio pactado; en los disponibles, el precio vigente. Áreas del cuadro final de la parcelación.</p></section>';
  }
  function csvTabla(){
    const sep=";", q=s=>'"'+String(s==null?"":s).replace(/"/g,'""')+'"';
    const out=[["Lote","Estado","Canal","Cliente","Área total m²","Área útil m²","Área protección m²","Valor","Base del valor","Forma de pago","Cuota inicial","Pagos registrados","Recaudado","Saldo","Contrato cargado","Facturas","Recibos"]];
    LOTES.features.map(f=>f.properties).sort((a,b)=>a.lote-b.lote).forEach(p=>{
      const r=M.filas.find(x=>x.n===p.lote); if(tablaVer!=="todos" && !r) return;
      const neg=!!r, ini=neg?inicialDe(r):null;
      out.push([p.lote, neg?estadoTxt(r.e):"Disponible", neg?canalTxt(r.canal):"", neg?r.cliente:"", p.area_m2, p.area_util_m2, p.area_proteccion_m2,
        neg?(r.pactado||SIN):precio(p,4), neg?"Pactado":"Precio vigente", neg?(!r.plan?SIN:(r.q.length?(TIPO[r.plan.tipo]||"Personalizado"):"Por definir")):"",
        ini?ini.v:"", neg?r.rs.length:"", neg?r.recTot:"", neg&&r.saldo!=null?r.saldo:"",
        neg?(docsDe("lote",p.lote,"contrato").length?"Sí":"No"):"", neg?docsDe("lote",p.lote,"factura").length:"", neg?docsDe("lote",p.lote,"recibo").length+recibosCaja(p.lote).length:""]);
    });
    const txt="﻿"+out.map(f=>f.map(q).join(sep)).join("\r\n");
    const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([txt],{type:"text/csv;charset=utf-8"}));
    a.download="Laureles_tabla_general_"+new Date().toISOString().slice(0,10)+".csv"; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function vDocs(){
    let h='<section class="gzSec"><h3>Documentos de la parcelación</h3><p class="gzSub">Licencia, escrituras, tradición, servicios públicos, CRQ y comunicaciones. Los propietarios y la gerencia pueden cargarlos desde aquí; cada archivo queda con el nombre de quien lo subió. Nada se borra: si algo quedó mal, se retira con el motivo.</p>';
    if(!docsOk()) return h+sinDocs+'</section>';
    const vig=D.docs.filter(d=>d.ambito==="parcelacion" && !d.retirado), venc=vig.filter(d=>{const v=venceDe(d); return v&&v.n<0;}), pron=vig.filter(d=>{const v=venceDe(d); return v&&v.n>=0&&v.n<=30;});
    const vacias=DOC_PARC.filter(c=>c[0]!=="otro" && !vig.some(d=>d.categoria===c[0]));
    h+='<div class="gzK">'+kpi("Documentos", vig.length, "cargados y vigentes en el archivo")+kpi("Vencidos", venc.length, venc.length?"hay que renovarlos":"ninguno", venc.length?"mal":"")+
      kpi("Por vencer", pron.length, "en los próximos 30 días")+kpi("Sin cargar", vacias.length, vacias.length?vacias.map(c=>c[1]).join(", "):"todas las categorías tienen documento")+'</div>'+
      '<button class="gzBtn" data-dnew="parcelacion:">＋ Cargar documento de la parcelación</button></section>';
    h+='<div class="gzDocs">'+DOC_PARC.map(c=>{ const arr=docsDe("parcelacion",null,c[0],true), n=arr.filter(d=>!d.retirado).length;
      return '<section class="gzSec gzDoc"><div class="hd"><div><h3>'+c[1]+'</h3><p class="gzSub">'+c[2]+'</p></div><span class="gzChip '+(n?'okc':'al')+'">'+(n?n+(n===1?' archivo':' archivos'):'Sin cargar')+'</span></div>'+
        (arr.length?listaDocs(arr,3):'')+'<button class="gzBtn sec" data-dnew="parcelacion:'+c[0]+'">＋ Subir</button></section>'; }).join("")+'</div>';
    return h;
  }
  function seccionDocsLote(n){
    let h='<section class="gzSec"><h3>Documentos del lote</h3><p class="gzSub">Contrato, facturas, recibos y escritura. Lo que se sube queda con el nombre de quien lo subió.</p>';
    if(!docsOk()) return h+sinDocs+'</section>';
    h+='<div class="gzSeg">'+DOC_LOTE.map(c=>'<button data-dnew="lote:'+n+':'+c[0]+'">＋ '+c[1]+'</button>').join("")+'</div>';
    const arr=docsDe("lote",n,null,true);
    DOC_LOTE.forEach(c=>{ const xs=arr.filter(d=>d.categoria===c[0]); if(xs.length) h+='<h4 class="gzH4">'+c[1]+'</h4>'+listaDocs(xs); });
    const rc=recibosCaja(n);
    if(rc.length) h+='<h4 class="gzH4">Recibos de caja emitidos desde aquí</h4>'+rc.map(x=>'<div class="gzDocF"><span class="ic">Nº</span><span class="tx"><b>Recibo Nº '+String(x.recibo_no).padStart(5,"0")+'</b> · '+cop(x.valor)+' · '+fecha(x.fecha+"T12:00:00")+'<br><span class="mut">'+esc(x.concepto||"")+'</span></span><span class="ac"><button class="gzMini" data-rec="'+x.id+'">Ver</button></span></div>').join("");
    if(!arr.length && !rc.length) h+='<div class="gzMsg" style="padding:14px 0">Aún no hay documentos de este lote.</div>';
    return h+'</section>';
  }
  function formDoc(o, despues){
    if(!docsOk()){ avisar("Los documentos se activan cuando quede aplicado el cambio pendiente de la base de datos.", 6000); return; }
    const negs=M.filas.map(r=>r.n);
    const v=document.createElement("div"); v.className="gzMd";
    const cats = amb => (amb==="lote"?DOC_LOTE:DOC_PARC).map(c=>'<option value="'+c[0]+'"'+(c[0]===o.cat?' selected':'')+'>'+c[1]+'</option>').join("");
    v.innerHTML='<div class="gzMdC" role="dialog" aria-modal="true" aria-label="Cargar documento"><div class="gzEdH"><h3>Cargar documento</h3><button class="gzHB x" data-x aria-label="Cerrar">×</button></div><div class="gzMdB">'+
      '<div class="gzFm">'+
        '<label>Dónde va<select id="dAmb"><option value="parcelacion">Parcelación (general)</option>'+negs.map(n=>'<option value="lote:'+n+'"'+(o.ambito==="lote"&&o.lote===n?' selected':'')+'>Lote '+n+'</option>').join("")+'</select></label>'+
        '<label>Tipo de documento<select id="dCat"></select></label>'+
        '<label style="grid-column:1/-1">Título<input id="dTit" placeholder="Ej.: Licencia de parcelación, Promesa firmada, Factura 0012"></label>'+
        '<label>Número<input id="dNum" placeholder="Licencia, matrícula, radicado o factura"><span class="ayuda">Opcional</span></label>'+
        '<label>Fecha del documento<input type="date" id="dFec"></label>'+
        '<label>Vence<input type="date" id="dVen"><span class="ayuda">Opcional: licencias, permisos y certificados. Avisa 30 días antes.</span></label>'+
        '<label style="grid-column:1/-1">Archivo (foto o PDF, hasta 15 MB)<input type="file" id="dArc" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf" multiple><span class="ayuda">Puedes escoger varios a la vez: cada uno queda como un documento.</span></label>'+
        '<label style="grid-column:1/-1">Notas<textarea id="dNot" rows="2" placeholder="Opcional"></textarea></label>'+
      '</div><div class="gzErr" id="dErr"></div><button class="gzBtn" id="dOk">Cargar</button> <button class="gzBtn sec" data-x>Cancelar</button></div></div>';
    document.body.appendChild(v);
    const $=s=>v.querySelector(s), amb=()=>$("#dAmb").value.startsWith("lote")?"lote":"parcelacion";
    if(o.ambito==="parcelacion") $("#dAmb").value="parcelacion";
    const llenar=()=>{ const prev=$("#dCat").value; $("#dCat").innerHTML=cats(amb()); if(prev && [...$("#dCat").options].some(x=>x.value===prev)) $("#dCat").value=prev; if(!$("#dTit").dataset.tocado) $("#dTit").value=catTxt(amb(),$("#dCat").value); };
    llenar(); $("#dAmb").onchange=llenar; $("#dCat").onchange=()=>{ if(!$("#dTit").dataset.tocado) $("#dTit").value=catTxt(amb(),$("#dCat").value); };
    $("#dTit").oninput=()=>{ $("#dTit").dataset.tocado="1"; };
    v.querySelectorAll("[data-x]").forEach(b=>b.onclick=()=>v.remove());
    v.onclick=e=>{ if(e.target===v) v.remove(); };
    $("#dOk").onclick=async()=>{
      const err=$("#dErr"), bt=$("#dOk"), files=[...$("#dArc").files], tit=$("#dTit").value.trim();
      err.textContent="";
      if(!files.length){ err.textContent="Escoge el archivo."; return; }
      if(tit.length<3){ err.textContent="Escribe un título."; return; }
      const a=amb(), lote=a==="lote"?+$("#dAmb").value.split(":")[1]:null, cat=$("#dCat").value;
      const carpeta = a==="lote" ? "lotes/"+lote+"/"+cat : "parcelacion/"+cat;
      bt.disabled=true;
      try{
        for(let i=0;i<files.length;i++){
          bt.textContent="Subiendo "+(i+1)+" de "+files.length+"…";
          const ruta=await subirArchivo(files[i], carpeta);
          await escribir("laureles_documentos","POST",{ambito:a, lote, categoria:cat, titulo:files.length>1?tit+" ("+(i+1)+")":tit,
            numero:$("#dNum").value.trim()||null, fecha:$("#dFec").value||null, vence:$("#dVen").value||null, ruta,
            tipo_mime:files[i].type||null, tamano:files[i].size, notas:$("#dNot").value.trim()||null});
        }
        v.remove(); avisar(files.length>1?files.length+" documentos cargados.":"Documento cargado.", 3000);
        if(despues) await despues(); else await cargar();
      }catch(e){ err.textContent=e.message; bt.disabled=false; bt.textContent="Cargar"; }
    };
  }
  function engancharDocs(R, despues){
    const did = id => docsOk() ? D.docs.find(d=>d.id===+id) : null;
    R.querySelectorAll("[data-dver]").forEach(b=>b.onclick=ev=>{ ev.stopPropagation(); const d=did(b.dataset.dver); if(d) abrirArchivo(d.ruta); });
    R.querySelectorAll("[data-dnew]").forEach(b=>b.onclick=ev=>{ ev.stopPropagation(); const k=b.dataset.dnew.split(":");
      formDoc(k[0]==="lote"?{ambito:"lote", lote:+k[1], cat:k[2]}:{ambito:"parcelacion", cat:k[1]||"licencia"}, despues); });
    R.querySelectorAll("[data-dret]").forEach(b=>b.onclick=ev=>{ ev.stopPropagation();
      const ac=b.parentElement; ac.innerHTML='<input placeholder="Motivo" style="font:inherit;font-size:12px;padding:5px 8px;border:1px solid var(--line);border-radius:6px;width:140px"> <button class="gzMini">Retirar</button>';
      const inp=ac.querySelector("input"), ok=ac.querySelector("button"); inp.focus();
      ok.onclick=async()=>{ const mot=inp.value.trim(); if(mot.length<4){ inp.style.borderColor="#A3543F"; inp.placeholder="Escribe el motivo"; return; }
        ok.disabled=true;
        try{ await escribir("laureles_documentos?id=eq."+b.dataset.dret,"PATCH",{retirado:true, retirado_motivo:mot}); avisar("Documento retirado. Queda en el archivo con tu nombre y el motivo.", 4000);
          if(despues) await despues(); else await cargar(); }
        catch(e){ ok.disabled=false; avisar(e.message,5000); } };
    });
    R.querySelectorAll("[data-tver]").forEach(b=>b.onclick=()=>{ tablaVer=b.dataset.tver; pintar(); });
    R.querySelectorAll("[data-dcsv]").forEach(b=>b.onclick=csvTabla);
  }

  /* ------------------------------ mapa del estado de ventas ------------------------------
     Plano pequeño con los 86 lotes pintados por estado. Se busca por número de lote o por
     cliente; al tocar un lote se ve su resumen y se abre la ficha con todo lo cargado. */
  let mapaSel=null, mapaCanal="todos";
  const C_EST = {vendido:"#C0392B", separado:"#C48A2A", disponible:"#4C8862"};
  function proyLotes(){
    if(proyLotes.c) return proyLotes.c;
    const k=Math.cos(4.47*Math.PI/180); let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
    const polys=LOTES.features.map(f=>{ const g=f.geometry, rings=g.type==="Polygon"?[g.coordinates[0]]:g.coordinates.map(q=>q[0]);
      const pts=rings.map(r=>r.map(([lo,la])=>{ const X=lo*k, Y=-la; if(X<x0)x0=X; if(X>x1)x1=X; if(Y<y0)y0=Y; if(Y>y1)y1=Y; return [X,Y]; }));
      return {n:f.properties.lote, p:f.properties, pts}; });
    const W=1000, s=W/(x1-x0), H=Math.ceil((y1-y0)*s);
    polys.forEach(o=>{ o.d=o.pts.map(r=>"M"+r.map(([X,Y])=>((X-x0)*s).toFixed(1)+","+((Y-y0)*s).toFixed(1)).join("L")+"Z").join("");
      let sx=0,sy=0,nn=0; o.pts[0].forEach(([X,Y])=>{ sx+=X; sy+=Y; nn++; });
      const c=o.p.centro; o.cx=c?(c[0]*k-x0)*s:(sx/nn-x0)*s; o.cy=c?(-c[1]-y0)*s:(sy/nn-y0)*s; });
    return proyLotes.c={polys,W,H};
  }
  const filaDe = n => M.filas.find(r=>r.n===n) || null;
  const sinTilde = t => String(t||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase();
  function tarjetaLote(n){
    if(!n) return '<div class="gzMapaCard vacia">Toca un lote en el plano o búscalo arriba.</div>';
    const pr=(proyLotes().polys.find(o=>o.n===n)||{}).p; if(!pr) return '<div class="gzMapaCard vacia">No existe el lote '+n+'.</div>';
    const r=filaDe(n), e=r?r.e:"disponible";
    let h='<div class="gzMapaCard"><div class="hd"><b>Lote '+n+'</b><span class="gzChip '+(e==="vendido"?"ven":e==="separado"?"sep":"disp")+'">'+estadoTxt(e)+'</span></div>'+
      '<dl><dt>Área</dt><dd>'+m2f(pr.area_m2||0)+(pr.area_proteccion_m2?' <span class="mut">('+m2f(pr.area_util_m2||0)+' útil)</span>':'')+'</dd>';
    if(!r){ const pv=precio(pr,4); h+='<dt>Precio vigente</dt><dd>'+(pv?cop(pv):SIN)+'</dd></dl><p class="gzSub" style="margin:8px 0 0">Lote disponible: no tiene negocio ni pagos.</p></div>'; return h; }
    const nd=docsOk()?docsDe("lote",n).length:0;
    h+='<dt>Canal</dt><dd>'+(r.canal&&CANAL[r.canal]?esc(CANAL[r.canal].t):'Sin canal')+'</dd>'+
      '<dt>Cliente</dt><dd>'+esc(r.cliente||"—")+'</dd>'+
      '<dt>Valor pactado</dt><dd>'+(r.pactado?cop(r.pactado):'<span class="nd">'+SIN+'</span>')+'</dd>'+
      '<dt>Recaudado</dt><dd>'+cop(r.recTot)+(r.pactado?' <span class="mut">('+Math.round(r.recTot/r.pactado*100)+' %)</span>':'')+'</dd>'+
      (r.saldo!=null?'<dt>Saldo</dt><dd>'+cop(r.saldo)+'</dd>':'')+
      '<dt>Próximo pago</dt><dd>'+(r.mora>0?'<span class="gzChip mora">Mora '+mm(r.mora)+'</span>':r.prox?mm(r.prox.valor)+' · '+mesLargo(r.prox.mes):(r.q.length?'Pagado':'Sin forma de pago'))+'</dd>'+
      '<dt>Documentos</dt><dd>'+nd+'</dd></dl>'+
      '<button class="gzBtn" data-lote="'+n+'">Abrir ficha: pagos y documentos</button></div>';
    return h;
  }
  function seccionMapa(){
    const P=proyLotes(), cnt={vendido:0,separado:0,disponible:0};
    let paths="", nums="";
    P.polys.forEach(o=>{ const r=filaDe(o.n), e=r?r.e:"disponible"; cnt[e]++;
      const apaga = mapaCanal!=="todos" && !(r && (r.canal||"sin")===mapaCanal);
      paths+='<path d="'+o.d+'" data-ln="'+o.n+'" fill="'+C_EST[e]+'" class="'+(apaga?'apaga ':'')+(mapaSel===o.n?'sel':'')+'"><title>Lote '+o.n+' · '+estadoTxt(e)+(r&&r.cliente?' · '+esc(r.cliente):'')+'</title></path>';
      nums+='<text x="'+o.cx.toFixed(1)+'" y="'+o.cy.toFixed(1)+'">'+o.n+'</text>'; });
    const ch=(v,t)=>'<button data-mc="'+v+'" class="'+(mapaCanal===v?"on":"")+'">'+t+'</button>';
    return '<section class="gzSec"><h3>Estado de ventas hoy</h3><p class="gzSub">Toca un lote para ver lo cargado y registrar pagos. Busca por número de lote o por el nombre del cliente.</p>'+
      '<div class="gzMapa"><div class="gzMapaSvg"><svg viewBox="-12 -12 '+(P.W+24)+' '+(P.H+24)+'" role="img" aria-label="Plano de los lotes por estado de venta">'+paths+'<g class="nums">'+nums+'</g></svg></div>'+
      '<div class="gzMapaLado"><input id="gzBus" type="search" placeholder="Buscar: número de lote o cliente" autocomplete="off" aria-label="Buscar lote o cliente"><div id="gzBusR" class="gzBusR"></div>'+
        '<div class="gzLey"><span><i style="background:'+C_EST.vendido+'"></i>Vendidos '+cnt.vendido+'</span><span><i style="background:'+C_EST.separado+'"></i>Separados '+cnt.separado+'</span><span><i style="background:'+C_EST.disponible+'"></i>Disponibles '+cnt.disponible+'</span></div>'+
        '<div class="gzF" style="margin:10px 0 0"><span class="lab">Resaltar</span>'+ch("todos","Todos")+ch("fajardo",CANAL.fajardo.corto)+ch("c21",CANAL.c21.corto)+'</div>'+
        '<div id="gzMapaCard">'+tarjetaLote(mapaSel)+'</div></div></div></section>';
  }
  function engancharMapa(L){
    const svg=L.querySelector(".gzMapaSvg svg"); if(!svg) return;
    const card=L.querySelector("#gzMapaCard");
    const elegir=n=>{ mapaSel=n; svg.querySelectorAll("path.sel").forEach(x=>x.classList.remove("sel"));
      const pth=svg.querySelector('path[data-ln="'+n+'"]'); if(pth){ pth.classList.add("sel"); pth.parentNode.insertBefore(pth, svg.querySelector("g.nums")); }
      card.innerHTML=tarjetaLote(n); card.querySelectorAll("[data-lote]").forEach(el=>el.onclick=()=>editor(+el.dataset.lote)); };
    svg.querySelectorAll("path[data-ln]").forEach(pth=>pth.onclick=()=>elegir(+pth.dataset.ln));
    L.querySelectorAll("[data-mc]").forEach(b=>b.onclick=()=>{ mapaCanal=b.dataset.mc; pintar(); });
    const inp=L.querySelector("#gzBus"), res=L.querySelector("#gzBusR");
    inp.oninput=()=>{ const q=inp.value.trim(); res.innerHTML="";
      if(!q) return;
      if(/^\d{1,3}$/.test(q)){ const n=+q; if(proyLotes().polys.some(o=>o.n===n)) elegir(n); return; }
      const t=sinTilde(q), hits=M.filas.filter(r=>sinTilde(r.cliente).includes(t)).slice(0,8);
      res.innerHTML = hits.length ? hits.map(r=>'<button data-lsel="'+r.n+'"><b>Lote '+r.n+'</b> · '+esc(r.cliente)+'</button>').join("") : '<span class="mut">Ningún cliente con ese nombre.</span>';
      res.querySelectorAll("[data-lsel]").forEach(b=>b.onclick=()=>{ elegir(+b.dataset.lsel); res.innerHTML=""; }); };
    inp.onkeydown=ev=>{ if(ev.key==="Enter"){ const b=res.querySelector("[data-lsel]"); if(b) b.click(); else if(mapaSel && filaDe(mapaSel)) editor(mapaSel); } };
    if(mapaSel) elegir(mapaSel);
  }

  /* ------------------------------ armazón ------------------------------ */
  function abrir(){
    if(!ROL.esVentas()){ ROL.hoja(); avisar("Entra como administrador de gerencia para ver el tablero.", 4500); return; }
    css();
    if(!raiz){
      raiz=document.createElement("div"); raiz.id="gzP"; raiz.setAttribute("role","dialog"); raiz.setAttribute("aria-label","Tablero gerencial");
      raiz.innerHTML =
        '<div class="gzH"><div class="gzT"><div><span class="eb">Laureles Campestre · gerencia</span><h2>Tablero gerencial</h2></div><div class="sp"></div>'+
          '<span class="corte" id="gzCorte"></span>'+
          '<button class="gzHB" id="gzDoc" title="Subir un contrato, factura, recibo o documento de la parcelación">＋ <span class="tx">Cargar documento</span></button>'+
          '<button class="gzHB" id="gzAct" title="Volver a cargar de la base de datos">↻ <span class="tx">Actualizar</span></button>'+
          '<button class="gzHB" id="gzImp" title="Informe gerencial para imprimir o guardar en PDF">⎙ <span class="tx">Informe PDF</span></button>'+
          '<button class="gzHB" id="gzCsv" title="Cartera en hoja de cálculo">⤓ <span class="tx">Cartera CSV</span></button>'+
          '<button class="gzHB x" id="gzX" aria-label="Cerrar el tablero">×</button></div>'+
          '<div class="gzTabs" role="tablist">'+
            '<button data-t="resumen">Resumen</button><button data-t="tabla">Tabla general</button><button data-t="cartera">Cartera y pagos</button>'+
            '<button data-t="meses">Recaudo por mes</button><button data-t="docs">Parcelación</button><button data-t="dia">Día a día</button></div></div>'+
        '<div class="gzL"></div>';
      document.body.appendChild(raiz);
      raiz.querySelector("#gzX").onclick=cerrar;
      raiz.querySelector("#gzAct").onclick=cargar;
      raiz.querySelector("#gzDoc").onclick=()=>{ if(M) formDoc({ambito:"parcelacion", cat:"licencia"}); };
      raiz.querySelector("#gzImp").onclick=informe;
      raiz.querySelector("#gzCsv").onclick=csv;
      raiz.querySelectorAll(".gzTabs button").forEach(b=>b.onclick=()=>{ tab=b.dataset.t; pintar(); raiz.querySelector(".gzL").scrollTop=0; });
      addEventListener("keydown",ev=>{ if(ev.key!=="Escape" || !raiz || raiz.hidden) return; const ed=document.querySelector(".gzEd"); if(ed) ed.remove(); else cerrar(); });
    }
    raiz.hidden=false; document.documentElement.style.overflow="hidden";
    cargar();
  }
  function cerrar(){ if(raiz) raiz.hidden=true; document.documentElement.style.overflow=""; }
  function pintarCargando(){ const L=raiz&&raiz.querySelector(".gzL"); if(L && !M) L.innerHTML='<div class="gzMsg">Cargando el tablero…</div>'; }
  function pintarSinPermiso(){
    const L=raiz.querySelector(".gzL");
    L.innerHTML='<div class="gzMsg"><b>Este tablero es sólo para la gerencia.</b><br>Tu sesión ('+esc(ROL.correo())+') es de asesor: puedes separar y vender lotes y ver los prospectos, '+
      'pero la cartera y los recaudos los ve únicamente la gerencia.</div>';
  }
  function pintar(){
    if(!raiz || !M) return;
    raiz.querySelector("#gzCorte").textContent = "Corte: "+D.cuando.toLocaleString("es-CO",{dateStyle:"medium",timeStyle:"short"});
    const alertas = alertasDe().filter(a=>a.nivel==="rojo").length;
    raiz.querySelectorAll(".gzTabs button").forEach(b=>{ b.classList.toggle("on", b.dataset.t===tab); b.setAttribute("aria-selected", b.dataset.t===tab);
      if(b.dataset.t==="dia") b.innerHTML='Día a día'+(alertas?'<span class="nb">'+alertas+'</span>':'');
      if(b.dataset.t==="resumen"){ const ps=(D.sols||[]).filter(x=>x.estado==="pendiente").length; b.innerHTML='Resumen'+(ps?'<span class="nb" title="Solicitudes de separación por aprobar">'+ps+'</span>':''); } });
    const L=raiz.querySelector(".gzL");
    L.innerHTML='<div class="gzW'+(tab==="tabla"?' ancho':'')+'">'+({resumen:vResumen, tabla:vTabla, cartera:vCartera, meses:vMeses, docs:vDocs, dia:vDia}[tab]||vResumen)()+'</div>';
    enganchar(L);
  }

  /* ------------------------------ vistas ------------------------------ */
  function kpi(t, v, d, cls){ return '<div class="'+(cls||"")+'"><small>'+t+'</small><b>'+v+'</b>'+(d?'<span>'+d+'</span>':'')+'</div>'; }
  function vResumen(){ return seccionSolicitudes()+seccionMapa()+seccionPuesta()+vResumen0(); }
  /* solicitudes de separación que mandan los agentes: se aprueban o rechazan aquí */
  function seccionSolicitudes(){
    const S2=(D.sols||[]), pend=S2.filter(x=>x.estado==="pendiente"), hechas=S2.filter(x=>x.estado!=="pendiente").slice(0,8);
    if(!pend.length && !hechas.length) return "";
    const estadoLote=n=>{ const r=filaDe(n); return r?r.e:"disponible"; };
    const tarjeta=x=>{ const pr=(proyLotes().polys.find(o=>o.n===x.lote)||{}).p, pv=pr?precio(pr,4):0, e=estadoLote(x.lote);
      return '<div class="gzSol"><div class="hd"><b>Lote '+x.lote+'</b><span class="gzChip '+(e==="disponible"?"disp":"ven")+'">'+(e==="disponible"?"Disponible":estadoTxt(e)+": ya no se puede")+'</span></div>'+
        '<dl><dt>Cliente</dt><dd>'+esc(x.cliente)+'</dd><dt>Agente</dt><dd>'+esc(x.solicitado_por||"—")+(x.canal&&CANAL[x.canal]?' · '+esc(CANAL[x.canal].corto):'')+'</dd>'+
        '<dt>Enviada</dt><dd>'+fhA(x.creado)+'</dd>'+(pv?'<dt>Precio vigente</dt><dd>'+cop(pv)+'</dd>':'')+'</dl>'+
        (x.notas?'<p class="nt">'+esc(x.notas)+'</p>':'')+
        '<div class="ac"><button class="gzMini" data-sapr="'+x.id+'"'+(e!=="disponible"?' disabled':'')+'>Aprobar y separar</button> <button class="gzMini sec" data-srech="'+x.id+'">Rechazar</button></div></div>'; };
    const fila=x=>'<div><span class="cu">'+fhA(x.resuelta_en||x.creado)+'</span><span class="tx"><b>Lote '+x.lote+'</b> · '+esc(x.cliente)+' · '+esc(x.solicitado_por||"")+'<br><span class="mut">'+
      ({aprobada:"Aprobó",rechazada:"Rechazó",cancelada:"Canceló"}[x.estado]||x.estado)+': <b>'+esc(x.resuelta_por||"")+'</b>'+(x.motivo?' · '+esc(x.motivo):'')+'</span></span></div>';
    return '<section class="gzSec'+(pend.length?' gzSecAlerta':'')+'"><h3>Solicitudes de separación'+(pend.length?' · '+pend.length+' por aprobar':'')+'</h3>'+
      '<p class="gzSub">Las envían los agentes desde la ficha del lote. Al aprobar, el lote queda <b>separado</b> a nombre del agente y del cliente, y queda firmado con tu nombre.</p>'+
      (pend.length?'<div class="gzSolG">'+pend.map(tarjeta).join("")+'</div>':'<div class="gzMsg" style="padding:10px 0">No hay solicitudes por aprobar.</div>')+
      (hechas.length?'<details class="gzMas"><summary>Últimas resueltas ('+hechas.length+')</summary><div class="gzLst">'+hechas.map(fila).join("")+'</div></details>':'')+'</section>';
  }
  /* qué tan completa está la información de los negocios */
  function seccionPuesta(){
    const F=M.filas, n=F.length; if(!n) return "";
    const c={precio:F.filter(r=>r.pactado).length, plan:F.filter(r=>r.q.length).length, pagos:F.filter(r=>r.rs.length).length,
             contrato: docsOk()?F.filter(r=>docsDe("lote",r.n,"contrato").length).length:0, aldia:F.filter(r=>r.q.length && r.mora===0).length};
    const barra=(t,k,filtro,txt)=>{ const pc=Math.round(k/n*100);
      return '<div class="gzPu"><div class="t"><b>'+t+'</b><span>'+k+' de '+n+'</span></div><div class="b"><i style="width:'+pc+'%"></i></div>'+
        (k<n?'<button class="gzMini sec" data-ir="'+filtro+'">Ver los '+(n-k)+' '+txt+'</button>':'<span class="gzChip okc">Completo</span>')+'</div>'; };
    return '<section class="gzSec"><h3>Puesta al día de la cartera</h3><p class="gzSub">Qué tan completa está la información de los '+n+' negocios. Entre más completa, más confiables son la mora, las proyecciones y los informes.</p>'+
      '<div class="gzPuG">'+barra("Con precio pactado",c.precio,"sinprecio","sin precio")+barra("Con forma de pago",c.plan,"sin","sin forma de pago")+
        barra("Con pagos registrados",c.pagos,"sinpagos","sin pagos")+(docsOk()?barra("Con contrato cargado",c.contrato,"sincontrato","sin contrato"):"")+'</div></section>';
  }
  function vResumen0(){
    const T=M.T, tot=86, comp=T.sep+T.ven;
    const et=ETAPAS.find(e=>e.n===S.etapa)||ETAPAS[0], inv=T.inv.find(x=>x.et.n===et.n);
    const a=+T.anio;
    let h='<section class="gzSec"><h3>Inventario</h3><p class="gzSub">Estado real de los '+tot+' lotes en la base de datos, con lo separado y vendido por cada canal.</p>'+
      '<div class="gzK">'+
        kpi("Disponibles", T.disp, inv ? "Valen "+mm(inv.v)+" a precio vigente" : "")+
        kpi("Separados", T.sep, CANAL.fajardo.corto+" "+T.canal.fajardo.sep+" · Century 21 "+T.canal.c21.sep+(T.canal.sin.sep?" · sin canal "+T.canal.sin.sep:""))+
        kpi("Vendidos", T.ven, CANAL.fajardo.corto+" "+T.canal.fajardo.ven+" · Century 21 "+T.canal.c21.ven+(T.canal.sin.ven?" · sin canal "+T.canal.sin.ven:""))+
        kpi("Comprometido", Math.round(comp/tot*100)+" %", comp+" de "+tot+" lotes separados o vendidos")+
      '</div>'+
      '<div style="margin-top:14px" class="gzBar" role="img" aria-label="'+T.ven+' vendidos, '+T.sep+' separados, '+T.disp+' disponibles">'+
        seg(T.ven,"#C0392B","Vendidos")+seg(T.sep,"#C48A2A","Separados")+seg(T.disp,"#4C8862","Disponibles")+'</div>'+
      '<div class="gzLey"><span><i style="background:#C0392B"></i>Vendidos '+T.ven+'</span><span><i style="background:#C48A2A"></i>Separados '+T.sep+'</span><span><i style="background:#4C8862"></i>Disponibles '+T.disp+'</span></div></section>';
    function seg(n,c,t){ return n ? '<i style="flex:'+n+';background:'+c+'" title="'+t+': '+n+'">'+(n>=4?n:"")+'</i>' : ""; }

    h+='<div class="gzG2"><section class="gzSec"><h3>Por canal</h3><p class="gzSub">Precio pactado y recaudo sólo de los negocios que tienen el precio registrado.</p><div class="gzTb"><table class="media"><thead><tr><th>Canal</th><th class="n">Separados</th><th class="n">Vendidos</th><th class="n">Total</th><th class="n">Pactado</th><th class="n">Recaudado</th></tr></thead><tbody>'+
      ["fajardo","c21","sin"].filter(k=>k!=="sin"||T.canal.sin.sep+T.canal.sin.ven).map(k=>{ const c=T.canal[k];
        return '<tr><td>'+(CANAL[k]?'<i class="gzDot" style="background:'+CANAL[k].c+'"></i>'+esc(CANAL[k].corto):'Sin canal')+'</td><td class="n">'+c.sep+'</td><td class="n">'+c.ven+'</td><td class="n"><b>'+(c.sep+c.ven)+'</b></td>'+
          '<td class="n">'+(c.n?mm(c.pact)+'<div class="mut">'+c.n+' con precio</div>':'<span class="nd">'+SIN+'</span>')+'</td><td class="n">'+(c.rec?mm(c.rec):'$0')+'</td></tr>'; }).join("")+
      '<tr class="tot"><td>Total</td><td class="n">'+T.sep+'</td><td class="n">'+T.ven+'</td><td class="n">'+comp+'</td><td class="n">'+mm(T.pactado)+'</td><td class="n">'+mm(T.recaudado)+'</td></tr></tbody></table></div></section>'+

      '</div>';

    const cobertura = T.neg ? Math.round(T.conPlan/T.neg*100) : 0;
    h+='<section class="gzSec"><h3>Recaudo</h3><p class="gzSub">Programado según la forma de pago registrada de cada negocio, menos lo ya recibido. Las cuotas se cuentan vencidas cuando termina su mes.</p>'+
      (T.conPlan<T.neg ? '<div class="gzAviso" style="margin-bottom:12px"><b>Forma de pago registrada en '+T.conPlan+' de '+T.neg+' negocios ('+cobertura+' %).</b> Las proyecciones sólo suman esos '+T.conPlan+'. '+
        'Los otros '+(T.neg-T.conPlan)+' aparecen como '+SIN+' en Cartera y pagos: ábrelos ahí y registra el precio y el plan.'+
        (T.sinPrecioE1?' Como referencia, los lotes sin precio registrado valen '+mm(T.sinPrecioE1)+' al precio vigente (no es lo pactado).':'')+'</div>' : '')+
      '<div class="gzK">'+
        kpi("Recaudado a hoy", mm(T.recaudado), (k=>k+(k===1?" pago registrado":" pagos registrados"))(D.recaudos.filter(x=>!x.anulado).length), "ok")+
        kpi("Por recaudar a dic-"+String(a).slice(2), mm(T.pend1), "Lo programado hasta el 31 de diciembre de "+a+" que aún no entra")+
        kpi("Por recaudar en "+(a+1), mm(T.pend2), "Programado entre enero y diciembre de "+(a+1))+
        kpi("Por recaudar en "+(a+2), mm(T.pend3), "Programado en "+(a+2)+" (incluye la cuota final)")+
        kpi("En mora", mm(T.mora), M.filas.filter(r=>r.mora>0).length+" negocios con cuotas vencidas sin pagar", T.mora>0?"mal":"")+
      '</div></section>';

    const tipos=T.tipos, medios=Object.keys(MEDIOS).filter(k=>T.medProg[k]||T.medRec[k]);
    h+='<div class="gzG2"><section class="gzSec"><h3>Formas de pago</h3><p class="gzSub">Cómo quedó pactado cada negocio separado o vendido.</p><div class="gzTb"><table><thead><tr><th>Forma de pago</th><th class="n">Negocios</th></tr></thead><tbody>'+
      Object.keys(tipos).sort((x,y)=>tipos[y]-tipos[x]).map(k=>'<tr><td>'+({sin:'<span class="nd">'+SIN+'</span> · sin registrar', por_definir:'Precio registrado, cronograma por definir', personalizado:'Personalizado (pagos pactados aparte)', estandar:'Plan estándar: 20 % inicial, cuotas y cuota final'}[k] || k)+'</td><td class="n">'+tipos[k]+'</td></tr>').join("")+
      '</tbody></table></div></section>'+
      '<section class="gzSec"><h3>Medios de pago</h3><p class="gzSub">Programado y recibido según el medio: dinero, vehículos, CDT, inmuebles.</p>'+
      (medios.length ? '<div class="gzTb"><table><thead><tr><th>Medio</th><th class="n">Programado</th><th class="n">Recibido</th></tr></thead><tbody>'+
        medios.map(k=>'<tr><td>'+MEDIOS[k]+'</td><td class="n">'+mm(T.medProg[k]||0)+'</td><td class="n">'+mm(T.medRec[k]||0)+'</td></tr>').join("")+'</tbody></table></div>'
        : '<div class="gzMsg" style="padding:14px 0">Aún no hay cronogramas ni pagos registrados.</div>')+
      '</section></div>';
    return h;
  }

  function vCartera(){
    let f=M.filas.filter(r=>(filtroC==="todos"||(r.canal||"sin")===filtroC) && (filtroE==="todos"||r.e===filtroE) &&
      (filtroP==="todos" || (filtroP==="sin" && !r.q.length) || (filtroP==="mora" && r.mora>0) || (filtroP==="mes" && r.prox && r.prox.mes<=M.hoyM) ||
       (filtroP==="sinprecio" && !r.pactado) || (filtroP==="sincontrato" && docsOk() && !docsDe("lote",r.n,"contrato").length) || (filtroP==="sinpagos" && !r.rs.length)) &&
      (!buscaC || String(r.n)===buscaC.trim() || sinTilde(r.cliente).includes(sinTilde(buscaC))));
    const chips=(nom, val, ops)=>'<span class="lab">'+nom+'</span>'+ops.map(o=>'<button data-'+val+'="'+o[0]+'" class="'+(({c:filtroC,e:filtroE,p:filtroP})[val]===o[0]?"on":"")+'">'+o[1]+'</button>').join("");
    let h='<section class="gzSec"><h3>Cartera y pagos</h3><p class="gzSub">Toca un lote para registrar o corregir su precio pactado, la forma de pago y los pagos recibidos.</p>'+
      '<div class="gzF">'+chips("Canal","c",[["todos","Todos"],["fajardo",CANAL.fajardo.corto],["c21","Century 21"]])+'</div>'+
      '<div class="gzF">'+chips("Estado","e",[["todos","Todos"],["vendido","Vendidos"],["separado","Separados"]])+'<span style="width:10px"></span>'+
        chips("Ver","p",[["todos","Todo"],["mora","En mora"],["mes","Pagan este mes"],["sin","Sin forma de pago"],["sinprecio","Sin precio"],["sinpagos","Sin pagos registrados"],["sincontrato","Sin contrato"]])+'</div>'+
      '<div class="gzF"><input id="gzBusC" type="search" class="gzBusC" placeholder="Buscar lote o cliente" value="'+esc(buscaC)+'" aria-label="Buscar lote o cliente"></div>'+
      '<div class="gzTb"><table class="ancha"><thead><tr><th>Lote</th><th>Estado</th><th>Cliente</th><th>Forma de pago</th><th class="n">Pactado</th><th class="n">Recaudado</th><th class="n">Saldo</th><th>Próximo pago</th></tr></thead><tbody>';
    let sp=0, sr=0, ss=0;
    f.forEach(r=>{
      if(r.pactado) sp+=r.pactado; sr+=r.recTot; if(r.saldo!=null) ss+=r.saldo;
      const fp = !r.plan ? '<span class="nd">'+SIN+'</span>' :
        (r.q.length ? (r.plan.tipo==="etapa" ? "Plan estándar" : "Personalizado")+'<div class="mut">'+r.q.length+' pagos · hasta '+mesTxt(r.q[r.q.length-1].mes)+'</div>' : 'Por definir<div class="mut">sólo precio</div>');
      const prox = r.prox ? (r.mora>0 ? '<span class="gzChip mora">Mora '+mm(r.mora)+'</span><div class="mut">desde '+mesTxt(primerVencido(r))+'</div>' :
          '<b>'+mm(r.prox.valor)+'</b><div class="mut">'+mesLargo(r.prox.mes)+' · '+MEDIOS[r.prox.medio]+'</div>') :
        (r.q.length ? '<span class="gzChip okc">Pagado</span>' : '<span class="mut">—</span>');
      h+='<tr class="clic" data-lote="'+r.n+'"><td><b>'+r.n+'</b></td><td><span class="gzChip '+(r.e==="vendido"?"ven":"sep")+'">'+estadoTxt(r.e)+'</span><div class="mut">'+(r.canal&&CANAL[r.canal]?'<i class="gzDot" style="background:'+CANAL[r.canal].c+'"></i>'+esc(CANAL[r.canal].corto):'Sin canal')+'</div></td>'+
        '<td>'+(r.clientePend?'<span class="nd">'+esc(r.cliente||"Sin nombre")+'</span>':esc(r.cliente))+'<div class="mut">'+(r.desde?(r.e==="vendido"?"Vendido ":"Separado ")+fecha(r.desde):'')+'</div></td>'+
        '<td>'+fp+'</td><td class="n">'+(r.pactado?mm(r.pactado):'<span class="nd">'+SIN+'</span>')+'</td>'+
        '<td class="n">'+mm(r.recTot)+(r.pactado?'<div class="mut">'+Math.round(r.recTot/r.pactado*100)+' %</div>':'')+'</td>'+
        '<td class="n">'+(r.saldo!=null?mm(r.saldo):'<span class="mut">—</span>')+'</td><td>'+prox+'</td></tr>';
    });
    if(!f.length) h+='<tr><td colspan="8" class="mut" style="text-align:center;padding:24px">Ningún negocio con este filtro.</td></tr>';
    else h+='<tr class="tot"><td colspan="4">'+f.length+' negocios</td><td class="n">'+mm(sp)+'</td><td class="n">'+mm(sr)+'</td><td class="n">'+mm(ss)+'</td><td></td></tr>';
    h+='</tbody></table></div></section>';
    return h;
  }
  function primerVencido(r){ let a=0; for(const x of r.q){ a+=x.valor; if(a>r.recTot+0.5) return x.mes; } return null; }

  function vMeses(){
    const S2=serieMeses(canalMes), a=+M.T.anio;
    const anios={}; S2.forEach(o=>{ const y=o.m.slice(0,4); (anios[y]=anios[y]||{prog:0,real:0}); anios[y].prog+=o.prog; anios[y].real+=o.real; });
    let h='<section class="gzSec"><h3>Recaudo por mes</h3><p class="gzSub">Barras ámbar: lo programado en los cronogramas registrados. Barras verdes: lo recibido según los pagos registrados. Pasa el cursor por un mes para ver los valores.</p>'+
      '<div class="gzF"><span class="lab">Canal</span>'+[["todos","Todos"],["fajardo",CANAL.fajardo.corto],["c21","Century 21"]].map(o=>'<button data-cm="'+o[0]+'" class="'+(canalMes===o[0]?"on":"")+'">'+o[1]+'</button>').join("")+'</div>'+
      (M.T.conPlan<M.T.neg?'<div class="gzAviso" style="margin-bottom:12px">Lo programado sólo incluye los '+M.T.conPlan+' negocios con cronograma registrado de '+M.T.neg+'.</div>':'')+
      grafica(S2)+
      '<div class="gzLey"><span><i style="background:'+C_PROG+'"></i>Programado</span><span><i style="background:'+C_REAL+'"></i>Recibido</span><span><i style="background:none;border-left:2px dashed #6B7367;border-radius:0;width:2px"></i>Mes actual</span></div></section>';
    h+='<section class="gzSec"><h3>Por año</h3><div class="gzTb"><table><thead><tr><th>Año</th><th class="n">Programado</th><th class="n">Recibido</th><th class="n">Diferencia</th></tr></thead><tbody>'+
      Object.keys(anios).sort().map(y=>'<tr><td><b>'+y+'</b></td><td class="n">'+mm(anios[y].prog)+'</td><td class="n">'+mm(anios[y].real)+'</td><td class="n">'+mm(anios[y].real-anios[y].prog)+'</td></tr>').join("")+
      '</tbody></table></div></section>';
    h+='<section class="gzSec"><h3>Mes a mes</h3><div class="gzTb"><table class="media"><thead><tr><th>Mes</th><th class="n">Programado</th><th class="n">Recibido</th><th class="n">Programado acumulado</th><th class="n">Recibido acumulado</th></tr></thead><tbody>'+
      S2.filter(o=>o.prog||o.real||o.m===M.hoyM).map(o=>'<tr'+(o.m===M.hoyM?' style="background:#FBF6EA"':'')+'><td>'+mesLargo(o.m)+(o.m===M.hoyM?' <span class="gzChip al">este mes</span>':'')+'</td><td class="n">'+(o.prog?mm(o.prog):'—')+'</td><td class="n">'+(o.real?mm(o.real):'—')+'</td><td class="n">'+mm(o.ap)+'</td><td class="n">'+mm(o.ar)+'</td></tr>').join("")+
      '</tbody></table></div></section>';
    return h;
  }
  function grafica(S2){
    const n=S2.length, bw=11, gap=3, slot=bw*2+gap+12, padL=58, padB=34, padT=14, H=250, W=padL+n*slot+10;
    const max=Math.max(1, ...S2.map(o=>Math.max(o.prog,o.real)));
    const paso=[1e6,2e6,5e6,1e7,2e7,5e7,1e8,2e8,5e8,1e9,2e9,5e9].find(p=>max/p<=5)||1e10, top=Math.ceil(max/paso)*paso;
    const y=v=>padT+(H-padT-padB)*(1-v/top), alto=v=>Math.max(v>0?2:0,(H-padT-padB)*v/top);
    let g='';
    for(let v=0; v<=top+1; v+=paso){ g+='<line x1="'+padL+'" x2="'+(W-6)+'" y1="'+y(v)+'" y2="'+y(v)+'" stroke="#E4E1D6" stroke-width="1"/><text x="'+(padL-8)+'" y="'+(y(v)+4)+'" text-anchor="end">'+(v>=1e9?(v/1e9).toLocaleString("es-CO")+" mil M":(v/1e6).toLocaleString("es-CO")+" M")+'</text>'; }
    S2.forEach((o,i)=>{
      const x=padL+i*slot+6;
      if(o.m===M.hoyM) g+='<line x1="'+(x+bw+gap/2)+'" x2="'+(x+bw+gap/2)+'" y1="'+padT+'" y2="'+(H-padB)+'" stroke="#6B7367" stroke-dasharray="4 3" stroke-width="1.2"/>';
      if(o.prog) g+='<path d="'+barra(x,y(o.prog),bw,alto(o.prog))+'" fill="'+C_PROG+'"/>';
      if(o.real) g+='<path d="'+barra(x+bw+gap,y(o.real),bw,alto(o.real))+'" fill="'+C_REAL+'"/>';
      const mes=+o.m.slice(5);
      if(mes===1||i===0||mes===7) g+='<text x="'+(x+bw)+'" y="'+(H-padB+16)+'" text-anchor="middle">'+mesTxt(o.m)+'</text>';
      else g+='<text x="'+(x+bw)+'" y="'+(H-padB+16)+'" text-anchor="middle" style="font-size:9.5px">'+MESES[mes-1].charAt(0).toUpperCase()+'</text>';
      g+='<rect class="hit" data-i="'+i+'" x="'+(x-5)+'" y="'+padT+'" width="'+slot+'" height="'+(H-padT-padB+20)+'" fill="transparent"/>';
    });
    g+='<line x1="'+padL+'" x2="'+(W-6)+'" y1="'+(H-padB)+'" y2="'+(H-padB)+'" stroke="#B9B6A8"/>';
    graf=S2;
    return '<div class="gzGraf" id="gzGraf"><svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Recaudo programado y recibido por mes">'+g+'</svg><div class="gzTip" hidden></div></div>';
  }
  let graf=null;
  function barra(x,y0,w,h){ if(h<=0) return ""; const r=Math.min(4,h/2,w/2), yb=y0+h;
    return "M"+x+","+yb+"V"+(y0+r)+"Q"+x+","+y0+" "+(x+r)+","+y0+"H"+(x+w-r)+"Q"+(x+w)+","+y0+" "+(x+w)+","+(y0+r)+"V"+yb+"Z"; }

  function alertasDe(){
    if(!M) return [];
    const A=[];
    M.filas.filter(r=>r.mora>0).forEach(r=>A.push({nivel:"rojo", lote:r.n, t:"Lote "+r.n+" en mora: "+cop(r.mora)+" vencidos sin pagar desde "+mesLargo(primerVencido(r))+".", v:r.mora}));
    M.filas.filter(r=>r.prox && r.prox.mes===M.hoyM && r.mora===0).forEach(r=>A.push({nivel:"amar", lote:r.n, t:"Lote "+r.n+" debe pagar este mes "+cop(r.prox.valor)+" ("+MEDIOS[r.prox.medio]+(r.prox.concepto?", "+r.prox.concepto:"")+").", v:r.prox.valor}));
    M.filas.filter(r=>r.prox && r.prox.mes===sumaMes(M.hoyM,1) && r.mora===0).forEach(r=>A.push({nivel:"info", lote:r.n, t:"Lote "+r.n+" paga el próximo mes "+cop(r.prox.valor)+".", v:r.prox.valor}));
    if(docsOk()){
      D.docs.filter(d=>d.ambito==="parcelacion" && !d.retirado).forEach(d=>{ const v=venceDe(d); if(!v || v.n>30) return;
        A.push({nivel:v.n<0?"rojo":"amar", t:catTxt("parcelacion",d.categoria)+" · "+d.titulo+": "+(v.n<0?"vencido desde el "+fecha(d.vence+"T12:00:00"):"vence en "+v.n+(v.n===1?" día":" días")+" ("+fecha(d.vence+"T12:00:00")+")")+".", v:0}); });
      D.docs.filter(d=>d.ambito==="lote" && !d.retirado).forEach(d=>{ const v=venceDe(d); if(!v || v.n>30) return;
        A.push({nivel:v.n<0?"rojo":"amar", lote:d.lote, t:"Lote "+d.lote+" · "+d.titulo+": "+(v.n<0?"vencido":"vence en "+v.n+" días")+".", v:0}); });
      const sinCon=M.filas.filter(r=>r.e==="vendido" && !docsDe("lote",r.n,"contrato").length);
      if(sinCon.length) A.push({nivel:"info", t:sinCon.length+" lotes vendidos sin contrato cargado: "+sinCon.map(r=>r.n).join(", ")+"."});
    }
    (D.sols||[]).filter(x=>x.estado==="pendiente").forEach(x=>A.push({nivel:"amar", lote:x.lote, t:"Solicitud de separación del lote "+x.lote+" para "+x.cliente+" ("+(x.solicitado_por||"agente")+"): por aprobar en Resumen.", v:0}));
    const sinPlan=M.filas.filter(r=>!r.q.length);
    if(sinPlan.length) A.push({nivel:"amar", t:sinPlan.length+" negocios sin forma de pago registrada: lotes "+sinPlan.map(r=>r.n).join(", ")+"."});
    const sinCli=M.filas.filter(r=>r.clientePend);
    if(sinCli.length) A.push({nivel:"amar", t:sinCli.length+" negocios sin el nombre del cliente confirmado: lotes "+sinCli.map(r=>r.n).join(", ")+"."});
    M.filas.filter(r=>r.e==="separado" && r.desde && dias(r.desde)>30).forEach(r=>A.push({nivel:"info", lote:r.n, t:"Lote "+r.n+" lleva "+dias(r.desde)+" días separado sin pasar a vendido.", v:0}));
    if(M.T.huerfanos.length) A.push({nivel:"info", t:"Hay forma de pago registrada en lotes que hoy están disponibles (liberados): "+M.T.huerfanos.join(", ")+". No se suman en el tablero."});
    return A;
  }
  /* cuotas pendientes: las vencidas se agrupan por lote; las próximas se listan una por una */
  function agendaCobros(diasAdelante){
    const hoy=new Date(); hoy.setHours(0,0,0,0); const lim=new Date(hoy.getTime()+diasAdelante*864e5);
    const venceEl=(m,d)=>{ const [a,b]=m.split("-").map(Number); const ult=new Date(a,b,0).getDate(); return new Date(a,b-1,Math.min(d||ult,ult)); };
    const items=[];
    M.filas.forEach(r=>{ if(!r.q.length) return;
      let acum=0, venc=[];
      for(const x of r.q){ const antes=acum; acum+=x.valor; const pend=Math.min(x.valor, Math.max(0, acum-Math.max(r.recTot,antes))); if(pend<=0.5) continue;
        const f=venceEl(x.mes,x.dia); if(f<hoy) venc.push({x,f,pend}); else if(f<=lim) items.push({n:r.n, r, f, valor:pend, concepto:x.concepto, dia:x.dia, mes:x.mes, vencido:false}); }
      if(venc.length){ const tot=venc.reduce((s2,v)=>s2+v.pend,0); items.push({n:r.n, r, f:venc[0].f, valor:tot, concepto:venc.length===1?venc[0].x.concepto:venc.length+" cuotas vencidas", dia:venc[0].x.dia, mes:venc[0].x.mes, vencido:true, nv:venc.length}); }
    });
    return items.sort((a,b)=>(b.vencido-a.vencido) || (a.f-b.f));
  }
  function recordatorio(it){
    const fechaTxt=(it.dia?it.dia+" de ":"")+mesNombre(it.mes);
    return it.vencido
      ? "Hola"+(it.r.cliente?" "+it.r.cliente.split(" ")[0]:"")+", te saluda Laureles Campestre. Según nuestros registros, está pendiente "+(it.nv>1?"un saldo de "+cop(Math.round(it.valor))+" del lote "+it.n+" ("+it.nv+" cuotas, la primera de "+fechaTxt+")":"el pago de "+cop(Math.round(it.valor))+" del lote "+it.n+" ("+(it.concepto?it.concepto.toLowerCase()+", ":"")+fechaTxt+")")+". Si ya lo hiciste, envíanos el soporte para registrarlo. ¡Gracias!"
      : "Hola"+(it.r.cliente?" "+it.r.cliente.split(" ")[0]:"")+", te saluda Laureles Campestre. Te recordamos el pago de "+cop(Math.round(it.valor))+" del lote "+it.n+(it.concepto?" ("+it.concepto.toLowerCase()+")":"")+", con fecha "+fechaTxt+". Cuando lo hagas, envíanos el soporte para registrarlo. ¡Gracias!";
  }
  function seccionAgenda(){
    const its=agendaCobros(45), hoy=new Date(); hoy.setHours(0,0,0,0);
    const venc=its.filter(x=>x.vencido), prox=its.filter(x=>!x.vencido);
    const estado=it=>{ const d=Math.round((it.f-hoy)/864e5); return it.vencido?'<span class="gzChip mora">Vencido hace '+(-d)+(d===-1?' día':' días')+'</span>':(d===0?'<span class="gzChip al">Hoy</span>':'<span class="gzChip '+(d<=7?'al':'disp')+'">En '+d+(d===1?' día':' días')+'</span>'); };
    const fila=(it,i)=>'<tr><td><b>'+it.n+'</b></td><td>'+esc(it.r.cliente||"—")+'<div class="mut">'+esc(it.concepto)+'</div></td><td>'+(it.dia?it.dia+' ':'')+mesLargo(it.mes)+'</td><td class="n">'+cop(Math.round(it.valor))+'</td><td>'+estado(it)+'</td>'+
      '<td class="gzAcc"><button class="gzMini sec" data-recor="'+i+'">Copiar recordatorio</button> <button class="gzMini" data-lote="'+it.n+'">Registrar pago</button></td></tr>';
    agendaCobros.ult=its;
    return '<section class="gzSec"><h3>Agenda de cobros</h3><p class="gzSub">Lo vencido y lo que vence en los próximos 45 días, según las formas de pago registradas y los pagos recibidos. “Copiar recordatorio” deja listo un mensaje para enviarle al cliente.</p>'+
      '<div class="gzK" style="margin-bottom:12px">'+kpi("Vencido", cop(Math.round(venc.reduce((s2,x)=>s2+x.valor,0))), venc.length+(venc.length===1?" lote":" lotes")+" con pagos atrasados", venc.length?"mal":"")+
        kpi("Próximos 45 días", cop(Math.round(prox.reduce((s2,x)=>s2+x.valor,0))), prox.length+(prox.length===1?" pago programado":" pagos programados"))+'</div>'+
      (its.length?'<div class="gzTb"><table class="media"><thead><tr><th>Lote</th><th>Cliente</th><th>Fecha</th><th class="n">Valor</th><th>Estado</th><th></th></tr></thead><tbody>'+its.map(fila).join("")+'</tbody></table></div>'
        :'<div class="gzMsg" style="padding:14px 0">No hay pagos vencidos ni programados en los próximos 45 días.</div>')+
      (M.filas.some(r=>!r.q.length)?'<p class="gzSub" style="margin:10px 0 0">'+M.filas.filter(r=>!r.q.length).length+' negocios no tienen forma de pago registrada y no aparecen aquí.</p>':'')+'</section>';
  }
  function vDia(){
    const A=alertasDe(), hoy=new Date(); hoy.setHours(0,0,0,0);
    const mov=D.negocios.filter(x=>dias(x.creado)<=30).slice(0,40);
    const rec=D.recaudos.slice(0,30);
    const vis=D.visitas.filter(v=>v.fecha && new Date(v.fecha+"T23:59:59")>=hoy && v.estado!=="cancelada").sort((a,b)=>a.fecha<b.fecha?-1:1).slice(0,15);
    const reg=k=>D.visitantes.filter(v=>dias(v.creado)<k).length;
    const regHoy=D.visitantes.filter(v=>new Date(v.creado)>=hoy).length;
    const ico={rojo:'<span class="gzChip mora">Urgente</span>', amar:'<span class="gzChip al">Revisar</span>', info:'<span class="gzChip disp">Aviso</span>'};
    let h='<section class="gzSec"><h3>Alertas</h3><p class="gzSub">Lo que pide atención hoy, de lo más urgente a lo informativo.</p>'+
      (A.length?'<div class="gzLst">'+A.sort((a,b)=>({rojo:0,amar:1,info:2}[a.nivel]-{rojo:0,amar:1,info:2}[b.nivel])).map(a=>'<div'+(a.lote?' class="clic" data-lote="'+a.lote+'" style="cursor:pointer"':'')+'><span class="cu">'+ico[a.nivel]+'</span><span class="tx">'+esc(a.t)+'</span></div>').join("")+'</div>'
        :'<div class="gzMsg" style="padding:14px 0">Sin alertas.</div>')+'</section>';
    h+=seccionAgenda();
    h+='<div class="gzK">'+kpi("Registros web hoy", regHoy, "Personas que dejaron sus datos en la página")+kpi("Últimos 7 días", reg(7), "Registros web")+kpi("Últimos 30 días", reg(30), "Registros web")+
      kpi("Visitas próximas", vis.length, "Agendadas desde hoy")+'</div>';
    h+='<div class="gzG2"><section class="gzSec"><h3>Movimientos de lotes · 30 días</h3><p class="gzSub">Cada venta puesta o quitada, con quién lo hizo y cuándo.</p>'+
      (mov.length?'<div class="gzLst">'+mov.map(x=>'<div class="clic" data-lote="'+x.lote+'" style="cursor:pointer"><span class="cu">'+fechaHora(x.creado)+'</span><span class="tx"><b>Lote '+x.lote+'</b> · '+
        (x.estado_anterior?esc(estadoTxt(normEstado(x.estado_anterior)))+' → ':'')+'<b>'+esc(estadoTxt(x.estado))+'</b>'+(x.canal&&CANAL[x.canal]?' · '+esc(CANAL[x.canal].corto):'')+
        '<br><span class="mut">'+marcaMov(x)+'</span></span></div>').join("")+'</div>'
        :'<div class="gzMsg" style="padding:14px 0">Sin movimientos en 30 días.</div>')+'</section>'+
      '<section class="gzSec"><h3>Pagos registrados</h3><p class="gzSub">Los últimos pagos recibidos. Un pago anulado queda tachado con su motivo.</p>'+
      (rec.length?'<div class="gzLst">'+rec.map(x=>'<div class="clic" data-lote="'+x.lote+'" style="cursor:pointer'+(x.anulado?';opacity:.55;text-decoration:line-through':'')+'"><span class="cu">'+fecha(x.fecha+"T12:00:00")+'</span><span class="tx"><b>Lote '+x.lote+'</b> · '+esc(MEDIOS[x.medio]||x.medio)+(x.concepto?' · '+esc(x.concepto):'')+
        '<br><span class="mut">'+(x.registrado_por?'Registró '+esc(x.registrado_por):'')+(x.anulado?' · anulado'+(x.anulado_por?' por '+esc(x.anulado_por):'')+': '+esc(x.anulado_motivo):'')+'</span></span><span class="va">'+cop(x.valor)+'</span></div>').join("")+'</div>'
        :'<div class="gzMsg" style="padding:14px 0">Aún no hay pagos registrados. Ábrelos desde Cartera y pagos.</div>')+'</section></div>';
    h+='<div class="gzG2"><section class="gzSec"><h3>Visitas agendadas</h3>'+
      (vis.length?'<div class="gzLst">'+vis.map(v=>'<div><span class="cu">'+fecha(v.fecha+"T12:00:00")+'</span><span class="tx">'+esc(v.nombre||"")+(v.lote?' · lote '+v.lote:'')+'<br><span class="mut">'+esc(v.hora||v.franja||"")+' · '+esc(v.estado||"")+'</span></span></div>').join("")+'</div>'
        :'<div class="gzMsg" style="padding:14px 0">No hay visitas agendadas desde hoy.</div>')+'</section>'+
      '<section class="gzSec"><h3>Prospectos recientes</h3>'+
      (D.prospectos.length?'<div class="gzLst">'+D.prospectos.slice(0,12).map(p=>'<div><span class="cu">'+fecha(p.creado)+'</span><span class="tx">'+esc(p.nombre||"")+(p.lote?' · lote '+p.lote:'')+''+'<br><span class="mut">'+esc(p.origen||"")+'</span></span>'+(p.precio_cop?'<span class="va">'+mm(p.precio_cop)+'</span>':'')+'</div>').join("")+'</div>'
        :'<div class="gzMsg" style="padding:14px 0">Sin prospectos registrados.</div>')+'</section></div>';
    return h;
  }

  function enganchar(L){
    L.querySelectorAll("[data-lote]").forEach(el=>el.onclick=()=>editor(+el.dataset.lote));
    engancharDocs(L, null);
    engancharMapa(L);
    L.querySelectorAll("[data-sapr]").forEach(b=>b.onclick=async()=>{ const x=(D.sols||[]).find(z=>z.id===+b.dataset.sapr); if(!x) return;
      if(!confirmar("¿Apruebas la separación del lote "+x.lote+" para "+x.cliente+", a nombre de "+(x.solicitado_por||"el agente")+"?")) return;
      b.disabled=true; b.textContent="Aprobando…";
      try{ await escribir("rpc/laureles_resolver_solicitud","POST",{p_id:x.id, p_aprobar:true}); avisar("Lote "+x.lote+" separado para "+x.cliente+".", 4000); await cargar(); }
      catch(e){ b.disabled=false; b.textContent="Aprobar y separar"; avisar(e.message, 6000); } });
    L.querySelectorAll("[data-srech]").forEach(b=>b.onclick=()=>{ const ac=b.parentElement;
      ac.innerHTML='<input placeholder="Motivo del rechazo" style="font:inherit;font-size:12.5px;padding:6px 9px;border:1px solid var(--line);border-radius:8px;min-width:200px"> <button class="gzMini">Rechazar</button>';
      const inp=ac.querySelector("input"), ok=ac.querySelector("button"); inp.focus();
      ok.onclick=async()=>{ const mot=inp.value.trim(); if(mot.length<4){ inp.style.borderColor="#A3543F"; inp.placeholder="Escribe el motivo"; return; }
        ok.disabled=true;
        try{ await escribir("rpc/laureles_resolver_solicitud","POST",{p_id:+b.dataset.srech, p_aprobar:false, p_motivo:mot}); avisar("Solicitud rechazada.", 3000); await cargar(); }
        catch(e){ ok.disabled=false; avisar(e.message, 6000); } }; });
    L.querySelectorAll("[data-ir]").forEach(b=>b.onclick=()=>{ filtroP=b.dataset.ir; filtroC="todos"; filtroE="todos"; buscaC=""; tab="cartera"; pintar(); L.scrollTop=0; });
    const bc=L.querySelector("#gzBusC"); if(bc){ let t0; bc.oninput=()=>{ clearTimeout(t0); t0=setTimeout(()=>{ buscaC=bc.value; const pos=bc.selectionStart; pintar(); const nb=raiz.querySelector("#gzBusC"); if(nb){ nb.focus(); try{ nb.setSelectionRange(pos,pos); }catch(e){} } }, 250); }; }
    L.querySelectorAll("[data-recor]").forEach(b=>b.onclick=async()=>{ const it=(agendaCobros.ult||[])[+b.dataset.recor]; if(!it) return; const t=recordatorio(it);
      try{ await navigator.clipboard.writeText(t); avisar("Recordatorio del lote "+it.n+" copiado: pégalo en WhatsApp.", 3500); }catch(e){ window.prompt("Copia el recordatorio:", t); } });
    L.querySelectorAll("[data-c]").forEach(b=>b.onclick=()=>{ filtroC=b.dataset.c; pintar(); });
    L.querySelectorAll("[data-e]").forEach(b=>b.onclick=()=>{ filtroE=b.dataset.e; pintar(); });
    L.querySelectorAll("[data-p]").forEach(b=>b.onclick=()=>{ filtroP=b.dataset.p; pintar(); });
    L.querySelectorAll("[data-cm]").forEach(b=>b.onclick=()=>{ canalMes=b.dataset.cm; pintar(); });
    const G=L.querySelector("#gzGraf");
    if(G){ const tip=G.querySelector(".gzTip");
      G.querySelectorAll(".hit").forEach(r=>{
        const ver=()=>{ const o=graf[+r.dataset.i]; if(!o) return; const bb=r.getBoundingClientRect(), gb=G.getBoundingClientRect();
          tip.innerHTML='<b>'+mesLargo(o.m)+'</b><br><i style="background:'+C_PROG+'"></i>Programado '+cop(o.prog)+'<br><i style="background:'+C_REAL+'"></i>Recibido '+cop(o.real)+
            '<br><span style="opacity:.7">Acumulado: '+mm(o.ap)+' / '+mm(o.ar)+'</span>';
          tip.hidden=false; const x=bb.left-gb.left+G.scrollLeft+bb.width/2, half=tip.offsetWidth/2+4; tip.style.left=Math.max(G.scrollLeft+half, Math.min(G.scrollLeft+G.clientWidth-half, x))+"px"; tip.style.top="4px"; };
        r.addEventListener("mouseenter",ver); r.addEventListener("click",ver);
        r.addEventListener("mouseleave",()=>{ tip.hidden=true; });
      });
      /* que se vea el mes actual */
      const i=graf.findIndex(o=>o.m===M.hoyM); if(i>8) G.scrollLeft=Math.max(0,(i-6)*37);
    }
  }

  /* ------------------------------ editor de un lote ------------------------------ */
  function planEtapa(v, e, firma){
    const pp=planPago(v, e), out=[], sep=(e===4) ? pp.inicial : Math.min(SEPARACION, pp.inicial);
    out.push({mes:firma, concepto:(e===4?"Cuota inicial (20 %) · separación":"Separación"), medio:"dinero", valor:Math.round(sep)});
    const lim = (e===3) ? "2027-01" : LIM_INI;   /* E3: contado hasta el 30-ene-2027 */
    const mIni = firma > lim ? firma : lim;
    if(pp.inicial-sep > 0.5) out.push({mes:mIni, concepto:pp.contado?"Saldo de contado":"Resto de la cuota inicial", medio:"dinero", valor:Math.round(pp.inicial-sep)});
    if(!pp.contado){
      for(let i=0;i<pp.n;i++) out.push({mes:sumaMes(CUO_INI,i), concepto:"Cuota "+(i+1)+" de "+pp.n, medio:"dinero", valor:Math.round(pp.cuota)});
      out.push({mes:FINAL, concepto:"Cuota final", medio:"dinero", valor:Math.round(pp.ultima)});
    }
    /* el redondeo no puede cambiar el total */
    const d=Math.round(v)-out.reduce((s,x)=>s+x.valor,0); out[out.length-1].valor+=d;
    return out;
  }
  function desdeComparador(n){
    let st=null; try{ st=JSON.parse(localStorage.getItem("laureles.comparador."+n)||"null"); }catch(e){}
    if(!st) return null;
    const out=[];
    (st.filas||[]).forEach(f=>{ const v=num(f.v); if(v>0) out.push({mes:f.m||st.firma, concepto:f.c||"Pago", medio:MEDIOS[f.t]?f.t:"dinero", valor:v}); });
    (st.cuotas||[]).forEach(q=>{ const k=Math.max(0,Math.min(120,num(q.n))), v=num(q.v);
      for(let i=0;i<k && v>0;i++) out.push({mes:sumaMes(q.desde||CUO_INI,i), concepto:"Cuota "+(i+1)+" de "+k, medio:MEDIOS[q.t]?q.t:"dinero", valor:v}); });
    return {cuotas:out, etapa:st.etapa, firma:st.firma, cliente:st.cliente, precio:num(st.precioCliente)};
  }
  /* ---------- armador de la forma de pago personalizada ----------
     Tres bloques: pagos puntuales (separación, inicial, abonos), cuotas mensuales
     iguales y un pago final. Se guardan como el mismo cronograma de siempre
     (mes, concepto, medio, valor) con el día y el grupo, así la mora y las
     proyecciones siguen funcionando igual. */
  const MESES_L=["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
  const mesNombre = m => { if(!/^\d{4}-\d{2}$/.test(m||"")) return "—"; const [a,b]=m.split("-"); return MESES_L[+b-1]+" de "+a; };
  const conDia = (m,d) => (d?d+" de ":"")+mesNombre(m);
  const cuando = (m,d) => (d?"el ":"en ")+conDia(m,d);
  function armVacio(firma){ return {ini:[], men:{n:0, valor:0, desde:sumaMes(firma||mesHoy(),1), dia:"", medio:"dinero"}, fin:{mes:"", dia:"", valor:0, medio:"dinero"}}; }
  function armDesde(cs, firma){
    const q=cs.filter(x=>num(x.valor)>0 && /^\d{4}-\d{2}$/.test(x.mes||"")).map(x=>Object.assign({},x)).sort((a,b)=>a.mes<b.mes?-1:a.mes>b.mes?1:0);
    const a=armVacio(firma), aIni=x=>({mes:x.mes, dia:x.dia||"", concepto:x.concepto||"", medio:x.medio||"dinero", valor:num(x.valor)});
    if(!q.length) return a;
    if(q.some(x=>x.grupo)){
      const ms=q.filter(x=>x.grupo==="mensual"), f=q.filter(x=>x.grupo==="final");
      if(ms.length) a.men={n:ms.length, valor:num(ms[0].valor), desde:ms[0].mes, dia:ms[0].dia||"", medio:ms[0].medio||"dinero"};
      if(f.length){ const x=f[f.length-1]; a.fin={mes:x.mes, dia:x.dia||"", valor:num(x.valor), medio:x.medio||"dinero"}; }
      a.ini=q.filter(x=>x.grupo!=="mensual" && x.grupo!=="final").map(aIni);
      return a;
    }
    /* cronogramas viejos: la racha más larga de meses seguidos con el mismo valor son las cuotas mensuales */
    let best={i:0,len:0};
    for(let i=0;i<q.length;i++){ let j=i; while(j+1<q.length && num(q[j+1].valor)===num(q[i].valor) && q[j+1].mes===sumaMes(q[j].mes,1)) j++; if(j-i+1>best.len) best={i, len:j-i+1}; }
    let resto=q, fin=null;
    if(best.len>=2){
      const ms=q.slice(best.i, best.i+best.len), desp=q.slice(best.i+best.len);
      a.men={n:ms.length, valor:num(ms[0].valor), desde:ms[0].mes, dia:ms[0].dia||"", medio:ms[0].medio||"dinero"};
      if(desp.length) fin=desp[desp.length-1];
      resto=q.slice(0,best.i).concat(desp.slice(0,-1));
    } else if(q.length>1 && /final|saldo/i.test(q[q.length-1].concepto||"")){ fin=q[q.length-1]; resto=q.slice(0,-1); }
    if(fin) a.fin={mes:fin.mes, dia:fin.dia||"", valor:num(fin.valor), medio:fin.medio||"dinero"};
    a.ini=resto.map(aIni);
    return a;
  }
  function armCuotas(a){
    const out=[], dd=d=>{ const k=num(d); return k>=1&&k<=31?k:undefined; };
    a.ini.forEach(x=>{ if(num(x.valor)>0 && /^\d{4}-\d{2}$/.test(x.mes||"")) out.push({mes:x.mes, dia:dd(x.dia), concepto:x.concepto||"Pago", medio:x.medio, valor:num(x.valor), grupo:"inicial"}); });
    const n=Math.min(240, num(a.men.n));
    if(n>0 && num(a.men.valor)>0 && /^\d{4}-\d{2}$/.test(a.men.desde||""))
      for(let i=0;i<n;i++) out.push({mes:sumaMes(a.men.desde,i), dia:dd(a.men.dia), concepto:"Cuota mensual "+(i+1)+" de "+n, medio:a.men.medio, valor:num(a.men.valor), grupo:"mensual"});
    if(num(a.fin.valor)>0 && /^\d{4}-\d{2}$/.test(a.fin.mes||"")) out.push({mes:a.fin.mes, dia:dd(a.fin.dia), concepto:"Pago final", medio:a.fin.medio, valor:num(a.fin.valor), grupo:"final"});
    out.forEach(x=>{ if(x.dia===undefined) delete x.dia; });
    return out.sort((x,y)=>x.mes<y.mes?-1:x.mes>y.mes?1:({inicial:0,mensual:1,final:2}[x.grupo]-{inicial:0,mensual:1,final:2}[y.grupo]));
  }
  function armTotales(a){
    const ti=a.ini.reduce((s,x)=>s+num(x.valor),0), n=num(a.men.n), tm=n*num(a.men.valor), tf=num(a.fin.valor);
    return {ti, tm, tf, tot:ti+tm+tf, n, hasta:n>0&&a.men.desde?sumaMes(a.men.desde,n-1):""};
  }
  function armFrase(a, pac){
    const t=armTotales(a), partes=[];
    const ini=a.ini.filter(x=>num(x.valor)>0);
    if(ini.length===1) partes.push("un pago de "+cop(num(ini[0].valor))+(ini[0].concepto?" por "+ini[0].concepto.toLowerCase():"")+" "+cuando(ini[0].mes, ini[0].dia));
    else if(ini.length>1) partes.push(ini.length+" pagos puntuales por "+cop(t.ti)+" ("+ini.map(x=>cop(num(x.valor))+" en "+conDia(x.mes,x.dia)).join("; ")+")");
    if(t.n>0 && num(a.men.valor)>0) partes.push(t.n+(t.n===1?" cuota mensual de ":" cuotas mensuales de ")+cop(num(a.men.valor))+(t.n>1?" de "+mesNombre(a.men.desde)+" a "+mesNombre(t.hasta):" en "+mesNombre(a.men.desde))+(a.men.dia?", el día "+a.men.dia+" de cada mes":""));
    if(num(a.fin.valor)>0) partes.push("un pago final de "+cop(num(a.fin.valor))+" "+cuando(a.fin.mes, a.fin.dia));
    if(!partes.length) return "";
    const lista = partes.length===1 ? partes[0] : partes.slice(0,-1).join(", ")+" y "+partes[partes.length-1];
    return "Forma de pago acordada"+(pac?" sobre un precio de "+cop(pac):"")+": "+lista+". Total programado: "+cop(t.tot)+".";
  }
  function editor(n){
    const r=M.filas.find(x=>x.n===n);
    if(!r){ avisar("El lote "+n+" está disponible: no tiene negocio para registrar pagos.", 4000); return; }
    const pl=r.plan||{};
    const ed={cliente:pl.cliente||r.cliente||"", canal:pl.canal||r.canal||"", etapa:pl.etapa||"", pactado:pl.precio_pactado||"",
      firma:pl.firma?String(pl.firma).slice(0,7):(r.desde?mesDe(r.desde):M.hoyM), tipo:pl.tipo||"por_definir", notas:pl.notas||"",
      cuotas:cuotasDe(pl).map(x=>Object.assign({},x))};
    ed.arm=armDesde(ed.cuotas, ed.firma);
    const v=document.createElement("div"); v.className="gzEd";
    v.innerHTML='<div class="gzEdC" role="dialog" aria-modal="true" aria-label="Lote '+n+'"><div class="gzEdH"><h3>Lote '+n+' · '+estadoTxt(r.e)+'</h3><button class="gzHB x" id="gzEdX" aria-label="Cerrar">×</button></div><div class="gzEdB"></div></div>';
    document.body.appendChild(v);
    const B=v.querySelector(".gzEdB");
    v.querySelector("#gzEdX").onclick=()=>v.remove();
    v.addEventListener("click",ev=>{ if(ev.target===v) v.remove(); });
    const comp=desdeComparador(n);

    function total(){ return ed.cuotas.reduce((s,x)=>s+num(x.valor),0); }
    function pintarEd(){
      const lista = precio(r.p, 4), pac=num(ed.pactado), tot=total();
      B.innerHTML=
        '<section class="gzSec"><h3>Negocio</h3><p class="gzSub">'+(r.neg?'Registrado por '+esc(r.neg.registrado_por||"")+' el '+fecha(r.neg.creado)+(r.neg.notas?' · '+esc(r.neg.notas):''):'Sin registro de negocio')+'</p>'+
        '<div class="gzFm">'+
          '<label>Cliente<input id="eCli" value="'+esc(ed.cliente)+'"></label>'+
          '<label>Canal<select id="eCan"><option value="">Sin canal</option><option value="fajardo"'+(ed.canal==="fajardo"?" selected":"")+'>'+esc(CANAL.fajardo.t)+'</option><option value="c21"'+(ed.canal==="c21"?" selected":"")+'>Century 21 DAB</option></select></label>'+
          '<label>Precio vigente del lote<input value="'+(lista?cop(lista):'—')+'" disabled><span class="ayuda">Con las áreas del cuadro final y el precio que se maneja hoy</span></label>'+
          '<label>Precio pactado<input id="ePac" inputmode="numeric" value="'+fmtN(pac)+'" placeholder="$"><span class="ayuda">'+(lista&&pac?(pac===lista?'Igual al precio vigente':(pac>lista?'+':'−')+cop(Math.abs(pac-lista))+' frente al precio vigente'):'&nbsp;')+'</span></label>'+
          '<label>Mes de la firma<input id="eFir" type="month" value="'+esc(ed.firma)+'"></label>'+
        '</div></section>'+
        '<section class="gzSec"><h3>Forma de pago</h3><p class="gzSub">El cronograma de lo que el cliente se comprometió a pagar. Con él salen lo programado, la mora y las proyecciones.</p>'+
          '<div class="gzSeg" id="eTipo">'+Object.keys(TIPO).map(k=>'<button data-k="'+k+'" class="'+(ed.tipo===k?"on":"")+'">'+TIPO[k]+'</button>').join("")+'</div>'+
          (ed.tipo==="personalizado" ? htmlArmador(pac) : ed.tipo==="etapa" ? htmlEstandar(pac,tot) :
            '<div class="gzMsg" style="padding:14px 0">Sin cronograma: el negocio queda sólo con el precio pactado. Escoge <b>Plan estándar</b> o <b>Personalizado</b> para programar los pagos.</div>')+
          '<div class="gzFm" style="margin-top:12px"><label style="grid-column:1/-1">Notas<textarea id="eNot" rows="2">'+esc(ed.notas)+'</textarea></label></div>'+
          '<div class="gzErr" id="eErr"></div>'+
          '<button class="gzBtn" id="eGuardar">Guardar forma de pago</button>'+
          (pl.actualizado?'<span class="mut" style="margin-left:10px;font-size:12px">Última actualización: '+fechaHora(pl.actualizado)+(pl.actualizado_por?' · '+esc(pl.actualizado_por):'')+'</span>':'')+
        '</section>'+
        seccionPagos()+seccionDocsLote(n)+historialLote(n);
      enganchesEd();
    }
    function htmlEstandar(pac,tot){
      return '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="gzBtn sec" id="eGen"'+(pac?'':' disabled')+'>Llenar con el plan estándar</button></div>'+
        (ed.cuotas.length?'<div class="gzTb" style="margin-top:12px"><table class="gzQ"><thead><tr><th style="width:130px">Mes</th><th>Concepto</th><th style="width:110px">Medio</th><th style="width:150px">Valor</th><th></th></tr></thead><tbody>'+
          ed.cuotas.map((q,i)=>'<tr><td><input type="month" data-i="'+i+'" data-f="mes" value="'+esc(q.mes)+'"></td><td><input data-i="'+i+'" data-f="concepto" value="'+esc(q.concepto)+'"></td>'+
            '<td><select data-i="'+i+'" data-f="medio">'+Object.keys(MEDIOS).map(k=>'<option value="'+k+'"'+(q.medio===k?" selected":"")+'>'+MEDIOS[k]+'</option>').join("")+'</select></td>'+
            '<td><input inputmode="numeric" data-i="'+i+'" data-f="valor" value="'+fmtN(num(q.valor))+'"></td><td><button class="del" data-del="'+i+'" aria-label="Quitar">×</button></td></tr>').join("")+
          '</tbody></table></div>':'<div class="gzMsg" style="padding:14px 0">Toca <b>Llenar con el plan estándar</b>: 20 % de cuota inicial a la firma, 23 cuotas mensuales y una cuota final.</div>')+
        '<div class="gzSum" style="margin-top:10px"><span>Programado: <b>'+cop(tot)+'</b> en '+ed.cuotas.length+' pagos</span><span>'+chipCuadre(pac,tot)+'</span></div>';
    }
    function chipCuadre(pac,tot){
      return pac ? (Math.round(tot)===Math.round(pac)?'<span class="gzChip okc">Cuadra con el precio pactado</span>':'<span class="gzChip mora">'+(tot<pac?'Faltan ':'Sobran ')+cop(Math.abs(pac-tot))+'</span>') : '<span class="mut">Sin precio pactado</span>';
    }
    function htmlArmador(pac){
      const a=ed.arm, t=armTotales(a), med=v=>Object.keys(MEDIOS).map(k=>'<option value="'+k+'"'+(v===k?" selected":"")+'>'+MEDIOS[k]+'</option>').join("");
      const crono=armCuotas(a);
      return '<div class="gzArm">'+
        (comp?'<button class="gzBtn sec" id="eComp" style="margin:0">Traer la propuesta del comparador</button>':'')+
        '<div class="gzArmB"><div class="hd"><h4>Pagos puntuales</h4><span class="tt">'+cop(t.ti)+'</span></div>'+
          '<p class="ayuda">Separación, cuota inicial, abonos o pagos con vehículo, CDT o inmueble. Uno por fila.</p>'+
          (a.ini.length?'<div class="gzTb"><table class="gzQ gzArmT"><thead><tr><th style="width:132px">Mes</th><th style="width:62px">Día</th><th>Concepto</th><th style="width:108px">Medio</th><th style="width:140px">Valor</th><th></th></tr></thead><tbody>'+
            a.ini.map((x,i)=>'<tr><td><input type="month" data-ai="'+i+'" data-af="mes" value="'+esc(x.mes)+'"></td><td><input inputmode="numeric" data-ai="'+i+'" data-af="dia" value="'+esc(x.dia||"")+'" placeholder="—"></td>'+
              '<td><input data-ai="'+i+'" data-af="concepto" value="'+esc(x.concepto)+'" placeholder="Separación, a la firma, abono…"></td><td><select data-ai="'+i+'" data-af="medio">'+med(x.medio)+'</select></td>'+
              '<td><input inputmode="numeric" class="gzV" data-ai="'+i+'" data-af="valor" value="'+fmtN(num(x.valor))+'" placeholder="$"></td><td><button class="del" data-adel="'+i+'" aria-label="Quitar">×</button></td></tr>').join("")+
          '</tbody></table></div>':'')+
          '<button class="gzBtn sec" id="aIniAdd" style="margin-top:8px">+ Agregar pago puntual</button></div>'+
        '<div class="gzArmB"><div class="hd"><h4>Cuotas mensuales</h4><span class="tt" id="aMenTot">'+cop(t.tm)+'</span></div>'+
          '<div class="gzFm"><label>Cuántas cuotas<input id="aMenN" inputmode="numeric" value="'+(t.n||"")+'" placeholder="Ej.: 24"></label>'+
            '<label>Valor de cada cuota<input id="aMenV" class="gzV" inputmode="numeric" value="'+fmtN(num(a.men.valor))+'" placeholder="$"></label>'+
            '<label>Primera cuota<input id="aMenD" type="month" value="'+esc(a.men.desde||"")+'"></label>'+
            '<label>Día de pago<input id="aMenDia" inputmode="numeric" value="'+esc(a.men.dia||"")+'" placeholder="Opcional"></label>'+
            '<label>Medio<select id="aMenM">'+med(a.men.medio)+'</select></label></div>'+
          '<p class="ayuda" id="aMenTxt" style="margin-top:8px">'+txtMen(a)+'</p>'+
          '<button class="gzBtn sec" id="aMenCalc" style="margin-top:4px"'+(pac?'':' disabled')+'>Calcular la cuota con lo que falta</button></div>'+
        '<div class="gzArmB"><div class="hd"><h4>Pago final</h4><span class="tt" id="aFinTot">'+cop(t.tf)+'</span></div>'+
          '<div class="gzFm"><label>Mes<input id="aFinMes" type="month" value="'+esc(a.fin.mes||"")+'"></label>'+
            '<label>Día<input id="aFinDia" inputmode="numeric" value="'+esc(a.fin.dia||"")+'" placeholder="Opcional"></label>'+
            '<label>Medio<select id="aFinM">'+med(a.fin.medio)+'</select></label>'+
            '<label>Valor<input id="aFinV" class="gzV" inputmode="numeric" value="'+fmtN(num(a.fin.valor))+'" placeholder="$"></label></div>'+
          '<button class="gzBtn sec" id="aFinCalc" style="margin-top:8px"'+(pac?'':' disabled')+'>Calcular el pago final con lo que falta</button></div>'+
        '<div class="gzArmR" id="aRes">'+htmlResumen(pac)+'</div>'+
        '<details class="gzMas"><summary>Ver el cronograma pago por pago ('+crono.length+' pagos)</summary>'+
          (crono.length?'<div class="gzTb"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Medio</th><th class="n">Valor</th></tr></thead><tbody>'+
            crono.map(x=>'<tr><td>'+(x.dia?x.dia+' ':'')+mesLargo(x.mes)+'</td><td>'+esc(x.concepto)+'</td><td>'+MEDIOS[x.medio]+'</td><td class="n">'+cop(x.valor)+'</td></tr>').join("")+
          '</tbody></table></div>':'<p class="gzSub" style="margin:6px 0">Todavía no hay pagos programados.</p>')+'</details>'+
      '</div>';
    }
    function txtMen(a){
      const t=armTotales(a);
      if(!(t.n>0 && num(a.men.valor)>0)) return 'Escribe cuántas cuotas y el valor de cada una, o toca <b>Calcular la cuota con lo que falta</b>.';
      return t.n+' cuota'+(t.n>1?'s':'')+' de <b>'+cop(num(a.men.valor))+'</b>'+(a.men.desde?(t.n>1?' · de '+mesLargo(a.men.desde)+' a '+mesLargo(t.hasta):' · '+mesLargo(a.men.desde)):'')+(a.men.dia?' · el día '+a.men.dia:'')+' · total '+cop(t.tm);
    }
    function htmlResumen(pac){
      const a=ed.arm, t=armTotales(a), fr=armFrase(a,pac);
      const fila=(k,d,v)=>'<tr><td>'+k+'</td><td class="mut">'+d+'</td><td class="n">'+cop(v)+'</td></tr>';
      return '<div class="hd"><h4>Resumen del acuerdo</h4>'+chipCuadre(pac,t.tot)+'</div>'+
        '<table class="gzArmS"><tbody>'+
          fila('Pagos puntuales', a.ini.filter(x=>num(x.valor)>0).length+' pago(s)', t.ti)+
          fila('Cuotas mensuales', t.n>0&&num(a.men.valor)>0 ? t.n+' × '+cop(num(a.men.valor)) : '—', t.tm)+
          fila('Pago final', num(a.fin.valor)>0 ? conDia(a.fin.mes,a.fin.dia) : '—', t.tf)+
          '<tr class="tot"><td>Total programado</td><td class="mut">'+(pac?'Pactado '+cop(pac):'')+'</td><td class="n">'+cop(t.tot)+'</td></tr>'+
        '</tbody></table>'+
        (fr?'<p class="gzFrase" id="aFrase">'+esc(fr)+'</p><button class="gzBtn sec" id="aCopiar" style="margin-top:6px">Copiar el resumen</button>':'');
    }
    function leerArm(){
      if(ed.tipo!=="personalizado") return;
      const g=id=>B.querySelector(id), a=ed.arm;
      B.querySelectorAll("[data-ai]").forEach(el=>{ const x=a.ini[+el.dataset.ai]; if(!x) return; const f=el.dataset.af;
        x[f] = f==="valor" ? num(el.value) : f==="dia" ? (num(el.value)>=1&&num(el.value)<=31?num(el.value):"") : el.value; });
      if(g("#aMenN")){
        a.men.n=Math.min(240,num(g("#aMenN").value)); a.men.valor=num(g("#aMenV").value); a.men.desde=g("#aMenD").value||a.men.desde;
        const dm=num(g("#aMenDia").value); a.men.dia=dm>=1&&dm<=31?dm:""; a.men.medio=g("#aMenM").value;
        a.fin.mes=g("#aFinMes").value; const df=num(g("#aFinDia").value); a.fin.dia=df>=1&&df<=31?df:""; a.fin.medio=g("#aFinM").value; a.fin.valor=num(g("#aFinV").value);
      }
      ed.cuotas=armCuotas(a);
    }
    function leerArmSinDom(){ ed.cuotas=armCuotas(ed.arm); }
    function refrescarResumen(){
      leer(); const pac=num(ed.pactado), a=ed.arm, t=armTotales(a);
      const r=B.querySelector("#aRes"); if(r){ r.innerHTML=htmlResumen(pac); engancharCopiar(); }
      const mt=B.querySelector("#aMenTxt"); if(mt) mt.innerHTML=txtMen(a);
      const x1=B.querySelector("#aMenTot"); if(x1) x1.textContent=cop(t.tm);
      const x2=B.querySelector("#aFinTot"); if(x2) x2.textContent=cop(t.tf);
    }
    function engancharCopiar(){
      const b=B.querySelector("#aCopiar"); if(!b) return;
      b.onclick=async()=>{ const t=(B.querySelector("#aFrase")||{}).textContent||"";
        try{ await navigator.clipboard.writeText(t); avisar("Resumen copiado: pégalo en WhatsApp o en un correo.", 3500); }
        catch(e){ const r=document.createRange(); r.selectNodeContents(B.querySelector("#aFrase")); const sel=getSelection(); sel.removeAllRanges(); sel.addRange(r); avisar("Selecciona y copia el texto resaltado.", 3500); } };
    }
    function seccionPagos(){
      const rs=D.recaudos.filter(x=>x.lote===n);
      const tot=rs.filter(x=>!x.anulado).reduce((s,x)=>s+Number(x.valor),0), pac=num(ed.pactado);
      return '<section class="gzSec"><h3>Pagos recibidos</h3><p class="gzSub">Registra cada pago cuando entre. Si te equivocas, anúlalo con el motivo y registra el correcto: los pagos no se borran.</p>'+
        '<div class="gzFm"><label>Fecha<input type="date" id="pFec" value="'+new Date().toISOString().slice(0,10)+'"></label>'+
          '<label>Valor<input id="pVal" inputmode="numeric" placeholder="$"></label>'+
          '<label>Medio<select id="pMed">'+Object.keys(MEDIOS).map(k=>'<option value="'+k+'">'+MEDIOS[k]+'</option>').join("")+'</select></label>'+
          '<label>Concepto<input id="pCon" placeholder="Separación, cuota 3, saldo…"></label>'+
          '<label>Soporte<input id="pRef" placeholder="Nº de transferencia o consignación"></label>'+
          (D.fase1?'<label>Constancia (foto o PDF)<input type="file" id="pArc" accept="image/*,application/pdf"></label>':'')+'</div>'+
        '<div class="gzErr" id="pErr"></div><button class="gzBtn" id="pOk">Registrar pago</button>'+
        (rs.length?'<div class="gzTb" style="margin-top:14px"><table><thead><tr><th>Fecha</th><th>Concepto</th><th>Medio</th><th class="n">Valor</th><th></th></tr></thead><tbody>'+
          rs.map(x=>'<tr'+(x.anulado?' style="opacity:.55"':'')+'><td>'+fecha(x.fecha+"T12:00:00")+'</td><td>'+esc(x.concepto||"")+(x.referencia?'<div class="mut">Soporte '+esc(x.referencia)+'</div>':'')+
            '<div class="mut">'+esc(x.registrado_por||"")+(x.anulado?' · <b>anulado</b>'+(x.anulado_por?' por '+esc(x.anulado_por)+(x.anulado_en?' el '+fecha(x.anulado_en):''):'')+': '+esc(x.anulado_motivo):'')+(x.verificado?' · verificado por '+esc(x.verificado_por||"")+' el '+fecha(x.verificado_en):'')+(x.recibo_no?' · recibo Nº '+String(x.recibo_no).padStart(5,"0"):'')+'</div></td><td>'+esc(MEDIOS[x.medio]||x.medio)+'</td>'+
            '<td class="n" style="'+(x.anulado?'text-decoration:line-through':'')+'">'+cop(x.valor)+'</td><td class="gzAcc">'+(x.anulado?'':accionesPago(x))+'</td></tr>').join("")+
          '<tr class="tot"><td colspan="3">Recibido'+(pac?' · '+Math.round(tot/pac*100)+' % del pactado':'')+'</td><td class="n">'+cop(tot)+'</td><td></td></tr></tbody></table></div>':'<div class="gzMsg" style="padding:14px 0">Aún no hay pagos registrados para este lote.</div>')+
        '</section>';
    }
    function accionesPago(x){
      const bt=(attr,txt)=>'<button class="gzBtn sec" style="margin:0 4px 4px 0;padding:5px 10px;font-size:12px" '+attr+'>'+txt+'</button>';
      let h='';
      if(D.fase1){
        h += x.constancia ? bt('data-ver="'+x.id+'"','Constancia')
                          : '<label class="gzBtn sec" style="margin:0 4px 4px 0;padding:5px 10px;font-size:12px;cursor:pointer">Adjuntar<input type="file" data-adj="'+x.id+'" accept="image/*,application/pdf" hidden></label>';
        h += x.verificado ? '<span class="gzChip okc" style="margin:0 4px 4px 0">Verificado</span>' : bt('data-vrf="'+x.id+'"','Verificar');
        h += bt('data-rec="'+x.id+'"', x.recibo_no ? 'Recibo Nº '+String(x.recibo_no).padStart(5,"0") : 'Recibo');
      }
      return h + bt('data-anu="'+x.id+'"','Anular');
    }
    function leer(){
      const g=id=>B.querySelector(id);
      ed.cliente=g("#eCli").value.trim(); ed.canal=g("#eCan").value;
      ed.pactado=num(g("#ePac").value)||""; ed.firma=g("#eFir").value||ed.firma; ed.notas=g("#eNot").value;
      B.querySelectorAll(".gzQ [data-f]").forEach(el=>{ const q=ed.cuotas[+el.dataset.i]; if(!q) return; q[el.dataset.f]= el.dataset.f==="valor" ? num(el.value) : el.value; });
      leerArm();
    }
    function enganchesEd(){
      engancharDocs(B, ()=>recargarYVolver(n));
      const g=id=>B.querySelector(id);
      ["#ePac"].forEach(id=>g(id).addEventListener("change",()=>{ leer(); pintarEd(); }));
      g("#ePac").addEventListener("input",ev=>{ const p=ev.target.selectionStart, a=ev.target.value.length; ev.target.value=fmtN(num(ev.target.value)); });
      B.querySelectorAll('.gzQ input[data-f="valor"], #pVal, #eNv').forEach(i=>i.addEventListener("input",ev=>{ ev.target.value=fmtN(num(ev.target.value)); }));
      B.querySelectorAll('.gzQ [data-f]').forEach(i=>i.addEventListener("change",()=>{ leer(); pintarEd(); }));
      g("#eTipo").onclick=ev=>{ const b=ev.target.closest("button"); if(!b) return; leer(); const nuevo=b.dataset.k;
        if(nuevo==="personalizado" && ed.tipo!=="personalizado") ed.arm=armDesde(ed.cuotas, ed.firma);
        ed.tipo=nuevo; pintarEd(); };
      if(g("#aIniAdd")){
        B.querySelectorAll(".gzV").forEach(i=>i.addEventListener("input",ev=>{ ev.target.value=fmtN(num(ev.target.value)); refrescarResumen(); }));
        B.querySelectorAll(".gzArm input:not(.gzV), .gzArm select").forEach(i=>i.addEventListener("input",refrescarResumen));
        B.querySelectorAll(".gzArm input[type=month], .gzArm select").forEach(i=>i.addEventListener("change",()=>{ leer(); pintarEd(); }));
        g("#aIniAdd").onclick=()=>{ leer(); const u=ed.arm.ini[ed.arm.ini.length-1]; ed.arm.ini.push({mes:u?u.mes:ed.firma, dia:"", concepto:ed.arm.ini.length?"":"Separación", medio:"dinero", valor:0}); leerArm(); pintarEd(); };
        B.querySelectorAll("[data-adel]").forEach(b=>b.onclick=()=>{ leer(); ed.arm.ini.splice(+b.dataset.adel,1); leerArm(); pintarEd(); });
        g("#aMenCalc").onclick=()=>{ leer(); const a=ed.arm, t=armTotales(a), pac=num(ed.pactado); let msg="";
          if(!(t.n>0)){ g("#eErr").textContent="Escribe primero cuántas cuotas mensuales son."; return; }
          const falta=pac-t.ti-t.tf; if(falta<=0){ g("#eErr").textContent="Con los pagos puntuales y el pago final ya se cubre el precio pactado."; return; }
          const base=falta/t.n; a.men.valor = base>=100000 ? Math.floor(base/1000)*1000 : Math.floor(base);   /* cuota redonda, en miles */
          const sobra=falta-a.men.valor*t.n;
          if(sobra>0 && num(a.fin.valor)>0){ a.fin.valor=num(a.fin.valor)+sobra; msg="La cuota quedó en "+cop(a.men.valor)+"; los "+cop(sobra)+" del redondeo se sumaron al pago final."; }
          else msg = sobra>0 ? "La cuota quedó en "+cop(a.men.valor)+". Faltan "+cop(sobra)+" por el redondeo: agrégalos al pago final o a un pago puntual." : "";
          leerArmSinDom(); pintarEd(); if(msg) avisar(msg, 6000); };
        g("#aFinCalc").onclick=()=>{ leer(); const a=ed.arm, t=armTotales(a), pac=num(ed.pactado); let msg="";
          const falta=pac-t.ti-t.tm; if(falta<=0){ g("#eErr").textContent="Con los pagos puntuales y las cuotas mensuales ya se cubre el precio pactado."; return; }
          a.fin.valor=falta; if(!a.fin.mes) a.fin.mes = t.hasta ? sumaMes(t.hasta,1) : sumaMes(ed.firma||M.hoyM,12);
          leerArmSinDom(); pintarEd(); if(msg) avisar(msg, 6000); };
        engancharCopiar();
      }
      const eg=g("#eGen"); if(eg) eg.onclick=()=>{ leer(); if(!ed.pactado) return;
        if(ed.cuotas.length && !confirmar("Esto reemplaza los "+ed.cuotas.length+" pagos del cronograma por el plan estándar. ¿Sigues?")) return;
        ed.cuotas=planEtapa(num(ed.pactado), 4, ed.firma); ed.tipo="etapa"; pintarEd(); };
      const gc=g("#eComp"); if(gc) gc.onclick=()=>{ leer(); if(ed.cuotas.length && !confirmar("Esto reemplaza el cronograma por la propuesta guardada en el comparador. ¿Sigues?")) return;
        ed.cuotas=comp.cuotas.map(x=>Object.assign({},x)); ed.tipo="personalizado"; ed.arm=armDesde(ed.cuotas, comp.firma||ed.firma);
        if(!ed.etapa && comp.etapa) ed.etapa=comp.etapa; if(!ed.pactado && comp.precio) ed.pactado=comp.precio; if(!ed.cliente && comp.cliente) ed.cliente=comp.cliente;
        if(comp.firma) ed.firma=comp.firma; pintarEd(); };
      B.querySelectorAll("[data-del]").forEach(b=>b.onclick=()=>{ leer(); ed.cuotas.splice(+b.dataset.del,1); pintarEd(); });
      g("#eGuardar").onclick=async()=>{
        leer(); const err=g("#eErr"), bt=g("#eGuardar");
        const q=ed.cuotas.filter(x=>num(x.valor)>0 && /^\d{4}-\d{2}$/.test(x.mes)).map(x=>{ const o={mes:x.mes, concepto:x.concepto||"", medio:x.medio, valor:num(x.valor)};
          if(x.dia) o.dia=num(x.dia); if(x.grupo) o.grupo=x.grupo; return o; });
        const totQ=q.reduce((s2,x)=>s2+x.valor,0);
        if(q.length && ed.pactado && Math.round(totQ)!==Math.round(num(ed.pactado)) &&
           !confirmar("El cronograma suma "+cop(totQ)+" y el precio pactado es "+cop(num(ed.pactado))+" ("+(totQ<num(ed.pactado)?"faltan ":"sobran ")+cop(Math.abs(num(ed.pactado)-totQ))+"). ¿Guardas igual?")) return;
        if(ed.tipo!=="por_definir" && !q.length){ err.textContent="El cronograma está vacío: llénalo o marca la forma de pago como Por definir."; return; }
        if(!ed.pactado && q.length){ err.textContent="Falta el precio pactado."; return; }
        bt.disabled=true; bt.textContent="Guardando…"; err.textContent="";
        try{
          await escribir("laureles_planes?on_conflict=lote","POST",[{lote:n, cliente:ed.cliente||null, canal:ed.canal||null, etapa:ed.etapa||null,
            precio_lista: precio(r.p,4)||null, precio_pactado: ed.pactado||null, tipo: q.length ? (ed.tipo==="por_definir"?"personalizado":ed.tipo) : "por_definir",
            firma: ed.firma ? ed.firma+"-01" : null, cuotas:q, notas:ed.notas||null}], {"Prefer":"resolution=merge-duplicates,return=representation"});
          avisar("Forma de pago del lote "+n+" guardada.", 3500);
          v.remove(); await cargar();
        }catch(e){ err.textContent=e.message; bt.disabled=false; bt.textContent="Guardar forma de pago"; }
      };
      g("#pOk").onclick=async()=>{
        const err=g("#pErr"), bt=g("#pOk"), val=num(g("#pVal").value), f=g("#pFec").value;
        if(!f){ err.textContent="Falta la fecha."; return; }
        if(!val){ err.textContent="Falta el valor."; return; }
        if(f>new Date().toISOString().slice(0,10)){ err.textContent="La fecha es futura: registra el pago cuando entre."; return; }
        bt.disabled=true; bt.textContent="Registrando…"; err.textContent="";
        try{
          const arc=g("#pArc") && g("#pArc").files[0];
          const fila={lote:n, fecha:f, valor:val, medio:g("#pMed").value, concepto:g("#pCon").value.trim()||null, referencia:g("#pRef").value.trim()||null};
          if(arc){ bt.textContent="Subiendo la constancia…"; fila.constancia=await subirArchivo(arc, "pagos/lote-"+n); }
          await escribir("laureles_recaudos","POST",[fila]);
          avisar("Pago de "+cop(val)+" registrado en el lote "+n+".", 3500);
          await recargarYVolver(n);
        }catch(e){ err.textContent=e.message; bt.disabled=false; bt.textContent="Registrar pago"; }
      };
      const rid=id=>D.recaudos.find(z=>String(z.id)===String(id));
      B.querySelectorAll("[data-ver]").forEach(b=>b.onclick=()=>{ const x=rid(b.dataset.ver); if(x&&x.constancia) abrirArchivo(x.constancia); });
      B.querySelectorAll("[data-adj]").forEach(i=>i.onchange=async()=>{ const x=rid(i.dataset.adj), file=i.files[0]; if(!x||!file) return;
        try{ avisar("Subiendo la constancia…",2500); const ruta=await subirArchivo(file, "pagos/lote-"+n);
          await escribir("laureles_recaudos?id=eq."+x.id,"PATCH",{constancia:ruta}); avisar("Constancia adjuntada al pago.",3000); await recargarYVolver(n); }
        catch(e){ avisar(e.message,6000); } });
      B.querySelectorAll("[data-vrf]").forEach(b=>b.onclick=async()=>{ const x=rid(b.dataset.vrf); if(!x) return;
        if(!x.constancia && !confirmar("Este pago no tiene constancia adjunta. ¿Lo verificas igual, contra el extracto del banco?")) return;
        b.disabled=true; try{ await escribir("rpc/laureles_verificar_recaudo","POST",{p_id:x.id}); avisar("Pago verificado.",3000); await recargarYVolver(n); }
        catch(e){ b.disabled=false; avisar(e.message,6000); } });
      B.querySelectorAll("[data-rec]").forEach(b=>b.onclick=async()=>{ const x=rid(b.dataset.rec); if(!x) return;
        const hecho=await imprimirRecibo(x); if(hecho && !x.recibo_no){ x.recibo_no=hecho.recibo_no; b.textContent="Recibo Nº "+String(hecho.recibo_no).padStart(5,"0"); } });
      B.querySelectorAll("[data-anu]").forEach(b=>b.onclick=()=>{
        const td=b.parentElement; td.innerHTML='<input placeholder="Motivo" style="font:inherit;font-size:12px;padding:5px 8px;border:1px solid var(--line);border-radius:6px;width:130px"> <button class="gzBtn" style="margin:4px 0 0;padding:5px 10px;font-size:12px">Anular</button>';
        const inp=td.querySelector("input"), ok=td.querySelector("button"); inp.focus();
        ok.onclick=async()=>{ const mot=inp.value.trim(); if(mot.length<4){ inp.style.borderColor="#A3543F"; inp.placeholder="Escribe el motivo"; return; }
          ok.disabled=true;
          try{ await escribir("laureles_recaudos?id=eq."+b.dataset.anu,"PATCH",{anulado:true, anulado_motivo:mot}); avisar("Pago anulado.", 3000); await recargarYVolver(n); }
          catch(e){ ok.disabled=false; avisar(e.message, 5000); } };
      });
    }
    async function recargarYVolver(k){ v.remove(); await cargar(); editor(k); }
    pintarEd();
  }
  /* confirmación sin ventanas del navegador */
  function confirmar(t){ return window.__gzConfirmar ? window.__gzConfirmar(t) : window.confirm(t); }

  /* ------------------------------ informe y CSV ------------------------------ */
  function csv(){
    if(!M){ avisar("Carga el tablero primero.", 3000); return; }
    const sep=";", q=s=>'"'+String(s==null?"":s).replace(/"/g,'""')+'"';
    const filas=[["Lote","Estado","Canal","Cliente","Asesor","Fecha negocio","Forma de pago","Precio pactado","Recaudado","Saldo","Mora","Próximo pago mes","Próximo pago valor"]];
    M.filas.forEach(r=>filas.push([r.n, estadoTxt(r.e), canalTxt(r.canal), r.cliente, r.agente, r.desde?r.desde.slice(0,10):"",
      !r.plan?SIN:(r.q.length?(r.plan.tipo==="etapa"?"Plan estándar":"Personalizado"):"Por definir"), r.pactado||SIN, r.recTot, r.saldo==null?SIN:r.saldo, r.mora,
      r.prox?r.prox.mes:"", r.prox?Math.round(r.prox.valor):""]));
    const txt="﻿"+filas.map(f=>f.map(q).join(sep)).join("\r\n");
    const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([txt],{type:"text/csv;charset=utf-8"}));
    a.download="Laureles_cartera_"+new Date().toISOString().slice(0,10)+".csv"; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function informe(){
    if(!M){ avisar("Carga el tablero primero.", 3000); return; }
    const T=M.T, a=+T.anio, S2=serieMeses("todos"), A=alertasDe();
    const logo = window.__LOGO_PDF_B64 ? '<img class="logo" src="data:image/jpeg;base64,'+window.__LOGO_PDF_B64+'" alt="Laureles Campestre">' : '<b style="color:#F4F2EA">LAURELES CAMPESTRE</b>';
    const anios={}; S2.forEach(o=>{ const y=o.m.slice(0,4); (anios[y]=anios[y]||{prog:0,real:0}); anios[y].prog+=o.prog; anios[y].real+=o.real; });
    const k=(t,v,d)=>'<div class="k"><small>'+t+'</small><b>'+v+'</b>'+(d?'<span>'+d+'</span>':'')+'</div>';
    const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Laureles Campestre · Informe gerencial '+new Date().toLocaleDateString("es-CO")+'</title><style>'+
      '@page{size:letter;margin:12mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#23291F;margin:0;font-size:11px}'+
      '.cab{background:#32402F;color:#F4F2EA;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #9B7A48}.logo{height:42px}.cab .d{text-align:right;font-size:10.5px;color:#C9B48E}.cab .d b{color:#F4F2EA;font-size:12px}'+
      'h1{font-size:20px;margin:14px 0 2px;color:#32402F}.sub{color:#9B7A48;font-weight:bold;margin-bottom:10px}h2{font-size:13px;color:#32402F;margin:16px 0 6px;border-bottom:1.5px solid #32402F;padding-bottom:3px}'+
      '.ks{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.k{border:1px solid #D8D3C4;border-radius:6px;padding:7px 9px}.k small{display:block;font-size:8.5px;letter-spacing:.1em;text-transform:uppercase;color:#9B7A48;font-weight:bold}.k b{display:block;font-size:17px;margin-top:2px}.k span{display:block;color:#6B6F63;font-size:9px;margin-top:2px}'+
      'table{width:100%;border-collapse:collapse;margin:4px 0}th{background:#32402F;color:#fff;padding:5px 6px;font-size:9.5px;text-align:left}td{padding:4px 6px;border-bottom:1px solid #E2DED2;font-size:10px}td.n,th.n{text-align:right}tr.t td{font-weight:bold;border-top:1.5px solid #32402F}'+
      '.nd{color:#A3432F;font-weight:bold}.mora{color:#A3432F;font-weight:bold}.av{background:#FBF3E2;border:1px solid #EBD3A0;padding:6px 9px;border-radius:4px;margin:6px 0}ul{margin:4px 0;padding-left:16px}li{margin:2px 0}'+
      '.sal{font-size:8.5px;color:#6B6F63;font-style:italic;margin-top:14px}tr{page-break-inside:avoid}'+
      '</style></head><body>'+
      '<div class="cab">'+logo+'<div class="d"><b>Century 21 DAB · Gerencia técnica</b><br>Corte: '+D.cuando.toLocaleString("es-CO",{dateStyle:"long",timeStyle:"short"})+'</div></div>'+
      '<h1>Informe gerencial · Laureles Campestre</h1><div class="gzSub">Inventario, cartera y recaudo de la parcelación</div>'+
      '<h2>Inventario</h2><div class="ks">'+k("Disponibles",T.disp,"de 86 lotes")+k("Separados",T.sep,CANAL.fajardo.corto+" "+T.canal.fajardo.sep+" · C21 "+T.canal.c21.sep)+k("Vendidos",T.ven,CANAL.fajardo.corto+" "+T.canal.fajardo.ven+" · C21 "+T.canal.c21.ven)+k("Comprometido",Math.round((T.sep+T.ven)/86*100)+" %",(T.sep+T.ven)+" lotes")+'</div>'+
      '<h2>Recaudo</h2>'+(T.conPlan<T.neg?'<div class="av">Forma de pago registrada en '+T.conPlan+' de '+T.neg+' negocios: las proyecciones sólo suman esos. Los demás figuran como '+SIN+'.</div>':'')+
      '<div class="ks">'+k("Recaudado a hoy",mm(T.recaudado))+k("Por recaudar a dic-"+String(a).slice(2),mm(T.pend1))+k("Por recaudar en "+(a+1),mm(T.pend2))+k("En mora",mm(T.mora))+'</div>'+
      '<table style="margin-top:8px"><thead><tr><th>Año</th><th class="n">Programado</th><th class="n">Recibido</th><th class="n">Por recaudar</th></tr></thead><tbody>'+
        Object.keys(anios).sort().map(y=>'<tr><td>'+y+'</td><td class="n">'+cop(anios[y].prog)+'</td><td class="n">'+cop(anios[y].real)+'</td><td class="n">'+cop(+y===a?T.pend1:+y===a+1?T.pend2:+y===a+2?T.pend3:0)+'</td></tr>').join("")+'</tbody></table>'+
      '<h2>Cartera por lote</h2><table><thead><tr><th>Lote</th><th>Estado</th><th>Canal</th><th>Cliente</th><th>Forma de pago</th><th class="n">Pactado</th><th class="n">Recaudado</th><th class="n">Saldo</th><th>Próximo pago</th></tr></thead><tbody>'+
        M.filas.map(r=>'<tr><td><b>'+r.n+'</b></td><td>'+estadoTxt(r.e)+'</td><td>'+esc(canalTxt(r.canal))+'</td><td>'+esc(r.cliente)+'</td><td>'+(!r.plan?'<span class="nd">'+SIN+'</span>':(r.q.length?(r.plan.tipo==="etapa"?"Plan estándar":"Personalizado"):"Por definir"))+'</td>'+
          '<td class="n">'+(r.pactado?cop(r.pactado):'<span class="nd">'+SIN+'</span>')+'</td><td class="n">'+cop(r.recTot)+'</td><td class="n">'+(r.saldo!=null?cop(r.saldo):'—')+'</td>'+
          '<td>'+(r.mora>0?'<span class="mora">Mora '+cop(r.mora)+'</span>':(r.prox?mesTxt(r.prox.mes)+' · '+cop(r.prox.valor):(r.q.length?'Pagado':'—')))+'</td></tr>').join("")+
        '<tr class="t"><td colspan="5">'+M.filas.length+' negocios</td><td class="n">'+cop(T.pactado)+'</td><td class="n">'+cop(T.recaudado)+'</td><td></td><td></td></tr></tbody></table>'+
      (A.length?'<h2>Alertas</h2><ul>'+A.map(x=>'<li>'+esc(x.t)+'</li>').join("")+'</ul>':'')+
      '<div class="sal">Salvedad: informe de gestión generado con los datos registrados en la base de datos del proyecto a la fecha de corte. Los valores en especie (vehículos, CDT, inmuebles) se toman por el valor pactado y deben confirmarse con su avalúo o soporte. '+
      'Donde dice '+SIN+' el dato no está registrado: hay que tomarlo de la promesa de compraventa o del registro del canal. No vincula ni compromete a los desarrolladores; las condiciones definitivas son las pactadas en cada promesa de compraventa.</div>'+
      '<script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>';
    const w=window.open("","_blank");
    if(!w){ avisar("El navegador bloqueó la ventana: permite ventanas emergentes para este sitio.",6000); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }

  return {abrir, cerrar, cargar, _M:()=>M, _planEtapa:planEtapa};
})();
