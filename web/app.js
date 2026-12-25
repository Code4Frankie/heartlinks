
const $=id=>document.getElementById(id);
const views=['join','signin','code','basics','dna','done'];
function show(v){
 $('home').hidden=v!=='home';$('flow').hidden=v==='home';
 views.forEach(i=>$(i).hidden=i!==v);$('err').textContent='';scrollTo(0,0);
}
['Serious relationship','Friendship','Casual dating','Marriage / life partner','Companionship'].forEach(t=>
 $('intents').insertAdjacentHTML('beforeend',`<label class="chip"><input type="checkbox" value="${t}"><span>${t}</span></label>`));
const Q=[['What matters most to you in a partner?',['Shared faith and values','Ambition and goals','Kindness and patience','Humour and fun']],
['How do you like to spend a free weekend?',['Quietly at home','Out with friends','Somewhere new','Working on a project']],
['When you disagree, what do you do?',['Talk it out at once','Take time, then talk','Look for a compromise','Let small things go']],
['How often do you like to hear from someone close?',['Through the day','Once a day','A few times a week','It depends']]];
let n=0,pick=null;
function ask(){
 pick=null;$('count').textContent=`Question ${n+1} of ${Q.length}`;$('bar').value=n+1;$('q').textContent=Q[n][0];$('opts').textContent='';
 Q[n][1].forEach(t=>{const b=document.createElement('button');b.type='button';b.className='opt';b.textContent=t;b.setAttribute('aria-pressed','false');
  b.onclick=()=>{pick=t;[...$('opts').children].forEach(c=>c.setAttribute('aria-pressed',String(c===b)))};$('opts').append(b)});
}
const API='https://heartlink-3jm1.onrender.com';
let token='',creds=null,profile=null;
const answers=[];
async function api(path,method='GET',body,type='application/json'){
 const headers={};
 if(body)headers['Content-Type']=type;
 if(token)headers.Authorization=`Bearer ${token}`;
 let res;
 try{res=await fetch(API+path,{method,headers,body:body&&type==='application/json'?JSON.stringify(body):body})}
 catch{throw new Error('Could not reach the server. Try again in a minute.')}
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.message||'Something went wrong. Please try again.');
 return data;
}
function on(id,fn){$(id).onsubmit=async e=>{
 e.preventDefault();const b=e.submitter||$(id).querySelector('button.go');
 b.disabled=true;$('err').textContent='Please wait. The server can take a minute to wake up.';
 try{const m=await fn();$('err').textContent=m||''}catch(x){$('err').textContent=x.message}
 b.disabled=false;
}}
function done(){
 show('done');$('hi').textContent=`Welcome, ${profile.firstName}`;
 $('sum').textContent=`${profile.city} · Looking for: ${profile.intentions.join(', ').toLowerCase()}`;
}
function next(){
 if(!profile||!profile.hasPhoto)return show('basics');
 if(!profile.hasDna){n=0;answers.length=0;ask();return show('dna')}
 done();
}
async function shrink(file){
 const img=await createImageBitmap(file),k=Math.min(1,1024/Math.max(img.width,img.height));
 const c=document.createElement('canvas');c.width=img.width*k;c.height=img.height*k;
 c.getContext('2d').drawImage(img,0,0,c.width,c.height);
 return new Promise(r=>c.toBlob(r,'image/jpeg',0.82));
}
on('join',async()=>{
 const email=$('em').value.trim(),password=$('pw').value,dateOfBirth=$('dob').value,inviteCode=$('inv').value.trim();
 if(!email||password.length<8||!dateOfBirth||!inviteCode)return'Fill in every field. Passwords need at least 8 characters.';
 if(!$('ok').checked)return'Accept the Terms and Privacy Notice to continue.';
 await api('/auth/register','POST',{email,password,dateOfBirth,inviteCode,acceptTerms:true});
 creds={email,password};$('pw').value='';show('code')});
on('code',async()=>{
 const code=$('otp').value.trim();
 if(!/^\d{6}$/.test(code))return'Enter the 6-digit code.';
 ({token}=await api('/auth/verify','POST',{...creds,code}));creds=null;profile=null;next()});
on('signin',async()=>{
 ({token}=await api('/auth/login','POST',{email:$('lem').value.trim(),password:$('lpw').value}));
 $('lpw').value='';({profile}=await api('/profile'));next()});
on('basics',async()=>{
 const intentions=[...document.querySelectorAll('#intents input:checked')].map(i=>i.value);
 const body={firstName:$('fn').value.trim(),city:$('city').value.trim(),meet:$('meet').value,bio:$('bio').value.trim(),intentions};
 const f=$('ph').files[0];
 if(!intentions.length||!body.firstName||!body.city||!body.meet||!body.bio)return'Choose an intention and fill in every field.';
 if(!f||!['image/jpeg','image/png'].includes(f.type)||f.size>5e6)return'Add a JPG or PNG photo under 5 MB.';
 await api('/profile','PUT',body);
 ({profile}=await api('/profile/photo','PUT',await shrink(f),'image/jpeg'));
 next()});
on('dna',async()=>{
 if(!pick)return'Choose an answer.';
 answers[n]=Q[n][1].indexOf(pick);
 if(n<Q.length-1){n++;ask();return}
 ({profile}=await api('/profile/dna','PUT',{answers}));done()});
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>show(b.dataset.go));
