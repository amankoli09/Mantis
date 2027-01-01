'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useLenis } from 'lenis/react';
import styles from './page.module.css';
import RoutePreview from '../components/RoutePreview';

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
  'ASP.NET Core',
  'Laravel',
  'Rails',
  'OpenAPI',
];

function TerminalStatement() {
  const [paused, setPaused] = useState(false);

  return (
    <section id="terminal-workflow" className={styles.promise} data-paused={paused}>
      <div className={styles.promiseContent} data-reveal>
        <p className={styles.promiseLabel}>From source code to confidence</p>
        <p className={styles.promiseCopy}>
          <span className={styles.promiseLead} aria-hidden="true">→</span>{' '}
          We help developers see their APIs clearly.{' '}
          <span className={styles.promiseAccent}>
            Map every <span className={styles.promiseEnding}>route <span className={styles.promiseSymbol} aria-hidden="true">↗</span></span>
          </span>
          ,{' '}
          <span className={styles.promiseAccent}>
            test the <span className={styles.promiseEnding}>edges <span className={styles.promiseSymbol} aria-hidden="true">⌁</span></span>
          </span>
          , and{' '}
          <span className={styles.promiseAccent}>
            follow the <span className={styles.promiseEnding}>evidence <span className={styles.promiseSymbol} aria-hidden="true">⌘</span></span>
          </span>{' '}
          so you can{' '}
          <span className={styles.promiseAccent}>
            ship with <span className={styles.promiseEnding}>confidence <span className={styles.promiseSymbol} aria-hidden="true">↗</span></span>
          </span>
          . That’s Mantis.
        </p>
        <button
          type="button"
          className={styles.promiseControl}
          onClick={() => setPaused(!paused)}
        >
          {paused ? 'Resume animation' : 'Pause animation'}
        </button>
      </div>
    </section>
  );
}

function ProjectPlanes() {
  return (
    <div className={`${styles.planes} ${styles.smallPlanes}`} aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <i key={i} style={{ '--i': i } as React.CSSProperties} />
      ))}
    </div>
  );
}

export default function HomePage() {
  const root = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(0);
  const [copied, setCopied] = useState(false);
  const [installCopied, setInstallCopied] = useState(false);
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
      <div className={styles.topArea}>
        <header className={styles.header}>
          <a href="/" aria-label="Mantis homepage" className={styles.brand}>
            <img src="/assets/logos/mantislogo.png" width="531" height="196" alt="Mantis" />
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
          <a className={styles.headerAction} href="#install">
            Get Mantis <span aria-hidden="true">↗</span>
          </a>
        </header>
        <section className={styles.hero} aria-labelledby="hero-heading">
          <img
            className={styles.heroLandscape}
            src="/assets/mantis-hero-landscape.webp"
            width="1672"
            height="941"
            alt=""
            fetchPriority="high"
          />
          <div className={styles.heroContent}>
            <h1 id="hero-heading" aria-label="Discover and test your API">
              <span className={styles.heroIntro} aria-hidden="true">Discover your API.</span>
              <span className={styles.heroFinal} aria-hidden="true">Discover &amp; test your API.</span>
            </h1>
            <p className={styles.heroDescription}>
              Find routes in your code or OpenAPI spec, then test them from your terminal.
            </p>
            <a className={styles.heroAction} href="#install">
              Get started <span aria-hidden="true">↓</span>
            </a>
          </div>
        </section>
        <section id="install" className={styles.install} aria-labelledby="install-heading">
          <div>
            <span className={styles.installEyebrow}>AVAILABLE ON NPM · PUBLIC ALPHA</span>
            <h2 id="install-heading">Bring Mantis to your backend.</h2>
            <p>Install in your project directory. Requires Node.js 20 or newer.</p>
          </div>
          <div className={styles.installActions}>
            <div className={styles.installCommand}>
              <code>npm install --save-dev @mantis-dev/mantis@alpha</code>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText('npm install --save-dev @mantis-dev/mantis@alpha');
                    setInstallCopied(true);
                    window.setTimeout(() => setInstallCopied(false), 1800);
                  } catch {
                    setInstallCopied(false);
                  }
                }}
                aria-label="Copy npm install command"
              >
                {installCopied ? 'Copied ✓' : 'Copy ↗'}
              </button>
            </div>
            <span role="status" className={styles.installStatus}>
              {installCopied ? 'Install command copied.' : 'Next, follow the installation guide to scan, test and open the terminal UI.'}
            </span>
            <div className={styles.installLinks}>
              <a href="https://www.npmjs.com/package/@mantis-dev/mantis" target="_blank" rel="noreferrer">View package on npm ↗</a>
              <a href="/docs/installation.html">Installation guide ↗</a>
              <a href="/docs/openapi.html">OpenAPI guide ↗</a>
              <a href="/docs/index.html">Read the quick start ↗</a>
            </div>
          </div>
        </section>
        <section className={styles.frameworks} aria-label="Framework ecosystem">
          <p>Frameworks and specifications</p>
          <div>
            {frameworks.map((name, i) => (
              <a href={name === 'OpenAPI' ? '/docs/openapi.html' : '/docs/index.html'} key={name} className={styles[`framework${i}`]}>
                {name}
              </a>
            ))}
          </div>
          <span className={styles.frameworkNote}>
            Source coverage varies by framework. Use OpenAPI for any backend with a supported specification.
          </span>
        </section>
        <TerminalStatement />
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
        <RoutePreview />
        <div className={styles.showcaseGrid}>
          <article className={`${styles.project} ${styles.projectOne}`} data-reveal>
            <div className={`${styles.projectArt} ${styles.discoveryArt}`}>
              <ProjectPlanes />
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
              <ProjectPlanes />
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
              <ProjectPlanes />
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
              <ProjectPlanes />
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
          <h2>
            Run your first API scan.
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
      <footer id="footer" className={styles.footer}>
        <div className={styles.footerCard}>
          <div className={styles.footerTop}>
            <div className={styles.footerBrand}>
              <img src="/mantis-favicon.png" alt="" width="40" height="40" />
              <span>Mantis</span>
            </div>
            <nav className={styles.footerNav} aria-label="Footer">
              <div>
                <h3>Explore</h3>
                <a href="#install">Get started</a>
                <a href="#inside">How it works</a>
              </div>
              <div>
                <h3>Docs</h3>
                <a href="/docs/index.html">Quick start</a>
                <a href="/docs/openapi.html">OpenAPI guide</a>
                <a href="/docs/cli-reference.html">CLI reference</a>
              </div>
              <div>
                <h3>Project</h3>
                <a href="https://github.com/amankoli09/Mantis">GitHub ↗</a>
                <a href="https://www.npmjs.com/package/@mantis-dev/mantis">npm ↗</a>
              </div>
            </nav>
          </div>
          <div className={styles.footerBottom}>
            <span>© {new Date().getFullYear()} Mantis</span>
            <a href="#experiment-nav">Back to top ↑</a>
          </div>
        </div>
      </footer>
    </main>
  );
}
