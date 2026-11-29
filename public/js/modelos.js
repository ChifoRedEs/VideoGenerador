// Copia para la web de functions/config.js. Mantén ambos archivos iguales.
// Precios orientativos en dólares por segundo (API de Gemini). Revísalos en la web oficial.

export const MODELOS = {
  "veo-3.1": {
    nombre: "Veo 3.1",
    descripcion: "Máxima calidad",
    resoluciones: ["720p", "1080p", "4k"],
    duraciones: [4, 6, 8],
    precioSegundo: { "720p": 0.4, "1080p": 0.4, "4k": 0.6 },
  },
  "veo-3.1-fast": {
    nombre: "Veo 3.1 Fast",
    descripcion: "Rápido y económico",
    resoluciones: ["720p", "1080p", "4k"],
    duraciones: [4, 6, 8],
    precioSegundo: { "720p": 0.1, "1080p": 0.12, "4k": 0.3 },
  },
  "veo-3.1-lite": {
    nombre: "Veo 3.1 Lite",
    descripcion: "El más barato, para pruebas",
    resoluciones: ["720p", "1080p"],
    duraciones: [4, 6, 8],
    precioSegundo: { "720p": 0.05, "1080p": 0.08 },
  },
};

export const DURACION_ALTA_RESOLUCION = 8;
