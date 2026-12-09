import { useRef, useState } from 'react'
import { BigNumber, utils } from 'ethers'
import styled from 'styled-components'
import type { Address, Hex } from 'viem'
import { base } from 'viem/chains'
import { useAccount, useNetwork, useSwitchNetwork, useWalletClient } from 'wagmi'

import { LazyConnectButton } from '~/components/LazyConnectButton'
import { Link } from '~/components/Link'
import { NavContainer } from '~/components/NavContainer'
import { NumberInput } from '~/components/NumberInput'
import { useAeroRewardsActive } from '~/hooks/useAeroRewardsActive'
import { baseStakingClient, haiAeroManagerAbi, useHaiAeroLpPosition } from '~/hooks/staking/useHaiAeroLpPosition'
import { ERC20_ABI } from '~/services/aeroV2/abi'
import { haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { DashedContainerStyle, Flex, HaiButton, Text } from '~/styles'
import { AERO_LP_KITE_PER_DAY, AERO_REWARDS_START_TIME } from '~/utils/rewards'
import { formatTimeFromSeconds } from '~/utils/time'

type Action = 'approveLp' | 'stake' | 'initiateWithdrawal' | 'approveReceipt' | 'withdraw' | 'cancelWithdrawal'

const labels: Record<Action, string> = {
    approveLp: 'Approve LP tokens',
    stake: 'Stake LP tokens',
    initiateWithdrawal: 'Start withdrawal',
    approveReceipt: 'Approve receipt tokens',
    withdraw: 'Withdraw LP tokens',
    cancelWithdrawal: 'Cancel withdrawal',
}

const managerInterface = new utils.Interface(haiAeroManagerAbi)
const erc20Interface = new utils.Interface(ERC20_ABI)

function stakingCall(action: Action, owner: Address, amount: BigNumber | undefined): { to: Address; data: Hex } {
    if (action === 'withdraw' || action === 'cancelWithdrawal')
        return { to: pool.manager, data: managerInterface.encodeFunctionData(action) as Hex }

    if (!amount || amount.isZero()) throw new Error('Enter an LP amount greater than zero.')
    if (action === 'approveLp' || action === 'approveReceipt') {
        return {
            to: action === 'approveLp' ? pool.stakeToken : pool.receiptToken,
            data: erc20Interface.encodeFunctionData('approve', [pool.manager, amount]) as Hex,
        }
    }
    return {
        to: pool.manager,
        data: managerInterface.encodeFunctionData(action, action === 'stake' ? [owner, amount] : [amount]) as Hex,
    }
}

function parseAmount(value: string) {
    try {
        const amount = utils.parseEther(value)
        return amount.gt(0) ? amount : undefined
    } catch {
        return undefined
    }
}

function displayAmount(wei?: BigNumber) {
    if (!wei) return '—'
    const exact = utils.formatEther(wei)
    const rounded = Number(exact).toLocaleString('en-US', { maximumFractionDigits: 6 })
    return rounded === '0' && !wei.isZero() ? '<0.000001' : rounded
}

function transactionError(error: unknown) {
    if (error && typeof error === 'object' && 'shortMessage' in error && typeof error.shortMessage === 'string')
        return error.shortMessage
    return error instanceof Error ? error.message : 'The transaction could not be completed.'
}

export default function HaiAeroAeroLpStakePage() {
    const { address } = useAccount()
    // A different account should never inherit another wallet's form or transaction feedback.
    return <StakeForm key={address || 'disconnected'} address={address} />
}

function StakeForm({ address }: { address?: `0x${string}` }) {
    const rewardsActive = useAeroRewardsActive()
    const { chain } = useNetwork()
    const onBase = chain?.id === pool.chainId
    const { switchNetworkAsync } = useSwitchNetwork()
    const { data: wallet } = useWalletClient({ chainId: pool.chainId })
    const position = useHaiAeroLpPosition(address)
    const data = position.data
    const [tab, setTab] = useState(0)
    const [input, setInput] = useState('')
    const [busy, setBusy] = useState(false)
    const locked = useRef(false)
    const [error, setError] = useState('')
    const [status, setStatus] = useState('')
    const [hash, setHash] = useState('')
    const unstaking = tab === 1
    const amount = parseAmount(input)
    const available = unstaking ? data?.staked : data?.wallet
    const insufficient = amount && available && amount.gt(available)
    const pending = data && !data.pending.isZero()
    const showInput = !unstaking || !pending || (!!data && !data.staked.isZero())
    const secondsLeft = data ? Math.max(0, data.withdrawAfter - data.timestamp) : 0
    const withdrawAction = data && data.receiptAllowance.lt(data.pending) ? 'approveReceipt' : 'withdraw'
    const canSubmit = Boolean(address && onBase && wallet && data && !position.isError && !busy)
    const depositAction = amount && data?.allowance.lt(amount) ? 'approveLp' : 'stake'
    const inputAction = unstaking ? 'initiateWithdrawal' : depositAction

    async function submit(action: Action) {
        if (!canSubmit || !data || !address || !wallet || locked.current) return
        locked.current = true
        setBusy(true)
        setStatus('Confirm in your wallet.')
        setError('')
        setHash('')
        try {
            const call = stakingCall(action, address, action === 'approveReceipt' ? data.pending : amount)
            await baseStakingClient.call({ ...call, account: address })
            if ((await wallet.getAddresses())[0]?.toLowerCase() !== address.toLowerCase())
                throw new Error('Your connected account changed. Review the new balance and try again.')
            const txHash = await wallet.sendTransaction({ ...call, account: address, chain: base })
            setHash(txHash)
            setStatus('Waiting for confirmation on Base.')
            let superseded = false
            const receipt = await baseStakingClient.waitForTransactionReceipt({
                hash: txHash,
                onReplaced: ({ reason, transaction }) => {
                    superseded = reason !== 'repriced'
                    setHash(transaction.hash)
                },
            })
            if (superseded) throw new Error('Your wallet replaced this transaction.')
            if (receipt.status !== 'success') throw new Error('The transaction reverted on Base.')
            if (action === 'stake' || action === 'initiateWithdrawal') setInput('')
            setStatus('Confirmed on Base.')
        } catch (err) {
            setError(transactionError(err))
            setStatus('')
        } finally {
            await position.refetch()
            locked.current = false
            setBusy(false)
        }
    }

    async function switchToBase() {
        try {
            setError('')
            if (!switchNetworkAsync) throw new Error('Switch to Base in your wallet to continue.')
            await switchNetworkAsync(pool.chainId)
        } catch (err) {
            setError(transactionError(err))
        }
    }

    return (
        <NavContainer
            navItems={['Stake', 'Unstake']}
            selected={tab}
            onSelect={(index) => {
                if (busy || index === tab) return
                setTab(index)
                setInput('')
            }}
            headerContent={<Link href={pool.poolUrl}>Get haiAERO/AERO LP on Aero ↗</Link>}
        >
            <Layout>
                <Flex $column $gap={16}>
                    <Text as="h2" $fontSize="1.3rem" $fontWeight={700}>
                        haiAERO/AERO LP staking
                    </Text>
                    <Text>
                        Stake your LP tokens on Base to share in {AERO_LP_KITE_PER_DAY} KITE per day
                        {rewardsActive
                            ? '.'
                            : ` starting ${new Date(AERO_REWARDS_START_TIME).toLocaleDateString('en-US', {
                                  month: 'long',
                                  day: 'numeric',
                                  timeZone: 'UTC',
                              })} UTC.`}
                    </Text>
                    <Stats>
                        <div>
                            <dt>Total staked</dt>
                            <dd>{displayAmount(data?.totalStaked)} LP</dd>
                        </div>
                        {address && (
                            <div>
                                <dt>Your active stake</dt>
                                <dd>{displayAmount(data?.staked)} LP</dd>
                            </div>
                        )}
                        <div>
                            <dt>Withdrawal cooldown</dt>
                            <dd>{data ? formatTimeFromSeconds(data.cooldown) : '—'}</dd>
                        </div>
                    </Stats>
                </Flex>
                <Flex $column $gap={16}>
                    {showInput && (
                        <NumberInput
                            aria-label={unstaking ? 'Amount to unstake' : 'Amount to stake'}
                            label={unstaking ? 'Amount to unstake' : 'Amount to stake'}
                            subLabel={address && available ? `Max: ${displayAmount(available)} LP` : ''}
                            unitLabel="LP"
                            onMax={available && !busy ? () => setInput(utils.formatEther(available)) : undefined}
                            value={input}
                            onChange={setInput}
                            disabled={busy || !address}
                            placeholder="0.00"
                        />
                    )}
                    {unstaking && pending && data && (
                        <>
                            <Text $fontWeight={700}>Pending withdrawal · {displayAmount(data.pending)} LP</Text>
                            <Text>
                                {secondsLeft
                                    ? `Available at ${new Date(data.withdrawAfter * 1000).toLocaleTimeString()}.`
                                    : 'Your withdrawal is ready.'}
                            </Text>
                            {data.receiptBalance.lt(data.pending) && (
                                <Text>
                                    Return {displayAmount(data.pending.sub(data.receiptBalance))} more stHaiAeroAeroLP
                                    to this wallet to complete withdrawal.
                                </Text>
                            )}
                        </>
                    )}
                    {position.isError && (
                        <Text role="alert">
                            Unable to read staking balances from Base.{' '}
                            <button onClick={() => position.refetch()}>Retry</button>
                        </Text>
                    )}
                    {!address ? (
                        <LazyConnectButton />
                    ) : !onBase ? (
                        <HaiButton onClick={switchToBase}>Switch to Base</HaiButton>
                    ) : (
                        <>
                            {unstaking && pending && data && (
                                <>
                                    <HaiButton
                                        $variant="yellowish"
                                        disabled={!canSubmit || secondsLeft > 0 || data.receiptBalance.lt(data.pending)}
                                        onClick={() => submit(withdrawAction)}
                                    >
                                        {labels[withdrawAction]}
                                    </HaiButton>
                                    <HaiButton disabled={!canSubmit} onClick={() => submit('cancelWithdrawal')}>
                                        {labels.cancelWithdrawal}
                                    </HaiButton>
                                </>
                            )}
                            {showInput && (
                                <>
                                    {unstaking && pending && data && (
                                        <Text>
                                            Adding LP restarts the {formatTimeFromSeconds(data.cooldown)} cooldown for
                                            the full pending withdrawal.
                                        </Text>
                                    )}
                                    <HaiButton
                                        $variant="yellowish"
                                        disabled={!canSubmit || !amount || !!insufficient}
                                        onClick={() => submit(inputAction)}
                                    >
                                        {insufficient
                                            ? 'Insufficient LP balance'
                                            : unstaking && pending
                                            ? 'Add to withdrawal'
                                            : labels[inputAction]}
                                    </HaiButton>
                                </>
                            )}
                        </>
                    )}
                    {status && <Text role="status">{status}</Text>}
                    {error && <Text role="alert">{error}</Text>}
                    {hash && <Link href={`https://basescan.org/tx/${hash}`}>View transaction on BaseScan ↗</Link>}
                </Flex>
            </Layout>
        </NavContainer>
    )
}

const Layout = styled.div`
    display: grid;
    grid-template-columns: minmax(0, 5fr) minmax(0, 3fr);
    gap: 48px;
    width: 100%;
    overflow-wrap: anywhere;
    ${({ theme }) => theme.mediaWidth.upToMedium`
        grid-template-columns: 1fr;
        gap: 24px;
        padding: 24px;
    `}
`

const Stats = styled.dl`
    ${DashedContainerStyle}
    display: flex;
    flex-wrap: wrap;
    gap: 24px;
    padding: 20px;
    margin: 0;
    dt {
        font-size: 0.8rem;
    }
    dd {
        margin: 4px 0 0;
        font-weight: 700;
    }
`
