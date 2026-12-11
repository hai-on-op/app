import { describe, expect, it } from 'vitest'
import { calculateVelodromeLpStakingApr } from './velodromeLpStaking'

describe('haiVELO/VELO staking rewards', () => {
    it('counts only rewards distributed to stakers even when the underlying LP has accrued trading fees', () => {
        const position = {
            totalStakedLp: 1000,
            userStakedLp: 100,
            lpPriceUsd: 1,
            userKiteStaked: 0,
            totalKiteStaked: 0,
            kitePrice: 1,
            dailyKiteReward: 0,
            haiRewardsApr: 0,
            tradingFeeApr: 0.166,
        }
        const unfunded = calculateVelodromeLpStakingApr(position)
        expect(unfunded.baseApr).toBe(0)
        expect(unfunded.components.map(({ source }) => source)).not.toContain('trading-fees')

        const funded = calculateVelodromeLpStakingApr({ ...position, haiRewardsApr: 0.04 })
        expect(funded.baseApr).toBe(0.04)
        expect(funded.boost.boostedApr).toBe(0.04)
    })
})
