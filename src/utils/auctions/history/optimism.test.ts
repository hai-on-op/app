import { getAddressList, getTokenList } from '@hai-on-op/sdk'
import { describe, expect, it } from 'vitest'
import bundled from './optimism.json'
import { type AuctionSnapshot, replayAuctions } from './replay'

const snapshot = bundled as AuctionSnapshot

describe('bundled Optimism auction history', () => {
    it('covers all SDK auction houses, including collateral closed to new vaults', () => {
        const addresses = getAddressList('mainnet')
        const expected = [
            ...Object.entries(getTokenList('mainnet'))
                .filter(([, token]) => token.isCollateral)
                .map(([symbol, token]) => ['COLLATERAL', symbol, token.collateralAuctionHouse.toLowerCase()]),
            ['DEBT', 'DEBT', addresses.GEB_DEBT_AUCTION_HOUSE.toLowerCase()],
            ['SURPLUS', 'SURPLUS', addresses.GEB_SURPLUS_AUCTION_HOUSE.toLowerCase()],
        ]
        const actual = snapshot.houses.map(({ type, symbol, address }) => [type, symbol, address.toLowerCase()])
        expect(actual.sort()).toEqual(expected.sort())
        expect(snapshot.chainId).toBe(10)
        expect(snapshot.throughBlockHash).toMatch(/^0x[0-9a-f]{64}$/)
    })

    it('retains verified settlements across collateral and surplus auctions', () => {
        const rows = replayAuctions(snapshot.houses)
        const settledCollateral = rows.filter((row) => row.englishAuctionType === 'COLLATERAL' && row.isClaimed)
        expect(settledCollateral.length).toBeGreaterThanOrEqual(225)
        expect(
            settledCollateral.every((row) => row.remainingCollateral === '0' && row.remainingToRaiseE18 === '0')
        ).toBe(true)
        expect(
            rows.filter((row) => row.englishAuctionType === 'SURPLUS' && row.isClaimed).length
        ).toBeGreaterThanOrEqual(4)
    })
})
