import '@fontsource-variable/inter';
import '@fontsource/eb-garamond/500.css';
import '@fontsource/eb-garamond/600.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './ui/App';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
