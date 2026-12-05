import { authClient, authConfigured, portalRedirect } from './auth-client.js';

const form=document.getElementById('portal-form');
const fields=document.getElementById('portal-fields');
const feedback=document.getElementById('portal-feedback');
const choices=document.getElementById('portal-switch');
const email=form.elements.email;
const password=form.elements.password;
const emailLabel=document.getElementById('portal-email-label');
const passwordLabel=document.getElementById('portal-password-label');
const secondary=document.getElementById('portal-secondary');
const submit=document.getElementById('portal-submit');
const recoveryKey='medqbank.recovery.user';
const destinationKey='medqbank.student.destination';
const studyDestinations=new Set(['bank','tests','revision','progress']);
const modes={
  signin:['Sign in','Use your email to sign in to MedQBank.','Sign in'],
  signup:['Create your account','Sign in after registering and wait for approval to start studying.','Create account'],
  forgot:['Reset your password','We’ll send a password reset link to your email address.','Send reset link'],
  reset:['Choose a new password','Set a password for your MedQBank account.','Save password']
};
let mode='signin';
let busy=false;

function message(text,kind='info') {
  feedback.textContent=text;
  feedback.dataset.kind=kind;
}

function setMode(next) {
  if (!Object.hasOwn(modes,next)) return;
  mode=next;
  const [title,description,label]=modes[mode];
  document.getElementById('portal-title').textContent=title;
  document.getElementById('portal-desc').textContent=description;
  submit.textContent=label;
  choices.hidden=mode==='forgot'||mode==='reset';
  emailLabel.hidden=mode==='reset';
  passwordLabel.hidden=mode==='forgot';
  email.disabled=mode==='reset';
  password.disabled=mode==='forgot';
  password.value='';
  password.minLength=mode==='signup'||mode==='reset'?8:0;
  password.autocomplete=mode==='signin'?'current-password':'new-password';
  document.getElementById('portal-password-title').textContent=mode==='reset'?'New password':'Password';
  choices.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
  secondary.hidden=mode==='reset';
  secondary.dataset.mode=mode==='signin'?'forgot':'signin';
  secondary.textContent=mode==='signin'?'Forgot password?':'Back to sign in';
  if (!authConfigured) message('Sign-in is temporarily unavailable. Please try again later.');
  else message('');
}

function accountError(error) {
  const code=error?.code;
  if (code==='invalid_credentials') return 'That email or password didn’t match. Try again.';
  if (code==='email_not_confirmed') return 'Confirm your email using the link in your inbox, then sign in.';
  if (code==='over_email_send_rate_limit'||code==='over_request_rate_limit') return 'Too many requests. Wait a moment before trying again.';
  if (code==='weak_password') return 'Choose a stronger password with at least eight characters.';
  if (code==='otp_expired'||code==='bad_code_verifier') return 'This link has expired or was opened in a different browser. Request a fresh link.';
  return 'We couldn’t complete that request. Please try again.';
}

function enterStudy() {
  let next;
  try {
    next=sessionStorage.getItem(destinationKey);
    sessionStorage.removeItem(destinationKey);
  } catch {}
  location.replace(studyDestinations.has(next)?'./#/'+next:'./');
}

document.addEventListener('click',event=>{
  const button=event.target.closest('[data-mode]');
  if (!busy&&button) setMode(button.dataset.mode);
});
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if (busy||!authConfigured||!form.reportValidity()) return;
  const chosen=mode;
  const address=email.value.trim();
  const pass=password.value;
  busy=true;
  fields.disabled=true;
  submit.textContent='Please wait…';
  message('');
  try {
    const client=await authClient();
    let outcome;
    if (chosen==='signin') {
      outcome=await client.auth.signInWithPassword({email:address,password:pass});
      if (outcome.error) throw outcome.error;
      enterStudy();
    } else if (chosen==='signup') {
      outcome=await client.auth.signUp({email:address,password:pass,options:{emailRedirectTo:portalRedirect('confirmed',location.href)}});
      if (outcome.error) throw outcome.error;
      if (outcome.data.session) enterStudy();
      else {
        setMode('signin');
        message('Check your email for a confirmation link. Open it in this browser, then sign in to see your approval status.');
      }
    } else if (chosen==='forgot') {
      outcome=await client.auth.resetPasswordForEmail(address,{redirectTo:portalRedirect('reset',location.href)});
      if (outcome.error) throw outcome.error;
      message('If there’s an account for that address, a reset link will arrive by email. Open it in this browser.');
    } else {
      const current=await client.auth.getSession();
      if (current.error) throw current.error;
      if (!current.data.session?.user?.id||sessionStorage.getItem(recoveryKey)!==current.data.session.user.id) {
        setMode('forgot');
        message('Request a fresh password reset link to continue.','error');
        return;
      }
      outcome=await client.auth.updateUser({password:pass});
      if (outcome.error) throw outcome.error;
      try { sessionStorage.removeItem(recoveryKey); } catch {}
      enterStudy();
    }
  } catch(error) {
    message(accountError(error),'error');
  } finally {
    submit.textContent=modes[mode][2];
    fields.disabled=false;
    busy=false;
  }
});

async function initPortal() {
  try {
    const saved=JSON.parse(localStorage.getItem('medqbank.student.v1'));
    if (saved?.theme==='dark') document.documentElement.dataset.theme='dark';
  } catch {}
  const url=new URL(location.href);
  const purpose=url.searchParams.get('mode');
  const next=url.searchParams.get('next');
  try {
    if (studyDestinations.has(next)) sessionStorage.setItem(destinationKey,next);
    else if (!purpose) sessionStorage.removeItem(destinationKey);
  } catch {}
  setMode(purpose==='signup'?'signup':'signin');
  if (!authConfigured) return;
  const code=url.searchParams.get('code');
  const callbackFailed=url.searchParams.has('error')||url.searchParams.has('error_code');
  if (code||callbackFailed) history.replaceState(null,'',url.pathname+(purpose==='reset'?'?mode=reset':''));
  if (callbackFailed) {
    if (purpose==='reset') setMode('forgot');
    message('That email link could not be used. Request a fresh link in this browser.','error');
  } else if (code) {
    busy=true;
    message('Verifying your email link…');
    try {
      const client=await authClient();
      const {data,error}=await client.auth.exchangeCodeForSession(code);
      if (error) throw error;
      if (data.redirectType==='recovery'&&data.session?.user?.id) {
        sessionStorage.setItem(recoveryKey,data.session.user.id);
        history.replaceState(null,'',url.pathname+'?mode=reset');
        setMode('reset');
      } else if (data.session&&purpose!=='reset') enterStudy();
      else if (purpose==='reset') {
        setMode('forgot');
        message('Request a fresh password reset link to continue.','error');
      }
      else message('Email verified. You can sign in now.');
    } catch (error) {
      if (purpose==='reset') setMode('forgot');
      message(accountError(error),'error');
    } finally { busy=false; }
  } else if (purpose==='reset') {
    try {
      const id=sessionStorage.getItem(recoveryKey);
      if (id) {
        const client=await authClient();
        const {data}=await client.auth.getSession();
        if (data.session?.user?.id===id) setMode('reset');
        else setMode('forgot');
      } else setMode('forgot');
    } catch { setMode('forgot'); }
  }
  fields.disabled=false;
}
initPortal();
