'use client';
import { useEffect, useRef, useState } from 'react';
import LivingGarden from '@/components/LivingGarden';

export default function HomePage() {
  const root = useRef<HTMLElement>(null);
  const [framework, setFramework] = useState('Express');
  const [menu, setMenu] = useState(false);
  const [selected, setSelected] = useState(0);
  const [copied, setCopied] = useState(false);
  const commands = ['npx mantis scan .', 'npx mantis test . --dry-run --base-url http://localhost:3000', 'npx mantis audit .'];
  useEffect(() => {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) entry.target.classList.add('entered'); }), { threshold: .1 });
    root.current?.querySelectorAll('.enter').forEach(el => observer.observe(el));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const scroll = () => {
      if (reduced.matches) return;
      const art = root.current?.querySelector<HTMLElement>('.closing-art');
      if (art) { const box = art.getBoundingClientRect(); art.style.backgroundPositionY = `${50 + (box.top / window.innerHeight - .5) * 15}%`; }
    };
    const move = (event: PointerEvent) => {
      if (reduced.matches || event.pointerType === 'touch') return;
      const panel = (event.target as HTMLElement).closest<HTMLElement>('.feature-grid article, .command-panel');
      if (!panel) return;
      const box = panel.getBoundingClientRect();
      panel.style.setProperty('--tilt-x', `${-(event.clientY - box.top - box.height / 2) / 70}deg`);
      panel.style.setProperty('--tilt-y', `${(event.clientX - box.left - box.width / 2) / 70}deg`);
    };
    const reset = () => root.current?.querySelectorAll<HTMLElement>('.feature-grid article, .command-panel').forEach(el => { el.style.setProperty('--tilt-x', '0deg'); el.style.setProperty('--tilt-y', '0deg'); });
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerout', reset);
    window.addEventListener('scroll', scroll, { passive: true });
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', escape);
    return () => { observer.disconnect(); window.removeEventListener('keydown', escape); window.removeEventListener('pointermove', move); window.removeEventListener('pointerout', reset); window.removeEventListener('scroll', scroll); };
  }, []);
  const copy = async () => { try { await navigator.clipboard.writeText(commands[selected]); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); } };
  return <main ref={root} className="garden-page">
    <header className="nav-zone"><nav className="floating-nav" aria-label="Main navigation"><a href="#" className="garden-brand"><img src="/assets/logos/mantislogo.png" alt="Mantis" width="108" height="40" /></a><div className="product-menu"><button onClick={() => setMenu(!menu)} aria-expanded={menu} aria-controls="product-dropdown">Product <span>⌄</span></button>{menu && <div id="product-dropdown" className="dropdown">{['Discover your API', 'Test your endpoints', 'Audit exposure'].map((label, i) => <a href="#try" key={label} onClick={() => { setSelected(i); setMenu(false); }}>{label}<span>↗</span></a>)}</div>}</div><a href="/docs/">Docs</a><a href="#workflow" className="desktop-link">How it works</a><a href="#ecosystem" className="desktop-link">Frameworks</a><a className="nav-outline" href="https://github.com/amankoli09/Mantis" target="_blank" rel="noreferrer">GitHub</a><a className="nav-white" href="#try">Get started</a></nav></header>
    <section aria-label="Mantis introduction"><LivingGarden /><div className="hero-caption"><h1>A place to understand,<br />then trust your API.</h1><div className="framework-trust"><p>Built for your backend</p><div className="framework-wordmarks"><span className="express">express</span><span className="fastify">ϟ Fastify</span><span className="hono">♨ Hono</span><span className="next">NEXT.js</span><span className="python">FastAPI</span></div></div></div></section>
    <section id="workflow" className="garden-section enter"><div className="section-top"><span className="eyebrow">MEET MANTIS</span><p>Good software starts with understanding.<br />Let your source code show you the way.</p></div><h2>Your code.<br />The whole picture.</h2><div className="feature-grid">{[{title:'Discover what’s there.',body:'Map endpoints, parameters, and middleware straight from your backend source. No specification required.',code:'GET    /api/users\nPOST   /api/users\nGET    /api/users/:id',tag:'01 — DISCOVER'},{title:'Explore the edges.',body:'Generate boundary and type tests from your API model. Preview the plan, then test safely against your running service.',code:'✓ valid baseline\n✓ missing fields\n↳ mutations skipped',tag:'02 — TEST'},{title:'See what matters.',body:'Follow findings back to the source. Review authentication evidence, inspect responses, and keep regressions in check.',code:'finding → endpoint\n        → src/routes.ts\n        → line 42',tag:'03 — UNDERSTAND'}].map((item, i) => <article className="enter" key={item.tag}><span className="eyebrow">{item.tag}</span><pre aria-label={item.code}>{item.code.split('\n').map((line, index) => <span className="code-row" style={{ animationDelay: `${index * 220 + 150}ms` }} key={line}>{line}</span>)}</pre><h3>{item.title}</h3><p>{item.body}</p><a className="feature-action" href="#try" onClick={() => { setSelected(i); setCopied(false); }}>Try {['discovery', 'test planning', 'the audit'][i]} <span>↗</span></a></article>)}</div></section>
    <section id="try" className="garden-section try-section enter"><div><span className="eyebrow">A SMALL COMMAND. A CLEARER VIEW.</span><h2>Start with<br />your source.</h2><p>Choose a command. See what Mantis can do.<br />The npm release is coming soon.</p><a className="underlined" href="/docs/">Read the setup guide ↗</a></div><div className="command-panel"><div className="command-tabs" role="group" aria-label="Choose command">{['Discover', 'Test', 'Audit'].map((label, i) => <button key={label} className={selected === i ? 'selected' : ''} onClick={() => {setSelected(i); setCopied(false);}}>{label}</button>)}</div><div key={selected} className="command-body"><span className="terminal-label">~/your-backend</span><code><span>$ </span>{commands[selected]}</code><p>{['Read your code. Map the endpoints.','Preview your test plan. Zero HTTP requests.','Review authentication and exposure evidence.'][selected]}</p><button className="copy-button" onClick={copy}>{copied ? 'Copied ✓' : 'Copy command ↗'}</button></div><div className="preview-note" aria-live="polite">{copied ? 'Command copied to clipboard.' : 'Preview commands for the upcoming npm release.'}</div></div></section>
    <section id="ecosystem" className="garden-section ecosystem-section enter"><span className="eyebrow">ROOM TO GROW</span><h2>Many frameworks.<br />One shared understanding.</h2><p>Express is our launch focus. Our growing adapter ecosystem brings<br />more backends into the same API model.</p><div className="framework-tags">{['Express', 'Fastify', 'Hono', 'Koa', 'NestJS', 'Next.js', 'FastAPI', 'Flask', 'Django', 'Spring', 'Go'].map(name => <button key={name} aria-pressed={framework === name} onClick={() => setFramework(name)}>{name}</button>)}</div><p className="framework-detail" key={framework} aria-live="polite">{framework === 'Express' ? 'Express · Our launch focus. Static route, schema, and middleware analysis.' : `${framework} · Adapter implemented in the growing Mantis ecosystem.`}</p></section>
    <section className="garden-closing enter"><div><span className="eyebrow">LET GOOD THINGS GROW.</span><h2>Build with<br />a little more clarity.</h2><a className="dark-button" href="https://github.com/amankoli09/Mantis" target="_blank" rel="noreferrer">Explore Mantis on GitHub ↗</a></div><div className="closing-art" role="img" aria-label="Detail of the sunlit garden" /></section>
    <footer><a className="garden-brand" href="#"><img src="/assets/logos/mantislogo.png" alt="Mantis" width="108" height="40" /></a><span>Static first. Safety always.</span><div><a href="/docs/">Documentation</a><a href="https://github.com/amankoli09/Mantis">GitHub ↗</a><span>MIT License</span></div></footer>
  </main>;
}
