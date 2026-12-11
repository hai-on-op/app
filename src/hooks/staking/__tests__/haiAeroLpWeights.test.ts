// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { parseEther } from 'viem'
import { client } from '~/utils/graphql/client'
import { opStakeClient, readLpRewardWeights } from '../haiAeroLpWeights'
import { baseStakingClient } from '../useHaiAeroLpPosition'

const kiteHolder = '0x1111111111111111111111111111111111111111'
const lpHolder = '0x2222222222222222222222222222222222222222'
const amount = (n: number) => parseEther(n.toString())

afterEach(() => {
    vi.restoreAllMocks()
})

it.each(['haiAero', 'haiBold'] as const)(
    'pins %s totals, pending amounts and non-KITE wallet to each chain’s block',
    async (pool) => {
        vi.spyOn(client, 'query').mockResolvedValue({
            data: { stakingUsers: [{ id: kiteHolder }] },
            loading: false,
            networkStatus: 7,
        })
        vi.spyOn(opStakeClient, 'getBlock').mockResolvedValue({
            number: BigInt(10),
            timestamp: BigInt(20),
        } as Awaited<ReturnType<typeof opStakeClient.getBlock>>)
        const baseBlock = vi.spyOn(baseStakingClient, 'getBlock').mockResolvedValue({
            number: BigInt(90),
            timestamp: BigInt(22),
        } as Awaited<ReturnType<typeof baseStakingClient.getBlock>>)
        const op = vi
            .spyOn(opStakeClient, 'multicall')
            .mockResolvedValueOnce([amount(200), BigInt(10)])
            .mockResolvedValueOnce([amount(100), amount(0)])
            .mockResolvedValueOnce([
                [amount(100), BigInt(1)],
                [amount(0), BigInt(0)],
            ])
        const lp = pool === 'haiAero' ? vi.spyOn(baseStakingClient, 'multicall') : op
        lp.mockResolvedValueOnce([amount(100), BigInt(pool === 'haiAero' ? 8453 : 10)])
            .mockResolvedValueOnce([amount(20), amount(70)])
            .mockResolvedValueOnce([
                [amount(5), BigInt(1)],
                [amount(5), BigInt(1)],
            ])
        const result = await readLpRewardWeights(pool, lpHolder)
        expect(result.weightedStake).toBe(125)
        expect(result.users.get(kiteHolder)).toEqual({ lp: amount(25), kite: amount(200) })
        expect(result.users.get(lpHolder)).toEqual({ lp: amount(75), kite: amount(0) })
        expect(baseBlock).toHaveBeenCalledTimes(pool === 'haiAero' ? 1 : 0)
        expect(op.mock.calls.every(([query]) => query.blockNumber === BigInt(10))).toBe(true)
        if (pool === 'haiAero') expect(lp.mock.calls.every(([query]) => query.blockNumber === BigInt(90))).toBe(true)
    }
)
