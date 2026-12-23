/**
 * The Google Play version of SATAT is this same site inside a small Android wrapper
 * (a Trusted Web Activity). Google does not allow Razorpay as the only way to pay
 * there, or links to a page that sells Pro, so buying is hidden in that app. Pro
 * bought on the website still works in it.
 *
 * The wrapper shares cookies and storage with Chrome on the same phone, so a saved
 * mark alone would also hide buying in that person's normal browser. The mark counts
 * only in a window the app opened, or in an installed (standalone) window.
 */

/** Permanent once the app is uploaded to Google Play: it can never be changed for that listing. */
export const PLAY_PACKAGE = "com.satat.wellness";
/** The address the Android wrapper opens. */
export const PLAY_START_PATH = "/dashboard?app=play";
export const PLAY_KEY = "satat_play_app_v1";

/** Runs in <head> before anything is painted, so prices never flash up in the app. */
export const PLAY_APP_SCRIPT = `(function(){try{
var k=${JSON.stringify(PLAY_KEY)},q=location.search;
try{q=decodeURIComponent(q)}catch(e){}
var opened=/[?&]app=play(&|$)/.test(q)||document.referrer.indexOf(${JSON.stringify(`android-app://${PLAY_PACKAGE}`)})===0;
var tab=false,saved=false;
try{if(opened)sessionStorage.setItem(k,"1");tab=sessionStorage.getItem(k)==="1"}catch(e){}
try{if(opened)localStorage.setItem(k,"1");saved=localStorage.getItem(k)==="1"}catch(e){}
var installed=["standalone","fullscreen","minimal-ui"].some(function(m){return matchMedia("(display-mode: "+m+")").matches});
if(opened||tab||(saved&&installed))document.documentElement.setAttribute("data-app","play");
}catch(e){}})();`;

/** True in the Google Play app. Browser only; false while rendering on the server. */
export function inPlayApp(): boolean {
  return typeof document !== "undefined" && document.documentElement?.getAttribute?.("data-app") === "play";
}

/** Clears saved data (after deleting an account) without forgetting that this is the Play app. */
export function clearBrowserStorage(): void {
  const play = inPlayApp();
  for (const area of ["localStorage", "sessionStorage"] as const) {
    try {
      window[area].clear();
      if (play) window[area].setItem(PLAY_KEY, "1");
    } catch { /* storage may be blocked */ }
  }
}
