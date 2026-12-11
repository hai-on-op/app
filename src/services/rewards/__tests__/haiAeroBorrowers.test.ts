// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseEther, parseUnits, stringToHex } from 'viem'
import { readHaiAeroBorrowers } from '../haiAeroBorrowers'

const mocks = vi.hoisted(() => ({
    graph: vi.fn(),
    rpc: { getChainId: vi.fn(), getBlock: vi.fn(), readContract: vi.fn(), multicall: vi.fn() },
}))
vi.mock('~/utils/graphql/client', () => ({ client: { query: mocks.graph } }))
vi.mock('viem', async (load) => ({
    ...(await load<typeof import('viem')>()),
    createPublicClient: () => mocks.rpc,
}))
const H1 = '0x1111111111111111111111111111111111111111'
const H2 = '0x2222222222222222222222222222222222222222'
const P = '0x3333333333333333333333333333333333333333'
const WALLET = '0x5555555555555555555555555555555555555555'
const cType = stringToHex('HAIAEROV2', { size: 32 })
const finalized = { number: BigInt(160680000), hash: '0x123' }
const meta = { block: { number: Number(finalized.number), hash: finalized.hash }, hasIndexingErrors: false }
const safes = [
    { id: H1 + '-HAIAEROV2', safeId: '878', safeHandler: H1 },
    { id: H2 + '-HAIAEROV2', safeId: '879', safeHandler: H2 },
]

describe('finalized haiAERO v2 borrower positions', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        mocks.rpc.getChainId.mockResolvedValue(10)
        mocks.rpc.getBlock.mockResolvedValue(finalized)
        mocks.rpc.readContract.mockResolvedValue([parseEther('160'), BigInt(0), parseUnits('1.25', 27)])
        mocks.graph.mockResolvedValue({ data: { _meta: meta, safes } })
        mocks.rpc.multicall.mockImplementation(async ({ contracts, blockNumber }) => {
            expect(blockNumber).toBe(finalized.number)
            return contracts.map(({ functionName, args }: { functionName: string; args: Array<string | bigint> }) => {
                if (functionName === 'safes') return [BigInt(0), parseEther(args[1] === H1 ? '100' : '60')]
                if (functionName === 'safeData') return [P, WALLET, args[0] === BigInt(878) ? H1 : H2, cType]
                if (functionName === 'isProxy') return args[0] === P
                if (functionName === 'owner') return WALLET
                throw Error('Unexpected read')
            })
        })
    })
    it('sums multiple SAFEs under their final proxy owner and applies the collateral rate once', async () => {
        expect(await readHaiAeroBorrowers()).toEqual({ totalDebt: 200, walletDebts: { [WALLET]: 200 } })
        expect(mocks.graph.mock.calls[0][0].variables).toEqual({ block: Number(finalized.number), after: '' })
    })
    it('refuses an incomplete index and an invalid chain', async () => {
        mocks.graph
            .mockResolvedValueOnce({ data: { _meta: meta, safes: safes.slice(0, 1) } })
            .mockResolvedValueOnce({ data: { _meta: meta, safes: [] } })
        await expect(readHaiAeroBorrowers()).rejects.toThrow('Incomplete')
        mocks.rpc.getChainId.mockResolvedValueOnce(1)
        await expect(readHaiAeroBorrowers()).rejects.toThrow('Optimism')
    })
})
