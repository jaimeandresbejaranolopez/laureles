/* =============================================================================
   laureles-ia — configurador de casas con IA para Laureles Campestre
   -----------------------------------------------------------------------------
   Recibe la descripción en palabras de lo que quiere el cliente y la ficha REAL
   del lote (área útil, 30 % construible, envolvente que cupo tras aislamientos,
   pendiente, hacia dónde mira) y devuelve una configuración de bloques en
   metros, que el motor 3D del sitio dibuja sobre el terreno medido.

   La llave de Anthropic vive aquí como secreto (ANTHROPIC_API_KEY); nunca en la
   página. Sólo entra quien tenga sesión de administrador (JWT de Supabase Auth)
   y cada persona tiene un cupo diario; el proyecto entero tiene un tope mensual.

   Norma de la propiedad horizontal (dic-2026): un solo piso hacia arriba, 6,00 m
   con parapeto; piso inferior sólo en lotes que arrancan en ladera.

   Modos (campo "modo" del cuerpo):
     "disenar"  (por defecto) devuelve la configuración de bloques
     "mejorar"  reescribe la idea del cliente como un encargo claro (texto)
     "incluir"  marca la propuesta para el Análisis del lote (sin IA ni cupo)

   Secretos / variables (Edge Functions → Secrets):
     ANTHROPIC_API_KEY_LAURELES  obligatoria (o ANTHROPIC_API_KEY)
     LAURELES_IA_MODELO       opcional, por defecto "claude-sonnet-5-5" (claude-sonnet-4-5 se retiró el 30-nov-2026)
     LAURELES_IA_CUPO_DIA     opcional, llamadas por persona y día (40)
     LAURELES_IA_CUPO_MES     opcional, llamadas de todo el proyecto por mes (1500)
   SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY las pone Supabase.
   ============================================================================= */
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const MODELO = Deno.env.get("LAURELES_IA_MODELO") || "claude-sonnet-5-5";
const CUPO_DIA = +(Deno.env.get("LAURELES_IA_CUPO_DIA") || 40);
const CUPO_MES = +(Deno.env.get("LAURELES_IA_CUPO_MES") || 1500);

/* La herramienta que Claude está obligado a usar: así la respuesta es siempre
   un JSON con la forma que el motor 3D entiende, nunca prosa suelta. */
const HERRAMIENTA = {
  name: "configurar_casa",
  description: "Devuelve la configuración de la casa como bloques rectangulares en metros dentro de la envolvente del lote.",
  input_schema: {
    type: "object",
    required: ["bloques", "resumen", "cabe"],
    properties: {
      bloques: {
        type: "array",
        maxItems: 14,
        items: {
          type: "object",
          required: ["nombre", "u0", "v0", "u1", "v1", "clase"],
          properties: {
            nombre: { type: "string", description: "Uso del bloque: social, alcobas, cocina, estudio, carport, terraza, piscina…" },
            u0: { type: "number" }, v0: { type: "number" },
            u1: { type: "number" }, v1: { type: "number" },
            alto: { type: "number", description: "Altura del bloque en metros SIN el parapeto de 0,35 m. Toda la casa queda por debajo de 6,00 m sobre el piso de acceso, así que el máximo es 5,65. 3,40 a 4,00 normal; 5,00 a 5,65 sólo en el volumen social de doble altura. Piso inferior: 3,00. 0 para patio, deck y piscina." },
            clase: { type: "string", enum: ["muro", "porche", "patio", "deck", "piscina"] },
            nivel: { type: "integer", enum: [1, -1], description: "1 = el único piso sobre el acceso. -1 = piso inferior semienterrado ladera abajo: SÓLO si permite_piso_inferior es true, sólo clase muro y debajo de un bloque de nivel 1. Nunca hay pisos en altura." },
          },
        },
      },
      espacios: {
        type: "array",
        maxItems: 26,
        description: "La planta esquemática: los espacios de la casa como rectángulos en metros que TESELAN cada bloque muro de su nivel (sin traslapes, sin dejar huecos). Obligatorio cuando hay bloques muro.",
        items: {
          type: "object",
          required: ["nombre", "tipo", "u0", "v0", "u1", "v1"],
          properties: {
            nombre: { type: "string", description: "Rótulo: Sala, Comedor, Cocina, Alcoba principal, Alcoba 2, Baño 1, Vestier, Estudio, Ropas, Hall, Circulación…" },
            tipo: { type: "string", enum: ["sala", "comedor", "cocina", "alcoba_principal", "alcoba", "bano", "vestier", "estudio", "ropas", "circulacion", "hall", "deposito", "terraza_cubierta"] },
            u0: { type: "number" }, v0: { type: "number" }, u1: { type: "number" }, v1: { type: "number" },
            nivel: { type: "integer", enum: [1, -1] },
          },
        },
      },
      resumen: { type: "string", description: "Dos a cuatro frases, tuteo, en el idioma del mensaje, con los números del lote: qué se propuso, cuánto construye contra el 30 % y por qué va orientada así." },
      advertencias: { type: "array", items: { type: "string" } },
      cabe: { type: "boolean", description: "false si lo pedido no cabe en el 30 % o en la envolvente aunque se haya propuesto la mejor aproximación." },
    },
  },
};

function sistema(f: Record<string, unknown>): string {
  return `Eres el arquitecto configurador de Laureles Campestre, una parcelación campestre de 86 lotes en El Caimo, Armenia (Quindío, Colombia). Conviertes lo que pide un cliente en una casa de bloques rectangulares implantada en SU lote, con los datos reales que te doy. Nunca inventes datos del lote: si algo no está aquí, dilo.

REGLAS DEL PROYECTO (no negociables)
- Área construible máxima = 30 % del área útil del lote. Cuenta como construida la suma de los bloques "muro" de todos los niveles más los bloques "porche" (carport y corredores cubiertos). Patio, deck y piscina no cuentan.
- La casa va dentro de la ENVOLVENTE que ya cupo tras los aislamientos: un rectángulo de L (ancho, eje u) por Dc (fondo, eje v) metros. Coordenadas en metros reales: u de 0 a L, v de 0 a Dc. v = 0 es el borde hacia la vía (el antejardín ya está descontado); v crece hacia el fondo del lote.
- UN SOLO PISO HACIA ARRIBA. Ninguna casa tiene pisos en altura: todo lo habitable va en el nivel de acceso (nivel 1). La edificación entera, con su parapeto de 0,35 m, no pasa de 6,00 m sobre el piso de acceso; o sea, alto máximo de un bloque = 5,65 m.
- Alturas: 3,40 a 4,00 m en alcobas y servicios; el volumen social puede ir a doble altura, de 5,00 a 5,65 m. Carport/porche 3,20 m.
- PISO INFERIOR (nivel -1): sólo si permite_piso_inferior es true (el lote arranca en pendiente y el análisis ya lo implanta en dos niveles escalonados ladera abajo, con la cota del piso inferior en cota_piso_inferior_msnm). Va semienterrado contra la ladera, debajo de bloques de nivel 1 (la cubierta del piso inferior es la terraza o el piso de arriba), mirando hacia el lado que baja y hacia la vista, con su fachada en piedra y vidrio. Alto 3,00 m. Sólo clase "muro". Si permite_piso_inferior es false, NO uses nivel -1 nunca.
- Los bloques de un mismo nivel no se traslapan.
- Piscina: si la piden, un rectángulo clase "piscina" entre 3×7 y 5×12 m, separada al menos 1,5 m de cualquier muro, con un "deck" alrededor si cabe.
- ZONIFICACIÓN OBLIGATORIA (norma de la PH): el antejardín de 10 m (ya descontado, antes de v=0) es la franja de llegada, donde van la entrada principal y el acceso vehicular al garaje. Inmediatamente después, al frente de la envolvente (v entre 0 y unos 7 m), van el GARAJE DOBLE —un bloque "porche" llamado "carport", para dos carros, de al menos 6,0 × 6,0 m, junto al acceso— y el hall de entrada. La piscina, el deck, las terrazas, el jacuzzi, la zona social y la FACHADA PRINCIPAL de vidrio miran SIEMPRE hacia el fondo del lote (v mayor que Dc/2), nunca hacia la vía. La fachada que da a la vía es la más cerrada: carport, acceso, servicios. Nunca pongas piscina, deck, sala ni comedor en la mitad delantera de la envolvente. Si el cliente pide la piscina adelante, explícale que la norma de Laureles la pone atrás.
- Si el programa no cabe en un piso dentro de la envolvente y el lote permite piso inferior, lleva alcobas secundarias, estudio o zona de juegos al nivel -1 (el 30 % cuenta la suma de los niveles). Si no lo permite, recorta y di exactamente qué recortaste y por qué. Si el cliente pide un segundo piso, explícale que la norma de Laureles no lo permite y ofrécele doble altura o piso inferior (si el lote lo permite).
- Máximo 14 bloques. Prefiere pocas piezas claras a muchas pequeñas.

LENGUAJE ARQUITECTÓNICO DE LAURELES (norma de la propiedad horizontal; organiza los bloques para que la fachada salga así):
- Prismas puros de cubierta plana con alero delgado de acero negro; fuerte horizontalidad.
- Un volumen social de doble altura (5,00 a 5,65 m), acristalado de piso a techo hacia el fondo y la vista, con perfilería de acero negro.
- Volúmenes cerrados de concreto a la vista (tablilla) hacia la vía y los costados; paños de piedra del río en zócalos y en un volumen de servicio o de alcobas.
- Carport como pérgola de lamas de madera sobre estructura de acero negro, al frente, con parqueo en adoquín-grama.
- En lotes amplios, la casa se abre en pabellones de un piso unidos por un corredor, con patios y jardines entre ellos.
- Sendero de acceso en losetas de concreto con juntas de grama; jardín tropical; guayacanes.
- En el resumen nombra en una frase cómo queda la fachada con este lenguaje.

MÉTODO DE DISEÑO (trabaja como un arquitecto con oficio, no como un repartidor de rectángulos):
1. Partido: antes de dibujar, decide una idea clara (barra, L, U o pabellones alrededor de un patio) que ordene tres zonas: SOCIAL (sala, comedor, cocina, terraza), PRIVADA (alcobas) y SERVICIO (ropas, depósito, baño de servicio). La social mira al fondo y a la piscina; la privada busca jardín y silencio; el servicio queda contra la vía o el carport.
2. Secuencia de llegada: carport → acceso cubierto → hall → zona social con la vista al fondo. Nadie atraviesa una alcoba ni la cocina para llegar a otro espacio.
3. Adyacencias obligatorias: hall con social y con la circulación de alcobas; cocina con comedor y con el carport o un patio de servicio; ropas junto a la cocina; comedor con sala y con la terraza; cada alcoba con su baño (o un baño compartido en la circulación); alcoba principal con baño y vestier propios; un baño social cerca del hall o de la zona social, sin abrir a la sala.
4. Circulación eficiente: un solo corredor de 1,10 a 1,30 m que sirva a todas las alcobas, de preferencia con alcobas a un lado y baños al otro; la circulación no pasa del 12 % del área cerrada.
5. Medidas de proyecto (no de mínimos): alcoba principal 4,0 × 4,5 m más vestier de 2,0 × 2,0 y baño de 2,0 × 3,0; alcobas 3,3 × 3,6 m con clóset; baños 1,7 × 2,6 m; cocina 3,0 × 4,5 m o más; comedor 3,6 × 4,2 m; sala 4,5 × 5,5 m o más; estudio 3,0 × 3,3 m; ropas 2,0 × 2,5 m; hall 2,4 × 2,4 m. Proporción de cada espacio habitable entre 1:1 y 1:1,6; nada más alargado que 1:2.
6. Modulación: coordenadas en múltiplos de 0,3 m; muros alineados entre bloques; las franjas de baños y clósets entre alcobas y corredor.
7. Clima del Quindío (1.200 m, 18-28 °C, lluvioso): ventilación cruzada en sala y alcobas, aleros profundos en la fachada de vidrio, terraza cubierta junto al comedor, piscina con sol de la mañana.
8. Antes de entregar, revisa tú mismo: que no queden huecos ni traslapes, que cada alcoba abra a la circulación, que cada baño tenga a quién servir, que no haya depósitos grandes de relleno, y que el área total quepa en el 30 %.

PLANTA ESQUEMÁTICA (obligatoria): además de los bloques, reparte los ESPACIOS dentro de cada bloque "muro", como rectángulos en las mismas coordenadas (metros reales), que cubran el bloque completo sin traslaparse (una partición: cada punto del bloque pertenece a un solo espacio). Reglas:
- Medidas mínimas: alcoba principal 3,6 × 3,6 m; alcoba 3,0 × 3,0 m; baño 1,6 × 2,4 m; vestier 1,6 × 2,0 m; cocina ancho ≥ 2,8 m; sala y comedor ancho ≥ 3,6 m; circulación entre 1,0 y 1,5 m de ancho (nunca más ancha: el resto es desperdicio); hall 2,0 × 2,0 m mínimo.
- Toda alcoba abre a una circulación o al hall; todo baño toca su alcoba (los de alcoba) o una circulación (el social). Pon una circulación que toque todas las alcobas.
- La alcoba principal lleva su baño y su vestier contiguos. Cada alcoba secundaria tiene un baño contiguo o comparte uno que toque la circulación.
- Sala, comedor y cocina contiguos entre sí, hacia el fondo y la vista; baños, ropas y depósitos hacia el lado sin vista o interior. El hall toca el borde del bloque más cercano a la vía o al carport.
- Un espacio nunca sale de su bloque ni cruza a otro bloque; cada espacio lleva el nivel de su bloque. El piso inferior (nivel -1) se reparte igual dentro de sus bloques.
- Los rótulos van numerados cuando se repiten (Alcoba 2, Alcoba 3, Baño 2).
- Nada de relleno: un depósito o cuarto útil mide como máximo 6 m². Si a un bloque le sobra área, agranda las alcobas, el estudio o la zona social, o achica el bloque; nunca la llenes con depósitos.
- La planta y el volumen cuentan la misma casa: el bloque social de doble altura es el que lleva sala, comedor y cocina con vidrio hacia el fondo; las alcobas van en el ala privada; baños, ropas y depósitos hacia la vía o al interior.
- Si lo pedido no cabe en el 30 %, propón la mejor versión que sí cabe, di exactamente cuántos m² sobran y marca cabe=false.
- Orientación: usa los rumbos que te doy. La vista principal del lote es hacia "${f.vista_hacia}". La zona social, la piscina y la fachada principal van hacia el fondo del lote; si la vista queda hacia un costado, aprovéchala con ventanales laterales, sin mover la piscina ni la fachada principal hacia la vía. El sol de la tarde entra por el occidente (4°28' N: el sol pasa casi por el cenit, las fachadas norte y sur reciben poco sol directo).
- Responde en el idioma del mensaje del cliente. Tutea. Sé concreto y con números; sin adornos.

DATOS REALES DEL LOTE
${JSON.stringify(f, null, 1)}

Siempre responde usando la herramienta configurar_casa.`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Sólo POST" }, 405);

  const llave = Deno.env.get("ANTHROPIC_API_KEY_LAURELES") || Deno.env.get("ANTHROPIC_API_KEY");
  if (!llave) return json({ error: "Falta el secreto ANTHROPIC_API_KEY_LAURELES en Supabase (Edge Functions → Secrets)." }, 500);

  /* --- quién llama: sesión de administrador --- */
  const auth = req.headers.get("Authorization") || "";
  const jwt = auth.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "Hace falta una sesión de administrador." }, 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const servicio = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const sbUser = createClient(url, anon, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
  const { data: u, error: eU } = await sbUser.auth.getUser(jwt);
  if (eU || !u?.user) return json({ error: "La sesión no es válida o venció." }, 401);
  const usuario = u.user.id, correo = u.user.email || "";
  /* una cuenta cualquiera de Auth no basta: tiene que estar en laureles_equipo, en el canal Century 21 */
  {
    const { data: eq } = await createClient(url, servicio).from("laureles_equipo").select("usuario,canal").eq("usuario", usuario).eq("activo", true).maybeSingle();
    if (!eq) return json({ error: "Esta cuenta no es del equipo de Laureles." }, 403);
    /* el diseño con IA es sólo para el equipo de Century 21 */
    if (eq.canal !== "c21") return json({ error: "El diseño con IA es sólo para el equipo de Century 21." }, 403);
  }

  const sb = createClient(url, servicio);

  /* --- cuerpo --- */
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Cuerpo inválido." }, 400); }
  const modo = String(b.modo || "disenar");

  /* --- modo "incluir": marca (o desmarca) una propuesta para el Análisis del
     lote y su PDF. No llama a la IA ni gasta cupo. --- */
  if (modo === "incluir") {
    const id = +b.casa_id;
    if (!id) return json({ error: "Falta la propuesta." }, 400);
    const { data: fila } = await sb.from("laureles_ia_casas").select("id,lote,config").eq("id", id).maybeSingle();
    if (!fila) return json({ error: "No encontré esa propuesta." }, 404);
    const poner = !!b.incluir;
    const cfg = { ...(fila.config || {}), en_analisis: poner, en_analisis_por: correo, en_analisis_en: new Date().toISOString() };
    const { error: eUp } = await sb.from("laureles_ia_casas").update({ config: cfg }).eq("id", id);
    if (eUp) return json({ error: "No se pudo guardar: " + eUp.message }, 500);
    return json({ ok: true, lote: fila.lote, en_analisis: poner });
  }

  /* --- cupos (sólo las consultas de diseño; los renders llevan su propio cupo) --- */
  const hoy = new Date(); hoy.setUTCHours(0, 0, 0, 0);
  const mes = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1));
  const [{ count: nDia }, { count: nMes }] = await Promise.all([
    sb.from("laureles_ia_uso").select("*", { count: "exact", head: true }).eq("usuario", usuario).like("modelo", "claude%").gte("creado", hoy.toISOString()),
    sb.from("laureles_ia_uso").select("*", { count: "exact", head: true }).like("modelo", "claude%").gte("creado", mes.toISOString()),
  ]);
  if ((nDia ?? 0) >= CUPO_DIA) return json({ error: `Llegaste al cupo de ${CUPO_DIA} consultas por día.`, uso: { hoy: nDia, cupo_dia: CUPO_DIA } }, 429);
  if ((nMes ?? 0) >= CUPO_MES) return json({ error: `El proyecto llegó al tope de ${CUPO_MES} consultas este mes.`, uso: { mes: nMes, cupo_mes: CUPO_MES } }, 429);

  const lote = +b.lote;
  const ficha = b.ficha;
  const mensaje = String(b.mensaje || "").trim().slice(0, 2000);
  if (!lote || !ficha || typeof ficha !== "object") return json({ error: "Falta la ficha del lote." }, 400);
  if (!mensaje) return json({ error: "Escribe qué casa quieres." }, 400);

  /* --- modo "mejorar": reescribe la idea del cliente como un encargo claro,
     con los datos del lote y la norma de la PH. Devuelve texto, no bloques. --- */
  if (modo === "mejorar") {
    const sisM = `Eres el asistente de diseño de Laureles Campestre (parcelación campestre en El Caimo, Armenia, Quindío). Un asesor te pasa la idea de casa que le contó un cliente, a veces en pocas palabras. Reescríbela como un encargo claro y completo para el configurador de la casa, que luego la dibuja en el lote.

Reglas:
- Respeta lo que pidió el cliente; no le cambies nada de lo que dijo. Completa lo que falte con lo típico de una casa campestre de Laureles y dilo como propuesta ("propongo…").
- Programa: alcobas (cuál es la principal, con baño y vestier), baños, sala, comedor, cocina, estudio si aplica, ropas, carport (cuántos carros), terraza, piscina o no.
- Prioridades: hacia dónde mira la zona social (la vista del lote es hacia "${ficha.vista_hacia}"), privacidad de las alcobas, relación con el jardín.
- Norma de Laureles: un solo piso hacia arriba, máximo 6,00 m con parapeto; el volumen social puede ir en doble altura; ${ficha.permite_piso_inferior ? "este lote SÍ admite un piso inferior semienterrado ladera abajo" : "este lote NO admite piso inferior"}; nunca segundo piso. La entrada principal y el garaje doble van al frente, sobre el antejardín; la piscina, la zona social y la fachada principal miran al fondo del lote, nunca a la vía. Fachadas en concreto a la vista, vidrio con acero negro, piedra del río y carport en pérgola de madera.
- Tamaño: el lote tiene ${ficha.area_util_m2} m² útiles y permite hasta ${ficha.construible_30pct_m2} m² construidos; la casa cabe en una envolvente de ${(ficha.envolvente_m && ficha.envolvente_m.L) || "NO_DISPONIBLE"} × ${(ficha.envolvente_m && ficha.envolvente_m.Dc) || "NO_DISPONIBLE"} m. Da un área total aproximada que quepa.
- No inventes datos del cliente (nombres, número de hijos, presupuesto) que no estén en la idea.
- Escribe en el idioma de la idea, como lo escribiría el asesor, en un solo párrafo de 70 a 130 palabras. Sin títulos, sin viñetas, sin comillas. Responde solo con el texto del encargo.`;
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": llave, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODELO, max_tokens: 3000, system: sisM, thinking: { type: "between_tools" }, output_config: { effort: "low" }, messages: [{ role: "user", content: mensaje }] }),
      });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) {
        const msg = j?.error?.message || `${r.status} ${r.statusText}`;
        await sb.from("laureles_ia_uso").insert({ usuario, correo, lote, modelo: MODELO, ok: false, error: ("mejorar: " + msg).slice(0, 300) });
        return json({ error: "Anthropic respondió con error: " + msg }, 502);
      }
      const texto = (j.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("").trim();
      await sb.from("laureles_ia_uso").insert({ usuario, correo, lote, modelo: MODELO, tokens_entrada: j.usage?.input_tokens || 0, tokens_salida: j.usage?.output_tokens || 0, ok: !!texto, error: texto ? null : "mejorar sin texto" });
      if (!texto) return json({ error: "La IA no devolvió texto. Intenta de nuevo." }, 502);
      return json({ texto, uso: { hoy: (nDia ?? 0) + 1, cupo_dia: CUPO_DIA } });
    } catch (e) {
      return json({ error: "No se pudo llegar a la API de Anthropic." }, 502);
    }
  }

  /* historial corto para poder decir "hazla más pequeña" */
  const msgs: { role: "user" | "assistant"; content: any }[] = [];
  const hist = Array.isArray(b.historial) ? b.historial.slice(-6) : [];
  for (const h of hist) {
    if (h && h.rol === "usuario" && h.texto) msgs.push({ role: "user", content: String(h.texto).slice(0, 2000) });
    else if (h && h.rol === "asistente" && h.config) {
      msgs.push({ role: "assistant", content: [{ type: "tool_use", id: "toolu_prev_" + msgs.length, name: "configurar_casa", input: h.config }] });
      msgs.push({ role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_prev_" + (msgs.length - 1), content: "Configuración aplicada en el 3D." }] });
    }
  }
  msgs.push({ role: "user", content: mensaje });

  /* --- Anthropic ---
     Los modelos nuevos no dejan forzar la herramienta (tool_choice "tool"): se
     ofrece con "auto" y, si la respuesta viene en prosa, se pide una vez más. */
  const t0 = Date.now();
  const llamar = async (m: any[]) => {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": llave, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODELO, max_tokens: 16000, system: sistema(ficha), tools: [HERRAMIENTA], tool_choice: { type: "auto" },
        thinking: { type: "between_tools" }, output_config: { effort: "high" }, messages: m }),
    });
    const j: any = await r.json().catch(() => ({}));
    return { r, j };
  };
  let ent = 0, sal = 0, tu: any = null, tuTurno: any[] = [], tuMsgs: any[] = msgs, parada = "";
  try {
    let { r, j } = await llamar(msgs);
    if (!r.ok) {
      const msg = j?.error?.message || `${r.status} ${r.statusText}`;
      await sb.from("laureles_ia_uso").insert({ usuario, correo, lote, modelo: MODELO, ok: false, error: msg.slice(0, 300) });
      return json({ error: "Anthropic respondió con error: " + msg }, 502);
    }
    ent += j.usage?.input_tokens || 0; sal += j.usage?.output_tokens || 0; parada = j.stop_reason || "";
    tu = (j.content || []).find((c: any) => c.type === "tool_use" && c.name === "configurar_casa");
    if (tu) tuTurno = j.content;
    if (!tu && Array.isArray(j.content) && j.stop_reason !== "max_tokens" && j.stop_reason !== "refusal") {
      const m2 = msgs.concat([{ role: "assistant", content: j.content }, { role: "user", content: "Entrega la propuesta usando la herramienta configurar_casa, con los bloques y los espacios. No escribas nada fuera de la herramienta." }]);
      ({ r, j } = await llamar(m2));
      if (r.ok) { ent += j.usage?.input_tokens || 0; sal += j.usage?.output_tokens || 0; parada = j.stop_reason || parada;
        tu = (j.content || []).find((c: any) => c.type === "tool_use" && c.name === "configurar_casa");
        if (tu) { tuTurno = j.content; tuMsgs = m2; } }
    }
  } catch (e) {
    await sb.from("laureles_ia_uso").insert({ usuario, correo, lote, modelo: MODELO, ok: false, error: "red: " + String(e).slice(0, 300) });
    return json({ error: "No se pudo llegar a la API de Anthropic." }, 502);
  }
  /* --- revisión de la zonificación de la PH: si la propuesta pone la
     piscina, el deck o la sala hacia la vía, o el garaje lejos de ella, se le
     pide UNA vez que lo corrija; se queda con la versión que menos falle. --- */
  const Dc = +(ficha?.envolvente_m?.Dc) || 28.4;
  const problemas = (cfg: any): string[] => {
    const out: string[] = [];
    for (const bl of (cfg?.bloques || [])) {
      const v0 = Math.min(+bl.v0, +bl.v1), v1 = Math.max(+bl.v0, +bl.v1), vc = (v0 + v1) / 2;
      if ((bl.clase === "piscina" || bl.clase === "deck") && vc < Dc / 2)
        out.push(`«${bl.nombre}» quedó hacia la vía (centro en v=${vc.toFixed(1)} m): va en la mitad del fondo, con v mayor que ${(Dc / 2).toFixed(1)} m.`);
      if (bl.clase === "porche" && /carport|garaj|parq/i.test(String(bl.nombre || "")) && v0 > 8)
        out.push(`«${bl.nombre}» no está al frente (empieza en v=${v0.toFixed(1)} m): el garaje doble va junto al antejardín, desde v=0.`);
    }
    /* --- revisión de la planta como la haría un arquitecto --- */
    const N = (e: any) => ({ ...e, u0: Math.min(+e.u0, +e.u1), u1: Math.max(+e.u0, +e.u1), v0: Math.min(+e.v0, +e.v1), v1: Math.max(+e.v0, +e.v1), nivel: e.nivel ?? 1 });
    const esp = (cfg?.espacios || []).map(N);
    const muros = (cfg?.bloques || []).filter((b: any) => b.clase === "muro").map(N);
    const area = (r: any) => (r.u1 - r.u0) * (r.v1 - r.v0);
    const toca = (a: any, b: any) => {
      if (a.nivel !== b.nivel) return false;
      const eps = 0.06;
      if (Math.abs(a.u1 - b.u0) < eps || Math.abs(b.u1 - a.u0) < eps) { if (Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0) >= 0.9) return true; }
      if (Math.abs(a.v1 - b.v0) < eps || Math.abs(b.v1 - a.v0) < eps) { if (Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0) >= 0.9) return true; }
      return false;
    };
    const de = (t: string[]) => esp.filter((e: any) => t.includes(e.tipo));
    const vecinoDe = (e: any, t: string[]) => esp.some((x: any) => x !== e && t.includes(x.tipo) && toca(e, x));
    const arq: string[] = [];
    for (const a of de(["alcoba", "alcoba_principal"]))
      if (!vecinoDe(a, ["circulacion", "hall"])) arq.push(`«${a.nombre}» no abre a ninguna circulación ni al hall (comparten menos de 0,9 m de muro).`);
    for (const bn of de(["bano"]))
      if (!vecinoDe(bn, ["alcoba", "alcoba_principal", "vestier", "circulacion", "hall"])) arq.push(`«${bn.nombre}» no toca ninguna alcoba, vestier, circulación ni el hall: no tiene a quién servir.`);
    for (const p of de(["alcoba_principal"]))
      if (!vecinoDe(p, ["bano"]) && !esp.some((v: any) => v.tipo === "vestier" && toca(p, v) && vecinoDe(v, ["bano"]))) arq.push(`«${p.nombre}» no tiene baño propio contiguo (directo o a través del vestier).`);
    for (const k of de(["cocina"]))
      if (!vecinoDe(k, ["comedor", "sala"])) arq.push(`«${k.nombre}» no toca el comedor ni la sala.`);
    if (de(["alcoba", "alcoba_principal"]).length >= 2 && !de(["bano"]).some((bn: any) => vecinoDe(bn, ["hall", "circulacion", "comedor"]) ))
      arq.push("Falta un baño social que abra al hall o a una circulación, cerca de la zona social.");
    for (const h of de(["sala", "comedor", "cocina", "alcoba", "alcoba_principal", "estudio"])) {
      const w = h.u1 - h.u0, l = h.v1 - h.v0, r = Math.max(w, l) / Math.max(0.1, Math.min(w, l));
      if (r > 2.05) arq.push(`«${h.nombre}» es muy alargado (${w.toFixed(1)} × ${l.toFixed(1)} m, proporción 1:${r.toFixed(1)}); llévalo a 1:1,6 como máximo.`);
    }
    /* todo espacio habitable necesita una fachada (ventana): al menos 1,2 m sobre el borde de su bloque */
    for (const h of de(["sala", "comedor", "cocina", "alcoba", "alcoba_principal", "estudio"])) {
      const m = muros.find((b: any) => b.nivel === h.nivel && (h.u0 + h.u1) / 2 >= b.u0 && (h.u0 + h.u1) / 2 <= b.u1 && (h.v0 + h.v1) / 2 >= b.v0 && (h.v0 + h.v1) / 2 <= b.v1);
      if (!m) continue;
      const e = 0.06, fx = Math.min(h.u1, m.u1) - Math.max(h.u0, m.u0), fy = Math.min(h.v1, m.v1) - Math.max(h.v0, m.v0);
      const fachada = ((Math.abs(h.v0 - m.v0) < e || Math.abs(h.v1 - m.v1) < e) && fx >= 1.2) || ((Math.abs(h.u0 - m.u0) < e || Math.abs(h.u1 - m.u1) < e) && fy >= 1.2);
      if (!fachada) arq.push(`«${h.nombre}» quedó encerrado dentro del bloque «${m.nombre}», sin muro exterior para una ventana; todo espacio habitable va contra una fachada.`);
    }
    for (const r of de(["ropas"])) if (area(r) > 9) arq.push(`«${r.nombre}» mide ${Math.round(area(r))} m²; unas ropas van de 4 a 6 m².`);
    const aCerr = muros.filter((m: any) => m.nivel === 1).reduce((s: number, m: any) => s + area(m), 0);
    const aCirc = de(["circulacion"]).filter((e: any) => e.nivel === 1).reduce((s: number, e: any) => s + area(e), 0);
    if (aCerr > 0 && aCirc / aCerr > 0.15) arq.push(`La circulación ocupa ${Math.round(100 * aCirc / aCerr)} % del área cerrada (${Math.round(aCirc)} m²); bájala a 12 % o menos con un solo corredor.`);
    for (const m of muros) {
      const dentro = esp.filter((e: any) => e.nivel === m.nivel && (e.u0 + e.u1) / 2 >= m.u0 && (e.u0 + e.u1) / 2 <= m.u1 && (e.v0 + e.v1) / 2 >= m.v0 && (e.v0 + e.v1) / 2 <= m.v1);
      const libre = area(m) - dentro.reduce((s: number, e: any) => s + area(e), 0);
      if (esp.length && libre > 2.5) arq.push(`En «${m.nombre}» quedan ${Math.round(libre)} m² sin asignar a ningún espacio.`);
    }
    out.push(...arq.slice(0, 8));
    for (const e of (cfg?.espacios || [])) {
      const vc = (+e.v0 + +e.v1) / 2;
      const ae = Math.abs((+e.u1 - +e.u0) * (+e.v1 - +e.v0));
      if (e.tipo === "deposito" && ae > 8)
        out.push(`«${e.nombre}» mide ${Math.round(ae)} m²: un depósito va hasta 6 m²; reparte esa área en las alcobas, el estudio o la zona social, o achica el bloque.`);
      if ((e.tipo === "sala" || e.tipo === "comedor") && (e.nivel ?? 1) === 1 && vc < Dc * 0.4)
        out.push(`«${e.nombre}» quedó hacia la vía: la zona social y la fachada principal miran al fondo del lote.`);
    }
    return out;
  };
  let corregido: string[] = [], pendientes: string[] = [];
  if (tu) {
    const pr = problemas(tu.input);
    if (pr.length) {
      try {
        const m3 = tuMsgs.concat([
          { role: "assistant", content: tuTurno.length ? tuTurno : [{ type: "tool_use", id: tu.id, name: tu.name, input: tu.input }] },
          { role: "user", content: [{ type: "tool_result", tool_use_id: tu.id, content: "Revisión del arquitecto de Laureles (norma de la PH y calidad de la planta). Corrige TODO esto y entrega la propuesta completa otra vez con configurar_casa, manteniendo lo que ya estaba bien:\n- " + pr.join("\n- ") }] },
        ]);
        const { r, j } = await llamar(m3);
        if (r.ok) {
          ent += j.usage?.input_tokens || 0; sal += j.usage?.output_tokens || 0;
          const t2 = (j.content || []).find((c: any) => c.type === "tool_use" && c.name === "configurar_casa");
          if (t2 && problemas(t2.input).length < pr.length) { tu = t2; corregido = pr; }
        }
      } catch (_e) { /* se queda la primera versión; el sitio avisa */ }
      pendientes = problemas(tu.input);
    }
  }
  if (!tu) {
    await sb.from("laureles_ia_uso").insert({ usuario, correo, lote, modelo: MODELO, tokens_entrada: ent, tokens_salida: sal, ok: false, error: "sin tool_use · " + parada });
    if (parada === "refusal") return json({ error: "La IA no quiso responder esa solicitud. Escríbela de otra forma." }, 502);
    return json({ error: "La respuesta no trajo una configuración (" + (parada || "sin motivo") + "). Intenta de nuevo; si se repite, pide una casa más sencilla." }, 502);
  }
  await sb.from("laureles_ia_uso").insert({ usuario, correo, lote, modelo: MODELO, tokens_entrada: ent, tokens_salida: sal, ok: true });

  return json({
    config: tu.input,
    corregido,
    pendientes,
    modelo: MODELO,
    ms: Date.now() - t0,
    uso: { hoy: (nDia ?? 0) + 1, cupo_dia: CUPO_DIA, mes: (nMes ?? 0) + 1, cupo_mes: CUPO_MES, tokens_entrada: ent, tokens_salida: sal },
  });
});
