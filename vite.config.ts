import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import vercel from 'vite-plugin-vercel'
import { visualizer } from 'rollup-plugin-visualizer'
import tsConfigPaths from 'vite-tsconfig-paths'
// https://vitejs.dev/config/

export default defineConfig(() => {
    const shouldAnalyzeBundle = process.env.ANALYZE_BUNDLE === '1'
    const isSandboxedTestEnv = Boolean(process.env.CI || process.env.CODEX_CI || process.env.CODEX_SANDBOX)

    return {
        resolve: {
            dedupe: ['buffer', 'bn.js', 'keccak', 'ethers'],
        },
        plugins: [
            react(),
            vercel(),
            tsConfigPaths(),
            shouldAnalyzeBundle &&
                visualizer({
                    filename: 'build/bundle-stats.html',
                    gzipSize: true,
                    brotliSize: true,
                    open: false,
                    template: 'treemap',
                }),
        ].filter(Boolean),
        vercel: {
            expiration: 25,
            additionalEndpoints: [
                {
                    source: './src/api/hai/total-supply.ts',
                    destination: `/api/hai/total-supply`,
                    addRoute: true,
                },
                {
                    source: './src/api/hai/circulating-supply.ts',
                    destination: `/api/hai/circulating-supply`,
                    addRoute: true,
                },
                {
                    source: './src/api/kite/total-supply.ts',
                    destination: `/api/kite/total-supply`,
                    addRoute: true,
                },
                {
                    source: './src/api/kite/circulating-supply.ts',
                    destination: `/api/kite/circulating-supply`,
                    addRoute: true,
                },
                {
                    source: './src/api/rewards/latest-transfers.ts',
                    destination: '/api/rewards/latest-transfers',
                    addRoute: true,
                },
                {
                    source: './src/api/rewards/report.ts',
                    destination: `/api/rewards/report`,
                    addRoute: true,
                },
            ],
        },
        optimizeDeps: {
            esbuildOptions: {
                // Node.js global to browser globalThis
                define: {
                    global: 'globalThis',
                },
            },
        },
        build: {
            minify: 'terser',
            outDir: 'build',
        },
        test: {
            globals: true,
            environment: 'jsdom',
            setupFiles: './src/setupTests.ts',
            deps: {
                optimizer: {
                    // Vitest's optimizer path starts a Vite server, which fails in CI/sandbox.
                    ssr: {
                        enabled: !isSandboxedTestEnv,
                    },
                    web: {
                        enabled: !isSandboxedTestEnv,
                    },
                },
            },
        },
    }
})
