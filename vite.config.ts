import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) {
              return 'vendor-react';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('zustand') || id.includes('immer') || id.includes('dexie')) {
              return 'vendor-state';
            }
            return 'vendor-misc';
          }
          if (id.includes('/src/data/storyEvents')) {
            return 'world-stories';
          }
          if (id.includes('/src/data/')) {
            return 'world-data';
          }
          if (id.includes('/src/components/tabs/ScheduleMatchTab') || id.includes('/src/components/tabs/TrainingMedicalTab')) {
            return 'ui-gameplay';
          }
          if (id.includes('/src/components/tabs/')) {
            return 'ui-ecosystem';
          }
        },
      },
    },
  },
});
