// A tiny in-memory stand-in for the Supabase client, used only by the tests.
// Tables have a primary key; insert answers 23505 on a duplicate; options simulate a lost answer or an offline network.
module.exports=function makeServer(pks){
  const tables={}, server={tables, offline:false, loseNextAnswer:0, log:[]};
  function table(n){ return tables[n]||(tables[n]=[]); }
  function key(n,row){ return pks[n].map(k=>row[k]).join('|'); }
  server.client=function(){
    return { from(n){
      const q={filters:[], gt:null, ord:null};
      const api={
        insert(row){
          return new Promise((res,rej)=>{
            if(server.offline) return rej(new Error('network'));
            const dup=table(n).some(r=>key(n,r)===key(n,row));
            server.log.push(['insert',n,key(n,row),dup?'dup':'ok']);
            if(dup) return res({error:{code:'23505',message:'duplicate'}});
            table(n).push(JSON.parse(JSON.stringify(row)));
            if(server.loseNextAnswer>0){ server.loseNextAnswer--; return rej(new Error('answer lost')); }
            res({error:null});
          });
        },
        select(){ return api; },
        eq(k,v){ q.filters.push(r=>String(r[k])===String(v)); return api; },
        gt(k,v){ q.filters.push(r=>Number(r[k])>Number(v)); return api; },
        order(k){ q.ord=k; return api; },
        then(ok,bad){
          return new Promise((res,rej)=>{
            if(server.offline) return rej(new Error('network'));
            let rows=table(n).filter(r=>q.filters.every(f=>f(r)));
            if(q.ord) rows=rows.sort((a,b)=>a[q.ord]-b[q.ord]);
            res({data:JSON.parse(JSON.stringify(rows)), error:null});
          }).then(ok,bad);
        }
      };
      return api;
    }};
  };
  return server;
};
