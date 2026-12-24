'use client';

import { useEffect, useRef, useState } from 'react';
import GardenButterflies from './GardenButterflies';

const vertex = `
attribute vec2 position;
varying vec2 uv;
void main() { uv = position * .5 + .5; gl_Position = vec4(position, 0., 1.); }
`;
const fragment = `
precision mediump float;
uniform sampler2D garden;
uniform float time;
uniform vec2 viewport;
uniform float imageAspect;
varying vec2 uv;
float patch(vec2 p, vec2 center, vec2 radius) {
  return 1. - smoothstep(.55, 1., length((p-center)/radius));
}
void main() {
  float aspect = viewport.x / viewport.y;
  vec2 crop = aspect < imageAspect ? vec2(aspect/imageAspect, 1.) : vec2(1., imageAspect/aspect);
  vec2 tex = (uv-.5)*crop+.5;
  vec2 p = vec2(tex.x, 1.-tex.y);
  // Localized soft masks keep the architecture, statue and cypresses rigid.
  float canopy = patch(p,vec2(.29,.29),vec2(.17,.26));
  float behind = patch(p,vec2(.36,.57),vec2(.11,.17));
  float shrub = patch(p,vec2(.615,.64),vec2(.065,.13));
  float flowersLeft = patch(p,vec2(.075,.89),vec2(.13,.17));
  float flowersRight = patch(p,vec2(.94,.91),vec2(.12,.15));
  float blossoms = patch(p,vec2(.94,.60),vec2(.065,.12));
  float foliage = max(max(canopy,behind),max(shrub,blossoms));
  float flowers = max(flowersLeft,flowersRight);
  float breeze = sin(time*1.35) * .62 + sin(time*2.1+1.2)*.25;
  float flutter = sin(time*3.2+p.x*32.+p.y*16.);
  vec2 offset = vec2(
    foliage*(breeze*.0035+flutter*.0007) + flowers*(sin(time*1.8+p.x*8.)*.0052),
    foliage*sin(time*1.4+p.x*14.)*.001 + flowers*sin(time*2.3+p.x*12.)*.0017
  );
  vec3 color = texture2D(garden,tex+offset).rgb;
  // A broad, slow wash of warm sunlight, strongest on foliage and flowers.
  float light = (.5+.5*sin(time*.32+p.x*3.-p.y*2.))*.018;
  float sun = patch(p,vec2(.23+.04*sin(time*.15),.12),vec2(.65,.8));
  color += vec3(1.,.79,.38)*light*sun;
  color *= 1. + (foliage+flowers)*sin(time*.7+p.x*12.)*.009;
  gl_FragColor = vec4(color,1.);
}
`;

export default function LivingGarden() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const canvas = ref.current!;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) return;
    let disposed = false, frame = 0, visible = true, last = 0, elapsed = 0;
    const shaders: WebGLShader[] = [];
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source); gl.compileShader(shader); shaders.push(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteProgram(program); shaders.forEach(s => gl.deleteShader(s)); return; }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); shaders.forEach(s => gl.deleteShader(s)); return; }
    gl.useProgram(program);
    const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position'); gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const timeLocation = gl.getUniformLocation(program, 'time');
    const viewport = gl.getUniformLocation(program, 'viewport');
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio, 1.5);
      canvas.width = Math.round(canvas.clientWidth*dpr); canvas.height = Math.round(canvas.clientHeight*dpr);
      gl.viewport(0,0,canvas.width,canvas.height); gl.uniform2f(viewport, canvas.width, canvas.height);
    };
    const image = new Image();
    const draw = (now: number) => {
      if (disposed) return;
      frame = requestAnimationFrame(draw);
      if (document.hidden || !visible || now-last < 33) return;
      elapsed += Math.min((now-(last || now))/1000,.1); last = now;
      gl.uniform1f(timeLocation, reduced.matches ? 0 : elapsed);
      gl.drawArrays(gl.TRIANGLES,0,6);
    };
    const observer = new ResizeObserver(resize); observer.observe(canvas);
    const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }); visibility.observe(canvas);
    const motionChange = () => setReady(!reduced.matches);
    reduced.addEventListener('change',motionChange);
    image.onload = () => {
      if (disposed) return;
      gl.bindTexture(gl.TEXTURE_2D,texture); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
      gl.uniform1f(gl.getUniformLocation(program,'imageAspect'),image.width/image.height);
      resize(); setReady(!reduced.matches); frame = requestAnimationFrame(draw);
    };
    image.src = '/assets/images/garden-hero.png';
    const lost = (event: Event) => { event.preventDefault(); setReady(false); cancelAnimationFrame(frame); };
    canvas.addEventListener('webglcontextlost',lost);
    return () => { disposed = true; cancelAnimationFrame(frame); observer.disconnect(); visibility.disconnect(); reduced.removeEventListener('change',motionChange); canvas.removeEventListener('webglcontextlost',lost); gl.deleteBuffer(buffer); gl.deleteTexture(texture); gl.deleteProgram(program); shaders.forEach(s => gl.deleteShader(s)); };
  }, []);
  return <div className="garden-art living-garden"><img src="/assets/images/garden-hero.png" alt="A sunlit garden with emerald trees, tall cypresses and a classical marble statue surrounded by flowers" fetchPriority="high" /><canvas ref={ref} className={ready ? 'garden-motion ready' : 'garden-motion'} aria-hidden="true" /><GardenButterflies /></div>;
}
