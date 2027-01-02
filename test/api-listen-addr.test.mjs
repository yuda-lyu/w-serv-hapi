import assert from 'node:assert/strict'
import net from 'net'
import { runServ, isListening } from './tools/api-serv.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證綁定之位址
 *
 * 規格來源: WServHapiServer之JSDoc與規則帳本R9
 * - opt.host「未給(undefined或null)時聽全部介面…有給但無效(非字串、空字串、只含空白)時建構即同步拋錯('invalid opt.host: must be a non-blank string')，不會改聽全部介面。位址不存在或不屬於本機者於啟動時才失敗，同埠被占用：ready以該錯誤reject並發出error事件」
 *
 * 以置換net.Server.prototype.listen取得被要求之位址, 實際一律只聽127.0.0.1, 不對外開放
 */
describe('api-listen-addr', function() {

    let port = portOf('api-listen-addr')
    let listen = net.Server.prototype.listen
    let asked = []
    let fail = null

    before(function() {
        net.Server.prototype.listen = function(p, host, ...args) {
            asked.push([p, host])
            if (fail !== null) { //位址不屬於本機者, 由作業系統於監聽時回報
                process.nextTick(() => this.emit('error', fail))
                return this
            }
            return listen.call(this, p, '127.0.0.1', ...args)
        }
    })

    after(function() {
        net.Server.prototype.listen = listen
    })

    beforeEach(function() {
        asked = []
        fail = null
    })

    it('未給、undefined、null: 不指定位址, 即聽全部介面', async function() {
        for (let [i, opt] of [{}, { host: undefined }, { host: null }].entries()) {
            asked = []
            let r = await runServ(`listen-none-${i}`, port, opt, () => isListening(port))
            assert.deepEqual([r.err, r.out, r.events, asked], [null, true, [], [[port, null]]], String(i)) //hapi以null交給net.Server, 即聽全部介面
        }
    })

    it('有給有效之字串: 原樣交給hapi', async function() {
        for (let [i, host] of ['127.0.0.1', '0.0.0.0', '::', 'localhost'].entries()) {
            asked = []
            let r = await runServ(`listen-given-${i}`, port, { host }, () => isListening(port))
            assert.deepEqual([r.err, r.out, r.events, asked], [null, true, [], [[port, host]]], host)
        }
    })

    it('有給而無效: 建構即同步拋錯, 訊息不含所給之值, 不建立任何檔案、不監聽、無輸出', async function() {
        for (let [i, host] of ['', ' ', '\t\n', '\u3000', 0, 127, true, false, [], ['127.0.0.1'], {}, () => '127.0.0.1', Symbol('x')].entries()) {
            let r = await runServ(`listen-bad-${i}`, port, { host })
            assert.deepEqual([r.err && r.err.message, r.files, r.lines, asked], ['invalid opt.host: must be a non-blank string', [], [], []], String(i))
        }
    })

    it('位址不屬於本機: 建構不拋錯, ready以該錯誤reject並發出恰一則error事件', async function() {
        fail = Object.assign(new Error('listen EADDRNOTAVAIL'), { code: 'EADDRNOTAVAIL' })
        let seen = []
        let pm = runServ('listen-other', port, { host: '192.0.2.1' }, null, {
            early: ({ wsrv }) => {
                wsrv.on('error', (err) => {
                    seen.push(err.code)
                })
            },
        })
        await assert.rejects(pm, { code: 'EADDRNOTAVAIL' })
        assert.deepEqual([asked, seen], [[[port, '192.0.2.1']], ['EADDRNOTAVAIL']])
    })

})
