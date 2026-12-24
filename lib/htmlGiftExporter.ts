import {
  BLOCKS_RAMP,
  CLASSIC_RAMP,
  HEARTS_RAMP,
  MULTILINGUAL_STREAM,
  type ColorTheme,
  type StudioSettings,
} from './asciiConfig';
import type { SampledGrid } from './asciiEngine';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a real, self-contained single-file HTML gift card containing
 * the animated ASCII portrait, touch heart/ripple effect, and dedication caption.
 * Runs 100% offline with zero external dependencies.
 */
export function buildStandaloneHtmlGift(
  grid: SampledGrid,
  settings: StudioSettings,
  theme: ColorTheme
): string {
  // Compact quantized luminance array (0..99) + optional RGB array
  const lumCompact = Array.from(grid.lum, (v) =>
    Math.min(99, Math.max(0, Math.round(v * 99)))
  );
  const rgbCompact = theme.isPhotoColor ? Array.from(grid.rgb) : null;

  const ramp =
    settings.charMode === 'blocks'
      ? BLOCKS_RAMP
      : settings.charMode === 'hearts'
      ? HEARTS_RAMP
      : settings.charMode === 'classic'
      ? CLASSIC_RAMP
      : '';

  const stream =
    settings.charMode === 'multilingual'
      ? MULTILINGUAL_STREAM
      : settings.charMode === 'custom'
      ? (settings.customText.trim() || 'LOVE · ') + ' · '
      : '';

  const title = settings.caption.trim() || 'ASCII Love Portrait';
  const payload = JSON.stringify({
    cols: grid.cols,
    rows: grid.rows,
    lum: lumCompact,
    rgb: rgbCompact,
    mode: settings.charMode,
    ramp,
    stream,
    anim: settings.animationMode,
    pointer: settings.pointerEffect,
    speed: settings.speed,
    fontSize: settings.fontSize,
    lineHeight: settings.lineHeight,
    invert: settings.invert,
    theme: {
      bg: settings.invert ? '#f6f5f3' : theme.bg,
      fg: theme.fg,
      mid: theme.mid,
      highlight: theme.highlight,
      isPhotoColor: Boolean(theme.isPhotoColor),
    },
    caption: settings.caption.trim(),
    subtext: settings.captionSubtext.trim(),
  });

  const bgHex = settings.invert ? '#f6f5f3' : theme.bg;
  const fgHex = settings.invert ? '#18181b' : '#f4f4f5';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(title)} — ASCII Love Gift</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{height:100%;background:${bgHex};color:${fgHex};font-family:system-ui,-apple-system,sans-serif;overflow:hidden}
  .stage{display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%;height:100%;padding:20px}
  canvas{max-width:100%;max-height:92vh;border-radius:12px;touch-action:none;cursor:crosshair}
  .hint{margin-top:10px;font-size:12px;opacity:.55;letter-spacing:.02em;font-family:ui-monospace,monospace}
</style>
</head>
<body>
<div class="stage">
  <canvas id="c"></canvas>
  <div class="hint">Move cursor or drag across the portrait</div>
</div>
<script>
const D = ${payload};
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const charW = D.fontSize * 0.6;
const cellH = D.fontSize * D.lineHeight;
const gridW = D.cols * charW;
const gridH = D.rows * cellH;
const padX = Math.max(24, Math.round(gridW * 0.04));
const padY = Math.max(24, Math.round(gridH * 0.035));
const capH = D.caption ? Math.max(58, Math.round(gridW * 0.095)) + (D.subtext ? 20 : 0) : (D.subtext ? 40 : 0);
const W = Math.ceil(gridW + padX * 2);
const H = Math.ceil(gridH + padY * 2 + capH);
const dpr = Math.min(2, window.devicePixelRatio || 1);
canvas.width = W * dpr;
canvas.height = H * dpr;
canvas.style.aspectRatio = W + ' / ' + H;

const trail = [];
const hearts = ['♡','♥','❤','✦','·'];
function addPt(e){
  const r = canvas.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * W;
  const y = ((e.clientY - r.top) / r.height) * H;
  trail.push({x,y,age:0,max:0.85});
  if(trail.length>28) trail.shift();
}
canvas.addEventListener('pointermove', addPt);
canvas.addEventListener('pointerdown', addPt);

const lerp = (a,b,t)=>a+(b-a)*t;
const clamp = (v)=>v<0?0:v>1?1:v;
let start = performance.now();
let last = start;

function frame(now){
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = ((now - start) / 1000) * D.speed;
  for(let i=trail.length-1;i>=0;i--){trail[i].age+=dt;if(trail[i].age>=trail[i].max)trail.splice(i,1);}

  ctx.save();
  ctx.scale(dpr,dpr);
  ctx.fillStyle = D.theme.bg;
  ctx.fillRect(0,0,W,H);
  ctx.font = (D.mode==='multilingual'||D.mode==='custom'?'600 ':'500 ') + D.fontSize + 'px ui-monospace,monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const beatC = (t*1.15)%1;
  const beat = D.anim==='heartbeat' ? Math.min(1, Math.exp(-Math.pow((beatC-0.14)/0.065,2)) + 0.65*Math.exp(-Math.pow((beatC-0.31)/0.075,2))) : 0;
  const flow = (D.mode==='multilingual'||D.mode==='custom') && D.anim!=='static' ? t*2.2 : 0;
  const rad = Math.max(48, Math.min(140, gridW * 0.16));

  for(let r=0;r<D.rows;r++){
    const by = padY + r*cellH + cellH*0.5;
    for(let c=0;c<D.cols;c++){
      const i = r*D.cols + c;
      let b = D.lum[i]/99;
      let bx = padX + c*charW + charW*0.5;
      let x = bx, y = by, boost = 0, fc = null;
      if(D.pointer!=='off' && trail.length){
        for(let p=0;p<trail.length;p++){
          const pt=trail[p], dx=bx-pt.x, dy=by-pt.y, d=Math.hypot(dx,dy);
          if(d<rad){
            const f=(1-d/rad)*(1-pt.age/pt.max);
            boost=Math.max(boost,f*0.95);
            if(D.pointer==='repel'&&d>0.1){x+=dx/d*f*16;y+=dy/d*f*16;}
            else if(D.pointer==='hearts'&&f>0.3){fc=hearts[(i+Math.floor(t*2))%hearts.length];}
            else if(D.pointer==='reveal'){b=Math.max(b,f*0.55);}
          }
        }
      }
      if(b<0.045 && boost<0.12 && !fc) continue;
      if(D.anim==='shimmer'){const s=((i*9301+49297)%233280)/233280;b=clamp(b+Math.sin(t*(2.5+s*3)+s*30)*0.08*(0.3+b));}
      else if(D.anim==='wave'){const w=Math.sin(c*0.095+r*0.16-t*2.8)*0.5+0.5;b=clamp(b+Math.pow(w,4)*0.22*(0.35+b));}
      else if(D.anim==='heartbeat'){b=clamp(b+beat*0.18*(0.35+b));boost=Math.max(boost,beat*0.35*b);}

      let ch = fc;
      if(!ch){
        if(D.mode==='multilingual'||D.mode==='custom'){
          const idx=(Math.floor(c+r*7+flow)%D.stream.length+D.stream.length)%D.stream.length;
          ch=D.stream[idx];
          if(b<0.14&&ch===' ')ch='·';
        }else{
          ch=D.ramp[Math.min(D.ramp.length-1,Math.round(b*(D.ramp.length-1)))];
        }
      }
      if(ch===' ') continue;
      if(D.invert){
        const k=Math.round(lerp(20,210,clamp(1-b*0.85)));
        ctx.fillStyle = D.theme.isPhotoColor ? 'rgb('+Math.round(D.rgb[i*3]*0.8)+','+Math.round(D.rgb[i*3+1]*0.8)+','+Math.round(D.rgb[i*3+2]*0.8)+')' : 'rgb('+k+','+k+','+k+')';
      }else if(D.theme.isPhotoColor){
        const g=0.52+0.85*Math.pow(b,0.72)+boost*0.5;
        ctx.fillStyle='rgb('+Math.min(255,Math.round(D.rgb[i*3]*g))+','+Math.min(255,Math.round(D.rgb[i*3+1]*g))+','+Math.min(255,Math.round(D.rgb[i*3+2]*g))+')';
      }else{
        const nb=clamp(b+boost*0.4);
        const rr=nb<0.6?lerp(D.theme.mid[0]*0.5,D.theme.fg[0],nb/0.6):lerp(D.theme.fg[0],D.theme.highlight[0],(nb-0.6)/0.4);
        const gg=nb<0.6?lerp(D.theme.mid[1]*0.5,D.theme.fg[1],nb/0.6):lerp(D.theme.fg[1],D.theme.highlight[1],(nb-0.6)/0.4);
        const bb=nb<0.6?lerp(D.theme.mid[2]*0.5,D.theme.fg[2],nb/0.6):lerp(D.theme.fg[2],D.theme.highlight[2],(nb-0.6)/0.4);
        ctx.fillStyle='rgb('+Math.round(lerp(rr,255,boost*0.7))+','+Math.round(lerp(gg,255,boost*0.7))+','+Math.round(lerp(bb,255,boost*0.7))+')';
      }
      ctx.fillText(ch,x,y);
    }
  }
  if(D.caption||D.subtext){
    const cs=Math.max(16,Math.min(42,Math.round(gridW*0.042)));
    const cy=padY+gridH+Math.round(capH*0.42);
    if(D.caption){ctx.font='italic 500 '+cs+'px Georgia,serif';ctx.fillStyle=D.invert?'rgba(24,24,27,0.9)':'rgba('+D.theme.highlight.join(',')+',0.94)';ctx.fillText(D.caption,W/2,cy);}
    if(D.subtext){ctx.font='400 '+Math.max(11,Math.round(cs*0.42))+'px ui-monospace,monospace';ctx.fillStyle=D.invert?'rgba(63,63,70,0.68)':'rgba(161,161,170,0.78)';ctx.fillText(D.subtext,W/2,D.caption?cy+cs*0.82:cy);}
  }
  ctx.restore();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
</script>
</body>
</html>`;
}
