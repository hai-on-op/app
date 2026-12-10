import React from 'react'
import type { ReactChildren, TokenKey } from '~/types'
import { formatCollateralLabel, TOKEN_LOGOS } from '~/utils'
import { useStoreState } from '~/store'
import { useAnalytics } from '~/providers/AnalyticsProvider'

import styled, { css } from 'styled-components'
import { CenteredFlex, Flex, Text } from '~/styles'
import { Tooltip } from './Tooltip'
import { IconCycler } from './Icons/IconCycler'
import { BlockBanner } from '~/components/BlockBanner'

type TokenArrayProps = {
    tokens: (TokenKey | 'All' | 'Collateral')[]
    size?: number
    label?: string
    hideLabel?: boolean
}

export function TokenArray({ tokens, size = 32, label, hideLabel = false }: TokenArrayProps) {
    // const tokenBg = (token: string) => {
    //     switch (token) {
    //         case 'MOO-VELO-V2-OP-VELO':
    //             return 'white'
    //         case 'VELO':
    //             return 'white'
    //         case 'PXETH':
    //             return 'black'
    //         case 'TBTC':
    //             return 'black'
    //         case 'LINK':
    //             return '#335DD2'
    //         case 'ALETH':
    //             return '#eecabc'
    //         default:
    //             return 'greenish'
    //     }
    // }

    const containerContent = (
        <>
            {tokens.map((token, i) => {
                switch (token) {
                    case 'MOO-VELO-V2-OP-VELO':
                        return (
                            <React.Fragment key={i}>
                                <img
                                    key={`${i}-MOO`}
                                    src={TOKEN_LOGOS['MOO']}
                                    alt={token}
                                    className={`token-${token}`}
                                    style={{ backgroundColor: 'white' }}
                                />
                                <img
                                    key={`${i}-VELO`}
                                    src={TOKEN_LOGOS['VELO']}
                                    alt={token}
                                    className={`token-${token}`}
                                    style={{ backgroundColor: 'white' }}
                                />
                                <img key={`${i}-OP`} src={TOKEN_LOGOS['OP']} alt={token} className={`token-${token}`} />
                            </React.Fragment>
                        )
                    case 'All':
                    case 'Collateral':
                        return <CyclingTokenArray key={i} size={size} includeProtocolTokens={token === 'All'} />
                    default:
                        return (
                            <React.Fragment key={i}>
                                {token == 'VELO' ? (
                                    <img
                                        src={TOKEN_LOGOS[token]}
                                        alt={token}
                                        width={48}
                                        height={48}
                                        className={`token-${token}`}
                                        style={{ backgroundColor: 'white' }}
                                    />
                                ) : (
                                    <img
                                        src={TOKEN_LOGOS[token]}
                                        alt={token}
                                        width={48}
                                        height={48}
                                        className={`token-${token}`}
                                    />
                                )}
                            </React.Fragment>
                        )
                }
            })}
        </>
    )

    return (
        <Flex $align="center" $gap={12} $grow={0}>
            {tokens[0] == 'MOO-VELO-V2-OP-VELO' && (
                <div style={{ position: 'absolute' }}>
                    <div style={{ position: 'absolute', top: -20, left: -10, opacity: 0.65 }}>
                        <BlockBanner text="EXPERIMENTAL" $justify="flex-start" $fontSize=".5rem">
                            --
                        </BlockBanner>
                    </div>
                </div>
            )}
            {tokens[0] == 'YV-VELO-ALETH-WETH' ||
            tokens[0] == 'YV-VELO-MSETH-WETH' ||
            tokens[0] == 'MOO-VELO-BOLD-LUSD' ? (
                <>{containerContent}</>
            ) : (
                <IconContainer $size={size}>{containerContent}</IconContainer>
            )}
            {!hideLabel && tokens.length < 3 && (
                <Text $fontWeight={700}>
                    {tokens[0] == 'YV-VELO-ALETH-WETH'
                        ? 'yvVelo-alETH-WETH'
                        : tokens[0] == 'YV-VELO-MSETH-WETH'
                        ? 'yvVelo-msETH-WETH'
                        : tokens[0] == 'MOO-VELO-BOLD-LUSD'
                        ? 'mooVelo-BOLD-LUSD'
                        : tokens.length === 1
                        ? formatCollateralLabel(label || tokens[0])
                        : label || `${tokens[0]}/${tokens[1]}`}
                </Text>
            )}
        </Flex>
    )
}

export const IconContainer = styled(CenteredFlex)<{ $size: number; $isKite?: boolean }>`
    width: fit-content;

    & > * {
        width: ${({ $size }) => $size}px;
        height: ${({ $size }) => $size}px;
        border-radius: 50%;
        border: ${({ theme }) => theme.border.thin};
        background-color: ${({ theme }) => theme.colors.greenish};

        &.token-KITE {
            background-color: #eecabc;
        }

        &:not(:first-child) {
            margin-left: -${({ $size }) => 0.4 * $size}px;
        }
    }
    & svg {
        width: 70%;
        height: auto;
    }
`

type RewardsArrayProps = TokenArrayProps & {
    tooltip?: ReactChildren
}
export function RewardsTokenArray({
    tokens,
    size = 18,
    label = 'REWARDS',
    hideLabel = false,
    tooltip,
}: RewardsArrayProps) {
    return (
        <RewardsContainer $pad={!hideLabel} $gap={8} $grow={0}>
            <TokenArray tokens={tokens} size={size} hideLabel />
            {!hideLabel && <Text $fontWeight={700}>{label}</Text>}
            {!!tooltip && <Tooltip width="200px">{tooltip}</Tooltip>}
        </RewardsContainer>
    )
}

const RewardsContainer = styled(CenteredFlex)<{ $pad?: boolean }>`
    height: 36px;
    padding: 6px 10px;
    ${({ $pad = false }) =>
        $pad &&
        css`
            padding-right: 12px;
        `}
    border-radius: 999px;
    background-color: white;
`

type CyclingTokenArrayProps = {
    size?: number
    tokens?: TokenKey[]
    includeProtocolTokens?: boolean
}
export function CyclingTokenArray({ size = 32, tokens, includeProtocolTokens = false }: CyclingTokenArrayProps) {
    const {
        connectWalletModel: { tokensData },
    } = useStoreState((state) => state)

    const { isOpenableCollateral } = useAnalytics()
    const icons = tokens
        ? tokens.map((token) => ({
              icon: TOKEN_LOGOS[token],
              bg: token === 'KITE' ? '#eecabc' : 'greenish',
          }))
        : Object.values(tokensData || {})
              .filter(({ symbol, isCollateral }) =>
                  isCollateral ? isOpenableCollateral(symbol) : includeProtocolTokens
              )
              .map(({ symbol }) => ({
                  icon: TOKEN_LOGOS[symbol as TokenKey],
                  bg: symbol === 'KITE' ? '#eecabc' : 'greenish',
              }))

    return <IconCycler size={size} icons={icons} />
}
