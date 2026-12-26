import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app.tsx';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no element with the ID "root"');

// The web version is served by the server it talks to. The desktop app passes a chosen address.
createRoot(root).render(
  <StrictMode>
    <App serverAddress={window.location.origin} />
  </StrictMode>,
);
