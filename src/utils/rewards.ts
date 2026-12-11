// Optimism produces two-second blocks. This is the first block of the new
// minter and LP windows in the production daily-rewards schedule.
export const AERO_REWARDS_START_BLOCK = 160631012
export const AERO_REWARDS_START_TIME = Date.parse('2026-12-10T00:00:01Z')
export const AERO_LP_KITE_PER_DAY = 50
export const aeroRewardsActive = (now = Date.now()) => now >= AERO_REWARDS_START_TIME

const previousVaultRates = {
    WETH: {
        KITE: 0,
        OP: 0,
    },
    WSTETH: {
        KITE: 0,
        OP: 0,
    },
    ALETH: {
        KITE: 0,
        OP: 0,
    },
    'YV-VELO-ALETH-WETH': {
        KITE: 0,
        OP: 0,
    },
    'YV-VELO-MSETH-WETH': {
        KITE: 10,
        OP: 0,
    },
    'MOO-VELO-BOLD-LUSD': {
        KITE: 10,
        OP: 0,
    },
    MSETH: {
        KITE: 0,
        OP: 0,
    },

    RETH: {
        KITE: 0,
        OP: 0,
    },
    OP: {
        KITE: 0,
        OP: 0,
    },
    TBTC: {
        KITE: 0,
        OP: 0,
    },
    SNX: {
        KITE: 0,
        OP: 0,
    },
    HAIVELO: {
        KITE: 0,
        OP: 0,
    },
    HAIVELOV2: {
        KITE: 50,
        OP: 0,
    },
    HAIAERO: {
        KITE: 50,
        OP: 0,
    },
    HAIAEROV2: { KITE: 0, OP: 0 },
    // Testnet
    WBTC: {
        KITE: 0,
        OP: 0,
    },
    STN: {
        KITE: 0,
        OP: 0,
    },
    TTM: {
        KITE: 0,
        OP: 0,
    },
}

const aeroVaultRates: typeof previousVaultRates = {
    ...previousVaultRates,
    HAIVELOV2: { KITE: 0, OP: 0 },
    HAIAERO: { KITE: 0, OP: 0 },
    'YV-VELO-MSETH-WETH': { KITE: 0, OP: 0 },
    'MOO-VELO-BOLD-LUSD': { KITE: 0, OP: 0 },
    HAIAEROV2: { KITE: 50, OP: 0 },
}

export const getVaultRewardRates = (active = aeroRewardsActive()) => (active ? aeroVaultRates : previousVaultRates)

export const REWARDS = {
    get vaults() {
        return getVaultRewardRates()
    },
    uniswap: {
        ['0x146b020399769339509c98b7b353d19130c150ec'.toLowerCase()]: {
            KITE: 0,
            OP: 100,
        },
    },
    velodrome: {
        // vAMMV2-KITE/HAI
        ['0xf2d3941b6E1cbD3616061E556Eb06986147715d1'.toLowerCase()]: {
            KITE: 0,
            OP: 0,
        },
        // vAMMV2-ALETH/HAI
        ['0x056B153132F105356d95CcF34a0065A28617DaC4'.toLowerCase()]: {
            KITE: 0,
            OP: 0,
        },
        // vAMMV2-ALUSD/HAI
        ['0x2408DC2B6CAD3af2Bd65474F0167a107b8b0Be0b'.toLowerCase()]: {
            KITE: 0,
            OP: 0,
        },
    },
    default: {
        OP: 0,
        KITE: 0,
    },
}

/**
 * Staking rewards configuration for LP staking pools.
 * Maps pool namespace to daily reward amounts.
 */
const previousStakingRates = {
    'lp-hai-aero-aero': { KITE: 0, OP: 0 },
    // HAI/BOLD Curve LP Staking - 50 KITE per day
    'lp-hai-bold-curve': {
        KITE: 50,
        OP: 0,
    },
    // haiVELO/VELO LP Staking - 25 KITE per day + HAI rewards (shared with haiVELO depositors)
    'lp-hai-velo-velo': {
        KITE: 25,
        OP: 0,
        HAI_SHARED: true, // Indicates HAI rewards are shared proportionally by TVL
    },
}

const aeroStakingRates: typeof previousStakingRates = {
    ...previousStakingRates,
    'lp-hai-velo-velo': { ...previousStakingRates['lp-hai-velo-velo'], KITE: 0 },
    'lp-hai-aero-aero': { KITE: AERO_LP_KITE_PER_DAY, OP: 0 },
}

export const getStakingRewards = (active = aeroRewardsActive()) => (active ? aeroStakingRates : previousStakingRates)

// export const VELO_SUGAR_ADDRESS = '0xC8229d65581afE8f04344A6706FF45faECC426f9'
export const VELO_SUGAR_ADDRESS = '0x3b919747b46b13cffd9f16629cff951c0b7ea1e2'

export const KITE_ADDRESS = '0xf467C7d5a4A9C4687fFc7986aC6aD5A4c81E1404'
export const HAI_ADDRESS = '0x10398AbC267496E49106B07dd6BE13364D10dC71'

export const HAI_KITE_SYMBOL = 'vAMMV2-HAI/KITE'

// const veloPools = [
// 	{
// 			pair: ['HAI', 'SUSD'] as any,
// 			rewards: {
// 					OP: 100,
// 					KITE: 30,
// 			},
// 			earnLink:
// 					'https://velodrome.finance/deposit?token0=0x10398AbC267496E49106B07dd6BE13364D10dC71&token1=0x8c6f28f2F1A3C87F0f938b96d27520d9751ec8d9&type=0',
// 	},
// 	{
// 			pair: ['KITE', 'OP'] as any,
// 			rewards: {
// 					OP: 0,
// 					KITE: 50,
// 			},
// 			earnLink:
// 					'https://velodrome.finance/deposit?token0=0x4200000000000000000000000000000000000042&token1=0xf467C7d5a4A9C4687fFc7986aC6aD5A4c81E1404&type=-1',
// 	},
// ]
