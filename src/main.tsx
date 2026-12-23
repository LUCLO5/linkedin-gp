import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/style.css';
import './ui/menu.css';
import './ui/hud.css';

createRoot(document.getElementById('root')!).render(<App />);
