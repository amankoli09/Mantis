'use client';

import { useState } from 'react';
import styles from '../app/page.module.css';

const routes = [
  { method: 'GET', path: '/api/users', effect: 'read', source: 'src/routes/users.ts:18', auth: 'Bearer', params: ['query limit · optional'], response: '200 · User list' },
  { method: 'GET', path: '/api/users/:id', effect: 'read', source: 'src/routes/users.ts:32', auth: 'Bearer', params: ['path id · required'], response: '200 · User', },
  { method: 'POST', path: '/api/users', effect: 'write', source: 'src/routes/users.ts:46', auth: 'Bearer', params: ['body name · required'], response: '201 · Created' },
];

const tabs = ['Overview', 'Request', 'Evidence', 'Results'] as const;

export default function RoutePreview() {
  const [selected, setSelected] = useState(0);
  const [tab, setTab] = useState(0);
  const route = routes[selected];

  function navigate(delta: number) {
    setSelected(index => (index + delta + routes.length) % routes.length);
  }

  return (
    <section className={styles.productPreview} aria-labelledby="preview-heading">
      <div className={styles.previewIntro}>
        <span className={styles.previewEyebrow}>MANTIS / TERMINAL EXPLORER</span>
        <h2 id="preview-heading">Meet your routes<br />in the terminal.</h2>
        <p>Navigate the API map, inspect requests and trace evidence back to its source. Try the interactive preview.</p>
        <a href="/docs/installation.html#open-the-terminal-ui">Read the UI guide ↗</a>
      </div>
      <div className={styles.terminalPreview} aria-label="Interactive example of the Mantis terminal UI">
        <div className={styles.terminalChrome}>
          <span className={styles.terminalDots} aria-hidden="true"><i /><i /><i /></span>
          <span>mantis ui .</span>
          <span className={styles.demoBadge}>DEMO</span>
        </div>
        <div className={styles.terminalScreen}>
          <div className={styles.terminalTitle}>
            <strong>▸ Routes explorer</strong><span>{routes.length} routes · scanned</span>
          </div>
          <div className={styles.terminalColumns}>
            <div className={styles.routeList} aria-label="Example routes">
              <span className={styles.terminalLabel}>ROUTES</span>
              {routes.map((item, index) => (
                <button key={item.method + item.path} type="button" aria-pressed={selected === index}
                  className={selected === index ? styles.routeActive : ''}
                  onClick={() => setSelected(index)}>
                  <span className={item.method === 'GET' ? styles.getMethod : styles.postMethod}>{item.method}</span>
                  <span>{item.path}</span>
                </button>
              ))}
              <div className={styles.previewNav}>
                <button type="button" onClick={() => navigate(-1)} aria-label="Previous route">↑</button>
                <button type="button" onClick={() => navigate(1)} aria-label="Next route">↓</button>
                <span>Select route</span>
              </div>
            </div>
            <div className={styles.routeDetail}>
              <div className={styles.detailTabs} aria-label="Route details">
                {tabs.map((name, index) => (
                  <button type="button" key={name} aria-pressed={tab === index}
                    className={tab === index ? styles.tabActive : ''} onClick={() => setTab(index)}>{name}</button>
                ))}
              </div>
              <div className={styles.detailContent} aria-live="polite">
                <strong>{route.method} {route.path}</strong>
                {tab === 0 && <><p>Effect <b>{route.effect}</b></p><p>Auth <b>{route.auth}</b></p><p>Source <b>{route.source}</b></p></>}
                {tab === 1 && <><p className={styles.detailCaption}>PARAMETERS</p>{route.params.map(param => <p key={param}>{param}</p>)}<p>Response <b>{route.response}</b></p></>}
                {tab === 2 && <><p className={styles.detailCaption}>SOURCE EVIDENCE</p><p><b>{route.source}</b></p><p>Confidence <b>confirmed</b></p><p>Auth <b>{route.auth}</b></p></>}
                {tab === 3 && <><p className={styles.detailCaption}>RUN RESULTS</p><p>No test run yet.</p><p>Preview the test plan before sending requests.</p></>}
              </div>
            </div>
          </div>
          <div className={styles.terminalFoot}>Illustrative preview <span>·</span> No requests sent</div>
        </div>
      </div>
    </section>
  );
}
