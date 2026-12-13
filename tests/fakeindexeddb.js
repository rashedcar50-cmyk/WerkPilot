// One database, one store. Transactions run in creation order and publish on complete only.
module.exports=function fakeIndexedDB(){
  let records=new Map(), created=false, queue=Promise.resolve();
  const fake={abortNext:false, open(){
    const req={};
    queueMicrotask(()=>{
      req.result={
        createObjectStore(){ created=true; },
        close(){},
        transaction(name,mode){
          const requests=[];
          let aborted=false;
          const tx={
            abort(){ aborted=true; },
            objectStore(){
              if(!created) throw Error('missing store');
              function enqueue(op){
                const request={};
                requests.push(map=>{ request.result=op(map); request.onsuccess?.(); });
                return request;
              }
              return {
                get:key=>enqueue(map=>structuredClone(map.get(key))),
                put(value,key){
                  if(mode!=='readwrite') throw Error('readonly');
                  const copy=structuredClone(value);
                  return enqueue(map=>map.set(key,copy));
                }
              };
            }
          };
          queue=queue.then(()=>{
            const next=new Map(records);
            while(requests.length && !aborted) requests.shift()(next);
            if(aborted || (mode==='readwrite' && fake.abortNext)){
              fake.abortNext=false;
              tx.onabort?.();
            }else{
              records=next;
              tx.oncomplete?.();
            }
          });
          return tx;
        }
      };
      if(!created) req.onupgradeneeded?.();
      req.onsuccess?.();
    });
    return req;
  }};
  return fake;
};
