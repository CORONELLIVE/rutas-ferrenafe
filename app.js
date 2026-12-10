const $ = id => document.getElementById(id);
const {ways, places} = globalThis.datosMapa;
const center = [-6.6392, -79.7898];
const map = L.map('map').setView(center, 15);
map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>');
const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19}).addTo(map);
const streets = L.layerGroup().addTo(map);
const roads = new Map();
const graph = new Map();
const intersections = new Map();
const key = point => point.join(',');
const meters = (a, b) => L.latLng(a).distanceTo(b);
const dot = (point, color) => L.circleMarker(point, {radius: 7, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1}).addTo(map);
const status = message => { $('status').textContent = message; };
const norm = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const alias = text => norm(text).replace(/\bnicolas carmona\b/g, 'nicanor carmona').replace(/\b(exalud|es salud)\b/g, 'essalud').replace(/\baugusto (?:b(?:ernardino)? )?leguia\b/g, 'augusto leguia');
let local = false;
let position, gpsDot, destination, destinationDot, line, path, watcher, pending, lastRoute, pickPoint;
let searchVersion = 0;
let embedPending = false;
let routeVersion = 0;
let lastLookup = 0;
const lookupCache = new Map();

for (const [name, kind, drive, direction, points] of ways) {
  if (name) {
    if (!roads.has(name)) roads.set(name, []);
    roads.get(name).push(...points);
  }
  if (!drive) continue;
  for (const point of points) {
    if (!graph.has(key(point))) graph.set(key(point), {point, edges: []});
    if (name) {
      if (!intersections.has(key(point))) intersections.set(key(point), new Set());
      intersections.get(key(point)).add(name);
    }
  }
  for (let i = 1; i < points.length; i++) {
    const a = graph.get(key(points[i - 1]));
    const b = graph.get(key(points[i]));
    const weight = meters(a.point, b.point) * (kind === 'service' ? 1.2 : 1);
    if (direction !== '-1') a.edges.push([b, weight]);
    if (direction !== 'yes' && direction !== '1' && direction !== 'true') b.edges.push([a, weight]);
  }
}

function setMode(useLocal) {
  local = useLocal;
  $('local').setAttribute('aria-pressed', local);
  $('normal').setAttribute('aria-pressed', !local);
  if (local) map.removeLayer(tiles);
  else tiles.addTo(map);
  streets.clearLayers();
  if (local) {
    for (const [name, kind, drive, , points] of ways) {
      const mainRoad = /primary|secondary|tertiary/.test(kind);
      const street = L.polyline(points, {color: mainRoad ? '#aa671d' : drive ? '#536e61' : '#929f80', weight: mainRoad ? 3 : 1.5, opacity: 0.8}).addTo(streets);
      if (name) { const label = document.createElement('span'); label.textContent = name; street.bindTooltip(label); }
    }
    for (const [name, point] of places) {
      const label = document.createElement('span');
      label.textContent = name;
      L.circleMarker(point, {radius:3,color:'#4a6354',fillOpacity:0.8}).bindTooltip(label).addTo(streets);
    }
    line?.bringToFront();
  }
  if (destination && position) routeTo(destination, false);
}

function localPath(origin, end) {
  const nearest = point => {
    let node, distance = 175;
    for (const candidate of graph.values()) {
      const gap = meters(point, candidate.point);
      if (gap < distance) { node = candidate; distance = gap; }
    }
    return node;
  };
  const start = nearest(origin), target = nearest(end);
  if (!start || !target) return null;
  const queue = [[start, 0]];
  const costs = new Map([[start, 0]]);
  const previous = new Map();
  while (queue.length) {
    queue.sort((a, b) => b[1] - a[1]);
    const [node, cost] = queue.pop();
    if (cost !== costs.get(node)) continue;
    if (node === target) {
      const result = [target.point];
      for (let current = target; previous.has(current);) {
        current = previous.get(current);
        result.push(current.point);
      }
      return result.reverse();
    }
    for (const [next, weight] of node.edges) {
      const total = cost + weight;
      if (total >= (costs.get(next) ?? Infinity)) continue;
      costs.set(next, total);
      previous.set(next, node);
      queue.push([next, total]);
    }
  }
  return null;
}

function decodeLine(encoded) {
  const points = [];
  let index = 0, lat = 0, lon = 0;
  function component() {
    let value = 0, shift = 0, byte;
    do {
      if (index >= encoded.length) throw new Error('Ruta incompleta');
      byte = encoded.charCodeAt(index++) - 63;
      value |= (byte & 31) << shift;
      shift += 5;
    } while (byte >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  }
  while (index < encoded.length) {
    lat += component();
    lon += component();
    points.push([lat / 1e6, lon / 1e6]);
  }
  return points;
}
async function onlinePath(origin, end) {
  const locations = [origin, end].map(([lat, lon]) => ({lat, lon}));
  const url = new URL('https://valhalla1.openstreetmap.de/route');
  url.searchParams.set('json', JSON.stringify({locations, costing:'auto'}));
  const response = await fetch(url, {signal:AbortSignal.timeout(6500)});
  if (!response.ok) throw new Error('Servicio de rutas no disponible');
  const data = await response.json();
  return decodeLine(data.trip.legs[0].shape);
}

async function routeTo(place, zoom = true) {
  const request = ++routeVersion;
  destination = place;
  closeEmbed();
  $('embedRoute').hidden = false;
  $('finishTrip').hidden = false;
  $('confirmed').textContent = place.name;
  $('confirmed').hidden = false;
  const link = new URL('https://www.google.com/maps/dir/');
  link.search = new URLSearchParams({api:'1',destination:place.point.join(','),travelmode:'driving'});
  $('google').href = link;
  $('google').textContent = 'Abrir ruta en Google Maps ↗';
  $('google').hidden = false;
  selectPoint(place);
  if (!position) {
    status('Permite el acceso a tu ubicación para calcular la ruta.');
    locate();
    return;
  }
  lastRoute = Date.now();
  status('Calculando ruta…');
  let result, source = 'mapa local';
  if (!local) {
    try { result = await onlinePath(position, place.point); source = 'Valhalla'; }
    catch { /* El grafo local también funciona cuando falla el servicio. */ }
  }
  result ??= localPath(position, place.point);
  if (request !== routeVersion) return;
  line?.remove();
  path = result;
  if (!path?.length) {
    status('No hay una ruta disponible hasta ese punto. Prueba otro acceso o la vista normal.');
    return;
  }
  line = L.polyline(path, {color:'#1469c5',weight:6,opacity:0.96}).addTo(map);
  const length = path.slice(1).reduce((sum, point, i) => sum + meters(path[i], point), 0);
  status(place.name + ' · ' + (length / 1000).toFixed(1) + ' km · ' + source);
  if (zoom) map.fitBounds(L.latLngBounds([...path, position, place.point]), {padding:[25,25],maxZoom:17});
}

function locate() {
  if (!navigator.geolocation) { status('Tu navegador no permite obtener la ubicación.'); return; }
  if (watcher !== undefined) {
    if (position) map.setView(position, 16);
    return;
  }
  watcher = navigator.geolocation.watchPosition(({coords}) => {
    const first = !position;
    position = [coords.latitude, coords.longitude];
    if (gpsDot) gpsDot.setLatLng(position);
    else gpsDot = dot(position, '#1469c5');
    if (first && destination && embedPending) { embedPending = false; showEmbed(); }
    else if (first && destination) routeTo(destination);
    else if (first) { map.setView(position, 16); status('Ubicación lista. Elige tu destino.'); }
    else if ($('embeddedMap').hidden && destination && path?.length && coords.accuracy < 65 && Date.now() - lastRoute > 18000) {
      const point = map.latLngToLayerPoint(position);
      const pixelsPerMeter = 100 / map.latLngToLayerPoint([position[0] + 0.0009, position[1]]).distanceTo(point);
      const closest = line.closestLayerPoint(point);
      if (closest && closest.distance * pixelsPerMeter > Math.max(65, coords.accuracy * 1.5)) routeTo(destination, false);
    }
  }, error => {
    navigator.geolocation.clearWatch(watcher);
    watcher = undefined;
    embedPending = false;
    status(error.code === 1 ? 'Activa el permiso de ubicación para trazar la ruta.' : 'No se pudo obtener el GPS. Toca Mi ubicación para volver a intentar.');
  }, {enableHighAccuracy:true, maximumAge:2500, timeout:15000});
}

function selectPoint(place) {
  pending = place;
  $('save').hidden = false;
  $('name').value = place.name;
  destinationDot?.remove();
  destinationDot = dot(place.point, '#b34432');
  const label = document.createElement('span');
  label.textContent = place.name;
  destinationDot.bindTooltip(label);
}

function phrase(text) {
  const cleaned = alias(text).replace(/\b(este|eh|oye)\b/g, ' ').replace(/\s+/g,' ').trim()
    .replace(/^(llevame|quiero ir|vamos|ir)\s+(a la |al |a |por la |por el |por )?/, '')
    .replace(/^(la|el|por la|por el|por)\s+/, '');
  const [main, ...references] = cleaned.split(/\s+(?:cerca de|que queda por|a la altura de|por)\s+/);
  const cross = main.split(/\s+(?:esquina con|cruce con|con|y)\s+/, 2);
  const [reference] = references;
  return {main:main.split(' ').filter((word,index,words) => words.indexOf(word) === index).join(' '), reference, references, cross};
}

const tokens = text => alias(text).split(' ').filter(word => !['calle','avenida','av','jr','jiron','pasaje','psje','de','del','la','el','las','los','y','a'].includes(word));
function score(query, name, aliases = '') {
  const words = tokens(query);
  const names = tokens(name + ' ' + aliases);
  if (!words.length || !words.every(word => names.includes(word))) return 0;
  return words.join(' ') === tokens(name).join(' ') ? 5 : 3;
}
function streetCrossings(first, second) {
  return [...intersections].flatMap(([coordinate, names]) => {
    for (const a of names) {
      if (!score(first, a)) continue;
      const b = [...names].find(name => name !== a && score(second, name));
      if (b) return [{name:a + ' con ' + b, point:coordinate.split(',').map(Number), rank:5}];
    }
    return [];
  });
}

function referencedStreet(parts) {
  const matchingRoads = [...roads].filter(([name]) => score(parts.main,name));
  if (!parts.reference || !matchingRoads.length) return [];
  const references = parts.references.map(value => value.replace(/^(la|el) /,''));
  // Referencia aportada por el usuario. Identifica el cruce, no la ubicación de la farmacia.
  const localLandmark = references.some(value => /\bboticas? nicanor\b/.test(value));
  if (localLandmark) references.unshift('Augusto Leguía');
  const direct = references.flatMap(ref => streetCrossings(parts.main,ref));
  const anchors = references.flatMap((ref, i) => references.slice(i+1).flatMap(other => streetCrossings(ref,other)));
  if (direct.length) {
    const distance = place => Math.min(...anchors.map(anchor => meters(place.point,anchor.point)));
    return [...new Map(direct.sort((a,b) => distance(a)-distance(b)).map(place => [key(place.point),place])).values()];
  }
  for (const ref of references) {
    for (const [, point] of places.filter(([name]) => score(ref,name))) anchors.push({point});
    for (const [name, points] of roads) if (score(ref,name)) anchors.push(...points.map(point => ({point})));
  }
  return matchingRoads.flatMap(([name, points]) => {
    let nearest, distance = 350;
    for (const point of points) for (const anchor of anchors) {
      const gap = meters(point,anchor.point);
      if (gap < distance) { distance = gap; nearest = point; }
    }
    return nearest ? [{name:name + ' cerca de ' + references[0],point:nearest,rank:4,distance}] : [];
  }).sort((a,b) => a.distance-b.distance);
}

function findLocal(parts) {
  if (parts.cross.length === 2) return streetCrossings(...parts.cross);
  const referenced = referencedStreet(parts);
  if (referenced.length) return referenced;
  const matches = places.map(([name, point, aliases]) => ({name, point, rank:score(parts.main, name, aliases.replace(/Seguro Social de Salud/i,'EsSalud'))}));
  for (const [name, points] of roads) {
    const rank = score(parts.main, name);
    if (rank) matches.push({name, point:points[Math.floor(points.length / 2)], rank});
  }
  let result = matches.filter(place => place.rank);
  if (parts.reference) {
    const references = findLocal({main:parts.reference, cross:[parts.reference]});
    if (references.length === 1) {
      result = result.map(place => ({...place, distance:meters(place.point,references[0].point)}))
        .filter(place => place.distance < 650).sort((a,b) => a.distance-b.distance);
    }
  }
  return result.sort((a,b) => b.rank-a.rank);
}

async function lookup(text) {
  if (lookupCache.has(text)) return lookupCache.get(text);
  if (Date.now() - lastLookup < 1100) return [];
  lastLookup = Date.now();
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({q:text,format:'jsonv2',countrycodes:'pe',viewbox:'-79.82,-6.619,-79.763,-6.665',bounded:'1',limit:'5','accept-language':'es'});
  const response = await fetch(url, {signal:AbortSignal.timeout(6500)});
  if (!response.ok) return [];
  const results = (await response.json()).map(item => ({name:item.display_name,point:[Number(item.lat),Number(item.lon)]}));
  lookupCache.set(text, results);
  return results;
}

async function search(text) {
  const version = ++searchVersion;
  const parts = phrase(text);
  const matches = findLocal(parts);
  $('choices').replaceChildren();
  $('google').hidden = true;
  if (!parts.main) { status('Di o escribe el nombre de un lugar.'); return; }
  status('Buscando en Ferreñafe y Pueblo Nuevo…');
  let results = matches;
  if (!local && !results.length) {
    try { results = await lookup(parts.main); }
    catch { /* La consulta puede fallar con datos intermitentes. */ }
  }
  if (version !== searchVersion) return;
  const exact = results.filter(place => place.rank === 5);
  if (parts.reference && exact.length === 1) { routeTo(exact[0]); return; }
  if (!parts.reference && (exact.length === 1 || (results.length === 1 && parts.cross.length === 2))) {
    routeTo(exact[0] ?? results[0]);
    return;
  }
  if (!parts.reference && results.length === 1 && results[0].rank === undefined) {
    routeTo(results[0]);
    return;
  }
  if (results.length) {
    status(parts.reference ? 'Confirma el punto de la calle cerca de la referencia que dijiste.' : 'Elige el destino de la lista.');
    for (const place of results.slice(0,7)) {
      const button = document.createElement('button');
      button.textContent = place.name;
      button.onclick = () => { $('choices').replaceChildren(); routeTo(place); };
      $('choices').append(button);
    }
    return;
  }
  status(local ? 'El mapa local no encontró esa dirección. Prueba el mapa normal o marca el punto.' : 'No encontramos el destino. Prueba con una dirección más precisa o marca el punto.');
  if (!local) {
    const url = new URL('https://www.google.com/maps/search/');
    url.search = new URLSearchParams({api:'1', query:parts.main + ' Ferreñafe Lambayeque'});
    $('google').textContent = 'Buscar en Google Maps ↗';
    $('google').href = url;
    $('google').hidden = false;
  }
}

const storageKey = 'rutas-ferrenafe-lugares-v1';
function savedPlaces() {
  try { return JSON.parse(localStorage.getItem(storageKey) || '[]'); }
  catch { return []; }
}
function writeSaved(places) {
  try { localStorage.setItem(storageKey, JSON.stringify(places)); renderSaved(); return true; }
  catch { status('El navegador no permitió guardar el lugar.'); return false; }
}
function renderSaved() {
  const places = savedPlaces();
  $('saved').replaceChildren();
  if (!places.length) $('saved').textContent = 'Todavía no tienes lugares guardados.';
  places.forEach((place, index) => {
    const row = document.createElement('div');
    row.className = 'row';
    const open = document.createElement('button');
    open.textContent = place.name;
    open.onclick = () => routeTo(place);
    const remove = document.createElement('button');
    remove.className = 'remove';
    remove.setAttribute('aria-label','Quitar ' + place.name);
    remove.textContent = '×';
    remove.onclick = () => writeSaved(places.filter((_, i) => index !== i));
    row.append(open, remove);
    $('saved').append(row);
  });
}

$('save').onsubmit = event => {
  event.preventDefault();
  const name = $('name').value.trim();
  if (!pending || !name) return;
  const places = savedPlaces().filter(place => norm(place.name) !== norm(name));
  if (writeSaved([...places, {name,point:pending.point}])) status('Lugar guardado en este navegador.');
};
$('search').onsubmit = event => { event.preventDefault(); search($('query').value); };
function closeEmbed() {
  const frame = $('embeddedMap');
  frame.hidden = true;
  frame.removeAttribute('src');
  $('closeEmbed').hidden = true;
  $('embedStatus').hidden = true;
}
function showEmbed() {
  if (!destination) return;
  const apiKey = (globalThis.googleEmbedKey || sessionStorage.getItem('google-embed-key'))?.trim();
  if (!apiKey) {
    $('embedStatus').textContent = 'Configura tu clave para ver Google Maps aquí. Se guarda durante esta sesión.';
    $('embedStatus').hidden = false;
    const configure = document.createElement('button');
    configure.textContent = 'Configurar Google Maps';
    configure.onclick = () => {
      const value = window.prompt('Ingresa tu clave web restringida a Maps Embed API y a este sitio.');
      if (!value?.trim()) return;
      sessionStorage.setItem('google-embed-key',value.trim());
      $('embedStatus').hidden = true;
      showEmbed();
    };
    $('embedStatus').append(' ',configure);
    const link = new URL('https://www.google.com/maps/dir/');
    link.search = new URLSearchParams({api:'1',destination:destination.point.join(','),travelmode:'driving'});
    $('google').href = link;
    $('google').textContent = 'Abrir ruta en Google Maps ↗';
    $('google').hidden = false;
    return;
  }
  if (!position) {
    embedPending = true;
    status('Permite el acceso a tu ubicación para mostrar la ruta.');
    locate();
    return;
  }
  const url = new URL('https://www.google.com/maps/embed/v1/directions');
  url.search = new URLSearchParams({key:apiKey,origin:position.join(','),destination:destination.point.join(','),mode:'driving',language:'es'});
  $('embeddedMap').src = url;
  $('embeddedMap').hidden = false;
  $('closeEmbed').hidden = false;
}
$('finishTrip').onclick = () => {
  ++searchVersion;
  ++routeVersion;
  if (watcher !== undefined) navigator.geolocation.clearWatch(watcher);
  watcher = position = destination = pending = path = undefined;
  embedPending = pickPoint = false;
  for (const layer of [line, gpsDot, destinationDot]) layer?.remove();
  line = gpsDot = destinationDot = undefined;
  closeEmbed();
  for (const id of ['confirmed','embedRoute','finishTrip','google','save']) $(id).hidden = true;
  $('choices').replaceChildren();
  $('query').value = '';
  map.setView(center,15);
  status('Viaje finalizado. Busca o dicta otro destino.');
  $('query').focus();
};
$('embedRoute').onclick = showEmbed;
$('closeEmbed').onclick = closeEmbed;
$('local').onclick = () => { closeEmbed(); setMode(true); };
$('normal').onclick = () => { closeEmbed(); setMode(false); };
$('gps').onclick = locate;
$('pin').onclick = () => { pickPoint = true; status('Toca el punto exacto que quieres guardar.'); };
map.on('click', ({latlng}) => {
  if (!pickPoint) return;
  pickPoint = false;
  selectPoint({name:'',point:[latlng.lat,latlng.lng]});
  $('name').focus();
  status('Ponle un nombre a este punto.');
});
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
$('mic').onclick = () => {
  if (!SpeechRecognition) { status('El dictado no está disponible en este navegador. Escribe el destino.'); return; }
  const recognition = new SpeechRecognition();
  recognition.lang = 'es-PE';
  $('mic').disabled = true;
  recognition.onstart = () => status('Escuchando…');
  recognition.onresult = event => {
    $('query').value = event.results[0][0].transcript;
    search($('query').value);
  };
  recognition.onerror = () => status('No se pudo transcribir. Prueba de nuevo o escribe el destino.');
  recognition.onend = () => { $('mic').disabled = false; };
  try { recognition.start(); }
  catch { $('mic').disabled = false; status('No se pudo iniciar el micrófono.'); }
};
tiles.on('tileerror', () => { if (!local && !navigator.onLine) setMode(true); });
renderSaved();
if (!navigator.onLine) setMode(true);
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('./sw.js').catch(() => {});




