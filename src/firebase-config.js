// A janela do Google mostra o domínio do login ("Continuar para ..."). No
// endereço próprio ela passa por pulsenote.com.br/__/auth (ver vercel.json);
// nos demais (endereço antigo, prévias, local) segue pelo domínio do Firebase.
// O domínio próprio precisa estar nos "URIs de redirecionamento autorizados"
// do cliente OAuth no Google Cloud: https://pulsenote.com.br/__/auth/handler
export const OWN_AUTH_DOMAIN = "pulsenote.com.br";
const FIREBASE_AUTH_DOMAIN = "pulsenote-f99e2.firebaseapp.com";
// Só passar para true DEPOIS de essa autorização existir: sem ela o Google
// recusa o login no endereço próprio (redirect_uri_mismatch).
export const OWN_AUTH_READY = false;
export const authDomainFor = (hostname, ready = OWN_AUTH_READY) => (ready && hostname === OWN_AUTH_DOMAIN ? OWN_AUTH_DOMAIN : FIREBASE_AUTH_DOMAIN);

export const firebaseConfig = {
  apiKey: "AIzaSyC6SmmVCWogvtaOdN3NPPPKDreGClIGvlE",
  authDomain: authDomainFor(globalThis.location?.hostname),
  projectId: "pulsenote-f99e2",
  storageBucket: "pulsenote-f99e2.firebasestorage.app",
  messagingSenderId: "244574278691",
  appId: "1:244574278691:web:68835a5fdff4f178340d96",
  measurementId: "G-HK8SFNZ32K",
  // Chave pública Web Push do Firebase (não é segredo). Ela deve ser
  // copiada do Console Firebase > Cloud Messaging > Web Push certificates.
  // Sem ela, o navegador pode mostrar alertas enquanto o app está aberto,
  // mas não consegue registrar o token necessário para receber push fechado.
  messagingVapidKey: "BO3KVuh5vaHoF0p4euHHYg_auFN756eXyUiHb7D4FLL-XW2E2H2uZyab_xEUyhRdwgWKOr8ATfcdbjkqgnbCL4g"
};
