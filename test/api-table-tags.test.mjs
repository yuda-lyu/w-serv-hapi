import assert from 'assert'
import fs from 'fs'
import { runServ, isListening } from './tools/api-serv.mjs'
import { waitFor, startServer } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證各資料表時間戳檔案之落點
 *
 * 規格來源: WServHapiServer之opt.fpTableTags「輸入儲存各資料表時間戳檔案路徑串…舊名fnTableTags已移除，有給(非undefined、null)時建構即同步拋錯('invalid opt.fnTableTags: removed, use opt.fpTableTags')」
 * 其值須轉交w-serv-webdata(其只讀fpTableTags)方能生效
 */
describe('api-table-tags', function() {

    it('fpTableTags所指定之路徑應為時間戳落檔位置', async function() {
        let srv = await startServer({
            name: 'table-tags-fp',
            port: portOf('api-table-tags', 0),
            seed: {
                tabA: [{ id: 'id-tabA-peter', name: 'peter', value: 123 }],
            },
        })
        try {

            //時間戳應落於指定路徑
            let fp = `${srv.fd}/tableTags.json`
            await waitFor(() => {
                return fs.existsSync(fp)
            }, { msg: `tableTags file[${fp}] not found` })

            //內容應為各同步資料表之時間戳
            let o = JSON.parse(fs.readFileSync(fp, 'utf8'))
            assert.strict.deepEqual(Object.keys(o), ['tabA'])
            assert.strict.deepEqual(o.tabA, 'tag-1')

        }
        finally {
            await srv.stop()
        }
    })

    it('已移除之舊名fnTableTags單獨給、與有效或無效之fpTableTags同時給, 皆建構即同步拋錯而不留資源', async function() {
        let port = portOf('api-table-tags', 1)
        for (let extra of [{ fpTableTags: undefined }, {}, { fpTableTags: 123 }]) {
            let r = await runServ('table-tags-fn', port, { ...extra, fnTableTags: './test/_tmp/table-tags-fn/legacy.json' })
            assert.strict.deepEqual([r.err && r.err.message, r.files, await isListening(port)], ['invalid opt.fnTableTags: removed, use opt.fpTableTags', [], false])
        }
    })

    it('舊名fnTableTags為undefined或null時視為未給, 不拋錯', async function() {
        for (let v of [undefined, null]) {
            let r = await runServ('table-tags-fn-absent', portOf('api-table-tags', 1), { fnTableTags: v }, () => 'ready')
            assert.strict.deepEqual([r.err, r.out, r.events], [null, 'ready', []])
        }
    })

})
