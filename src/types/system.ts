import { type AnalyticsData } from '@hai-on-op/sdk'
import { TOKEN_LOGOS } from '~/utils/tokens'
import { SummaryCurrency, SummaryItemValue } from './vaults'

export type SystemSate = {
    currentRedemptionPrice: {
        value: string
    }
    currentRedemptionRate: {
        annualizedRate: string
    }
    globalDebt: string
    globalDebtCeiling: string
    perSafeDebtCeiling: string
}

export type TokenKey = keyof typeof TOKEN_LOGOS

export type EarnStrategyReward = {
    token: TokenKey
    emission: number
}

export type BoostAPRData = {
    totalBoostedValueParticipating: number
    baseAPR: number
    myBoost: number
    myValueParticipating: number
    myBoostedValueParticipating: number
    myBoostedShare: number
    myBoostedAPR: number
}

export type EarnBoostAPR = Pick<BoostAPRData, 'myBoost' | 'baseAPR' | 'myBoostedAPR'>

export type EarnCampaignDisplay = {
    label?: string
    startsAt?: number
    hasPosition?: boolean
    actionLabel?: string
    actionUnavailable?: string
    aprLabel?: string
    aprUnavailable?: boolean
    poolApr?: number
    walletBoost?: number
    // When the Base LP has no verified USD valuation, show its staked token quantities.
    lpStake?: { total: number; user?: number }
    rewardTokens?: TokenKey[]
}

export type Strategy = EarnCampaignDisplay & {
    pair: [TokenKey] | [TokenKey, TokenKey]
    rewards: EarnStrategyReward[]
    tvl: string
    apr: number
    userPosition?: string
    strategyType: 'hold' | 'borrow' | 'farm' | 'deposit' | 'stake'
    boostAPR?: EarnBoostAPR
    netApr?: number
    underlyingApr?: number
    stabilityFee?: number
} & (
        | {
              earnPlatform?: undefined
              earnAddress?: undefined
              earnLink?: string
          }
        | {
              earnPlatform: 'uniswap' | 'velodrome'
              earnAddress: string
              earnLink: string
          }
    )

export type TokenAnalyticsData = AnalyticsData['tokenAnalyticsData'][string] & {
    symbol: string
    tokenContract?: string
    collateralJoin?: string
}

export type CollateralDebt = {
    debtAmount: string
    debtCeiling: string
    ceilingPercent?: number
}

export type CollateralStat = {
    totalCollateral?: SummaryItemValue<SummaryCurrency>
    totalDebt?: SummaryItemValue<SummaryCurrency>
    ratio?: SummaryItemValue
    debt?: CollateralDebt
}
