var CACHE='shift-inv-v2';
var ASSETS=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./icon-512-maskable.png','./apple-touch-icon.png'];
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){return c.addAll(ASSETS);}).then(function(){return self.skipWaiting();}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){return k!==CACHE;}).map(function(k){return caches.delete(k);}));
  }).then(function(){return self.clients.claim();}));
});
self.addEventListener('fetch',function(e){
  var req=e.request;
  if(req.method!=='GET') return;
  if(req.mode==='navigate'){
    e.respondWith(caches.match('./index.html').then(function(hit){
      var net=fetch(req.url,{cache:'no-cache'}).then(function(res){
        if(res&&res.ok){ var cp=res.clone(); caches.open(CACHE).then(function(c){c.put('./index.html',cp);}); }
        return res;
      }).catch(function(){ return hit; });
      return hit||net;
    }));
    return;
  }
  e.respondWith(caches.match(req).then(function(hit){
    if(hit) return hit;
    return fetch(req).then(function(res){
      if(res&&res.ok&&req.url.indexOf(self.location.origin)===0){
        var cp=res.clone(); caches.open(CACHE).then(function(c){c.put(req,cp);});
      }
      return res;
    });
  }));
});
