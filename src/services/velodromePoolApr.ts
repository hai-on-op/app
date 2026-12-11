import { formatUnits } from 'ethers/lib/utils'
import type { VelodromeLpData } from '~/hooks/useVelodrome'

export type VelodromeLpValueResult = {
    tvlUsd: number
    lpPriceUsd: number
    reserve0Formatted: number // haiVELO or first token
    reserve1Formatted: number // VELO or second token
    totalSupplyFormatted: number
}

/**
 * Calculate LP value for Velodrome stable pools.
 *
 * For stable pools like haiVELO/VELO that trade near 1:1:
 * - TVL = veloPrice * (reserve0 + reserve1)
 * - LP Token Price = TVL / totalSupply
 *
 * This simplified method works well when token ratios are close to 1:1.
 * Per the DeFi analyst: "for the haiVELO/VELO LP TVL, when ratios are not too far off,
 * velodrome treats it as 1:1. basically takes the price of VELO and multiplies it by
 * the total amount of VELO + haiVELO tokens for TVL"
 */
export function calculateVelodromeLpValue(params: {
    reserve0: string // Raw reserve (18 decimals typically)
    reserve1: string
    totalSupply: string // liquidity field from Sugar
    veloPrice: number
    decimals?: number
}): VelodromeLpValueResult {
    const { reserve0, reserve1, totalSupply, veloPrice, decimals = 18 } = params

    // Convert from raw values to human-readable
    const reserve0Formatted = Number(formatUnits(reserve0 || '0', decimals))
    const reserve1Formatted = Number(formatUnits(reserve1 || '0', decimals))
    const totalSupplyFormatted = Number(formatUnits(totalSupply || '0', decimals))

    // For stable pools, treat tokens as 1:1 and use VELO price for both
    const totalTokens = reserve0Formatted + reserve1Formatted
    const tvlUsd = totalTokens * veloPrice

    // LP token price
    const lpPriceUsd = totalSupplyFormatted > 0 ? tvlUsd / totalSupplyFormatted : 0

    return {
        tvlUsd,
        lpPriceUsd,
        reserve0Formatted,
        reserve1Formatted,
        totalSupplyFormatted,
    }
}

/**
 * Calculate LP value from VelodromeLpData (from Sugar contract)
 */
export function calculateVelodromeLpValueFromPool(pool: VelodromeLpData, veloPrice: number): VelodromeLpValueResult {
    return calculateVelodromeLpValue({
        reserve0: pool.reserve0,
        reserve1: pool.reserve1,
        totalSupply: pool.liquidity,
        veloPrice,
        decimals: pool.decimals,
    })
}

/**
 * Calculate HAI reward share for LP stakers based on TVL proportion.
 *
 * HAI rewards are shared between:
 * - haiVELO depositors (collateral in vaults)
 * - haiVELO/VELO LP stakers
 *
 * The share is proportional to TVL:
 * lpShare = lpStakedTvlUsd / (lpStakedTvlUsd + haiVeloDepositTvlUsd)
 */
export function calculateHaiRewardShare(params: { lpStakedTvlUsd: number; haiVeloDepositTvlUsd: number }): {
    lpShare: number
    haiVeloShare: number
    totalParticipatingTvl: number
} {
    const { lpStakedTvlUsd, haiVeloDepositTvlUsd } = params

    const totalParticipatingTvl = lpStakedTvlUsd + haiVeloDepositTvlUsd

    if (totalParticipatingTvl <= 0) {
        return { lpShare: 0, haiVeloShare: 0, totalParticipatingTvl: 0 }
    }

    const lpShare = lpStakedTvlUsd / totalParticipatingTvl
    const haiVeloShare = haiVeloDepositTvlUsd / totalParticipatingTvl

    return { lpShare, haiVeloShare, totalParticipatingTvl }
}

/**
 * Calculate APR from HAI rewards for LP stakers.
 *
 * Formula:
 * - Weekly HAI reward = latestTransferAmount (raw, already in 7-day window)
 * - Daily HAI reward = weeklyReward / 7
 * - LP's daily HAI reward = dailyReward * lpShare
 * - Annual LP HAI reward USD = lpDailyReward * 365 * haiPrice
 * - HAI APR = annualRewardUsd / lpStakedTvlUsd
 */
export function calculateHaiRewardsApr(params: {
    weeklyHaiReward: number // HAI amount over 7 days
    haiPrice: number
    lpShare: number // Proportion of rewards going to LP stakers
    lpStakedTvlUsd: number
}): { haiApr: number; dailyHaiRewardUsd: number; annualHaiRewardUsd: number } {
    const { weeklyHaiReward, haiPrice, lpShare, lpStakedTvlUsd } = params

    if (lpStakedTvlUsd <= 0) {
        return { haiApr: 0, dailyHaiRewardUsd: 0, annualHaiRewardUsd: 0 }
    }

    // Calculate LP's share of daily rewards
    const dailyHaiReward = weeklyHaiReward / 7
    const lpDailyHaiReward = dailyHaiReward * lpShare
    const dailyHaiRewardUsd = lpDailyHaiReward * haiPrice

    // Annualize
    const annualHaiRewardUsd = dailyHaiRewardUsd * 365
    const haiApr = annualHaiRewardUsd / lpStakedTvlUsd

    return { haiApr, dailyHaiRewardUsd, annualHaiRewardUsd }
}

/**
 * Calculate KITE incentives APR for LP staking.
 * Same formula as Curve LP staking.
 */
export function calculateKiteIncentivesApr(params: {
    dailyKiteReward: number
    kitePrice: number
    totalStakedValueUsd: number
}): number {
    const { dailyKiteReward, kitePrice, totalStakedValueUsd } = params

    if (totalStakedValueUsd <= 0 || kitePrice <= 0) {
        return 0
    }

    const annualKiteRewardUsd = dailyKiteReward * 365 * kitePrice
    const incentivesApr = annualKiteRewardUsd / totalStakedValueUsd

    return incentivesApr
}
