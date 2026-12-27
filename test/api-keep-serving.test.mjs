import assert from 'node:assert/strict'
import { fork } from 'child_process'
import u8arr2obj from 'wsemi/src/u8arr2obj.mjs'
import { rawReq } from './tools/api-serv.mjs'
import { useTempFolder, removeTempFolder, waitFor } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證服務照常之兩種情形
 *
 * 規格來源: 規則帳本R24
 * - 請求本體之後還有不合語法之內容者, 回400而服務照常(通訊路由可回其既定之拒絕, 未命中路由者404)
 * - download監聽器交出之串流於開啟或關閉時失敗者, 服務照常
 *
 * 伺服器以子行程起(見tools/child-serv.mjs); 每次請求之後皆以另一正常請求確認得正確回覆, 且子行程自始至終為同一個
 */
describe('api-keep-serving', function() {

    let port = portOf('api-keep-serving')
    let fd = null
    let child = null

    //start, 起伺服器子行程
    let start = async () => {
        let cp = fork('test/tools/child-serv.mjs', [], {
            env: { ...process.env, W_PORT: String(port), W_FD: fd },
            execArgv: [],
            stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
            windowsHide: true,
        })
        let closed = false

        //以exit而非close判定結束: 由父行程先中斷IPC者, 不會有close事件
        let pmClosed = new Promise((resolve) => {
            cp.once('exit', () => {
                closed = true
                resolve()
            })
        })
        let receive = () => {
            return new Promise((resolve, reject) => {
                cp.once('message', resolve)
                pmClosed.then(() => {
                    reject(new Error('伺服器子行程已結束'))
                })
            })
        }
        child = {
            isClosed: () => closed,
            take: async () => {
                let pm = receive()
                cp.send('take', () => {})
                return await pm
            },
            stop: async () => {
                if (!closed) {
                    cp.disconnect()
                }
                await pmClosed
            },
        }
        assert.deepEqual(await receive(), { ready: true })
    }

    before(async function() {
        fd = useTempFolder('keep-serving')
    })

    //子行程已不在者重起, 使後續各案仍各自判定
    beforeEach(async function() {
        let b = child ? await child.take().then(() => true, () => false) : false
        if (!b) {
            await start()
        }
    })

    after(async function() {
        if (child) {
            await child.stop()
        }
        removeTempFolder(fd)
    })

    describe('請求本體之後還有不合語法之內容者, 回400而服務照常', function() {

        let packet = (msg) => [200, msg]
        let hapi400 = [400, '{"statusCode":400,"error":"Bad Request","message":"Bad Request"}']
        let gate400 = [400, '{"err":"bad request","code":"badRequest"}']
        let gate401 = [401, '{"err":"unauthorized","code":"unauthorized"}']
        let miss404 = [404, '{"statusCode":404,"error":"Not Found","message":"Not Found"}']
        let invalid = packet('invalid request packet')
        let denied = packet('permission denied')

        //各項為[路徑, 驗證通過時之回覆, 驗證不通過時之回覆], 回覆為可接受者之清單: 通訊路由為400或其既定之拒絕
        let routes = [
            ['/api/main', [invalid, hapi400], [denied, hapi400]],
            ['/api/ulctr', [invalid, hapi400], [denied, hapi400]],
            ['/api/slc', [packet('invalid chunkIndex in headers'), hapi400], [denied, hapi400]],
            ['/api/dwgfn', [invalid, hapi400], [denied, hapi400]],
            ['/api/dw', [invalid, hapi400], [denied, hapi400]],
            ['/public', [gate400], [gate400]],
            ['/login', [gate400], [gate401]],
            ['/not-exist', [miss404], [miss404]],
        ]
        let bodies = ['{"x":"中文內容"', '{"x":"中文"}']

        //send, 以原始連線送出, len為所宣告之本體長度
        let send = (path, token, conn, body, len) => {
            return rawReq(port, `POST ${path} HTTP/1.1\r\nHost: a\r\nConnection: ${conn}\r\nAuthorization: Bearer ${token}\r\nContent-Type: application/json\r\nContent-Length: ${len}\r\n\r\n${body}`)
        }

        //pick, 取回覆之狀態碼與內容(通訊路由之內容取其return-msg), 內容只取所宣告之長度
        let pick = (r) => {
            let msg = r.headers['return-msg']
            return [r.status, msg === undefined ? r.body.slice(0, Number(r.headers['content-length'])) : msg]
        }

        for (let [path, ok, no] of routes) {
            for (let [name, token, allowed] of [['驗證通過', 'ok', ok], ['驗證不通過', 'no', no]]) {
                it(`${path} ${name}`, async function() {
                    for (let conn of ['keep-alive', 'close']) {
                        for (let body of bodies) {
                            for (let i = 0; i < 5; i++) {
                                let at = `${conn} ${body} 第${i + 1}次`
                                let got = pick(await send(path, token, conn, body, body.length))
                                assert.ok(allowed.some((v) => v[0] === got[0] && v[1] === got[1]), `${at}: ${JSON.stringify(got)}`)

                                //其後之正常請求
                                let next = await send('/login', 'ok', 'close', bodies[1], Buffer.byteLength(bodies[1]))
                                assert.deepEqual([next.status, next.body], [200, '{"got":{"x":"中文"}}'], at)
                            }
                        }
                    }
                    await child.take()
                    assert.equal(child.isClosed(), false)
                })
            }
        }

    })

    describe('download監聽器交出之串流於開啟或關閉時失敗者, 服務照常', function() {

        let kinds = [['開啟時失敗(檔案不存在)', 'open-missing'], ['開啟時失敗(交出後過一段時間)', 'open-later'], ['關閉時失敗', 'close']]

        //各路由之請求與其回覆是否送出串流之內容; 不送出者, 回覆須與正常之串流相同
        let post = (path) => {
            return (fileId) => [path, { method: 'POST', headers: { 'Authorization': 'Bearer ok', 'Content-Type': 'application/json' }, body: JSON.stringify({ fileId }) }]
        }
        let routes = [
            ['GET /api/dwgf', (fileId) => [`/api/dwgf?fileId=${fileId}&token=ok`, {}], true],
            ['HEAD /api/dwgf', (fileId) => [`/api/dwgf?fileId=${fileId}&token=ok`, { method: 'HEAD' }], false],
            ['POST /api/dw', post('/api/dw'), true],
            ['POST /api/dwgfn', post('/api/dwgfn'), false],
        ]

        //send, 送出請求, 回傳狀態碼、檔案長度與內容; 內容未能收完者為null
        let send = async (genReq, fileId) => {
            let [path, init] = genReq(fileId)
            try {
                let r = await fetch(`http://127.0.0.1:${port}${path}`, { ...init, signal: AbortSignal.timeout(10000) })
                return [r.status, r.headers.get('content-length'), Buffer.from(await r.arrayBuffer()).toString('latin1')]
            }
            catch (err) {
                return null
            }
        }

        //waitClosed, 等監聽器所交出之串流皆已關閉
        let waitClosed = async () => {
            let nOpen = 0
            let nClose = 0
            await waitFor(async () => {
                let r = await child.take()
                nOpen += r.nOpen
                nClose += r.nClose
                return nOpen === 1 && nClose === 1
            }, { interval: 10, msg: '串流未關閉' })
        }

        for (let [name, genReq, isBody] of routes) {
            for (let [label, fileId] of kinds) {
                it(`${name} ${label}`, async function() {
                    let ref = await send(genReq, 'ok')
                    await waitClosed()
                    assert.equal(ref[0], 200)
                    if (isBody) {
                        assert.equal(ref[2], '0123456789')
                    }
                    for (let i = 0; i < 5; i++) {
                        let r = await send(genReq, fileId)
                        await waitClosed()
                        if (!isBody) {
                            assert.deepEqual(r, ref)
                        }

                        //其後之正常下載與取檔名
                        assert.equal((await send(routes[0][1], 'ok'))[2], '0123456789')
                        await waitClosed()
                        let [status, , body] = await send(routes[3][1], 'ok')
                        await waitClosed()
                        assert.deepEqual([status, u8arr2obj(new Uint8Array(Buffer.from(body, 'latin1')))], [200, { success: { filename: 'f.bin' } }])
                    }
                    assert.equal(child.isClosed(), false)
                })
            }
        }

    })

})
