'use client';
import { useEffect, useRef } from 'react';

// Flower coordinates refer to the original artwork, so flight paths follow its mobile crop.
const butterflies = [
  { x: .15, y: .79, phase: .5, color: '#e5ae49' },
  { x: .29, y: .83, phase: 2.2, color: '#fff5d4' },
  { x: .86, y: .75, phase: 4.1, color: '#e9b96b' },
  { x: .94, y: .88, phase: 1.1, color: '#fff4cf' },
  { x: .64, y: .79, phase: 3.4, color: '#efd994' },
];
export default function GardenButterflies() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, last = 0, time = 0, width = 0, height = 0, visible = true;
    const resize = () => {
      width = canvas.clientWidth; height = canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio, 2);
      canvas.width = width*dpr; canvas.height = height*dpr;
      ctx.setTransform(dpr,0,0,dpr,0,0);
    };
    const observer = new ResizeObserver(resize); observer.observe(canvas);
    const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }); visibility.observe(canvas);
    const render = (now: number) => {
      frame = requestAnimationFrame(render);
      const dt = Math.min((now-(last || now))/1000,.05); last = now;
      if (!visible || document.hidden) return;
      ctx.clearRect(0,0,width,height);
      if (reduced.matches) return;
      time += dt;
      const imageAspect = 1860 / 846;
      const artWidth = Math.max(width,height*imageAspect);
      const artHeight = artWidth/imageAspect;
      const cropX = (artWidth-width)/2, cropY = (artHeight-height)/2;
      butterflies.forEach((b,i) => {
        const t = time * (.8 + i*.06) + b.phase;
        // Slower looping flight interspersed with brief hovering near the blooms.
        const orbit = t + Math.sin(t)*.35;
        const x = (b.x + Math.sin(orbit)*.035 + Math.sin(t*2.1)*.008)*artWidth-cropX;
        const y = (b.y - .025 + Math.cos(orbit*.92)*.048 + Math.sin(t*3.3)*.008)*artHeight-cropY;
        const dx = Math.cos(orbit)*.035;
        const size = Math.max(3.6,Math.min(6.8,width/170))*(.86+Math.sin(t*.5)*.12);
        const flap = .22 + Math.abs(Math.sin(time*(18+i)+b.phase))*.78;
        ctx.save(); ctx.translate(x,y); ctx.rotate(Math.sin(t*1.5)*.32 + (dx < 0 ? -.16 : .16));
        ctx.shadowColor = 'rgba(37,42,20,.25)'; ctx.shadowBlur = 2; ctx.shadowOffsetY = 1;
        for (const side of [-1,1]) {
          ctx.save(); ctx.scale(side*flap,1);
          ctx.fillStyle = b.color; ctx.strokeStyle = '#655032'; ctx.lineWidth = .6;
          ctx.beginPath(); ctx.moveTo(0,0);
          ctx.bezierCurveTo(size*.5,-size*1.8,size*1.8,-size*1.3,size*1.15,-size*.1);
          ctx.bezierCurveTo(size*1.4,size*.95,size*.35,size*1.3,0,size*.3);
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.shadowBlur = 0; ctx.fillStyle = '#8a623c';
          ctx.beginPath(); ctx.ellipse(size*.85,-size*.5,size*.15,size*.22,.3,0,Math.PI*2); ctx.fill();
          ctx.restore();
        }
        ctx.shadowBlur = 0; ctx.strokeStyle = '#493e27'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0,-size*.55); ctx.lineTo(0,size*.65); ctx.stroke();
        ctx.lineWidth = .45; ctx.beginPath(); ctx.moveTo(0,-size*.4); ctx.lineTo(-size*.3,-size*.9); ctx.moveTo(0,-size*.4); ctx.lineTo(size*.3,-size*.9); ctx.stroke();
        ctx.restore();
      });
    };
    resize(); frame = requestAnimationFrame(render);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); visibility.disconnect(); };
  }, []);
  return <canvas ref={ref} className="garden-butterflies" aria-hidden="true" />;
}
