import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import 'material-symbols/rounded.css';
import './styles/base.css';
import { App } from './app/App';

createRoot(document.getElementById('root')!).render(<App />);
