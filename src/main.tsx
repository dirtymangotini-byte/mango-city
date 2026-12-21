import '@fontsource-variable/fraunces';
import '@fontsource-variable/instrument-sans';
import './styles.css';
import './styles-map.css';
import './styles-sheet.css';
import './styles-views.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
