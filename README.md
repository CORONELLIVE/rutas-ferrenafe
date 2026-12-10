# Rutas Ferreñafe

Abre index.html en Chrome o Edge para revisar el mapa y probar los lugares guardados. Para probar el micrófono, el GPS y el modo sin conexión tal como se usarán en el celular, abre la web por HTTPS. Puedes publicar directamente el contenido de esta carpeta como sitio estático en GitHub Pages. En una primera visita con internet, espera a que cargue el mapa para que el navegador instale la copia local.

- Normal muestra OpenStreetMap y consulta Valhalla para rutas de auto. Si el cálculo remoto falla, intenta la red local. Las búsquedas consultan primero los datos abiertos incluidos y luego Nominatim para coincidencias ausentes.
- Local dibuja la red de calles incluida y calcula recorridos en el navegador. Cubre el área urbana en el rectángulo de latitud -6.665 a -6.619 y longitud -79.820 a -79.763. La lista de lugares guardados se mantiene en ese navegador.
- Hablar usa el dictado del navegador en español de Perú cuando está disponible. Los buscadores de voz y texto comparten la búsqueda geográfica. Una referencia ambigua requiere tocar el resultado. También se pueden guardar puntos marcados manualmente.
- Para guardar una dirección se puede calcular una ruta y guardar el destino con un nombre. También se puede marcar un punto en el mapa. El GPS mueve el marcador mientras la página permanece abierta.
- Una calle por sí sola no especifica un portal. Para mayor precisión, confirma un cruce, lugar o punto. El mapa local no incluye tráfico ni cierres en tiempo real. Las rutas son de auto y dependen de la cobertura de OpenStreetMap.
- Groq es opcional. Whisper Large v3 Turbo transcribe audio en español y ofrece una cuota gratuita. Para usar su clave en una web pública se requiere un servicio que guarde el secreto. Esta versión estática usa el dictado del navegador, sin claves.

Datos de OpenStreetMap, licencias ODbL. https://www.openstreetmap.org/copyright
Leaflet 1.9.4, licencia en leaflet-LICENSE.txt.

## Google Maps dentro de la web

Habilita Maps Embed API en Google Cloud con facturación activa. El uso de Embed es gratuito. Configura una clave web restringida a esa API y a la dirección de tu GitHub Pages. Pega la clave en google-config.js. Después de elegir un destino, toca Ver ruta en Google Maps y concede el permiso de ubicación. El mapa mostrará la ruta a partir de ese punto. Para seguir la posición y recalcular automáticamente, usa la vista de rutas original o abre Google Maps con su enlace.

https://developers.google.com/maps/documentation/embed/quickstart

En la versión pública, puedes abrir la ruta en Google Maps directamente. Para verla integrada, configura en la aplicación una clave web restringida a Maps Embed API y al sitio publicado. Finalizar viaje limpia la ruta y detiene el seguimiento de ubicación.
