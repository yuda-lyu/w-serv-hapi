import assert from 'node:assert/strict'
import fs from 'fs'
import Hapi from '@hapi/hapi'
import Inert from '@hapi/inert'
import { runServ, httpReq, rawReq } from './tools/api-serv.mjs'
import { useTempFolder, removeTempFolder } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證帶本體而未命中任何路由之請求於收取本體之前即回覆
 *
 * 規格來源: WServHapiServer之JSDoc(類別開頭)與規則帳本R19
 *   「未命中任何路由之請求: 不帶本體者照hapi回覆404; 帶本體者於收取本體之前即回覆同樣之404(路徑含無法解碼之跳脫碼者400)並關閉連線, 使用端之onPreResponse看到者為一般回應而非Boom.
 *   以onRequest改寫網址者須於建構後立即經getServer註冊, ready之後才註冊者, 帶本體之請求以改寫前之網址判定」
 *
 * 期望之回覆不寫死: 另起一台相同cors設定而沒有此處置之hapi伺服器, 以同一請求帶1位元組本體送完所得者為準(即hapi收完本體後之回覆)
 */
describe('api-miss-body', function() {

    let port = portOf('api-miss-body', 0)
    let portRef = portOf('api-miss-body', 1)
    let fd = null
    let ref = null

    before(async function() {
        fd = useTempFolder('miss-body-static')
        fs.writeFileSync(`${fd}/a.txt`, 'file-a')
        ref = new Hapi.Server({
            port: portRef,
            routes: {
                timeout: { server: false, socket: false },
                cors: {
                    origin: ['http://localhost'],
                    credentials: false,
                    additionalExposedHeaders: ['Return-Type', 'Return-Msg', 'Return-Retryable', 'Content-Disposition'],
                },
            },
        })
        await ref.register(Inert)
        ref.route({ method: 'POST', path: '/api/main', handler: () => 'main' })
        ref.route({ method: 'GET', path: '/{file*}', handler: { directory: { path: fd } } })
        await ref.start()
    })

    after(async function() {
        if (ref) {
            await ref.stop()
        }
        removeTempFolder(fd)
    })

    //pick, 取比對之部分: date、connection、keep-alive除外
    let pick = (r) => {
        let headers = { ...r.headers }
        for (let k of ['date', 'connection', 'keep-alive']) {
            delete headers[k]
        }
        return { status: r.status, headers, body: r.body }
    }

    let LEN = 'Content-Length: 50000000\r\n'
    let CHUNKED = 'Transfer-Encoding: chunked\r\n'
    let O = 'Origin: http://localhost\r\n'

    //各項為[名稱, 方法, 目標, 本體之宣告, 其餘標頭]
    let cases = [
        ['路徑不存在', 'POST', '/zz', LEN, ''],
        ['路徑不存在而以chunked傳送', 'POST', '/zz', CHUNKED, ''],
        ['方法不符', 'PUT', '/api/main', LEN, ''],
        ['DELETE', 'DELETE', '/zz', LEN, ''],
        ['路徑含無法解碼之跳脫碼', 'GET', '/%zz', LEN, ''],
        ['允許之來源', 'POST', '/zz', LEN, O],
        ['不允許之來源', 'POST', '/zz', LEN, 'Origin: http://evil.example\r\n'],
    ]

    let send = (p, [, method, target, decl, headers], full, opt = {}) => {
        return rawReq(p, `${method} ${target} HTTP/1.1\r\nHost: a\r\n${headers}${full ? 'Content-Length: 1\r\n\r\nx' : `${decl}\r\n`}`, { timeout: 3000, ...opt })
    }

    it('宣告本體而未送出者於1秒內得到回覆並關閉連線, 狀態碼、標頭、本文與hapi收完本體後所回者相同', async function() {
        //GET與HEAD於useInert=true時命中靜態檔之路由, 故另以下一案驗
        let r = await runServ('miss-body-inert', port, { useInert: true, pathStaticFiles: fd }, async () => {
            let rs = []
            for (let c of cases) {
                let a = await send(port, c, false, { waitClose: true })
                let b = await send(portRef, c, true)
                assert.deepEqual([c[0], pick(a)], [c[0], pick(b)])
                rs.push([c[0], a.why, a.status, a.ms < 1000])
            }
            return rs
        })
        assert.deepEqual(r.out, [
            ['路徑不存在', 'closed', 404, true],
            ['路徑不存在而以chunked傳送', 'closed', 404, true],
            ['方法不符', 'closed', 404, true],
            ['DELETE', 'closed', 404, true],
            ['路徑含無法解碼之跳脫碼', 'closed', 400, true],
            ['允許之來源', 'closed', 404, true],
            ['不允許之來源', 'closed', 404, true],
        ])
        assert.deepEqual([r.events, r.lines], [[], []])
    })

    it('不開靜態檔時GET與HEAD帶本體而未命中者亦同', async function() {
        let r = await runServ('miss-body-plain', port, {}, async () => {
            let rs = []
            for (let method of ['GET', 'HEAD']) {
                let a = await send(port, ['', method, '/zz', LEN, O], false, { waitClose: true })
                rs.push([method, a.why, a.status, a.body, a.headers['content-length'], a.headers['access-control-allow-origin'], a.ms < 1000])
            }
            return rs
        })
        let body = '{"statusCode":404,"error":"Not Found","message":"Not Found"}'
        assert.deepEqual(r.out, [
            ['GET', 'closed', 404, body, String(body.length), 'http://localhost', true],
            ['HEAD', 'closed', 404, '', String(body.length), 'http://localhost', true],
        ])
    })

    it('OPTIONS帶本體: 未命中者404; 帶預檢標頭又帶本體者亦為404而沒有預檢之回覆標頭', async function() {
        let r = await runServ('miss-body-options', port, {}, async () => {
            let rs = []
            for (let headers of [O, `${O}Access-Control-Request-Method: POST\r\n`]) {
                let a = await send(port, ['', 'OPTIONS', '/api/main', LEN, headers], false, { waitClose: true })
                rs.push([a.why, a.status, a.body, a.headers['access-control-allow-origin'], a.headers['access-control-allow-methods'], a.headers['access-control-allow-headers'], a.headers['access-control-max-age'], a.ms < 1000])
            }
            return rs
        })
        let expected = ['closed', 404, '{"statusCode":404,"error":"Not Found","message":"Not Found"}', 'http://localhost', undefined, undefined, undefined, true]
        assert.deepEqual(r.out, [expected, expected])
    })

    it('持續傳送本體者, 收下之位元組遠小於宣告值', async function() {
        let r = await runServ('miss-body-flow', port, {}, () => {
            return rawReq(port, `POST /zz HTTP/1.1\r\nHost: a\r\n${LEN}\r\n`, {
                timeout: 10000,
                waitClose: true,
                more: (s) => {
                    let b = Buffer.alloc(65536)
                    let push = () => {
                        let ok = true
                        while (ok && s.writable && s.bytesWritten < 50000000) {
                            ok = s.write(b)
                        }
                        s.once('drain', push)
                    }
                    push()
                },
            })
        })
        assert.deepEqual([r.out.why, r.out.bytes < 5000000], ['closed', true], `已送出${r.out.bytes}位元組`)
    })

    it('不受影響者(對照): 不帶本體之404於使用端onPreResponse仍為Boom(帶本體者為一般回應); 預檢; 命中之通訊路由', async function() {
        let seen = []
        let r = await runServ('miss-body-keep', port, {}, async ({ server }) => {
            server.ext('onPreResponse', (req, h) => {
                seen.push([req.method, req.path, req.response.isBoom === true])
                return h.continue
            })
            let a = await httpReq(port, { path: '/zz' })
            let a0 = await rawReq(port, 'POST /zz HTTP/1.1\r\nHost: a\r\nContent-Length: 0\r\n\r\n')
            let b = await httpReq(port, { method: 'POST', path: '/zz', body: 'x' })
            let c = await httpReq(port, { method: 'OPTIONS', path: '/api/main', headers: { 'origin': 'http://localhost', 'access-control-request-method': 'POST' } })
            let d = await httpReq(port, { method: 'POST', path: '/api/main', body: 'x' })
            return [a.status, a0.status, b.status, c.status, c.headers['access-control-allow-origin'], c.headers['access-control-allow-methods'], d.status, d.headers['return-msg']]
        })
        assert.deepEqual(r.out, [404, 404, 404, 200, 'http://localhost', 'POST', 200, 'invalid request packet'])
        assert.deepEqual(seen.slice(0, 3), [['get', '/zz', true], ['post', '/zz', true], ['post', '/zz', false]])
    })

    it('不受影響者(對照): 使用端自有之OPTIONS與任意方法之路由帶本體者照常; 建構後立即經getServer註冊之onRequest改寫網址者照常', async function() {
        let apis = [
            { method: 'OPTIONS', path: '/op', gate: 'public', handler: () => 'op' },
            { method: '*', path: '/any', gate: 'public', handler: () => 'any' },
            { method: 'POST', path: '/new', gate: 'public', handler: () => 'new' },
        ]
        let r = await runServ('miss-body-own', port, { apis }, async () => {
            let rs = []
            for (let [method, path] of [['OPTIONS', '/op'], ['PUT', '/any'], ['POST', '/old']]) {
                let v = await rawReq(port, `${method} ${path} HTTP/1.1\r\nHost: a\r\nContent-Type: text/plain\r\nContent-Length: 1\r\n\r\nx`)
                rs.push([path, v.status, v.body])
            }
            return rs
        }, {
            early: async ({ wsrv }) => {
                let server = await wsrv.getServer()
                server.ext('onRequest', (req, h) => {
                    if (req.path === '/old') {
                        req.setUrl('/new')
                    }
                    return h.continue
                })
            }
        })
        assert.deepEqual(r.out, [['/op', 200, 'op'], ['/any', 200, 'any'], ['/old', 200, 'new']])
    })

    it('不受影響者(對照): 限定主機名稱(vhost)之路由帶本體者, 主機相符者照常, 不符者404', async function() {
        let apis = [{ method: 'POST', path: '/vh', vhost: 'b.example', gate: 'public', handler: () => 'vh' }]
        let r = await runServ('miss-body-vhost', port, { apis }, async () => {
            let rs = []
            for (let host of ['b.example', `b.example:${port}`, 'c.example']) {
                let v = await rawReq(port, `POST /vh HTTP/1.1\r\nHost: ${host}\r\nContent-Type: text/plain\r\nContent-Length: 1\r\n\r\nx`)
                rs.push([v.status, v.status === 200 ? v.body : ''])
            }
            return rs
        })
        assert.deepEqual(r.out, [[200, 'vh'], [200, 'vh'], [404, '']])
    })

    it('請求目標不以/起首者(對照)回400, 其後照常服務', async function() {
        let r = await runServ('miss-body-target', port, {}, async () => {
            let rs = []
            for (let target of ['*', 'a:b', 'x']) {
                for (let decl of ['', 'Content-Length: 1\r\n']) {
                    let v = await rawReq(port, `POST ${target} HTTP/1.1\r\nHost: a\r\n${decl}\r\n${decl ? 'x' : ''}`)
                    rs.push(v.status)
                }
            }
            let v = await httpReq(port, { method: 'POST', path: '/api/main', body: 'x' })
            rs.push(v.status)
            return rs
        })
        assert.deepEqual(r.out, [400, 400, 400, 400, 400, 400, 200])
    })

})
