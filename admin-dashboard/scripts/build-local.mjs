import { build } from 'vite';

// Explicit opt-in for previewing a production bundle against the local backend.
process.env.VITE_ALLOW_LOCALHOST_BUILD = 'true';
await build();
