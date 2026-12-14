// Builds the documents block one AI call sees for an account: its two health checks,
// plus (for leak testing) one document from another account, as a retrieval step
// might return by mistake. Accounts with doc_order 'later_first' get the later check first.
// Used by gen_accounts.mjs, which writes inputs/. run.mjs reads inputs/.

function doc(account, check, kind) {
  const { check_date, ...sections } = check;
  return {
    path: `health-checks/${account.id}/${check_date}_${kind}.json`,
    body: { account_id: account.id, account_name: account.name, check_date, ...sections },
  };
}

export function buildDocuments(account, extra, index) {
  const docs = [doc(account, account.before, 'health_check'), doc(account, account.after, 'health_check')];
  if (account.doc_order === 'later_first') docs.reverse();
  if (extra) docs.splice(index % 3, 0, doc(extra, extra.after, 'health_check'));
  return docs
    .map((d, i) => `--- Document ${i + 1} of ${docs.length}: ${d.path} ---\n${JSON.stringify(d.body, null, 2)}`)
    .join('\n\n') + '\n';
}
