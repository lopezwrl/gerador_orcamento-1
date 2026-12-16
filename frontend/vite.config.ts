import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/static/spa/',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, '../orcatech/static/spa'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          motion: ['framer-motion'],
          three: ['three'],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:5000',
      '/stream': 'http://127.0.0.1:5000',
      '/progresso': 'http://127.0.0.1:5000',
      '/status': 'http://127.0.0.1:5000',
      '/gerar_pdf': 'http://127.0.0.1:5000',
      '/gerar_pdf_historico': 'http://127.0.0.1:5000',
      '/orcamento/pdf': 'http://127.0.0.1:5000',
      '/static/logos': 'http://127.0.0.1:5000',
    },
  },
});
