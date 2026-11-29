// Backend del prototipo: dos funciones "callable" que hacen de intermediario
// entre la web y la API de Veo. La clave de la API vive solo aquí (Secret Manager).

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");
const { defineSecret, defineString } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const {
  BASE_URL,
  MODELOS,
  DURACION_ALTA_RESOLUCION,
  FORMATOS,
  TIPOS_IMAGEN,
} = require("./config");

admin.initializeApp();
const db = admin.firestore();
const bucket = admin.storage().bucket();
const { FieldValue } = admin.firestore;

setGlobalOptions({ region: "europe-west1", maxInstances: 5 });

const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");
const ALLOWED_EMAILS = defineString("ALLOWED_EMAILS");

const MAX_INTENTOS_DESCARGA = 3;

// ---------- Utilidades ----------

function comprobarUsuario(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Debes iniciar sesión.");
  }
  const email = String(request.auth.token.email || "").toLowerCase();
  const permitidos = ALLOWED_EMAILS.value()
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (!permitidos.includes(email)) {
    throw new HttpsError("permission-denied", "Tu cuenta no tiene acceso a este prototipo.");
  }
  return { uid: request.auth.uid, email };
}

function validarParametros(data) {
  const modelo = MODELOS[data.modelo];
  if (!modelo) throw new HttpsError("invalid-argument", "Modelo no válido.");

  const prompt = String(data.prompt || "").trim();
  if (prompt.length < 3) throw new HttpsError("invalid-argument", "Escribe un prompt.");
  if (prompt.length > 4000) throw new HttpsError("invalid-argument", "El prompt es demasiado largo (máx. 4000 caracteres).");

  const negativePrompt = String(data.negativePrompt || "").trim();
  if (negativePrompt.length > 1000) throw new HttpsError("invalid-argument", "El prompt negativo es demasiado largo (máx. 1000 caracteres).");

  if (!FORMATOS.includes(data.formato)) throw new HttpsError("invalid-argument", "Formato no válido.");
  if (!modelo.resoluciones.includes(data.resolucion)) throw new HttpsError("invalid-argument", "Resolución no disponible para este modelo.");

  const duracion = Number(data.duracion);
  if (!modelo.duraciones.includes(duracion)) throw new HttpsError("invalid-argument", "Duración no válida.");
  if (data.resolucion !== "720p" && duracion !== DURACION_ALTA_RESOLUCION) {
    throw new HttpsError("invalid-argument", `Con ${data.resolucion} la duración debe ser de ${DURACION_ALTA_RESOLUCION} segundos.`);
  }

  let imagen = null;
  if (data.imagen) {
    const { base64, mimeType } = data.imagen;
    if (!TIPOS_IMAGEN.includes(mimeType)) throw new HttpsError("invalid-argument", "La imagen debe ser JPG, PNG o WEBP.");
    if (typeof base64 !== "string" || base64.length < 100) throw new HttpsError("invalid-argument", "Imagen no válida.");
    if (base64.length > 9_000_000) throw new HttpsError("invalid-argument", "La imagen es demasiado grande.");
    imagen = { base64, mimeType };
  }

  const costeEstimado = Math.round(modelo.precioSegundo[data.resolucion] * duracion * 100) / 100;

  return {
    modeloClave: data.modelo,
    modelo,
    prompt,
    negativePrompt,
    formato: data.formato,
    resolucion: data.resolucion,
    duracion,
    imagen,
    costeEstimado,
  };
}

function mensajeErrorApi(json, status) {
  const msg = json && json.error && json.error.message;
  return msg ? `Error de la API de Google (${status}): ${msg}` : `Error de la API de Google (${status}).`;
}

// ---------- Función 1: lanzar la generación ----------

exports.iniciarVideo = onCall(
  { secrets: [GEMINI_API_KEY], timeoutSeconds: 60, memory: "512MiB" },
  async (request) => {
    const { uid } = comprobarUsuario(request);
    const p = validarParametros(request.data || {});

    const instancia = { prompt: p.prompt };
    if (p.imagen) {
      instancia.image = { bytesBase64Encoded: p.imagen.base64, mimeType: p.imagen.mimeType };
    }

    const parametros = {
      aspectRatio: p.formato,
      resolution: p.resolucion,
      durationSeconds: p.duracion,
    };
    if (p.negativePrompt) parametros.negativePrompt = p.negativePrompt;

    const resp = await fetch(`${BASE_URL}/models/${p.modelo.id}:predictLongRunning`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY.value(),
      },
      body: JSON.stringify({ instances: [instancia], parameters: parametros }),
    });
    const json = await resp.json().catch(() => ({}));

    if (!resp.ok || !json.name) {
      logger.error("Fallo al iniciar vídeo", { status: resp.status, json });
      throw new HttpsError("failed-precondition", mensajeErrorApi(json, resp.status));
    }

    const ref = db.collection("trabajos").doc();
    await ref.set({
      uid,
      estado: "generando",
      operacion: json.name,
      modelo: p.modeloClave,
      modeloId: p.modelo.id,
      prompt: p.prompt,
      negativePrompt: p.negativePrompt,
      formato: p.formato,
      resolucion: p.resolucion,
      duracion: p.duracion,
      conImagen: Boolean(p.imagen),
      costeEstimado: p.costeEstimado,
      intentosDescarga: 0,
      creado: FieldValue.serverTimestamp(),
      actualizado: FieldValue.serverTimestamp(),
    });

    return { id: ref.id };
  }
);

// ---------- Función 2: comprobar el estado y guardar el vídeo ----------

exports.comprobarVideo = onCall(
  { secrets: [GEMINI_API_KEY], timeoutSeconds: 300, memory: "1GiB" },
  async (request) => {
    const { uid } = comprobarUsuario(request);
    const id = String((request.data && request.data.id) || "");
    if (!id) throw new HttpsError("invalid-argument", "Falta el id del trabajo.");

    const ref = db.collection("trabajos").doc(id);
    const snap = await ref.get();
    if (!snap.exists || snap.data().uid !== uid) {
      throw new HttpsError("not-found", "Trabajo no encontrado.");
    }
    const t = snap.data();
    if (t.estado !== "generando") return { estado: t.estado };

    const clave = GEMINI_API_KEY.value();

    // 1. Preguntar a Google cómo va la operación
    const resp = await fetch(`${BASE_URL}/${t.operacion}`, {
      headers: { "x-goog-api-key": clave },
    });
    const op = await resp.json().catch(() => ({}));

    if (!resp.ok) {
      if (resp.status === 404) {
        await ref.update({ estado: "error", error: "Google ya no encuentra esta operación.", actualizado: FieldValue.serverTimestamp() });
        return { estado: "error" };
      }
      logger.warn("Fallo temporal al consultar operación", { status: resp.status, op });
      return { estado: "generando" };
    }

    if (!op.done) return { estado: "generando" };

    if (op.error) {
      await ref.update({ estado: "error", error: op.error.message || "Error en la generación.", actualizado: FieldValue.serverTimestamp() });
      return { estado: "error" };
    }

    const respuesta = (op.response && op.response.generateVideoResponse) || {};
    const muestra = (respuesta.generatedSamples || [])[0];
    const uri = muestra && muestra.video && muestra.video.uri;

    if (!uri) {
      const motivos = respuesta.raiMediaFilteredReasons;
      const error = Array.isArray(motivos) && motivos.length
        ? `Google bloqueó el vídeo: ${motivos.join(" ")}`
        : "Google no devolvió ningún vídeo (posible filtro de contenido).";
      await ref.update({ estado: "error", error, actualizado: FieldValue.serverTimestamp() });
      return { estado: "error" };
    }

    // 2. Reservar el trabajo para que no se descargue dos veces a la vez
    const reservado = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (s.data().estado !== "generando") return false;
      tx.update(ref, { estado: "guardando", actualizado: FieldValue.serverTimestamp() });
      return true;
    });
    if (!reservado) return { estado: "guardando" };

    // 3. Descargar el vídeo de Google y guardarlo en Cloud Storage
    try {
      const video = await fetch(uri, { headers: { "x-goog-api-key": clave }, redirect: "follow" });
      if (!video.ok) throw new Error(`Descarga fallida (${video.status})`);
      const buffer = Buffer.from(await video.arrayBuffer());

      const ruta = `videos/${uid}/${id}.mp4`;
      await bucket.file(ruta).save(buffer, { contentType: "video/mp4", resumable: false });

      await ref.update({
        estado: "completado",
        ruta,
        tamano: buffer.length,
        actualizado: FieldValue.serverTimestamp(),
      });
      return { estado: "completado" };
    } catch (e) {
      const intentos = (t.intentosDescarga || 0) + 1;
      logger.error("Fallo al guardar vídeo", { id, intentos, error: e.message });
      if (intentos >= MAX_INTENTOS_DESCARGA) {
        await ref.update({ estado: "error", error: `No se pudo guardar el vídeo: ${e.message}`, intentosDescarga: intentos, actualizado: FieldValue.serverTimestamp() });
        return { estado: "error" };
      }
      await ref.update({ estado: "generando", intentosDescarga: intentos, actualizado: FieldValue.serverTimestamp() });
      return { estado: "generando" };
    }
  }
);
