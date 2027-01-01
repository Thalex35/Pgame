const CACHE="football-pisale-v47";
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

self.addEventListener("push",event=>{
  let payload={title:"Football Pisale",body:"Une nouvelle mise à jour est disponible.",url:"./"};
  if(event.data){
    try{payload={...payload,...event.data.json()};}
    catch(error){console.error("Invalid push payload",error);}
  }
  const options={
    body:payload.body,
    icon:payload.icon||"./assets/app-icon-512.png",
    data:{url:payload.url||"./"},
    tag:payload.tag||payload.url||"football-pisale",
  };
  event.waitUntil((async()=>{
    try{
      await self.registration.showNotification(payload.title,options);
    }catch(error){
      console.error("Unable to display branded push notification; retrying with the compatible app icon.",error);
      try{
        await self.registration.showNotification(payload.title,{...options,icon:"./assets/app-icon-192.png"});
      }catch(fallbackError){
        console.error("Unable to display the fallback app icon; retrying without optional imagery.",fallbackError);
        const textOnlyOptions={...options};
        delete textOnlyOptions.icon;
        await self.registration.showNotification(payload.title,textOnlyOptions);
      }
    }
  })());
});

self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const targetUrl=new URL(event.notification.data?.url||"./",self.location.origin).href;
  event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(windowClients=>{
    for(const client of windowClients){
      if(new URL(client.url).origin===self.location.origin&&"focus" in client){
        return client.navigate(targetUrl).then(navigatedClient=>{
          return (navigatedClient||client).focus();
        });
      }
    }
    return clients.openWindow(targetUrl);
  }));
});