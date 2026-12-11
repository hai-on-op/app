import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isChunkLoadError, shouldReloadUpdatedApp } from './routeChunkRecovery'

const moduleTag = (name: string) => `<script type="module" src="/assets/${name}.js"></script>`
const request = vi.fn()
const htmlResponse = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })

describe('route chunk recovery', () => {
    beforeEach(() => {
        document.head.insertAdjacentHTML('beforeend', moduleTag('index-old'))
        window.history.replaceState(null, '', '/stake/hai-aero-aero-lp?tab=activity#position')
        vi.stubGlobal('fetch', request)
    })

    afterEach(() => {
        document.head.querySelector('script[type="module"]')?.remove()
        window.history.replaceState(null, '', '/')
        sessionStorage.clear()
        request.mockReset()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it('recognizes module fetch failures across browsers and leaves application errors alone', () => {
        for (const message of [
            'Failed to fetch dynamically imported module: /assets/Stake-old.js',
            'error loading dynamically imported module: /assets/Stake-old.js',
            'Importing a module script failed.',
            'Unable to preload CSS for /assets/Stake-old.css',
        ]) {
            expect(isChunkLoadError(new TypeError(message))).toBe(true)
        }
        expect(isChunkLoadError(new TypeError('Failed to fetch'))).toBe(false)
        expect(isChunkLoadError(new Error('Transaction rejected'))).toBe(false)
    })

    it('reloads once per updated entry, including when the browser serves the old HTML again', async () => {
        request.mockImplementation(() => htmlResponse(moduleTag('index-new')))
        expect(await shouldReloadUpdatedApp()).toBe(true)
        expect(request).toHaveBeenCalledWith('/stake/hai-aero-aero-lp?tab=activity', {
            cache: 'no-store',
            headers: { Accept: 'text/html' },
        })
        expect(await shouldReloadUpdatedApp()).toBe(false)
        request.mockResolvedValueOnce(htmlResponse(moduleTag('index-next')))
        expect(await shouldReloadUpdatedApp()).toBe(true)
    })

    it('leaves manual recovery available for same-build, invalid, or unavailable responses', async () => {
        request
            .mockResolvedValueOnce(htmlResponse(moduleTag('index-old')))
            .mockResolvedValueOnce(htmlResponse('<p>Service unavailable</p>'))
            .mockResolvedValueOnce(new Response(moduleTag('index-new'), { status: 503 }))
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        for (let i = 0; i < 4; i++) expect(await shouldReloadUpdatedApp()).toBe(false)
    })

    it('avoids a reload loop when the browser blocks session storage', async () => {
        request.mockResolvedValueOnce(htmlResponse(moduleTag('index-new')))
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('Storage disabled')
        })
        expect(await shouldReloadUpdatedApp()).toBe(false)
    })
})
