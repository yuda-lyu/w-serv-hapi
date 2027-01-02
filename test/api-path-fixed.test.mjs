import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import { runServ, httpReq } from './tools/api-serv.mjs'
import { useTempFolder, removeTempFolder } from './tools/api-setup.mjs'
import wPorts from './tools/ports.mjs'

let { portOf } = wPorts


/**
 * 驗證使用端所給之相對路徑以建構當下之工作目錄定案
 *
 * 規格來源: WServHapiServer之JSDoc與規則帳本R26
 * - opt.pathStaticFiles「相對路徑以建構當下之工作目錄定案，其後切換工作目錄(process.chdir)不影響」
 * - opt.apis「處理函數為directory、file而給相對路徑者，以建構當下之工作目錄定案」
 *
 * 甲、乙兩夾有相同之檔名而內容不同: 於甲夾建構, 建構子一返回即切換至乙夾, 其後讀到之內容須全部來自甲夾
 */
describe('api-path-fixed', function() {

    let port = portOf('api-path-fixed')
    let cwd = process.cwd()
    let fd = null
    let fdA = null
    let fdB = null

    //names, 兩夾各有之檔案
    let names = ['web/a.txt', 'web/index.html', 'files/b.txt', 'one.txt']

    before(function() {
        fd = path.resolve(useTempFolder('path-fixed'))
        fdA = path.join(fd, 'A')
        fdB = path.join(fd, 'B')
        for (let d of [fdA, fdB]) {
            for (let name of names) {
                let fp = path.join(d, name)
                fs.mkdirSync(path.dirname(fp), { recursive: true })
                fs.writeFileSync(fp, `${path.basename(d)}:${name}`)
            }
        }
    })

    after(function() {
        process.chdir(cwd)
        removeTempFolder(fd)
    })

    afterEach(function() {
        process.chdir(cwd)
    })

    //run, 於甲夾建構, 隨即切換至乙夾, 啟動後依序取得各網址之[狀態碼, 本文]; 收尾前還原工作目錄
    let run = async (name, opt, urls) => {
        let r = await runServ(name, port, (base) => {
            process.chdir(fdA)
            return { ...base, pathUploadTemp: path.resolve(cwd, base.pathUploadTemp), fpTableTags: path.resolve(cwd, base.fpTableTags), ...opt }
        }, async () => {
            try {
                let rs = []
                for (let url of urls) {
                    let v = await httpReq(port, { path: url })
                    rs.push([url, v.status, v.status === 200 ? v.body : ''])
                }
                return rs
            }
            finally {
                process.chdir(cwd)
            }
        }, {
            early: () => {
                process.chdir(fdB)
            },
        })
        assert.deepEqual([r.err, r.events], [null, []])
        return r.out
    }

    it('pathStaticFiles: 檔案與索引頁皆取自建構當下之資料夾', async function() {
        for (let [i, pathStaticFiles] of ['web', './web', './web/', 'files/../web'].entries()) {
            let rs = await run(`path-fixed-static-${i}`, { useInert: true, pathStaticFiles }, ['/a.txt', '/', '/none.txt'])
            assert.deepEqual(rs, [['/a.txt', 200, 'A:web/a.txt'], ['/', 200, 'A:web/index.html'], ['/none.txt', 404, '']], pathStaticFiles)
        }
    })

    it('pathStaticFiles與pathUploadTemp皆為相對路徑: 暫存夾建於建構當下之資料夾, 其內容仍不經靜態路由提供', async function() {
        fs.mkdirSync(path.join(fdA, 'up'), { recursive: true })
        fs.writeFileSync(path.join(fdA, 'up', 'x.txt'), 'A:up/x.txt')
        let rs = await run('path-fixed-up', { useInert: true, pathStaticFiles: '.', pathUploadTemp: 'up' }, ['/one.txt', '/up/x.txt', '/up/none.txt'])
        assert.deepEqual([rs, fs.existsSync(path.join(fdB, 'up'))], [[['/one.txt', 200, 'A:one.txt'], ['/up/x.txt', 404, ''], ['/up/none.txt', 404, '']], false])
    })

    it('pathUploadTemp為pathStaticFiles之下層而兩者皆為相對路徑: 暫存夾之內容不經靜態路由提供, 同層之其他檔案照常', async function() {
        fs.mkdirSync(path.join(fdA, 'web', 'up'), { recursive: true })
        fs.writeFileSync(path.join(fdA, 'web', 'up', 'x.txt'), 'A:web/up/x.txt')
        let rs = await run('path-fixed-under', { useInert: true, pathStaticFiles: 'web', pathUploadTemp: 'web/up' }, ['/a.txt', '/up/x.txt'])
        assert.deepEqual(rs, [['/a.txt', 200, 'A:web/a.txt'], ['/up/x.txt', 404, '']])
    })

    it('apis之directory(字串、陣列、函數)與file: 相對路徑皆取自建構當下之資料夾; 絕對路徑照所給者', async function() {
        let mk = (p, directory) => {
            return { method: 'GET', path: `${p}/{file*}`, gate: 'public', handler: { directory } }
        }
        let apis = [
            mk('/d1', { path: 'files' }),
            mk('/d2', { path: ['none', './files'] }),
            mk('/d3', { path: () => 'files' }),
            mk('/d4', { path: path.join(fdB, 'files') }),
            { method: 'GET', path: '/one', gate: 'public', handler: { file: 'one.txt' } },
        ]
        let rs = await run('path-fixed-apis', { useInert: false, apis }, ['/d1/b.txt', '/d2/b.txt', '/d3/b.txt', '/d4/b.txt', '/one'])
        assert.deepEqual(rs, [
            ['/d1/b.txt', 200, 'A:files/b.txt'],
            ['/d2/b.txt', 200, 'A:files/b.txt'],
            ['/d3/b.txt', 200, 'A:files/b.txt'],
            ['/d4/b.txt', 200, 'B:files/b.txt'],
            ['/one', 200, 'A:one.txt'],
        ])
    })

})
