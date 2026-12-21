import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `base: './'` keeps asset paths relative, so the same build works on
// https://<user>.github.io/mango-city/ and on localhost.
export default defineConfig({
  base: './',
  plugins: [react()],
});
