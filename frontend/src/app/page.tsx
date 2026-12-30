'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useLenis } from 'lenis/react';
import styles from './page.module.css';

const capabilities = [
  {
    title: 'SOURCE DISCOVERY',
    color: 'peach',
    description:
      'Turn your source into an API map. Discover routes, parameters, schemas, and middleware, with file and line evidence for every endpoint.',
    command: 'npx --no-install mantis scan .',
    link: '/docs/how-scanning-works.html',
  },
  {
    title: 'SAFE CONTRACT TESTING',
    color: 'mint',
    description:
      'Explore missing fields, incorrect types, and boundary values. Preview the plan first, then test your running backend with read-only effects by default.',
    command: 'npx --no-install mantis test . --dry-run',
    link: '/docs/safety-model.html',
  },
  {
    title: 'AUTHENTICATION & EXPOSURE',
    color: 'violet',
    description:
      'Follow authentication evidence through your middleware. Find endpoints that deserve a closer look before your next release.',
    command: 'npx --no-install mantis audit .',
    link: '/docs/cli-reference.html',
  },
  {
    title: 'REGRESSION & REPORTING',
    color: 'rose',
    description:
      'Keep the findings that matter. Record sessions, replay regression pins, compare API changes, and share clear reports with your team.',
    command: 'npx --no-install mantis report --html',
    link: '/docs/findings-and-rules.html',
  },
];
const frameworks = [
  'Express',
  'Fastify',
  'Hono',
  'Koa',
  'NestJS',
  'Next.js',
  'FastAPI',
  'Flask',
  'Django',
  'Spring / Go',
];

const installSteps = [
  { title: 'Install in your backend folder', command: 'npm install --save-dev @mantis-dev/mantis@alpha' },
  { title: 'Discover your routes', command: 'npx mantis scan .' },
  { title: 'Preview tests against your running API', command: 'npx mantis test . --base-url http://127.0.0.1:3000 --dry-run' },
  { title: 'Run permitted tests', command: 'npx mantis test . --base-url http://127.0.0.1:3000' },
  { title: 'Explore in the terminal UI', command: 'npx mantis ui . --base-url http://127.0.0.1:3000' },
];

function Planes({ small = false }: { small?: boolean }) {
  if (small)
    return (
      <div className={`${styles.planes} ${styles.smallPlanes}`} aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} style={{ '--i': i, '--depth': (i + 1) / 7 } as React.CSSProperties} />
        ))}
      </div>
    );
  const shapes = [
    '0,-150 150,-95 150,257 0,200',
    '218,-200 663,-30 663,451 218,284',
    '737,-180 1422,80 1422,730 737,473',
    '0,-180 377,-37 377,156 0,14',
    '454,-160 877,0 877,327 454,173',
    '950,-200 1165,-118 1165,222 950,141',
    '1250,-170 1672,-10 1672,395 1250,249',
  ];
  return (
    <div className={styles.gradientScene} aria-hidden="true">
      <svg viewBox="0 0 1672 940" preserveAspectRatio="none" className={styles.panelScene}>
        <defs>
          <linearGradient
            id="mantis-atmosphere"
            x1="0"
            y1="230"
            x2="1672"
            y2="250"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#ffdc9f" />
            <stop offset=".28" stopColor="#f7dcd4" />
            <stop offset=".46" stopColor="#c2b4f7" />
            <stop offset=".72" stopColor="#91d6fa" />
            <stop offset="1" stopColor="#69bafa" />
          </linearGradient>
          <linearGradient
            id="mantis-glass"
            x1="0"
            y1="200"
            x2="1672"
            y2="350"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#fff7e8" />
            <stop offset=".35" stopColor="#f4eafb" />
            <stop offset=".7" stopColor="#daf1ff" />
            <stop offset="1" stopColor="#d4e7ff" />
          </linearGradient>
          <linearGradient
            id="mantis-fade"
            x1="0"
            y1="180"
            x2="0"
            y2="940"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#eff3f5" stopOpacity="0" />
            <stop offset=".48" stopColor="#eff3f5" stopOpacity=".25" />
            <stop offset="1" stopColor="#eff3f5" />
          </linearGradient>
        </defs>
        <path fill="url(#mantis-atmosphere)" d="M0 0h1672v940H0z" />
        {shapes.map((points, i) => (
          <polygon
            key={i}
            points={points}
            fill="url(#mantis-glass)"
            fillOpacity={i < 3 ? '.46' : '.64'}
            className={styles.glassPanel}
            style={{ '--depth': (i + 1) / 7, '--i': i } as React.CSSProperties}
          />
        ))}
        <path fill="url(#mantis-fade)" d="M0 0h1672v940H0z" />
      </svg>
    </div>
  );
}

export default function HomePage() {
  const root = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(0);
  const [copied, setCopied] = useState(false);
  const [copiedStep, setCopiedStep] = useState<number | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [menu, setMenu] = useState(false);
  const accordionTimeline = useRef<gsap.core.Timeline | null>(null);
  const accordionReady = useRef(false);
  useLenis(() => ScrollTrigger.update());
  useLayoutEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const media = gsap.matchMedia();
    media.add(
      '(prefers-reduced-motion: no-preference)',
      () => {
        root.current?.querySelectorAll<HTMLElement>('[data-reveal]').forEach((element) => {
          gsap.fromTo(
            element,
            { opacity: 0, y: 28 },
            {
              opacity: 1,
              y: 0,
              duration: 0.75,
              ease: 'power2.out',
              scrollTrigger: { trigger: element, start: 'top 93%', once: true },
            },
          );
        });
        gsap.fromTo(
          root.current!.querySelector('h1'),
          { opacity: 0, y: 18 },
          { opacity: 1, y: 0, duration: 0.85, ease: 'power2.out' },
        );
      },
      root,
    );
    return () => {
      media.revert();
      accordionTimeline.current?.kill();
      accordionReady.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    const wrappers = root.current?.querySelectorAll<HTMLElement>('[data-accordion-body]');
    if (!wrappers) return;
    accordionTimeline.current?.kill();
    const instant =
      !accordionReady.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    accordionReady.current = true;
    const timeline = gsap.timeline({
      onComplete: () => {
        wrappers.forEach((wrapper, index) => {
          if (index === open) gsap.set(wrapper, { height: 'auto' });
        });
        ScrollTrigger.refresh();
      },
    });
    accordionTimeline.current = timeline;
    wrappers.forEach((wrapper, index) => {
      const body = wrapper.firstElementChild as HTMLElement;
      const active = index === open;
      timeline.to(
        wrapper,
        {
          height: active ? body.offsetHeight : 0,
          duration: instant ? 0 : 0.55,
          ease: 'power3.inOut',
          overwrite: true,
        },
        0,
      );
      timeline.to(
        body,
        {
          opacity: active ? 1 : 0,
          y: active ? 0 : 8,
          duration: instant ? 0 : 0.35,
          ease: 'power2.out',
          overwrite: true,
        },
        active && !instant ? 0.12 : 0,
      );
    });
    return () => {
      timeline.kill();
    };
  }, [open]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(capabilities[open].command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  return (
    <main ref={root} className={styles.experiment}>
      <div
        className={styles.topArea}
        onPointerMove={(event) => {
          if (
            event.pointerType === 'touch' ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
          )
            return;
          const area = event.currentTarget.querySelector<HTMLElement>(`.${styles.gradientScene}`);
          if (!area) return;
          const box = area.getBoundingClientRect();
          if (event.clientY > box.bottom) return;
          area.style.setProperty(
            '--pointer-x',
            `${((event.clientX - box.left - box.width / 2) / box.width) * 18}px`,
          );
          area.style.setProperty(
            '--pointer-y',
            `${Math.max(-5, Math.min(5, (event.clientY - box.top - 260) / 55))}px`,
          );
        }}
        onPointerLeave={(event) => {
          const area = event.currentTarget.querySelector<HTMLElement>(`.${styles.gradientScene}`);
          area?.style.setProperty('--pointer-x', '0px');
          area?.style.setProperty('--pointer-y', '0px');
        }}
      >
        <Planes />
        <header className={styles.header}>
          <a href="/" aria-label="Mantis homepage" className={styles.brand}>
            <img src="/assets/logos/mantislogo.png" width="100" height="37" alt="Mantis" />
          </a>
          <button
            className={styles.menuToggle}
            onClick={() => setMenu(!menu)}
            aria-expanded={menu}
            aria-controls="experiment-nav"
          >
            {menu ? 'Close −' : 'Menu +'}
          </button>
          <nav
            id="experiment-nav"
            className={`${styles.navigation} ${menu ? styles.menuOpen : ''}`}
            aria-label="Main navigation"
          >
            <a href="#outcomes" onClick={() => setMenu(false)}>
              Capabilities <span>⌄</span>
            </a>
            <a href="#inside" onClick={() => setMenu(false)}>
              Inside Mantis
            </a>
            <a href="/docs/index.html">
              Documentation <span>↗</span>
            </a>
            <a href="https://github.com/amankoli09/Mantis" target="_blank" rel="noreferrer">
              Open source <span>↗</span>
            </a>
          </nav>
          <a className={styles.darkButton} href="#install">
            Get Mantis ↗
          </a>
        </header>
        <section className={styles.hero}>
          <span className={styles.heroEyebrow}>A CLEARER VIEW OF YOUR BACKEND</span>
          <h1>
            Your code reveals the API.
            <br />
            Mantis tests its limits.
          </h1>
          <div className={styles.heroBottom}>
            <p>
              Discover your endpoints, test the boundaries,
              <br />
              and follow every finding back to the source.
            </p>
            <a
              className={styles.heroArrow}
              href="#outcomes"
              aria-label="Explore Mantis capabilities"
            >
              →
            </a>
            <p>
              All from your code.
              <br />
              All in your terminal.
            </p>
            <div className={styles.heroBadge}>
              <span>
                <i /> ALPHA / OPEN SOURCE
              </span>
              <small>Static first. Safety always.</small>
            </div>
          </div>
        </section>
        <section id="install" className={styles.install} aria-labelledby="install-heading">
          <div>
            <span className={styles.installEyebrow}>AVAILABLE ON NPM · PUBLIC ALPHA</span>
            <h2 id="install-heading">Bring Mantis to your backend.</h2>
            <p>Install in your backend project directory. Requires Node.js 20 or newer.</p>
            <p>Start your API separately before testing or opening the terminal UI. Replace the example URL with your API’s actual address.</p>
          </div>
          <div className={styles.installActions}>
            <ol className={styles.installSteps}>
              {installSteps.map((step, i) => (
                <li key={step.title}>
                  <span className={styles.installStepTitle}>{i + 1}. {step.title}</span>
                  <div className={styles.installCommand}>
                    <code>{step.command}</code>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(step.command);
                          setCopyFailed(false);
                          setCopiedStep(i);
                          window.setTimeout(() => setCopiedStep(current => current === i ? null : current), 1800);
                        } catch {
                          setCopiedStep(null);
                          setCopyFailed(true);
                        }
                      }}
                      aria-label={`Copy command to ${step.title.toLowerCase()}`}
                    >
                      {copiedStep === i ? 'Copied ✓' : 'Copy ↗'}
                    </button>
                  </div>
                </li>
              ))}
            </ol>
            <span role="status" className={styles.installStatus}>
              {copyFailed ? 'Clipboard unavailable. Select and copy the command manually.' : copiedStep !== null ? 'Command copied.' : 'Tests use read-only effects by default. Review the dry run first.'}
            </span>
            <div className={styles.installLinks}>
              <a href="https://www.npmjs.com/package/@mantis-dev/mantis" target="_blank" rel="noreferrer">View package on npm ↗</a>
              <a href="/docs/index.html">Read the quick start ↗</a>
              <a href="/docs/cli-reference.html#mantis-test-path">Testing and rerun commands ↗</a>
              <a href="/docs/cli-reference.html#mantis-ui-path">Terminal UI guide ↗</a>
            </div>
          </div>
        </section>
        <section className={styles.frameworks} aria-label="Framework ecosystem">
          <p>A SHARED API MODEL. A GROWING FRAMEWORK ECOSYSTEM.</p>
          <div>
            {frameworks.map((name, i) => (
              <a href="/docs/index.html" key={name} className={styles[`framework${i}`]}>
                {name}
              </a>
            ))}
          </div>
          <span className={styles.frameworkNote}>
            Express is our launch focus. Additional adapters are in development.
          </span>
        </section>
        <section className={styles.promise}>
          <span className={styles.statementLabel}>FROM SOURCE CODE TO CONFIDENCE</span>
          <p data-reveal>
            <span className={styles.statementArrow}>→</span> We help developers see their APIs
            clearly.{' '}
            <span className={styles.mintText}>
              Map every route <b aria-hidden="true">↗</b>
            </span>
            ,{' '}
            <span className={styles.peachText}>
              test the edges <b aria-hidden="true">⌁</b>
            </span>
            , and{' '}
            <span className={styles.violetText}>
              follow the evidence <b aria-hidden="true">⌘</b>
            </span>{' '}
            so you can{' '}
            <span className={styles.roseText}>
              ship with confidence <b aria-hidden="true">↗</b>
            </span>
            . That’s Mantis.
          </p>
        </section>
      </div>
      <section className={styles.outcomes} id="outcomes">
        <div className={styles.sectionHeading}>
          <h2 data-reveal>
            See your API.
            <br />
            From every angle.
          </h2>
          <span>WHAT MANTIS DOES</span>
        </div>
        <div className={styles.accordion}>
          {capabilities.map((item, i) => (
            <article
              className={`${styles.capability} ${styles[item.color]} ${open === i ? styles.expanded : ''}`}
              key={item.title}
            >
              <button
                className={styles.capabilityToggle}
                aria-expanded={open === i}
                aria-controls={`capability-${i}`}
                onClick={() => {
                  setOpen(i);
                  setCopied(false);
                }}
              >
                <span className={styles.number}>0{i + 1}</span>
                <span className={styles.rowArrow}>→</span>
                {item.title}
                <span className={styles.plus}>{open === i ? '−' : '+'}</span>
              </button>
              <div
                id={`capability-${i}`}
                className={styles.accordionBodyWrap}
                data-accordion-body
                inert={open !== i}
                aria-hidden={open !== i}
                style={{ height: i === 0 ? 'auto' : 0 }}
              >
                <div className={styles.capabilityBody}>
                  <div>
                    <p>{item.description}</p>
                    <div className={styles.command}>
                      <code>{item.command}</code>
                      <button onClick={copy} aria-label="Copy example command">
                        {copied ? 'Copied ✓' : 'Copy ↗'}
                      </button>
                    </div>
                    <small>After installing Mantis · copy and run in your backend</small>
                  </div>
                  <a href={item.link} aria-label={`Read about ${item.title.toLowerCase()}`}>
                    ↗
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
      <section className={styles.showcase} id="inside">
        <div className={styles.sectionHeading}>
          <h2 data-reveal>
            A little command.
            <br />A bigger picture.
          </h2>
          <div>
            <p>
              From the first scan to your next release.
              <br />
              Explore the tools behind a safer API.
            </p>
            <a href="/docs/index.html" className={styles.darkButton}>
              Explore the docs ↗
            </a>
          </div>
        </div>
        <div className={styles.showcaseGrid}>
          <article className={`${styles.project} ${styles.projectOne}`} data-reveal>
            <div className={`${styles.projectArt} ${styles.discoveryArt}`}>
              <Planes small />
              <div className={styles.endpointMap}>
                <div>
                  <span>✳</span> API MODEL <small>source → clarity</small>
                </div>
                {['GET    /users', 'POST   /users', 'GET    /users/:id'].map((line, i) => (
                  <p key={line}>
                    <code>{line}</code>
                    <span>{['read', 'write', 'read'][i]}</span>
                  </p>
                ))}
                <footer>
                  routes.ts <span>↗ source evidence</span>
                </footer>
              </div>
            </div>
            <h3>
              → A map of your backend,
              <br />
              <strong>built from the source.</strong>
            </h3>
            <a href="/docs/how-scanning-works.html">STATIC DISCOVERY ↗</a>
          </article>
          <article className={`${styles.project} ${styles.projectTwo}`} data-reveal>
            <div className={`${styles.projectArt} ${styles.testingArt}`}>
              <Planes small />
              <div className={styles.testCard}>
                <div className={styles.miniHeader}>
                  <span>mantis / test plan</span>
                  <i>LOCAL</i>
                </div>
                <h4>
                  Explore the
                  <br />
                  unexpected.
                </h4>
                <div className={styles.testRows}>
                  {['Valid baseline', 'Missing fields', 'Wrong types', 'Boundary values'].map(
                    (text) => (
                      <p key={text}>
                        <span>✓</span>
                        {text}
                        <small>planned</small>
                      </p>
                    ),
                  )}
                </div>
                <div className={styles.testFooter}>
                  0 HTTP requests sent <span>↗</span>
                </div>
              </div>
              <div className={styles.floatingLabel}>⌁ SAFE BY DEFAULT</div>
            </div>
            <h3>
              → Test a little further.
              <br />
              <strong>Keep safety at the center.</strong>
            </h3>
            <a href="/docs/safety-model.html">CONTRACT TESTING ↗</a>
          </article>
          <article className={`${styles.project} ${styles.projectThree}`} data-reveal>
            <div className={`${styles.projectArt} ${styles.evidenceArt}`}>
              <Planes small />
              <div className={styles.findingCard}>
                <span className={styles.findingTag}>REVIEW FINDING</span>
                <h4>Follow the evidence.</h4>
                <p>Stack trace in response</p>
                <pre>
                  GET /api/users
                  <br /> ↳ response.body
                  <br /> ↳ src/routes.ts:42
                </pre>
                <footer>
                  <span>source linked</span>
                  <b>↗</b>
                </footer>
              </div>
            </div>
            <h3>
              → Every finding, with context.
              <br />
              <strong>Get straight to the line that matters.</strong>
            </h3>
            <a href="/docs/findings-and-rules.html">EVIDENCE & REPORTS ↗</a>
          </article>
          <article className={`${styles.project} ${styles.projectFour}`} data-reveal>
            <div className={`${styles.projectArt} ${styles.regressionArt}`}>
              <Planes small />
              <div className={styles.pinDiagram}>
                <span>baseline</span>
                <i>↓</i>
                <b>⌘</b>
                <i>↓</i>
                <span>your next release</span>
              </div>
            </div>
            <h3>
              → Keep your progress.
              <br />
              <strong>Make fixes part of your workflow.</strong>
            </h3>
            <a href="/docs/cli-reference.html">REGRESSION PINS ↗</a>
          </article>
        </div>
      </section>
      <section className={styles.finalCta}>
        <div>
          <span>YOUR NEXT STEP STARTS AT THE SOURCE.</span>
          <h2>
            Make room
            <br />
            for better APIs.
          </h2>
        </div>
        <a
          href="https://www.npmjs.com/package/@mantis-dev/mantis"
          className={styles.darkButton}
          target="_blank"
          rel="noreferrer"
        >
          Get Mantis on npm ↗
        </a>
      </section>
      <footer className={styles.footer}>
        <img src="/assets/logos/mantislogo.png" alt="Mantis" width="85" height="32" />
        <span>STATIC FIRST. SAFETY ALWAYS.</span>
        <div>
          <a href="https://github.com/amankoli09/Mantis" target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
          <a href="/docs/index.html">Documentation ↗</a>
        </div>
      </footer>
    </main>
  );
}
