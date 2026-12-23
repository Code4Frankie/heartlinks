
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
function age(s){const d=new Date(s),t=new Date();let a=t.getFullYear()-d.getFullYear();
 if(t<new Date(t.getFullYear(),d.getUTCMonth(),d.getUTCDate()))a--;return a}
function on(id,fn){$(id).onsubmit=e=>{e.preventDefault();const m=fn();$('err').textContent=m||''}}
let under=false;
on('join',()=>{
 if(under)return'You must be 18 or older to use HeartLink.';
 if(!/^\S+@\S+\.\S+$/.test($('em').value))return'Enter an email address like name@example.com.';
 if($('pw').value.length<8)return'Use a password of at least 8 characters.';
 if(!$('dob').value)return'Enter your date of birth.';
 if(age($('dob').value)<18){under=true;return'You must be 18 or older to use HeartLink.'}
 if(!$('inv').value.trim())return'Enter your invite code.';
 if(!$('ok').checked)return'Accept the Terms and Privacy Notice to continue.';
 $('pw').value='';show('code')});
on('code',()=>{if(!/^\d{6}$/.test($('otp').value))return'Enter the 6-digit code.';show('basics')});
on('basics',()=>{
 if(!document.querySelector('#intents input:checked'))return'Choose at least one intention.';
 if(!$('fn').value.trim()||!$('city').value.trim()||!$('meet').value||!$('bio').value.trim())return'Fill in your name, city, who you want to meet and your introduction.';
 const f=$('ph').files[0];
 if(!f)return'Add one photo.';
 if(!['image/jpeg','image/png'].includes(f.type)||f.size>5e6)return'Choose a JPG or PNG under 5 MB.';
 n=0;ask();show('dna')});
on('dna',()=>{
 if(!pick)return'Choose an answer.';
 if(++n<Q.length){ask();return}
 show('done');$('hi').textContent=`Welcome, ${$('fn').value.trim()}`;
 $('sum').textContent=`${$('city').value.trim()} · Looking for: ${[...document.querySelectorAll('#intents input:checked')].map(i=>i.value.toLowerCase()).join(', ')}`});
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>show(b.dataset.go));
