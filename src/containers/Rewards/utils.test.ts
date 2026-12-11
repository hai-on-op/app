import { describe, expect, it } from 'vitest'
import {
    averageReportedBoosts,
    calcAverageBoost,
    calcMaxBoostPotential,
    getReportedBoosts,
    isPartialReportDay,
} from './utils'
import type { DailyUserData, StrategyPosition } from './types'

const minterPosition: StrategyPosition = {
    avgWeight: 16.5240455,
    avgUnboostedWeight: 10.8988385,
    avgTotalWeight: 29.21875,
    avgTotalUnboostedWeight: 19.4539655,
    avgPosition: 124.926931,
    avgTotalPosition: 231.268847,
    endOfDayWeight: 160,
    endOfDayBoost: 1 + 160 / 310,
    isDelayed: false,
}
const pool = 'lpStaking_BASE_HAIAERO_AERO'
const day: DailyUserData = {
    boosts: { minter: 1.000701, lpStaking_HAI_VELO_VELO: 2 },
    strategyPositions: {
        minter: { KITE: minterPosition },
        haiVELO: { HAI: { ...minterPosition, endOfDayBoost: 1.25 } },
        [pool]: { KITE: { ...minterPosition, endOfDayWeight: 100, endOfDayBoost: 1 } },
    },
    dailyEarned: {},
    dailyStrategyEarned: {},
    dailyStrategyShare: {},
    kiteStaked: 0,
    kiteShare: 0,
    hasBoostedPosition: true,
}

describe('reported reward weights', () => {
    it('marks only buckets ending after the report generation timestamp as partial', () => {
        const day = { dayTimestamp: Date.parse('2026-12-12T00:00:00Z') / 1000 }
        expect(isPartialReportDay(day, '2026-12-11T18:18:12Z')).toBe(true)
        expect(isPartialReportDay(day, '2026-12-12T00:00:00Z')).toBe(false)
        expect(isPartialReportDay(day, '2026-12-12T11:10:00Z')).toBe(false)
    })

    it('keeps the earlier combined LP record separate from the named LP campaigns', () => {
        expect(
            getReportedBoosts({
                ...day,
                strategyPositions: { lpStaking: { KITE: minterPosition }, minter: { OP: minterPosition } },
            })
        ).toEqual({ lpStaking: minterPosition.endOfDayBoost })
    })

    it('uses the distributor position records including exact 1× stakes', () => {
        expect(getReportedBoosts(day)).toEqual({ minter: 1 + 160 / 310, [pool]: 1, haiVELO: 1.25 })
        expect(day.boosts.minter).toBe(1.000701)
    })

    it('uses the campaign reward token and keeps differing token-specific weights for other programs', () => {
        const other = { ...minterPosition, endOfDayBoost: 2 }
        expect(
            getReportedBoosts({
                ...day,
                strategyPositions: {
                    haiAERO: { HAI: minterPosition, KITE: other },
                    LP: { OP: minterPosition, KITE: other },
                },
            })
        ).toEqual({ haiAERO: minterPosition.endOfDayBoost, 'LP (OP)': minterPosition.endOfDayBoost, 'LP (KITE)': 2 })
    })

    it('uses average weights to estimate a fixed budget at 2×', () => {
        const position = {
            ...minterPosition,
            avgWeight: 15,
            avgUnboostedWeight: 10,
            avgTotalWeight: 35,
            endOfDayBoost: 1.9,
        }
        expect(calcMaxBoostPotential(position, 70, 30)?.maxEarned).toBeCloseTo(35)
        expect(calcMaxBoostPotential({ ...position, avgTotalWeight: 0 }, 70, 30)).toBeNull()
    })

    it('averages days with a closing position and keeps legacy reports readable', () => {
        const legacy = {
            ...day,
            strategyPositions: undefined,
            dailyStrategyEarned: { minter: { KITE: 10 } },
            boosts: { minter: 2 },
        }
        const closed = { ...day, strategyPositions: { minter: { KITE: { ...minterPosition, endOfDayWeight: 0 } } } }
        expect(getReportedBoosts({ ...legacy, strategyPositions: {} })).toEqual({})
        expect(getReportedBoosts({ ...legacy, dailyStrategyEarned: {} })).toEqual({})
        expect(averageReportedBoosts([legacy, day, closed])).toEqual({
            minter: (2 + 1 + 160 / 310) / 2,
            [pool]: 1,
            haiVELO: 1.25,
        })
        expect(calcAverageBoost({ a: 1, b: 2 })).toBe(1.5)
        expect(calcAverageBoost({})).toBeUndefined()
    })
})
