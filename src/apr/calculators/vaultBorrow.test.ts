import { describe, expect, it } from 'vitest'
import { calculateVaultBorrowApr, getHaiAeroBorrowApr } from './vaultBorrow'

describe('haiAERO v2 borrower rewards', () => {
    const sole = { blockNumber: 1, totalDebt: 160, walletDebts: { alice: 160 } }

    it('allocates the single daily budget to the sole borrower despite a doubled weight', () => {
        const result = getHaiAeroBorrowApr(sole, 50, 0.44, 1.535, 'Alice', 160)!
        expect(result.boost).toMatchObject({ myBoost: 2, myBoostedShare: 1 })
        expect((result.boost!.boostedApr * 160 * 1.535) / 365 / 0.44).toBeCloseTo(50)
        expect(result.baseApr * 2).toBe(result.boost!.boostedApr)
    })

    it('normalizes distinct owner weights across the entire debt-weighted campaign', () => {
        const snapshot = { blockNumber: 1, totalDebt: 4, walletDebts: { alice: 1, bob: 3 } }
        const [alice, bob] = ['alice', 'bob'].map((user) => getHaiAeroBorrowApr(snapshot, 50, 1, 1, user)!.boost!)
        expect(alice.myBoost).toBe(1.25)
        expect(bob.myBoost).toBe(1.75)
        expect(alice.myBoostedShare).toBeCloseTo(5 / 26)
        expect(bob.myBoostedShare).toBeCloseTo(21 / 26)
        expect((alice.boostedApr + 3 * bob.boostedApr) / 365).toBeCloseTo(50)
    })

    it('omits a personal percentage for missing owners and independently changed positions', () => {
        expect(getHaiAeroBorrowApr(sole, 50, 1, 1)?.boost).toBeNull()
        expect(getHaiAeroBorrowApr(sole, 50, 1, 1, 'bob')?.boost).toBeNull()
        expect(getHaiAeroBorrowApr(sole, 50, 1, 1, 'alice', 0)?.boost).toBeNull()
        expect(getHaiAeroBorrowApr(sole, 50, 1, 1, 'alice', Infinity)?.boost).toBeNull()
        expect(getHaiAeroBorrowApr({ ...sole, totalDebt: 1000 }, 50, 1, 1, 'alice')).toBeUndefined()
        expect(getHaiAeroBorrowApr(sole, 50, 0, 1, 'alice')).toBeUndefined()
    })

    it('uses confirmed accrued debt and the same normalized APR in the shared APR engine', () => {
        const result = calculateVaultBorrowApr({
            collateralId: 'HAIAEROV2',
            totalMinted: '1',
            userDebtMapping: {},
            userPositionDebt: 0,
            borrowerSnapshot: sole,
            dailyKiteReward: 50,
            kitePrice: 1,
            haiPrice: 2,
            usersStakingData: {},
            totalKiteStaked: 0,
            userAddress: 'alice',
        })
        expect(result.userPosition).toBe(320)
        expect(result.tvl).toBe(320)
        expect(result.boost?.myBoostedShare).toBe(1)
        expect(result.boost?.myBoost).toBe(2)
        expect(result.baseApr).toBe((365 * 50) / 640)
        expect(result.poolApr).toBe((365 * 50) / 320)
    })

    it('accrues indexed principal for the pool APR and its debt breakdown while the owner snapshot is unavailable', () => {
        const input = {
            collateralId: 'HAIAEROV2',
            totalMinted: '160',
            accumulatedRate: '1.25',
            userDebtMapping: {},
            userPositionDebt: 20,
            dailyKiteReward: 50,
            kitePrice: 1,
            haiPrice: 2,
            usersStakingData: {},
            totalKiteStaked: 0,
            userAddress: 'alice',
        }
        expect(calculateVaultBorrowApr(input)).toMatchObject({
            totalDebt: 200,
            walletDebt: 25,
            tvl: 400,
            userPosition: 50,
            baseApr: (365 * 50) / 400,
            poolApr: (365 * 50) / 400,
            boost: null,
        })
        expect(calculateVaultBorrowApr({ ...input, accumulatedRate: undefined }).poolApr).toBeUndefined()
        expect(calculateVaultBorrowApr({ ...input, kitePrice: 0 }).poolApr).toBeUndefined()
    })
})
