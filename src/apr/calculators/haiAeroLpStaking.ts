import { formatEther } from 'viem'
import { estimateAeroLpReturns } from '~/hooks/staking/haiAeroLpValuation'
import type { AeroLpRewardInput, StrategyAprResult } from '../types'

export function getHaiAeroLpStrategy(input: AeroLpRewardInput): StrategyAprResult | undefined {
    const { total, user, dailyKite, kitePriceUsd, unitPrice, weightedStake } = input
    if (!dailyKite) return undefined
    const { tvlUsd, userPositionUsd, poolApr, baseApr, personalApr } = estimateAeroLpReturns(input)
    const userPosition = userPositionUsd ?? 0
    const boost =
        personalApr !== undefined && baseApr !== undefined && weightedStake && unitPrice && input.boost
            ? {
                  myBoost: input.boost,
                  baseApr,
                  boostedApr: personalApr,
                  totalBoostedValueParticipating: weightedStake * unitPrice,
                  myValueParticipating: userPosition,
                  myBoostedValueParticipating: userPosition * input.boost,
                  myBoostedShare: (userPosition * input.boost) / (weightedStake * unitPrice),
              }
            : null
    const dailyValueUsd = dailyKite * (kitePriceUsd || 0)
    const rewardRate = baseApr ?? poolApr ?? 0

    return {
        id: 'haiaero-v2-aero-lp',
        type: 'stake',
        pair: ['haiAERO v2', 'AERO'],
        poolApr,
        baseApr: rewardRate,
        effectiveApr: personalApr ?? rewardRate,
        aprUnavailable: poolApr === undefined,
        components: [{ source: 'kite-incentives', apr: rewardRate, boosted: !!boost, label: 'KITE incentives' }],
        boost,
        tvl: tvlUsd ?? 0,
        userPosition,
        rewards: [{ token: 'KITE', emission: dailyKite }],
        positionTokens: [
            {
                symbol: 'haiAERO v2/AERO LP',
                totalAmount: Number(formatEther(total ?? BigInt(0))),
                userAmount: Number(formatEther(user ?? BigInt(0))),
                priceUsd: unitPrice ?? 0,
                totalValueUsd: tvlUsd ?? 0,
                userValueUsd: userPosition,
            },
        ],
        rewardTokens: [
            {
                symbol: 'KITE',
                dailyEmission: dailyKite,
                priceUsd: kitePriceUsd || 0,
                dailyValueUsd,
                annualValueUsd: 365 * dailyValueUsd,
            },
        ],
        loading: total === undefined,
    }
}
