import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import getFileXxHash from 'wsemi/src/getFileXxHash.mjs'
import u8arr2obj from 'wsemi/src/u8arr2obj.mjs'
import { runServ, isListening, httpReq, captureUnhandled } from './tools/api-serv.mjs'
import { waitFor, deferred } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證停止伺服器時, 上傳之背景工作隨之收尾(收尾由w-conver-hapi執行)
 *
 * 規格來源: WServHapiServer之JSDoc與規則帳本R4、R12
 * - @returns「stop函數…等待中之切片回應(見opt.delayForSlice)立即送出…等候進行中之合併結束，與連線共用同一5秒之時限，逾時者發出一則error事件即完成，合併不中斷」
 * - @returns「恆resolve，失敗時發出error事件…再呼叫stop回傳同一promise」
 * - R4「自本套件之stop起, 帶第2引數之error事件即停止失敗, 轉出該引數(遮罩後之原錯誤)並標來源別stop, 恰一則」
 *
 * 合併之時程以置換fs.lstatSync控制: 合併於改名與刪除.merging之前取其狀態, 得EBUSY者等待後重試
 */
describe('api-serv-stop', function() {

    let port = portOf('api-serv-stop')
    let base = `http://127.0.0.1:${port}`

    //hold, 為真時取.merging之狀態一律得EBUSY; nHold為其次數
    let hold = false
    let nHold = 0
    let lstatSync = fs.lstatSync

    before(function() {
        fs.lstatSync = function(p, ...args) {
            if (hold && String(p).endsWith('.merging')) {
                nHold += 1
                throw Object.assign(new Error('EBUSY: injected'), { code: 'EBUSY', syscall: 'lstat' })
            }
            return lstatSync.call(this, p, ...args)
        }
    })

    after(function() {
        fs.lstatSync = lstatSync
    })

    beforeEach(function() {
        hold = false
        nHold = 0
    })

    afterEach(function() {
        hold = false
    })

    //sleep, 只供否定觀察(某事不應發生)
    let sleep = (ms) => {
        return new Promise((resolve) => {
            setTimeout(resolve, ms)
        })
    }

    //run, 起伺服器並註冊upload監聽後執行fun; 傳入{ wsrv, server, up }
    let run = async (name, opt, fun, optRun = {}) => {
        let r = await runServ(`serv-stop-${name}`, port, opt, async ({ wsrv, server, fd, lines }) => {
            let inst = await wsrv.getInstWConverServer()
            inst.on('upload', (input, pm) => {
                pm.resolve('ok')
            })
            return fun({ wsrv, server, inst, lines, up: `${fd}/uploadTemp` })
        }, optRun)
        assert.equal(r.err, null)
        return r
    }

    //post, 送出一個請求(不共用連線), 回傳解碼後之封包
    let post = async (name, headers, body) => {
        let res = await fetch(`${base}/api/${name}`, { method: 'POST', headers: { 'connection': 'close', ...headers }, body })
        return u8arr2obj(new Uint8Array(await res.arrayBuffer()))
    }

    //slice, 上傳一片
    let slice = (id, i, n) => {
        return post('slc', { 'content-type': 'application/octet-stream', 'chunk-index': String(i), 'chunk-total': String(n), 'package-id': id }, Buffer.from([i]))
    }

    //merge, 於暫存夾造出一片可合併之切片並送出合併請求, 等合併進行至受hold控制之處才回傳檔名與內容
    let nTask = 0
    let merge = async (up) => {
        nTask += 1
        let buf = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 13 + nTask) % 256))
        let h = await getFileXxHash(new Blob([buf]))
        fs.writeFileSync(`${up}/${h}_0`, buf)
        hold = true
        let r = await post('ulctr', { 'content-type': 'application/json' }, JSON.stringify({ mode: 'merge-slices-push', fileHash: h, filename: 'x.bin', chunkTotal: 1 }))
        assert.equal('success' in r, true, JSON.stringify(r))
        await waitFor(() => nHold > 0, { interval: 5, msg: '合併未開始' })
        return { h, buf }
    }

    //filesOf, 暫存夾內之檔名與大小
    let filesOf = (up) => {
        return fs.readdirSync(up).sort().map((v) => {
            return [v, fs.statSync(path.join(up, v)).size]
        })
    }

    it('切片回應等待delayForSlice中停止: 各回應立即照常送出, stop隨即完成, 0則error事件', async function() {
        let r = await run('delay', { delayForSlice: 50000 }, async ({ wsrv, up }) => {
            let n = 0
            let pms = [0, 1].map((i) => {
                return slice('pkgdelay', i, 2).then((v) => {
                    n += 1
                    return v
                }, (err) => ({ rejected: String(err) }))
            })
            await waitFor(() => [0, 1].every((i) => fs.existsSync(`${up}/pkgdelay_${i}`)), { interval: 5, msg: '切片未收妥' })
            await sleep(100)
            let nBefore = n
            let t0 = Date.now()
            await wsrv.stop()
            let ms = Date.now() - t0
            return [nBefore, ms < 4000, await Promise.all(pms), await isListening(port)]
        })
        assert.deepEqual([r.out, r.events], [[0, true, [{ success: 'chunk[1/2] of packageId[pkgdelay] done' }, { success: 'chunk[2/2] of packageId[pkgdelay] done' }], false], []])
    })

    it('合併進行中停止: 合併結束後stop才完成, 其後暫存夾不再改變, 0則error事件; 其間再呼叫stop得同一promise', async function() {
        let r = await run('merge', { delayForSlice: 0 }, async ({ wsrv, up }) => {
            let { h, buf } = await merge(up)
            let done = false
            let pm = wsrv.stop()
            pm.then(() => {
                done = true
            })
            let same = wsrv.stop() === pm
            await sleep(300)
            let doneEarly = done
            hold = false
            await pm
            let f1 = filesOf(up)
            let ok = fs.readFileSync(`${up}/${h}`).equals(buf)
            await sleep(500)
            return [same, doneEarly, f1.map(([v]) => v.replace(h, 'h')), ok, JSON.stringify(filesOf(up)) === JSON.stringify(f1), wsrv.stop() === pm]
        })
        assert.deepEqual([r.out, r.events], [[true, false, ['h', 'h.done'], true, true, true], []])
    })

    it('合併逾時限仍未結束: stop約5秒完成並發出恰一則Error事件, 合併不中斷而於其後完成', async function() {
        let r = await run('merge-late', { delayForSlice: 0 }, async ({ wsrv, up }) => {
            let { h } = await merge(up)
            let t0 = Date.now()
            await wsrv.stop()
            let ms = Date.now() - t0
            let has = fs.existsSync(`${up}/${h}.done`) || fs.existsSync(`${up}/${h}.error`)
            await waitFor(() => fs.existsSync(`${up}/${h}.done`) || fs.existsSync(`${up}/${h}.error`), { interval: 20, timeout: 20000, msg: '合併未落地' })
            return [ms > 4500, has]
        })
        assert.deepEqual([r.out, r.events.map((err) => [err instanceof Error, err.message])], [[true, false], [[true, 'merging slices is still in progress']]])
    })

    it('停止失敗: 有監聽者得恰一則Error事件, 沒有監聽者console.error恰一列且來源為stop; stop皆完成, 無未處理之rejection', async function() {
        let un = captureUnhandled()
        try {
            let rs = []
            for (let listener of [true, false]) {
                let r = await run(`fail-${listener}`, {}, async ({ wsrv, server }) => {
                    let stop = server.stop
                    server.stop = async (...args) => {
                        await stop.apply(server, args)
                        throw new Error('stop failed')
                    }
                    return wsrv.stop()
                }, { listener })
                rs.push([r.out, r.events.map((err) => [err instanceof Error, err.message]), r.lines.filter((v) => v[0] === 'error')])
            }
            assert.deepEqual(rs, [
                [undefined, [[true, 'stop failed']], []],
                [undefined, [], [['error', '[w-serv-hapi] error', { from: 'stop', errType: 'Error' }]]],
            ])
        }
        finally {
            un.stop()
        }
        assert.deepEqual(un.list, [])
    })

    it('停止失敗之Error事件保留原錯誤之代碼; 其中之憑證已遮罩; 沒有監聽者之摘要亦含代碼', async function() {
        let rs = []
        for (let listener of [true, false]) {
            let r = await run(`fail-code-${listener}`, {}, async ({ wsrv, server }) => {
                let stop = server.stop
                server.stop = async (...args) => {
                    await stop.apply(server, args)
                    throw Object.assign(new Error('stop failed password=abc123'), { code: 'EBUSY' })
                }
                return wsrv.stop()
            }, { listener })
            rs.push([r.events.map((err) => [err instanceof Error, err.code, err.message]), r.lines.filter((v) => v[0] === 'error')])
        }
        assert.deepEqual(rs, [
            [[[true, 'EBUSY', 'stop failed password=***']], []],
            [[], [['error', '[w-serv-hapi] error', { from: 'stop', errType: 'Error', errCode: 'EBUSY' }]]],
        ])
    })

    it('停止之前或停止途中由下層送來之其他error照舊原樣轉出, 來源為downstream; 是否為停止失敗不看文字', async function() {
        let r1 = await run('other', {}, async ({ wsrv, server, inst }) => {
            inst.emit('error', 'stop server error: x')
            inst.emit('error', 'stop server error: y', new Error('y'))
            let stop = server.stop
            server.stop = async (...args) => {
                inst.emit('error', 'other error')
                inst.emit('error', 'stop server error: z')
                return stop.apply(server, args)
            }
            await wsrv.stop()
        })
        assert.deepEqual(r1.events, ['stop server error: x', 'stop server error: y', 'other error', 'stop server error: z'])
    })

    it('啟動尚未完成即停止: 等啟動結束後停止, port不再有人聽, ready照常得伺服器實體, 0則error事件', async function() {
        let pm = null
        let r = await runServ('serv-stop-early', port, {}, async ({ wsrv, server }) => {
            await pm
            return [typeof server.info.port, await isListening(port), wsrv.stop() === pm]
        }, {
            early: ({ wsrv }) => {
                pm = wsrv.stop()
            },
        })
        assert.deepEqual([r.err, r.out, r.events], [null, ['number', false, true], []])
    })

    it('apis內進行中之請求: 仍由hapi等候至多5秒後中斷連線, 處理函數不受影響, 0則error事件', async function() {
        let d = deferred()
        let hit = deferred()
        let apis = [{
            method: 'GET',
            path: '/slow',
            gate: 'public',
            handler: async () => {
                hit.resolve()
                return d.promise
            },
        }]
        let r = await run('apis', { apis }, async ({ wsrv }) => {
            let pm = httpReq(port, { path: '/slow' })
            await hit.promise
            let t0 = Date.now()
            await wsrv.stop()
            let ms = Date.now() - t0
            let res = await pm
            d.resolve('late')
            return [ms > 4500, ms < 10000, typeof res.err]
        })
        assert.deepEqual([r.out, r.events], [[true, true, 'string'], []])
    })

})
