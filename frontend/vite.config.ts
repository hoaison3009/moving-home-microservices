import {defineConfig} from 'vite';
export default defineConfig({server:{port:5173,proxy:{'/api':{target:process.env.GATEWAY||'http://localhost:3000',changeOrigin:true}}}});
