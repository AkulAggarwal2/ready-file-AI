import aboutCopy from '../../content/about-copy.json';
import { resources } from '../content';
import { DEMO_MODE } from '../config';
import { QuickExit } from '../safety/QuickExit';
import { Resources } from '../safety/Resources';
import { AppStateProvider } from '../state/AppStateProvider';
import { ThemeToggle } from '../ui/ThemeToggle';

const about = aboutCopy;

// Same rule as the app's advocate panel: an unfinished entry never reaches a real reader.
const isPlaceholder = (text: string) => text.trim().startsWith('TODO');
const contacts = resources.filter(
  (r) => DEMO_MODE || !(isPlaceholder(r.contact) || isPlaceholder(r.description)),
);

function Paragraphs({ items }: { items?: string[] }) {
  return <>{items?.map((text) => <p key={text}>{text}</p>)}</>;
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="about-list">
      {items.map((text) => (
        <li key={text}>{text}</li>
      ))}
    </ul>
  );
}

/**
 * What ReadyFile is and why it matters, for advocates, teachers, judges and
 * anyone else who wants to know before using it. It stores nothing. Quick exit
 * stays on it because a petitioner could land here too.
 */
export function AboutPage() {
  const { what, why, does, forms, help, built } = about.sections;

  return (
    <AppStateProvider>
      <a className="skip-link" href="#about-main">
        {about.skipLink}
      </a>
      <header className="site-header">
        <div className="header-row about-wide">
          <span className="brand">{about.brand}</span>
          <div className="header-actions">
            <ThemeToggle />
            <QuickExit />
          </div>
        </div>
        <div className="about-wide about-resources">
          <Resources />
        </div>
      </header>

      <main id="about-main" className="content about-wide" tabIndex={-1}>
        <section className="about-hero" aria-labelledby="about-title">
          <p className="eyebrow">{about.eyebrow}</p>
          <h1 id="about-title">{about.heading}</h1>
          <p className="about-lead">{about.lead}</p>
          <p>
            <a className="btn btn-primary about-cta" href="index.html">
              {about.start}
            </a>
          </p>
          <p className="hint">{about.startNote}</p>
        </section>

        <nav aria-label={about.toc} className="about-toc">
          <ul>
            {Object.values(about.sections).map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.heading}</a>
              </li>
            ))}
          </ul>
        </nav>

        <section id="what" aria-labelledby="what-h">
          <h2 id="what-h">{what.heading}</h2>
          <Paragraphs items={what.paragraphs} />
        </section>

        <section id="why" aria-labelledby="why-h">
          <h2 id="why-h">{why.heading}</h2>
          <Paragraphs items={why.paragraphs} />
          <div className="callout about-example">
            <h3>{why.exampleHeading}</h3>
            <p className="hint">{why.exampleNote}</p>
            <Paragraphs items={why.example} />
          </div>
        </section>

        <section id="does" aria-labelledby="does-h">
          <h2 id="does-h">{does.heading}</h2>
          <div className="about-columns">
            <div className="card">
              <h3>{does.doesHeading}</h3>
              <List items={does.does} />
            </div>
            <div className="card">
              <h3>{does.doesNotHeading}</h3>
              <List items={does.doesNot} />
            </div>
          </div>
        </section>

        <section id="forms" aria-labelledby="forms-h">
          <h2 id="forms-h">{forms.heading}</h2>
          <Paragraphs items={forms.paragraphs} />
        </section>

        <section id="help" aria-labelledby="help-h">
          <h2 id="help-h">{help.heading}</h2>
          <p>{help.intro}</p>
          {contacts.length === 0 && <p>{help.none}</p>}
          <ul className="about-contacts">
            {contacts.map((r) => (
              <li key={r.id} className="card">
                <strong>{r.name}</strong>
                <p>{r.description}</p>
                <p>
                  {r.url ? (
                    <a href={r.url} rel="noreferrer">
                      {r.contact}
                    </a>
                  ) : (
                    r.contact
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section id="built" aria-labelledby="built-h">
          <h2 id="built-h">{built.heading}</h2>
          <Paragraphs items={built.paragraphs} />
          <h3>{built.rulesHeading}</h3>
          <List items={built.rules} />
        </section>

        <section className="about-closing" aria-labelledby="closing-h">
          <h2 id="closing-h">{about.closing}</h2>
          <p>
            <a className="btn btn-primary about-cta" href="index.html">
              {about.start}
            </a>
          </p>
        </section>

        <footer className="hint">{about.footerNote}</footer>
      </main>
    </AppStateProvider>
  );
}
