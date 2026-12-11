import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BigNumber, utils } from 'ethers'
import type { Address, Hex } from 'viem'
import { base } from 'viem/chains'
import { useAccount, useNetwork, useSwitchNetwork, useWalletClient } from 'wagmi'

import { CheckBox } from '~/components/CheckBox'
import { LazyConnectButton } from '~/components/LazyConnectButton'
import { Link } from '~/components/Link'
import { NavContainer } from '~/components/NavContainer'
import { NumberInput } from '~/components/NumberInput'
import { haiAeroLpActivityKey } from '~/hooks/staking/useHaiAeroLpActivity'
import { baseStakingClient, haiAeroManagerAbi, useHaiAeroLpPosition } from '~/hooks/staking/useHaiAeroLpPosition'
import { ERC20_ABI } from '~/services/aeroV2/abi'
import { formatHaiAeroLpAmount, haiAeroAeroLp as pool } from '~/staking/configs/haiAeroAeroLp'
import { CenteredFlex, Flex, HaiButton, Text } from '~/styles'
import { formatTimeFromSeconds } from '~/utils/time'
import { HaiAeroLpActivity } from './HaiAeroLpActivity'
import { HaiAeroLpOverview } from './Manage/HaiAeroLpOverview'
import { ManageCard, ManageCardBody, ManageCardFooter, ManageCardHeader, StakingBodyGrid } from './Manage/layout'

type Action = 'approveLp' | 'stake' | 'initiateWithdrawal' | 'approveReceipt' | 'withdraw' | 'cancelWithdrawal'

const labels: Record<Action, string> = {
    approveLp: 'Approve LP tokens',
    stake: 'Stake',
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
    const queryClient = useQueryClient()
    const { chain } = useNetwork()
    const onBase = chain?.id === pool.chainId
    const { switchNetworkAsync } = useSwitchNetwork()
    const { data: wallet } = useWalletClient({ chainId: pool.chainId })
    const position = useHaiAeroLpPosition(address)
    const data = position.data
    const [tab, setTab] = useState(0)
    const [entry, setEntry] = useState<{ side: 'stake' | 'unstake'; value: string }>({ side: 'stake', value: '' })
    const [busy, setBusy] = useState(false)
    const locked = useRef(false)
    const [error, setError] = useState('')
    const [status, setStatus] = useState('')
    const [hash, setHash] = useState('')
    const unstaking = entry.side === 'unstake'
    const amount = parseAmount(entry.value)
    const available = unstaking ? data?.staked : data?.wallet
    const insufficient = amount && available && amount.gt(available)
    const pending = data && !data.pending.isZero()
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
            if (call.to === pool.manager) {
                void queryClient.invalidateQueries({ queryKey: haiAeroLpActivityKey(address) })
            }
            if (action === 'stake' || action === 'initiateWithdrawal') setEntry({ side: 'stake', value: '' })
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
        <NavContainer navItems={['Manage', 'Activity']} selected={tab} onSelect={setTab} compactQuery="upToMedium">
            {tab === 1 ? (
                <HaiAeroLpActivity address={address} />
            ) : (
                <StakingBodyGrid>
                    <HaiAeroLpOverview position={data} connected={Boolean(address)} loading={position.isLoading} />
                    <ManageCard>
                        <ManageCardHeader>
                            <Flex $width="100%" $justify="space-between" $align="center">
                                <Text $fontWeight={700}>Manage haiAERO/AERO LP Staking</Text>
                                {entry.value && (
                                    <Text
                                        as="button"
                                        type="button"
                                        $fontSize="0.8em"
                                        $textDecoration="underline"
                                        disabled={busy}
                                        onClick={() => setEntry({ side: 'stake', value: '' })}
                                    >
                                        Clear All
                                    </Text>
                                )}
                            </Flex>
                        </ManageCardHeader>
                        <ManageCardBody>
                            {(['stake', 'unstake'] as const).map((side) => {
                                const isStake = side === 'stake'
                                const balance = isStake ? data?.wallet : data?.staked
                                const selected = entry.side === side
                                const update = (value: string) => setEntry({ side, value })
                                return (
                                    <NumberInput
                                        key={side}
                                        aria-label={isStake ? 'Amount to stake' : 'Amount to unstake'}
                                        label={
                                            <CenteredFlex $gap={8}>
                                                <CheckBox
                                                    checked={selected && Boolean(amount)}
                                                    size={14}
                                                    tabIndex={-1}
                                                    aria-hidden
                                                />
                                                <Text>{isStake ? 'Stake' : 'Unstake'}</Text>
                                            </CenteredFlex>
                                        }
                                        subLabel={
                                            address && balance
                                                ? `Max ${formatHaiAeroLpAmount(balance)} haiAERO/AERO LP`
                                                : ''
                                        }
                                        placeholder={isStake ? 'Staking Amount' : 'Unstaking Amount'}
                                        unitLabel={isStake ? 'haiAERO/AERO LP' : 'stHaiAeroAeroLP'}
                                        onMax={
                                            address && balance && !busy
                                                ? () => update(utils.formatEther(balance))
                                                : undefined
                                        }
                                        value={selected ? entry.value : ''}
                                        onChange={update}
                                        disabled={busy || !address}
                                    />
                                )
                            })}
                            {data && (
                                <Text $fontSize="0.85em">
                                    {pending && !data.staked.isZero()
                                        ? `If you add more LP to this withdrawal, the full pending amount unlocks ${formatTimeFromSeconds(
                                              data.cooldown
                                          )} later.`
                                        : `You can withdraw LP tokens ${formatTimeFromSeconds(
                                              data.cooldown
                                          )} after starting a withdrawal.`}
                                </Text>
                            )}
                            {pending && data && address && (
                                <Flex $width="100%" $column $gap={12}>
                                    <Text $fontWeight={700}>
                                        Pending withdrawal · {formatHaiAeroLpAmount(data.pending)} LP
                                    </Text>
                                    <Text>
                                        {secondsLeft
                                            ? `Available at ${new Date(
                                                  data.withdrawAfter * 1000
                                              ).toLocaleTimeString()}.`
                                            : 'Your withdrawal is ready.'}
                                    </Text>
                                    {data.receiptBalance.lt(data.pending) && (
                                        <Text>
                                            Return {formatHaiAeroLpAmount(data.pending.sub(data.receiptBalance))} more
                                            stHaiAeroAeroLP to this wallet to complete withdrawal.
                                        </Text>
                                    )}
                                    <HaiButton
                                        $variant="yellowish"
                                        $justify="center"
                                        disabled={!canSubmit || secondsLeft > 0 || data.receiptBalance.lt(data.pending)}
                                        onClick={() => submit(withdrawAction)}
                                    >
                                        {labels[withdrawAction]}
                                    </HaiButton>
                                    <HaiButton
                                        $justify="center"
                                        disabled={!canSubmit}
                                        onClick={() => submit('cancelWithdrawal')}
                                    >
                                        {labels.cancelWithdrawal}
                                    </HaiButton>
                                </Flex>
                            )}
                        </ManageCardBody>
                        <ManageCardFooter>
                            {position.isError && (
                                <Text role="alert">
                                    Unable to read staking balances from Base.{' '}
                                    <button onClick={() => position.refetch()}>Retry</button>
                                </Text>
                            )}
                            {status && <Text role="status">{status}</Text>}
                            {error && <Text role="alert">{error}</Text>}
                            {hash && (
                                <Link href={`https://basescan.org/tx/${hash}`}>View transaction on BaseScan ↗</Link>
                            )}
                            {!address ? (
                                <LazyConnectButton $width="100%" $justify="center" />
                            ) : !onBase ? (
                                <HaiButton $width="100%" $justify="center" onClick={switchToBase}>
                                    Switch to Base
                                </HaiButton>
                            ) : (
                                <HaiButton
                                    $variant="yellowish"
                                    $width="100%"
                                    $justify="center"
                                    disabled={!canSubmit || !amount || !!insufficient}
                                    onClick={() => submit(inputAction)}
                                >
                                    {insufficient
                                        ? 'Insufficient LP balance'
                                        : unstaking && pending
                                        ? 'Add to withdrawal'
                                        : labels[inputAction]}
                                </HaiButton>
                            )}
                        </ManageCardFooter>
                    </ManageCard>
                </StakingBodyGrid>
            )}
        </NavContainer>
    )
}
