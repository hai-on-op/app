import { utils } from 'ethers'
import type { Geb } from '@hai-on-op/sdk'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IDebtAuctionHouse__factory } from '@hai-on-op/sdk/lib/typechained/factories/IDebtAuctionHouse__factory'
import { ICollateralAuctionHouse__factory } from '@hai-on-op/sdk/lib/typechained/factories/ICollateralAuctionHouse__factory'
import { ISurplusAuctionHouse__factory } from '@hai-on-op/sdk/lib/typechained/factories/ISurplusAuctionHouse__factory'
import { type AuctionHouseHistory, type AuctionSnapshot, replayAuctions } from './replay'
import { syncAuctionHistory } from './sync'

const { counts } = vi.hoisted(() => ({ counts: vi.fn() }))
vi.mock('./active', () => ({
    areAuctionStartsUnchanged: counts,
    refreshOpenAuctions: (_geb: Geb, rows: unknown) => Promise.resolve(rows),
}))

const abis = {
    COLLATERAL: ICollateralAuctionHouse__factory.createInterface(),
    SURPLUS: ISurplusAuctionHouse__factory.createInterface(),
    DEBT: IDebtAuctionHouse__factory.createInterface(),
}
const bidder = '0x0000000000000000000000000000000000000007'
const addressFor = (id: number) => utils.hexZeroPad(utils.hexlify(id), 20)
const hash = (n: number) => utils.hexZeroPad(utils.hexlify(n), 32)
const wad = utils.parseEther
const rad = (n: string) => utils.parseUnits(n, 45)
const houses: AuctionHouseHistory[] = [
    { type: 'COLLATERAL', symbol: 'WETH', address: addressFor(1), logs: [] },
    { type: 'SURPLUS', symbol: 'SURPLUS', address: addressFor(2), logs: [] },
    { type: 'DEBT', symbol: 'DEBT', address: addressFor(3), logs: [] },
]
function event(index: number, blockNumber: number, logIndex: number, name: string, args: unknown[]) {
    const house = houses[index]
    const abi: utils.Interface = abis[house.type]
    const encoded = abi.encodeEventLog(abi.getEvent(name), args)
    return { blockNumber, logIndex, transactionHash: hash(blockNumber), address: house.address, ...encoded }
}
const snapshot = (lots = houses): AuctionSnapshot => ({
    chainId: 10,
    fromBlock: 0,
    throughBlock: 100,
    throughBlockHash: hash(100),
    houses: lots,
})
const collateralStart = (block: number, id = 1) =>
    event(0, block, 0, 'StartAuction', [id, bidder, block, wad('2'), rad('10')])

function mockRpc(head: number, logs: ReturnType<typeof event>[]) {
    const getBlock = vi.fn(async (n: string | number) => {
        const number = n === 'latest' ? head : Number(n)
        return { number, hash: hash(number) }
    })
    const send = vi.fn(async (method: string, [filter]: { fromBlock: string; toBlock: string }[]) => {
        expect(method).toBe('eth_getLogs')
        const first = Number(filter.fromBlock)
        const last = Number(filter.toBlock)
        expect(last - first + 1).toBeLessThanOrEqual(10_000)
        return logs.filter((log) => log.blockNumber >= first && log.blockNumber <= last)
    })
    const provider = { getNetwork: () => ({ chainId: 10 }), getBlock, send }
    const geb = {
        provider,
        contracts: {
            debtAuctionHouse: houses[2],
            surplusAuctionHouse: houses[1],
            tokenCollateralAuctionHouse: { WETH: houses[0] },
        },
    } as unknown as Geb
    return { geb, send, getBlock }
}

beforeEach(() => {
    localStorage.clear()
    counts.mockReset()
    counts.mockResolvedValue(true)
})

describe('Optimism auction history', () => {
    it('replays post-checkpoint fills and settlement in log order, including settle emitted before BuyCollateral', async () => {
        const start = collateralStart(90)
        const settled = event(0, 102, 0, 'SettleAuction', [1, 102, bidder, wad('1.5')])
        const fill = event(0, 102, 1, 'BuyCollateral', [1, bidder, 102, wad('10'), wad('0.5')])
        const lots = [{ ...houses[0], logs: [start] }, ...houses.slice(1)]
        const { geb, send } = mockRpc(110, [fill, settled])
        const onCheckpoint = vi.fn()
        const { auctions } = await syncAuctionHistory(geb, snapshot(lots), onCheckpoint)
        expect(onCheckpoint.mock.calls[0][0].auctions[0].isClaimed).toBe(false)
        expect(auctions[0]).toMatchObject({
            isClaimed: true,
            remainingCollateral: '0',
            remainingToRaiseE18: '0',
            buyInitialAmount: '10.0',
        })
        expect(auctions[0].biddersList.map((x) => x.eventType)).toEqual(['Buy', 'Settle', 'Start'])
        expect(auctions[0].biddersList[0]).toMatchObject({
            buyAmount: '10.0',
            sellAmount: '0.5',
            createdAtTransaction: hash(102),
        })
        expect(send).toHaveBeenCalledTimes(1)
    })

    it('preserves RAD and WAD amounts, restarts, bid expiry, and true terminal transactions on English auctions', () => {
        const surplus = [
            event(1, 2, 0, 'StartAuction', [1, bidder, 2, rad('150.1'), 0, 200]),
            event(1, 3, 0, 'RestartAuction', [1, 3, 210]),
            event(1, 4, 0, 'IncreaseBidSize', [1, bidder, 4, wad('7.1234'), rad('150.1'), 90]),
            event(1, 5, 0, 'SettleAuction', [1, 5, bidder, wad('7.1234')]),
        ]
        const debt = [
            event(2, 6, 0, 'StartAuction', [1, bidder, 6, wad('100'), rad('14'), 200]),
            event(2, 7, 0, 'DecreaseSoldAmount', [1, bidder, 7, rad('14'), wad('85'), 70]),
            event(2, 8, 0, 'TerminateAuctionPrematurely', [1, 8, bidder, rad('14')]),
        ]
        const rows = replayAuctions([
            { ...houses[1], logs: surplus },
            { ...houses[2], logs: debt },
        ])
        expect(rows[0]).toMatchObject({
            englishAuctionType: 'DEBT',
            buyAmount: '14.0',
            sellAmount: '85.0',
            bidExpiry: '70',
            isClaimed: true,
            winner: '',
        })
        expect(rows[0].biddersList[0].eventType).toBe('Terminate')
        expect(rows[1]).toMatchObject({
            englishAuctionType: 'SURPLUS',
            buyAmount: '7.1234',
            sellAmount: '150.1',
            bidExpiry: '90',
            auctionDeadline: '210',
            isClaimed: true,
            winner: bidder,
            restarts: [{ hash: hash(3), timestamp: '3' }],
        })
        expect(rows[1].biddersList[0].createdAtTransaction).toBe(hash(5))
    })

    it('skips a long inactive interval with one counter read and verifies a storage cursor before skipping', async () => {
        const { geb, send } = mockRpc(9_000_000, [])
        const history = snapshot()
        localStorage.setItem(`hai.auction-history.empty.v1.${history.throughBlockHash}`, '8900000')
        await syncAuctionHistory(geb, history)
        expect(counts.mock.calls.map(([, , block]) => block)).toEqual([8_900_000, 9_000_000])
        expect(send).not.toHaveBeenCalled()
    })

    it('bisects an old gap, catches a newly opened lot and omits the quiet suffix after settlement', async () => {
        const firstEvent = 1_000_000
        const { geb, send } = mockRpc(6_000_000, [
            collateralStart(firstEvent),
            event(0, firstEvent + 1, 0, 'SettleAuction', [1, firstEvent + 1, bidder, wad('1')]),
        ])
        counts.mockImplementation(
            async (_geb, hs: AuctionHouseHistory[], block: number) => block < firstEvent || hs[0].logs.length > 0
        )
        const { auctions } = await syncAuctionHistory(geb, snapshot())
        expect(auctions[0].isClaimed).toBe(true)
        expect(send.mock.calls.length).toBeLessThanOrEqual(3)
        expect(Number(send.mock.calls[0][1][0].fromBlock)).toBeGreaterThan(firstEvent - 30_000)
    })

    it('discards a failed partial range before retrying, and rejects a reorganized head', async () => {
        const { geb, send, getBlock } = mockRpc(111, [])
        const lots = [{ ...houses[0], logs: [collateralStart(90)] }, ...houses.slice(1)]
        send.mockRejectedValueOnce(new Error('Requested block range too large'))
        await syncAuctionHistory(geb, snapshot(lots))
        expect(send.mock.calls.length).toBeGreaterThan(1)
        getBlock.mockImplementation(async (n) => ({
            number: n === 'latest' ? 112 : Number(n),
            hash: hash(n === 112 ? 999 : n === 'latest' ? 112 : Number(n)),
        }))
        await expect(syncAuctionHistory(geb, snapshot(lots))).rejects.toThrow('reorganized')
    })
})
