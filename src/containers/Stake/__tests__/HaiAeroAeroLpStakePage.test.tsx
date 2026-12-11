import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BigNumber, utils } from 'ethers'
import { ThemeProvider } from 'styled-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { base } from 'viem/chains'

import { haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { darkTheme } from '~/styles/themes'
import HaiAeroAeroLpStakePage from '../HaiAeroAeroLpStakePage'

const mocks = vi.hoisted(() => ({
    call: vi.fn(),
    send: vi.fn(),
    addresses: vi.fn(),
    receipt: vi.fn(),
    refetch: vi.fn(),
    rewardWeight: vi.fn(),
    switchChain: vi.fn(),
}))

const owner = '0x1111111111111111111111111111111111111111'
const tokens = utils.parseEther
const iface = new utils.Interface([
    'function approve(address,uint256)',
    'function stake(address,uint256)',
    'function initiateWithdrawal(uint256)',
    'function withdraw()',
    'function cancelWithdrawal()',
])
const initial = () => ({
    account: owner,
    wallet: tokens('2'),
    allowance: tokens('0'),
    staked: tokens('0'),
    pending: tokens('0'),
    receiptAllowance: tokens('0'),
    receiptBalance: tokens('0'),
    totalStaked: tokens('5'),
    cooldown: 300,
    timestamp: 1000,
    withdrawAfter: 1300,
})
let state = initial()
let address: string | undefined
let network: number
let queryClient: QueryClient

vi.mock('~/hooks/staking/useEarnLpBoosts', () => ({ useLpRewardWeight: mocks.rewardWeight }))

vi.mock('~/hooks/staking/useHaiAeroLpPosition', async () => ({
    ...(await vi.importActual<typeof import('~/hooks/staking/useHaiAeroLpPosition')>(
        '~/hooks/staking/useHaiAeroLpPosition'
    )),
    baseStakingClient: { call: mocks.call, waitForTransactionReceipt: mocks.receipt },
    useHaiAeroLpPosition: () => ({ data: state, refetch: mocks.refetch, isError: false }),
}))
vi.mock('wagmi', async () => ({
    ...(await vi.importActual<typeof import('wagmi')>('wagmi')),
    useAccount: () => ({ address }),
    useNetwork: () => ({ chain: { id: network } }),
    useSwitchNetwork: () => ({ switchNetworkAsync: mocks.switchChain }),
    useWalletClient: () => ({ data: { getAddresses: mocks.addresses, sendTransaction: mocks.send } }),
}))
vi.mock('~/components/LazyConnectButton', () => ({ LazyConnectButton: () => <button>Connect wallet</button> }))
vi.mock('../HaiAeroLpActivity', () => ({ HaiAeroLpActivity: () => <div>Base staking activity</div> }))

function page() {
    return (
        <QueryClientProvider client={queryClient}>
            <ThemeProvider theme={darkTheme}>
                <HaiAeroAeroLpStakePage />
            </ThemeProvider>
        </QueryClientProvider>
    )
}
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement
async function click(name: string) {
    await act(async () => {
        fireEvent.click(button(name))
    })
}
function enter(n: string, label = 'Amount to stake') {
    fireEvent.change(screen.getByLabelText(label), { target: { value: n } })
}
function expected(to: string, name: string, args: (string | BigNumber)[] = []) {
    const call = { account: owner, to, data: iface.encodeFunctionData(name, args) }
    expect(mocks.call).toHaveBeenLastCalledWith(call)
    expect(mocks.send).toHaveBeenLastCalledWith({ ...call, chain: base })
}

describe('Base haiAERO/AERO LP staking', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        state = initial()
        address = owner
        network = base.id
        queryClient = new QueryClient()
        mocks.rewardWeight.mockReturnValue({ boost: undefined })
        mocks.addresses.mockResolvedValue([owner])
        mocks.send.mockResolvedValue('0x' + 'a'.repeat(64))
        mocks.receipt.mockResolvedValue({ status: 'success' })
    })
    afterEach(cleanup)

    it('displays the same wallet-specific reward boost as Earn for active and pending LP', () => {
        state.staked = tokens('65')
        state.pending = tokens('10')
        mocks.rewardWeight.mockReturnValue({ boost: 1.0028756 })
        render(page())
        expect(mocks.rewardWeight).toHaveBeenCalledWith(owner, 'haiAero', true, false)
        expect(screen.getByText('My LP reward boost')).toBeTruthy()
        expect(screen.getByText('1.0029×')).toBeTruthy()
    })

    it('gates wallet writes and switches to Base', async () => {
        address = undefined
        const { rerender } = render(page())
        expect(button('Connect wallet')).toBeTruthy()
        address = owner
        network = 10
        rerender(page())
        await click('Switch to Base')
        expect(mocks.switchChain).toHaveBeenCalledWith(8453)
        expect(mocks.send).not.toHaveBeenCalled()
    })

    it('simulates exact approval and stake on Base for the same amount and recipient', async () => {
        const { rerender } = render(page())
        enter('2.000000000000000001')
        expect(button('Insufficient LP balance').disabled).toBe(true)
        const qty = '1.000000000000000001'
        enter(qty)
        await click('Approve LP tokens')
        expected(pool.stakeToken, 'approve', [pool.manager, tokens(qty)])
        state.allowance = tokens(qty)
        rerender(page())
        await click('Stake')
        expected(pool.manager, 'stake', [owner, tokens(qty)])
        expect(screen.getByRole('status').textContent).toBe('Confirmed on Base.')
        expect(mocks.refetch).toHaveBeenCalledTimes(2)
    })

    it('supports starting, extending and cancelling a pending withdrawal', async () => {
        state.staked = tokens('2')
        const { rerender } = render(page())
        expect(screen.getByText('40%')).toBeTruthy()
        enter('1', 'Amount to unstake')
        await click('Start withdrawal')
        expected(pool.manager, 'initiateWithdrawal', [tokens('1')])
        state.staked = state.pending = state.receiptBalance = tokens('1')
        rerender(page())
        expect(button('Approve receipt tokens').disabled).toBe(true)
        expect(
            screen.getByText('If you add more LP to this withdrawal, the full pending amount unlocks 5 minutes later.')
        ).toBeTruthy()
        enter('0.5', 'Amount to unstake')
        await click('Add to withdrawal')
        expected(pool.manager, 'initiateWithdrawal', [tokens('0.5')])
        await click('Cancel withdrawal')
        expected(pool.manager, 'cancelWithdrawal')
    })

    it('requires a sufficient receipt balance and approval before the cooled-down balance can be withdrawn', async () => {
        state.timestamp = state.withdrawAfter
        state.pending = tokens('1.5')
        state.receiptBalance = tokens('0.5')
        const { rerender } = render(page())
        expect(button('Approve receipt tokens').disabled).toBe(true)
        expect(screen.getByText(/Return 1 more stHaiAeroAeroLP/)).toBeTruthy()
        state.receiptBalance = state.pending
        rerender(page())
        await click('Approve receipt tokens')
        expected(pool.receiptToken, 'approve', [pool.manager, tokens('1.5')])
        state.receiptAllowance = state.pending
        rerender(page())
        await click('Withdraw LP tokens')
        expected(pool.manager, 'withdraw')
    })

    it('keeps the amount and does not submit if simulation fails or the signer changes', async () => {
        mocks.call.mockRejectedValueOnce(new Error('Simulation failed'))
        render(page())
        enter('1')
        await click('Approve LP tokens')
        expect(screen.getByRole('alert').textContent).toBe('Simulation failed')
        mocks.addresses.mockResolvedValueOnce([])
        await click('Approve LP tokens')
        expect(screen.getByRole('alert').textContent).toContain('account changed')
        expect(mocks.send).not.toHaveBeenCalled()
    })

    it('shows both directions in Manage and preserves the active amount when viewing Activity', async () => {
        render(page())
        expect(button('Manage').getAttribute('aria-pressed')).toBe('true')
        enter('1')
        enter('0.25', 'Amount to unstake')
        expect((screen.getByLabelText('Amount to stake') as HTMLInputElement).value).toBe('')
        await click('Activity')
        expect(screen.getByText('Base staking activity')).toBeTruthy()
        expect(screen.queryByLabelText('Amount to unstake')).toBeNull()
        await click('Manage')
        expect((screen.getByLabelText('Amount to unstake') as HTMLInputElement).value).toBe('0.25')
        await click('Clear All')
        expect(button('Stake').disabled).toBe(true)
        expect(mocks.send).not.toHaveBeenCalled()
    })
})
