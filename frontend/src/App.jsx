import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const apiUrl = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey)
  : null;
const networks = ['Bitcoin', 'Ethereum', 'Litecoin', 'Dogecoin', 'Other / unknown'];
const claims = ['Unclaimed', 'Claim received', 'Identity review', 'Authority review', 'Resolved', 'On hold'];
const authorizationOptions = [
  "Owner's written authorization",
  'Executor / estate authority documented',
  'Custodian / institutional authority',
  'Other documented legal authority'
];
const emptyDraft = () => ({
  label: '', network: '', address: '', source: '', authorization: '',
  claim: 'Unclaimed', contact_ref: '', notes: ''
});

async function api(path, session, options = {}) {
  if (!apiUrl) throw new Error('Set VITE_API_URL in frontend/.env.local first.');
  if (!session?.access_token) throw new Error('Your session expired. Sign in again.');
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      ...options.headers
    }
  });
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
  return payload;
}

function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authError, setAuthError] = useState('');
  const [records, setRecords] = useState([]);
  const [events, setEvents] = useState([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState(emptyDraft());
  const [editingId, setEditingId] = useState(null);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return undefined;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthMessage('');
      setAuthError('');
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  async function refresh() {
    if (!session) return;
    setPageError('');
    try {
      const [recordData, activityData] = await Promise.all([
        api('/api/records', session),
        api('/api/activity', session)
      ]);
      setRecords(recordData.records || []);
      setEvents(activityData.events || []);
    } catch (error) {
      setPageError(error.message);
    }
  }

  useEffect(() => {
    refresh();
    // refresh is tied to the current signed-in session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  const visibleRecords = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return records;
    return records.filter((record) => Object.values(record).some((value) =>
      String(value || '').toLowerCase().includes(term)
    ));
  }, [records, query]);
  const openClaims = records.filter((record) => record.claim !== 'Resolved').length;

  async function submitAuth(event) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setAuthError('');
    setAuthMessage('');
    try {
      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) setAuthMessage('Check your email to confirm your account, then sign in.');
        else setAuthMessage('Account created.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (error) {
      setAuthError(error.message || 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  }

  function startNew() {
    setEditingId(null);
    setDraft(emptyDraft());
    setModalOpen(true);
  }

  function startEdit(record) {
    setEditingId(record.id);
    setDraft({
      label: record.label || '', network: record.network || '', address: record.address || '',
      source: record.source || '', authorization: record.authorization || '', claim: record.claim || 'Unclaimed',
      contact_ref: record.contact_ref || '', notes: record.notes || ''
    });
    setModalOpen(true);
  }

  async function saveRecord(event) {
    event.preventDefault();
    setBusy(true);
    setPageError('');
    try {
      const payload = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()]));
      await api(editingId ? `/api/records/${editingId}` : '/api/records', session, {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload)
      });
      setModalOpen(false);
      await refresh();
    } catch (error) {
      setPageError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteRecord(record) {
    if (!window.confirm(`Delete “${record.label}” from your register?`)) return;
    setBusy(true);
    setPageError('');
    try {
      await api(`/api/records/${record.id}`, session, { method: 'DELETE' });
      await refresh();
    } catch (error) {
      setPageError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await supabase?.auth.signOut();
    setRecords([]);
    setEvents([]);
  }

  if (!authReady) return <div className="boot">Opening Ledgerlight…</div>;

  if (!session) {
    return <main className="auth-shell">
      <header className="topbar"><div className="brand">Ledger<span>light</span></div><span className="local-tag">Private recovery register</span></header>
      <section className="auth-card">
        <div className="eyebrow">Custody with a paper trail</div>
        <h1>{authMode === 'signin' ? 'Welcome back.' : 'Create an account.'}</h1>
        <p>Sign in to view your private wallet recovery cases. Each account can access only its own records.</p>
        {!supabase && <div className="alert">Add Supabase URL and public anon key to <code>frontend/.env.local</code>.</div>}
        <form onSubmit={submitAuth} className="auth-form">
          <label>Email<input autoComplete="email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Password<input autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'} type="password" minLength="8" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          {authError && <div role="alert" className="alert error">{authError}</div>}
          {authMessage && <div role="status" className="alert">{authMessage}</div>}
          <button disabled={busy || !supabase}>{busy ? 'Please wait…' : authMode === 'signin' ? 'Sign in' : 'Create account'}</button>
        </form>
        <button className="text-button" onClick={() => { setAuthMode(authMode === 'signin' ? 'signup' : 'signin'); setAuthError(''); setAuthMessage(''); }}>
          {authMode === 'signin' ? 'Need an account? Create one' : 'Already registered? Sign in'}
        </button>
        <p className="auth-foot">Do not enter seed phrases, private keys, passwords for wallets, or secret backup contents.</p>
      </section>
    </main>;
  }

  return <>
    <header className="topbar"><div className="brand">Ledger<span>light</span></div><div className="account"><span className="user-email">{session.user.email}</span><button className="outline light" onClick={signOut}>Sign out</button></div></header>
    <main className="workspace">
      <section className="intro"><div><div className="eyebrow">Custody with a paper trail</div><h1>Recovery register</h1><p>Track authorized wallet records, documented authority, and family claims in one private workspace.</p></div><div className="stats"><div className="stat"><strong>{records.length}</strong><small>Records</small></div><div className="stat"><strong>{openClaims}</strong><small>Open claims</small></div></div></section>
      {pageError && <div className="alert error" role="alert">{pageError}</div>}
      <div className="toolbar"><input aria-label="Search records" placeholder="Search label, network, address, or case reference" value={query} onChange={(event) => setQuery(event.target.value)} /><button onClick={startNew}>+ Add wallet record</button></div>
      <section className="panel"><div className="section-head"><h2>Wallet records</h2><span className="hint">Private to your signed-in account</span></div>
        <div className="table-scroll"><table><thead><tr><th>Wallet / network</th><th>Public address</th><th>Source & authority</th><th>Family claim</th><th>Actions</th></tr></thead>
          <tbody>{visibleRecords.map((record) => <tr key={record.id}>
            <td><strong>{record.label}</strong><span className="sub">{record.network}</span></td>
            <td>{record.address ? <span className="mono">{record.address}</span> : <span className="sub">Not recorded</span>}</td>
            <td>{record.source}<span className="sub">{record.authorization}</span></td>
            <td><span className={`pill ${record.claim === 'Resolved' ? 'resolved' : record.claim === 'Unclaimed' ? 'review' : ''}`}>{record.claim}</span>{record.contact_ref && <span className="sub">Ref: {record.contact_ref}</span>}</td>
            <td className="row-actions"><button className="outline" onClick={() => startEdit(record)}>Edit</button><button className="danger" onClick={() => deleteRecord(record)} disabled={busy}>Delete</button></td>
          </tr>)}</tbody></table>
          {!visibleRecords.length && <div className="empty"><strong>{query ? 'No matching records' : 'No records yet'}</strong><span>{query ? 'Try another search.' : 'Add an authorized wallet record to start a case.'}</span></div>}
        </div>
      </section>
      <section className="panel activity-panel"><div className="section-head"><h2>Activity trail</h2><span className="hint">Latest register changes</span></div>
        {!events.length ? <div className="empty compact">No activity recorded yet.</div> : <div className="event-list">{events.map((event) => <div className="event" key={event.id}><strong>{event.action}</strong><span>{event.label}</span><time>{new Date(event.created_at).toLocaleString()}</time></div>)}</div>}
      </section>
      <p className="footer">Use case references instead of personal details. Never store seed phrases, private keys, wallet passwords, or sensitive claimant documents here.</p>
    </main>
    {modalOpen && <div className="scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header className="modal-head"><h2 id="modal-title">{editingId ? 'Edit wallet record' : 'Add wallet record'}</h2><button className="close" onClick={() => setModalOpen(false)} aria-label="Close">×</button></header>
      <form className="modal-body" onSubmit={saveRecord}><div className="notice">Public identifiers and case references only. Never enter a seed phrase, private key, wallet password, or secret backup contents.</div><div className="form-grid">
        <label>Record label *<input required maxLength="100" value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} placeholder="Example: Estate file 24-018" /></label>
        <label>Network *<select required value={draft.network} onChange={(event) => setDraft({ ...draft, network: event.target.value })}><option value="">Choose network</option>{networks.map((network) => <option key={network}>{network}</option>)}</select></label>
        <label className="full">Public address<input maxLength="180" value={draft.address} onChange={(event) => setDraft({ ...draft, address: event.target.value })} placeholder="Public address only" /></label>
        <label>Record source *<input required maxLength="160" value={draft.source} onChange={(event) => setDraft({ ...draft, source: event.target.value })} placeholder="Intake ID, archive box, custodian" /></label>
        <label>Authorization basis *<select required value={draft.authorization} onChange={(event) => setDraft({ ...draft, authorization: event.target.value })}><option value="">Choose basis</option>{authorizationOptions.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Claim status<select value={draft.claim} onChange={(event) => setDraft({ ...draft, claim: event.target.value })}>{claims.map((claim) => <option key={claim}>{claim}</option>)}</select></label>
        <label>Claim / contact reference<input maxLength="160" value={draft.contact_ref} onChange={(event) => setDraft({ ...draft, contact_ref: event.target.value })} placeholder="Case ID only" /></label>
        <label className="full">Notes<textarea maxLength="1000" value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} placeholder="Evidence location or review steps. No secrets or sensitive personal data." /></label>
      </div><div className="modal-actions"><button type="button" className="outline" onClick={() => setModalOpen(false)}>Cancel</button><button disabled={busy}>{busy ? 'Saving…' : 'Save record'}</button></div></form>
    </section></div>}
  </>;
}

export default App;
