import type { ComponentProps } from 'react'
import type { AuctionsList } from './AuctionsList'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { loadAuctionHistory, type AuctionHistory } from '~/utils/auctions/history/load'
import { Auctions } from './index'

vi.mock('~/utils/constants', () => ({ NETWORK_ID: 10 }))
vi.mock('~/hooks', () => ({ usePublicGeb: () => ({}) }))
vi.mock('~/store', () => ({
    useStoreActions: () => ({ auctionModel: {} }),
    useStoreState: () => ({ auctionModel: {}, connectWalletModel: {} }),
}))
vi.mock('~/utils/auctions/history/load', () => ({ loadAuctionHistory: vi.fn() }))
vi.mock('./AuctionsList', () => ({
    AuctionsList: ({ history, canAct, isError, onRetry }: ComponentProps<typeof AuctionsList>) => (
        <>
            <span>Block {history?.throughBlock}</span>
            <button disabled={!canAct}>Bid</button>
            {isError && <button onClick={onRetry}>Retry</button>}
        </>
    ),
}))

afterEach(cleanup)

it('keeps confirmed history visible after a live RPC failure and enables actions only after a successful retry', async () => {
    const checkpoint: AuctionHistory = { auctions: [], throughBlock: 100 }
    vi.mocked(loadAuctionHistory)
        .mockImplementationOnce(async (_geb, onCheckpoint) => {
            onCheckpoint?.(checkpoint)
            throw new Error('RPC unavailable')
        })
        .mockResolvedValueOnce({ auctions: [], throughBlock: 110 })
    const client = new QueryClient({ logger: { log: () => {}, warn: () => {}, error: () => {} } })
    render(
        <QueryClientProvider client={client}>
            <Auctions />
        </QueryClientProvider>
    )
    await screen.findByText('Block 100')
    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect((screen.getByText('Bid') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(retry)
    await screen.findByText('Block 110')
    await waitFor(() => expect((screen.getByText('Bid') as HTMLButtonElement).disabled).toBe(false))
    expect(screen.queryByText('Retry')).toBeNull()
})
