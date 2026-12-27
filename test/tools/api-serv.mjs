import fs from 'fs'
import net from 'net'
import http from 'http'
import WServHapiServer from '../../src/WServHapiServer.mjs'
import { useTempFolder, removeTempFolder } from './api-setup.mjs'


/**
 * 供api層測試直接建構伺服器(不開資料通道)並以原始連線或http請求觀察
 *
 * 與api-setup.mjs之startServer之別: 本檔收集建構拋錯、error事件與主控台之全部輸出, 供斷言「恰幾則、出口為何、無殘留」
 */


/**
 * 收集本行程之console輸出(收集期間不輸出)
 *
 * @returns {Object} 回傳物件, lines為輸出陣列(各項為[方法名, ...引數]), restore為還原函數
 */
function captureConsole() {
    let lines = []
    let names = ['log', 'info', 'warn', 'error']
    let orgs = names.map((name) => {
        return console[name]
    })
    for (let name of names) {
        console[name] = (...args) => {
            lines.push([name, ...args])
        }
    }
    let restore = () => {
        names.forEach((name, i) => {
            console[name] = orgs[i]
        })
    }
    return { lines, restore }
}


/**
 * 建構伺服器並執行fun, 結束必停止並刪除暫存資料夾
 *
 * 預設設定給verifyConn(恆放行)與getUserIdByToken, 使「沒有設驗證」之提示不混入則數; 要測未給者於opt給undefined
 *
 * @param {String} name 輸入案名字串, 供暫存資料夾命名
 * @param {Integer} port 輸入port整數, 須由test/tools/ports.mjs之portOf取得
 * @param {Object|Function} opt 輸入覆寫設定之物件, 或(base)=>設定物件之函數(供帶存取器者, 不經展開)
 * @param {Function} [fun=null] 輸入ready之後執行之函數, 傳入{ wsrv, server, port, fd, events, lines }; 未給時只等啟動結束
 * @param {Object} [optRun={}] 輸入設定物件
 * @param {Boolean} [optRun.listener=true] 輸入是否掛error監聽
 * @param {Function} [optRun.early=null] 輸入建構後立即同步執行之函數, 傳入{ wsrv }
 * @returns {Promise} 回傳Promise, resolve為{ err, files, events, lines, out }: err為建構拋出之錯誤(未拋為null), files為拋錯當下暫存資料夾內之檔名, out為fun之回傳值
 */
async function runServ(name, port, opt, fun = null, optRun = {}) {
    let { listener = true, early = null } = optRun
    let fd = useTempFolder(name)
    let events = []
    let wsrv = null
    let base = {
        port,
        useInert: false,
        useShowLog: false,
        pathUploadTemp: `${fd}/uploadTemp`,
        fpTableTags: `${fd}/tableTags.json`,
        verifyConn: () => true,
        getUserIdByToken: async () => 'id-for-admin',
    }
    let optServ = typeof opt === 'function' ? opt(base) : { ...base, ...opt }
    let { lines, restore } = captureConsole()
    try {
        try {
            wsrv = new WServHapiServer(optServ)
        }
        catch (err) {
            return { err, files: fs.readdirSync(fd), events, lines, out: undefined }
        }
        if (listener) {
            wsrv.on('error', (err) => {
                events.push(err)
            })
        }
        let pmEarly = early ? early({ wsrv }) : null
        let server = await wsrv.ready()
        await pmEarly
        let out = fun ? await fun({ wsrv, server, port, fd, events, lines }) : undefined
        return { err: null, files: null, events, lines, out }
    }
    finally {
        if (wsrv) {
            await wsrv.stop()
        }
        restore()
        removeTempFolder(fd)
    }
}


/**
 * 判斷port是否有人監聽
 *
 * @param {Integer} port 輸入port整數
 * @returns {Promise} 回傳Promise, resolve為布林值
 */
function isListening(port) {
    return new Promise((resolve) => {
        let s = net.connect(port, '127.0.0.1')
        s.on('connect', () => {
            s.destroy()
            resolve(true)
        })
        s.on('error', () => {
            resolve(false)
        })
    })
}


/**
 * 以http送出一個請求(每次新連線), 收完回覆
 *
 * @param {Integer} port 輸入port整數
 * @param {Object} [opt={}] 輸入設定物件{ method, path, headers, body }
 * @returns {Promise} 回傳Promise, resolve為{ status, headers, body }; 連線失敗時為{ err }
 */
function httpReq(port, opt = {}) {
    let { method = 'GET', path = '/', headers = {}, body } = opt
    return new Promise((resolve) => {
        let req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
            let chunks = []
            res.on('data', (d) => {
                chunks.push(d)
            })
            res.on('end', () => {
                resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') })
            })
            res.on('error', (err) => {
                resolve({ err: err.code })
            })
        })
        req.on('error', (err) => {
            resolve({ err: err.code })
        })
        req.end(body)
    })
}


/**
 * 以原始連線送出文字, 收到完整回覆或連線關閉即結束
 *
 * @param {Integer} port 輸入port整數
 * @param {String} text 輸入送出之文字
 * @param {Object} [opt={}] 輸入設定物件
 * @param {Integer} [opt.timeout=5000] 輸入時限整數, 單位ms
 * @param {Boolean} [opt.waitClose=false] 輸入是否等到伺服器關閉連線才結束
 * @param {Function} [opt.more=null] 輸入送出文字後執行之函數, 傳入socket
 * @returns {Promise} 回傳Promise, resolve為{ why, ms, status, headers, body, bytes }: why為'reply'、'closed'或'timeout', headers之鍵為小寫, bytes為已送出之位元組數
 */
function rawReq(port, text, opt = {}) {
    let { timeout = 5000, waitClose = false, more = null } = opt
    return new Promise((resolve) => {
        let t0 = Date.now()
        let got = ''
        let ended = false
        let s = net.connect(port, '127.0.0.1', () => {
            s.write(text)
            if (more) {
                more(s)
            }
        })
        let t = null
        let done = (why) => {
            if (ended) {
                return
            }
            ended = true
            clearTimeout(t)
            let bytes = s.bytesWritten
            s.destroy()
            let i = got.indexOf('\r\n\r\n')
            let ls = (i < 0 ? got : got.slice(0, i)).split('\r\n')
            let headers = {}
            for (let l of ls.slice(1)) {
                let j = l.indexOf(':')
                headers[l.slice(0, j).toLowerCase()] = l.slice(j + 1).trim()
            }
            resolve({ why, ms: Date.now() - t0, status: Number(ls[0].split(' ')[1]) || null, headers, body: i < 0 ? '' : got.slice(i + 4), bytes })
        }
        t = setTimeout(() => {
            done('timeout')
        }, timeout)
        s.on('data', (d) => {
            got += d.toString('utf8')
            if (waitClose) {
                return
            }
            let i = got.indexOf('\r\n\r\n')
            if (i < 0) {
                return
            }
            let m = /content-length: (\d+)/i.exec(got.slice(0, i))
            if (!m || Buffer.byteLength(got.slice(i + 4)) >= Number(m[1])) {
                done('reply')
            }
        })
        s.on('close', () => {
            done('closed')
        })
        s.on('error', () => {})
    })
}


/**
 * 收集未處理之rejection
 *
 * @returns {Object} 回傳物件, list為原因陣列, stop為停止收集之函數
 */
function captureUnhandled() {
    let list = []
    let f = (err) => {
        list.push(err)
    }
    process.on('unhandledRejection', f)
    return {
        list,
        stop: () => {
            process.removeListener('unhandledRejection', f)
        },
    }
}


export {
    captureConsole,
    captureUnhandled,
    runServ,
    isListening,
    httpReq,
    rawReq
}
