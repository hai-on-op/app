import { expect, it } from 'vitest'
import { parseEther } from 'viem'
import { estimateDailyRewardsUsd, estimateUserDailyRewardsUsd, sortByApr } from '~/containers/AprAnalytics/utils'
import { getHaiAeroLpStrategy } from './haiAeroLpStaking'

const pool = { total: parseEther('100'), dailyKite: 50, kitePriceUsd: 1.5, unitPrice: 3 }

it('conserves the Base budget across both wallets and shows the same pool total for all viewers', () => {
    const noWallet = getHaiAeroLpStrategy(pool)!
    const a = getHaiAeroLpStrategy({ ...pool, user: parseEther('25'), boost: 2, weightedStake: 125 })!
    const b = getHaiAeroLpStrategy({ ...pool, user: parseEther('75'), boost: 1, weightedStake: 125 })!
    expect(a.boost?.myBoostedShare).toBe(0.4)
    expect(b.boost?.myBoostedShare).toBe(0.6)
    for (const value of [noWallet, a, b]) expect(estimateDailyRewardsUsd(value)).toBe(75)
    expect(estimateUserDailyRewardsUsd(noWallet)).toBeUndefined()
    expect(estimateUserDailyRewardsUsd(a)).toBe(30)
    expect(estimateUserDailyRewardsUsd(b)).toBe(45)
})

it('shows the funded pool average while waiting for complete weights and withholds unpriced APR', () => {
    const missingWeights = getHaiAeroLpStrategy({ ...pool, user: parseEther('5'), boost: 1 })!
    expect(missingWeights.poolApr).toBe(91.25)
    expect(missingWeights.boost).toBeNull()
    expect(estimateUserDailyRewardsUsd(missingWeights)).toBeUndefined()
    expect(getHaiAeroLpStrategy({ ...pool, unitPrice: undefined })?.aprUnavailable).toBe(true)
    expect(getHaiAeroLpStrategy({ ...pool, dailyKite: 0 })).toBeUndefined()
})

it('sorts wallet and pool estimates by their displayed APR and leaves unavailable estimates last', () => {
    const row = getHaiAeroLpStrategy(pool)!
    const lower = { ...row, id: 'lower', poolApr: 2, effectiveApr: 10 }
    const higher = { ...row, id: 'higher', poolApr: 4, effectiveApr: 1 }
    const missing = { ...row, id: 'missing', aprUnavailable: true }
    expect([missing, lower, higher].sort(sortByApr).map(({ id }) => id)).toEqual(['higher', 'lower', 'missing'])
})
