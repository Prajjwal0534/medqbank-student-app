import { supabaseUrl, supabasePublishableKey } from './auth-config.js';

export function validAuthConfig(url,key) {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(String(url).trim()) &&
    /^sb_publishable_[A-Za-z0-9_-]+$/.test(String(key).trim());
}

export const authConfigured = validAuthConfig(supabaseUrl,supabasePublishableKey);
const authStorageKeys={
  student:'medqbank.supabase.auth.v1',
  admin:'medqbank.supabase.admin.v1'
};
const clients=new Map();

export function authClient(portal='student') {
  if (!Object.hasOwn(authStorageKeys,portal)) throw new Error('Invalid MedQBank portal.');
  if (!authConfigured) return Promise.resolve(null);
  if (clients.has(portal)) return clients.get(portal);
  const pending=new Promise((resolve,reject)=>{
    const initialize=()=>{
      try {
        resolve(window.supabase.createClient(supabaseUrl.trim(),supabasePublishableKey.trim(),{
          auth:{
            flowType:'pkce',
            persistSession:true,
            autoRefreshToken:true,
            detectSessionInUrl:false,
            storageKey:authStorageKeys[portal]
          }
        }));
      } catch (error) { reject(error); }
    };
    if (window.supabase?.createClient) return initialize();
    const script=document.createElement('script');
    script.src=new URL('./supabase.umd.js',import.meta.url).href;
    script.onload=initialize;
    script.onerror=()=>{
      script.remove();
      reject(new Error('Account services could not be loaded. Please try again.'));
    };
    document.head.append(script);
  }).catch(error=>{ clients.delete(portal); throw error; });
  clients.set(portal,pending);
  return pending;
}

export function portalRedirect(mode,base) {
  if (!['confirmed','reset'].includes(mode)) throw new Error('Invalid account callback.');
  const url=new URL('./auth.html',base);
  url.searchParams.set('mode',mode);
  return url.href;
}
