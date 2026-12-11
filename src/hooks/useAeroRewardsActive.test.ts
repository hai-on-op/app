import { act, renderHook } from '@testing-library/react-hooks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AERO_REWARDS_START_TIME, getStakingRewards, getVaultRewardRates } from '~/utils/rewards'
import { useAeroRewardsActive } from './useAeroRewardsActive'

describe('Aero reward campaign cutover', () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it('updates an open page at the first eligible Optimism block timestamp', () => {
        vi.useFakeTimers()
        vi.setSystemTime(AERO_REWARDS_START_TIME - 1)
        const { result, unmount } = renderHook(useAeroRewardsActive)
        expect(result.current).toBe(false)
        act(() => {
            vi.advanceTimersByTime(1)
        })
        expect(result.current).toBe(true)
        unmount()
    })

    it('keeps exactly three 50 KITE/day campaigns after the change', () => {
        const eligible = (rates: Record<string, { KITE: number }>) =>
            Object.fromEntries(
                Object.entries(rates)
                    .filter(([, rate]) => rate.KITE > 0)
                    .map(([id, rate]) => [id, rate.KITE])
            )
        expect(eligible(getVaultRewardRates(true))).toEqual({ HAIAEROV2: 50 })
        expect(eligible(getStakingRewards(true))).toEqual({ 'lp-hai-aero-aero': 50, 'lp-hai-bold-curve': 50 })
        expect(eligible(getStakingRewards(false))).toEqual({ 'lp-hai-velo-velo': 25, 'lp-hai-bold-curve': 50 })
    })
})
