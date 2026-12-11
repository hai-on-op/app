import { useState, useEffect } from 'react'
import type { StrategyAprResult } from '~/apr/types'
import {
    formatApr,
    unpricedBorrowToken,
    formatUsd,
    formatBoost,
    formatNumber,
    getStrategyLabel,
    getSourceLabel,
    getBoostColor,
    estimateUserDailyRewardsUsd,
} from './utils'
import { Section, SectionHeader, Badge, BoostBar } from './shared'

import styled, { css } from 'styled-components'
import { DashedContainerStyle, type DashedContainerProps, Flex, Text } from '~/styles'

type Props = {
    strategies: StrategyAprResult[]
    defaultExpandedId?: string | null
}

/**
 * Build narrative explanation of *why* the APR is what it is,
 * referencing concrete token amounts, prices, and dollar values.
 */
function buildNarrative(strategy: StrategyAprResult) {
    const lines: Array<{ text: string; value: string; color?: string }> = []
    const boost = strategy.boost

    // -- Position tokens: what's in the pool --
    for (const pt of strategy.positionTokens) {
        if (pt.totalAmount > 0) {
            lines.push({
                text: `The pool holds ${formatNumber(pt.totalAmount)} ${pt.symbol} at ${formatUsd(
                    pt.priceUsd
                )} each, worth`,
                value: formatUsd(pt.totalValueUsd),
            })
        }
        if (pt.userAmount > 0) {
            lines.push({
                text: `You have ${formatNumber(pt.userAmount)} ${pt.symbol}, worth`,
                value: formatUsd(pt.userValueUsd),
                color: '#22d3ee',
            })
        }
    }

    // -- Reward tokens: what's being distributed --
    for (const rt of strategy.rewardTokens) {
        if (rt.dailyEmission > 0) {
            lines.push({
                text: `${formatNumber(rt.dailyEmission)} ${rt.symbol} distributed daily at ${formatUsd(
                    rt.priceUsd
                )} each, worth`,
                value: `${formatUsd(rt.dailyValueUsd)}/day (${formatUsd(rt.annualValueUsd)}/year)`,
            })
        }
    }

    const debtShareBoost = strategy.id === 'vault-HAIAEROV2'
    const useBoostedDenom =
        (strategy.type !== 'borrow' || debtShareBoost) && boost && boost.totalBoostedValueParticipating > 0
    const aprDenominator = useBoostedDenom ? boost.totalBoostedValueParticipating : strategy.tvl
    for (const comp of strategy.components) {
        const denomLabel =
            !boost && debtShareBoost && comp.boosted
                ? 'the boost-weighted eligible debt'
                : useBoostedDenom
                ? `${formatUsd(aprDenominator)} of boost-weighted position value`
                : `${formatUsd(aprDenominator)} of position value`

        switch (comp.source) {
            case 'redemption-rate':
                lines.push({
                    text: `The HAI redemption rate grows your purchasing power at`,
                    value: `${formatApr(comp.apr)} annually`,
                })
                break
            case 'hai-rewards':
                lines.push({
                    text: `HAI rewards spread across ${denomLabel} gives`,
                    value: `${formatApr(comp.apr)} base APR`,
                })
                if (comp.boosted) {
                    lines.push({
                        text: `Your reward weight applies to this part of the APR`,
                        value: '',
                        color: '#f59e0b',
                    })
                }
                break
            case 'kite-incentives':
                lines.push({
                    text: `KITE incentives spread across ${denomLabel} gives`,
                    value: `${formatApr(comp.apr)} base APR`,
                })
                if (comp.boosted) {
                    lines.push({
                        text: `Your reward weight applies to this part of the APR`,
                        value: '',
                        color: '#f59e0b',
                    })
                }
                break
            case 'staking-rewards':
                lines.push({
                    text: `Protocol fee rewards against ${formatUsd(strategy.tvl)} staked value yields`,
                    value: `${formatApr(comp.apr)} APR`,
                })
                break
            case 'underlying-yield':
                lines.push({
                    text: `Underlying LP yield (trading fees / auto-compound) contributes`,
                    value: `${formatApr(comp.apr)} APR`,
                })
                break
            case 'trading-fees':
                lines.push({
                    text: `Trading fees from pool activity contribute`,
                    value: `${formatApr(comp.apr)} APR`,
                })
                break
            case 'velo-emissions':
                lines.push({
                    text: `VELO gauge emissions spread across ${formatUsd(strategy.tvl)} pool TVL gives`,
                    value: `${formatApr(comp.apr)} APR`,
                })
                break
            default:
                lines.push({
                    text: `${getSourceLabel(comp.source)} contributes`,
                    value: formatApr(comp.apr),
                })
        }
    }

    // -- Combined base APR --
    if (strategy.components.length > 1) {
        lines.push({
            text: `All sources combined give a base APR of`,
            value: formatApr(strategy.baseApr),
        })
    }

    if (boost && boost.myValueParticipating > 0) {
        if (useBoostedDenom) {
            lines.push({
                text: 'The distributor divides the incentive budget across this much boost-weighted value',
                value: formatUsd(boost.totalBoostedValueParticipating),
            })
        }
        lines.push({
            text: debtShareBoost
                ? 'Your borrowing weight is 1 plus your share of eligible haiAERO v2 debt'
                : 'Your reward weight is 1 plus your share of staked KITE divided by your share of the participating pool, capped at 2×',
            value: formatBoost(boost.myBoost),
        })
        lines.push({
            text: 'Applying your weight to the boostable rewards gives an estimated APR of',
            value: formatApr(boost.boostedApr),
            color: getBoostColor(boost.myBoost),
        })
    }

    // -- Net APR for vault strategies (underlying yield + incentives - stability fee) --
    if (strategy.type === 'borrow' && strategy.netApr !== undefined) {
        const uApr = strategy.underlyingApr || 0
        const sFee = strategy.stabilityFee || 0
        const incentiveApr = boost?.boostedApr ?? strategy.poolApr ?? strategy.baseApr

        lines.push({
            text: 'Borrowing incentives accrue on eligible outstanding HAI debt. The net APR estimate below assumes $2 of collateral for every $1 of debt and includes collateral yield and the stability fee.',
            value: '',
        })

        // Breakdown
        lines.push({
            text: `NET APR BREAKDOWN (assumes 200% collateral ratio):`,
            value: '',
            color: '#f59e0b',
        })
        if (uApr > 0) {
            lines.push({
                text: `  $2 collateral earning underlying yield:`,
                value: formatApr(uApr),
            })
        } else {
            lines.push({
                text: `  $2 collateral earning underlying yield:`,
                value: '0%',
            })
        }
        lines.push({
            text: `  $1 HAI earning KITE incentives:`,
            value: formatApr(incentiveApr),
        })
        if (sFee > 0) {
            lines.push({
                text: `  $1 HAI stability fee (annual cost):`,
                value: `-${formatApr(sFee)}`,
                color: '#ef4444',
            })
        }
        lines.push({
            text: `  Weighted average across $3 of collateral and debt exposure:`,
            value: '',
        })
        lines.push({
            text: `  = (2 × ${formatApr(uApr)} + (${formatApr(incentiveApr)} − ${formatApr(sFee)})) / 3 =`,
            value: `${formatApr(strategy.netApr)} Net APR`,
            color: strategy.netApr > 0 ? '#10b981' : '#ef4444',
        })
    }

    const daily = estimateUserDailyRewardsUsd(strategy)
    if (daily !== undefined) {
        lines.push({
            text: `Estimated daily earnings on your ${formatUsd(strategy.userPosition)} position`,
            value: `${formatUsd(daily)}/day (${formatUsd(daily * 365)}/year)`,
            color: '#22d3ee',
        })
    }

    return lines
}

export function StrategyDetail({ strategies, defaultExpandedId }: Props) {
    const [expandedId, setExpandedId] = useState<string | null>(defaultExpandedId ?? null)

    useEffect(() => {
        if (defaultExpandedId) setExpandedId(defaultExpandedId)
    }, [defaultExpandedId])
    const withTvl = strategies.filter((s) => s.tvl > 0 || (unpricedBorrowToken(s)?.totalAmount ?? 0) > 0)

    return (
        <Section>
            <SectionHeader>APR BREAKDOWN BY STRATEGY</SectionHeader>
            {withTvl.map((strategy) => {
                const isExpanded = expandedId === strategy.id
                const boost = strategy.boost
                const multiplier = strategy.walletBoost ?? boost?.myBoost
                const unpriced = unpricedBorrowToken(strategy)
                const daily = estimateUserDailyRewardsUsd(strategy)
                const narrative = isExpanded && !strategy.aprUnavailable ? buildNarrative(strategy) : []

                return (
                    <DetailCard key={strategy.id} $borderOpacity={0.2}>
                        {/* ---- Summary row ---- */}
                        <SummaryRow onClick={() => setExpandedId(isExpanded ? null : strategy.id)}>
                            <Flex $gap={12} $align="center">
                                <Text $fontWeight={700} $fontSize="1rem">
                                    {getStrategyLabel(strategy.id)}
                                </Text>
                                <TypeBadge>{strategy.type}</TypeBadge>
                                {multiplier && multiplier > 1 && (
                                    <BoostPill $color={getBoostColor(multiplier)}>{formatBoost(multiplier)}</BoostPill>
                                )}
                                {strategy.userPosition > 0 && (
                                    <TokenBadge $color="#22d3ee">{formatUsd(strategy.userPosition)}</TokenBadge>
                                )}
                            </Flex>
                            <Flex $gap={24} $align="center">
                                {strategy.type === 'borrow' && strategy.netApr !== undefined && (
                                    <Flex $column $align="flex-end" $gap={2}>
                                        <Text $fontSize="0.7rem" style={{ opacity: 0.4 }}>
                                            Net APR
                                        </Text>
                                        <Text $fontWeight={700} $fontSize="1.1rem" style={{ opacity: 0.7 }}>
                                            {formatApr(strategy.netApr)}
                                        </Text>
                                    </Flex>
                                )}
                                <Flex $column $align="flex-end" $gap={2}>
                                    <Text $fontSize="0.7rem" style={{ opacity: 0.4 }}>
                                        {strategy.type === 'borrow' ? 'Incentive APR' : 'Effective APR'}
                                    </Text>
                                    <Text $fontWeight={700} $fontSize="1.1rem">
                                        {strategy.aprUnavailable
                                            ? '—'
                                            : formatApr(
                                                  strategy.type === 'borrow'
                                                      ? boost?.boostedApr ?? strategy.poolApr ?? strategy.baseApr
                                                      : strategy.effectiveApr
                                              )}
                                    </Text>
                                </Flex>
                                <CaretIcon $expanded={isExpanded}>&#9662;</CaretIcon>
                            </Flex>
                        </SummaryRow>

                        {isExpanded && (
                            <ExpandedContent>
                                {/* ---- Narrative ---- */}
                                <NarrativeBlock>
                                    {strategy.aprUnavailable && (
                                        <Text>An APR estimate is unavailable for this strategy.</Text>
                                    )}
                                    {narrative.map((line, i) => (
                                        <NarrativeLine key={i}>
                                            <span style={line.color ? { color: line.color } : undefined}>
                                                {line.text}
                                            </span>
                                            {line.value && (
                                                <NarrativeValue style={line.color ? { color: line.color } : undefined}>
                                                    {line.value}
                                                </NarrativeValue>
                                            )}
                                        </NarrativeLine>
                                    ))}
                                </NarrativeBlock>

                                {/* ---- Position tokens table ---- */}
                                {strategy.positionTokens.length > 0 && (
                                    <StrategyBlock>
                                        <SubHeader>POSITION TOKENS</SubHeader>
                                        <MiniTable>
                                            <thead>
                                                <tr>
                                                    <MiniTh>Token</MiniTh>
                                                    <MiniTh $align="right">Price</MiniTh>
                                                    <MiniTh $align="right">Pool Amount</MiniTh>
                                                    <MiniTh $align="right">Pool Value</MiniTh>
                                                    <MiniTh $align="right">Your Amount</MiniTh>
                                                    <MiniTh $align="right">Your Value</MiniTh>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {strategy.positionTokens.map((pt, i) => (
                                                    <tr key={i}>
                                                        <MiniTd>{pt.symbol}</MiniTd>
                                                        <MiniTd $align="right">
                                                            {unpriced ? '—' : formatUsd(pt.priceUsd)}
                                                        </MiniTd>
                                                        <MiniTd $align="right">{formatNumber(pt.totalAmount)}</MiniTd>
                                                        <MiniTd $align="right">
                                                            {unpriced ? '—' : formatUsd(pt.totalValueUsd)}
                                                        </MiniTd>
                                                        <MiniTd $align="right">
                                                            {pt.userAmount > 0 ? formatNumber(pt.userAmount) : '-'}
                                                        </MiniTd>
                                                        <MiniTd $align="right">
                                                            {pt.userValueUsd > 0 ? (
                                                                <span style={{ color: '#22d3ee', fontWeight: 700 }}>
                                                                    {formatUsd(pt.userValueUsd)}
                                                                </span>
                                                            ) : (
                                                                '-'
                                                            )}
                                                        </MiniTd>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </MiniTable>
                                    </StrategyBlock>
                                )}

                                {/* ---- Reward tokens table ---- */}
                                {strategy.rewardTokens.length > 0 && (
                                    <StrategyBlock>
                                        <SubHeader>REWARD TOKENS</SubHeader>
                                        <MiniTable>
                                            <thead>
                                                <tr>
                                                    <MiniTh>Token</MiniTh>
                                                    <MiniTh $align="right">Price</MiniTh>
                                                    <MiniTh $align="right">Daily Emission</MiniTh>
                                                    <MiniTh $align="right">Daily Value</MiniTh>
                                                    <MiniTh $align="right">Annual Value</MiniTh>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {strategy.rewardTokens.map((rt, i) => (
                                                    <tr key={i}>
                                                        <MiniTd>{rt.symbol}</MiniTd>
                                                        <MiniTd $align="right">{formatUsd(rt.priceUsd)}</MiniTd>
                                                        <MiniTd $align="right">
                                                            {formatNumber(rt.dailyEmission)} {rt.symbol}
                                                        </MiniTd>
                                                        <MiniTd $align="right">{formatUsd(rt.dailyValueUsd)}</MiniTd>
                                                        <MiniTd $align="right">{formatUsd(rt.annualValueUsd)}</MiniTd>
                                                    </tr>
                                                ))}
                                                {strategy.rewardTokens.length > 1 && (
                                                    <tr>
                                                        <MiniTd>
                                                            <strong>Total</strong>
                                                        </MiniTd>
                                                        <MiniTd />
                                                        <MiniTd />
                                                        <MiniTd $align="right">
                                                            <strong>
                                                                {formatUsd(
                                                                    strategy.rewardTokens.reduce(
                                                                        (s, r) => s + r.dailyValueUsd,
                                                                        0
                                                                    )
                                                                )}
                                                            </strong>
                                                        </MiniTd>
                                                        <MiniTd $align="right">
                                                            <strong>
                                                                {formatUsd(
                                                                    strategy.rewardTokens.reduce(
                                                                        (s, r) => s + r.annualValueUsd,
                                                                        0
                                                                    )
                                                                )}
                                                            </strong>
                                                        </MiniTd>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </MiniTable>
                                    </StrategyBlock>
                                )}

                                {/* ---- APR Components ---- */}
                                <StrategyBlock>
                                    <Flex $width="100%" $justify="space-between" $align="center">
                                        <SubHeader>APR COMPONENTS</SubHeader>
                                        <Text $fontSize="0.85rem" $fontWeight={700}>
                                            Base: {strategy.aprUnavailable ? '—' : formatApr(strategy.baseApr)}
                                            {boost && boost.boostedApr !== strategy.baseApr && (
                                                <span style={{ color: getBoostColor(boost.myBoost), marginLeft: 8 }}>
                                                    Boosted: {formatApr(boost.boostedApr)}
                                                </span>
                                            )}
                                        </Text>
                                    </Flex>
                                    <MiniTable>
                                        <thead>
                                            <tr>
                                                <MiniTh>Source</MiniTh>
                                                <MiniTh $align="right">APR</MiniTh>
                                                <MiniTh $align="right">Boostable</MiniTh>
                                                <MiniTh $align="right">Annual $ / $1K</MiniTh>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {strategy.components.map((comp, i) => (
                                                <tr key={i}>
                                                    <MiniTd>{getSourceLabel(comp.source)}</MiniTd>
                                                    <MiniTd $align="right">
                                                        {strategy.aprUnavailable ? '—' : formatApr(comp.apr)}
                                                    </MiniTd>
                                                    <MiniTd $align="right">
                                                        {comp.boosted ? (
                                                            <BoostPill $color="#10b981">Yes</BoostPill>
                                                        ) : (
                                                            <span style={{ opacity: 0.3 }}>No</span>
                                                        )}
                                                    </MiniTd>
                                                    <MiniTd $align="right">
                                                        {strategy.aprUnavailable ? '—' : formatUsd(comp.apr * 1000)}
                                                    </MiniTd>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </MiniTable>
                                </StrategyBlock>

                                {/* ---- Unboosted vs Boosted ---- */}
                                {boost &&
                                    (() => {
                                        return (
                                            <StrategyBlock>
                                                <SubHeader>POSITIONS &amp; BOOST</SubHeader>
                                                <Text $fontSize="0.8rem" style={{ opacity: 0.5 }}>
                                                    At 1×, the estimated APR is {formatApr(boost.baseApr)}. Applying
                                                    your {formatBoost(boost.myBoost)} weight to eligible incentives
                                                    brings it to {formatApr(boost.boostedApr)}.
                                                </Text>
                                                <MiniTable>
                                                    <thead>
                                                        <tr>
                                                            <MiniTh></MiniTh>
                                                            <MiniTh $align="right">Total Value</MiniTh>
                                                            <MiniTh $align="right">Your Value</MiniTh>
                                                            <MiniTh $align="right">Your Share</MiniTh>
                                                            <MiniTh $align="right">APR</MiniTh>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        <tr>
                                                            <MiniTd>
                                                                <span style={{ opacity: 0.5 }}>Raw positions</span>
                                                            </MiniTd>
                                                            <MiniTd $align="right">
                                                                <span style={{ opacity: 0.5 }}>
                                                                    {formatUsd(strategy.tvl)}
                                                                </span>
                                                            </MiniTd>
                                                            <MiniTd $align="right">
                                                                <span style={{ opacity: 0.5 }}>
                                                                    {boost.myValueParticipating > 0
                                                                        ? formatUsd(boost.myValueParticipating)
                                                                        : '-'}
                                                                </span>
                                                            </MiniTd>
                                                            <MiniTd $align="right">
                                                                <span style={{ opacity: 0.5 }}>
                                                                    {strategy.tvl > 0 && boost.myValueParticipating > 0
                                                                        ? `${(
                                                                              (boost.myValueParticipating /
                                                                                  strategy.tvl) *
                                                                              100
                                                                          ).toFixed(4)}%`
                                                                        : '-'}
                                                                </span>
                                                            </MiniTd>
                                                            <MiniTd $align="right">
                                                                <span style={{ opacity: 0.3 }}>—</span>
                                                            </MiniTd>
                                                        </tr>
                                                        <tr>
                                                            <MiniTd>
                                                                <strong>Boost-weighted (APR denominator)</strong>
                                                            </MiniTd>
                                                            <MiniTd $align="right">
                                                                <strong>
                                                                    {formatUsd(boost.totalBoostedValueParticipating)}
                                                                </strong>
                                                            </MiniTd>
                                                            <MiniTd $align="right">
                                                                {boost.myBoostedValueParticipating > 0
                                                                    ? formatUsd(boost.myBoostedValueParticipating)
                                                                    : '-'}
                                                            </MiniTd>
                                                            <MiniTd $align="right">
                                                                {boost.myBoostedShare > 0
                                                                    ? `${(boost.myBoostedShare * 100).toFixed(4)}%`
                                                                    : '-'}
                                                            </MiniTd>
                                                            <MiniTd $align="right">
                                                                <strong>{formatApr(boost.baseApr)}</strong>
                                                            </MiniTd>
                                                        </tr>
                                                        {boost.myBoost > 1 && (
                                                            <tr>
                                                                <MiniTd>
                                                                    <span
                                                                        style={{
                                                                            color: getBoostColor(boost.myBoost),
                                                                            fontWeight: 700,
                                                                        }}
                                                                    >
                                                                        Your effective ({formatBoost(boost.myBoost)})
                                                                    </span>
                                                                </MiniTd>
                                                                <MiniTd $align="right">—</MiniTd>
                                                                <MiniTd $align="right">—</MiniTd>
                                                                <MiniTd $align="right">—</MiniTd>
                                                                <MiniTd $align="right">
                                                                    <span
                                                                        style={{
                                                                            color: getBoostColor(boost.myBoost),
                                                                            fontWeight: 700,
                                                                        }}
                                                                    >
                                                                        {formatApr(boost.boostedApr)}
                                                                    </span>
                                                                </MiniTd>
                                                            </tr>
                                                        )}
                                                    </tbody>
                                                </MiniTable>
                                                <Flex $width="100%" $column $gap={4} style={{ marginTop: 8 }}>
                                                    <Flex $width="100%" $justify="space-between">
                                                        <Text $fontSize="0.75rem" style={{ opacity: 0.5 }}>
                                                            Boost: {formatBoost(boost.myBoost)} of 2.00x max
                                                        </Text>
                                                        <Text
                                                            $fontSize="0.75rem"
                                                            $fontWeight={700}
                                                            style={{ color: getBoostColor(boost.myBoost) }}
                                                        >
                                                            {boost.myBoost >= 2
                                                                ? 'MAX BOOST'
                                                                : `+${formatApr(
                                                                      boost.boostedApr - boost.baseApr
                                                                  )} from boost`}
                                                        </Text>
                                                    </Flex>
                                                    <BoostBar
                                                        $progress={(boost.myBoost - 1) * 100}
                                                        $color={getBoostColor(boost.myBoost)}
                                                    />
                                                </Flex>
                                            </StrategyBlock>
                                        )
                                    })()}

                                {/* ---- Footer ---- */}
                                <CardFooter>
                                    <Flex $gap={16} $align="center" style={{ flexWrap: 'wrap' }}>
                                        <FooterStat>
                                            <span style={{ opacity: 0.5 }}>Pool daily rewards:</span>{' '}
                                            <strong>
                                                {formatUsd(
                                                    strategy.rewardTokens.reduce((s, r) => s + r.dailyValueUsd, 0)
                                                )}
                                            </strong>
                                        </FooterStat>
                                        {daily !== undefined && (
                                            <>
                                                <FooterStat>
                                                    <span style={{ opacity: 0.5 }}>Your daily:</span>{' '}
                                                    <strong style={{ color: '#22d3ee' }}>{formatUsd(daily)}</strong>
                                                </FooterStat>
                                                <FooterStat>
                                                    <span style={{ opacity: 0.5 }}>Your annual:</span>{' '}
                                                    <strong style={{ color: '#22d3ee' }}>
                                                        {formatUsd(daily * 365)}
                                                    </strong>
                                                </FooterStat>
                                            </>
                                        )}
                                    </Flex>
                                    {boost && (
                                        <BoostPill $color={getBoostColor(boost.myBoost)}>
                                            Boost: {formatBoost(boost.myBoost)}
                                        </BoostPill>
                                    )}
                                </CardFooter>
                            </ExpandedContent>
                        )}
                    </DetailCard>
                )
            })}
        </Section>
    )
}

// ================= Styled components =================

const DetailCard = styled.div<DashedContainerProps>`
    ${DashedContainerStyle}
    width: 100%;
    overflow: hidden;
    &::after {
        opacity: 0.2;
    }
`
const SummaryRow = styled(Flex).attrs({
    $width: '100%',
    $justify: 'space-between',
    $align: 'center',
    $gap: 12,
})`
    padding: 16px 24px;
    flex-wrap: wrap;
    cursor: pointer;
    transition: background 0.2s;
    user-select: none;
    &:hover {
        background: rgba(255, 255, 255, 0.02);
    }
`
const CaretIcon = styled.span<{ $expanded: boolean }>`
    font-size: 1.2rem;
    transition: transform 0.3s ease;
    transform: rotate(${({ $expanded }) => ($expanded ? '180deg' : '0deg')});
    opacity: 0.5;
`
const ExpandedContent = styled(Flex).attrs({ $width: '100%', $column: true, $gap: 16 })`
    padding: 0 24px 24px;
`
const NarrativeBlock = styled(Flex).attrs({ $width: '100%', $column: true, $gap: 4 })``
const NarrativeLine = styled(Flex).attrs({
    $width: '100%',
    $justify: 'space-between',
    $align: 'baseline',
    $gap: 12,
})`
    font-size: 0.85rem;
    flex-wrap: wrap;
`
const NarrativeValue = styled.span`
    font-weight: 700;
    white-space: nowrap;
`
const StrategyBlock = styled(Flex).attrs({ $width: '100%', $column: true, $gap: 8 })`
    padding-top: 12px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
`
const SubHeader = styled(Text).attrs({ $fontSize: '0.8rem', $fontWeight: 700 })`
    opacity: 0.6;
    text-transform: uppercase;
    letter-spacing: 0.05em;
`
const MiniTable = styled.table`
    width: 100%;
    border-collapse: collapse;
`
const MiniTh = styled.th<{ $align?: string }>`
    text-align: ${({ $align }) => $align || 'left'};
    padding: 6px 8px;
    font-size: 0.75rem;
    font-weight: 700;
    opacity: 0.5;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
`
const MiniTd = styled.td<{ $align?: string }>`
    text-align: ${({ $align }) => $align || 'left'};
    padding: 6px 8px;
    font-size: 0.8rem;
    border-bottom: 1px solid rgba(255, 255, 255, 0.04);
`
const TypeBadge = styled(Badge)`
    text-transform: capitalize;
`
const TokenBadge = styled.span<{ $color: string }>`
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 700;
    white-space: nowrap;
    background: ${({ $color }) => $color}18;
    color: ${({ $color }) => $color};
`
const BoostPill = styled.span<{ $color: string }>`
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.7rem;
    font-weight: 700;
    white-space: nowrap;
    ${({ $color }) => css`
        background: ${$color}22;
        color: ${$color};
    `}
`
const CardFooter = styled(Flex).attrs({
    $width: '100%',
    $justify: 'space-between',
    $align: 'center',
    $gap: 12,
})`
    padding-top: 12px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    flex-wrap: wrap;
`
const FooterStat = styled(Text).attrs({ $fontSize: '0.8rem' })``
