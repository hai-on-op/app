import { describe, expect, it, vi } from 'vitest'
import { providers, utils } from 'ethers'
import { FUNDING_CUTOVER, getFundedRewards, VESTING_BLOCKS } from './latest-transfers'
import { OP_HAI, REWARD_DEPOSITERS, REWARD_DISTRIBUTOR } from '../../services/rewards/transferStreams'

const grant = (
    stream: keyof typeof REWARD_DEPOSITERS,
    blockNumber: number,
    amount: string,
    logIndex = 0,
    removed = false
) =>
    ({
        topics: ['', utils.hexZeroPad(REWARD_DEPOSITERS[stream], 32)],
        blockNumber,
        logIndex,
        data: utils.parseEther(amount).toHexString(),
        removed,
    }) as providers.Log

function makeProvider(logs: providers.Log[]) {
    const getLogs = vi.fn(async ({ address, topics, fromBlock, toBlock }) => {
        expect(address).toBe(OP_HAI)
        expect(topics).toEqual([
            utils.id('Transfer(address,address,uint256)'),
            Object.values(REWARD_DEPOSITERS).map((sender) => utils.hexZeroPad(sender, 32)),
            utils.hexZeroPad(REWARD_DISTRIBUTOR, 32),
        ])
        return logs.filter((log) => log.blockNumber >= fromBlock && log.blockNumber <= toBlock)
    })
    return { getLogs, getBlock: vi.fn(async () => ({ hash: 'canonical' })) } as unknown as providers.Provider
}

describe('active finalized HAI funding', () => {
    const cutover = FUNDING_CUTOVER
    it('sums qualifying grants per stream from after cutover and ignores removed, duplicate and sub-HAI logs', async () => {
        const first = grant('haiVelo', cutover + 1, '3')
        const provider = makeProvider([
            grant('haiAero', cutover, '900'),
            first,
            first,
            grant('haiVelo', cutover + 1, '2', 1),
            grant('haiVelo', cutover + 2, '0.99'),
            grant('haiAero', cutover + 2, '1', 1),
            grant('haiVelo', cutover + 3, '95', 0, true),
            grant('haiAero', cutover + 4, '19'),
            grant('haiAero', cutover + 5, '80'),
        ])
        const { totals, grants } = await getFundedRewards(provider, cutover + 4)
        expect(totals).toEqual({ haiVelo: utils.parseEther('5').toBigInt(), haiAero: utils.parseEther('1').toBigInt() })
        expect(grants).toHaveLength(4)
        const next = await getFundedRewards(provider, cutover + 5, { block: cutover + 4, hash: 'canonical', grants })
        expect(next.totals.haiAero).toBe(utils.parseEther('20').toBigInt())
    })

    it('expires each grant at its own seven-day boundary on warm and cold reads', async () => {
        const provider = makeProvider([grant('haiAero', cutover + 1, '2'), grant('haiAero', cutover + 2, '3')])
        const activeAt = cutover + VESTING_BLOCKS
        const initial = await getFundedRewards(provider, activeAt)
        expect(initial.totals.haiAero).toBe(utils.parseEther('5').toBigInt())
        const snapshot = { block: activeAt, hash: 'canonical', grants: initial.grants }
        const warm = await getFundedRewards(provider, activeAt + 1, snapshot)
        expect(warm).toEqual(await getFundedRewards(provider, activeAt + 1))
        expect(warm.totals.haiAero).toBe(utils.parseEther('3').toBigInt())
        expect((await getFundedRewards(provider, activeAt + 2, snapshot)).totals.haiAero).toBe(BigInt(0))
    })

    it('discards a noncanonical snapshot and queries only the active finalized window', async () => {
        const provider = makeProvider([])
        const finalized = cutover + VESTING_BLOCKS * 3
        const result = await getFundedRewards(provider, finalized, {
            block: finalized - 3,
            hash: 'orphan',
            grants: [{ stream: 'haiAero', block: finalized - 4, wei: '99' }],
        })
        expect(result.grants).toEqual([])
        const ranges = vi.mocked(provider.getLogs).mock.calls.map(([filter]) => filter as providers.Filter)
        expect(ranges[0].fromBlock).toBe(finalized - VESTING_BLOCKS + 1)
        expect(ranges[ranges.length - 1].toBlock).toBe(finalized)
    })
})
