import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Fonts stay files: the page's security policy allows no data: fonts.
export default defineConfig({ plugins: [react()], build: { assetsInlineLimit: 0 } });
