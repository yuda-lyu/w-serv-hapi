import assert from 'node:assert/strict'
import fs from 'fs'
import vm from 'vm'
import http from 'http'
import { startServer, startClient, waitFor } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證前端之getToken、tokenTimeoutMs與url(連線之情境)
 *
 * 規格來源: WServHapiClient之JSDoc與規則帳本R10、R12
 * - opt.getToken「可回傳字串或有限數字(以其文字送出)，或以之完成之Promise…每次等候至多opt.tokenTimeoutMs…該次請求嘗試以'getToken timeout'失敗而發出一則error事件，並照常重試」
 * - opt.useWaitToken「待其得到有效之token…才建立資料同步」
 * - opt.url「為服務所在之路徑，不含頁面檔名…可由頁面網址取得：window.location.origin + …」, README亦載同一寫法
 */
describe('api-client-token', function() {

    let port = portOf('api-client-token')

    //msMax, 等候之上限, 小於getToken時限之預設(10秒): 時限沒有生效者即於此失敗
    let msMax = 7 * 1000

    //orAfter, 等候pm至多msMax, 逾時者得v
    let orAfter = (pm, v) => {
        return Promise.race([pm, new Promise((resolve) => setTimeout(() => resolve(v), msMax))])
    }

    //never, 永不結束之Promise
    let never = () => {
        return new Promise(() => {})
    }

    //isHeaderCall, 目前之getToken是否由w-conver-hapi為請求之標頭所呼叫(其餘為放入數據所呼叫)
    let isHeaderCall = () => {
        return new Error().stack.split('\n').slice(2, 5).some((v) => {
            return v.includes('WConverhpClient.mjs')
        })
    }

    //serve, 起伺服器並記錄verifyConn與getUserIdByToken所得之token
    let serve = async (name) => {
        let seen = { header: [], data: [] }
        let srv = await startServer({
            name: `client-token-${name}`,
            port,
            optServer: {
                verifyConn: ({ authorization }) => {
                    seen.header.push(authorization)
                    return true
                },
                getUserIdByToken: (token) => {
                    seen.data.push(token)
                    return 'id-for-admin'
                },
            },
        })
        return { srv, seen }
    }

    describe('getToken於標頭之時限', function() {

        it('為標頭所呼叫之getToken永不結束: 函數呼叫於時限後失敗並照常重試, 每次一則error; 恢復後輪詢與函數呼叫照常', async function() {
            let { srv } = await serve('timeout')
            let c = null
            let isNever = false
            let n = 0
            try {
                c = startClient({
                    port,
                    optClient: {
                        retryMain: 1,
                        tokenTimeoutMs: 200,
                        getToken: () => {
                            if (isNever && isHeaderCall()) {
                                n += 1
                                return never()
                            }
                            return 'token-7'
                        },
                    },
                })
                let fapi = await c.methods
                assert.deepEqual(await fapi.tabA.select(), [])
                isNever = true
                let t0 = Date.now()
                let err = await orAfter(fapi.tabA.select().then(() => 'resolved', (e) => e), 'pending')
                let ms = Date.now() - t0
                assert.deepEqual([String(err).includes('getToken timeout'), ms < msMax, n >= 2], [true, true, true], String(err))
                assert.ok(c.errors.filter((v) => JSON.stringify(v).includes('getToken timeout') || String(v && v.err).includes('getToken timeout')).length >= 2, JSON.stringify(c.errors))

                //恢復後: 其後之輪詢與函數呼叫皆成功
                isNever = false
                let inst = await srv.wsrv.getInstWConverServer()
                let nPolling = 0
                inst.on('execute', (func) => {
                    if (func === '[sys:polling]') {
                        nPolling += 1
                    }
                })
                await waitFor(() => nPolling >= 2, { interval: 20, msg: '輪詢未繼續' })
                assert.deepEqual(await fapi.tabA.select(), [])
            }
            finally {
                if (c) {
                    c.stop()
                }
                await srv.stop()
            }
        })

    })

    describe('可回傳之型別: 標頭與數據所帶者相同', function() {

        let cases = [
            ['字串', () => 'tk-a', 'tk-a'],
            ['以字串完成之Promise', async () => 'tk-b', 'tk-b'],
            ['0', () => 0, '0'],
            ['數字', () => 12345, '12345'],
            ['以數字完成之Promise', async () => 6.5, '6.5'],
            ['async函數回傳可等待之物件', async () => ({ then: (resolve) => resolve('tk-c') }), 'tk-c'],
            ['以Promise.resolve包裝可等待之物件', () => Promise.resolve({ then: (resolve) => resolve('tk-d') }), 'tk-d'],
            ['可等待之物件', () => ({ then: (resolve) => resolve('tk-e') }), 'tk-e'],
            ['以數字完成之可等待之物件', () => ({ then: (resolve) => setTimeout(() => resolve(77), 5) }), '77'],
        ]
        for (let useWaitToken of [false, true]) {
            it(`useWaitToken為${useWaitToken}: 字串與有限數字及以之完成之Promise、可等待之物件皆可用`, async function() {
                let { srv, seen } = await serve(`types-${useWaitToken}`)
                try {
                    let rs = []
                    for (let [name, getToken] of cases) {
                        let c = startClient({ port, optClient: { retryMain: 0, useWaitToken, getToken } })
                        try {
                            let fapi = await orAfter(c.methods, null)
                            rs.push([name, fapi === null ? null : await fapi.tabA.select(), c.errors])
                        }
                        finally {
                            c.stop()
                        }
                    }
                    assert.deepEqual(rs, cases.map(([name]) => [name, [], []]))
                    //各案之值相異, 故以首次出現之順序比對(前一案停止時在途之請求可能較晚到達)
                    assert.deepEqual([...new Set(seen.header)], cases.map(([, , token]) => `Bearer ${token}`))
                    assert.deepEqual([...new Set(seen.data)], cases.map(([, , token]) => token))
                }
                finally {
                    await srv.stop()
                }
            })
        }

    })

    describe('url之寫法', function() {

        //exprOf, 自文件取出由網址得到服務路徑之一行寫法
        let exprOf = (fp) => {
            let m = /window\.location\.origin ?\+ ?window\.location\.pathname\.replace\([^`]+?, ''\)/.exec(fs.readFileSync(fp, 'utf8'))
            assert.ok(m !== null, `${fp}沒有寫法`)
            return m[0]
        }

        //urlOf, 於某網址之頁面以該寫法得到之值
        let urlOf = (expr, href) => {
            let { origin, pathname } = new URL(href)
            return vm.runInNewContext(expr, { window: { location: { origin, pathname } } })
        }

        it('文件所載之寫法: 網址帶或不帶頁面檔名、服務位於根或下層路徑, 皆連到服務(下層者經去除路徑前綴之代理)', async function() {
            let expr = exprOf('./README.md')
            assert.equal(exprOf('./src/WServHapiClient.mjs'), expr)

            //proxy, 把/app/*轉給服務之/*
            let proxy = http.createServer((req, res) => {
                if (!req.url.startsWith('/app/')) {
                    res.statusCode = 404
                    res.end()
                    return
                }
                let fw = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url.slice(4), headers: req.headers, agent: false }, (r) => {
                    res.writeHead(r.statusCode, r.headers)
                    r.pipe(res)
                })
                fw.on('error', () => res.destroy())
                req.pipe(fw)
            })
            await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
            let { srv } = await serve('url')
            try {
                let root = `http://localhost:${port}`
                let sub = `http://127.0.0.1:${proxy.address().port}`
                let rs = []
                for (let href of [`${root}/`, `${root}/index.html`, `${root}/?a=1#/page`, `${sub}/app/`, `${sub}/app/index.html`]) {
                    let url = urlOf(expr, href)
                    let c = startClient({ port, optClient: { retryMain: 0, url } })
                    try {
                        let fapi = await orAfter(c.methods, null)
                        rs.push([url, fapi === null ? null : await fapi.tabA.select(), c.errors])
                    }
                    finally {
                        c.stop()
                    }
                }
                assert.deepEqual(rs, [`${root}/`, `${root}/`, `${root}/`, `${sub}/app/`, `${sub}/app/`].map((url) => [url, [], []]))
            }
            finally {
                await srv.stop()
                proxy.closeAllConnections()
                await new Promise((resolve) => proxy.close(resolve))
            }
        })

    })

})
