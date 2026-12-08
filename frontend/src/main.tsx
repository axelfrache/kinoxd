import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// No StrictMode: its double-mounted effects would boot two WebGL renderers and load every asset twice.
createRoot(document.getElementById('root')!).render(<App />);
