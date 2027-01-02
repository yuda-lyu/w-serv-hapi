import assert from 'node:assert/strict'
import fs from 'fs'
import { Readable } from 'stream'
import { inspect } from 'util'
import Inert from '@hapi/inert'
import { captureUnhandled, runServ, isListening, httpReq, rawReq } from './tools/api-serv.mjs'
import { useTempFolder, removeTempFolder, deferred } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證opt.apis之路由以gate宣告由誰驗證, 其檢查、時限與失敗回覆由w-serv-gate供給
 *
 * 規格來源: WServHapiServer之JSDoc與規則帳本R18(apis由w-serv-gate供給)、R22(權限表)
 * - opt.apis「gate為必填：'public'代表本套件不驗證…'login'代表須先通過opt.verifyConn(…未給verifyConn者放行)，不通過者於讀取本體之前即回覆401…
 *   時建構即同步拋錯且不留資源，訊息之defs[<i>]即opt.apis[<i>]…失敗回覆為固定之JSON本文{ err, code }，不含例外文字…
 *   屬伺服器端之問題(5xx、verifyConn拋錯或逾時)另發一則error事件…以h.response(…).code(n)回覆，原樣送出而不發事件…使用端經getServer自行加掛之路由不經上述檢查與驗證，其行為同hapi」
 * - opt.verifyConn「兩者之鍵與內容相同，apiType…於apis固定為'apis'。每次呼叫限時opt.checkTimeoutMs，拋錯、reject或逾時者視為不通過並發出一則error事件」
 *
 * w-serv-gate自身之行為由其測試守住, 本檔只驗接線: 各關卡確實接上、輸入與通訊路由一致、錯誤匯入同一個error事件、不影響非apis之路由
 */
describe('api-gate', function() {

    //各案依序共用(每案結束即停); 以原始連線觀察者亦同
    let port = portOf('api-gate')

    let H_OK = { authorization: 'Bearer ok' }
    let H_JSON = { 'content-type': 'application/json' }
    let verifyOk = ({ authorization }) => {
        return authorization === 'Bearer ok'
    }

    //R, 各失敗回覆之固定本文
    let R = {
        unauthorized: '{"err":"unauthorized","code":"unauthorized"}',
        handlerError: '{"err":"internal server error","code":"handlerError"}',
        badResponse: '{"err":"internal server error","code":"badResponse"}',
        unavailable: '{"err":"service unavailable","code":"unavailable"}',
        notFound: '{"err":"not found","code":"notFound"}',
        badHost: '{"err":"forbidden host","code":"badHost"}',
        badRequest: '{"err":"bad request","code":"badRequest"}',
        badMediaType: '{"err":"unsupported media type","code":"badMediaType"}',
        bodyTooLarge: '{"err":"payload too large","code":"bodyTooLarge"}',
        lengthRequired: '{"err":"content-length is required","code":"lengthRequired"}',
    }

    //text, 錯誤事件之文字(Error取message)
    let text = (err) => {
        return err instanceof Error ? err.message : err
    }

    //mkBoom, 具Boom形狀之錯誤(@hapi/boom非本套件之直接相依, 故自建; hapi以isBoom判定)
    let mkBoom = (code, message, headers = {}) => {
        return Object.assign(new Error(message), {
            isBoom: true,
            isServer: code >= 500,
            data: null,
            output: { statusCode: code, payload: { statusCode: code, error: 'x', message }, headers },
            reformat: () => {},
        })
    }

    describe('路由定義之檢查', function() {

        let a = { method: 'GET', path: '/a', handler: () => 'x' }
        let mustGate = 'must be \'public\', \'login\', { can: a non-empty string } or { check: a function }'
        let msgGate = `route: invalid defs[0].gate: ${mustGate} (GET /a)`
        let cases = [
            ['缺gate', [a], msgGate],
            ['gate為空字串', [{ ...a, gate: '' }], msgGate],
            ['gate大小寫不符', [{ ...a, gate: 'Login' }], msgGate],
            ['gate為true', [{ ...a, gate: true }], msgGate],
            ['gate為null', [{ ...a, gate: null }], msgGate],
            ['gate之check不是函數', [{ ...a, gate: { check: 'x' } }], msgGate],
            ['gate之check有多餘之鍵', [{ ...a, gate: { check: () => true, can: 'x' } }], msgGate],
            ['gate為{ can }(本套件不提供opt.can)', [{ ...a, gate: { can: 'x' } }], 'route: invalid opt.can: must be a function when a route declares { can } (GET /a)'],
            ['元素為空物件', [{}], 'route: invalid defs[0]: must have method and path'],
            ['元素為null', [null], 'route: invalid defs[0]: must be a plain object'],
            ['陣列有空位', Object.assign([], { 0: { ...a, gate: 'public' }, 2: { ...a, gate: 'public', path: '/c' } }), 'route: invalid defs[1]: must be a plain object'],
            ['陣列只有空位', new Array(2), 'route: invalid defs[0]: must be a plain object'],
            ['多條皆缺gate, 方法為陣列: 一次列出全部', [a, { ...a, method: ['GET', 'POST'], path: '/b' }], `route: invalid defs[0].gate, defs[1].gate: ${mustGate} (GET /a, GET,POST /b)`],
            ['options為函數', [{ ...a, gate: 'login', options: () => ({}) }], 'route: invalid defs[0].options: must be a plain object (GET /a)'],
            ['options.ext.onPreAuth', [{ ...a, gate: 'login', options: { ext: { onPreAuth: { method: () => 'x' } } } }], 'route: invalid defs[0].options.ext.onPreAuth: must not be given (GET /a)'],
            ['options.cors.origin', [{ ...a, gate: 'login', options: { cors: { origin: ['http://a.example'] } } }], 'route: invalid defs[0].options.cors: must be an object without origin, use opt.allowedOrigins (GET /a)'],
            ['以config代替options', [{ ...a, gate: 'login', config: {} }], 'route: invalid defs[0].config: must not be given (GET /a)'],
        ]
        for (let [i, [title, apis, msg]] of cases.entries()) {
            it(`${title}: 建構即同步拋錯而指名路由, 不建立任何檔案、不綁定port、無輸出`, async function() {
                let r = await runServ(`gate-def-${i}`, port, { apis })
                assert.deepEqual([r.err && r.err.message, r.files, r.lines, await isListening(port)], [msg, [], [], false])
            })
        }

        it('使用端之路由物件與陣列不被改動, 凍結者亦可用; login路由之payload.maxBytes、ext.onPreHandler、app仍生效', async function() {
            let deepFreeze = (v) => {
                if (v !== null && typeof v === 'object') {
                    Object.values(v).forEach(deepFreeze)
                    Object.freeze(v)
                }
                return v
            }
            let hits = []
            let onPreHandler = (req, h) => {
                hits.push(req.route.settings.app.k)
                return h.continue
            }
            let def = {
                method: 'POST',
                path: '/p',
                gate: 'login',
                options: { payload: { maxBytes: 20 }, ext: { onPreHandler: { method: onPreHandler } }, app: { k: 'k1' } },
                handler: (req) => req.payload,
            }
            let apis = [def, { method: 'GET', path: '/f', gate: 'public', handler: () => 'f' }]
            let snap = inspect(apis, { depth: 10 })
            let r1 = await runServ('gate-def-plain', port, { apis, verifyConn: verifyOk }, () => {
                return httpReq(port, { path: '/f' })
            })
            assert.deepEqual([r1.out.status, inspect(apis, { depth: 10 })], [200, snap])
            deepFreeze(apis)
            let r2 = await runServ('gate-def-frozen', port, { apis, verifyConn: verifyOk }, async () => {
                let ok = await httpReq(port, { method: 'POST', path: '/p', headers: { ...H_OK, ...H_JSON }, body: '{"a":1}' })
                let over = await httpReq(port, { method: 'POST', path: '/p', headers: { ...H_OK, ...H_JSON }, body: JSON.stringify({ a: 'x'.repeat(30) }) })
                return [ok.status, ok.body, over.status, over.body]
            })
            assert.deepEqual([r2.out, hits, inspect(apis, { depth: 10 })], [[200, '{"a":1}', 413, R.bodyTooLarge], ['k1'], snap])
        })

        it('useInert=true時路由可用inert之handler: { directory }', async function() {
            let fd = useTempFolder('gate-directory')
            try {
                fs.writeFileSync(`${fd}/a.txt`, 'file-a')
                let apis = [{ method: 'GET', path: '/dir/{file*}', gate: 'login', handler: { directory: { path: fd } } }]
                let r = await runServ('gate-def-inert', port, { useInert: true, pathStaticFiles: fd, apis, verifyConn: verifyOk }, async () => {
                    let a = await httpReq(port, { path: '/dir/a.txt', headers: H_OK })
                    let b = await httpReq(port, { path: '/dir/a.txt' })
                    return [a.status, a.body, b.status, b.body]
                })
                assert.deepEqual(r.out, [200, 'file-a', 401, R.unauthorized])
            }
            finally {
                removeTempFolder(fd)
            }
        })

        //規格: opt.useInert「只決定是否提供pathStaticFiles之靜態路由；apis內以directory或file為處理函數之路由不論本值皆可用」
        it('useInert=false時路由仍可用inert之handler(directory、file): 未登入取不到而登入取得到, 且不提供靜態檔', async function() {
            let fd = useTempFolder('gate-directory')
            try {
                fs.writeFileSync(`${fd}/a.txt`, 'file-a')
                fs.writeFileSync(`${fd}/index.html`, 'file-index')
                let kinds = {
                    directory: { method: 'GET', path: '/dir/{file*}', gate: 'login', handler: { directory: { path: fd } } },
                    file: { method: 'GET', path: '/one', gate: 'login', handler: { file: `${fd}/a.txt` } },
                }
                for (let [kind, p] of [['directory', '/dir/a.txt'], ['file', '/one']]) {
                    let r = await runServ('gate-def-no-inert', port, { useInert: false, pathStaticFiles: fd, apis: [kinds[kind]], verifyConn: verifyOk }, async () => {
                        let rs = []
                        for (let [path, headers] of [[p, H_OK], [p, {}], ['/', H_OK], ['/a.txt', H_OK]]) {
                            let v = await httpReq(port, { path, headers })
                            rs.push(v.status === 200 ? v.body : v.status)
                        }
                        return rs
                    })
                    assert.deepEqual([kind, r.out, r.events], [kind, ['file-a', 401, 404, 404], []])
                }
            }
            finally {
                removeTempFolder(fd)
            }
        })

        it('使用端於建構後立即自行載入inert者不重複載入, 照常啟動; useInert=false而沒有路由需要者不載入', async function() {
            let fd = useTempFolder('gate-directory')
            try {
                fs.writeFileSync(`${fd}/a.txt`, 'file-a')
                let apis = [{ method: 'GET', path: '/dir/{file*}', gate: 'public', handler: { directory: { path: fd } } }]
                let early = async ({ wsrv }) => {
                    let server = await wsrv.getServer()
                    await server.register(Inert)
                }
                for (let useInert of [true, false]) {
                    let r = await runServ('gate-def-own-inert', port, { useInert, pathStaticFiles: fd, apis }, async () => {
                        return [(await httpReq(port, { path: '/dir/a.txt' })).body, (await httpReq(port, { path: '/a.txt' })).status]
                    }, { early })
                    assert.deepEqual([useInert, r.out, r.events], [useInert, ['file-a', useInert ? 200 : 404], []])
                }
                //使用端自訂之處理函數種類(server.decorate)亦為物件, 不屬inert
                let r = await runServ('gate-def-none-inert', port, { useInert: false, apis: [{ method: 'GET', path: '/x', gate: 'public', handler: () => 'x' }, { method: 'GET', path: '/own', gate: 'public', handler: { own: { v: 'own' } } }] }, async ({ server }) => {
                    return [Object.keys(server.registrations), (await httpReq(port, { path: '/own' })).body]
                }, {
                    early: async ({ wsrv }) => {
                        let server = await wsrv.getServer()
                        server.decorate('handler', 'own', (route, { v }) => () => v)
                    },
                })
                assert.deepEqual([r.out, r.events], [[[], 'own'], []])
            }
            finally {
                removeTempFolder(fd)
            }
        })

    })

    describe('login: 以opt.verifyConn驗證', function() {

        it('verifyConn之各種結果: 只有true放行; 其餘回401而不執行處理函數, error事件與同一函數於通訊路由者相同', async function() {
            let e = new Error('verify boom')
            let timers = []
            let slow = (ms, fun) => {
                return new Promise((resolve, reject) => {
                    timers.push(setTimeout(() => {
                        fun(resolve, reject)
                    }, ms))
                })
            }
            //各項為[名稱, 函數, 是否放行, 事件文字(null為0則)]
            let modes = [
                ['true', () => true, true, null],
                ['resolve true', async () => true, true, null],
                ['false', () => false, false, null],
                ['1', () => 1, false, null],
                ['{ err }', () => ({ err: 'x' }), false, null],
                ['undefined', () => undefined, false, null],
                ['拋錯', () => {
                    throw e
                }, false, 'verify boom'],
                ['reject', async () => {
                    throw e
                }, false, 'verify boom'],
                ['reject字串', () => Promise.reject('str rejected'), false, 'str rejected'],
                ['reject undefined', () => Promise.reject(), false, ''],
                ['永不完成', () => new Promise(() => {}), false, 'timeout[150ms]'],
                ['逾時後才true', () => slow(250, (resolve) => resolve(true)), false, 'timeout[150ms]'],
                ['逾時後才reject', () => slow(250, (resolve, reject) => reject(new Error('late'))), false, 'timeout[150ms]'],
            ]
            let cur = null
            let nHandler = 0
            let un = captureUnhandled()
            let rs = []
            let expected = []
            try {
                let apis = [{
                    method: 'GET',
                    path: '/a',
                    gate: 'login',
                    handler: () => {
                        nHandler += 1
                        return 'done'
                    }
                }]
                await runServ('gate-login-modes', port, { apis, checkTimeoutMs: 150, verifyConn: () => cur() }, async ({ events }) => {
                    for (let [name, fun, pass, msg] of modes) {
                        cur = fun
                        nHandler = 0
                        events.length = 0
                        let r = await httpReq(port, { path: '/a' })
                        let evApis = [...events]
                        events.length = 0
                        let m = await httpReq(port, { method: 'POST', path: '/api/main', body: 'x' })
                        let evMain = events.filter((v) => String(v).startsWith('verifyConn error'))
                        rs.push([name, r.status, r.body, r.headers['www-authenticate'], nHandler, evApis, m.headers['return-msg'] !== 'permission denied', evMain])
                        expected.push([
                            name,
                            pass ? 200 : 401,
                            pass ? 'done' : R.unauthorized,
                            pass ? undefined : 'Bearer',
                            pass ? 1 : 0,
                            msg === null ? [] : [`verifyConn error for apiType[apis]: ${msg}`],
                            pass,
                            msg === null ? [] : [`verifyConn error for apiType[main]: ${msg}`],
                        ])
                    }
                    await new Promise((resolve) => {
                        setTimeout(resolve, 300) //使逾時後才有結果者皆已落定
                    })
                    rs.push(['其後處理函數未執行', nHandler])
                    expected.push(['其後處理函數未執行', 0])
                })
            }
            finally {
                un.stop()
                timers.forEach(clearTimeout)
            }
            assert.deepEqual(rs, expected)
            assert.deepEqual(un.list, [])
        })

        it('verifyConn於通訊路由與login收到相同之鍵、次序與值(apiType與req除外); 有無查詢字串、有無authorization四種組合', async function() {
            let calls = []
            let verifyConn = (v) => {
                calls.push(v)
                return true
            }
            let apis = [{ method: 'POST', path: '/a', gate: 'login', handler: () => 'x' }]
            let rs = []
            await runServ('gate-login-input', port, { apis, verifyConn }, async () => {
                for (let q of ['', '?z=1&y=b']) {
                    for (let h of [{}, { authorization: 'Bearer t1' }]) {
                        calls.length = 0
                        for (let p of ['/api/main', '/a']) {
                            await httpReq(port, { method: 'POST', path: `${p}${q}`, headers: { ...h, 'x-a': '1' }, body: 'x' })
                        }
                        let [m, a] = calls
                        let pick = (v) => {
                            return [Object.keys(v), v.authorization, v.query, v.headers]
                        }
                        rs.push([q, calls.length, m.apiType, a.apiType, a.authorization, a.query === '' ? '' : { ...a.query }, a.headers === a.req.headers, a.req.path])
                        assert.deepEqual(pick(a), pick(m))
                    }
                }
            })
            assert.deepEqual(Object.keys(calls[1]), ['apiType', 'authorization', 'query', 'headers', 'req'])
            assert.deepEqual(rs, [
                ['', 2, 'main', 'apis', '', '', true, '/a'],
                ['', 2, 'main', 'apis', 'Bearer t1', '', true, '/a'],
                ['?z=1&y=b', 2, 'main', 'apis', '', { z: '1', y: 'b' }, true, '/a'],
                ['?z=1&y=b', 2, 'main', 'apis', 'Bearer t1', { z: '1', y: 'b' }, true, '/a'],
            ])
        })

        it('未給verifyConn時login放行', async function() {
            let apis = [{ method: 'GET', path: '/a', gate: 'login', handler: () => 'x' }]
            let r = await runServ('gate-login-none', port, { apis, verifyConn: undefined }, () => httpReq(port, { path: '/a' }))
            assert.deepEqual([r.out.status, r.out.body, r.events], [200, 'x', []])
        })

        it('驗證先於讀取本體: 宣告本體而未送出者立即得401; HEAD亦401; 跨來源之401帶CORS標頭; Cookie格式不合者先於驗證得400', async function() {
            let n = 0
            let verifyConn = (v) => {
                n += 1
                return verifyOk(v)
            }
            let apis = [{ method: 'GET', path: '/a', gate: 'login', handler: () => 'x' }, { method: 'POST', path: '/p', gate: 'login', handler: () => 'x' }]
            await runServ('gate-login-early', port, { apis, verifyConn }, async () => {
                let a = await rawReq(port, 'POST /p HTTP/1.1\r\nHost: a\r\nContent-Length: 5000000\r\n\r\n', { timeout: 5000 })
                assert.deepEqual([a.why, a.status, a.body, a.headers['www-authenticate'], a.ms < 1000], ['reply', 401, R.unauthorized, 'Bearer', true])
                let b = await httpReq(port, { method: 'HEAD', path: '/a' })
                assert.deepEqual([b.status, b.body, b.headers['www-authenticate']], [401, '', 'Bearer'])
                let c = await httpReq(port, { path: '/a', headers: { origin: 'http://localhost' } })
                assert.deepEqual([c.status, c.headers['access-control-allow-origin'], c.headers['content-type']], [401, 'http://localhost', 'application/json; charset=utf-8'])
                assert.equal(n, 3)
                let d = await httpReq(port, { path: '/a', headers: { cookie: 'a' } })
                assert.deepEqual([d.status, d.body, n], [400, R.badRequest, 3])
            })
        })

    })

    describe('{ check }: 以路由自己之函數驗證', function() {

        //規格: opt.apis「{ check: 函數 }代表該路由以此函數取代verifyConn，函數收物件{ token, method, path, req }…回傳嚴格等於true才放行，回傳{ reply: { status, body, headers } }者於讀取本體之前以其內容回覆(status為200或400至599，預設401)，其餘回傳值、拋錯、reject與逾時皆回覆401」;
        //「屬伺服器端之問題(5xx、verifyConn或gate之check函數拋錯或逾時)另發一則error事件」
        it('各種結果: 皆於讀取本體之前即回覆; 只有true執行處理函數; 只有拋錯、reject、逾時各發一則為Error之error事件; verifyConn不被呼叫', async function() {
            let e = new Error('check boom')
            let body = '{"state":"error","msg":"no permission"}'
            //各項為[名稱, 函數, 狀態碼, 本文, 事件文字(null為0則)]
            let modes = [
                ['false', () => false, 401, R.unauthorized, null],
                ['undefined', () => undefined, 401, R.unauthorized, null],
                ['1', () => 1, 401, R.unauthorized, null],
                ['字串true', () => 'true', 401, R.unauthorized, null],
                ['async function*', async function*() {
                    yield true
                }, 401, R.unauthorized, null],
                ['reply', () => ({ reply: { status: 200, body: { state: 'error', msg: 'no permission' } } }), 200, body, null],
                ['resolve reply', async () => ({ reply: { status: 403, body: { state: 'error', msg: 'no permission' } } }), 403, body, null],
                ['reply之狀態碼不合', () => ({ reply: { status: 302, body: {} } }), 401, R.unauthorized, null],
                ['拋錯', () => {
                    throw e
                }, 401, R.unauthorized, 'check boom'],
                ['reject', async () => {
                    throw e
                }, 401, R.unauthorized, 'check boom'],
                ['永不完成', () => new Promise(() => {}), 401, R.unauthorized, 'timeout[150ms]'],
            ]
            let cur = null
            let nHandler = 0
            let nVerify = 0
            let un = captureUnhandled()
            let rs = []
            try {
                let apis = [{
                    method: 'POST',
                    path: '/a',
                    gate: { check: () => cur() },
                    handler: (req) => {
                        nHandler += 1
                        return `done:${req.payload}`
                    }
                }]
                let verifyConn = () => {
                    nVerify += 1
                    return true
                }
                await runServ('gate-check-modes', port, { apis, checkTimeoutMs: 150, verifyConn }, async ({ events }) => {
                    for (let [name, fun] of modes) {
                        cur = fun
                        events.length = 0
                        let one = []
                        for (let decl of ['Content-Length: 50000000', 'Transfer-Encoding: chunked']) { //宣告本體而未送出
                            let r = await rawReq(port, `POST /a HTTP/1.1\r\nHost: a\r\nContent-Type: text/plain\r\n${decl}\r\n\r\n`, { timeout: 5000, waitClose: true })
                            one.push([r.why, r.status, r.body, r.ms < 2000])
                        }
                        rs.push([name, one, events.map((err) => [err instanceof Error, text(err)])])
                    }
                    cur = () => true
                    events.length = 0
                    let r = await httpReq(port, { method: 'POST', path: '/a', headers: { 'content-type': 'text/plain' }, body: 'x' })
                    rs.push(['true', r.status, r.body, nHandler, nVerify, events.length])
                })
            }
            finally {
                un.stop()
            }
            assert.deepEqual(rs, [
                ...modes.map(([name, , status, text, msg]) => {
                    let one = ['closed', status, text, true]
                    return [name, [one, one], msg === null ? [] : [[true, msg], [true, msg]]]
                }),
                ['true', 200, 'done:x', 1, 0, 0],
            ])
            assert.deepEqual(un.list, [])
        })

        it('函數收到token、method、path與req; 未給verifyConn或其恆拒時結果皆只由check決定; 其他路由之宣告不受影響', async function() {
            let got = []
            let check = (v) => {
                got.push([Object.keys(v).sort(), v.token, v.method, v.path, v.req.query.k])
                return v.token === 't1'
            }
            let apis = [
                { method: 'GET', path: '/c/{id}', gate: { check }, handler: () => 'c' },
                { method: 'GET', path: '/l', gate: 'login', handler: () => 'l' },
                { method: 'GET', path: '/p', gate: 'public', handler: () => 'p' },
            ]
            let rs = []
            for (let verifyConn of [undefined, () => false]) {
                let r = await runServ('gate-check-args', port, { apis, verifyConn }, async () => {
                    let vs = []
                    for (let [path, headers] of [['/c/1?k=a', { authorization: 'Bearer t1' }], ['/c/1?k=b', {}], ['/l', {}], ['/p', {}]]) {
                        let v = await httpReq(port, { path, headers })
                        vs.push(v.status)
                    }
                    return vs
                })
                rs.push(r.out)
            }
            assert.deepEqual(rs, [[200, 401, 200, 200], [200, 401, 401, 200]])
            let one = [
                [['method', 'path', 'req', 'token'], 't1', 'GET', '/c/{id}', 'a'], //path為路由所宣告者, 實際之路徑由req.path取得
                [['method', 'path', 'req', 'token'], '', 'GET', '/c/{id}', 'b'],
            ]
            assert.deepEqual(got, [...one, ...one])
        })

    })

    describe('處理函數之失敗', function() {

        let circ = {}
        circ.self = circ
        let mk = (gate, path, handler) => {
            return { method: 'GET', path, gate, handler }
        }

        //fails, 各項為[路徑, 處理函數, 固定本文, 事件文字]
        let fails = [
            ['/throw', () => {
                throw new Error('secret-detail-1')
            }, R.handlerError, 'secret-detail-1'],
            ['/reject', async () => {
                throw new Error('secret-detail-2')
            }, R.handlerError, 'secret-detail-2'],
            ['/circ', () => circ, R.badResponse, 'Converting circular structure to JSON'],
            ['/undef', () => undefined, R.handlerError, 'method did not return a value, a promise, or throw an error'],
            ['/return', () => new Error('secret-detail-3'), R.handlerError, 'secret-detail-3'],
        ]

        for (let gate of ['public', 'login']) {
            it(`${gate}: 拋錯、reject、無法序列化、回傳undefined或Error皆回固定之500而不含原文, 各發一則error事件`, async function() {
                let apis = fails.map(([path, handler]) => mk(gate, path, handler))
                await runServ(`gate-fail-${gate}`, port, { apis, verifyConn: verifyOk }, async ({ events, lines }) => {
                    for (let [path, , body, msg] of fails) {
                        events.length = 0
                        let r = await httpReq(port, { path, headers: H_OK })
                        assert.deepEqual([path, r.status, r.headers['content-type'], r.body], [path, 500, 'application/json; charset=utf-8', body])
                        assert.deepEqual([path, events.length, events[0] instanceof Error, text(events[0]).includes(msg)], [path, 1, true, true])
                    }
                    assert.deepEqual(lines, [])
                })
            })
        }

        it('無error監聽者時console恰一行摘要(from為route), 不含原文與堆疊; 有funLog者只交給它', async function() {
            let apis = [mk('public', '/throw', fails[0][1]), mk('login', '/login', () => 'x')]
            let verifyConn = () => {
                throw new TypeError('secret-verify')
            }
            let calls = []
            let run = (opt) => {
                return runServ('gate-fail-console', port, { apis, verifyConn, ...opt }, async ({ lines }) => {
                    await httpReq(port, { path: '/throw' })
                    await httpReq(port, { path: '/login' })
                    return [...lines]
                }, { listener: false })
            }
            let a = await run({})
            assert.deepEqual(a.out, [
                ['error', '[w-serv-hapi] error', { from: 'route', errType: 'Error' }],
                ['error', '[w-serv-hapi] error', { from: 'verifyConn', errType: 'string' }],
            ])
            let b = await run({
                funLog: (...args) => {
                    calls.push(args)
                }
            })
            assert.deepEqual([b.out, calls.map((v) => v.slice(0, 2)), calls.map((v) => text(v[2]))], [
                [],
                [['[w-serv-hapi] error', { from: 'route', errType: 'Error' }], ['[w-serv-hapi] error', { from: 'verifyConn', errType: 'string' }]],
                ['secret-detail-1', 'verifyConn error for apiType[apis]: secret-verify'],
            ])
        })

        it('自行以h.response回覆4xx、5xx者原樣送出而不發事件', async function() {
            let apis = [
                mk('public', '/own404', (req, h) => h.response({ my: 1 }).code(404)),
                mk('public', '/own502', (req, h) => h.response('mine').code(502)),
            ]
            let r = await runServ('gate-own-code', port, { apis }, async () => {
                let a = await httpReq(port, { path: '/own404' })
                let b = await httpReq(port, { path: '/own502' })
                return [a.status, a.body, b.status, b.body]
            })
            assert.deepEqual([r.out, r.events], [[404, '{"my":1}', 502, 'mine'], []])
        })

        it('拋出Boom: 4xx維持狀態碼而本文固定、不發事件; 5xx除503外為500, 各發一則; 503保留retry-after', async function() {
            let boom = (code, headers) => {
                return () => {
                    throw mkBoom(code, `boom-text-${code}`, headers)
                }
            }
            let apis = [
                mk('public', '/b404', boom(404, { 'x-a': '1' })),
                mk('public', '/b401', boom(401, { 'www-authenticate': 'Basic realm="a"' })),
                mk('login', '/b401login', boom(401, { 'www-authenticate': 'Basic realm="a"' })),
                mk('public', '/b502', boom(502)),
                mk('public', '/b503', boom(503, { 'retry-after': '7' })),
            ]
            await runServ('gate-boom', port, { apis, verifyConn: verifyOk }, async ({ events }) => {
                let get = async (path) => {
                    events.length = 0
                    let r = await httpReq(port, { path, headers: H_OK })
                    return [r.status, r.body, r.headers['x-a'], r.headers['www-authenticate'], r.headers['retry-after'], events.map(text)]
                }
                assert.deepEqual(await get('/b404'), [404, R.notFound, undefined, undefined, undefined, []])
                assert.deepEqual(await get('/b401'), [401, R.unauthorized, undefined, 'Bearer', undefined, []])
                assert.deepEqual(await get('/b401login'), [401, R.unauthorized, undefined, 'Bearer', undefined, []])
                assert.deepEqual(await get('/b502'), [500, R.handlerError, undefined, undefined, undefined, ['boom-text-502']])
                assert.deepEqual(await get('/b503'), [503, R.unavailable, undefined, undefined, '7', ['boom-text-503']])
            })
        })

        it('以拋出、reject、回傳三種方式給凍結之Error: 皆得固定之500與一則error事件, 無未處理之rejection', async function() {
            let fz = (msg) => {
                return Object.freeze(new Error(msg))
            }
            let apis = [
                mk('public', '/fz1', () => {
                    throw fz('frozen-1')
                }),
                mk('public', '/fz2', async () => {
                    throw fz('frozen-2')
                }),
                mk('public', '/fz3', () => fz('frozen-3')),
            ]
            let un = captureUnhandled()
            let rs = []
            try {
                await runServ('gate-frozen', port, { apis }, async ({ events }) => {
                    for (let i of [1, 2, 3]) {
                        events.length = 0
                        let r = await rawReq(port, `GET /fz${i} HTTP/1.1\r\nHost: a\r\n\r\n`, { timeout: 1000 })
                        rs.push([r.why, r.status, r.body, events.map(text)])
                    }
                })
            }
            finally {
                un.stop()
            }
            assert.deepEqual([rs, un.list], [[1, 2, 3].map((i) => ['reply', 500, R.handlerError, [`frozen-${i}`]]), []])
        })

        it('回傳之串流未送完即關閉或出錯: 請求端得知未完成, 各發一則為Error之error事件; 沒有例外者之文字說明原因', async function() {
            //cut, 第一次讀取給內容, 第二次讀取即結束(err未給者為沒有例外之關閉)
            let cut = (err) => {
                return () => {
                    let n = 0
                    return new Readable({
                        read() {
                            n += 1
                            if (n === 1) {
                                this.push('part')
                            }
                            else {
                                this.destroy(err)
                            }
                        },
                    })
                }
            }
            let apis = [
                mk('public', '/cut', cut()),
                mk('public', '/cutErr', cut(new Error('stream-error'))),
            ]
            await runServ('gate-stream-cut', port, { apis }, async ({ events, wsrv }) => {
                for (let [path, msg] of [['/cut', 'the stream is closed before its end'], ['/cutErr', 'stream-error']]) {
                    events.length = 0
                    let pm = deferred()
                    wsrv.once('error', pm.resolve)
                    let r = await httpReq(port, { path })
                    await pm.promise
                    assert.deepEqual([path, r, events.length, events[0] instanceof Error, text(events[0])], [path, { err: 'ECONNRESET' }, 1, true, msg])
                }
            })
        })

    })

    describe('其餘固定回覆', function() {

        let circBody = JSON.stringify('x'.repeat(200))
        let apis = [
            { method: 'GET', path: '/a', gate: 'login', handler: () => 'x' },
            { method: 'POST', path: '/echo', gate: 'login', handler: () => 'x' },
            {
                method: 'GET',
                path: '/valid',
                gate: 'login',
                options: {
                    validate: {
                        query: () => {
                            throw new Error('secret-validate')
                        }
                    }
                },
                handler: () => 'x'
            },
            { method: 'POST', path: '/small', gate: 'login', options: { payload: { maxBytes: 100 } }, handler: () => 'x' },
            { method: 'POST', path: '/pubsmall', gate: 'public', options: { payload: { maxBytes: 100 } }, handler: () => 'x' },
            {
                method: 'POST',
                path: '/stream',
                gate: 'login',
                options: { payload: { output: 'stream' } },
                handler: async (req) => {
                    let n = 0
                    for await (let d of req.payload) {
                        n += d.length
                    }
                    return `n=${n}`
                }
            },
            {
                method: 'POST',
                path: '/raw',
                gate: 'login',
                options: { payload: { output: 'stream', parse: false } },
                handler: async (req) => {
                    let s = ''
                    for await (let d of req.payload) {
                        s += d.toString('latin1')
                    }
                    return `${req.headers['content-encoding']}:${s}`
                }
            },
        ]
        let A = 'Authorization: Bearer ok\r\n'
        let J = 'Content-Type: application/json\r\n'

        //各項為[名稱, 請求文字, 狀態碼, 本文]; 狀態碼為null者為連線中斷而沒有回覆
        let cases = [
            ['Host標頭重複', `GET /a HTTP/1.1\r\nHost: a\r\nHost: b\r\n${A}\r\n`, 403, R.badHost],
            ['完整網址之主機與Host不同', `GET http://b/a HTTP/1.1\r\nHost: a\r\n${A}\r\n`, 403, R.badHost],
            ['完整網址之主機與Host相同(對照)', `GET http://a/a HTTP/1.1\r\nHost: a\r\n${A}\r\n`, 200, 'x'],
            ['Host格式不合(維持hapi之形狀)', `GET /a HTTP/1.1\r\nHost: a b\r\n${A}\r\n`, 400, '{"statusCode":400,"error":"Bad Request","message":"Invalid host header"}'],
            ['Cookie格式不合', `GET /a HTTP/1.1\r\nHost: a\r\n${A}Cookie: a\r\n\r\n`, 400, R.badRequest],
            ['JSON格式不合', `POST /echo HTTP/1.1\r\nHost: a\r\n${A}${J}Content-Length: 1\r\n\r\n{`, 400, R.badRequest],
            ['壓縮本體損壞', `POST /echo HTTP/1.1\r\nHost: a\r\n${A}${J}Content-Encoding: gzip\r\nContent-Length: 6\r\n\r\nnogzip`, 400, R.badRequest],
            ['validate不通過', `GET /valid?a=1 HTTP/1.1\r\nHost: a\r\n${A}\r\n`, 400, R.badRequest],
            ['Content-Type不收', `POST /echo HTTP/1.1\r\nHost: a\r\n${A}Content-Type: a/b\r\nContent-Length: 1\r\n\r\nx`, 415, R.badMediaType],
            ['本體超限(login)', `POST /small HTTP/1.1\r\nHost: a\r\n${A}${J}Content-Length: ${circBody.length}\r\n\r\n${circBody}`, 413, R.bodyTooLarge],
            ['本體超限(public)', `POST /pubsmall HTTP/1.1\r\nHost: a\r\n${J}Content-Length: ${circBody.length}\r\n\r\n${circBody}`, 413, R.bodyTooLarge],
            ['本體超限而以chunked傳送(對照: 連線中斷)', `POST /small HTTP/1.1\r\nHost: a\r\n${A}${J}Transfer-Encoding: chunked\r\n\r\nc8\r\n${'x'.repeat(200)}\r\n0\r\n\r\n`, null, ''],
            ['以串流收本體而沒有content-length', `POST /stream HTTP/1.1\r\nHost: a\r\n${A}Transfer-Encoding: chunked\r\n\r\n1\r\nx\r\n0\r\n\r\n`, 411, R.lengthRequired],
            ['以串流收本體而本體有壓縮', `POST /stream HTTP/1.1\r\nHost: a\r\n${A}Content-Encoding: gzip\r\nContent-Length: 6\r\n\r\nnogzip`, 415, R.badMediaType],
            ['以串流收本體而帶content-length且未壓縮(對照)', `POST /stream HTTP/1.1\r\nHost: a\r\n${A}Content-Length: 3\r\n\r\nabc`, 200, 'n=3'],
            ['以串流收本體且parse為false而本體有壓縮: 不檢查壓縮, 本體原樣交給處理函數', `POST /raw HTTP/1.1\r\nHost: a\r\n${A}Content-Encoding: gzip\r\nContent-Length: 6\r\n\r\nnogzip`, 200, 'gzip:nogzip'],
            ['以串流收本體且parse為false而沒有content-length', `POST /raw HTTP/1.1\r\nHost: a\r\n${A}Transfer-Encoding: chunked\r\n\r\n1\r\nx\r\n0\r\n\r\n`, 411, R.lengthRequired],
        ]
        it('各情形之狀態碼與本文; 皆不發error事件', async function() {
            let rs = []
            let r = await runServ('gate-replies', port, { apis, verifyConn: verifyOk }, async () => {
                for (let [name, req] of cases) {
                    let v = await rawReq(port, req, { timeout: 3000 })
                    rs.push([name, v.why === 'timeout' ? 'timeout' : v.status, v.body])
                }
            })
            assert.deepEqual(rs, cases.map(([name, , status, body]) => [name, status, body]))
            assert.deepEqual([r.events, r.lines], [[], []])
        })

        it('逾路由之options.timeout.server: 回固定之503並發一則error事件', async function() {
            let d = deferred()
            let apis = [{ method: 'GET', path: '/slow', gate: 'public', options: { timeout: { server: 100 } }, handler: () => d.promise }]
            let r = await runServ('gate-timeout', port, { apis }, async ({ events }) => {
                let v = await httpReq(port, { path: '/slow' })
                let n = events.length
                d.resolve('x')
                return [v.status, v.body, n]
            })
            assert.deepEqual(r.out, [503, R.unavailable, 1])
        })

    })

    describe('使用端經getServer掛之擴充與路由', function() {

        it('onPreResponse對apis之失敗回覆: ready之後註冊者不被呼叫; 建構後立即註冊而改寫者以其為準且無error事件; 皆照舊看到使用端自加路由之Boom', async function() {
            let apis = [{
                method: 'GET',
                path: '/b502',
                gate: 'public',
                handler: () => {
                    throw mkBoom(502, 'boom-text-502')
                }
            }]
            let addOwn = (server) => {
                server.route({
                    method: 'GET',
                    path: '/own',
                    handler: () => {
                        throw mkBoom(404, 'own-404')
                    }
                })
            }
            let mkExt = (seen, rewrite) => {
                return (req, h) => {
                    seen.push([req.path, req.response.isBoom === true])
                    if (rewrite && req.response.isBoom === true) {
                        return h.response(`rewritten ${req.path}`).code(req.response.output.statusCode)
                    }
                    return h.continue
                }
            }
            let two = async () => {
                let a = await httpReq(port, { path: '/b502' })
                let b = await httpReq(port, { path: '/own' })
                return [a.status, a.body, b.status, b.body]
            }

            let seenLate = []
            let late = await runServ('gate-ext-late', port, { apis }, ({ server }) => {
                addOwn(server)
                server.ext('onPreResponse', mkExt(seenLate, false))
                return two()
            })
            assert.deepEqual([late.out, seenLate, late.events.map(text)], [
                [500, R.handlerError, 404, '{"statusCode":404,"error":"x","message":"own-404"}'],
                [['/own', true]],
                ['boom-text-502'],
            ])

            let seenEarly = []
            let early = await runServ('gate-ext-early', port, { apis }, two, {
                early: async ({ wsrv }) => {
                    let server = await wsrv.getServer()
                    addOwn(server)
                    server.ext('onPreResponse', mkExt(seenEarly, true))
                }
            })
            assert.deepEqual([early.out, seenEarly, early.events], [
                [502, 'rewritten /b502', 404, 'rewritten /own'],
                [['/b502', true], ['/own', true]],
                [],
            ])
        })

        it('使用端自加之路由與靜態檔維持hapi之行為: 成功、拋錯(不發error事件)、超限、跨來源、404、HEAD', async function() {
            let fd = useTempFolder('gate-own-static')
            try {
                fs.writeFileSync(`${fd}/a.txt`, 'file-a')
                let addOwn = (server, k) => {
                    server.route({ method: 'GET', path: `/own${k}/ok`, handler: () => ({ ok: k }) })
                    server.route({
                        method: 'GET',
                        path: `/own${k}/throw`,
                        options: { log: { collect: false } },
                        handler: () => {
                            throw new Error('own-secret')
                        }
                    })
                    server.route({ method: 'POST', path: `/own${k}/small`, options: { payload: { maxBytes: 10 } }, handler: () => 'x' })
                }
                let r = await runServ('gate-own', port, { useInert: true, pathStaticFiles: fd, verifyConn: () => false }, async ({ server }) => {
                    addOwn(server, 2)
                    let rs = []
                    let O = { origin: 'http://localhost' }
                    for (let k of [1, 2]) {
                        let ok = await httpReq(port, { path: `/own${k}/ok`, headers: O })
                        let th = await httpReq(port, { path: `/own${k}/throw` })
                        let sm = await httpReq(port, { method: 'POST', path: `/own${k}/small`, body: 'x'.repeat(50) })
                        rs.push([ok.status, ok.body, ok.headers['access-control-allow-origin'], th.status, th.body, sm.status, JSON.parse(sm.body).message])
                    }
                    let f = await httpReq(port, { path: '/a.txt', headers: O })
                    let e = await httpReq(port, { path: '/a.txt', headers: { origin: 'http://evil.example' } })
                    let hd = await httpReq(port, { method: 'HEAD', path: '/a.txt' })
                    let no = await httpReq(port, { path: '/none.txt' })
                    rs.push([f.status, f.body, f.headers['access-control-allow-origin'], e.status, e.headers['access-control-allow-origin'], hd.status, hd.body, hd.headers['content-length'], no.status, no.body])
                    return rs
                }, {
                    early: async ({ wsrv }) => {
                        addOwn(await wsrv.getServer(), 1)
                    }
                })
                let own = (k) => {
                    return [200, `{"ok":${k}}`, 'http://localhost', 500, '{"statusCode":500,"error":"Internal Server Error","message":"An internal server error occurred"}', 413, 'Payload content length greater than maximum allowed: 10']
                }
                assert.deepEqual(r.out, [
                    own(1),
                    own(2),
                    [200, 'file-a', 'http://localhost', 200, undefined, 200, '', '6', 404, '{"statusCode":404,"error":"Not Found","message":"Not Found"}'],
                ])
                assert.deepEqual(r.events, [])
            }
            finally {
                removeTempFolder(fd)
            }
        })

    })

    describe('權限表: 每條路由由誰負責驗證', function() {

        //TABLE, 全部路由(方法、路徑、負責者): self為w-conver-hapi之通訊路由(自行以verifyConn驗證), public為公開, login為經關卡以verifyConn驗證
        //新增或移除任何路由時須同改本表, 並於G2補其被拒之驗證
        let TABLE = [
            ['get', '/api/dwgf', 'self'],
            ['get', '/health', 'public'],
            ['get', '/{file*}', 'public'],
            ['post', '/api/dw', 'self'],
            ['post', '/api/dwgfn', 'self'],
            ['post', '/api/main', 'self'],
            ['post', '/api/slc', 'self'],
            ['post', '/api/ulctr', 'self'],
            ['post', '/data', 'login'],
        ]
        let apis = [
            { method: 'GET', path: '/health', gate: 'public', handler: () => 'ok' },
            { method: 'POST', path: '/data', gate: 'login', handler: () => 'data' },
        ]

        for (let useInert of [true, false]) {
            it(`伺服器之路由與權限表逐條相同(useInert=${useInert})`, async function() {
                let fd = useTempFolder('gate-table-static')
                try {
                    let r = await runServ('gate-table', port, { useInert, pathStaticFiles: fd, apis }, ({ server }) => {
                        return server.table().map((v) => `${v.method} ${v.path}`).sort()
                    })
                    let expected = TABLE.filter((v) => useInert || v[1] !== '/{file*}').map((v) => `${v[0]} ${v[1]}`).sort()
                    assert.deepEqual(r.out, expected)
                }
                finally {
                    removeTempFolder(fd)
                }
            })
        }

        it('verifyConn恆回false時, 權限表中非public之各條皆被拒絕', async function() {
            let r = await runServ('gate-table-deny', port, { apis, verifyConn: () => false }, async () => {
                let rs = []
                for (let [method, path, who] of TABLE) {
                    if (who === 'public') {
                        continue
                    }
                    let v = await httpReq(port, { method: method.toUpperCase(), path, body: method === 'post' ? 'x' : undefined })
                    rs.push([path, v.status, v.headers['return-type'], v.headers['return-msg'], v.status === 401 ? v.body : ''])
                }
                return rs
            })
            let denied = (path) => {
                return [path, 200, 'error', 'permission denied', '']
            }
            assert.deepEqual(r.out.map((v) => (v[0] === '/api/dwgf' ? v.slice(0, 2) : v)), [
                ['/api/dwgf', 403],
                denied('/api/dw'),
                denied('/api/dwgfn'),
                denied('/api/main'),
                denied('/api/slc'),
                denied('/api/ulctr'),
                ['/data', 401, undefined, undefined, R.unauthorized],
            ])
        })

        it('五條POST通訊路由宣告壓縮本體而未送出, 恆拒時皆立即回覆而不觸發handler事件', async function() {
            let r = await runServ('gate-table-gzip', port, { verifyConn: () => false }, async ({ wsrv }) => {
                let n = 0
                let inst = await wsrv.getInstWConverServer()
                inst.on('handler', () => {
                    n += 1
                })
                let rs = []
                for (let k of ['main', 'ulctr', 'slc', 'dwgfn', 'dw']) {
                    let v = await rawReq(port, `POST /api/${k} HTTP/1.1\r\nHost: a\r\nContent-Encoding: gzip\r\nContent-Length: 5000000\r\n\r\n`, { timeout: 5000 })
                    rs.push([k, v.why, v.status, v.headers['return-msg'], v.ms < 1000])
                }
                return [rs, n]
            })
            assert.deepEqual(r.out, [['main', 'ulctr', 'slc', 'dwgfn', 'dw'].map((k) => [k, 'reply', 200, 'permission denied', true]), 0])
        })

    })

})
