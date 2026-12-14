// A tiny in-memory stand-in for the Supabase client, used only by the tests.
// Tables have a primary key; insert answers 23505 on a duplicate; options simulate a lost answer or an offline network.
module.exports=function makeServer(pks){
  const tables={}, server={tables, offline:false, loseNextAnswer:0, log:[], reads:[]};
  function table(n){ return tables[n]||(tables[n]=[]); }
  function key(n,row){ return pks[n].map(k=>row[k]).join('|'); }
  server.client=function(){
    let signedIn;
    return { auth:{
      async signInWithPassword({email}){
        signedIn=email;
        return {data:{user:{email}},error:null};
      },
      async signOut(){ signedIn=null; }
    }, from(n){
      const q={table:n,filters:[], gt:null, ord:null};
      const api={
        update(row){
          if(n==='invoices'){
            let draftOnly=false;
            return {
              eq(k,v){ q.filters.push(r=>String(r[k])===String(v)); return this; },
              or(expr){ draftOnly=expr.includes('metadata->>lifecycle.eq.draft'); return this; },
              select(){return this;},
              async single(){
                if(server.offline) throw Error('network');
                const target=table(n).find(r=>q.filters.every(f=>f(r)));
                if(!target || (draftOnly && target.invoice_number && target.metadata?.lifecycle!=='draft')) return {error:{message:'not a draft'}};
                Object.assign(target,structuredClone(row)); server.log.push(['update',n,target.id]);
                return {data:{id:target.id},error:null};
              }
            };
          }
          // .update(row).eq('id',x).eq('company_id',y): every filter must match; the write runs when awaited.
          const filters=[]; let first;
          const run=async()=>{
            if(server.offline) throw new Error('network');
            const target=table(n).find(r=>filters.every(([k,v])=>r[k]===v));
            if(target) Object.assign(target,JSON.parse(JSON.stringify(row)));
            server.log.push(['update',n,first]);
            return {error:null};
          };
          const chain={eq(k,v){ if(!filters.length) first=v; filters.push([k,v]); return chain; }, then:(res,rej)=>run().then(res,rej)};
          return chain;
        },
        insert(row){
          if(row.id==null && pks[n]?.[0]==='id'){
            return {select:()=>({single:async()=>{
              if(server.offline) throw new Error('network');
              const id=Math.max(0,...table(n).map(r=>r.id))+1;
              table(n).push({...JSON.parse(JSON.stringify(row)),id});
              server.log.push(['insert',n,id]);
              return {data:{id},error:null};
            }})};
          }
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
        async upsert(row){
          if(server.offline) throw new Error('network');
          const list=table(n), i=list.findIndex(r=>key(n,r)===key(n,row));
          list[i<0?list.length:i]=JSON.parse(JSON.stringify(row));
          return {error:null};
        },
        select(fields,opts){ q.exact=opts?.count==='exact'; return api; },
        maybeSingle(){ q.single=true; return api; },
        in(k,values){ q.ids=values; q.filters.push(r=>values.includes(r[k])); return api; },
        eq(k,v){ if(k==="company_id") q.company=v; q.filters.push(r=>String(r[k])===String(v)); return api; },
        gte(k,v){ q.gte=[k,v]; q.filters.push(r=>Date.parse(r[k])>=Date.parse(v)); return api; },
        gt(k,v){ q.gt=[k,v]; q.filters.push(r=>k==='updated_at'?r[k]>v:Number(r[k])>Number(v)); return api; },
        order(k){ q.ord=k; return api; },
        range(from,to){ q.range=[from,to+1]; return api; },
        then(ok,bad){
          return new Promise((res,rej)=>{
            if(server.offline) return rej(new Error('network'));
            let rows=table(n).filter(r=>q.filters.every(f=>f(r)));
            if(n==='company_memberships') rows=rows.filter(r=>r.user_id===signedIn);
            if(q.ord) rows=rows.sort((a,b)=>a[q.ord]-b[q.ord]);
            const count=q.exact?rows.length:null;
            if(q.range) rows=rows.slice(...q.range);
            server.reads.push({table:n,company:q.company,gt:q.gt,gte:q.gte,ids:q.ids,returned:rows.length});
            if(server.failRead===n) return res({data:null,error:{message:'simulated read failure'}});
            if(q.single) rows=rows[0]||null;
            res({data:JSON.parse(JSON.stringify(rows)), count, error:null});
          }).then(ok,bad);
        }
      };
      return api;
    }};
  };
  return server;
};

// Server-side functions, written the same way the SQL functions behave (one transaction each; the tests run them one at a time).
module.exports.withNumbering=function(server){
  server.counters={}; server.requests={}; server.invoices=[]; server.nextId=1; server.unavailable=false; server.members=true;
  const base=server.client;
  server.client=function(){
    const c=base();
    c.rpc=function(name,a){
      return new Promise((res,rej)=>{
        if(server.offline) return rej(new Error('network'));
        if(server.unavailable) return res({error:{code:'PGRST202',message:'Could not find the function public.'+name}});
        if(!server.members) return res({error:{code:'42501',message:'not a member of this workshop'}});
        if(name==='mark_issued_invoice'){
          const allowed='payments paid paidAmount openAmount paymentStatus payment lifecycleStatus stornoAt stornoBy stornoById stornoRequest replacedBy replacedById'.split(' ');
          if(!a.p_marks || Object.keys(a.p_marks).some(k=>!allowed.includes(k))) return res({error:{code:'22023',message:'Unsupported invoice mark'}});
          const row=(server.tables.invoices||[]).concat(server.invoices).find(x=>x.id===a.p_id && x.company_id===a.p_company);
          if(!row) return res({error:{message:'NOT_FOUND'}});
          if(!row.invoice_number || row.metadata?.lifecycle==='draft') return res({data:{draft:true}});
          row.metadata={...row.metadata,...structuredClone(a.p_marks)};
          row.status=a.p_status; row.paid_amount=a.p_paid_amount; row.updated_at=new Date().toISOString();
          server.log.push(['rpc',name,a.p_id]);
          return res({data:{updated_at:row.updated_at}});
        }
        function nextNumber(company,series,year,request,min){
          const rk=request; if(server.requests[rk]) return server.requests[rk].value;
          const ck=[company,series,year].join('|'); const cur=server.counters[ck]||0;
          const v=Math.max(cur+1, Number(min)||1); server.counters[ck]=v; server.requests[rk]={value:v}; return v;
        }
        if(name==='next_document_number') return res({data:nextNumber(a.p_company,a.p_series,a.p_year,a.p_request,a.p_min),error:null});
        if(name==='cancel_invoice'){
          const orig=server.invoices.find(x=>x.id===a.p_original&&x.company_id===a.p_company);
          if(!orig) return res({error:{message:'NOT_FOUND'}});
          const md=orig.metadata||{};
          if(md.stornoById){
            if(md.stornoRequest===a.p_request){ const st=server.invoices.find(x=>x.id===md.stornoById); return res({data:{status:'same',number:st.invoice_number,id:st.id,at:md.stornoAt},error:null}); }
            return res({data:{status:'already',number:md.stornoBy},error:null});
          }
          const n=nextNumber(a.p_company,'ST',a.p_year,a.p_request,1), number='ST-'+a.p_prefix+'-'+a.p_year+'-'+String(n).padStart(4,'0'), at=new Date().toISOString();
          const st=Object.assign({},a.p_doc,{id:'cloud-'+(server.nextId++),company_id:a.p_company,invoice_number:number}); server.invoices.push(st);
          orig.metadata=Object.assign({},md,{lifecycleStatus:'storno',stornoAt:at,stornoBy:number,stornoById:st.id,stornoRequest:a.p_request});
          server.stornoFailAfter && server.stornoFailAfter--;
          if(server.loseNextAnswer>0){ server.loseNextAnswer--; return rej(new Error('answer lost')); }
          return res({data:{status:'created',number,id:st.id,at},error:null});
        }
        res({error:{code:'PGRST202',message:'Could not find the function'}});
      });
    };
    return c;
  };
  return server;
};
