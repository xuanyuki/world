// Coordinates are in the original 640 × 248 lighthouse scene. The chart has
// its own top-down projection. Only the landscape uses this movable camera.
const shorePoints=Object.freeze({west:-256,main:320,east:972});
const shoreMiddle=(shorePoints.west+shorePoints.east)/2;
let islandCamera=null;
function initZoom(canvas) {
  const viewport = canvas.parentElement;
  const minus = document.getElementById("zoomOut");
  const plus = document.getElementById("zoomIn");
  const reset = document.getElementById("zoomReset");
  const player = document.getElementById("islandPlayer");
  const fullscreen = document.getElementById("fullscreenToggle");
  const stops = [.3, .4, .5, .67, .8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8];
  const maxScale = stops[stops.length - 1];
  const pointers = new Map();
  let scale = 1, x = 0, y = 0;
  let width, height, roomX, roomY, centerX, centerY;
  let expanded = false, switching = false, returnFocus;
  let background = [];
  const limit = (value, range) => Math.max(-range, Math.min(range, value));
  const view={x:320,y:124,z:1,skyX:320};
  let world=false, flight=0, redraw=0, followAll=false;
  const visibleWidth=()=>width?640*Math.min(1,roomX/width):640;
  const minScale=()=>world?visibleWidth()/(shorePoints.east-shorePoints.west+640):1;
  const clampScale=n=>Math.abs(n-1)<1e-8?1:Math.min(maxScale,Math.max(minScale(),n));
  const scaleNow=()=>world?view.z:scale;
  // On a narrow screen the canvas is cropped at both sides. Keep 28 native
  // pixels beyond the East Town lens (591 - 320) for its glow and the eaves.
  const focusX=id=>id==="all"?shoreMiddle:id==="east"?
    shorePoints.east+Math.max(0,271+28-visibleWidth()/2):shorePoints[id]??320;
  function constrain(){
    view.z=clampScale(view.z);
    const z=view.z;
    const radius=(shorePoints.east-shorePoints.west+640-visibleWidth()/z)/2;
    view.x=shoreMiddle+limit(view.x-shoreMiddle,Math.max(0,radius));
    view.y=z<=1?140-16/z:124+limit(view.y-124,124-124/z);
    view.skyX=z<=1?320:320+limit(view.skyX-320,320-320/z);
  }
  function cancelFlight(){
    if(flight)cancelAnimationFrame(flight);
    flight=0;
  }
  function renderSoon(){
    if(typeof requestAnimationFrame!=="function"){paint();return}
    if(!redraw)redraw=requestAnimationFrame(()=>{redraw=0;paint()});
  }
  function moved(){
    if(typeof releaseResident==="function")releaseResident();
    constrain();
    followAll=view.z<=minScale()+.00001;
    const id=followAll?"all":view.x<(shorePoints.west+320)/2?"west":
      view.x>(shorePoints.east+320)/2?"east":"main";
    if(id!==activePlace)trackPlace(id);
    controls();
    renderSoon();
  }
  function focus(id,animate=false){
    if(typeof releaseResident==="function")releaseResident();
    cancelFlight();
    const wasWorld=world;
    world=!!islandView?.harbor && id!=="map";
    if(!world){
      if(wasWorld || id==="map"){scale=1;x=y=0;position()}
      controls();
      return;
    }
    if(!wasWorld){
      scale=1;x=y=0;position();
      measure();
    }
    followAll=id==="all";
    const targetX=focusX(id);
    const targetScale=followAll?minScale():1;
    const from={...view},start=performance.now();
    const distance=Math.abs(targetX-from.x);
    const duration=Math.min(840,320+distance*.42);
    const smooth=animate && wasWorld && !document.hidden && (distance>.01 || Math.abs(targetScale-from.z)>.001) &&
      typeof requestAnimationFrame==="function" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const frameBudget=smooth && smallScreen.matches?32:15;
    let lastStep=0;
    // Ease back slightly on long trips so the intervening island stays visible.
    const pullback=Math.min(.35,Math.max(0,(distance-260)/1700));
    function move(now){
      const t=smooth?Math.min(1,Math.max(0,(now-start)/duration)):1;
      if(smooth && t<1 && now-lastStep<frameBudget){flight=requestAnimationFrame(move);return}
      lastStep=now;
      const p=t*t*(3-2*t);
      view.x=t===1?focusX(id):from.x+(targetX-from.x)*p;
      view.y=from.y+(124-from.y)*p;
      view.skyX=from.skyX+(320-from.skyX)*p;
      view.z=t===1?(followAll?minScale():1):Math.exp((1-p)*Math.log(from.z)+p*Math.log(targetScale))*(1-pullback*4*p*(1-p));
      constrain();controls();
      flight=t<1?requestAnimationFrame(move):0;
      if(smooth)paint();
    }
    move(start);
    if(!smooth)renderSoon();
  }
  function slide(dx,dy){
    cancelFlight();
    view.x-=dx*640/(width*view.z);
    view.y-=dy*248/(height*view.z);
    view.skyX-=dx*640/(width*view.z)*.2;
    moved();
  }
  // Clock-derived target only. Do not schedule a second animation loop or
  // change the selected location as a launch crosses an island boundary.
  function watch(cx,cy){
    if(!world || !Number.isFinite(cx) || !Number.isFinite(cy))return;
    cancelFlight();
    followAll=false;
    view.z=4;
    view.x=cx;view.y=cy;view.skyX=320;
    constrain();
    controls();
  }
  function home(){
    if(world){focus(activePlace==="all"?"main":activePlace);if(activePlace==="all")trackPlace("main")}
    else zoom(1);
  }

  function position() {
    x = scale === 1 ? 0 : limit(x, Math.max(0, (width * scale - roomX) / 2));
    y = scale === 1 ? 0 : limit(y, Math.max(0, (height * scale - roomY) / 2));
    canvas.style.transform = scale === 1 ? "" : `translate(${x}px, ${y}px) scale(${scale})`;
  }

  function controls() {
    const z=scaleNow();
    const home = z===1 && (!world || Math.abs(view.x-focusX(activePlace))<.01);
    const cursor = !world && home ? "zoom-in" : pointers.size ? "grabbing" : "grab";
    const touch = z<=1 && !expanded ? "pan-y" : "none";
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    if (canvas.style.touchAction !== touch) canvas.style.touchAction = touch;
    if(minus.disabled!==(z<=minScale()+.00001))minus.disabled=z<=minScale()+.00001;
    if(reset.disabled!==home)reset.disabled=home;
    if(plus.disabled!==(z>=maxScale))plus.disabled=z>=maxScale;
    const percent = `${Math.round(100 * z)}%`;
    if (reset.textContent !== percent) reset.textContent = percent;
  }

  function setCenter(box) {
    centerX = box.left + box.width / 2;
    centerY = box.top + box.height / 2;
  }

  function measure() {
    // Narrow layouts crop a centered canvas. The overview fits the visible part.
    const eastHome=world && !flight && activePlace==="east" && view.z===1 && Math.abs(view.x-focusX("east"))<.01;
    const box = viewport.getBoundingClientRect();
    const picture = canvas.getBoundingClientRect();
    const nextWidth = picture.width / scale, nextHeight = picture.height / scale;
    if (width && height) {
      x *= nextWidth / width;
      y *= nextHeight / height;
    }
    width = nextWidth;
    height = nextHeight;
    roomX = box.width;
    roomY = box.height;
    setCenter(box);
    if(world && width && height){
      if(followAll && !flight)view.z=minScale();
      if(eastHome)view.x=focusX("east");
      constrain();renderSoon();
    }
    position();
    controls();
  }

  function point(cx, cy) {
    const box = world ? canvas.getBoundingClientRect() : viewport.getBoundingClientRect();
    return {x: cx - box.left - box.width / 2, y: cy - box.top - box.height / 2};
  }

  function zoom(value, from = {x: 0, y: 0}, to = from) {
    const next = clampScale(value);
    if(world){
      cancelFlight();
      const shift=(from.x/view.z-to.x/next)*640/width;
      view.x+=shift;
      view.skyX+=shift;
      view.y+=(from.y/view.z-to.y/next)*248/height;
      view.z=next;
      moved();return;
    }
    x = to.x - (from.x - x) * next / scale;
    y = to.y - (from.y - y) * next / scale;
    const changed = scale !== next;
    scale = next;
    position();
    if (changed) controls();
  }

  function increase() { zoom(stops.find(n => n * 100 > Math.round(scaleNow() * 100)) ?? maxScale); }
  function decrease() {
    for (let i = stops.length - 1; i >= 0; i--) {
      if (stops[i] * 100 < Math.round(scaleNow() * 100)) return zoom(stops[i]);
    }
    zoom(minScale());
  }

  function setExpanded(on) {
    if (expanded === on) return;
    expanded = on;
    if (on && document.fullscreenElement !== player) {
      // Window-sized fallback needs its own focus boundary.
      background = [...player.parentElement.children].filter(el => el !== player && !el.inert);
      for (const el of background) el.inert = true;
    }
    if (!on) {
      for (const el of background) el.inert = false;
      background = [];
    }
    document.documentElement.classList.toggle("islandExpanded", on);
    player.classList.toggle("expanded", on);
    const label = on ? "退出全屏" : "全屏";
    fullscreen.setAttribute("aria-label", label);
    fullscreen.title = `${label} (F)`;
    pointers.clear();
    measure();
    (on ? canvas : returnFocus).focus({preventScroll:true});
  }

  async function toggleFullscreen() {
    if (switching) return;
    if (expanded && document.fullscreenElement !== player) {
      setExpanded(false);
      return;
    }
    if (!expanded) returnFocus = document.activeElement === canvas ? canvas : fullscreen;
    if (!player.requestFullscreen || document.fullscreenEnabled === false) {
      setExpanded(true);
      return;
    }
    switching = true;
    try {
      if (expanded) await document.exitFullscreen();
      else await player.requestFullscreen();
      setExpanded(document.fullscreenElement === player);
    } catch {
      // Recover from a denied request by filling only this window.
      if (!expanded && !document.fullscreenElement) setExpanded(true);
      else setExpanded(document.fullscreenElement === player);
    } finally {
      switching = false;
    }
  }
  player.addEventListener("fullscreenchange", () => setExpanded(document.fullscreenElement === player));
  player.addEventListener("keydown", event => {
    if(event.isComposing || event.defaultPrevented)return;
    if (event.key === "Escape" && expanded && document.fullscreenElement !== player) {
      event.preventDefault();
      setExpanded(false);
    } else if ((event.key === "f" || event.key === "F") && !event.repeat &&
               !event.ctrlKey && !event.metaKey && !event.altKey &&
               (event.target === canvas || event.target === fullscreen)) {
      event.preventDefault();
      toggleFullscreen();
    }
  });
  fullscreen.addEventListener("click", toggleFullscreen);
  fullscreen.hidden = false;
  minus.addEventListener("click", decrease);
  plus.addEventListener("click", increase);
  reset.addEventListener("click", home);
  canvas.tabIndex = 0;
  canvas.setAttribute("aria-keyshortcuts", "Plus Minus 0 ArrowUp ArrowDown ArrowLeft ArrowRight Escape F L Space");
  canvas.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.defaultPrevented) return;
    if (!event.shiftKey && (event.key===" " || event.key.toLowerCase()==="l")) {
      const control=document.getElementById(event.key===" "?"play":"latest");
      if(!control)return;
      event.preventDefault();
      if(!event.repeat)control.click();
      return;
    }
    if (event.key === "Escape" && expanded) return;
    const d = event.shiftKey ? 96 : 32;
    switch (event.key) {
      case "+": case "=": increase(); break;
      case "-": decrease(); break;
      case "Escape": case "0": home(); break;
      default:
        if(world){
          const dx=event.key==="ArrowLeft"?d:event.key==="ArrowRight"?-d:0;
          const dy=event.key==="ArrowUp"?d:event.key==="ArrowDown"?-d:0;
          if(!dx && (!dy || view.z<=1))return;
          slide(dx,dy);break;
        }
        if (scale === 1) return;
        if (event.key === "ArrowLeft") x += d;
        else if (event.key === "ArrowRight") x -= d;
        else if (event.key === "ArrowUp") y += d;
        else if (event.key === "ArrowDown") y -= d;
        else return;
        position();
    }
    event.preventDefault();
  });
  canvas.addEventListener("dblclick", event => {
    zoom(scaleNow() === maxScale ? 1 : scaleNow() * 2, point(event.clientX, event.clientY));
  });
  canvas.addEventListener("wheel", event => {
    const {deltaMode, deltaX, deltaY, ctrlKey, shiftKey} = event;
    if(world && !ctrlKey && (Math.abs(deltaX)>Math.abs(deltaY) || shiftKey)){
      event.preventDefault();
      slide(-(deltaX||deltaY)*(deltaMode===1?16:1),0);return;
    }
    if (!deltaY || Math.abs(deltaX) > Math.abs(deltaY) || (shiftKey && !ctrlKey)) return;
    // Keep vertical gestures on the picture even when the zoom limit is reached.
    event.preventDefault();
    const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? roomY : 1;
    const sensitivity = ctrlKey ? 0.007 : Math.log(1.25) / 100;
    const next = clampScale(scaleNow() * Math.exp(-deltaY * unit * sensitivity));
    if (next !== scaleNow()) zoom(next, point(event.clientX, event.clientY));
  }, {passive: false});

  function gesture() {
    const [a, b] = pointers.values();
    return {
      center: {x: (a.x + b.x) / 2 - centerX, y: (a.y + b.y) / 2 - centerY},
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
    };
  }
  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || pointers.size === 2) return;
    if(world && flight){cancelFlight();moved()}
    // Refresh once after page scroll. Captured moves never need a layout read.
    if (pointers.size === 1) setCenter((world?canvas:viewport).getBoundingClientRect());
    pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
    canvas.setPointerCapture(event.pointerId);
    controls();
  });
  canvas.addEventListener("pointermove", event => {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (!dx && !dy) return;
    const before = pointers.size === 2 ? gesture() : null;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (!before) {
      if(world){slide(dx,dy);return}
      if (scale === 1) return;
      x += dx;
      y += dy;
      position();
      return;
    }
    const after = gesture();
    zoom(scaleNow() * after.distance / before.distance, before.center, after.center);
  }, {passive: true});
  function release(event) {
    if (pointers.delete(event.pointerId)) controls();
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(type, release);
  }
  measure();
  islandCamera={focus,watch,get view(){return world?view:null},get flying(){return !!flight}};
  if(typeof activePlace!=="undefined" && islandView?.harbor){
    focus(activePlace);
    paint();
  }
  if(typeof followLinkedResident==="function")followLinkedResident();
  const observer = new ResizeObserver(measure);
  observer.observe(viewport);
  observer.observe(canvas);
}
