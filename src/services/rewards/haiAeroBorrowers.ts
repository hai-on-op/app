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
    totalDebt: number
    walletDebts: Record<string, number>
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
            where: { collateralType: "HAIAEROV2", debt_gt: "0", id_gt: $after }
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

export async function readHaiAeroBorrowers(): Promise<BorrowerSnapshot> {
    const collateral = stringToHex('HAIAEROV2', { size: 32 })
    const engine = { address: getAddress(addresses.GEB_SAFE_ENGINE), abi }
    const manager = { address: getAddress(addresses.SAFE_MANAGER), abi }
    const [chainId, block] = await Promise.all([chain.getChainId(), chain.getBlock({ blockTag: 'finalized' })])
    if (chainId !== optimism.id || !block.hash) throw new Error('Missing finalized Optimism block')
    const blockNumber = block.number
    const [total, , rate] = await chain.readContract({
        ...engine,
        functionName: 'cData',
        args: [collateral],
        blockNumber,
    })
    if (!rate) throw new Error('Missing haiAERO v2 debt rate')
    const debts = new Map<Address, bigint>()
    const seen = new Set<Address>()
    let indexed = BigInt(0)
    let after = ''
    while (indexed < total) {
        const { data } = await client.query<BorrowerPage>({
            query,
            variables: { block: Number(blockNumber), after },
            fetchPolicy: 'no-cache',
        })
        const { safes, _meta } = data
        if (
            _meta?.hasIndexingErrors !== false ||
            _meta.block.number !== Number(blockNumber) ||
            (_meta.block.hash && _meta.block.hash.toLowerCase() !== block.hash.toLowerCase()) ||
            !safes.length
        ) {
            throw new Error('Incomplete haiAERO v2 borrower index')
        }
        const managed = safes.filter((safe) => safe.safeId != null)
        const [principals, positions] = await Promise.all([
            chain.multicall({
                blockNumber,
                allowFailure: false,
                contracts: safes.map((safe) => ({
                    ...engine,
                    functionName: 'safes' as const,
                    args: [collateral, getAddress(safe.safeHandler)] as const,
                })),
            }),
            chain.multicall({
                blockNumber,
                allowFailure: false,
                contracts: managed.map((safe) => ({
                    ...manager,
                    functionName: 'safeData' as const,
                    args: [BigInt(safe.safeId!)] as const,
                })),
            }),
        ])
        const managedOwners = new Map(
            positions.map(([owner, , handler, type], i) => {
                if (handler !== getAddress(managed[i].safeHandler) || type !== collateral || owner === zeroAddress) {
                    throw new Error('Inconsistent haiAERO v2 vault')
                }
                return [handler, owner] as const
            })
        )
        const owners = safes.map(
            ({ safeHandler }) => managedOwners.get(getAddress(safeHandler)) ?? getAddress(safeHandler)
        )
        const resolved = await resolveOwners(owners, blockNumber)
        safes.forEach((safe, i) => {
            const handler = getAddress(safe.safeHandler)
            const debt = principals[i][1]
            if (seen.has(handler) || !debt || safe.id <= after) throw new Error('Inconsistent haiAERO v2 principal')
            seen.add(handler)
            indexed += debt
            const wallet = resolved.get(owners[i])!
            debts.set(wallet, (debts.get(wallet) ?? BigInt(0)) + debt)
            after = safe.id
        })
    }
    if (indexed !== total) throw new Error('Incomplete haiAERO v2 principal')
    // The current distributor exclusion list is empty. The displayed APR is an
    // estimate of the current allocation, not a statement of earned rewards.
    const accrued = (principal: bigint) => Number(formatUnits(principal * rate, 45))
    return {
        totalDebt: accrued(total),
        walletDebts: Object.fromEntries(
            Array.from(debts, ([wallet, principal]) => [wallet.toLowerCase(), accrued(principal)])
        ),
    }
}
