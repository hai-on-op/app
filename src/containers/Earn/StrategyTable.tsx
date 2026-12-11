import type { SetState, SortableHeader, Sorting, Strategy, TokenKey } from '~/types'
import { formatNumberWithStyle } from '~/utils'
import styled from 'styled-components'
import { Flex, Grid, Text } from '~/styles'
import { RewardsTokenArray, TokenArray } from '~/components/TokenArray'
import { StrategyTableButton } from './StrategyTableButton'
import { Table } from '~/components/Table'
import { Link } from '~/components/Link'
import { ComingSoon } from '~/components/ComingSoon'

type StrategyTableProps = {
    headers: SortableHeader[]
    rows: Strategy[]
    loading?: boolean
    error?: string
    sorting: Sorting
    setSorting: SetState<Sorting>
}

// const BoostBadge = styled(HaiButton)`
//     height: 48px;
//     border: 2px solid rgba(0, 0, 0, 0.1);
//     margin-left: 8px;
//     padding: 2px 8px;
//     font-size: 0.8rem;
//     background-color: white;
//     border-radius: 999px;
//     height: 26px;
//     cursor: default;

//     & > *:nth-child(2) {
//     }

//     ${({ theme }) => theme.mediaWidth.upToSmall`
//         width: fit-content;
//     `}
// `

const BadgeWrapper = styled.div`
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
`

const Badge = styled.div`
    margin-left: 0px;
    width: 38.84px;
    height: 18.77px;
    background: #ffffff;
    backdrop-filter: blur(50px);
    border-radius: 23.5px;
    display: flex;
    align-items: center;
    justify-content: center;

    font-style: normal;
    font-weight: 700;
    font-size: 7px;
    line-height: 8px;
    text-align: center;
    color: #00ac11;
    box-sizing: border-box;
`

const StyledRewardsAPYContainer = styled.div`
    display: flex;
    align-items: flex-start;
    justify-content: flex-start;
`

const StyledRewardsAPY = styled.div`
    //font-size: 2.2em;
    font-weight: 700;
    text-decoration: line-through;
`

const StyledRewardsAPYWithBoost = styled.div`
    color: #00ac11;
    //font-size: 2.2em;
    font-weight: 700;
    margin-left: 8px;
`

export function StrategyTable({ headers, rows, loading, error, sorting, setSorting }: StrategyTableProps) {
    return (
        <Table
            headers={headers}
            headerContainer={TableHeader}
            loading={loading && !error && !rows.length}
            error={rows.length ? undefined : error}
            footer={
                !!rows.length && (loading || error) ? (
                    <Text role="status">{error ? 'Some market data is unavailable.' : 'Loading other markets…'}</Text>
                ) : undefined
            }
            errorContent="Unable to load earning strategies. Reload the page to try again."
            isEmpty={!rows.length}
            sorting={sorting}
            setSorting={setSorting}
            compactQuery="upToMedium"
            rows={rows.map(
                ({
                    pair,
                    label,
                    startsAt,
                    actionLabel,
                    actionUnavailable,
                    aprLabel,
                    aprUnavailable,
                    poolApr,
                    showBoostRange,
                    lpStake,
                    rewardTokens,
                    rewards,
                    tvl,
                    userPosition,
                    earnPlatform,
                    earnAddress,
                    earnLink,
                    strategyType,
                    apr,
                    boostAPR,
                }) => {
                    const dailyRewards = rewards?.filter(({ emission }) => emission > 0) || []
                    const tokens: TokenKey[] =
                        rewardTokens ||
                        (dailyRewards.length
                            ? dailyRewards.map(({ token }) => token)
                            : earnPlatform === 'velodrome'
                            ? ['VELO']
                            : strategyType === 'stake'
                            ? ['HAI', 'KITE', 'OP']
                            : ['HAI'])
                    const start =
                        startsAt &&
                        new Date(startsAt).toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            timeZone: 'UTC',
                        })

                    return (
                        <Table.Row
                            key={strategyType + '-' + pair.join('/') + '-' + (earnAddress || '')}
                            container={TableRow}
                            headers={headers}
                            compactQuery="upToMedium"
                            items={[
                                {
                                    content: (
                                        <Grid $columns="1fr min-content 12px" $align="center" $gap={12}>
                                            <Flex $justify="flex-start" $align="center" $gap={8}>
                                                <TokenArray tokens={pair} hideLabel />
                                                <Flex $column $align="flex-start" $gap={2}>
                                                    <Text $fontWeight={700}>
                                                        {label ||
                                                            pair
                                                                .map((t) =>
                                                                    strategyType === 'borrow' && t === 'HAIVELO'
                                                                        ? 'HAIVELOV1'
                                                                        : t
                                                                )
                                                                .join('/')}
                                                    </Text>
                                                    {dailyRewards.length > 0 && (
                                                        <Text $fontSize="0.8em">
                                                            {dailyRewards
                                                                .map(
                                                                    ({ emission, token }) => `${emission} ${token}/day`
                                                                )
                                                                .join(' + ')}
                                                            {start ? ` from ${start} UTC` : ''}
                                                        </Text>
                                                    )}
                                                </Flex>
                                            </Flex>
                                            {tokens.length > 0 && (
                                                <RewardsTokenArray
                                                    tokens={tokens}
                                                    tooltip={
                                                        <EarnEmissionTooltip
                                                            rewards={rewards}
                                                            earnPlatform={earnPlatform}
                                                            earnLink={earnLink}
                                                            strategyType={strategyType}
                                                            pair={pair}
                                                        />
                                                    }
                                                />
                                            )}
                                        </Grid>
                                    ),
                                    props: { $fontSize: 'inherit' },
                                },
                                {
                                    content: <Text $fontWeight={700}>{strategyType?.toUpperCase()}</Text>,
                                },
                                {
                                    content: (
                                        <ComingSoon $justify="flex-start" active={!!earnPlatform && !earnAddress}>
                                            <Text $fontWeight={700}>
                                                {lpStake
                                                    ? formatNumberWithStyle(lpStake.total, { maxDecimals: 4 }) + ' LP'
                                                    : tvl
                                                    ? formatNumberWithStyle(tvl, {
                                                          style: 'currency',
                                                          maxDecimals: 1,
                                                          suffixed: true,
                                                      })
                                                    : '-'}
                                            </Text>
                                        </ComingSoon>
                                    ),
                                },
                                {
                                    content: (
                                        <ComingSoon $justify="flex-start" active={!!earnPlatform && !earnAddress}>
                                            <Text $fontWeight={700}>
                                                {lpStake
                                                    ? lpStake.user === undefined
                                                        ? '—'
                                                        : formatNumberWithStyle(lpStake.user, { maxDecimals: 4 }) +
                                                          ' LP'
                                                    : userPosition && userPosition !== '0'
                                                    ? formatNumberWithStyle(userPosition, {
                                                          style: 'currency',
                                                          maxDecimals: 1,
                                                          suffixed: true,
                                                      })
                                                    : '-'}
                                            </Text>
                                        </ComingSoon>
                                    ),
                                },
                                {
                                    content: (
                                        <Flex $width="100%" $justify="flex-start" $align="center" $gap={12}>
                                            <Text $fontWeight={700}>
                                                {showBoostRange
                                                    ? '1–2×'
                                                    : !aprUnavailable && !!boostAPR && boostAPR.myBoost > 0
                                                    ? formatNumberWithStyle(boostAPR.myBoost, {
                                                          maxDecimals: 2,
                                                          suffixed: false,
                                                      }) + 'x'
                                                    : '-'}
                                            </Text>
                                            {!aprUnavailable &&
                                                !showBoostRange &&
                                                !!boostAPR &&
                                                boostAPR.myBoost > 0 && (
                                                    <BadgeWrapper>
                                                        <Badge>BOOST</Badge>
                                                    </BadgeWrapper>
                                                )}
                                        </Flex>
                                    ),
                                },
                                {
                                    content: (
                                        <Flex $column $gap={2} $align="flex-start">
                                            <div
                                                style={{ flexDirection: 'row', display: 'flex', alignItems: 'center' }}
                                            >
                                                {aprUnavailable ? (
                                                    <Text>—</Text>
                                                ) : poolApr !== undefined ? (
                                                    <Text $fontWeight={700}>
                                                        {formatNumberWithStyle(poolApr, {
                                                            style: 'percent',
                                                            maxDecimals: 1,
                                                        })}{' '}
                                                        pool APR
                                                    </Text>
                                                ) : !!boostAPR && boostAPR.myBoost ? (
                                                    boostAPR.baseAPR === boostAPR.myBoostedAPR ? (
                                                        <Text $fontWeight={700}>
                                                            {formatNumberWithStyle(boostAPR.baseAPR / 100, {
                                                                style: 'percent',
                                                                scalingFactor: 100,
                                                                maxDecimals: 1,
                                                                suffixed: true,
                                                            })}
                                                        </Text>
                                                    ) : (
                                                        <StyledRewardsAPYContainer>
                                                            <StyledRewardsAPY>
                                                                {formatNumberWithStyle(boostAPR.baseAPR / 100, {
                                                                    style: 'percent',
                                                                    scalingFactor: 100,
                                                                    maxDecimals: 1,
                                                                    suffixed: true,
                                                                })}
                                                            </StyledRewardsAPY>
                                                            <StyledRewardsAPYWithBoost>
                                                                {' '}
                                                                {formatNumberWithStyle(boostAPR.myBoostedAPR / 100, {
                                                                    style: 'percent',
                                                                    scalingFactor: 100,
                                                                    maxDecimals: 1,
                                                                    suffixed: true,
                                                                })}
                                                            </StyledRewardsAPYWithBoost>
                                                        </StyledRewardsAPYContainer>
                                                    )
                                                ) : (
                                                    <Text $fontWeight={700}>
                                                        {formatNumberWithStyle(apr, {
                                                            style: 'percent',
                                                            scalingFactor: 100,
                                                            maxDecimals: 1,
                                                            suffixed: true,
                                                        })}
                                                        {aprLabel && ` ${aprLabel}`}
                                                    </Text>
                                                )}
                                            </div>
                                            {/* {isLST && (
                                                <BoostBadge>
                                                    <IconContainer $size={18}>
                                                        <img
                                                            key={i}
                                                            src={kiteImg}
                                                            alt={'kite'}
                                                            width={48}
                                                            height={48}
                                                            className={`token-KITE`}
                                                        />
                                                    </IconContainer>
                                                    <Text
                                                        $fontSize="0.8em"
                                                        style={{ marginLeft: '-7px', display: 'flex' }}
                                                    >
                                                        2x KITE Boost&nbsp;
                                                        <Tooltip width="200px">
                                                            HAI DAO is adding <br />
                                                            2x KITE Boost for 2 months
                                                            <br />
                                                            1/15/25 - 3/15/25
                                                        </Tooltip>
                                                    </Text>
                                                </BoostBadge>
                                            )} */}
                                        </Flex>
                                    ),
                                },

                                {
                                    content: (
                                        <Flex $width="100%" $justify="flex-end">
                                            {actionUnavailable ? (
                                                <Text>{actionUnavailable}</Text>
                                            ) : (
                                                <StrategyTableButton
                                                    earnPlatform={earnPlatform}
                                                    earnLink={earnLink}
                                                    actionLabel={actionLabel}
                                                />
                                            )}
                                        </Flex>
                                    ),
                                    unwrapped: true,
                                },
                            ]}
                        />
                    )
                }
            )}
        />
    )
}

const TableHeader = styled(Grid)`
    grid-template-columns:
        340px minmax(100px, 1fr) minmax(100px, 1fr) minmax(100px, 1fr) minmax(100px, 1fr) minmax(100px, 1fr)
        220px;
    align-items: center;
    padding: 0px;
    padding-left: 6px;
    font-size: 0.8rem;

    & > *:not(:last-child) {
        padding: 0 4px;
    }
`
const TableRow = styled(TableHeader)`
    border-radius: 999px;
    &:hover {
        background-color: rgba(0, 0, 0, 0.1);
    }

    ${({ theme }) => theme.mediaWidth.upToMedium`
        padding: 24px;
        grid-template-columns: 1.25fr 1fr 1fr;
        grid-gap: 12px;
        border-radius: 0px;

        &:not(:first-child) {
            border-top: ${theme.border.medium};
        }
        &:hover {
            background-color: unset;
        }
        & > *:last-child {
            justify-content: flex-start;
        }
    `}
    ${({ theme }) => theme.mediaWidth.upToSmall`
        grid-template-columns: 1fr 1fr;
        & > *:first-child {
            grid-column: 1 / -1;
        }
        & > *:last-child {
            grid-column: 1 / -1;
        }
    `}
`

type EarnEmissionTooltipProps = {
    rewards: Strategy['rewards']
    earnPlatform: Strategy['earnPlatform']
    earnLink: Strategy['earnLink']
    strategyType: Strategy['strategyType']
    pair: Strategy['pair']
}
function EarnEmissionTooltip({ rewards, earnPlatform, earnLink, strategyType, pair }: EarnEmissionTooltipProps) {
    if (earnPlatform === 'velodrome')
        return (
            <Flex $width="140px" $column $justify="flex-end" $align="flex-start" $gap={4}>
                <Text>
                    {`After depositing tokens into pool, LP tokens must be staked on Velodrome to receive rewards from`}
                    &nbsp;
                    <Link href={earnLink || 'https://velodrome.finance'} $align="center">
                        Velodrome.
                    </Link>
                </Text>
            </Flex>
        )

    if (strategyType == 'hold') {
        return (
            <Flex $width="140px" $column $justify="flex-end" $align="flex-start" $gap={4}>
                <Text $fontWeight={700}>
                    Market participants can buy and hold HAI in order to speculate on the redemption rate. The
                    redemption rate is expressed here as rewards APY.
                    <br />
                    <br />
                    <Link href={'https://docs.letsgethai.com/detailed/intro/protocol.html'} $align="center">
                        Learn more.
                    </Link>
                </Text>
            </Flex>
        )
    }

    if (strategyType === 'borrow' && pair.includes('HAIAEROV2')) {
        return (
            <Flex $width="200px">
                <Text>
                    The pool APR annualizes KITE rewards across all haiAERO v2 debt on Optimism. Each eligible wallet’s
                    reward weight is its debt multiplied by one plus its share of eligible debt.
                </Text>
            </Flex>
        )
    }

    if (strategyType == 'deposit') {
        const isHaiAero = pair.includes('HAIAERO')
        return (
            <Flex $width="140px" $column $justify="flex-end" $align="flex-start" $gap={4}>
                <Text $fontWeight={700}>
                    {isHaiAero
                        ? 'Each funded HAI distribution vests over seven days for haiAERO v1 vault positions that qualified for that distribution.'
                        : 'Each funded HAI distribution vests over seven days for haiVELO v1 and v2 vault positions that qualified for that distribution.'}
                    <br />
                    <br />
                </Text>
            </Flex>
        )
    }

    if (strategyType == 'stake') {
        const isAeroLp = pair.includes('HAIAEROV2') && pair.includes('AERO')
        const isHaiBoldLp = pair.includes('BOLD')
        const isHaiVeloVeloLp = pair.includes('HAIVELO') && pair.includes('VELO')
        return (
            <Flex $width="140px" $column $justify="flex-end" $align="flex-start" $gap={4}>
                <Text $fontWeight={700}>
                    {isAeroLp
                        ? 'Stake haiAERO v2/AERO LP tokens on Base. Staked KITE on Optimism boosts your share of the daily campaign by up to 2×.'
                        : isHaiBoldLp
                        ? 'The HAI/BOLD pool APR combines underlying LP yield and the daily KITE campaign across staked LP. Each wallet’s KITE payout depends on its share of boosted stake.'
                        : isHaiVeloVeloLp
                        ? rewards.some(({ token, emission }) => token === 'KITE' && emission > 0)
                            ? 'Staked haiVELO/VELO LP shares daily KITE emissions and funded HAI rewards.'
                            : 'Funded HAI vests over seven days for qualifying haiVELO/VELO LP and vault positions. Staked KITE boosts their combined reward weight.'
                        : 'Stake KITE to earn protocol fees and boost your incentives.'}
                </Text>
            </Flex>
        )
    }

    return (
        <Flex $width="140px" $column $justify="flex-end" $align="flex-start" $gap={4}>
            <Text $fontWeight={700} $whiteSpace="nowrap">
                Daily Emissions
            </Text>
            {rewards.map(({ token, emission }) => (
                <Flex key={token} $width="100%" $justify="space-between" $align="center" $gap={12}>
                    <Text>{token}:</Text>
                    <Text>{formatNumberWithStyle(emission, { maxDecimals: 1 })}</Text>
                </Flex>
            ))}
            {earnPlatform === 'uniswap' && <Text $fontSize="0.8em">Incentives are for full-range only</Text>}
        </Flex>
    )
}
