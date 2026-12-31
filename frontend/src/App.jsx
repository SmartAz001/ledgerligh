import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const apiUrl = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
let supabase = null;
let supabaseInitError = '';
if (supabaseUrl && supabaseKey) {
  try {
    supabase = createClient(supabaseUrl, supabaseKey);
  } catch (error) {
    console.error('Ledgerlight authentication could not initialize.', error);
    supabaseInitError = 'Authentication could not initialize. Reload the page or contact support.';
  }
} else {
  supabaseInitError = 'Authentication is not configured. Contact the site administrator.';
}

const networkInfo = {
  Bitcoin: { symbol: '₿', ticker: 'BTC', className: 'bitcoin' },
  Ethereum: { symbol: '◆', ticker: 'ETH', className: 'ethereum' },
  Litecoin: { symbol: 'Ł', ticker: 'LTC', className: 'litecoin' },
  Dogecoin: { symbol: 'Ð', ticker: 'DOGE', className: 'dogecoin' },
  'Other / unknown': { symbol: '◇', ticker: 'OTHER', className: 'other' }
};
const networks = Object.keys(networkInfo);
const claims = ['Unclaimed', 'Claim received', 'Identity review', 'Authority review', 'Resolved', 'On hold'];
const authorizationOptions = [
  "Owner's written authorization",
  'Executor / estate authority documented',
  'Custodian / institutional authority',
  'Other documented legal authority'
];
const navItems = [
  { id: 'overview', label: 'Overview', glyph: '⌂' },
  { id: 'wallets', label: 'Wallet register', glyph: '◈' },
  { id: 'claims', label: 'Claim queue', glyph: '◎' },
  { id: 'activity', label: 'Activity trail', glyph: '↗' }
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

function Brand({ inverse = false }) {
  return <div className={`brand-lockup${inverse ? ' inverse' : ''}`}>
    <span className="brand-mark" aria-hidden="true"><span>LL</span></span>
    <span className="brand-word">ledger<span>light</span></span>
  </div>;
}

function NetworkMark({ network, showName = true }) {
  const info = networkInfo[network] || networkInfo['Other / unknown'];
  return <span className="network-lockup">
    <span className={`coin-mark ${info.className}`} aria-hidden="true">{info.symbol}</span>
    {showName && <span className="network-copy"><strong>{network}</strong><small>{info.ticker}</small></span>}
  </span>;
}

function ClaimPill({ claim }) {
  const kind = claim === 'Resolved' ? 'resolved' : claim === 'On hold' ? 'paused' : claim === 'Unclaimed' ? 'open' : 'review';
  return <span className={`claim-pill ${kind}`}><span className="status-dot" />{claim}</span>;
}

function RecordTable({ records, loading, query, onEdit, onDelete }) {
  return <div className="table-scroll">
    <table>
      <thead><tr><th>Wallet / network</th><th>Source & authority</th><th>Claim status</th><th>Reference</th><th aria-label="Actions" /></tr></thead>
      <tbody>{records.map((record) => <tr key={record.id}>
        <td><div className="wallet-cell"><NetworkMark network={record.network} /><div className="wallet-name"><strong>{record.label}</strong><span className="mono">{record.address || 'Public address not recorded'}</span></div></div></td>
        <td><strong className="table-primary">{record.source}</strong><span className="sub">{record.authorization}</span></td>
        <td><ClaimPill claim={record.claim} /></td>
        <td>{record.contact_ref ? <span className="reference-tag">{record.contact_ref}</span> : <span className="sub">No reference</span>}</td>
        <td className="row-actions"><button className="table-action" onClick={() => onEdit(record)} aria-label={`Edit ${record.label}`}>Edit</button><button className="table-action danger" onClick={() => onDelete(record)} aria-label={`Delete ${record.label}`}>Delete</button></td>
      </tr>)}</tbody>
    </table>
    {!records.length && <div className="empty-state">
      <div className="empty-emblem">◈</div>
      <strong>{loading ? 'Opening your register' : query ? 'No matching records' : 'Your register is ready'}</strong>
      <span>{loading ? 'Secure records are being loaded.' : query ? 'Try a different search or filter.' : 'Add the first authorized wallet record to begin a case.'}</span>
    </div>}
  </div>;
}

function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState('signin');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authError, setAuthError] = useState('');
  const [records, setRecords] = useState([]);
  const [events, setEvents] = useState([]);
  const [query, setQuery] = useState('');
  const [networkFilter, setNetworkFilter] = useState('All networks');
  const [activeView, setActiveView] = useState('overview');
  const [navOpen, setNavOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState(emptyDraft());
  const [editingId, setEditingId] = useState(null);
  const searchRef = useRef(null);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return undefined;
    }
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
        setAuthMode('resetpassword');
      }
      setAuthReady(true);
      setAuthMessage('');
      setAuthError('');
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  async function refresh() {
    if (!session) return;
    setPageError('');
    setLoading(true);
    try {
      const [recordData, activityData] = await Promise.all([
        api('/api/records', session),
        api('/api/activity', session)
      ]);
      setRecords(recordData.records || []);
      setEvents(activityData.events || []);
    } catch (error) {
      setPageError(error.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    // refresh is tied to the current signed-in session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(() => {
    function focusSearch(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  const counts = useMemo(() => ({
    open: records.filter((record) => record.claim !== 'Unclaimed' && record.claim !== 'Resolved').length,
    review: records.filter((record) => ['Identity review', 'Authority review', 'Claim received'].includes(record.claim)).length,
    resolved: records.filter((record) => record.claim === 'Resolved').length,
    byNetwork: Object.fromEntries(networks.map((network) => [network, records.filter((record) => record.network === network).length]))
  }), [records]);

  const visibleRecords = useMemo(() => {
    const term = query.trim().toLowerCase();
    return records.filter((record) => {
      if (activeView === 'claims' && (record.claim === 'Unclaimed' || record.claim === 'Resolved')) return false;
      if (networkFilter !== 'All networks' && record.network !== networkFilter) return false;
      if (!term) return true;
      return Object.values(record).some((value) => String(value || '').toLowerCase().includes(term));
    });
  }, [records, query, activeView, networkFilter]);
  const visibleEvents = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return events;
    return events.filter((event) => `${event.action} ${event.label}`.toLowerCase().includes(term));
  }, [events, query]);

  const currentTitle = navItems.find((item) => item.id === activeView)?.label || 'Overview';

  async function submitAuth(event) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setAuthError('');
    setAuthMessage('');
    try {
      if (authMode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin
        });
        if (error) throw error;
        setAuthMessage('If an account exists for that address, a password reset link is on its way.');
      } else if (authMode === 'resetpassword') {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setRecoveryMode(false);
        setAuthMode('signin');
        setPassword('');
        setAuthMessage('Your password has been updated. You can sign in with it now.');
      } else if (authMode === 'signup') {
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
    const { error } = await supabase.auth.signOut();
    if (error) setPageError(error.message);
    setRecords([]);
    setEvents([]);
  }

  function exportBackup() {
    const backup = { app: 'Ledgerlight', version: 1, exported_at: new Date().toISOString(), records, events };
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `ledgerlight-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function chooseView(view) {
    setActiveView(view);
    setNetworkFilter('All networks');
    setNavOpen(false);
  }

  if (!authReady) return <div className="boot"><Brand /><span>Opening your private register</span></div>;

  if (!session || recoveryMode) return <main className="auth-layout">
    <section className="auth-story">
      <div className="auth-story-top"><Brand inverse /><span className="secure-note"><i /> Private workspace</span></div>
      <div className="auth-story-copy">
        <div className="eyebrow">A clearer record for complicated claims</div>
        <h1>Keep every<br /><em>detail in view.</em></h1>
        <p>One calm, private place to track wallet records, authority, and the people working through a recovery case.</p>
        <div className="network-constellation">
          {networks.slice(0, 4).map((network) => <NetworkMark key={network} network={network} showName={false} />)}
          <span className="constellation-copy">Bitcoin · Ethereum · Litecoin · Dogecoin</span>
        </div>
      </div>
      <div className="auth-story-bottom"><span>LEDGERLIGHT / 01</span><span>Custody with a paper trail</span></div>
      <span className="story-orbit orbit-one" /><span className="story-orbit orbit-two" />
    </section>
    <section className="auth-side">
      <div className="auth-card">
        <div className="auth-card-heading"><div className="eyebrow">Welcome to Ledgerlight</div><h2>{authMode === 'forgot' ? 'Reset your password' : authMode === 'resetpassword' ? 'Choose a new password' : authMode === 'signin' ? 'Sign in to continue' : 'Create your workspace'}</h2><p>{authMode === 'forgot' ? 'We’ll send a secure reset link to your account email.' : authMode === 'resetpassword' ? 'Choose a new password for your Ledgerlight account.' : authMode === 'signin' ? 'Your register is waiting where you left it.' : 'Start a private register for your recovery cases.'}</p></div>
        {!supabase && <div role="alert" className="alert error">{supabaseInitError}</div>}
        <form onSubmit={submitAuth} className="auth-form">
          {authMode !== 'resetpassword' && <label>Email address<input autoComplete="email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>}
          {authMode !== 'forgot' && <label>Password<input autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'} type="password" minLength="8" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" /></label>}
          {authError && <div role="alert" className="alert error">{authError}</div>}
          {authMessage && <div role="status" className="alert">{authMessage}</div>}
          <button className="auth-submit" disabled={busy || !supabase}>{busy ? 'Please wait…' : authMode === 'forgot' ? 'Send reset link' : authMode === 'resetpassword' ? 'Update password' : authMode === 'signin' ? 'Sign in' : 'Create account'}<span>↗</span></button>
        </form>
        {authMode === 'signin' && <button className="text-button" onClick={() => { setAuthMode('forgot'); setAuthError(''); setAuthMessage(''); }}>Forgot your password?</button>}
        {authMode !== 'resetpassword' && <button className="text-button" onClick={() => { setAuthMode(authMode === 'signup' ? 'signin' : authMode === 'forgot' ? 'signin' : 'signup'); setAuthError(''); setAuthMessage(''); }}>
          {authMode === 'signup' ? 'Already have an account? Sign in' : authMode === 'forgot' ? 'Back to sign in' : 'New to Ledgerlight? Create an account'}
        </button>}
        <div className="auth-divider"><span />Your records stay private<span /></div>
        <p className="auth-foot">Never enter seed phrases, private keys, wallet passwords, or secret backup contents.</p>
      </div>
      <footer className="auth-side-footer"><span>© Ledgerlight</span><span>Built for careful record keeping</span></footer>
    </section>
  </main>;

  return <div className="app-shell">
    {navOpen && <button className="sidebar-scrim" aria-label="Close menu" onClick={() => setNavOpen(false)} />}
    <aside className={`sidebar${navOpen ? ' open' : ''}`}>
      <div className="sidebar-brand"><Brand inverse /><span className="sidebar-subtitle">RECOVERY REGISTER</span></div>
      <div className="sidebar-section-label">Workspace</div>
      <nav className="main-nav" aria-label="Main navigation">
        {navItems.map((item) => <button key={item.id} className={`nav-link${activeView === item.id ? ' active' : ''}`} onClick={() => chooseView(item.id)}>
          <span className="nav-glyph" aria-hidden="true">{item.glyph}</span><span>{item.label}</span>
          {item.id === 'claims' && counts.open > 0 && <span className="nav-count">{counts.open}</span>}
        </button>)}
      </nav>
      <div className="sidebar-divider" />
      <div className="sidebar-section-label network-label">Networks <span>{records.length}</span></div>
      <nav className="network-nav" aria-label="Filter by network">
        {networks.map((network) => <button key={network} className={`network-link${networkFilter === network ? ' selected' : ''}`} onClick={() => { setActiveView('wallets'); setNetworkFilter(network); setNavOpen(false); }}>
          <span className={`network-dot ${networkInfo[network].className}`} />{network}<span className="network-count">{counts.byNetwork[network] || 0}</span>
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="secure-card"><span className="secure-icon">✓</span><div><strong>Private by design</strong><small>Your data is scoped to your account.</small></div></div>
        <div className="sidebar-user"><span className="avatar">{(session.user.email || 'U').slice(0, 1).toUpperCase()}</span><div className="sidebar-user-copy"><strong>{session.user.email}</strong><small>Signed in</small></div><button className="signout-icon" onClick={signOut} aria-label="Sign out" title="Sign out">↗</button></div>
      </div>
    </aside>

    <div className="main-column">
      <header className="app-topbar">
        <div className="topbar-left"><button className="menu-toggle" onClick={() => setNavOpen(true)} aria-label="Open menu">☰</button><div className="breadcrumbs"><span>Workspace</span><b>/</b><strong>{currentTitle}</strong></div></div>
        <div className="topbar-right"><label className="search-box"><span aria-hidden="true">⌕</span><input ref={searchRef} aria-label="Search wallet records" placeholder="Search this register" value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>Ctrl K</kbd></label><button className="topbar-export" onClick={exportBackup} disabled={!records.length}>Export</button><span className="topbar-avatar">{(session.user.email || 'U').slice(0, 1).toUpperCase()}</span></div>
      </header>
      <main className="workspace">
        <div className="page-heading"><div><div className="eyebrow">{activeView === 'overview' ? 'Custody with a paper trail' : 'Ledgerlight workspace'}</div><h1>{activeView === 'overview' ? 'Recovery register' : currentTitle}</h1><p>{activeView === 'overview' ? 'A measured view of the wallet records and claims in your care.' : activeView === 'claims' ? 'Keep received claims and active reviews moving forward.' : activeView === 'activity' ? 'A recent trail of changes made in your private register.' : networkFilter === 'All networks' ? 'Your wallet records, authority notes, and case references.' : `Records filed under ${networkFilter}.`}</p></div>
          {activeView !== 'activity' && <button className="primary-action" onClick={startNew}><span>＋</span> Add record</button>}
        </div>
        {pageError && <div className="alert error" role="alert">{pageError}</div>}

        {activeView !== 'activity' && <section className="metric-grid" aria-label="Register summary">
          <article className="metric-card primary-metric"><div className="metric-top"><span>REGISTERED WALLETS</span><span className="metric-symbol">◈</span></div><strong>{records.length.toString().padStart(2, '0')}</strong><small>Across {networks.filter((network) => counts.byNetwork[network] > 0).length} networks</small><div className="metric-line"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div></article>
          <article className="metric-card"><div className="metric-top"><span>OPEN CLAIMS</span><span className="metric-icon amber">◎</span></div><strong>{counts.open.toString().padStart(2, '0')}</strong><small>Still in progress</small><div className="metric-foot"><span className="status-dot amber-dot" /> Active cases</div></article>
          <article className="metric-card"><div className="metric-top"><span>IN REVIEW</span><span className="metric-icon blue">↗</span></div><strong>{counts.review.toString().padStart(2, '0')}</strong><small>Identity or authority</small><div className="metric-foot"><span className="status-dot blue-dot" /> Needs attention</div></article>
          <article className="metric-card"><div className="metric-top"><span>RESOLVED</span><span className="metric-icon green">✓</span></div><strong>{counts.resolved.toString().padStart(2, '0')}</strong><small>Closed successfully</small><div className="metric-foot"><span className="status-dot green-dot" /> Complete</div></article>
        </section>}

        {activeView === 'activity' ? <section className="content-panel activity-panel"><div className="panel-heading"><div><span className="panel-kicker">REGISTER HISTORY</span><h2>Recent activity</h2></div><span className="panel-count">{events.length} entries</span></div>
          {!visibleEvents.length ? <div className="empty-state"><div className="empty-emblem">↗</div><strong>{query ? 'No matching activity' : 'No activity yet'}</strong><span>{query ? 'Try another search.' : 'Changes to your register will appear here.'}</span></div> : <div className="activity-list">{visibleEvents.map((event) => <div className="activity-row" key={event.id}><span className={`activity-mark ${event.action.toLowerCase()}`}>{event.action === 'Added' ? '+' : event.action === 'Deleted' ? '−' : '↻'}</span><div className="activity-copy"><strong>{event.action} record</strong><span>{event.label}</span></div><time>{new Date(event.created_at).toLocaleString()}</time></div>)}</div>}
        </section> : <section className="content-panel records-panel"><div className="panel-heading"><div><span className="panel-kicker">{activeView === 'claims' ? 'CLAIM WORKFLOW' : 'PRIVATE REGISTER'}</span><h2>{activeView === 'claims' ? 'Claims in progress' : activeView === 'overview' ? 'Recent records' : 'All wallet records'}</h2></div><div className="panel-heading-actions"><span className="panel-count">{visibleRecords.length} {visibleRecords.length === 1 ? 'record' : 'records'}</span>{activeView === 'overview' && records.length > 5 && <button className="quiet-action" onClick={() => chooseView('wallets')}>View all <span>→</span></button>}</div></div>
          <RecordTable records={activeView === 'overview' ? visibleRecords.slice(0, 5) : visibleRecords} loading={loading} query={query} onEdit={startEdit} onDelete={deleteRecord} />
        </section>}

        {activeView === 'overview' && <section className="lower-grid">
          <div className="content-panel network-panel"><div className="panel-heading"><div><span className="panel-kicker">DISTRIBUTION</span><h2>By network</h2></div><button className="quiet-action" onClick={() => chooseView('wallets')}>Browse <span>→</span></button></div>
            <div className="network-summary">{networks.map((network) => <button className="network-summary-row" key={network} onClick={() => { setNetworkFilter(network); setActiveView('wallets'); }}><NetworkMark network={network} /><span className="network-bar"><i style={{ width: `${records.length ? Math.max(6, counts.byNetwork[network] / records.length * 100) : 0}%` }} /></span><strong>{counts.byNetwork[network] || 0}</strong></button>)}</div>
          </div>
          <div className="side-note"><span className="note-kicker">A NOTE ON RECORDS</span><div className="note-mark">“</div><h2>Keep the record.<br />Keep the secrets out.</h2><p>Store public identifiers and case references here. Keep recovery phrases, private keys, and passwords somewhere else.</p><button onClick={exportBackup} disabled={!records.length}>Export a private backup <span>↗</span></button></div>
        </section>}
        <footer className="workspace-footer"><span>LEDGERLIGHT · PRIVATE RECOVERY REGISTER</span><span>Never store seed phrases, private keys, or wallet passwords.</span></footer>
      </main>
    </div>

    {modalOpen && <div className="scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header className="modal-head"><div><span className="panel-kicker">CASE REGISTER</span><h2 id="modal-title">{editingId ? 'Edit wallet record' : 'Add wallet record'}</h2></div><button className="close" onClick={() => setModalOpen(false)} aria-label="Close">×</button></header>
      <form className="modal-body" onSubmit={saveRecord}><div className="notice">Public identifiers and case references only. Never enter a seed phrase, private key, wallet password, or secret backup contents.</div><div className="form-grid">
        <label>Record label *<input required maxLength="100" value={draft.label} onChange={(event) => setDraft({ ...draft, label: event.target.value })} placeholder="Example: Estate file 24-018" /></label>
        <label>Network *<select required value={draft.network} onChange={(event) => setDraft({ ...draft, network: event.target.value })}><option value="">Choose network</option>{networks.map((network) => <option key={network}>{network}</option>)}</select></label>
        <label className="full">Public address<input maxLength="180" value={draft.address} onChange={(event) => setDraft({ ...draft, address: event.target.value })} placeholder="Public address only" /></label>
        <label>Record source *<input required maxLength="160" value={draft.source} onChange={(event) => setDraft({ ...draft, source: event.target.value })} placeholder="Intake ID, archive box, custodian" /></label>
        <label>Authorization basis *<select required value={draft.authorization} onChange={(event) => setDraft({ ...draft, authorization: event.target.value })}><option value="">Choose basis</option>{authorizationOptions.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Claim status<select value={draft.claim} onChange={(event) => setDraft({ ...draft, claim: event.target.value })}>{claims.map((claim) => <option key={claim}>{claim}</option>)}</select></label>
        <label>Claim / contact reference<input maxLength="160" value={draft.contact_ref} onChange={(event) => setDraft({ ...draft, contact_ref: event.target.value })} placeholder="Case ID only" /></label>
        <label className="full">Notes<textarea maxLength="1000" value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} placeholder="Evidence location or review steps. No secrets or sensitive personal data." /></label>
      </div><div className="modal-actions"><button type="button" className="outline" onClick={() => setModalOpen(false)}>Cancel</button><button className="primary-action" disabled={busy}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Save record'}</button></div></form>
    </section></div>}
  </div>;
}

export default App;
