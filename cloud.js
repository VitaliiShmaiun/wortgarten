/* Wortgarten: append-only events, private per account; retry-safe offline sync. */
(() => {
  'use strict';
  const url='https://sxvhlinnwpfqvjeigbog.supabase.co';
  const publishableKey='sb_publishable_o84jhJWxhqJNcwcbQFYOMw_Obc_hUUs';
  const baseVerbs=verbs.slice(0,17);
  let client,user=null,events=[],busy=null,generation=0,timer,ready=false;
  const status=t=>$('syncStatus').textContent=t;
  const prefix=uid=>'wg-events:'+uid+':';
  const cacheKey=uid=>'wg-cache:'+uid;
  const read=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(k))??fallback}catch{return fallback}};
  const union=(...sets)=>[...new Map(sets.flat().filter(e=>e&&typeof e.id==='string'&&['seed','answer','words'].includes(e.kind)&&Number.isFinite(e.occurred_ms)&&e.payload).map(e=>[e.id,e])).values()].sort((a,b)=>a.occurred_ms-b.occurred_ms||a.id.localeCompare(b.id));
  function pending(uid){const list=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith(prefix(uid))){const e=read(k,null);if(e)list.push(e)}}return list}
  function mergeState(list){let baseline=0,points=0;const words=new Map(),marks=new Map();
    // Seeds represent pre-sync progress; later answers always supersede seed mistakes.
    for(const e of list.filter(e=>e.kind==='seed')){baseline=Math.max(baseline,Number(e.payload.points)||0);for(const m of e.payload.mistakes||[])if(Array.isArray(m))marks.set(JSON.stringify(m),true)}
    for(const e of list){const p=e.payload;for(const raw of p.words||[]){try{const v=validateWords([raw])[0];if(!words.has(wordKey(v.inf)))words.set(wordKey(v.inf),v)}catch{}}
      if(e.kind==='answer'){if([0,5,10].includes(p.points))points+=p.points;if(typeof p.word==='string'&&Number.isInteger(p.person)&&p.person>=0&&p.person<6&&typeof p.wrong==='boolean')marks.set(JSON.stringify([p.word,p.person]),p.wrong)}
    }return {points:baseline+points,words:[...words.values()],marks};
  }
  function apply(){const state=mergeState(events),known=new Set(verbs.map(v=>wordKey(v.inf)));
    // Append only during rounds: queued question indices must remain stable.
    for(const v of state.words)if(!known.has(wordKey(v.inf))){known.add(wordKey(v.inf));verbs.push(v);customVerbs.push(v)}
    saved={points:state.points,mistakes:[]};verbs.forEach((v,vi)=>v.forms.forEach((_,pi)=>{if(state.marks.get(JSON.stringify([wordKey(v.inf),pi])))saved.mistakes.push(vi+':'+pi)}));renderReference();updateStats();
  }
  function schedule(){clearTimeout(timer);timer=setTimeout(sync,600)}
  function add(kind,payload){if(!user)return;const e={id:crypto.randomUUID(),kind,occurred_ms:Date.now(),payload};events=union(events,[e]);try{localStorage.setItem(prefix(user.id)+e.id,JSON.stringify(e));status('Збережено на пристрої · очікує синхронізації')}catch{status('Локальне сховище заповнене. Не закривай вкладку до синхронізації.')}schedule()}
  async function sync(){if(!user||!client)return;if(busy)return busy;const uid=user.id,version=generation;
    const run=async()=>{status('Синхронізую…');try{
      events=union(events,read(cacheKey(uid),[]),pending(uid));const outgoing=events.slice();
      for(let i=0;i<outgoing.length;i+=30){const rows=outgoing.slice(i,i+30).map(e=>({...e,user_id:uid}));const {error}=await client.from('wortgarten_events').upsert(rows,{onConflict:'user_id,id',ignoreDuplicates:true});if(error)throw error}
      const remote=[];for(let offset=0;;offset+=500){const {data,error}=await client.from('wortgarten_events').select('id,kind,occurred_ms,payload').eq('user_id',uid).order('id').range(offset,offset+499);if(error)throw error;remote.push(...data);if(data.length<500)break}
      if(generation!==version)return;events=union(remote,events,pending(uid));
      let localOK=true;try{localStorage.setItem(cacheKey(uid),JSON.stringify(events));for(const e of outgoing)localStorage.removeItem(prefix(uid)+e.id)}catch{localOK=false}
      apply();const known=new Set([...remote,...outgoing].map(e=>e.id));if(events.some(e=>!known.has(e.id))){schedule();status('Зберігаю нові відповіді…')}else status(localOK?'✓ Слова й прогрес синхронізовано · '+new Date().toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'}):'✓ Збережено у хмарі. На пристрої бракує місця для локальної копії.');
    }catch(e){if(generation===version)status('Не вдалося синхронізувати. Зміни чекають на цьому пристрої. Перевір інтернет і натисни «Синхронізувати».')}finally{busy=null}};
    busy=run();return busy;
  }
  function guest(){verbs.splice(0,verbs.length,...baseVerbs);customVerbs=[];const rows=read(customKey,[]);try{if(rows.length)customVerbs=validateWords(rows)}catch{}verbs.push(...customVerbs);const s=read(key,{points:0,mistakes:[]});saved={points:Number(s.points)||0,mistakes:Array.isArray(s.mistakes)?s.mistakes:[]};renderReference();updateStats()}
  async function sessionChanged(session){const next=session?.user||null;if(next?.id===user?.id){ready=true;return}generation++;show('home');user=next;events=[];guest();$('loginForm').hidden=!!user;$('signedIn').hidden=!user;
    if(!user){status('Гостьовий режим — прогрес лише в цьому браузері.');return}
    $('accountEmail').textContent=user.email;
    const payload={points:saved.points,words:customVerbs.slice(),mistakes:saved.mistakes.map(k=>{const [vi,pi]=k.split(':').map(Number);return verbs[vi]?[wordKey(verbs[vi].inf),pi]:null}).filter(Boolean)};
    const snapshot=JSON.stringify(payload);let seed=read('wg-guest-seed',null);if(!seed||seed.snapshot!==snapshot){seed={snapshot,event:{id:crypto.randomUUID(),kind:'seed',occurred_ms:0,payload}};try{localStorage.setItem('wg-guest-seed',JSON.stringify(seed))}catch{}}
    events=union(read(cacheKey(user.id),[]),pending(user.id),[seed.event]);try{localStorage.setItem(prefix(user.id)+seed.event.id,JSON.stringify(seed.event))}catch{}
    verbs.splice(0,verbs.length,...baseVerbs);customVerbs=[];apply();await sync();ready=true;
  }
  window.wortSync={get active(){return !!user},answer(q,points,ok,helped){add('answer',{word:wordKey(verbs[q.vi].inf),person:q.pi,points,wrong:ok?(helped?null:false):true})},words(rows){add('words',{words:rows})}};
  $('loginForm').onsubmit=async e=>{e.preventDefault();if(!client)return;$('loginButton').disabled=true;try{const {error}=await client.auth.signInWithOtp({email:$('loginEmail').value.trim(),options:{emailRedirectTo:'https://vitaliishmaiun.github.io/wortgarten/'}});if(error)throw error;status('Лист надіслано. Відкрий посилання в пошті на цьому пристрої. Перевір також «Спам».')}catch(e){status(e.code==='over_email_send_rate_limit'?'Зачекай кілька хвилин перед повторним листом.':'Не вдалося надіслати лист. Без окремого поштового сервісу вхід доступний лише для пошти власника проєкту Supabase.')}finally{$('loginButton').disabled=false}};
  $('syncButton').onclick=sync;
  $('logoutButton').onclick=async()=>{await sync();const {error}=await client.auth.signOut({scope:'local'});if(error){status('Не вдалося вийти. Спробуй ще раз.');return}await sessionChanged(null)};
  window.addEventListener('online',sync);document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});window.addEventListener('storage',e=>{if(user&&(e.key?.startsWith(prefix(user.id))||e.key===cacheKey(user.id))){events=union(events,read(cacheKey(user.id),[]),pending(user.id));apply();schedule()}});
  setInterval(()=>{if(!document.hidden)sync()},30000);
  async function init(){try{const sdk=await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm');client=sdk.createClient(url,publishableKey,{auth:{storageKey:'wortgarten-auth-v1',detectSessionInUrl:true,persistSession:true,autoRefreshToken:true},global:{fetch:(input,options={})=>fetch(input,{...options,signal:options.signal||AbortSignal.timeout(20000)})}});
      client.auth.onAuthStateChange((_event,session)=>setTimeout(()=>sessionChanged(session),0));const {data,error}=await client.auth.getSession();if(error)throw error;await sessionChanged(data.session);$('loginButton').disabled=false;if(!data.session)status('Увійди з тією самою поштою на всіх пристроях.');
    }catch{status('Зараз доступна локальна гра. Для входу перевір інтернет і онови сторінку.')}finally{ready=true}
  }init();
})();

