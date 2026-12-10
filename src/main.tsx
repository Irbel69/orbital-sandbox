// Self-hosted fonts: JetBrains Mono for every label and value, Archivo (width axis) for the few placards.
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/archivo/wdth.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
