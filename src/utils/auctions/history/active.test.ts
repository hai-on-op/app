import type { Geb } from '@hai-on-op/sdk'
import { constants, utils } from 'ethers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import multicallAbi from '~/abis/multicall.json'
import type { IAuction } from '~/types'
import { Status } from '../../constants'
import { getAuctionStatus } from '../utils'
import { areAuctionStartsUnchanged, refreshOpenAuctions } from './active'
import type { AuctionHouseHistory } from './replay'

const multicall = new utils.Interface(multicallAbi)
const auctionHouse = new utils.Interface([
    'function auctions(uint256) view returns (tuple(uint256 bidAmount, uint256 amountToSell, address highBidder, uint256 bidExpiry, uint256 auctionDeadline))',
    'function auctionsStarted() view returns (uint256)',
])
const collateralHouse = new utils.Interface([
    'function auctions(uint256) view returns (tuple(uint256 amountToSell, uint256 amountToRaise, uint256 initialTimestamp, address forgoneCollateralReceiver, address auctionIncomeRecipient))',
])
const address = '0x00000000000000000000000000000000000000AA'
const base = { auctionId: '1', englishAuctionType: 'DEBT', isClaimed: false, sellInitialAmount: '10.0' } as IAuction
const block = 123

describe('live auction lots', () => {
    afterEach(() => {
        vi.useRealTimers()
    })

    it('reads open lots at the history block and uses the restarted amount and remaining collateral', async () => {
        const call = vi.fn(async ({ data }, blockTag) => {
            expect(blockTag).toBe(block)
            const [calls] = multicall.decodeFunctionData('aggregate', data)
            expect(calls).toHaveLength(3)
            expect(calls.map(({ target }: { target: string }) => target.toLowerCase())).toEqual([
                address.toLowerCase(),
                address.toLowerCase(),
                address.toLowerCase(),
            ])
            return multicall.encodeFunctionResult('aggregate', [
                block,
                [
                    auctionHouse.encodeFunctionResult('auctions', [
                        [utils.parseUnits('9', 45), utils.parseEther('12'), address, 0, 300],
                    ]),
                    collateralHouse.encodeFunctionResult('auctions', [
                        [utils.parseEther('4'), utils.parseUnits('19', 45), 100, address, address],
                    ]),
                    auctionHouse.encodeFunctionResult('auctions', [[0, 0, constants.AddressZero, 0, 0]]),
                ],
            ])
        })
        const geb = {
            network: 'mainnet',
            provider: { call },
            contracts: {
                debtAuctionHouse: { interface: auctionHouse, address },
                tokenCollateralAuctionHouse: { WETH: { interface: collateralHouse, address } },
            },
        } as unknown as Geb
        const collateral = { ...base, englishAuctionType: 'COLLATERAL', tokenSymbol: 'WETH' } as IAuction
        const closed = { ...base, isClaimed: true }
        const auctions = [base, collateral, closed, { ...base, auctionId: '2' }]
        const result = await refreshOpenAuctions(geb, auctions, block)
        expect(call).toHaveBeenCalledTimes(1)
        expect(result[0]).toMatchObject({
            sellInitialAmount: '10.0',
            sellAmount: '12.0',
            buyAmount: '9.0',
            auctionDeadline: '300',
            bidExpiry: '0',
            winner: '',
        })
        expect(result[1]).toMatchObject({
            remainingCollateral: utils.parseEther('4').toString(),
            remainingToRaiseE18: utils.parseEther('19').toString(),
            isClaimed: false,
        })
        expect(result[2]).toBe(closed)
        expect(result[3].isClaimed).toBe(true)
        expect(await refreshOpenAuctions(geb, [closed], block)).toEqual([closed])
        expect(call).toHaveBeenCalledTimes(1)
    })

    it('checks every house counter against the highest auction id, including empty houses', async () => {
        const call = vi.fn(async ({ data }, blockTag) => {
            expect(blockTag).toBe(block)
            const [calls] = multicall.decodeFunctionData('aggregate', data)
            expect(calls).toHaveLength(2)
            return multicall.encodeFunctionResult('aggregate', [
                block,
                [2, 0].map((n) => auctionHouse.encodeFunctionResult('auctionsStarted', [n])),
            ])
        })
        const geb = {
            network: 'mainnet',
            provider: { call },
            contracts: { debtAuctionHouse: { interface: auctionHouse } },
        } as unknown as Geb
        const house = { address, logs: [{ topics: ['0x', '0x02'] }, { topics: ['0x', '0x01'] }] } as AuctionHouseHistory
        const empty = { ...house, logs: [] }
        expect(await areAuctionStartsUnchanged(geb, [house, empty], block)).toBe(true)
        expect(await areAuctionStartsUnchanged(geb, [empty, empty], block)).toBe(false)
    })

    it('uses contract bid expiry even without auction parameters', () => {
        vi.useFakeTimers()
        vi.setSystemTime(new Date(200_000))
        const auction = { ...base, auctionDeadline: '300', bidExpiry: '200' }
        expect(getAuctionStatus(auction, null)).toBe(Status.SETTLING)
        expect(getAuctionStatus({ ...auction, bidExpiry: '201' }, null)).toBe(Status.LIVE)
        expect(getAuctionStatus({ ...auction, bidExpiry: '0', auctionDeadline: '200' }, null)).toBe(Status.RESTARTING)
    })
})
