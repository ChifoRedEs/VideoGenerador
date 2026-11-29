// Configuración de los modelos de Veo en la API de Gemini.
// Si Google cambia el nombre de un modelo o sus precios, cámbialo aquí
// y también en public/js/modelos.js (la copia que usa la web).

const BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

const MODELOS = {
  "veo-3.1": {
    id: "veo-3.1-generate-preview",
    nombre: "Veo 3.1",
    resoluciones: ["720p", "1080p", "4k"],
    duraciones: [4, 6, 8],
    precioSegundo: { "720p": 0.4, "1080p": 0.4, "4k": 0.6 },
  },
  "veo-3.1-fast": {
    id: "veo-3.1-fast-generate-preview",
    nombre: "Veo 3.1 Fast",
    resoluciones: ["720p", "1080p", "4k"],
    duraciones: [4, 6, 8],
    precioSegundo: { "720p": 0.1, "1080p": 0.12, "4k": 0.3 },
  },
  "veo-3.1-lite": {
    id: "veo-3.1-lite-generate-preview",
    nombre: "Veo 3.1 Lite",
    resoluciones: ["720p", "1080p"],
    duraciones: [4, 6, 8],
    precioSegundo: { "720p": 0.05, "1080p": 0.08 },
  },
};

// En Veo 3.1 las resoluciones superiores a 720p solo admiten 8 segundos.
const DURACION_ALTA_RESOLUCION = 8;

const FORMATOS = ["16:9", "9:16"];
const TIPOS_IMAGEN = ["image/jpeg", "image/png", "image/webp"];

module.exports = { BASE_URL, MODELOS, DURACION_ALTA_RESOLUCION, FORMATOS, TIPOS_IMAGEN };
