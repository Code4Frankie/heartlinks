let timer,me;
const REASONS=['Possible minor','Asked for money','Fake profile','Harassment','Other'];
function el(tag,text,cls){const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e}
function btn(text,fn,alt){const b=el('button',text,alt?'alt':'');b.type='button';
 b.onclick=async()=>{b.disabled=true;$('err').textContent='';try{await fn()}catch(x){$('err').textContent=x.message}b.disabled=false};return b}
function photo(id){const i=el('img','','cover');i.alt='';
 fetch(`${API}/photo/${id}`,{headers:{Authorization:`Bearer ${token}`}}).then(r=>r.ok?r.blob():null).then(b=>{if(b)i.src=URL.createObjectURL(b)});return i}
function screen(title){
 clearInterval(timer);show('done');const root=$('done');root.textContent='';
 const nav=el('div','','row');nav.append(btn('Discover',discover,1),btn('Chats',chats,1),btn('My status',done,1));
 if(me&&me.role!=='member')nav.append(btn('Moderate',moderate,1));
 root.append(nav,el('h2',title));return root;
}
done=async function(){
 me=await api('/auth/me');({profile}=await api('/profile'));
 const root=screen(`Welcome, ${profile.firstName}`);
 root.append(el('p',profile.status==='approved'?'Your profile is approved.':profile.status==='rejected'?'Your profile was not approved.':'Your profile is waiting for review.','note'));
};
function safety(card,id){
 const s=el('select');s.setAttribute('aria-label','Report reason');s.append(...REASONS.map(r=>el('option',r)));
 const row=el('div','','row');
 row.append(s,btn('Report',async()=>{await api(`/report/${id}`,'POST',{reason:s.value});await discover();$('err').textContent='Report sent.'},1),
  btn('Block',async()=>{await api(`/block/${id}`,'POST');await discover()},1));
 card.append(row);
}
async function discover(){
 const {members}=await api('/discover'),root=screen('Discover');
 if(!members.length)root.append(el('p','No new suggestions yet.'));
 members.forEach(m=>{
  const c=el('article','','card');
  c.append(photo(m.id),el('h2',`${m.firstName}, ${m.age} · ${m.city}`),el('b',`${m.match.total}% match`),
   el('p',Object.entries(m.match.parts).map(([k,v])=>`${k} ${v}%`).join(' · ')),el('p',m.bio));
  const row=el('div','','row');
  const choose=liked=>async()=>{const r=await api(`/interest/${m.id}`,'POST',{liked});c.remove();if(r.connected)$('err').textContent=`You and ${m.firstName} are connected.`};
  row.append(btn('Interested',choose(true)),btn('Pass',choose(false),1));c.append(row);safety(c,m.id);root.append(c);
 });
}
async function chats(){
 const {members}=await api('/connections'),root=screen('Chats');
 if(!members.length)root.append(el('p','Chat opens when you both say yes.'));
 members.forEach(m=>root.append(btn(`${m.firstName}${m.unread?` (${m.unread} new)`:''}`,()=>chat(m),1)));
}
async function chat(m){
 const root=screen(m.firstName),log=el('div'),input=el('input');
 input.maxLength=1000;input.setAttribute('aria-label','Message');
 const load=async()=>{const {messages}=await api(`/messages/${m.id}`);log.textContent='';
  messages.forEach(x=>log.append(el('p',x.text+(x.mine&&x.read?' ✓ Read':''),x.mine?'msg mine':'msg')))};
 root.append(log,el('p','Never send money to someone you have not met.','note'),input,
  btn('Send',async()=>{if(!input.value.trim())return;await api(`/messages/${m.id}`,'POST',{text:input.value});input.value='';await load()}));
 safety(root,m.id);await load();
 timer=setInterval(()=>{if(!log.isConnected||log.closest('[hidden]'))return clearInterval(timer);load().catch(x=>{$('err').textContent=x.message;clearInterval(timer)})},5000);
}
async function moderate(){
 const {profiles,reports}=await api('/mod/queue'),root=screen('Moderation');
 root.append(el('b',`Profiles to approve: ${profiles.length}`));
 profiles.forEach(p=>{const c=el('article','','card');
  const decide=approve=>async()=>{await api(`/mod/profiles/${p.id}`,'POST',{approve});await moderate()};
  c.append(photo(p.id),el('p',`${p.firstName} · ${p.city}`),el('p',p.bio),btn('Approve',decide(true)),btn('Reject',decide(false),1));root.append(c)});
 root.append(el('b',`Open reports: ${reports.length}`));
 reports.forEach(r=>{const c=el('article','','card');
  const act=suspend=>async()=>{await api(`/mod/reports/${r.from}/${r.to}`,'POST',{suspend});await moderate()};
  c.append(el('p',`${r.reason} (member ${r.to})`),photo(r.to),btn('Suspend',act(true)),btn('Dismiss',act(false),1));root.append(c)});
}
