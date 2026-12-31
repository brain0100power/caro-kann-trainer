import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { memoryStore, openStore, type Store } from './storage/store';
import './styles.css';

async function load(store: Store) {
  const [{ attempts, damaged }, settings] = await Promise.all([store.loadAttempts(), store.loadSettings()]);
  return { store, initial: { attempts, damaged, settings } };
}

const { store, initial } = await openStore()
  .then(load)
  .catch((e: unknown) => {
    console.error('IndexedDB is unavailable', e);
    return load(memoryStore());
  });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App store={store} initial={initial} env={{ now: () => Date.now(), random: Math.random, newId: () => crypto.randomUUID() }} />
  </StrictMode>,
);
