import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import { installEnterNext } from './enterNext.js';

installEnterNext();

createRoot(document.getElementById('root')).render(<App />);
