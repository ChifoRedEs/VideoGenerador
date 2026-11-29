# Estudio de Vídeo IA — Fase 1 (prototipo privado)

Web para generar vídeos con **Veo 3.1** (API de Gemini) usando **Firebase**:

- **Hosting**: la web (`public/`).
- **Authentication**: acceso con Google, limitado a tu correo.
- **Cloud Functions**: el backend que guarda la clave de Gemini y habla con Veo.
- **Firestore**: el historial de vídeos (colección `trabajos`).
- **Cloud Storage**: los vídeos `.mp4` (Google solo los guarda unos días).

## Estructura

```
estudio-video-ia/
├── firebase.json            Configuración de Firebase
├── firestore.rules          Seguridad de la base de datos
├── firestore.indexes.json   Índice para la galería
├── storage.rules            Seguridad de los vídeos
├── functions/
│   ├── index.js             iniciarVideo y comprobarVideo
│   ├── config.js            Modelos, resoluciones y precios
│   ├── package.json
│   └── .env                 Correos con acceso (ALLOWED_EMAILS)
└── public/
    ├── index.html
    ├── css/estilos.css
    └── js/
        ├── app.js           Lógica de la web
        ├── modelos.js       Copia de los modelos para la web
        └── firebase-config.js  Datos públicos de tu proyecto Firebase
```

## Puesta en marcha (una sola vez)

### 1. Herramientas en tu ordenador
1. Instala Node.js 22 (nodejs.org).
2. En una terminal: `npm install -g firebase-tools`
3. `firebase login`

### 2. Proyecto de Firebase
1. Entra en console.firebase.google.com, pulsa **Crear proyecto** y ponle un nombre.
2. Cambia al plan **Blaze** (pago por uso): lo necesitan Cloud Functions y Secret Manager. Para un uso personal suele salir a 0 € o casi, salvo los vídeos.
3. **Pon una alerta de presupuesto** en Google Cloud (Facturación > Presupuestos y alertas), por ejemplo de 20 €, para que no haya sustos.
4. **Authentication** > Comenzar > Método de acceso > activa **Google**.
5. **Firestore Database** > Crear base de datos > ubicación `eur3 (Europa)` o `europe-west1` > modo producción.
6. **Storage** > Comenzar > misma región.
7. **Configuración del proyecto** > General > **Añadir app web** (icono `</>`). Copia el objeto `firebaseConfig` y pégalo en `public/js/firebase-config.js`.

### 3. Clave de la API de Gemini
1. Entra en aistudio.google.com > **Get API key** > **Create API key** y elige **el mismo proyecto de Google Cloud** que el de Firebase.
2. Comprueba que el proyecto tiene la facturación activa (Veo solo funciona en el nivel de pago).
3. Desde la carpeta del proyecto, guarda la clave como secreto (no queda en ningún archivo):
   ```
   firebase functions:secrets:set GEMINI_API_KEY
   ```
   Pega la clave cuando te la pida.

### 4. Tu correo
Edita `functions/.env` y pon tu cuenta de Google en `ALLOWED_EMAILS`. Puedes poner varias separadas por comas.

### 5. Conectar y desplegar
Desde la carpeta `estudio-video-ia`:
```
firebase use --add          (elige tu proyecto, alias: default)
cd functions && npm install && cd ..
firebase deploy
```
Al terminar, verás la URL de la web (`https://tu-proyecto.web.app`).

## Uso
1. Entra con tu cuenta de Google.
2. Escribe el prompt y elige modelo, formato, resolución y duración. Puedes añadir una imagen de partida.
3. Pulsa **Generar vídeo**. Tarda entre 1 y 5 minutos; puedes cerrar la web y, al volver, se retoma sola.
4. El vídeo aparece en **Mis vídeos**, donde puedes verlo, descargarlo, reutilizar el prompt o eliminarlo.

## Notas
- **Modelos**: los nombres (`veo-3.1-generate-preview`, `veo-3.1-fast-generate-preview`, `veo-3.1-lite-generate-preview`) y los precios están en `functions/config.js` y `public/js/modelos.js`. Si Google los cambia, edita ambos archivos y vuelve a desplegar. Comprueba los nombres en la documentación de vídeo de la API de Gemini.
- Con 1080p o 4K, Veo 3.1 solo admite 8 segundos. La web ya lo aplica.
- El coste que ves es una estimación; el real aparece en la facturación de Google Cloud.
- Si algo falla: `firebase functions:log` muestra los errores del backend, y la consola del navegador (F12) los de la web. Pásame el mensaje y lo arreglamos.
- Si cambias solo la web: `firebase deploy --only hosting`. Si cambias el backend: `firebase deploy --only functions`.
