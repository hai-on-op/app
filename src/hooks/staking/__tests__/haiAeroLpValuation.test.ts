import { afterEach, expect, it, vi } from 'vitest'
import { parseEther } from 'viem'

import { haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { baseStakingClient } from '../useHaiAeroLpPosition'
import { readAeroLpMarket, readBaseAeroUsd } from '../haiAeroLpValuation'

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

it('prices the verified reserves using both directions of the v2 pool quote', async () => {
    const values = [
        pool.aero,
        pool.haiAero,
        [parseEther('10'), parseEther('5'), BigInt(1)],
        parseEther('5'),
        parseEther('0.0002'),
        parseEther('0.00005'),
        BigInt(10),
        BigInt(8453),
    ]
    const mock = vi.spyOn(baseStakingClient, 'multicall').mockResolvedValue(values)
    // 10 new AERO plus 5 wrappers worth 2 AERO each, divided over 5 LP.
    expect(await readAeroLpMarket()).toEqual({ aeroPerLp: 4, timestamp: 10 })
    mock.mockResolvedValue(['0x940181a94A35A4569E4529A3CDfB74e38FD98631', ...values.slice(1)])
    await expect(readAeroLpMarket()).rejects.toThrow('Unexpected')
})

it('does not accept the legacy AERO price for the new Base asset', async () => {
    const legacy = 'base:0x940181a94a35a4569e4529a3cdfb74e38fd98631'
    const request = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
            coins: { [legacy]: { price: 2, timestamp: 100, decimals: 18 } },
        }),
    })
    vi.stubGlobal('fetch', request)
    await expect(readBaseAeroUsd()).rejects.toThrow('Missing')
    expect(request.mock.calls[0][0]).toContain(pool.aero.toLowerCase())
})
