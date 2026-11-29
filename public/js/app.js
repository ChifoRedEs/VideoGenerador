import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, collection, query, where, orderBy, limit, onSnapshot, doc, deleteDoc,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import {
  getStorage, ref as refStorage, getDownloadURL, deleteObject,
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";

import { firebaseConfig } from "./firebase-config.js";
import { MODELOS, DURACION_ALTA_RESOLUCION } from "./modelos.js";

// ---------- Firebase ----------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
const functions = getFunctions(app, "europe-west1");

const iniciarVideo = httpsCallable(functions, "iniciarVideo");
const comprobarVideo = httpsCallable(functions, "comprobarVideo", { timeout: 310000 });

// ---------- Elementos ----------
const $ = (id) => document.getElementById(id);
const el = {
  login: $("pantalla-login"), app: $("pantalla-app"),
  btnLogin: $("btn-login"), loginError: $("login-error"),
  btnLogout: $("btn-logout"), email: $("usuario-email"),
  form: $("form-video"), prompt: $("prompt"), contador: $("contador-prompt"),
  negativo: $("negative-prompt"), modelo: $("modelo"), formato: $("formato"),
  resolucion: $("resolucion"), duracion: $("duracion"),
  inputImagen: $("input-imagen"), btnImagen: $("btn-imagen"),
  vistaImagen: $("vista-imagen"), imgPrevia: $("img-previa"), btnQuitarImagen: $("btn-quitar-imagen"),
  coste: $("coste"), btnGenerar: $("btn-generar"), formError: $("form-error"),
  galeria: $("galeria"), galeriaVacia: $("galeria-vacia"), aviso: $("aviso"),
};

let imagenActual = null;          // { base64, mimeType }
let cancelarGaleria = null;       // para dejar de escuchar Firestore
const sondeos = new Map();        // id -> timeout de comprobación
const urlsVideo = new Map();      // ruta -> URL de descarga

// ---------- Utilidades ----------
function mostrarAviso(texto, ms = 3500) {
  el.aviso.textContent = texto;
  el.aviso.classList.remove("oculto");
  clearTimeout(mostrarAviso.t);
  mostrarAviso.t = setTimeout(() => el.aviso.classList.add("oculto"), ms);
}

function escaparHtml(texto) {
  const d = document.createElement("div");
  d.textContent = texto || "";
  return d.innerHTML;
}

function formatoDolares(valor) {
  return `${valor.toFixed(2).replace(".", ",")} $`;
}

function mensajeError(e) {
  return (e && e.message) ? e.message : "Ha ocurrido un error.";
}

function tiempoDesde(fecha) {
  if (!fecha) return "";
  const s = Math.max(0, Math.round((Date.now() - fecha.getTime()) / 1000));
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

// ---------- Formulario ----------
function rellenarModelos() {
  el.modelo.innerHTML = Object.entries(MODELOS)
    .map(([clave, m]) => `<option value="${clave}">${m.nombre} · ${m.descripcion}</option>`)
    .join("");
  el.modelo.value = "veo-3.1-fast";
  actualizarResoluciones();
}

function actualizarResoluciones() {
  const m = MODELOS[el.modelo.value];
  const anterior = el.resolucion.value;
  el.resolucion.innerHTML = m.resoluciones
    .map((r) => `<option value="${r}">${r === "4k" ? "4K" : r}</option>`)
    .join("");
  el.resolucion.value = m.resoluciones.includes(anterior) ? anterior : "720p";
  actualizarDuraciones();
}

function actualizarDuraciones() {
  const m = MODELOS[el.modelo.value];
  const altaRes = el.resolucion.value !== "720p";
  const permitidas = altaRes ? [DURACION_ALTA_RESOLUCION] : m.duraciones;
  const anterior = Number(el.duracion.value);
  el.duracion.innerHTML = permitidas.map((d) => `<option value="${d}">${d} segundos</option>`).join("");
  el.duracion.value = permitidas.includes(anterior) ? anterior : permitidas[permitidas.length - 1];
  actualizarCoste();
}

function actualizarCoste() {
  const m = MODELOS[el.modelo.value];
  const coste = m.precioSegundo[el.resolucion.value] * Number(el.duracion.value);
  el.coste.textContent = `≈ ${formatoDolares(coste)}`;
}

el.modelo.addEventListener("change", actualizarResoluciones);
el.resolucion.addEventListener("change", actualizarDuraciones);
el.duracion.addEventListener("change", actualizarCoste);
el.prompt.addEventListener("input", () => { el.contador.textContent = el.prompt.value.length; });

// Imagen: se reduce a 1920 px como máximo y se convierte a JPEG para enviarla ligera
el.btnImagen.addEventListener("click", () => el.inputImagen.click());
el.btnQuitarImagen.addEventListener("click", quitarImagen);
el.inputImagen.addEventListener("change", async () => {
  const archivo = el.inputImagen.files[0];
  if (!archivo) return;
  try {
    imagenActual = await prepararImagen(archivo);
    el.imgPrevia.src = `data:${imagenActual.mimeType};base64,${imagenActual.base64}`;
    el.vistaImagen.classList.remove("oculto");
    el.btnImagen.textContent = "Cambiar imagen";
  } catch {
    mostrarAviso("No se pudo leer la imagen.");
    quitarImagen();
  }
});

function quitarImagen() {
  imagenActual = null;
  el.inputImagen.value = "";
  el.vistaImagen.classList.add("oculto");
  el.btnImagen.textContent = "Elegir imagen";
}

function prepararImagen(archivo) {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      const max = 1920;
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * escala);
      canvas.height = Math.round(img.height * escala);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
      resolver({ base64: dataUrl.split(",")[1], mimeType: "image/jpeg" });
    };
    img.onerror = () => { URL.revokeObjectURL(url); rechazar(new Error("Imagen no válida")); };
    img.src = url;
  });
}

el.form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  el.formError.classList.add("oculto");
  const prompt = el.prompt.value.trim();
  if (prompt.length < 3) {
    el.formError.textContent = "Escribe un prompt.";
    el.formError.classList.remove("oculto");
    return;
  }

  el.btnGenerar.disabled = true;
  el.btnGenerar.textContent = "Enviando…";
  try {
    const { data } = await iniciarVideo({
      prompt,
      negativePrompt: el.negativo.value.trim(),
      modelo: el.modelo.value,
      formato: el.formato.value,
      resolucion: el.resolucion.value,
      duracion: Number(el.duracion.value),
      imagen: imagenActual,
    });
    mostrarAviso("Vídeo en marcha. Suele tardar entre 1 y 5 minutos.");
    vigilar(data.id);
  } catch (e) {
    el.formError.textContent = mensajeError(e);
    el.formError.classList.remove("oculto");
  } finally {
    el.btnGenerar.disabled = false;
    el.btnGenerar.textContent = "Generar vídeo";
  }
});

// ---------- Comprobación periódica de los vídeos en curso ----------
function vigilar(id) {
  if (sondeos.has(id)) return;
  const comprobar = async () => {
    try {
      const { data } = await comprobarVideo({ id });
      if (data.estado === "completado" || data.estado === "error") {
        sondeos.delete(id);
        if (data.estado === "completado") mostrarAviso("¡Vídeo listo!");
        return;
      }
    } catch (e) {
      if (e.code === "functions/not-found" || e.code === "functions/permission-denied") {
        sondeos.delete(id);
        return;
      }
      console.warn("Comprobación fallida, se reintentará:", e);
    }
    if (sondeos.has(id)) sondeos.set(id, setTimeout(comprobar, 10000));
  };
  sondeos.set(id, setTimeout(comprobar, 8000));
}

function dejarDeVigilarTodo() {
  sondeos.forEach((t) => clearTimeout(t));
  sondeos.clear();
}

// ---------- Galería ----------
function escucharGaleria(uid) {
  const q = query(
    collection(db, "trabajos"),
    where("uid", "==", uid),
    orderBy("creado", "desc"),
    limit(50)
  );
  cancelarGaleria = onSnapshot(q, (snap) => {
    const trabajos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    pintarGaleria(trabajos);
    trabajos
      .filter((t) => t.estado === "generando" || t.estado === "guardando")
      .forEach((t) => vigilar(t.id));
  }, (e) => {
    console.error(e);
    mostrarAviso("No se pudo cargar la galería. Revisa la consola.");
  });
}

function etiquetaEstado(t) {
  switch (t.estado) {
    case "completado": return `<span class="etiqueta ok">Listo</span>`;
    case "error": return `<span class="etiqueta mal">Error</span>`;
    case "guardando": return `<span class="etiqueta espera">Guardando…</span>`;
    default: return `<span class="etiqueta espera">Generando…</span>`;
  }
}

function pintarGaleria(trabajos) {
  el.galeriaVacia.classList.toggle("oculto", trabajos.length > 0);
  el.galeria.innerHTML = trabajos.map((t) => {
    const nombreModelo = MODELOS[t.modelo] ? MODELOS[t.modelo].nombre : t.modelo;
    const vertical = t.formato === "9:16" ? " vertical" : "";
    const fecha = t.creado ? t.creado.toDate() : null;

    let medio;
    if (t.estado === "completado") {
      medio = `<video controls playsinline preload="metadata" data-ruta="${t.ruta}"></video>`;
    } else if (t.estado === "error") {
      medio = `<div class="estado-caja">No se pudo generar</div>`;
    } else {
      medio = `<div class="estado-caja"><div class="spinner"></div>Generando · <span data-creado="${fecha ? fecha.getTime() : ""}">${tiempoDesde(fecha)}</span></div>`;
    }

    return `
      <article class="video-tarjeta" data-id="${t.id}">
        <div class="video-medio${vertical}">${medio}</div>
        <div class="video-info">
          <div class="etiquetas">
            ${etiquetaEstado(t)}
            <span class="etiqueta">${nombreModelo}</span>
            <span class="etiqueta">${t.resolucion === "4k" ? "4K" : t.resolucion} · ${t.formato}</span>
            <span class="etiqueta">${t.duracion} s</span>
            ${t.conImagen ? `<span class="etiqueta">Desde imagen</span>` : ""}
            <span class="etiqueta">≈ ${formatoDolares(t.costeEstimado || 0)}</span>
          </div>
          <p class="video-prompt">${escaparHtml(t.prompt)}</p>
          ${t.estado === "error" ? `<p class="video-error">${escaparHtml(t.error)}</p>` : ""}
          <div class="video-acciones">
            <button class="btn btn-texto" data-accion="reutilizar">Reutilizar prompt</button>
            ${t.estado === "completado" ? `<a class="btn btn-texto" data-accion="descargar" target="_blank" rel="noopener">Descargar</a>` : ""}
            ${t.estado === "completado" || t.estado === "error" ? `<button class="btn btn-texto btn-peligro" data-accion="eliminar">Eliminar</button>` : ""}
          </div>
        </div>
      </article>`;
  }).join("");

  // Cargar las URLs de los vídeos terminados
  el.galeria.querySelectorAll("video[data-ruta]").forEach(async (video) => {
    const ruta = video.dataset.ruta;
    try {
      if (!urlsVideo.has(ruta)) urlsVideo.set(ruta, await getDownloadURL(refStorage(storage, ruta)));
      const url = urlsVideo.get(ruta);
      video.src = url;
      const enlace = video.closest(".video-tarjeta").querySelector('[data-accion="descargar"]');
      if (enlace) enlace.href = url;
    } catch (e) {
      console.error("No se pudo cargar el vídeo", ruta, e);
    }
  });

  guardarTrabajos(trabajos);
}

// Guardamos los trabajos pintados para las acciones de los botones
let trabajosPorId = new Map();
function guardarTrabajos(trabajos) {
  trabajosPorId = new Map(trabajos.map((t) => [t.id, t]));
}

el.galeria.addEventListener("click", async (ev) => {
  const boton = ev.target.closest("[data-accion]");
  if (!boton) return;
  const id = boton.closest(".video-tarjeta").dataset.id;
  const t = trabajosPorId.get(id);
  if (!t) return;

  if (boton.dataset.accion === "reutilizar") {
    el.prompt.value = t.prompt;
    el.negativo.value = t.negativePrompt || "";
    el.contador.textContent = t.prompt.length;
    if (MODELOS[t.modelo]) { el.modelo.value = t.modelo; actualizarResoluciones(); }
    el.formato.value = t.formato;
    el.resolucion.value = t.resolucion; actualizarDuraciones();
    el.duracion.value = t.duracion; actualizarCoste();
    window.scrollTo({ top: 0, behavior: "smooth" });
    mostrarAviso("Prompt copiado al formulario.");
  }

  if (boton.dataset.accion === "eliminar") {
    if (!confirm("¿Eliminar este vídeo? No se puede deshacer.")) return;
    try {
      if (t.ruta) await deleteObject(refStorage(storage, t.ruta)).catch(() => {});
      await deleteDoc(doc(db, "trabajos", id));
      mostrarAviso("Vídeo eliminado.");
    } catch (e) {
      mostrarAviso("No se pudo eliminar: " + mensajeError(e));
    }
  }
});

// Refresca solo los contadores de tiempo (sin repintar, para no cortar los vídeos que se están viendo)
setInterval(() => {
  el.galeria.querySelectorAll("span[data-creado]").forEach((s) => {
    if (s.dataset.creado) s.textContent = tiempoDesde(new Date(Number(s.dataset.creado)));
  });
}, 1000);

// ---------- Sesión ----------
el.btnLogin.addEventListener("click", async () => {
  el.loginError.classList.add("oculto");
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (e) {
    el.loginError.textContent = "No se pudo iniciar sesión: " + mensajeError(e);
    el.loginError.classList.remove("oculto");
  }
});

el.btnLogout.addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (usuario) => {
  if (cancelarGaleria) { cancelarGaleria(); cancelarGaleria = null; }
  dejarDeVigilarTodo();

  if (usuario) {
    el.email.textContent = usuario.email;
    el.login.classList.add("oculto");
    el.app.classList.remove("oculto");
    escucharGaleria(usuario.uid);
  } else {
    el.app.classList.add("oculto");
    el.login.classList.remove("oculto");
    el.galeria.innerHTML = "";
  }
});

rellenarModelos();
