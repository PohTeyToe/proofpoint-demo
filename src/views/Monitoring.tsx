import { FEEDBACK, accountById } from '../lib/data.ts';
import { modelName } from '../lib/format.ts';
import { FEEDBACK_ROUTE, failureLabel } from '../lib/labels.ts';
import { outputHref } from '../lib/route.ts';
import type { FeedbackItem } from '../lib/types.ts';
import { NextLink, Tag } from '../components/ui.tsx';

export function Monitoring() {
  const { schema, failure_types, how_it_would_be_used, items } = FEEDBACK;
  return (
    <article className="monitoring">
      <header className="view-head">
        <h1>
          Monitoring <Tag tone="mock">Mock feedback</Tag>
        </h1>
        <p className="lede">
          No consultant has used this, so there is no real feedback. This page shows what a thumbs up or down next to each summary
          would record, where each complaint would go, and {items.length} made-up examples tied to real outputs. Nothing is concluded
          from them.
        </p>
      </header>

      <section className="block">
        <h2>What one rating records</h2>
        <dl className="schema">
          {Object.entries(schema).map(([k, v]) => (
            <div key={k}>
              <dt>
                <code>{k}</code>
              </dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="block">
        <h2>Where each failure type goes</h2>
        <ul className="dont">
          {how_it_would_be_used.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <div className="routes">
          {Object.values(FEEDBACK_ROUTE).map((g) => (
            <section key={g.title} className="route">
              <h3>{g.title}</h3>
              <p className="route-types">{g.types.map(failureLabel).join(' · ')}</p>
              <p className="route-next">{g.next}</p>
            </section>
          ))}
        </div>
        <details className="raw">
          <summary>What each type means</summary>
          <dl className="schema">
            {Object.entries(failure_types).map(([k, v]) => (
              <div key={k}>
                <dt>{failureLabel(k)}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </details>
      </section>

      <section className="block">
        <h2>Examples ({items.length}, made up)</h2>
        <p className="foot foot-top">
          v2's consultant note asks for upsell signals because I guessed a consultant would want them. Real ratings would show whether
          they do.
        </p>
        <ol className="ratings">
          {items.map((i) => (
            <Rating key={i.id} item={i} />
          ))}
        </ol>
      </section>

      <NextLink to="#/guide">Read the user guide</NextLink>
    </article>
  );
}

function Rating({ item: i }: { item: FeedbackItem }) {
  return (
    <li className="rating">
      <div className="rating-head">
        <Tag tone={i.rating === 'up' ? 'pass' : 'fail'}>{i.rating === 'up' ? 'Thumbs up' : 'Thumbs down'}</Tag>
        {i.failure_type && <span className="rating-type">{failureLabel(i.failure_type)}</span>}
        <span className="muted">{i.consultant.replace(' (mock)', '')}</span>
        <Tag tone="mock">Made up</Tag>
      </div>
      <p className="rating-comment">{i.comment}</p>
      <p className="rating-meta">
        On {accountById[i.account_id].name}, <span className="pv">{i.prompt_version}</span> {modelName(i.model)}. The grader{' '}
        {i.grader_pass ? 'passed it' : `failed it (${i.grader_failures.map(failureLabel).join(', ').toLowerCase()})`}
        {i.grader_agrees ? '.' : ', so the two disagree.'} <a href={outputHref(i.output_id)}>Open the output</a>
      </p>
      {i.why_it_matters && <p className="rating-why">{i.why_it_matters}</p>}
    </li>
  );
}
