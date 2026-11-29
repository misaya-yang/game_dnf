import {createRoot} from 'react-dom/client';
import {App} from './ui/App';
createRoot(document.getElementById('root')!).render(<App/>);

if(import.meta.env.DEV)void import('./game/feel/tuningPanel').then(({installHitFeelPanel})=>installHitFeelPanel());
