import type { AprComponent, BoostData } from '../types'
import { calculateLPBoost } from './boost'

interface VelodromeLpStakingInput {
    haiRewardsApr: number // decimal, pre-computed with reward share
    dailyKiteReward: number
    kitePrice: number
    totalStakedLp: number
    userStakedLp: number
    lpPriceUsd: number
    userKiteStaked: number
    totalKiteStaked: number
}

interface VelodromeLpStakingResult {
    baseApr: number // decimal
    components: AprComponent[]
    boost: BoostData | null
    tvl: number
    userPosition: number
}

/**
 * haiVELO/VELO Velodrome LP Staking APR.
 *
 * Components:
 *   haiRewards  = shared HAI rewards APR (LP's proportional share)
 *   incentives  = KITE incentives APR
 *   net = haiRewards + incentives
 *
 * Boost applies ONLY to KITE incentives:
 *   boostedNet = haiRewards + (incentives * lpBoost)
 */
export function calculateVelodromeLpStakingApr(input: VelodromeLpStakingInput): VelodromeLpStakingResult {
    const {
        haiRewardsApr,
        dailyKiteReward,
        kitePrice,
        totalStakedLp,
        userStakedLp,
        lpPriceUsd,
        userKiteStaked,
        totalKiteStaked,
    } = input

    const totalStakedValueUsd = totalStakedLp * lpPriceUsd
    const userPositionUsd = userStakedLp * lpPriceUsd

    const incentivesApr =
        totalStakedValueUsd > 0 && kitePrice > 0 ? (dailyKiteReward * kitePrice * 365) / totalStakedValueUsd : 0

    const netApr = haiRewardsApr + incentivesApr

    // Boost
    const boostResult =
        userStakedLp > 0 && totalStakedLp > 0
            ? calculateLPBoost({
                  userStakingAmount: userKiteStaked,
                  totalStakingAmount: totalKiteStaked,
                  userLPPosition: userStakedLp,
                  totalPoolLiquidity: totalStakedLp,
              })
            : { lpBoost: 1 }
    const myBoost = boostResult.lpBoost ?? 1

    const boostedIncentivesApr = incentivesApr * myBoost
    const boostedNetApr = haiRewardsApr + boostedIncentivesApr

    return {
        baseApr: netApr,
        components: [
            {
                source: 'hai-rewards',
                apr: haiRewardsApr,
                boosted: false,
                label: 'HAI Rewards',
            },
            {
                source: 'kite-incentives',
                apr: incentivesApr,
                boosted: dailyKiteReward > 0 && userStakedLp > 0,
                label: 'KITE Incentives',
            },
        ],
        boost:
            dailyKiteReward > 0 && userStakedLp > 0
                ? {
                      myBoost,
                      baseApr: netApr,
                      boostedApr: boostedNetApr,
                      totalBoostedValueParticipating: totalStakedValueUsd,
                      myValueParticipating: userPositionUsd,
                      myBoostedValueParticipating: userPositionUsd * myBoost,
                      myBoostedShare: totalStakedValueUsd > 0 ? (userPositionUsd * myBoost) / totalStakedValueUsd : 0,
                  }
                : null,
        tvl: totalStakedValueUsd,
        userPosition: userPositionUsd,
    }
}
