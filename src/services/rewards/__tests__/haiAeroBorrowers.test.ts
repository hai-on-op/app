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
const latest = { number: BigInt(160680000), hash: '0x123' }
const blockNumber = Number(latest.number)
const meta = { block: { number: blockNumber, hash: latest.hash }, hasIndexingErrors: false }
const safes = [
    { id: H1 + '-HAIAEROV2', safeId: '878', safeHandler: H1 },
    { id: H2 + '-HAIAEROV2', safeId: '879', safeHandler: H2 },
]

describe('current haiAERO v2 borrower positions', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        mocks.rpc.getChainId.mockResolvedValue(10)
        mocks.rpc.getBlock.mockResolvedValue(latest)
        mocks.rpc.readContract.mockResolvedValue([parseEther('160'), BigInt(0), parseUnits('1.25', 27)])
        mocks.graph.mockResolvedValue({ data: { _meta: meta, safes } })
        mocks.rpc.multicall.mockImplementation(async ({ contracts, blockNumber }) => {
            expect(blockNumber).toBe(latest.number)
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
        expect(await readHaiAeroBorrowers()).toEqual({
            blockNumber,
            totalDebt: 200,
            walletDebts: { [WALLET]: 200 },
            vaultOwners: { '878': WALLET, '879': WALLET },
        })
        expect(mocks.rpc.getBlock.mock.calls).toEqual([[{ blockTag: 'latest' }], [{ blockNumber: latest.number }]])
        expect(mocks.graph.mock.calls[1][0].variables).toEqual({ block: blockNumber, after: '' })
    })

    it('uses a lagging index only to discover owners, even when a candidate has repaid at the RPC head', async () => {
        const lagged = { block: { number: blockNumber - 20, hash: '0xabc' }, hasIndexingErrors: false }
        mocks.rpc.getBlock.mockImplementation(async ({ blockNumber: number }) =>
            number === BigInt(lagged.block.number) ? { number, hash: '0xabc' } : latest
        )
        const closed = {
            id: '0x7777-HAIAEROV2',
            safeId: '880',
            safeHandler: '0x7777777777777777777777777777777777777777',
        }
        const rpcImpl = mocks.rpc.multicall.getMockImplementation()!
        mocks.rpc.multicall.mockImplementation(async (args) => {
            const result = await rpcImpl(args)
            for (const [i, c] of args.contracts.entries()) {
                if (c.functionName === 'safes' && c.args[1] === closed.safeHandler) result[i] = [BigInt(0), BigInt(0)]
                if (c.functionName === 'safeData') expect(c.args[0]).not.toBe(BigInt(880))
            }
            return result
        })
        mocks.graph.mockResolvedValue({ data: { _meta: lagged, safes: [...safes, closed] } })
        expect(await readHaiAeroBorrowers()).toEqual({
            blockNumber,
            totalDebt: 200,
            walletDebts: { [WALLET]: 200 },
            vaultOwners: { '878': WALLET, '879': WALLET },
        })
        expect(mocks.graph.mock.calls[1][0].variables).toEqual({ block: lagged.block.number, after: '' })
    })

    it('pins pages to the same block and follows each cursor until all current debt is accounted for', async () => {
        mocks.graph
            .mockResolvedValueOnce({ data: { _meta: { ...meta, block: { number: blockNumber + 1 } } } })
            .mockResolvedValueOnce({ data: { _meta: meta, safes: [safes[0]] } })
            .mockResolvedValueOnce({ data: { _meta: meta, safes: [safes[1]] } })
        expect(await readHaiAeroBorrowers()).toEqual({
            blockNumber,
            totalDebt: 200,
            walletDebts: { [WALLET]: 200 },
            vaultOwners: { '878': WALLET, '879': WALLET },
        })
        expect(mocks.graph.mock.calls.slice(1).map(([request]) => request.variables)).toEqual([
            { block: blockNumber, after: '' },
            { block: blockNumber, after: safes[0].id },
        ])
    })

    it('returns only the current total when a new borrower is absent from the index', async () => {
        mocks.graph
            .mockResolvedValueOnce({ data: { _meta: meta } })
            .mockResolvedValueOnce({ data: { _meta: meta, safes: safes.slice(0, 1) } })
            .mockResolvedValueOnce({ data: { _meta: meta, safes: [] } })
        expect(await readHaiAeroBorrowers()).toEqual({ blockNumber, totalDebt: 200, walletDebts: undefined })
    })

    it('retains a verified nonzero total when the index is down and returns an empty map for a debt-free market', async () => {
        mocks.graph.mockRejectedValue(Error('index unavailable'))
        expect(await readHaiAeroBorrowers()).toEqual({ blockNumber, totalDebt: 200, walletDebts: undefined })
        mocks.rpc.readContract.mockResolvedValueOnce([BigInt(0), BigInt(0), parseUnits('1', 27)])
        mocks.graph.mockClear()
        expect(await readHaiAeroBorrowers()).toEqual({ blockNumber, totalDebt: 0, walletDebts: {}, vaultOwners: {} })
        expect(mocks.graph).not.toHaveBeenCalled()
    })

    it('rejects a switched chain or a reorganized head, and omits borrowers from an inconsistent index block', async () => {
        mocks.rpc.getChainId.mockResolvedValueOnce(1)
        await expect(readHaiAeroBorrowers()).rejects.toThrow('Optimism')
        mocks.rpc.getBlock.mockResolvedValueOnce(latest).mockResolvedValueOnce({ ...latest, hash: '0x987' })
        await expect(readHaiAeroBorrowers()).rejects.toThrow('changed')
        mocks.graph.mockResolvedValue({ data: { _meta: { ...meta, block: { ...meta.block, hash: '0x987' } }, safes } })
        expect(await readHaiAeroBorrowers()).toEqual({ blockNumber, totalDebt: 200, walletDebts: undefined })
    })
})
