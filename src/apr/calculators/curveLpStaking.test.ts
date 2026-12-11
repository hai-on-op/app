import { describe, expect, it } from 'vitest'
import { calculateCurveLpStakingApr } from './curveLpStaking'

const pool = { totalStakedLp: 100, lpPriceUsd: 1, dailyKiteReward: 50, kitePrice: 1, curveVApy: 0.03 }

describe('HAI/BOLD reward allocation', () => {
    it('allocates the daily budget once across boosted positions and preserves Curve yield', () => {
        const inputs = [
            { userStakedLp: 25, walletBoost: 2 },
            { userStakedLp: 75, walletBoost: 1 },
        ]
        const wallets = inputs.map((wallet) => calculateCurveLpStakingApr({ ...pool, ...wallet, weightedStake: 125 }))
        const rewards = wallets.map(
            (wallet) => ((wallet.boost!.boostedApr - pool.curveVApy) * wallet.userPosition) / 365
        )
        expect(rewards[0]).toBeCloseTo(20)
        expect(rewards[1]).toBeCloseTo(30)
        expect(wallets[0].boost!.myBoostedShare + wallets[1].boost!.myBoostedShare).toBeCloseTo(1)
        expect(wallets[0].boost!.baseApr).toBeCloseTo(pool.curveVApy + (365 * 50) / 125)
    })

    it('shows the pool estimate when wallet weights are unavailable', () => {
        const result = calculateCurveLpStakingApr({ ...pool, userStakedLp: 25, walletBoost: 2 })
        expect(result.baseApr).toBeCloseTo(pool.curveVApy + (365 * 50) / 100)
        expect(result.boost).toBeNull()
    })

    it('leaves only underlying Curve yield when incentives stop', () => {
        const result = calculateCurveLpStakingApr({
            ...pool,
            dailyKiteReward: 0,
            userStakedLp: 50,
            walletBoost: 2,
            weightedStake: 150,
        })
        expect(result.baseApr).toBe(pool.curveVApy)
        expect(result.boost).toBeNull()
    })
})
