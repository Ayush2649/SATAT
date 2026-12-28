import { OPENING_DONE_EVENT, OPENING_ID, OPENING_SEEN_KEY, OPENING_TAB_KEY } from "@/lib/opening";

/**
 * Runs as the page arrives, straight after the opening's markup and before anything is painted.
 * React does not run it again when someone comes to Today from another page.
 *
 * steady() keeps the line from skipping ahead: when the phone is busy loading the app, the
 * drawing pauses and carries on from the same spot, for at most 1.2 seconds in all.
 */
export const OPENING_SCRIPT = `(function(){try{
var h=document.documentElement,o=document.getElementById(${JSON.stringify(OPENING_ID)});
if(!o||sessionStorage.getItem(${JSON.stringify(OPENING_TAB_KEY)}))return;
sessionStorage.setItem(${JSON.stringify(OPENING_TAB_KEY)},"1");
if(location.pathname!=="/dashboard")return;
var seen=true;
try{seen=!!localStorage.getItem(${JSON.stringify(OPENING_SEEN_KEY)});localStorage.setItem(${JSON.stringify(OPENING_SEEN_KEY)},"1")}catch(e){}
var place=o.querySelector(".opening-place"),leaving=false,done=false;
function aim(){
if(leaving)return;
var b=place.getBoundingClientRect(),m=document.querySelectorAll(".satat-mark");
for(var i=0;i<m.length;i++){var r=m[i].getBoundingClientRect();
if(r.width&&b.width){var s=o.style;
s.setProperty("--opening-x",r.left-b.left+"px");s.setProperty("--opening-y",r.top-b.top+"px");
s.setProperty("--opening-scale",r.width/b.width);s.setProperty("--opening-end","1");return}}
}
function moving(){return document.getAnimations?document.getAnimations().filter(function(a){return/^opening-/.test(a.animationName||"")}):[]}
function steady(){
var last=0,held=0;
requestAnimationFrame(function f(t){
if(leaving||done)return;
var late=last?t-last-17:0;last=t;
if(late>25&&late<1000&&held<1200){late=Math.min(late,1200-held);held+=late;moving().forEach(function(a){a.currentTime=Math.max(0,a.currentTime-late)})}
requestAnimationFrame(f)});
}
function end(){
if(done)return;done=true;
window.removeEventListener("keydown",skip);
h.removeAttribute("data-opening");
window.dispatchEvent(new Event(${JSON.stringify(OPENING_DONE_EVENT)}));
}
function skip(){
if(leaving||done)return;
aim();
var all=moving();
var home=all.filter(function(a){return a.animationName==="opening-home"})[0];
if(!home)return end();
var at=home.effect.getTiming().delay;
all.forEach(function(a){if(a.currentTime<at)a.currentTime=at});
}
o.addEventListener("animationstart",function(e){aim();if(e.animationName==="opening-home")leaving=true});
o.addEventListener("animationend",function(e){if(e.animationName==="opening-home"||e.animationName==="opening-still")end()});
o.addEventListener("pointerdown",skip);
window.addEventListener("keydown",skip);
h.setAttribute("data-opening",seen?"again":"first");
steady();
setTimeout(end,8000);
}catch(e){document.documentElement.removeAttribute("data-opening")}})();`;
