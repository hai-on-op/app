import { type BigNumber, utils } from 'ethers'

export const HAI_AERO_LP_STAKE_PATH = '/stake/hai-aero-aero-lp'

export const haiAeroAeroLp = {
    chainId: 8453,
    aero: '0x3f5bF3EdAc59d650D8fDf9657a71F2f904A3a4Ee',
    haiAero: '0xe491F2f678C5D80Eef593A5B67d32C3fA95D6720',
    stakeToken: '0x2f25aCcEF2af1a7587D2a227103cE0514eA69F05',
    manager: '0x8Be588895BE9B75F9a9dAee185e0c2ad89891b56',
    receiptToken: '0xa4900795EbFfadc12790f05f7c4AC42CD765Bd10',
    poolUrl: 'https://app.aero.xyz/pools/8453-0x2f25aCcEF2af1a7587D2a227103cE0514eA69F05',
} as const

export function formatHaiAeroLpAmount(amount?: BigNumber) {
    if (!amount) return '—'
    const rounded = Number(utils.formatEther(amount)).toLocaleString('en-US', { maximumFractionDigits: 6 })
    return rounded === '0' && !amount.isZero() ? '<0.000001' : rounded
}
