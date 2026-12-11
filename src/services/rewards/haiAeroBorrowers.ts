import { gql } from '@apollo/client'
import { getAddressList } from '@hai-on-op/sdk'
import {
    createPublicClient,
    formatUnits,
    getAddress,
    http,
    parseAbi,
    stringToHex,
    zeroAddress,
    type Address,
} from 'viem'
import { optimism } from 'viem/chains'
import { VITE_MAINNET_PUBLIC_RPC } from '~/utils/constants'
import { client } from '~/utils/graphql/client'

export interface BorrowerSnapshot {
    blockNumber: number
    totalDebt: number
    walletDebts?: Record<string, number>
    vaultOwners?: Record<string, string> // active managed SAFE ID -> resolved wallet
}

const chain = createPublicClient({ chain: optimism, transport: http(VITE_MAINNET_PUBLIC_RPC) })
const addresses = getAddressList('mainnet')
const abi = parseAbi([
    'function cData(bytes32) view returns (uint256 debt, uint256 locked, uint256 rate, uint256, uint256)',
    'function safes(bytes32,address) view returns (uint256 collateral, uint256 debt)',
    'function safeData(uint256) view returns (address owner,address pendingOwner,address handler,bytes32 collateralType)',
    'function isProxy(address) view returns (bool)',
    'function owner() view returns (address)',
])

const indexHeadQuery = gql`
    query HaiAeroBorrowerIndexHead {
        _meta {
            block {
                number
            }
            hasIndexingErrors
        }
    }
`
const query = gql`
    query HaiAeroBorrowerPage($block: Int!, $after: ID!) {
        _meta(block: { number: $block }) {
            block {
                number
                hash
            }
            hasIndexingErrors
        }
        safes(
            block: { number: $block }
            first: 200
            orderBy: id
            orderDirection: asc
            where: { collateralType: "HAIAEROV2", id_gt: $after }
        ) {
            id
            safeId
            safeHandler
        }
    }
`
interface BorrowerPage {
    _meta: { block: { number: number; hash?: string }; hasIndexingErrors: boolean }
    safes: { id: string; safeId: string | null; safeHandler: Address }[]
}

// Resolve nested HAI proxies at the same height as the debt reads. A transfer of
// the proxy itself need not change the owner reported by the SAFE indexer.
async function resolveOwners(owners: Address[], blockNumber: bigint) {
    const factory = { address: getAddress(addresses.PROXY_FACTORY), abi }
    const proxyOwners = new Map<Address, Address>()
    const checked = new Set<Address>()
    let frontier = Array.from(new Set(owners))
    while (frontier.length) {
        const isProxy = await chain.multicall({
            blockNumber,
            allowFailure: false,
            contracts: frontier.map((owner) => ({
                ...factory,
                functionName: 'isProxy' as const,
                args: [owner] as const,
            })),
        })
        frontier.forEach((address) => checked.add(address))
        const proxies = frontier.filter((_, i) => isProxy[i])
        if (!proxies.length) break
        const next = await chain.multicall({
            blockNumber,
            allowFailure: false,
            contracts: proxies.map((address) => ({ address, abi, functionName: 'owner' as const })),
        })
        proxies.forEach((proxy, i) => {
            if (next[i] === zeroAddress) throw new Error('Missing HAI proxy owner')
            proxyOwners.set(proxy, next[i])
        })
        frontier = Array.from(new Set(next.filter((address) => !checked.has(address))))
    }
    const resolved = new Map<Address, Address>()
    for (const start of owners) {
        const seen = new Set<Address>()
        let current = start
        while (proxyOwners.has(current)) {
            if (seen.has(current)) throw new Error('Cyclic HAI proxy ownership')
            seen.add(current)
            current = proxyOwners.get(current)!
        }
        resolved.set(start, current)
    }
    return resolved
}

async function readWalletDebts(blockNumber: bigint, blockHash: string, total: bigint, rate: bigint) {
    if (!total) return { walletDebts: {}, vaultOwners: {} }
    const { data: head } = await client.query<Pick<BorrowerPage, '_meta'>>({
        query: indexHeadQuery,
        fetchPolicy: 'no-cache',
    })
    if (head._meta?.hasIndexingErrors !== false) throw new Error('Incomplete haiAERO v2 borrower index')
    // The index discovers candidate vaults. Read all balances and owners at the
    // same RPC head, including vaults that changed after the index's last block.
    const indexNumber = Math.min(Number(blockNumber), head._meta.block.number)
    const indexHash =
        indexNumber === Number(blockNumber)
            ? blockHash
            : (await chain.getBlock({ blockNumber: BigInt(indexNumber) })).hash
    const collateral = stringToHex('HAIAEROV2', { size: 32 })
    const engine = { address: getAddress(addresses.GEB_SAFE_ENGINE), abi }
    const manager = { address: getAddress(addresses.SAFE_MANAGER), abi }
    const debts = new Map<Address, bigint>()
    const vaultOwners: Record<string, string> = {}
    const seen = new Set<Address>()
    let indexed = BigInt(0)
    let after = ''
    while (indexed < total) {
        const { data } = await client.query<BorrowerPage>({
            query,
            variables: { block: indexNumber, after },
            fetchPolicy: 'no-cache',
        })
        const { safes, _meta } = data
        if (
            _meta?.hasIndexingErrors !== false ||
            _meta.block.number !== indexNumber ||
            (_meta.block.hash && _meta.block.hash.toLowerCase() !== indexHash.toLowerCase()) ||
            !safes.length
        )
            throw new Error('Incomplete haiAERO v2 borrower index')
        const principals = await chain.multicall({
            blockNumber,
            allowFailure: false,
            contracts: safes.map((safe) => ({
                ...engine,
                functionName: 'safes' as const,
                args: [collateral, getAddress(safe.safeHandler)] as const,
            })),
        })
        const active = safes.flatMap((safe, i) => {
            const handler = getAddress(safe.safeHandler)
            if (seen.has(handler) || safe.id <= after) throw new Error('Inconsistent haiAERO v2 vault index')
            after = safe.id
            seen.add(handler)
            const debt = principals[i][1]
            return debt ? [{ handler, safeId: safe.safeId, debt }] : []
        })
        const managed = active.filter((safe) => safe.safeId != null)
        const positions = await chain.multicall({
            blockNumber,
            allowFailure: false,
            contracts: managed.map((safe) => ({
                ...manager,
                functionName: 'safeData' as const,
                args: [BigInt(safe.safeId!)] as const,
            })),
        })
        const managedOwners = new Map(
            positions.map(([owner, , handler, type], i) => {
                if (handler !== managed[i].handler || type !== collateral || owner === zeroAddress)
                    throw new Error('Inconsistent haiAERO v2 vault')
                return [handler, owner] as const
            })
        )
        const owners = active.map(({ handler }) => managedOwners.get(handler) ?? handler)
        const resolved = await resolveOwners(owners, blockNumber)
        active.forEach(({ safeId, debt }, i) => {
            indexed += debt
            const wallet = resolved.get(owners[i])!
            if (safeId != null) vaultOwners[safeId] = wallet.toLowerCase()
            debts.set(wallet, (debts.get(wallet) ?? BigInt(0)) + debt)
        })
    }
    if (indexed !== total) throw new Error('Incomplete haiAERO v2 principal')
    // The current distributor exclusion list is empty.
    const walletDebts = Object.fromEntries(
        Array.from(debts, ([wallet, principal]) => [wallet.toLowerCase(), Number(formatUnits(principal * rate, 45))])
    )
    return { walletDebts, vaultOwners }
}

export async function readHaiAeroBorrowers(): Promise<BorrowerSnapshot> {
    const collateral = stringToHex('HAIAEROV2', { size: 32 })
    const engine = { address: getAddress(addresses.GEB_SAFE_ENGINE), abi }
    const [chainId, block] = await Promise.all([chain.getChainId(), chain.getBlock({ blockTag: 'latest' })])
    if (chainId !== optimism.id || !block.hash) throw new Error('Missing Optimism block')
    const [total, , rate] = await chain.readContract({
        ...engine,
        functionName: 'cData',
        args: [collateral],
        blockNumber: block.number,
    })
    if (!rate) throw new Error('Missing haiAERO v2 debt rate')
    // Even if the index hasn't seen a newly opened vault, the SAFE engine already knows the total.
    const owners = await readWalletDebts(block.number, block.hash, total, rate).catch(() => undefined)
    const canonical = await chain.getBlock({ blockNumber: block.number })
    if (canonical.hash !== block.hash) throw new Error('Optimism block changed while reading haiAERO v2 positions')
    return { blockNumber: Number(block.number), totalDebt: Number(formatUnits(total * rate, 45)), ...owners }
}
