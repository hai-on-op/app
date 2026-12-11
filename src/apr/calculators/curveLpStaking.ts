import type { AprComponent, BoostData, CurveLpInput } from '../types'

export function calculateCurveLpStakingApr(input: CurveLpInput & { kitePrice: number }) {
    const {
        curveVApy,
        dailyKiteReward,
        kitePrice,
        lpPriceUsd,
        totalStakedLp,
        userStakedLp,
        weightedStake,
        walletBoost,
    } = input
    const tvl = totalStakedLp * lpPriceUsd
    const userPosition = userStakedLp * lpPriceUsd
    const annualRewards = dailyKiteReward * kitePrice * 365
    const poolIncentives = tvl > 0 ? annualRewards / tvl : 0
    const poolApr = curveVApy + poolIncentives
    let boost: BoostData | null = null
    let incentivesApr = poolIncentives

    if (annualRewards > 0 && userPosition > 0 && walletBoost !== undefined && weightedStake && weightedStake > 0) {
        // Each reward dollar is split across the entire pool's boosted principal.
        const weightedValue = weightedStake * lpPriceUsd
        incentivesApr = annualRewards / weightedValue
        boost = {
            myBoost: walletBoost,
            baseApr: curveVApy + incentivesApr,
            boostedApr: curveVApy + walletBoost * incentivesApr,
            totalBoostedValueParticipating: weightedValue,
            myValueParticipating: userPosition,
            myBoostedValueParticipating: userPosition * walletBoost,
            myBoostedShare: (userStakedLp * walletBoost) / weightedStake,
        }
    }

    const components: AprComponent[] = [
        { source: 'underlying-yield', apr: curveVApy, boosted: false, label: 'Underlying LP APY' },
        { source: 'kite-incentives', apr: incentivesApr, boosted: !!boost, label: 'KITE Incentives' },
    ]
    return { baseApr: boost?.baseApr ?? poolApr, poolApr, incentivesApr, components, boost, tvl, userPosition }
}
