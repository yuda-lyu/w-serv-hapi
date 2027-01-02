import assert from 'node:assert/strict'
import http from 'http'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import obj2u8arr from 'wsemi/src/obj2u8arr.mjs'
import WOrm from 'w-orm-lowdb/src/WOrmLowdb.mjs'
import WConverhpClient from 'w-conver-hapi/src/WConverhpClient.mjs'
import WServHapiClient from '../src/WServHapiClient.mjs'
import { captureConsole, runServ, httpReq } from './tools/api-serv.mjs'
import { waitFor, startServer, startClient } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf, reserved } = wPorts


/**
 * 驗證由下層執行之選項確實到達各下層(checkTimeoutMs到達三個下層, 上限類與診斷類到達w-conver-hapi, maxClients到達w-serv-broadcast, 前端tokenTimeoutMs、debug與四個同步之回調到達w-serv-webdata), 及下層之addTables可經本套件使用
 *
 * 規格來源: WServHapiServer與WServHapiClient之JSDoc, 規則帳本R20(各檢查由哪一層負責)
 * - opt.checkTimeoutMs「作用於verifyConn、getUserIdByToken(含輪詢之反查)、authorizeExec三個函數，每次呼叫各別計時，逾時視為不通過」
 * - opt.maxNodes「超過者於解析之前即拒絕，前端收到'too many elements in payload'而不重試，並發出一則error事件」
 * - opt.maxConns「已達上限者於呼叫verifyConn之前即回應503而不收本體」
 * - opt.maxSizeUpload「超過者於寫入任何檔案之前即拒絕，前端收到'file is too large'而不重試」
 * - opt.maxClients「已達上限時新前端之輪詢被拒絕，其error事件之內容含'[sys:polling] too many clients'，已在線者不受影響」
 * - opt.logDetail、opt.funLog「並交給w-serv-webdata與w-conver-hapi」
 * - 前端opt.getToken「等候至多opt.tokenTimeoutMs…該輪輪詢不送出而發出error事件…該次函數呼叫不送出而被拒絕，err與拒絕值皆為訊息'getToken timeout'之Error」, opt.tokenTimeoutMs「無效時取預設，opt.debug為true時提示」
 * - 前端opt.tokenTimeoutMs「須在1至2147483647之內，數字字串亦可」
 * - 前端opt.debug「並交給w-serv-webdata，getToken得到不可用之型別者由其提示一則」
 * - 前端opt.getRefreshState「傳入參數為{needToRefresh}」, opt.getRefreshTable「傳入參數為{tableName,timeTag}」, opt.getBeforeUpdateTableTags與opt.getAfterUpdateTableTags「傳入參數為{oldTableTags,newTableTags}」
 * - 前端opt.getServerMethods「本函數只呼叫一次；伺服端其後加入資料表…時，新函數補入同一物件並發出事件addServerMethods({ names })」
 *
 * 各下層自身之邊界由其測試守住, 本檔只驗到達
 */
describe('api-opt-forward', function() {

    let port = portOf('api-opt-forward')
    let never = () => new Promise(() => {})

    //call, 直接呼叫一次(不重試), 回傳結果或拒絕值
    let call = async (func, input) => {
        let cl = new WConverhpClient({ url: `http://localhost:${port}`, retryMain: 0 })
        cl.on('error', () => {})
        return await cl.execute(func, input).catch((err) => ({ rejected: err }))
    }
    let callList = (args = []) => {
        return call('[sys:getFuncList]', { __sysInputArgs__: args, __sysToken__: 't' })
    }

    describe('checkTimeoutMs到達三個下層', function() {

        //withTimeout, 以指定方式給checkTimeoutMs: 存取器第1次回100而其後回無效值者, 各下層若自行重讀即取預設(10秒)
        let ways = [
            ['數值', (o) => Object.assign(o, { checkTimeoutMs: 100 })],
            ['數字字串', (o) => Object.assign(o, { checkTimeoutMs: '100' })],
            ['第1次有效其後無效之存取器', (o) => {
                let n = 0
                return Object.defineProperty(o, 'checkTimeoutMs', {
                    enumerable: true,
                    get: () => {
                        n += 1
                        return n === 1 ? 100 : 'x'
                    },
                })
            }],
        ]
        for (let [name, withTimeout] of ways) {
            it(`${name}: 永不結束之verifyConn與getUserIdByToken皆於時限後拒絕`, async function() {
                let apis = [{ method: 'GET', path: '/a', gate: 'login', handler: () => 'x' }]
                let r1 = await runServ('forward-timeout', port, (base) => withTimeout({ ...base, apis, verifyConn: never }), async () => {
                    let t0 = Date.now()
                    let [m, a] = await Promise.all([httpReq(port, { method: 'POST', path: '/api/main', body: 'x' }), httpReq(port, { path: '/a' })])
                    return [m.headers['return-msg'], a.status, Date.now() - t0 < 2000]
                })
                assert.deepEqual(r1.out, ['permission denied', 401, true])
                let r2 = await runServ('forward-timeout', port, (base) => withTimeout({ ...base, getUserIdByToken: never }), async () => {
                    let t0 = Date.now()
                    let m = await callList()
                    return [m, Date.now() - t0 < 2000]
                })
                assert.deepEqual(r2.out, [{ state: 'error', msg: 'permission denied' }, true])
            })
        }

    })

    describe('maxNodes、maxConns、maxSizeUpload到達w-conver-hapi', function() {

        it('maxNodes: 恰等於上限者照常, 超過者拒絕', async function() {
            let r = await runServ('forward-nodes', port, { maxNodes: 5 }, async () => {
                return [await callList([]), await callList([1, 2, 3])]
            })
            assert.deepEqual([r.out[0].state, r.out[1]], ['success', { rejected: 'too many elements in payload' }])
        })

        it('maxConns: 已達上限者回503而不呼叫verifyConn, 釋出後照常', async function() {
            let n = 0
            let gate = {}
            gate.entered = new Promise((resolve) => {
                gate.enter = resolve
            })
            gate.held = new Promise((resolve) => {
                gate.release = resolve
            })
            let verifyConn = async () => { //只扣住第1次: 上限沒有到達下層者, 第2次照常完成而於斷言轉紅, 不致懸置
                n += 1
                if (n === 1) {
                    gate.enter()
                    await gate.held
                }
                return true
            }
            let send = () => httpReq(port, { method: 'POST', path: '/api/main', body: 'x' })
            let r = await runServ('forward-conns', port, { maxConns: 1, verifyConn }, async () => {
                let first = send()
                await gate.entered
                let second = await send()
                let nFull = n
                gate.release()
                await first
                let third = await send()
                return [second.status, nFull, third.status === 503, n]
            })
            assert.deepEqual(r.out, [503, 1, false, 2])
        })

        it('maxSizeUpload: 恰等於上限者照常, 超過者拒絕', async function() {
            let r = await runServ('forward-upload', port, { maxSizeUpload: 10 }, async ({ wsrv }) => {
                let inst = await wsrv.getInstWConverServer()
                inst.on('upload', (input, pm) => {
                    pm.resolve('saved')
                })
                let cl = new WConverhpClient({ url: `http://localhost:${port}`, retryMain: 0, retryUpload: 0 })
                cl.on('error', () => {})
                let up = (n) => {
                    return cl.upload(`f${n}.bin`, new Uint8Array(n).fill(n)).catch((err) => ({ rejected: err }))
                }
                return [await up(10), await up(11)]
            })
            assert.deepEqual(r.out, ['saved', { rejected: 'file is too large' }])
        })

    })

    describe('logDetail、funLog、debug到達w-conver-hapi伺服器端', function() {

        let LABEL = 'verifyConn error for apiType[main]'
        let run = (opt) => {
            return runServ('forward-diag', port, {
                verifyConn: () => {
                    throw new RangeError('secret-verify-3')
                },
                ...opt,
            }, async ({ lines }) => {
                await httpReq(port, { method: 'POST', path: '/api/main', body: 'x' })
                return [...lines]
            })
        }

        it('verifyConn拋錯時之診斷輸出: 預設寫console且不含原文, logDetail為true時含原文, 有funLog者只交給它', async function() {
            let r1 = await run({})
            assert.deepEqual(r1.out.map((v) => v.slice(1)), [[LABEL, { errType: 'RangeError' }]])
            let r2 = await run({ logDetail: true })
            assert.deepEqual([r2.out.length, r2.out[0][1], r2.out[0][2] instanceof RangeError, r2.out[0][2].message], [1, LABEL, true, 'secret-verify-3'])
            let calls = []
            let r3 = await run({ funLog: (...args) => calls.push(args) })
            assert.deepEqual([r3.out, calls.map((v) => v.slice(0, 2)), calls[0][2].message], [[], [[LABEL, { errType: 'RangeError' }]], 'secret-verify-3'])
        })

        it('debug為true時其無效選項由它提示; 未給debug時不提示', async function() {
            let msg = '[w-conver-hapi WConverhpServer] invalid opt.maxNodes: must be a positive integer, using default 5000000'
            getOptReader.resetWarned()
            let r1 = await runServ('forward-debug', port, { maxNodes: 'x' }, () => 'ready')
            assert.deepEqual([r1.out, r1.lines], ['ready', []])
            let r2 = await runServ('forward-debug', port, { maxNodes: 'x', debug: true }, () => 'ready')
            assert.deepEqual([r2.out, r2.lines], ['ready', [['warn', msg]]])
            getOptReader.resetWarned()
            let calls = []
            let r3 = await runServ('forward-debug', port, { maxNodes: 'x', debug: true, funLog: (...args) => calls.push(args) }, () => 'ready')
            assert.deepEqual([r3.out, r3.lines, calls], ['ready', [], [[msg, { fn: 'w-conver-hapi WConverhpServer', reason: 'invalid', key: 'maxNodes' }]]])
        })

    })

    describe('debug到達w-serv-webdata伺服器端', function() {

        it('debug為true時其無效選項由它提示一則; 未給debug時不提示', async function() {
            let msg = '[w-serv-webdata WServWebdataServer] invalid opt.maxClients: must be an integer from 1 to 2147483647, using default 10000'
            getOptReader.resetWarned()
            let r1 = await runServ('forward-debug-webdata', port, { maxClients: 'x' }, () => 'ready')
            assert.deepEqual([r1.out, r1.lines], ['ready', []])
            let r2 = await runServ('forward-debug-webdata', port, { maxClients: 'x', debug: true }, () => 'ready')
            assert.deepEqual([r2.out, r2.lines], ['ready', [['warn', msg]]])
            getOptReader.resetWarned()
            let calls = []
            let r3 = await runServ('forward-debug-webdata', port, { maxClients: 'x', debug: true, funLog: (...args) => calls.push(args) }, () => 'ready')
            assert.deepEqual([r3.out, r3.lines, calls], ['ready', [], [[msg, { fn: 'w-serv-webdata WServWebdataServer', reason: 'invalid', key: 'maxClients' }]]])
        })

    })

    describe('logDetail、funLog到達w-conver-hapi前端', function() {

        it('連不上時之重試訊息: 有funLog者只交給它(logDetail無效者亦同), 未給者寫console', async function() {
            let isRetry = (s) => {
                return /to retry\.\.\.$/.test(String(s))
            }
            let run = async (opt) => {
                let { lines, restore } = captureConsole()
                let calls = []
                let cli = null
                try {
                    cli = new WServHapiClient({
                        url: `http://localhost:${reserved.closed}`,
                        useShowLog: false,
                        retryMain: 1,
                        ...opt,
                        ...(opt.funLog ? { funLog: (...args) => calls.push(args) } : {}),
                    })
                    cli.on('error', () => {})
                    await waitFor(() => lines.some((v) => isRetry(v[1])) || calls.some((v) => isRetry(v[0])), { interval: 10, msg: '沒有重試訊息' })
                }
                finally {
                    if (cli) {
                        cli.clearBroadcast()
                        cli.clearSync()
                    }
                    restore()
                }
                return [lines.length > 0, calls.length > 0]
            }
            assert.deepEqual([await run({}), await run({ funLog: true }), await run({ funLog: true, logDetail: 'x' })], [[true, false], [false, true], [false, true]])
        })

    })

    describe('getToken、tokenType、logDetail到達w-conver-hapi前端', function() {

        it('getToken與tokenType: 伺服器之verifyConn收到之authorization由兩者組成, 未給tokenType者為Bearer', async function() {
            let seen = []
            let srv = await startServer({
                name: 'forward-token',
                port,
                optServer: {
                    verifyConn: ({ authorization }) => {
                        seen.push(authorization)
                        return true
                    },
                },
            })
            try {
                for (let optClient of [{}, { tokenType: 'Basic' }]) {
                    let c = startClient({ port, optClient: { retryMain: 0, getToken: () => 'token-7', ...optClient } })
                    try {
                        await c.methods
                    }
                    finally {
                        c.stop()
                    }
                }
            }
            finally {
                await srv.stop()
            }
            assert.deepEqual([...new Set(seen)], ['Bearer token-7', 'Basic token-7'])
        })

        it('logDetail: 伺服器之回應形狀異常時, 預設只輸出形狀, 為true時含回應之值', async function() {
            //以回應恆為數字之假伺服器觸發w-conver-hapi前端之診斷輸出
            let label = 'msg is not an effective object'
            let odd = http.createServer((req, res) => {
                req.resume()
                res.end(Buffer.from(obj2u8arr({ success: 1234567 })))
            })
            await new Promise((resolve) => odd.listen(0, 'localhost', resolve))
            let run = async (optClient) => {
                let { lines, restore } = captureConsole()
                let c = null
                try {
                    c = startClient({ port: odd.address().port, optClient: { retryMain: 0, ...optClient } })
                    await waitFor(() => lines.some((v) => v[1] === label), { interval: 10, msg: '沒有回應形狀異常之輸出' })
                }
                finally {
                    if (c) {
                        c.stop()
                    }
                    restore()
                }
                return JSON.stringify(lines.find((v) => v[1] === label)).includes('1234567')
            }
            try {
                assert.deepEqual([await run({}), await run({ logDetail: true })], [false, true])
            }
            finally {
                odd.closeAllConnections()
                await new Promise((resolve) => odd.close(resolve))
            }
        })

    })

    describe('tokenTimeoutMs到達w-serv-webdata前端(到達w-conver-hapi前端者見api-client-token)', function() {

        //isTimeout, 是否為取得token逾時之Error
        let isTimeout = (err) => {
            return err instanceof Error && err.message === 'getToken timeout'
        }

        it('getToken永不結束者: 輪詢與函數呼叫皆於給定之時限後失敗(預設為10秒), 其後恢復者照常', async function() {
            let srv = await startServer({ name: 'forward-token-timeout', port })
            let c = null
            let isNever = false
            try {
                c = startClient({ port, optClient: { retryMain: 0, tokenTimeoutMs: 200, getToken: () => (isNever ? never() : 'token-7') } })
                let fapi = await c.methods
                isNever = true
                let t0 = Date.now()
                let err = await fapi.tabA.select().then(() => null, (e) => e)
                assert.deepEqual([isTimeout(err), Date.now() - t0 < 5000], [true, true])
                await waitFor(() => c.errors.some((e) => e.msg === '[sys:polling] error' && isTimeout(e.err)), { interval: 20, timeout: 5000, msg: '輪詢未於時限後失敗' })
                isNever = false
                assert.deepEqual(await fapi.tabA.select(), [])
            }
            finally {
                if (c) {
                    c.stop()
                }
                await srv.stop()
            }
        })

        it('給錯者: debug為true時由本套件提示恰一則(各下層不重複提示), 未給debug者不提示', async function() {
            let msg = '[w-serv-hapi WServHapiClient] invalid opt.tokenTimeoutMs: must be an integer from 1 to 2147483647, using default 10000'
            let run = (opt) => {
                getOptReader.resetWarned()
                let { lines, restore } = captureConsole()
                let cli = null
                try {
                    cli = new WServHapiClient({ url: `http://localhost:${reserved.closed}`, useShowLog: false, retryMain: 0, tokenTimeoutMs: 0, ...opt })
                    cli.on('error', () => {})
                }
                finally {
                    if (cli) {
                        cli.clearBroadcast()
                        cli.clearSync()
                    }
                    restore()
                }
                return lines
            }
            assert.deepEqual([run({}), run({ debug: true })], [[], [['warn', msg]]])
            //範圍之兩端: 1與2147483647為有效而不提示, 超過者同給錯
            for (let [v, lines] of [[1, []], ['1', []], [2147483647, []], [2147483648, [['warn', msg]]]]) {
                assert.deepEqual([v, run({ debug: true, tokenTimeoutMs: v })], [v, lines])
            }
        })

    })

    describe('前端之debug與四個同步之回調到達w-serv-webdata前端', function() {

        it('debug為true而getToken得到不可用之型別者: 由其提示恰一則而不含所得之值; 未給debug、沒有token或有效者不提示', async function() {
            let srv = await startServer({ name: 'forward-client-debug', port })
            let run = async (token, opt) => {
                getOptReader.resetWarned()
                let msgs = []
                let c = startClient({ port, optClient: { retryMain: 0, getToken: () => token, funLog: (msg) => msgs.push(msg), ...opt } })
                try {
                    let fapi = await c.methods
                    await fapi.tabA.select()
                }
                finally {
                    c.stop()
                }
                return msgs
            }
            try {
                let msg = '[w-serv-webdata WServWebdataClient] invalid opt.getToken: must be a function that returns or resolves to a string or a finite number, using default an empty token'
                for (let [token, opt, expected] of [
                    [{ k: 'value-1' }, { debug: true }, [msg]],
                    [{ k: 'value-1' }, {}, []],
                    [null, { debug: true }, []],
                    ['token-1', { debug: true }, []],
                ]) {
                    assert.deepEqual([token, opt, await run(token, opt)], [token, opt, expected])
                }
            }
            finally {
                await srv.stop()
            }
        })

        it('四個回調各收到所載之參數', async function() {
            let srv = await startServer({ name: 'forward-client-hooks', port })
            let kpKeys = {
                getRefreshState: ['needToRefresh'],
                getRefreshTable: ['tableName', 'timeTag'],
                getBeforeUpdateTableTags: ['oldTableTags', 'newTableTags'],
                getAfterUpdateTableTags: ['oldTableTags', 'newTableTags'],
            }
            let seen = {}
            let hooks = Object.fromEntries(Object.keys(kpKeys).map((k) => {
                return [k, (msg) => {
                    seen[k] = kpKeys[k].filter((key) => key in msg)
                }]
            }))
            let c = startClient({ port, optClient: { retryMain: 0, ...hooks } })
            try {
                await waitFor(() => Object.keys(seen).length === 4, { interval: 20, timeout: 5000, msg: '四個回調未全部收到' })
                assert.deepEqual(seen, kpKeys)
            }
            finally {
                c.stop()
                await srv.stop()
            }
        })

    })

    describe('經getInstWConverServer所得實體之addTables', function() {

        it('執行中加入資料表: 前端於同一物件得到新表之函數並收到其資料, getServerMethods恰呼叫一次', async function() {
            let srv = await startServer({ name: 'forward-add-tables', port })
            let c = null
            let fapis = []
            let added = []
            try {
                c = startClient({ port, optClient: { retryMain: 0, getServerMethods: (r) => fapis.push(r) } })
                c.cli.on('addServerMethods', ({ names }) => added.push(names))
                await waitFor(() => fapis.length > 0, { interval: 20, msg: '未取得函數清單' })
                assert.equal(fapis[0].tabC, undefined)

                //先放入同一kpOrm再呼叫
                srv.kpOrm.tabC = new WOrm({ url: `${srv.fd}/db.json`, db: 'servhapi', cl: 'tabC' })
                let inst = await srv.wsrv.getInstWConverServer()
                inst.addTables({ tableNamesExec: ['tabC'], tableNamesSync: ['tabC'] })
                await waitFor(() => added.length > 0, { interval: 20, msg: '未收到addServerMethods' })
                await srv.kpOrm.tabC.save({ id: 'id-tabC-1', name: 'n1' })
                await waitFor(() => c.recvs.some((r) => r.tableName === 'tabC' && r.data.some((v) => v.id === 'id-tabC-1')), { interval: 20, msg: '未收到新表之資料' })
                let rs = await fapis[0].tabC.select()
                assert.deepEqual([fapis.length, added, rs.map((v) => v.id), c.errors, srv.errors], [1, [['tabC.select', 'tabC.insert', 'tabC.save', 'tabC.del']], ['id-tabC-1'], [], []])
            }
            finally {
                if (c) {
                    c.stop()
                }
                await srv.stop()
            }
        })

    })

    describe('maxClients到達w-serv-broadcast', function() {

        it('maxClients為1時第2個前端之輪詢被拒絕, 前端error事件之文字原樣; 第1個前端不受影響', async function() {
            let srv = await startServer({ name: 'forward-clients', port, optServer: { maxClients: 1 } })
            let cs = []
            try {
                cs.push(startClient({ port, optClient: { retryMain: 0 } }))
                await cs[0].methods
                cs.push(startClient({ port, optClient: { retryMain: 0 } }))
                await waitFor(() => cs[1].errors.length > 0, { msg: '第2個前端未收到error', interval: 20 })
                assert.deepEqual([cs[1].errors[0], cs[0].errors], ['[sys:polling] too many clients', []])
            }
            finally {
                cs.forEach((c) => c.stop())
                await srv.stop()
            }
        })

    })

})
