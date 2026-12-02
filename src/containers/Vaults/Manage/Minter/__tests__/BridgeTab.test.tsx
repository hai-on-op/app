import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ThemeProvider } from 'styled-components'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { darkTheme } from '~/styles/themes'
import { BridgeTab } from '../BridgeTab'

const { useMinterBridge } = vi.hoisted(() => ({ useMinterBridge: vi.fn() }))
vi.mock('~/hooks/minter', () => ({ useMinterBridge }))
vi.mock('wagmi', () => ({
    useAccount: () => ({ address: '0x123', isConnected: true }),
    useNetwork: () => ({ chain: { id: 8453 } }),
    useSwitchNetwork: () => ({}),
}))

const bridge = vi.fn()
const approve = vi.fn()
const hash = `0x${'a'.repeat(64)}`
const approvalWarning = 'Approve haiAERO before bridging'

function panel() {
    return (
        <ThemeProvider theme={darkTheme}>
            <BridgeTab initialDirection="base-to-optimism" />
        </ThemeProvider>
    )
}

function hookState() {
    return {
        bridge,
        approve,
        config: { estimatedBridgeTimeSeconds: 30 },
        isOnSourceChain: true,
        quote: { isLoading: false, feeFormatted: '0.0001' },
        approval: { needsApproval: false },
        sourceBalance: { formatted: '5' },
    }
}

afterEach(cleanup)

describe('legacy bridge dispatch', () => {
    beforeEach(() => {
        vi.resetAllMocks()
        useMinterBridge.mockReturnValue(hookState())
    })

    it('clears the submitted amount on source confirmation and keeps the next draft through delivery', async () => {
        let confirm: (hash: string) => void = () => {}
        bridge.mockReturnValue(new Promise<string>((resolve) => (confirm = resolve)))
        const view = render(panel())
        const input = screen.getByRole('spinbutton') as HTMLInputElement
        fireEvent.change(input, { target: { value: '1' } })
        fireEvent.click(screen.getByRole('button', { name: 'Bridge to Optimism' }))

        const confirmed = { status: 'confirmed', sourceTxHash: hash }
        const consumedApproval = {
            ...hookState(),
            approval: { needsApproval: true },
            validationError: approvalWarning,
            activeTransaction: confirmed,
        }
        useMinterBridge.mockReturnValue({ ...consumedApproval, isBridging: true })
        view.rerender(panel())
        expect(screen.queryByText(approvalWarning)).toBeNull()
        expect(screen.queryByRole('button', { name: 'Approve haiAERO' })).toBeNull()

        useMinterBridge.mockReturnValue({ ...consumedApproval, isWaitingForDelivery: true })
        await act(async () => confirm(hash))
        view.rerender(panel())
        expect(input.value).toBe('')
        expect(screen.getByText('Waiting for tokens to arrive on Optimism...')).toBeTruthy()
        expect(screen.getByRole('link', { name: `Tx: ${hash}` })).toBeTruthy()
        expect(screen.queryByText(approvalWarning)).toBeNull()
        expect(screen.queryByRole('button', { name: 'Approve haiAERO' })).toBeNull()

        fireEvent.change(input, { target: { value: '2' } })
        useMinterBridge.mockReturnValue({
            ...consumedApproval,
            activeTransaction: { ...confirmed, status: 'delivered' },
        })
        view.rerender(panel())
        expect(input.value).toBe('2')
        fireEvent.click(screen.getByRole('button', { name: 'Approve haiAERO' }))
        expect(approve).toHaveBeenCalledWith('2')
        expect(bridge).toHaveBeenCalledTimes(1)
    })

    it('keeps the amount after a rejected dispatch so it can be retried', async () => {
        bridge.mockResolvedValue(undefined)
        render(panel())
        const input = screen.getByRole('spinbutton') as HTMLInputElement
        fireEvent.change(input, { target: { value: '1' } })
        const submit = screen.getByRole('button', { name: 'Bridge to Optimism' })
        await act(async () => {
            fireEvent.click(submit)
        })
        expect(input.value).toBe('1')

        bridge.mockResolvedValue(hash)
        await act(async () => {
            fireEvent.click(submit)
        })
        expect(input.value).toBe('')
        expect(bridge).toHaveBeenCalledTimes(2)
    })
})
