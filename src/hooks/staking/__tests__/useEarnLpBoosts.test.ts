import { expect, it } from 'vitest'
import { parseEther, type Address } from 'viem'
import { normalizedLpStake } from '../haiAeroLpWeights'
import { estimateAeroLpReturns } from '../haiAeroLpValuation'
import { estimatedLpBoost } from '../useEarnLpBoosts'

const account: Address = '0x1111111111111111111111111111111111111111'
const other: Address = '0x2222222222222222222222222222222222222222'
const stake = (user: number, total: number) => ({
    account,
    timestamp: Math.floor(Date.now() / 1000),
    rewardStake: { user: BigInt(user), total: BigInt(total) },
})

it('uses the relative KITE and LP shares and caps a wallet’s reward weight at 2×', () => {
    const lp = stake(20, 100)
    expect(estimatedLpBoost(account, lp, stake(1, 10))).toBe(1.5)
    expect(estimatedLpBoost(account, lp, stake(5, 10))).toBe(2)
    expect(estimatedLpBoost(account, lp, stake(0, 10))).toBe(1)
    expect(estimatedLpBoost(account, lp, stake(0, 0))).toBe(1)
})

it('withholds a multiplier for absent positions, missing or stale reads, or a different wallet', () => {
    const lp = stake(2, 5)
    const kite = stake(1, 10)
    expect(estimatedLpBoost(account, stake(0, 5), kite)).toBeUndefined()
    expect(estimatedLpBoost(undefined, lp, kite)).toBeUndefined()
    expect(estimatedLpBoost(account, lp, undefined)).toBeUndefined()
    expect(estimatedLpBoost(account, { ...lp, account: other }, kite)).toBeUndefined()
    expect(estimatedLpBoost(account, lp, { ...kite, account: other })).toBeUndefined()
    expect(estimatedLpBoost(account, lp, { ...kite, timestamp: kite.timestamp - 120 })).toBeUndefined()
    expect(estimatedLpBoost(account, lp, stake(5, 4))).toBeUndefined()
})

it('normalizes the fixed budget across the complete set of LP and KITE weights', () => {
    // A owns 1/4 of LP and all KITE; B owns the other 3/4 with no KITE.
    // A's 2× bonus adds only 25 LP to the 100 LP denominator.
    const weightedStake = normalizedLpStake(parseEther('100'), parseEther('500'), [
        { lp: parseEther('25'), kite: parseEther('500') },
    ])
    expect(weightedStake).toBe(125)
    const inputs = { dailyKite: 1, kitePriceUsd: 1, unitPrice: 2, total: parseEther('100'), weightedStake }
    const a = estimateAeroLpReturns({ ...inputs, user: parseEther('25'), boost: 2 })
    const b = estimateAeroLpReturns({ ...inputs, user: parseEther('75'), boost: 1 })
    expect(a.tvlUsd).toBe(200)
    expect(a.userPositionUsd).toBe(50)
    expect(a.poolApr).toBe(365 / 200)
    expect(a.baseApr).toBe(365 / 250)
    expect(a.personalApr).toBe((2 * 365) / 250)
    expect(a.personalApr! * 50 + b.personalApr! * 150).toBeCloseTo(365)
})

it('preserves partial metrics and withholds wallet APR without an eligible wallet stake', () => {
    const total = parseEther('1')
    const prices = { unitPrice: 2, dailyKite: 1, kitePriceUsd: 1 }
    expect(estimateAeroLpReturns({ ...prices, total, user: total, boost: 2 }).personalApr).toBeUndefined()
    expect(estimateAeroLpReturns({ ...prices, total: BigInt(0), user: BigInt(0) })).toEqual({
        tvlUsd: 0,
        userPositionUsd: 0,
        poolApr: undefined,
        baseApr: undefined,
        personalApr: undefined,
    })
    expect(
        estimateAeroLpReturns({ ...prices, total, user: BigInt(0), weightedStake: 1, boost: 1 }).personalApr
    ).toBeUndefined()
    expect(estimateAeroLpReturns({ ...prices, total, user: total, unitPrice: undefined }).tvlUsd).toBeUndefined()
    expect(estimateAeroLpReturns({ ...prices, total, user: total, weightedStake: 2, boost: 2 }).personalApr).toBe(
        365 / 2
    )
    expect(() => normalizedLpStake(total, total, [])).toThrow('Incomplete')
})
