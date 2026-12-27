import assert from 'assert'
import { inspect } from 'util'
import { runServ } from './tools/api-serv.mjs'
import { waitFor, startServer, startClient } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證診斷輸出選項(logDetail、funLog)確實到達w-serv-webdata(伺服器端與前端)
 *
 * 規格來源: WServHapiServer與WServHapiClient之JSDoc
 * - opt.logDetail「輸入診斷輸出是否還原為完整細節…並交給w-serv-webdata與w-conver-hapi…預設false時診斷輸出只含固定標籤與不含資料值、使用者id、token及錯誤原文之摘要；憑證與token(網址帳密、password、token、Authorization、Bearer等鍵值…)無論如何皆遮罩為'***'…給了而非布林值者視為未給，取預設，opt.debug為true時提示」
 * - opt.funLog「輸入診斷輸出函數(label, safe, detail)…並交給w-serv-webdata與w-conver-hapi…給予時其診斷輸出只交給它而不寫console：label為固定標籤，safe為不含資料值之摘要，detail為完整細節(含資料值與錯誤原文，憑證與token已遮罩為'***'；無細節者不傳)…給了而非函數者視為未給，取預設，opt.debug為true時提示」
 *
 * 本測試測的是「選項確實到達下游, 行為與所給之設定一致」(型別不對者之提示見api-opt-read), 下游自身之邊界(遮罩範圍、拷貝規則等)由w-serv-webdata單一擁有並測試
 * 前端以「回調函數(recvData)於前端停止後才拋錯」觸發下游之診斷輸出(下游前端唯一之console.error站); 伺服端以下游之啟動提示(未給getUserIdByToken)交給所給之funLog證明選項已到達下游
 */
describe('api-diaglog', function() {

    //pThrow, 供伺服端各情境依序共用(用完即停); pServ, 供前端各情境依序共用
    let pThrow = portOf('api-diaglog', 0)
    let pServ = portOf('api-diaglog', 1)

    //LABEL, 下游前端於回調函數停止後才拋錯時之診斷輸出標籤
    let LABEL = '[w-serv-webdata] callback error after stop'

    //TEXT, TOKEN, 回調函數拋出之錯誤原文(夾帶資料值與startClient預設之token)
    let TEXT = 'raw-error-text-6 uid=u-secret-uid-3'
    let TOKEN = 'token-for-test'

    let sleep = (ms) => {
        return new Promise((resolve) => {
            setTimeout(resolve, ms)
        })
    }

    it('伺服端logDetail有給但非布林值時取預設而不拋錯, 同undefined、null與布林值', async function() {
        for (let v of [123, 'x', {}, undefined, null, true, false]) {
            let r = await runServ('diaglog-server', pThrow, { logDetail: v }, () => 'ready')
            assert.strict.deepEqual([v, r.err, r.out, r.lines], [v, null, 'ready', []])
        }
    })

    it('伺服端funLog有給但非函數時取預設而不拋錯, 同undefined、null與函數', async function() {
        for (let v of [123, 'x', true, {}, undefined, null, () => {}]) {
            let r = await runServ('diaglog-server', pThrow, { funLog: v }, () => 'ready')
            assert.strict.deepEqual([typeof v, r.err, r.out, r.lines], [typeof v, null, 'ready', []])
        }
    })

    it('伺服端funLog到達w-serv-webdata: 其啟動提示(未給getUserIdByToken)恰一則交給funLog而不寫console; 未給funLog時寫console.warn', async function() {
        let notice = ['[w-serv-webdata] no verification is set, anyone who can connect can use this service; set opt.getUserIdByToken to require it', { fn: 'w-serv-webdata', reason: 'noGetUserIdByToken' }]
        let calls = []
        let r1 = await runServ('diaglog-server', pThrow, { getUserIdByToken: undefined, funLog: (...args) => calls.push(args) }, () => 'ready')
        assert.strict.deepEqual([r1.out, calls, r1.lines], ['ready', [notice], []])
        let r2 = await runServ('diaglog-server', pThrow, { getUserIdByToken: undefined }, () => 'ready')
        assert.strict.deepEqual([r2.out, r2.lines], ['ready', [['warn', ...notice]]])
    })

    //capture, 擷取本行程之console.error輸出
    let capture = () => {
        let errors = []
        let org = console.error
        console.error = (...args) => {
            errors.push(args)
        }
        let restore = () => {
            console.error = org
        }
        return { errors, restore }
    }

    //session, 起真伺服器與前端, 前端recvData於首次收到同步表資料時停止前端並拋出夾帶資料值與token之錯誤(停止後才拋錯, 走下游之診斷輸出); 回傳{ errors, funCalls }
    async function session({ name, useWaitToken, optClient = {} }) {
        let { errors, restore } = capture()
        let funCalls = []
        let srv = null
        let c = null

        //funLog, 給函數時包一層以記錄每次呼叫, 其餘原樣交給前端
        let funLog = optClient.funLog
        if (typeof funLog === 'function') {
            optClient = {
                ...optClient,
                funLog: (...args) => {
                    funCalls.push(args)
                    return funLog(...args)
                },
            }
        }

        try {
            srv = await startServer({ name, port: pServ })
            c = startClient({
                port: pServ,
                optClient: {
                    useWaitToken,
                    recvData: () => {
                        c.stop()
                        throw new Error(`${TEXT} token=${TOKEN}`)
                    },
                    ...optClient,
                },
            })
            await waitFor(() => {
                return funCalls.length >= 1 || errors.some((v) => v[0] === LABEL)
            }, { msg: '未等到診斷輸出', timeout: 20000 })
            await sleep(300) //再觀察一段時間, 確認不重複輸出
        }
        finally {
            if (c) {
                c.stop()
            }
            restore()
            if (srv) {
                await srv.stop()
            }
        }
        return { errors: errors.filter((v) => v[0] === LABEL), funCalls }
    }

    let nm = 0
    for (let useWaitToken of [false, true]) {

        it(`前端未給logDetail與funLog時, 診斷輸出只含標籤與摘要, 不含錯誤原文與token(useWaitToken=${useWaitToken})`, async function() {
            let r = await session({ name: `diaglog-def-${nm++}`, useWaitToken })
            //JSDoc: 預設false時診斷輸出只含固定標籤與…摘要
            assert.strict.deepEqual(r.errors, [[LABEL, { hook: 'recvData', errType: 'Error' }]])
            let s = inspect(r.errors, { depth: 10 })
            assert.strict.deepEqual([s.includes(TEXT), s.includes(TOKEN)], [false, false])
        })

        it(`前端之logDetail與funLog給了而型別不對時同未給: 建構成功, 診斷輸出寫console且只含標籤與摘要(useWaitToken=${useWaitToken})`, async function() {
            for (let optClient of [{ logDetail: 'true' }, { funLog: 'x' }]) {
                let r = await session({ name: `diaglog-bad-${nm++}`, useWaitToken, optClient })
                //JSDoc: 給了而非布林值(非函數)者視為未給，取預設
                assert.strict.deepEqual([r.errors, r.funCalls], [[[LABEL, { hook: 'recvData', errType: 'Error' }]], []])
            }
        })

        it(`前端給logDetail=true時, 診斷輸出還原為含錯誤原文之完整細節, token遮罩(useWaitToken=${useWaitToken})`, async function() {
            let r = await session({ name: `diaglog-det-${nm++}`, useWaitToken, optClient: { logDetail: true } })
            //JSDoc: logDetail還原為完整細節; 憑證與token無論如何皆遮罩為'***'
            assert.strict.deepEqual(r.errors.length, 1)
            assert.strict.deepEqual(r.errors[0][0], LABEL)
            let s = inspect(r.errors[0].slice(1), { depth: 10 })
            assert.strict.deepEqual([s.includes('raw-error-text-6'), s.includes('u-secret-uid-3'), s.includes(TOKEN), s.includes('token=***')], [true, true, false, true])
        })

        it(`前端給funLog時, 診斷輸出只交給funLog(label, safe, detail)而不寫console, detail含錯誤原文且token遮罩(useWaitToken=${useWaitToken})`, async function() {
            let r = await session({ name: `diaglog-fun-${nm++}`, useWaitToken, optClient: { funLog: () => {} } })
            //JSDoc: 給予時其診斷輸出只交給它而不寫console; label為固定標籤, safe為不含資料值之摘要, detail為完整細節(憑證與token已遮罩為'***')
            assert.strict.deepEqual(r.errors, [])
            assert.strict.deepEqual(r.funCalls.length, 1)
            let [label, safe, detail] = r.funCalls[0]
            assert.strict.deepEqual([label, safe], [LABEL, { hook: 'recvData', errType: 'Error' }])
            let s = inspect(detail, { depth: 10 })
            assert.strict.deepEqual([s.includes('raw-error-text-6'), s.includes('u-secret-uid-3'), s.includes(TOKEN), s.includes('token=***')], [true, true, false, true])
        })

    }

})
