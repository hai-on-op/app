import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
})

it('uses the managed Optimism and Base RPCs on an allowed app origin', async () => {
    vi.stubEnv('VITE_RPC_APP_ORIGINS', window.location.origin)
    vi.stubEnv('VITE_MAINNET_PUBLIC_RPC', 'https://legacy-op.example')
    vi.stubEnv('VITE_PUBLIC_BASE_RPC', 'https://legacy-base.example')
    vi.stubEnv('VITE_OP_APP_RPC', 'https://managed-op.example')
    vi.stubEnv('VITE_BASE_APP_RPC', 'https://managed-base.example')

    const { getAeroV2Provider } = await import('./providers')

    expect(getAeroV2Provider(10).connection.url).toBe('https://managed-op.example')
    expect(getAeroV2Provider(8453).connection.url).toBe('https://managed-base.example')
})
