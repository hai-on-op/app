import React from 'react'
import styled from 'styled-components'

import error from './assets/error.svg'
import { isChunkLoadError, shouldReloadUpdatedApp } from './utils/routeChunkRecovery'

interface State {
    error: Error | null
    errorInfo: React.ErrorInfo | null
}

interface Props {
    children?: React.ReactNode
}

export class ErrorBoundary extends React.Component<Props, State> {
    state: State = {
        error: null,
        errorInfo: null,
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        this.setState({ error, errorInfo })
        if (isChunkLoadError(error)) {
            void shouldReloadUpdatedApp().then((updated) => {
                if (updated) window.location.reload()
            })
        }
    }

    render() {
        const { children } = this.props
        if (this.state.errorInfo) {
            const chunkFailed = isChunkLoadError(this.state.error)
            return (
                <Container>
                    <Content>
                        {chunkFailed ? (
                            <>
                                <h2>This page couldn’t load.</h2>
                                <button type="button" onClick={() => window.location.reload()}>
                                    Reload page
                                </button>
                            </>
                        ) : (
                            <>
                                <img src={error} alt="" />
                                <h2>Something went wrong.</h2>
                            </>
                        )}
                        <Details>
                            <summary>Details</summary>
                            {this.state.error && this.state.error.toString()}
                            <br />
                            {this.state.errorInfo.componentStack}
                        </Details>
                    </Content>
                </Container>
            )
        }
        return children
    }
}

const Container = styled.div`
    width: 100%;
    height: 100%;
    background: #1e1a3a;
    position: relative;
    height: 100vh;
    color: #fff;
    padding: 30px;
    display: flex;
    align-items: center;
`

const Content = styled.div`
    max-width: 900px;
    margin: 0 auto;
    text-align: center;
    img {
        margin-bottom: 30px;
        width: 300px;
    }
    h1 {
        font-weight: normal;
    }
`

const Details = styled.details`
    white-space: 'pre-wrap';
`
