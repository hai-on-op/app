import { afterEach, describe, expect, it, vi } from 'vitest'
import { underlyingAPRService } from './underlyingAPRService'
import { AERO_REWARDS_START_TIME } from '~/utils/rewards'

const transfer = vi.hoisted(() => vi.fn())
vi.mock('~/utils', () => ({ VITE_MAINNET_PUBLIC_RPC: '' }))
vi.mock('~/services/haiVeloService', () => ({
    fetchHaiVeloLatestTransferAmount: transfer,
    HAIVELO_V1_DEPOSITER_ADDRESS: '',
    HAI_REWARD_DISTRIBUTOR_ADDRESS: '',
}))
vi.mock('~/services/minterProtocol/registry', () => ({ HAI_AERO_DEPOSITER_ADDRESS: '' }))

describe('vault deposit grants at the rewards schedule transition', () => {
    afterEach(() => {
        vi.useRealTimers()
        underlyingAPRService.clearCache()
    })
    it('stops annualizing historical HAI transfers, including a positive rate cached before cutoff', async () => {
        vi.useFakeTimers()
        vi.setSystemTime(AERO_REWARDS_START_TIME - 1)
        transfer.mockResolvedValue(700)
        const previous = await underlyingAPRService.getUnderlyingAPR('HAIVELOV2')
        expect(previous.underlyingAPR).toBeGreaterThan(0)

        vi.setSystemTime(AERO_REWARDS_START_TIME)
        const results = await underlyingAPRService.getAllUnderlyingAPRs([
            'HAIVELO',
            'HAIVELOV2',
            'HAIVELO_V2',
            'HAIAERO',
        ])
        expect(results.map(({ underlyingAPR }) => underlyingAPR)).toEqual([0, 0, 0, 0])
        expect(transfer).toHaveBeenCalledTimes(1)
    })
})
