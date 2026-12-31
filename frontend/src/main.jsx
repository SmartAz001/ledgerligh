import React, { Component } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './style.css';

class StartupBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('Ledgerlight failed to render.', error);
  }

  render() {
    if (this.state.hasError) {
      return <main className="boot startup-error" role="alert">
        <div className="brand-lockup"><span className="brand-mark" aria-hidden="true"><span>LL</span></span><span className="brand-word">ledger<span>light</span></span></div>
        <h1>Ledgerlight could not start</h1>
        <p>The sign-in screen hit an unexpected error. Reload the page to try again.</p>
        <button className="startup-retry" onClick={() => window.location.reload()}>Reload Ledgerlight</button>
      </main>;
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <React.StrictMode>
      <StartupBoundary><App /></StartupBoundary>
    </React.StrictMode>
  );
  rootElement.dataset.mounted = 'true';
}
