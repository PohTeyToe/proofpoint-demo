import { useEffect, useRef } from 'react';
import { LINKS, loadResults } from './lib/data.ts';
import { VIEWS, href, useRoute } from './lib/route.ts';
import { Workspace } from './views/Workspace.tsx';
import { Scoreboard } from './views/Scoreboard.tsx';
import { Prompts } from './views/Prompts.tsx';
import { Monitoring } from './views/Monitoring.tsx';
import { Guide } from './views/Guide.tsx';

export function App() {
  const route = useRoute();
  const main = useRef<HTMLElement>(null);
  const lastView = useRef(route.view);

  useEffect(() => {
    // Saved verdicts for the account picker; fetched once the first screen is up.
    const t = setTimeout(() => void loadResults(), 1500);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (lastView.current !== route.view) {
      window.scrollTo({ top: 0 });
      main.current?.focus({ preventScroll: true });
      lastView.current = route.view;
    }
    const label = VIEWS.find((v) => v.id === route.view)?.label;
    document.title = route.view === 'check' ? 'Health check analysis, graded live' : `${label} · Health check analysis`;
  }, [route.view]);

  return (
    <div className={`shell view-${route.view}`}>
      <header className="topbar">
        <a className="brand" href={href({ view: 'check' })}>
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
          </span>
          Health check analysis
        </a>
        <nav className="nav" aria-label="Pages">
          {VIEWS.map((v) => (
            <a key={v.id} href={`#/${v.id}`} aria-current={route.view === v.id ? 'page' : undefined}>
              {v.label}
            </a>
          ))}
        </nav>
        <p className="topbar-note">
          By Abdallah Safi for <a href={LINKS.posting}>R15131</a> · <a href={LINKS.repo}>Code</a> · <a href={LINKS.linkedin}>LinkedIn</a>
        </p>
      </header>
      <main ref={main} tabIndex={-1} className={`main main-${route.view}`}>
        {route.view === 'check' && <Workspace route={route} />}
        {route.view === 'scoreboard' && <Scoreboard route={route} />}
        {route.view === 'prompts' && <Prompts />}
        {route.view === 'monitoring' && <Monitoring />}
        {route.view === 'guide' && <Guide />}
      </main>
    </div>
  );
}
