import { formatEther, parseAbi, parseEther } from 'viem'
import { base } from 'viem/chains'

import { haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { baseStakingClient } from './useHaiAeroLpPosition'

const abi = parseAbi([
    'function token0() view returns (address)',
    'function token1() view returns (address)',
    'function getReserves() view returns (uint256,uint256,uint256)',
    'function totalSupply() view returns (uint256)',
    'function getAmountOut(uint256,address) view returns (uint256)',
    'function getCurrentBlockTimestamp() view returns (uint256)',
    'function getChainId() view returns (uint256)',
])
const quoteAmount = parseEther('0.0001')
const aeroPriceKey = 'base:' + pool.aero.toLowerCase()
const isPositive = (value: number | undefined): value is number => Number.isFinite(value) && Number(value) > 0

export async function readBaseAeroUsd(signal?: AbortSignal) {
    const response = await fetch('https://coins.llama.fi/prices/current/' + aeroPriceKey, { signal })
    if (!response.ok) throw new Error('Base AERO USD price unavailable.')
    const coin = (await response.json())?.coins?.[aeroPriceKey]
    if (coin?.decimals !== 18 || !isPositive(coin?.price) || !isPositive(coin?.timestamp)) {
        throw new Error('Missing Base AERO USD quote.')
    }
    return { price: Number(coin.price), timestamp: Number(coin.timestamp) }
}

export async function readAeroLpMarket() {
    const pair = { address: pool.stakeToken, abi }
    const chain = { address: base.contracts.multicall3.address, abi }
    const [token0, token1, [reserve0, reserve1], supply, wrapperBid, aeroBid, timestamp, chainId] =
        await baseStakingClient.multicall({
            allowFailure: false,
            contracts: [
                { ...pair, functionName: 'token0' },
                { ...pair, functionName: 'token1' },
                { ...pair, functionName: 'getReserves' },
                { ...pair, functionName: 'totalSupply' },
                { ...pair, functionName: 'getAmountOut', args: [quoteAmount, pool.haiAero] },
                { ...pair, functionName: 'getAmountOut', args: [quoteAmount, pool.aero] },
                { ...chain, functionName: 'getCurrentBlockTimestamp' },
                { ...chain, functionName: 'getChainId' },
            ],
        })
    if (Number(chainId) !== base.id || token0 !== pool.aero || token1 !== pool.haiAero) {
        throw new Error('Unexpected haiAERO v2 LP assets.')
    }
    // Both assets use 18 decimals. The midpoint of the pool's two executable
    // quotes prices the wrapper in new AERO without assuming they trade at par.
    const wrapperInAero = Math.sqrt(Number(wrapperBid) / Number(aeroBid))
    const aeroPerLp = (Number(reserve0) + Number(reserve1) * wrapperInAero) / Number(supply)
    if (!wrapperBid || !aeroBid || !supply || !reserve0 || !reserve1 || !isPositive(aeroPerLp)) {
        throw new Error('Missing haiAERO v2 LP liquidity.')
    }
    return { aeroPerLp, timestamp: Number(timestamp) }
}

export function estimateAeroLpReturns(inputs: {
    total?: bigint
    user?: bigint
    unitPrice?: number
    kitePriceUsd?: number
    dailyKite?: number
    boost?: number
    weightedStake?: number
}) {
    const { total, user, unitPrice, kitePriceUsd, dailyKite, boost, weightedStake } = inputs
    const usd = (amount?: bigint) => {
        if (amount === undefined) return undefined
        if (!amount) return 0
        return isPositive(unitPrice) ? Number(formatEther(amount)) * unitPrice : undefined
    }
    const tvlUsd = usd(total)
    const userPositionUsd = usd(user)
    const annualUsd = isPositive(kitePriceUsd) && isPositive(dailyKite) ? 365 * dailyKite * kitePriceUsd : undefined
    const poolApr = annualUsd && isPositive(tvlUsd) ? annualUsd / tvlUsd : undefined
    const baseApr =
        annualUsd && isPositive(weightedStake) && isPositive(unitPrice)
            ? annualUsd / (weightedStake * unitPrice)
            : undefined
    const personalApr =
        isPositive(baseApr) && user !== undefined && user > BigInt(0) && isPositive(boost) ? baseApr * boost : undefined
    return { tvlUsd, userPositionUsd, poolApr, baseApr, personalApr }
}
