const CACHE="football-pisale-v40";
const CORE=["./","./index.html","./styles.css","./admin.css","./design-system.css","./football-redesign.css","./config.js","./app.js","./manifest.webmanifest","./assets/favicon.svg","./assets/app-icon-192.png","./assets/app-icon-512.png","./assets/stadium-banner.svg","./assets/cleeteam-crest.png","./assets/chateam-crest.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(CACHE).then(async cache=>{await Promise.all(CORE.map(async asset=>{const url=new URL(asset,self.location.href);const requestUrl=new URL(url);requestUrl.searchParams.set("_precache",CACHE);const response=await fetch(requestUrl);if(!response.ok)throw new Error(`Failed to cache ${asset}: ${response.status}`);await cache.put(url,response);}));}).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET")return;
  const url=new URL(e.request.url);
  if(url.origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(response=>{
    if(response.ok){
      const copy=response.clone();
      caches.open(CACHE).then(cache=>cache.put(e.request,copy));
    }
    return response;
  }).catch(async()=>{
    const cached=await caches.match(e.request);
    if(cached)return cached;
    throw new Error(`Offline and no cached response for ${e.request.url}`);
  }));
});