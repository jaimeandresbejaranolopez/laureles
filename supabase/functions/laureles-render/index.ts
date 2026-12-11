/* =============================================================================
   laureles-render — "así se vería": render ilustrativo de la casa propuesta
   -----------------------------------------------------------------------------
   Recibe la CAPTURA del 3D del sitio (la casa de bloques implantada en el
   terreno medido, a escala real) y se la pasa a un modelo de imagen para que la
   vista como una fotografía, conservando la volumetría. Hay dos proveedores:
     · Google Gemini ("Nano Banana")      secreto GEMINI_API_KEY_LAURELES
     · OpenAI (ChatGPT, gpt-image)         secreto OPENAI_API_KEY_LAURELES
   Se usa el que tenga llave; si están las dos, primero el de
   LAURELES_RENDER_PROVEEDOR ("gemini" por defecto, decisión de la gerencia dic-2026) y, si falla, el otro.
   La imagen queda en Storage (bucket laureles-renders) y la URL en la
   propuesta (laureles_ia_casas.render_url).

   Secretos opcionales:
     LAURELES_RENDER_PROVEEDOR      "gemini" (defecto) u "openai"
     LAURELES_RENDER_MODELO         Gemini, por defecto "gemini-3.1-flash-image"
     LAURELES_RENDER_OPENAI_MODELO  OpenAI, por defecto "gpt-image-2.5-sunburst"
     LAURELES_RENDER_CUPO_DIA       renders por persona y día (15)
     LAURELES_RENDER_CUPO_MES       renders del proyecto por mes (300)
     LAURELES_RENDER_ESTILO_V2      reemplaza la norma arquitectónica de abajo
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

const MODELO_G = Deno.env.get("LAURELES_RENDER_MODELO") || "gemini-3.1-flash-image";
const MODELO_O = Deno.env.get("LAURELES_RENDER_OPENAI_MODELO") || "gpt-image-2.5-sunburst";
const CUPO_DIA = +(Deno.env.get("LAURELES_RENDER_CUPO_DIA") || 15);
const CUPO_MES = +(Deno.env.get("LAURELES_RENDER_CUPO_MES") || 300);

/* -----------------------------------------------------------------------
   NORMA ARQUITECTÓNICA DE LAURELES (propiedad horizontal), dic-2026.
   Sale de las fachadas de referencia que escogió la gerencia: prismas de
   concreto a la vista, un volumen social de doble altura en vidrio y acero
   negro, paños de piedra del río, pérgola de madera para el carport, jardín
   tropical. Un solo piso hacia arriba, 6 m máximo con parapeto; piso
   inferior sólo ladera abajo, nunca pisos en altura.
   ----------------------------------------------------------------------- */
const ESTILO_LAURELES = Deno.env.get("LAURELES_RENDER_ESTILO_V2") || `
ARCHITECTURAL CODE OF LAURELES CAMPESTRE (mandatory, identical in every image):
- Storeys and height: ONE single storey above the access level. Never add an upper floor, a mezzanine, a roof room or a roof terrace with railings. Total height including the parapet is at most 6 m; only the social volume may be double-height (5 to 5.6 m) with a clerestory band of glass on top.
- Lower floor: only when stated below. It is half-buried into the slope on the downhill side, under the terrace of the main floor, with a dry-laid river-stone facade and floor-to-ceiling glass. The house steps DOWN the hill, never up.
- Volumes: pure rectangular prisms with flat roofs, thin black steel fascias and slim overhangs, strong horizontality. On large lots the house opens into single-storey pavilions joined by a corridor, with gardens and courtyards between them.
- Materials, closed palette: board-formed exposed concrete (light warm grey, horizontal formwork marks) for the closed volumes facing the street and the sides; large panels of local rustic river stone (rounded grey and ochre stones) on one volume and on the plinths; floor-to-ceiling glazing with black steel mullions on the social volume; warm wood ceilings and a pivoting wood entrance door. A warm sand mineral plaster (never white) is allowed only on secondary volumes.
- Carport: flat pergola of wood slats on black steel posts at the front, next to the access, over concrete-grass pavers.
- Access: a straight path of large concrete slabs with grass joints from the street to the glass volume.
- Landscape: lush tropical gardens (heliconias, elephant ears, bromeliads, agaves, palms), boulders, lawn, yellow and pink guayacán trees, coffee plants and guadua bamboo; hedges instead of fences.
- Zoning: the front garden next to the road holds only the main entrance path and the driveway to the double carport. The pool, the terraces and the main glazed facade always face the BACK of the lot, away from the road; the facade towards the road is the most closed one.
- Pool, if present: rectangular, at the back of the lot (never between the house and the road), infinity edge, river-stone retaining wall, wooden deck.
- Slopes: river-stone retaining walls and stone stairs.
- Colors: concrete grey, river stone, black steel, honey wood, deep greens. NO white boxes, NO clay roof tiles, NO pitched roofs, NO ceramic cladding, NO bright colors, NO arches, NO classical columns, NO balusters.
- Light: late afternoon golden light (16:30), long soft shadows, warm interior light through the glass, the Cordillera Central mountains in the background.
`.trim();

function promptRender(f: any, extra: string): string {
  const vista = f?.vista_hacia ? `The main view of the lot is towards the ${f.vista_hacia}.` : "";
  const c = f?.casa || {};
  const casa = [
    c.doble_altura ? "The tallest volume is the double-height glass social volume." : "",
    c.piso_inferior ? "This house HAS a half-buried lower floor on the downhill side (not visible in the massing): show its river-stone and glass facade below the main floor terrace." : "This house has NO lower floor and NO upper floor: single storey only.",
    c.carport ? "The low flat slab at the front is the wood-slat pergola carport." : "",
    c.piscina ? "The blue rectangle is the pool." : "",
  ].filter(Boolean).join(" ");
  /* la casa volumen por volumen, sacada de la planta: foto y planta cuentan la misma casa */
  const vols = Array.isArray(c.volumenes) && c.volumenes.length
    ? `THE HOUSE, VOLUME BY VOLUME (taken from its floor plan; the image must match it, same uses in the same places): ${c.volumenes.slice(0, 14).map((v: string, i: number) => `${i + 1}) ${String(v).slice(0, 240)}`).join("; ")}. Openings follow the uses: floor-to-ceiling glass only on living, dining, kitchen and bedrooms facing the garden at the back; bathrooms, laundry, storage and closets get small high windows or none; the facades towards the road are closed concrete and stone with the entrance door. A double-height volume shows its height as tall glass, never as a second floor.`
    : "";
  const cam = c.camara
    ? "CAMERA: the image is taken from the back of the lot, diagonally, looking towards the road: the open back garden in the foreground, then the pool and the glazed social facade facing the camera; the private wing and the carport beyond, near the road."
    : "";
  /* la escala del lote: el render tendía a poner la casa en un lote pequeño */
  const area = +f?.area_util_m2 || 0, fr = +f?.frente_m || 0, fo = +f?.fondo_m || 0, huella = +c.huella_m2 || 0;
  const escala = area ? `SCALE OF THE LAND (real measurements, keep them): the lot is about ${Math.round(fr)} m wide along the road and ${Math.round(fo)} m deep, ${Math.round(area).toLocaleString("en")} m² of usable land${huella ? `, and the house covers only about ${Math.round(huella)} m², roughly ${Math.max(1, Math.round(100 * huella / area))} % of the lot` : ""}. The house must look small within a large open lot: wide lawn and gardens on both sides and a long stretch of open land behind it, reaching far towards the back of the lot. Do NOT shrink the lot, do NOT crop it around the house, do NOT put hedges, walls or neighbouring houses close around the house. Keep the 10 m front garden between the road and the house, with the entrance path and the driveway. Neighbouring lots are open countryside.` : "";
  return `Turn this 3D massing image into a photorealistic architectural rendering, keeping EXACTLY the same camera, the same position, proportions, number of storeys and footprint of every volume, the pool and the deck. Do not add, move or remove buildings. No text, no logos, no people in the foreground. Setting: the Colombian coffee region (Eje Cafetero, Quindío). ${vista} ${casa}
${cam}
${vols}
${escala}
${ESTILO_LAURELES}
${extra ? "Client wishes (only where they do not contradict the architectural code above): " + extra : ""}`.trim();
}

/* busca la imagen en cualquier forma de respuesta */
function buscarImagen(o: any, prof = 0): { data: string; mime: string } | null {
  if (!o || prof > 8) return null;
  if (typeof o === "object") {
    if (typeof o.data === "string" && o.data.length > 1000 && (o.type === "image" || o.mime_type || o.mimeType))
      return { data: o.data, mime: o.mime_type || o.mimeType || "image/jpeg" };
    if (o.inlineData && typeof o.inlineData.data === "string") return { data: o.inlineData.data, mime: o.inlineData.mimeType || "image/jpeg" };
    if (o.inline_data && typeof o.inline_data.data === "string") return { data: o.inline_data.data, mime: o.inline_data.mime_type || "image/jpeg" };
    if (typeof o.output_image === "string" && o.output_image.length > 1000) return { data: o.output_image, mime: "image/jpeg" };
    for (const k of Object.keys(o)) { const r = buscarImagen(o[k], prof + 1); if (r) return r; }
  }
  if (Array.isArray(o)) for (const x of o) { const r = buscarImagen(x, prof + 1); if (r) return r; }
  return null;
}

type Res = { salida: { data: string; mime: string } | null; detalle: string; modelo: string };

async function conGemini(llave: string, prompt: string, mime: string, data: string): Promise<Res> {
  let detalle = "";
  /* 1. Interactions API */
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST", headers: { "x-goog-api-key": llave, "content-type": "application/json" },
      body: JSON.stringify({ model: MODELO_G, input: [{ type: "text", text: prompt }, { type: "image", mime_type: mime, data }],
        response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: "16:9", image_size: "2K" } }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (r.ok) { const s = buscarImagen(j); if (s) return { salida: s, detalle: "", modelo: "gemini:" + MODELO_G }; detalle = "interactions sin imagen"; }
    else detalle = "interactions " + r.status + " " + (j?.error?.message || "").slice(0, 200);
  } catch (e) { detalle = "interactions: " + String(e).slice(0, 200); }
  /* 2. generateContent */
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELO_G}:generateContent`, {
      method: "POST", headers: { "x-goog-api-key": llave, "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mime, data } }] }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "16:9", imageSize: "2K" } } }),
    });
    const j: any = await r.json().catch(() => ({}));
    if (r.ok) { const s = buscarImagen(j); if (s) return { salida: s, detalle: "", modelo: "gemini:" + MODELO_G }; detalle += " | generateContent sin imagen"; }
    else detalle += " | generateContent " + r.status + " " + (j?.error?.message || "").slice(0, 200);
  } catch (e) { detalle += " | generateContent: " + String(e).slice(0, 200); }
  return { salida: null, detalle: "Gemini: " + detalle, modelo: "gemini:" + MODELO_G };
}

/* OpenAI Image API, edición con imagen de referencia (POST /v1/images/edits, cuerpo JSON) */
async function conOpenAI(llave: string, prompt: string, mime: string, data: string): Promise<Res> {
  try {
    const r = await fetch("https://api.openai.com/v1/images/edits", {
      method: "POST", headers: { "Authorization": `Bearer ${llave}`, "content-type": "application/json" },
      body: JSON.stringify({ model: MODELO_O, images: [{ image_url: `data:${mime};base64,${data}` }], prompt,
        size: "1536x864", quality: "high", output_format: "jpeg", n: 1 }),
    });
    const j: any = await r.json().catch(() => ({}));
    const b64 = j?.data?.[0]?.b64_json;
    if (r.ok && typeof b64 === "string" && b64.length > 1000) return { salida: { data: b64, mime: "image/jpeg" }, detalle: "", modelo: "openai:" + MODELO_O };
    return { salida: null, detalle: "OpenAI: " + r.status + " " + (j?.error?.message || "sin imagen").slice(0, 220), modelo: "openai:" + MODELO_O };
  } catch (e) { return { salida: null, detalle: "OpenAI: " + String(e).slice(0, 200), modelo: "openai:" + MODELO_O }; }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Sólo POST" }, 405);
  const kG = Deno.env.get("GEMINI_API_KEY_LAURELES") || "";
  const kO = Deno.env.get("OPENAI_API_KEY_LAURELES") || "";
  if (!kG && !kO) return json({ error: "Falta la llave de imágenes en Supabase (GEMINI_API_KEY_LAURELES u OPENAI_API_KEY_LAURELES)." }, 500);

  const auth = req.headers.get("Authorization") || "";
  const jwt = auth.replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "Hace falta una sesión de administrador." }, 401);
  const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, servicio = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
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
  const hoy = new Date(); hoy.setUTCHours(0, 0, 0, 0);
  const mes = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), 1));
  const deImagen = "modelo.like.gemini%,modelo.like.openai%";
  const [{ count: nDia }, { count: nMes }] = await Promise.all([
    sb.from("laureles_ia_uso").select("*", { count: "exact", head: true }).eq("usuario", usuario).eq("ok", true).or(deImagen).gte("creado", hoy.toISOString()),
    sb.from("laureles_ia_uso").select("*", { count: "exact", head: true }).eq("ok", true).or(deImagen).gte("creado", mes.toISOString()),
  ]);
  if ((nDia ?? 0) >= CUPO_DIA) return json({ error: `Llegaste al cupo de ${CUPO_DIA} renders por día.` }, 429);
  if ((nMes ?? 0) >= CUPO_MES) return json({ error: `El proyecto llegó al tope de ${CUPO_MES} renders este mes.` }, 429);

  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Cuerpo inválido." }, 400); }
  const lote = +b.lote, casaId = b.casa_id ? +b.casa_id : null;
  const img = String(b.imagen || "");                    /* dataURL o base64 */
  const m = img.match(/^data:(image\/[a-z]+);base64,(.+)$/i);
  const mime = m ? m[1] : "image/jpeg", data = m ? m[2] : img;
  if (!lote || data.length < 1000) return json({ error: "Falta la captura del 3D." }, 400);
  if (data.length > 6_000_000) return json({ error: "La captura es demasiado grande." }, 413);
  const extra = String(b.extra || "").slice(0, 600);
  const prompt = promptRender(b.ficha || {}, extra);

  /* orden de proveedores (los intentos fallidos no gastan cupo) */
  const pref = (Deno.env.get("LAURELES_RENDER_PROVEEDOR") || "gemini").toLowerCase();
  const orden: ("gemini" | "openai")[] = pref === "openai" ? ["openai", "gemini"] : ["gemini", "openai"];
  const t0 = Date.now();
  let res: Res | null = null; const fallas: string[] = [];
  for (const p of orden) {
    if (p === "gemini" && !kG) continue;
    if (p === "openai" && !kO) continue;
    const r = p === "gemini" ? await conGemini(kG, prompt, mime, data) : await conOpenAI(kO, prompt, mime, data);
    if (r.salida) { res = r; break; }
    fallas.push(r.detalle);
    await sb.from("laureles_ia_uso").insert({ usuario, correo, lote, modelo: r.modelo, ok: false, error: r.detalle.slice(0, 300) });
  }
  if (!res || !res.salida) return json({ error: "No salió imagen. " + fallas.join(" || ") }, 502);

  /* a Storage */
  const salida = res.salida;
  const bytes = Uint8Array.from(atob(salida.data), c => c.charCodeAt(0));
  const ext = salida.mime.includes("png") ? "png" : salida.mime.includes("webp") ? "webp" : "jpg";
  const ruta = `lote-${lote}/${Date.now()}-${usuario.slice(0, 8)}.${ext}`;
  const up = await sb.storage.from("laureles-renders").upload(ruta, bytes, { contentType: salida.mime, upsert: false });
  if (up.error) {
    await sb.from("laureles_ia_uso").insert({ usuario, correo, lote, modelo: res.modelo, ok: false, error: "storage: " + up.error.message.slice(0, 250) });
    return json({ error: "No se pudo guardar el render: " + up.error.message }, 500);
  }
  const pub = sb.storage.from("laureles-renders").getPublicUrl(ruta).data.publicUrl;
  if (casaId) await sb.from("laureles_ia_casas").update({ render_url: pub, render_prompt: prompt }).eq("id", casaId);
  await sb.from("laureles_ia_uso").insert({ usuario, correo, lote, modelo: res.modelo, ok: true });
  return json({ url: pub, modelo: res.modelo, ms: Date.now() - t0, mime: salida.mime, uso: { hoy: (nDia ?? 0) + 1, cupo_dia: CUPO_DIA } });
});
