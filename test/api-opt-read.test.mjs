import assert from 'node:assert/strict'
import fs from 'fs'
import { inspect } from 'util'
import evem from 'wsemi/src/evem.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import WServHapiClient from '../src/WServHapiClient.mjs'
import { captureConsole, runServ, isListening, httpReq } from './tools/api-serv.mjs'
import { waitFor, startServer } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf, reserved } = wPorts


/**
 * 驗證兩端選項之讀取: 每鍵只讀一次、給錯者取預設或拒絕、opt.debug之提示、opt本身之檢查、未設驗證之提示
 *
 * 規格來源: WServHapiServer與WServHapiClient之JSDoc, 規則帳本R1、R9、R10、R17、R21
 * - opt「須為一般物件，給了類別實例、陣列、字串、函數等時拋錯('invalid opt: must be a readable object')，各選項只於建構時讀取一次」
 * - logDetail、funLog、genTag、onTrace與前端四個選用回調: 給了而型別不對者取預設, opt.debug為true時提示
 * - opt.verifyConn「未給(undefined或null，含鍵名拼錯者)時全部放行，並於建構完成時提示一則…有給但非函數(含async function*)時建構即同步拋錯」
 * - opt.checkTimeoutMs「無效時取預設，opt.debug為true時提示，預設10000」
 */
describe('api-opt-read', function() {

    //port, 伺服端各案依序共用
    let port = portOf('api-opt-read', 0)

    let S = 'w-serv-hapi WServHapiServer'
    let C = 'w-serv-hapi WServHapiClient'
    let SECRET = 'secret-of-user-5'
    let NOTICE = '[w-serv-hapi] no verification is set, anyone who can connect can use this service; set opt.verifyConn to require it'

    async function* agen() {}

    //各類選項之無效值
    let badLogDetail = ['true', 1, 0, '', {}, [], Object(true)]
    let badFunLog = ['fn', 1, {}, [], true]
    let badCallback = ['x', 1, {}, [], true, agen]

    //HOOKS, 前端之選用回調
    let HOOKS = ['getRefreshState', 'getRefreshTable', 'getBeforeUpdateTableTags', 'getAfterUpdateTableTags']

    //DESC, 各鍵提示中之說明與預設
    let DESC = {
        logDetail: ['a boolean', 'false'],
        funLog: ['a function', 'none'],
        genTag: ['a function', 'the built-in random tag generator'],
        onTrace: ['a function', 'none'],
        port: ['an integer from 1 to 65535', String(reserved.packageDefault)],
        apis: ['an array', '[]'],
        checkTimeoutMs: ['an integer from 1 to 2147483647', '10000'],
        tokenTimeoutMs: ['an integer from 1 to 2147483647', '10000'],
        useShowLog: ['a boolean', 'true'],
        useWaitToken: ['a boolean', 'false'],
        ...Object.fromEntries(HOOKS.map((k) => [k, ['a function', 'none']])),
    }

    //noticeOf, 某鍵之提示(全文與第2引數)
    let noticeOf = (fn, key, reason = 'invalid') => {
        return [`[${fn}] invalid opt.${key}: must be ${DESC[key][0]}, using default ${DESC[key][1]}`, { fn, reason, key }]
    }

    //withGetter, 於設定物件加上存取器, 不展開
    let withGetter = (opt, key, get) => {
        Object.defineProperty(opt, key, { get, enumerable: true, configurable: true })
        return opt
    }
    let thrower = () => {
        throw new Error(SECRET)
    }

    //onceValid, 第1次讀取得v, 其後得無效值之存取器
    let onceValid = (v) => {
        let n = 0
        return () => {
            n += 1
            return n === 1 ? v : 'x'
        }
    }

    //isNotice, 是否為選項之提示(本套件或下層)
    let isNotice = (line) => {
        return /invalid opt/.test(String(line[1]))
    }

    let hits = null //記錄funLog之呼叫
    beforeEach(function() {
        getOptReader.resetWarned()
        hits = []
    })
    let funLog = (...args) => {
        hits.push(args)
    }

    //errClient, errServer, 建構時同步拋出之訊息; 未拋錯為null
    let clearOf = (cli) => {
        cli.clearBroadcast()
        cli.clearSync()
    }
    let errClient = (opt) => {
        let cli = null
        try {
            cli = new WServHapiClient(opt)
        }
        catch (err) {
            return err.message
        }
        cli.on('error', () => {})
        clearOf(cli)
        return null
    }
    let errServer = async (name, opt) => {
        let r = await runServ(name, port, opt)
        return r.err && r.err.message
    }

    let baseClient = (extra = {}) => {
        return { url: `http://localhost:${reserved.closed}`, useShowLog: false, retryMain: 0, ...extra }
    }

    //runClient, 起前端(useWaitToken=true而getToken拋錯, 不連線, 不掛error監聽)觀察其診斷輸出; 回傳全部console輸出
    let runClient = async (tune) => {
        let { lines, restore } = captureConsole()
        let cli = null
        let nToken = 0
        try {
            let opt = baseClient({
                useWaitToken: true,
                getToken: () => {
                    nToken += 1
                    throw new Error(SECRET)
                },
            })
            cli = new WServHapiClient(tune(opt))
            await waitFor(() => nToken > 0 && lines.length + hits.length > 0, { interval: 5, msg: '前端沒有診斷輸出' })
        }
        finally {
            if (cli) {
                clearOf(cli)
            }
            restore()
        }
        return lines
    }
    let lineClient = ['error', '[w-serv-hapi] error', { from: 'getToken', errType: 'Error' }]

    //runEmit, 起伺服器(不掛error監聽)由下層事件物件發出一則error觀察其診斷輸出; 回傳全部console輸出
    let runEmit = async (name, opt) => {
        let r = await runServ(name, port, opt, async ({ wsrv, lines }) => {
            let inst = await wsrv.getInstWConverServer()
            inst.emit('error', new Error(SECRET))
            return [...lines]
        }, { listener: false })
        assert.equal(r.err, null)
        return r.out
    }
    let lineServer = ['error', '[w-serv-hapi] error', { from: 'downstream', errType: 'Error' }]

    //optTables, 開啟資料通道所需之設定
    let optTables = () => {
        return {
            useDbOrm: true,
            kpOrm: { tabA: evem() },
            operOrm: async () => [],
            authorizeExec: () => true,
            tableNamesExec: ['tabA'],
            methodsExec: ['select'],
            tableNamesSync: ['tabA'],
        }
    }

    describe('給錯型別之診斷鍵、genTag與選用回調取預設', function() {

        it('前端: 各無效值皆建構成功(兩種useWaitToken); 未給debug、debug為\'true\'或1時不提示', async function() {
            let rs = []
            let { lines, restore } = captureConsole()
            try {
                for (let useWaitToken of [true, false]) {
                    for (let debug of [undefined, 'true', 1]) {
                        for (let [keys, vs] of [[['logDetail'], badLogDetail], [['funLog'], badFunLog], [[...HOOKS, 'onTrace'], badCallback]]) {
                            for (let key of keys) {
                                for (let v of vs) {
                                    let m = errClient(baseClient({ useWaitToken, debug, getToken: () => '', [key]: v }))
                                    if (m !== null) {
                                        rs.push([useWaitToken, debug, key, v, m])
                                    }
                                }
                            }
                        }
                    }
                }
            }
            finally {
                restore()
            }
            assert.deepEqual([rs, lines.filter(isNotice)], [[], []])
        })

        it('useShowLog: 未給與給錯型別者印出資訊行, 給false者不印', async function() {
            let rs = []
            for (let v of [undefined, 'false', false]) {
                let { lines, restore } = captureConsole()
                try {
                    let m = errClient(baseClient({ useWaitToken: true, getToken: () => '', useShowLog: v }))
                    rs.push(['C', v, m, [...lines]])
                }
                finally {
                    restore()
                }
                let r = await runServ('opt-showlog', port, { useShowLog: v }, ({ server }) => server.info.uri)
                rs.push(['S', v, r.err, r.lines.map((l) => [l[0], l[1].replace(r.out, '<uri>')])])
            }
            let infoC = [['log', 'waiting token...']]
            let infoS = [['log', 'Server running at: <uri>']]
            assert.deepEqual(rs, [
                ['C', undefined, null, infoC], ['S', undefined, null, infoS],
                ['C', 'false', null, infoC], ['S', 'false', null, infoS],
                ['C', false, null, []], ['S', false, null, []],
            ])
        })

        it('前端: logDetail與funLog之各無效值, 實際輸出為預設(寫console且只含摘要)', async function() {
            for (let [key, vs] of [['logDetail', badLogDetail], ['funLog', badFunLog]]) {
                for (let v of vs) {
                    let lines = await runClient((opt) => Object.assign(opt, { [key]: v }))
                    assert.deepEqual([key, v, lines], [key, v, [lineClient]])
                }
            }
        })

        it('伺服端: logDetail與funLog之各無效值, 建構成功而實際輸出為預設, 未給debug時不提示', async function() {
            for (let [key, vs] of [['logDetail', badLogDetail], ['funLog', badFunLog]]) {
                for (let v of vs) {
                    assert.deepEqual([key, v, await runEmit('opt-diag', { [key]: v })], [key, v, [lineServer]])
                }
            }
        })

        it('伺服端: genTag之各無效值改用內建產生器(時間戳檔內為非空字串); onTrace之各無效值不影響啟動; 皆不提示', async function() {
            for (let v of badCallback) {
                let r = await runServ('opt-gentag', port, { ...optTables(), genTag: v }, async ({ fd }) => {
                    let fp = `${fd}/tableTags.json`
                    await waitFor(() => fs.existsSync(fp), { interval: 10, msg: '未寫入時間戳檔' })
                    let o = JSON.parse(fs.readFileSync(fp, 'utf8'))
                    return [Object.keys(o), typeof o.tabA, o.tabA.length > 0]
                })
                assert.deepEqual([v, r.err, r.out, r.events, r.lines], [v, null, [['tabA'], 'string', true], [], []])
                let r2 = await runServ('opt-ontrace', port, { onTrace: v }, () => 'ready')
                assert.deepEqual([v, r2.err, r2.out, r2.events, r2.lines], [v, null, 'ready', [], []])
            }
        })

        it('存取器拋錯者亦取預設, 輸出與事件不含使用端之原文', async function() {
            for (let key of ['logDetail', 'funLog', ...HOOKS, 'onTrace']) {
                let lines = await runClient((opt) => withGetter(opt, key, thrower))
                assert.deepEqual([key, lines], [key, [lineClient]])
            }
            for (let key of ['logDetail', 'funLog', 'genTag', 'onTrace']) {
                let lines = await runEmit('opt-throw', (base) => withGetter({ ...base }, key, thrower))
                assert.deepEqual([key, lines], [key, [lineServer]])
                let r = await runServ('opt-throw-listen', port, (base) => withGetter({ ...base }, key, thrower), () => 'ready')
                assert.deepEqual([key, r.out, r.events, r.lines], [key, 'ready', [], []])
            }
        })

    })

    describe('opt.debug之提示', function() {

        //cases, 各鍵之無效值
        let cases = [
            ['C', 'logDetail', 'true'], ['C', 'funLog', 'fn'], ['C', 'onTrace', 'x'], ['C', 'useShowLog', 'false'],
            ['C', 'tokenTimeoutMs', 0],
            ...HOOKS.map((k) => ['C', k, agen]),
            ['S', 'logDetail', 'true'], ['S', 'funLog', 'fn'], ['S', 'genTag', 'x'], ['S', 'onTrace', agen],
            ['S', 'port', '0x10'], ['S', 'apis', 'x'], ['S', 'useShowLog', 'false'], ['S', 'checkTimeoutMs', 'x'],
        ]

        //notices, 以某端建構而取得(出口console, 出口funLog); 伺服端於讀完選項後由下層拒絕建構, 使無效之port不致占用預設port
        let notices = async (side, extra) => {
            getOptReader.resetWarned()
            hits = []
            if (side === 'C') {
                let { lines, restore } = captureConsole()
                try {
                    let n = 0
                    let opt = baseClient({
                        useWaitToken: true,
                        getToken: () => {
                            n += 1
                            return 'token-1'
                        },
                    })
                    let cli = new WServHapiClient(extra(opt))
                    cli.on('error', () => {})
                    //取得token後才建立資料同步, 其後不得有下層之重複提示
                    await waitFor(() => n > 0 && typeof cli.updateTableTags === 'function', { interval: 5, msg: '未建立資料同步' })
                    clearOf(cli)
                }
                finally {
                    restore()
                }
                return [lines.filter(isNotice), hits.filter((v) => isNotice(['', ...v]))]
            }
            let r = await runServ('opt-notice', port, (base) => extra({ ...base, getUserIdByToken: 'x' }))
            assert.deepEqual(r.err.message, 'invalid opt.getUserIdByToken: must be a function')
            return [r.lines.filter(isNotice), hits.filter((v) => isNotice(['', ...v]))]
        }

        it('給錯型別: 各鍵恰提示一則, 無funLog者走console.warn, 有效之funLog只交給它; 下層不重複提示', async function() {
            for (let [side, key, v] of cases) {
                let [msg, info] = noticeOf(side === 'C' ? C : S, key)
                assert.deepEqual([side, key, await notices(side, (o) => Object.assign(o, { debug: true, [key]: v }))], [side, key, [[['warn', msg]], []]])
                if (key !== 'funLog') {
                    assert.deepEqual([side, key, await notices(side, (o) => Object.assign(o, { debug: true, funLog, [key]: v }))], [side, key, [[], [[msg, info]]]])
                }
                assert.deepEqual([side, key, await notices(side, (o) => Object.assign(o, { [key]: v }))], [side, key, [[], []]])
            }
        })

        it('存取器拋錯: 取預設之各鍵恰提示一則而reason為unreadable, 不含使用端之原文', async function() {
            for (let [side, key] of cases.filter((v) => v[1] !== 'apis')) { //apis讀取拋錯者拒絕, 見下方opt.apis之案
                let [msg, info] = noticeOf(side === 'C' ? C : S, key, 'unreadable')
                assert.deepEqual([side, key, await notices(side, (o) => withGetter(Object.assign(o, { debug: true }), key, thrower))], [side, key, [[['warn', msg]], []]])
                if (key !== 'funLog') {
                    assert.deepEqual([side, key, await notices(side, (o) => withGetter(Object.assign(o, { debug: true, funLog }), key, thrower))], [side, key, [[], [[msg, info]]]])
                }
            }
        })

        it('前端useWaitToken給錯: 視為不等待, 提示一則', async function() {
            for (let v of ['true', 1, {}]) {
                getOptReader.resetWarned()
                hits = []
                let cli = new WServHapiClient(baseClient({ debug: true, funLog, useWaitToken: v }))
                cli.on('error', () => {})
                let started = typeof cli.updateTableTags === 'function' //不等待者於建構時即建立資料同步
                clearOf(cli)
                assert.deepEqual([v, started, hits.filter((x) => isNotice(['', ...x]))], [v, true, [noticeOf(C, 'useWaitToken')]])
            }
        })

        it('checkTimeoutMs之邊界: 0、負值、小數、超過計時器上限、字串、物件皆取預設並提示; 數字字串與兩端點照用', async function() {
            for (let v of [0, -1, 1.5, 2147483648, 'x', {}]) {
                assert.deepEqual([v, await notices('S', (o) => Object.assign(o, { debug: true, funLog, checkTimeoutMs: v }))], [v, [[], [noticeOf(S, 'checkTimeoutMs')]]])
            }
            for (let v of ['500', 1, 2147483647]) {
                assert.deepEqual([v, await notices('S', (o) => Object.assign(o, { debug: true, funLog, checkTimeoutMs: v }))], [v, [[], []]])
            }
        })

    })

    describe('opt本身與讀取次數', function() {

        class Cfg {
            constructor(o) {
                Object.assign(this, o)
            }
        }
        let revoked = () => {
            let p = Proxy.revocable({}, {})
            p.revoke()
            return p.proxy
        }

        it('opt給了而不是一般物件者拒絕; 前端之undefined、null、{}與無原型物件照常, 伺服端之無原型物件照常', async function() {
            let msg = 'invalid opt: must be a readable object'
            let bads = [['字串', 'x'], ['數值', 123], ['布林', true], ['陣列', []], ['函數', () => {}], ['類別實例', new Cfg({})], ['已撤銷之Proxy', revoked()]]
            for (let [name, v] of bads) {
                assert.deepEqual([name, errClient(v), await errServer('opt-self', () => v)], [name, msg, msg])
            }
            assert.deepEqual([undefined, null, {}, Object.create(null)].map(errClient), [null, null, null, null])
            let r = await runServ('opt-self-null', port, (base) => Object.assign(Object.create(null), base), () => 'ready')
            assert.deepEqual([r.err, r.out], [null, 'ready'])
        })

        //countOf, 將設定之每一鍵改為計數存取器
        let countOf = (o) => {
            let ns = {}
            let opt = {}
            for (let k of Object.keys(o)) {
                ns[k] = 0
                withGetter(opt, k, () => {
                    ns[k] += 1
                    return o[k]
                })
            }
            return { ns, opt }
        }

        //namesOf, 某端JSDoc所載之全部選項, 使新增之選項自動納入
        let namesOf = (fn) => {
            let c = fs.readFileSync(`./src/${fn}.mjs`, 'utf8')
            let ns = [...c.matchAll(/@param \{[^}]+\} \[?opt\.(\w+)/g)].map((m) => m[1])
            assert.equal(ns.length > 15, true, '未能自JSDoc取得選項, 解析規則可能已失效')
            return ns
        }

        it('兩端: 全部選項(含轉交下層者、debug與一個未知鍵)各恰讀取一次', async function() {
            let fill = (fn, o) => {
                return { ...Object.fromEntries([...namesOf(fn), 'debug', 'unknownKey'].map((k) => [k, undefined])), ...o }
            }
            let once = (o) => {
                return Object.fromEntries(Object.keys(o).map((k) => [k, 1]))
            }
            let nsS = null
            let r = await runServ('opt-count', port, (base) => {
                let c = countOf(fill('WServHapiServer', { ...base, ...optTables(), debug: true, funLog, logDetail: true, genTag: () => 'tag-1' }))
                nsS = c.ns
                return c.opt
            }, async () => {
                await httpReq(port, { method: 'POST', path: '/api/main', body: 'x' })
            })
            assert.equal(r.err, null)
            assert.deepEqual(nsS, once(nsS))
            for (let useWaitToken of [false, true]) {
                let c = countOf(fill('WServHapiClient', baseClient({ useWaitToken, getToken: () => 'token-1', debug: true, funLog, logDetail: true })))
                let cli = new WServHapiClient(c.opt)
                cli.on('error', () => {})
                try {
                    await waitFor(() => typeof cli.updateTableTags === 'function', { interval: 5, msg: '未建立資料同步' })
                }
                finally {
                    clearOf(cli)
                }
                assert.deepEqual([useWaitToken, c.ns], [useWaitToken, once(c.ns)])
            }
        })

        //規格: 診斷鍵只用於輸出提示, 不得影響業務鍵之讀取, 故晚於本套件自讀之全部業務鍵(R17)
        it('兩端: 診斷鍵(logDetail、funLog、debug)於本套件自讀之其餘各鍵之後才讀取', async function() {
            let diagKeys = ['logDetail', 'funLog', 'debug']
            //orderOf, 將設定之每一鍵改為記錄讀取先後之存取器
            let orderOf = (o) => {
                let ks = []
                let opt = {}
                for (let k of Object.keys(o)) {
                    withGetter(opt, k, () => {
                        ks.push(k)
                        return o[k]
                    })
                }
                return { ks, opt }
            }
            //own, 本套件自讀之鍵; 其餘交w-serv-webdata者不在此限
            let ownS = ['port', 'host', 'corsOrigins', 'useInert', 'pathStaticFiles', 'apis', 'verifyConn', 'checkTimeoutMs', 'apiName', 'pathUploadTemp', 'tokenType', 'sizeSlice', 'sizeMsg', 'maxNodes', 'maxConns', 'maxSizeUpload', 'delayForSlice', 'genTag', 'useShowLog', 'onTrace']
            let ownC = ['url', 'apiName', 'useWaitToken', 'getToken', 'tokenTimeoutMs', 'tokenType', 'sizeSlice', 'timeout', 'retryMain', 'retryUpload', 'retryDownload', 'getServerMethods', 'recvData', 'getRefreshState', 'getRefreshTable', 'getBeforeUpdateTableTags', 'getAfterUpdateTableTags', 'useShowLog', 'onTrace']
            let fill = (own, o) => {
                return { ...Object.fromEntries([...diagKeys, ...own].map((k) => [k, undefined])), ...o }
            }
            let ksS = null
            let r = await runServ('opt-order', port, (base) => {
                let c = orderOf(fill(ownS, { ...base, debug: true, funLog, logDetail: true }))
                ksS = c.ks
                return c.opt
            }, () => 'ready')
            assert.deepEqual([r.err, r.out], [null, 'ready'])
            let c = orderOf(fill(ownC, baseClient({ debug: true, funLog, logDetail: true })))
            clearOf(new WServHapiClient(c.opt))
            for (let [ks, own] of [[ksS, ownS], [c.ks, ownC]]) {
                let used = ks.filter((k) => own.includes(k) || diagKeys.includes(k))
                assert.deepEqual([used.slice(0, own.length).sort(), used.slice(own.length)], [[...own].sort(), diagKeys])
            }
        })

        it('第1次有效而其後無效之存取器: 實際使用者為第1次之值', async function() {
            //logDetail、funLog(兩端)
            let l1 = await runClient((opt) => withGetter(opt, 'logDetail', onceValid(true)))
            assert.deepEqual([l1.length, l1[0][1], l1[0][2] instanceof Error, l1[0][2].message], [1, '[w-serv-hapi] error', true, SECRET])
            let l2 = await runClient((opt) => withGetter(opt, 'funLog', onceValid(funLog)))
            assert.deepEqual([l2, hits.map((v) => v[1])], [[], [{ from: 'getToken', errType: 'Error' }]])
            let l3 = await runEmit('opt-once-detail', (base) => withGetter({ ...base }, 'logDetail', onceValid(true)))
            assert.deepEqual([l3.length, l3[0][1], l3[0][2].message], [1, '[w-serv-hapi] error', SECRET])
            hits = []
            let l4 = await runEmit('opt-once-funlog', (base) => withGetter({ ...base }, 'funLog', onceValid(funLog)))
            assert.deepEqual([l4, hits.map((v) => v[1])], [[], [{ from: 'downstream', errType: 'Error' }]])

            //verifyConn
            let types = []
            let verifyConn = ({ apiType }) => {
                types.push(apiType)
                return true
            }
            let r = await runServ('opt-once-verify', port, (base) => {
                return withGetter({ ...base, apis: [{ method: 'GET', path: '/a', gate: 'login', handler: () => 'x' }] }, 'verifyConn', onceValid(verifyConn))
            }, async () => {
                let a = await httpReq(port, { path: '/a' })
                let m = await httpReq(port, { method: 'POST', path: '/api/main', body: 'x' })
                return [a.status, m.headers['return-msg']]
            })
            assert.deepEqual([r.err, r.out, types], [null, [200, 'invalid request packet'], ['apis', 'main']])

            //recvData
            let recvs = []
            let srv = await startServer({ name: 'opt-once-recv', port, seed: { tabA: [{ id: 'id-a', v: 1 }] } })
            let cli = null
            try {
                cli = new WServHapiClient(withGetter(baseClient({ url: `http://localhost:${port}` }), 'recvData', onceValid((v) => {
                    recvs.push(v.tableName)
                })))
                cli.on('error', () => {})
                await waitFor(() => recvs.length > 0, { interval: 20, msg: 'recvData未收到資料' })
                assert.deepEqual(recvs, ['tabA'])
            }
            finally {
                if (cli) {
                    clearOf(cli)
                }
                await srv.stop()
            }
        })

        it('opt.apis: 建構後增減元素、改寫gate、handler、options皆不影響已註冊者; 副本至第6層, 更深者沿用原物件; options.bind保留原參照', async function() {
            let bind = { v: 1 }
            let app = { n: 1, a4: { a5: { a6: { v: 1, a7: { v: 1 } } } } } //路由為第1層, options為第2層, app為第3層
            app.self = app //自我參照者亦可
            let route = {
                method: 'POST',
                path: '/a',
                gate: 'login',
                handler: function(req) {
                    let { n, a4: { a5: { a6 } } } = req.route.settings.app
                    return { v: this.v, same: this === bind, app: [n, a6.v, a6.a7.v], size: req.payload.x.length }
                },
                options: { bind, app, payload: { maxBytes: 100 } },
            }
            let apis = [route, { method: 'GET', path: '/keep', gate: 'login', handler: () => 'keep' }]
            let r = await runServ('opt-apis-snap', port, { apis, verifyConn: ({ authorization }) => authorization === 'ok' }, async () => {
                let post = (n, authorization) => httpReq(port, { method: 'POST', path: '/a', headers: { 'content-type': 'application/json', authorization }, body: JSON.stringify({ x: 'a'.repeat(n) }) })
                return [
                    (await post(5, 'no')).status, //gate仍為login
                    (await post(500, 'ok')).status, //maxBytes仍為100
                    JSON.parse((await post(5, 'ok')).body),
                    (await httpReq(port, { path: '/keep', headers: { authorization: 'ok' } })).status, //自陣列移除者仍在
                    (await httpReq(port, { path: '/added' })).status, //建構後加入者不註冊
                ]
            }, {
                early: () => {
                    route.gate = 'public'
                    route.handler = () => 'changed'
                    route.options.payload.maxBytes = 1e6
                    bind.v = 2
                    app.n = 9
                    app.a4.a5.a6.v = 9
                    app.a4.a5.a6.a7.v = 9
                    apis.splice(1, 1, { method: 'GET', path: '/added', gate: 'public', handler: () => 'added' })
                },
            })
            assert.deepEqual([r.err, r.out], [null, [401, 413, { v: 2, same: true, app: [1, 1, 9], size: 5 }, 200, 404]])
        })

        it('opt.apis之路由其各鍵(含options內者)恰讀一次; 讀取拋錯者拒絕而不含使用端之原文, 不留資源', async function() {
            let n = { gate: 0, maxBytes: 0 }
            let payload = Object.defineProperty({}, 'maxBytes', {
                enumerable: true,
                get: () => {
                    n.maxBytes++
                    return 100
                },
            })
            let route = Object.defineProperty({ method: 'POST', path: '/a', options: { payload }, handler: () => 'x' }, 'gate', {
                enumerable: true,
                get: () => (n.gate++ === 0 ? 'login' : 'public'),
            })
            let r = await runServ('opt-apis-once', port, { apis: [route], verifyConn: () => false }, async () => {
                return (await httpReq(port, { method: 'POST', path: '/a', body: '{}' })).status
            })
            assert.deepEqual([r.err, r.out, n], [null, 401, { gate: 1, maxBytes: 1 }])
            for (let make of [
                () => withGetter({ method: 'GET', path: '/a', handler: () => 'x' }, 'gate', thrower),
                () => ({ method: 'GET', path: '/a', gate: 'public', handler: () => 'x', options: withGetter({}, 'payload', thrower) }),
            ]) {
                let t = await runServ('opt-apis-throw', port, { apis: [make()] })
                assert.deepEqual([t.err && t.err.message, t.files, t.lines], ['invalid opt.apis: must be a readable value', [], []])
            }
        })

        //規格: opt.apis「讀取即拋錯者拋出'invalid opt.apis: must be a readable value'」, 「給了而非陣列者取預設，opt.debug為true時提示」
        it('opt.apis本身或其元素讀取拋錯者拒絕而不含使用端之原文, 不提示且不留資源; 給了而非陣列者照舊取[]', async function() {
            for (let make of [
                (base) => withGetter({ ...base }, 'apis', thrower),
                (base) => withGetter({ ...base, debug: true }, 'apis', thrower),
                (base) => ({ ...base, apis: withGetter([], 0, thrower) }),
            ]) {
                let t = await runServ('opt-apis-unreadable', port, make)
                assert.deepEqual([t.err && t.err.message, t.files, t.lines], ['invalid opt.apis: must be a readable value', [], []])
                assert.equal(inspect(t.err, { depth: 8, showHidden: true }).includes(SECRET), false)
            }
            for (let v of ['x', {}, 0, false, null]) {
                let t = await runServ('opt-apis-default', port, { apis: v }, () => 'ready')
                assert.deepEqual([v, t.err, t.out, t.events, t.lines], [v, null, 'ready', [], []])
            }
        })

        it('轉交w-conver-hapi之鍵其存取器拋錯者拒絕, 伺服端不建立資料夾; 轉交w-serv-webdata者由其拒絕, 皆不含使用端之原文', async function() {
            for (let key of ['apiName', 'pathUploadTemp', 'tokenType', 'sizeSlice', 'sizeMsg', 'maxNodes', 'maxConns', 'maxSizeUpload', 'delayForSlice']) {
                let r = await runServ('opt-conver', port, (base) => withGetter({ ...base }, key, thrower))
                assert.deepEqual([key, r.err && r.err.message, r.files, r.lines], [key, `invalid opt.${key}: must be a readable value`, [], []])
            }
            for (let key of ['url', 'apiName', 'tokenType', 'sizeSlice', 'timeout', 'retryMain', 'retryUpload', 'retryDownload']) {
                assert.deepEqual([key, errClient(withGetter(baseClient(), key, thrower))], [key, `invalid opt.${key}: must be a readable value`])
            }
            let r = await runServ('opt-webdata', port, (base) => withGetter({ ...base, ...optTables() }, 'operOrm', thrower))
            assert.deepEqual([r.err && r.err.message, inspect(r.lines).includes(SECRET)], ['invalid opt.operOrm: must be a function when opt.useDbOrm is true', false])
        })

    })

    describe('陣列類選項之元素', function() {

        //規格: 各陣列類選項之元素無效(含空位)者建構即同步拋錯並指出第幾項, 不拋JavaScript自身之TypeError
        it('伺服端: 各陣列類選項含空位、null者皆拒絕並指出第幾項, 不綁定port', async function() {
            let route = { method: 'GET', path: '/a', gate: 'public', handler: () => 'x' }
            let valid = {
                corsOrigins: 'http://a.example',
                apis: route,
                tableNamesExec: 'tabA',
                methodsExec: 'select',
                tableNamesSync: 'tabA',
                sysFuncsPublic: '[sys:polling]',
            }
            for (let [key, v] of Object.entries(valid)) {
                let holed = [v]
                holed[2] = v
                for (let [name, arr] of [['空位', holed], ['null', [v, null]]]) {
                    let r = await runServ('opt-array-item', port, (base) => ({ ...base, ...optTables(), [key]: arr }))
                    let name1 = key === 'apis' ? 'route: invalid defs[1]: must be ' : `invalid opt.${key}[1]: must be `
                    let msg = r.err === null ? null : r.err.message
                    assert.deepEqual([key, name, String(msg).slice(0, name1.length)], [key, name, name1])
                }
            }
            assert.equal(await isListening(port), false)
        })

    })

    describe('前端選用回調為async function*', function() {

        it('四個選用回調皆不被呼叫, recvData照常收到資料, 無error事件', async function() {
            let nCalled = 0
            let mk = () => {
                return new Proxy(agen, {
                    apply: (f, that, args) => {
                        nCalled += 1
                        return Reflect.apply(f, that, args)
                    },
                })
            }
            let recvs = []
            let errors = []
            let srv = await startServer({ name: 'opt-agen', port, seed: { tabA: [{ id: 'id-a', v: 1 }] } })
            let cli = null
            try {
                cli = new WServHapiClient(baseClient({
                    url: `http://localhost:${port}`,
                    ...Object.fromEntries(HOOKS.map((k) => [k, mk()])),
                    recvData: (v) => {
                        recvs.push(v.tableName)
                    },
                }))
                cli.on('error', (err) => {
                    errors.push(err)
                })
                await waitFor(() => recvs.length > 0, { interval: 20, msg: 'recvData未收到資料' })
                assert.deepEqual([recvs, nCalled, errors, srv.errors], [['tabA'], 0, [], []])
            }
            finally {
                if (cli) {
                    clearOf(cli)
                }
                await srv.stop()
            }
        })

    })

    describe('verifyConn', function() {

        let info = { fn: 'w-serv-hapi', reason: 'noVerifyConn' }

        it('未給、null、鍵名拼錯: 啟動時提示恰一則而通訊路由與login皆放行; 有funLog者只交給它', async function() {
            let apis = [{ method: 'GET', path: '/a', gate: 'login', handler: () => 'x' }]
            for (let extra of [{ verifyConn: undefined }, { verifyConn: null }, { verifyConn: undefined, verifyconn: () => false }]) {
                hits = []
                let run = (opt) => {
                    return runServ('verify-none', port, { apis, ...extra, ...opt }, async () => {
                        let a = await httpReq(port, { path: '/a' })
                        let m = await httpReq(port, { method: 'POST', path: '/api/ulctr', body: 'x' }) //通過驗證後才讀本體, 故得解析失敗而非permission denied
                        return [a.status, m.headers['return-msg']]
                    })
                }
                let r1 = await run({})
                assert.deepEqual([r1.out, r1.lines, r1.events], [[200, 'invalid request packet'], [['warn', NOTICE, info]], ['invalid request packet for apiUploadCheck: body is not a valid JSON text']])
                let r2 = await run({ funLog })
                assert.deepEqual([r2.out, r2.lines, hits], [[200, 'invalid request packet'], [], [[NOTICE, info]]])
            }
        })

        it('給函數者不提示; 建構拋錯者不提示', async function() {
            let r1 = await runServ('verify-given', port, { verifyConn: () => true }, () => 'ready')
            assert.deepEqual([r1.out, r1.lines], ['ready', []])
            let r2 = await runServ('verify-ctor-throw', port, { verifyConn: undefined, getUserIdByToken: 'x' })
            assert.deepEqual([r2.err.message, r2.lines], ['invalid opt.getUserIdByToken: must be a function', []])
        })

        it('有給但非函數(含async function*)者建構即同步拋錯, 不留資源、不綁定port', async function() {
            for (let v of ['yes', false, {}, agen]) {
                let r = await runServ('verify-invalid', port, { verifyConn: v })
                assert.deepEqual([v, r.err && r.err.message, r.files, r.lines, await isListening(port)], [v, 'invalid opt.verifyConn: must be a function', [], [], false])
            }
        })

    })

})
