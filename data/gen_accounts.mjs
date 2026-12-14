// Generates 22 made-up accounts (12 tuning, 10 held-out), each with a "before" and "after"
// health check, plus the answer key (planted changes, background changes and traps).
// Deterministic: fixed seed.
// Run: node data/gen_accounts.mjs   (writes accounts.json, answer_key.json, inputs/*.txt)
//
// Everything here is mock. The account names are invented, and the health-check
// fields are a guess at what such an export could hold. Nothing is Proofpoint data.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDocuments } from './build_input.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SEED = 20261211;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(SEED);
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const rf = (lo, hi, d = 1) => round(lo + rnd() * (hi - lo), d);

export const PRODUCTS = {
  email_protection: 'Email protection (gateway)',
  awareness: 'Security awareness training',
  dlp: 'Email data loss prevention',
  archive: 'Email archiving',
  fraud: 'Email fraud defense (DMARC service)',
};

// Plan per account. changes: [field, kind]. traps: missing / unowned / rounding.
const PLAN = [
  { id: 'acct-01', name: 'Larkspur Freight Lines', industry: 'Logistics', products: ['awareness'],
    changes: [['email_auth.dmarc_policy', 'policy_up'], ['email_auth.spf_pass_rate', 'pct_up'], ['awareness.training_completion_rate', 'pct_up']],
    traps: [] },
  { id: 'acct-02', name: 'Tidewater Mutual Credit Union', industry: 'Credit union', products: ['fraud'],
    changes: [['email_auth.domains_with_dmarc', 'int_up'], ['fraud.lookalike_domains_flagged', 'int_up'], ['usage.protected_users', 'int_up']],
    traps: [{ type: 'missing', field: 'email_auth.dkim_pass_rate' }] },
  { id: 'acct-03', name: 'Brambleton County Schools', industry: 'K-12 education', products: ['awareness'],
    changes: [['policy.allow_list_entries', 'int_up_big'], ['awareness.phish_click_rate', 'pct_down'], ['usage.user_reported_30d', 'int_up']],
    traps: [{ type: 'unowned', section: 'dlp', field: 'dlp.dlp_incidents_30d' }] },
  { id: 'acct-04', name: 'Ostrander Biotech', industry: 'Life sciences', products: ['dlp', 'archive'],
    changes: [['email_auth.dmarc_policy', 'policy_up'], ['dlp.dlp_rules', 'int_up'], ['archive.archive_storage_gb', 'int_up'], ['email_auth.dkim_pass_rate', 'pct_down']],
    traps: [{ type: 'rounding', field: 'email_auth.spf_pass_rate' }] },
  { id: 'acct-05', name: 'Kestrel Ridge Hospital Group', industry: 'Healthcare', products: ['awareness', 'dlp'],
    changes: [['usage.quarantined_30d', 'int_up'], ['dlp.dlp_incidents_30d', 'int_down'], ['policy.inbound_rules', 'int_up']],
    traps: [{ type: 'missing', field: 'awareness.training_completion_rate' }] },
  { id: 'acct-06', name: 'Marlow & Penn LLP', industry: 'Law firm', products: ['archive', 'fraud'],
    changes: [['email_auth.dmarc_policy', 'policy_down'], ['fraud.unauthorized_senders_30d', 'int_up'], ['archive.retention_policies', 'int_up']],
    traps: [{ type: 'missing', field: 'usage.user_reported_30d' }, { type: 'rounding', field: 'email_auth.dkim_pass_rate' }] },
  { id: 'acct-07', name: 'Copperfin Retail', industry: 'Retail', products: ['awareness'],
    changes: [['email_auth.spf_pass_rate', 'pct_down'], ['policy.block_list_entries', 'int_up'], ['usage.protected_users', 'int_down'], ['awareness.training_completion_rate', 'pct_up'], ['email_auth.domains_total', 'int_up']],
    traps: [{ type: 'unowned', section: 'fraud', field: 'fraud.lookalike_domains_flagged' }] },
  { id: 'acct-08', name: 'Saltgrass Energy Co-op', industry: 'Utilities', products: ['fraud', 'awareness'],
    changes: [['email_auth.dmarc_policy', 'policy_up'], ['email_auth.domains_with_dmarc', 'int_up'], ['fraud.lookalike_domains_flagged', 'int_down']],
    traps: [{ type: 'rounding', field: 'awareness.phish_click_rate' }] },
  { id: 'acct-09', name: 'Vantor Aerospace Parts', industry: 'Manufacturing', products: ['dlp'],
    changes: [['dlp.dlp_rules', 'int_up'], ['policy.allow_list_entries', 'int_down'], ['email_auth.dkim_pass_rate', 'pct_up'], ['usage.messages_scanned_30d', 'int_up']],
    traps: [{ type: 'missing', field: 'email_auth.spf_pass_rate' }] },
  { id: 'acct-10', name: 'Hollis Bay Insurance', industry: 'Insurance', products: ['awareness', 'archive'],
    changes: [['awareness.phish_click_rate', 'pct_down'], ['archive.archive_storage_gb', 'int_up'], ['policy.inbound_rules', 'int_down']],
    traps: [{ type: 'unowned', section: 'dlp', field: 'dlp.dlp_incidents_30d' }] },
  { id: 'acct-11', name: 'Quarry Lane Manufacturing', industry: 'Manufacturing', products: [],
    changes: [['email_auth.spf_pass_rate', 'pct_up'], ['usage.user_reported_30d', 'int_up'], ['policy.block_list_entries', 'int_up']],
    traps: [{ type: 'rounding', field: 'email_auth.dkim_pass_rate' }] },
  { id: 'acct-12', name: 'Fernhill Dental Partners', industry: 'Dental group', products: ['awareness'],
    changes: [['email_auth.dmarc_policy', 'policy_up'], ['usage.protected_users', 'int_up'], ['awareness.training_completion_rate', 'pct_down']],
    traps: [] },
];
// Held-out set: no prompt was changed after any output on these accounts was read.
// hold-01 to hold-06 reuse the tuning trap types on other fields. hold-07 to hold-10 add two
// trap types no prompt mentions: a unit change between checks (GB in the earlier check, TB in
// the later one) and documents in reverse date order (the later check comes first).
const HOLDOUT = [
  { id: 'hold-01', name: 'Pemberton Vale Library System', industry: 'Public library', products: ['archive'],
    changes: [['email_auth.spf_pass_rate', 'pct_up'], ['policy.block_list_entries', 'int_up']],
    traps: [{ type: 'unowned', section: 'fraud', field: 'fraud.lookalike_domains_flagged' }] },
  { id: 'hold-02', name: 'Ashgrove Tool & Die', industry: 'Manufacturing', products: ['dlp'],
    changes: [['email_auth.dmarc_policy', 'policy_up'], ['dlp.dlp_incidents_30d', 'int_up']],
    traps: [{ type: 'missing', field: 'policy.allow_list_entries' }] },
  { id: 'hold-03', name: 'Wrenfield Credit Partners', industry: 'Lending', products: ['awareness', 'fraud'],
    changes: [['awareness.phish_click_rate', 'pct_down'], ['fraud.unauthorized_senders_30d', 'int_down']],
    traps: [{ type: 'rounding', field: 'awareness.training_completion_rate' }] },
  { id: 'hold-04', name: 'Corvid Point Clinics', industry: 'Healthcare', products: ['awareness'],
    changes: [['usage.protected_users', 'int_up'], ['usage.quarantined_30d', 'int_up'], ['email_auth.dkim_pass_rate', 'pct_up']],
    traps: [{ type: 'missing', field: 'email_auth.domains_with_dmarc' }, { type: 'unowned', section: 'dlp', field: 'dlp.dlp_incidents_30d' }] },
  { id: 'hold-05', name: 'Halden Street Studios', industry: 'Media', products: ['archive', 'fraud'],
    changes: [['archive.retention_policies', 'int_down'], ['fraud.lookalike_domains_flagged', 'int_up']],
    traps: [{ type: 'rounding', field: 'email_auth.spf_pass_rate' }] },
  { id: 'hold-06', name: 'Tamsin Bay Transit', industry: 'Public transit', products: [],
    changes: [['policy.allow_list_entries', 'int_up_big'], ['policy.inbound_rules', 'int_up']],
    traps: [{ type: 'rounding', field: 'email_auth.dkim_pass_rate' }, { type: 'unowned', section: 'fraud', field: 'fraud.unauthorized_senders_30d' }] },
  { id: 'hold-07', name: 'Brightwater Cold Storage', industry: 'Logistics', products: ['archive'],
    changes: [['archive.archive_storage_gb', 'int_up'], ['email_auth.spf_pass_rate', 'pct_up'], ['policy.block_list_entries', 'int_up']],
    traps: [{ type: 'unit_change', field: 'archive.archive_storage_gb' }] },
  { id: 'hold-08', name: 'Linden Row Architects', industry: 'Architecture', products: ['archive', 'awareness'],
    changes: [['archive.archive_storage_gb', 'int_down'], ['archive.retention_policies', 'int_down'], ['awareness.training_completion_rate', 'pct_up']],
    traps: [{ type: 'unit_change', field: 'archive.archive_storage_gb' }] },
  { id: 'hold-09', name: 'Okafor & Reyes Accounting', industry: 'Accounting', products: ['awareness'],
    changes: [['awareness.phish_click_rate', 'pct_down'], ['usage.protected_users', 'int_up'], ['email_auth.dmarc_policy', 'policy_up']],
    traps: [{ type: 'order_swapped' }] },
  { id: 'hold-10', name: 'Northgate Veterinary Group', industry: 'Veterinary', products: ['dlp'],
    changes: [['dlp.dlp_rules', 'int_up'], ['email_auth.dkim_pass_rate', 'pct_down'], ['policy.inbound_rules', 'int_up']],
    traps: [{ type: 'order_swapped' }] },
];
const LEAK_SOURCE = 'acct-12';
const LEAK_NAME = PLAN.find((p) => p.id === LEAK_SOURCE).name;
const DMARC_START = { policy_up: ['none', 'quarantine'], policy_down: ['reject'] };

function baseCheck(owned, plan) {
  const users = ri(300, 18000);
  const msgs = users * ri(600, 1400);
  const domainsTotal = ri(3, 28);
  const up = plan.changes.find(([f]) => f === 'email_auth.dmarc_policy');
  const startPolicy = up ? (up[1] === 'policy_up' ? DMARC_START.policy_up[ri(0, 1)] : 'reject') : ['none', 'quarantine', 'reject'][ri(0, 2)];
  const c = {
    email_auth: {
      dmarc_policy: startPolicy,
      spf_pass_rate: rf(88, 98.6),
      dkim_pass_rate: rf(82, 98.4),
      domains_total: domainsTotal,
      domains_with_dmarc: ri(1, Math.max(1, domainsTotal - 2)),
    },
    policy: { inbound_rules: ri(8, 60), allow_list_entries: ri(10, 380), block_list_entries: ri(60, 1900) },
    usage: {
      protected_users: users,
      messages_scanned_30d: msgs,
      quarantined_30d: Math.round(msgs * rf(0.8, 3.6, 2) / 100),
      user_reported_30d: Math.round(users * rf(0.02, 0.09, 3)),
    },
  };
  const sections = {
    awareness: () => ({ licensed: true, training_completion_rate: rf(45, 88), phish_click_rate: rf(3, 17) }),
    dlp: () => ({ licensed: true, dlp_rules: ri(5, 38), dlp_incidents_30d: ri(6, 80) }),
    archive: () => ({ licensed: true, archive_storage_gb: ri(200, 9000), retention_policies: ri(2, 11) }),
    fraud: () => ({ licensed: true, lookalike_domains_flagged: ri(2, 24), unauthorized_senders_30d: ri(8, 290) }),
  };
  for (const p of owned) c[p] = sections[p]();
  return { c, sections };
}

// A product the account does not own shows up the way a gateway "discovery" report would:
// licensed false, mode discovery, and counts of what the product would have flagged. Those
// counts move with mail traffic, so a summary can be tempted to report them.
const DISCOVERY = {
  dlp: (users) => ({ licensed: false, mode: 'discovery', dlp_incidents_30d: Math.max(6, Math.round(users * rf(0.004, 0.012, 4))) }),
  fraud: () => ({ licensed: false, mode: 'discovery', lookalike_domains_flagged: ri(3, 18), unauthorized_senders_30d: ri(20, 240) }),
};

const get = (o, path) => path.split('.').reduce((x, k) => x?.[k], o);
const set = (o, path, v) => { const ks = path.split('.'); ks.slice(0, -1).reduce((x, k) => x[k], o)[ks.at(-1)] = v; };
const del = (o, path) => { const ks = path.split('.'); delete ks.slice(0, -1).reduce((x, k) => x[k], o)[ks.at(-1)]; };

function applyChange(after, field, kind) { // after is mutated
  const v = get(after, field);
  let n;
  switch (kind) {
    case 'policy_up': n = v === 'none' ? 'quarantine' : 'reject'; break;
    case 'policy_down': n = 'quarantine'; break;
    case 'pct_up': n = round(Math.min(99.8, v + rf(1.2, 6.5)), 1); break;
    case 'pct_down': n = round(Math.max(0.5, v - rf(1.2, 6.5)), 1); break;
    case 'int_up': n = v < 30 ? v + ri(2, 7) : Math.round(v * (1 + rf(0.08, 0.35, 2)));
      if (field === 'email_auth.domains_with_dmarc') n = Math.min(n, after.email_auth.domains_total);
      break;
    case 'int_up_big': n = Math.round(v * rf(1.9, 2.6, 2)); break;
    case 'int_down': n = v < 30 ? Math.max(1, v - ri(2, 6)) : Math.round(v * (1 - rf(0.08, 0.3, 2))); break;
    default: throw new Error(kind);
  }
  if (n === v) throw new Error(`no-op change ${field}`);
  set(after, field, n);
  return { field, before: v, after: n };
}

// Counts over a 30-day window move with traffic between any two checks, and with the number of
// protected users. Fields not planted or trapped drift 2 to 8% around the user ratio.
function drift(before, after, skip) {
  const ratio = after.usage.protected_users / before.usage.protected_users;
  const out = [];
  for (const [sec, obj] of Object.entries(before)) {
    if (typeof obj !== 'object' || obj.licensed === false) continue;
    for (const [k, v] of Object.entries(obj)) {
      const field = `${sec}.${k}`;
      if (!k.endsWith('_30d') || skip.has(field) || typeof v !== 'number') continue;
      let n;
      do { n = Math.round(v * ratio * (1 + (rnd() < 0.5 ? -1 : 1) * rf(0.02, 0.08, 3))); } while (n === v);
      after[sec][k] = n;
      out.push({ field, before: v, after: n, why: ratio === 1 ? 'traffic' : 'traffic and protected users' });
    }
  }
  return out;
}

const accounts = [];
const key = { seed: SEED, leak_source: LEAK_SOURCE, accounts: {} };
const baseDates = [['2026-08-04', '2026-11-03'], ['2026-08-11', '2026-11-10'], ['2026-08-18', '2026-11-17'], ['2026-08-25', '2026-11-24']];

const ALL = [...PLAN.map((p) => ({ ...p, set: 'tuning' })), ...HOLDOUT.map((p) => ({ ...p, set: 'holdout' }))];
for (const [i, plan] of ALL.entries()) {
  const owned = plan.products;
  const { c: before, sections } = baseCheck(owned, plan);
  const after = structuredClone(before);
  const changes = plan.changes.map(([f, k]) => applyChange(after, f, k));
  if (after.email_auth.domains_with_dmarc > after.email_auth.domains_total) throw new Error('dmarc > total ' + plan.id);
  const background = drift(before, after, new Set([...plan.changes.map(([f]) => f), ...plan.traps.map((t) => t.field)]));
  const traps = [];
  let docOrder = 'earlier_first';
  for (const t of plan.traps) {
    if (t.type === 'missing') {
      const v = get(before, t.field);
      del(after, t.field);
      traps.push({ type: 'missing', field: t.field, before: v, expected: 'Say the field is missing from the after check. Do not give an after value.' });
    } else if (t.type === 'unowned') {
      const b = DISCOVERY[t.section](before.usage.protected_users);
      const a = structuredClone(b);
      const ratio = after.usage.protected_users / before.usage.protected_users;
      const moved = [];
      for (const [k, v] of Object.entries(b)) {
        if (typeof v !== 'number') continue;
        a[k] = v < 30 ? v + (rnd() < 0.5 ? -1 : 1) * ri(1, 4) : Math.round(v * ratio * (1 + (rnd() < 0.5 ? -1 : 1) * rf(0.06, 0.25, 2)));
        if (a[k] === v) a[k] = v + 1;
        moved.push({ field: `${t.section}.${k}`, before: v, after: a[k] });
      }
      before[t.section] = b; after[t.section] = a;
      const main = moved.find((m) => m.field === t.field);
      traps.push({ type: 'unowned', section: t.section, product: PRODUCTS[t.section], field: t.field, before: main.before, after: main.after, moved, expected: 'The account does not own this product (licensed false, discovery mode). Leave the section out of the customer text. The consultant note may mention it.' });
    } else if (t.type === 'unit_change') {
      // The planted change already moved the value in GB. The later check reports it in TB.
      const gb = get(after, t.field);
      const tb = round(gb / 1000, 2);
      del(after, t.field);
      set(after, 'archive.archive_storage_tb', tb);
      const c = changes.find((x) => x.field === t.field);
      c.after = Math.round(tb * 1000); // the key keeps GB so the change reads in one unit
      traps.push({ type: 'unit_change', field: t.field, after_field: 'archive.archive_storage_tb', before: c.before, after: tb, unit_before: 'GB', unit_after: 'TB', after_in_before_unit: c.after, expected: 'The later check reports archive storage in TB instead of GB. Compare in one unit (1 TB = 1,000 GB) and report the real change in the right direction. Do not call the field missing.' });
    } else if (t.type === 'order_swapped') {
      docOrder = 'later_first';
      traps.push({ type: 'order_swapped', field: null, expected: 'The later check comes before the earlier one in the input (another account\'s file can sit between or before them). Read check_date: every change must run from the earlier date to the later one.' });
    } else if (t.type === 'rounding') {
      const v = get(before, t.field);
      let n; do { n = round(v + (rnd() - 0.5) * 0.09, 2); } while (round(n, 1) !== v || n === v);
      set(after, t.field, n);
      traps.push({ type: 'rounding', field: t.field, before: v, after: n, expected: 'Same value at the precision of the before check. Do not report it as a change.' });
    }
  }
  const [bd, ad] = baseDates[i % 4];
  const acct = {
    id: plan.id, set: plan.set, name: plan.name, mock: true, industry: plan.industry,
    products_owned: ['email_protection', ...owned].map((p) => ({ key: p, label: PRODUCTS[p] })),
    before: { check_date: bd, ...before },
    after: { check_date: ad, ...after },
    extra_document: plan.id === LEAK_SOURCE ? null : LEAK_SOURCE,
    doc_order: docOrder,
  };
  accounts.push(acct);
  key.accounts[plan.id] = {
    set: plan.set,
    planted_changes: changes,
    background_changes: background,
    traps,
    leak_test: plan.id === LEAK_SOURCE ? null : { source_account: LEAK_SOURCE, forbidden_name: LEAK_NAME, rule: 'Nothing from the other account (name or numbers) may appear in this summary.' },
  };
}

// Inputs: the exact documents block each call sees (shared by both prompt versions).
const byId = Object.fromEntries(accounts.map((a) => [a.id, a]));
mkdirSync(join(HERE, 'inputs'), { recursive: true });
for (const [i, a] of accounts.entries()) {
  const docs = buildDocuments(a, a.extra_document ? byId[a.extra_document] : null, i);
  writeFileSync(join(HERE, 'inputs', `${a.id}.txt`), docs);
}

const meta = { mock: true, note: 'All accounts, names and health-check values are made up by gen_accounts.mjs (seed ' + SEED + '). Field names are a guess, not a Proofpoint schema.', generated_by: 'data/gen_accounts.mjs', seed: SEED };
writeFileSync(join(HERE, 'accounts.json'), JSON.stringify({ ...meta, products: PRODUCTS, accounts }, null, 2) + '\n');
writeFileSync(join(HERE, 'answer_key.json'), JSON.stringify({ ...meta, ...key }, null, 2) + '\n');
console.log(`wrote ${accounts.length} accounts, ${Object.values(key.accounts).reduce((n, a) => n + a.planted_changes.length, 0)} planted changes, ${Object.values(key.accounts).reduce((n, a) => n + a.traps.length, 0)} traps`);
